"""[BEHAVIOR-V2] The behaviour ML artifact: train, vet, load and predict.

One file pair per project, written by "Train ML" and read by every prediction:

* ``models/behavior/behavior_clf_project_<id>_v2.pkl`` — the fitted
  ``Pipeline(SimpleImputer, RandomForestClassifier)``;
* ``models/behavior/behavior_clf_project_<id>_v2.meta.json`` — the numbers the
  UI shows and the gates the loader enforces (plan §3.6).

The artifact is **versioned and self-describing**. :func:`load_model` refuses a
file whose ``model_version`` or ``feature_schema_version`` is foreign, whose
``feature_names`` disagree with :func:`services.behavior_geometry.feature_names`
or whose ``classes`` are empty: prediction then falls back to the rules instead
of feeding a mismatched vector to a foreign model. The retired
``models/behavior_clf_project_<id>.pkl`` is **never** loaded — it is reported as
stale so the settings panel can say why.

Honesty rules this module implements (plan §4/S3)
--------------------------------------------------
* A fit that cannot beat the rules on held-out data is not promoted: the
  cross-validation is grouped (an animal never sits on both sides of a fold),
  metrics are out-of-fold, and ``promoted`` requires
  ``oof_macro_f1 >= rules_macro_f1 + BEHAVIOR_ML_PROMOTE_GAIN``.
* A project that cannot support a fit is **refused** with the exact numbers
  (:class:`ModelRefused` carries the 400 body) and nothing is written.
* Below ``BEHAVIOR_ML_MIN_PROBA`` the model abstains (``None``); it never
  overrules the chosen engine with a guess.

Cost
----
:func:`load_model` unpickles once per file version: the module cache is keyed by
``(path, mtime)`` for both files, so a prediction pays one stat per file. A fit
is O(n_samples · n_trees) and is bounded by
``config.BEHAVIOR_ML_MAX_SAMPLES``; above it the request is refused, not
blocked (plan §4: seconds, never minutes).

The database is not this module's business: the training rows come from
:func:`services.behavior_service.ml_training_set`, which owns the chunked read
and the measurement.
"""
from __future__ import annotations

import json
import logging
import os
import pickle
import tempfile
import threading
from typing import Any, Optional

import config
from logger import utcnow
from services import behavior_rules as rules
from services.behavior_geometry import feature_names, feature_vector

log = logging.getLogger("db")

#: Directory below ``config.MODEL_DIR`` that holds v2 artifacts, one pair per
#: project. Deliberately not the ``models/`` root: that is where the retired
#: build wrote ``behavior_clf_project_<id>.pkl``.
ARTIFACT_DIRECTORY = "behavior"

#: Suffix of the current artifact. A file without it is legacy and is reported
#: stale, never loaded.
ARTIFACT_VERSION_SUFFIX = "_v2"

#: ``GroupKFold`` never uses more folds than this (plan §3.5 convention).
_MAX_FOLDS = 5

_LOAD_CACHE: dict[tuple, tuple[str, Optional[str], Optional[dict], Any]] = {}
_LOAD_CACHE_LOCK = threading.Lock()

#: One lock per project around read → fit → save. Two trainings of the same
#: project must not interleave: the `.pkl` and the `.meta.json` are two
#: ``os.replace`` calls, and a pair from two different fits would report one
#: fit's metrics while another fit's model answers. Created on demand; the dict
#: holds one idle lock per project that has ever trained in this process.
_TRAIN_LOCKS: dict[int, threading.Lock] = {}
_TRAIN_LOCKS_GUARD = threading.Lock()


def _project_training_lock(project_id) -> threading.Lock:
    """The serialisation lock of one project's fit (created once, kept)."""
    key = int(project_id)
    with _TRAIN_LOCKS_GUARD:
        lock = _TRAIN_LOCKS.get(key)
        if lock is None:
            lock = threading.Lock()
            _TRAIN_LOCKS[key] = lock
        return lock


class ModelRefused(Exception):
    """A training refusal that carries the 400 body the router returns.

    The body is the UI's whole answer: ``{"key": ..., "fallback": ..., ...}``
    with the exact numbers (``missing``, ``n_samples``, ``max_samples``) so the
    panel never has to guess why the fit did not happen.
    """

    def __init__(self, body: dict) -> None:
        self.body = dict(body)
        super().__init__(str(body.get("key") or "model_refused"))


class ModelHandle:
    """One vetted artifact: the meta it passed and its fitted pipeline.

    ``predict`` reads a :class:`services.behavior_geometry.Measurements` and
    returns ``{"behavior", "confidence", "source": "classifier"}``, or ``None``
    when the top probability is below ``BEHAVIOR_ML_MIN_PROBA`` /
    ``config.BEHAVIOR_ML_MIN_PROBA`` or the pipeline raises. It never returns a
    half-answer: the caller falls back to the rules.
    """

    def __init__(self, meta: dict, model: Any, project_id=None) -> None:
        self.meta = dict(meta)
        self._model = model
        # The requested id, not the one the file claims: a log line is built
        # from what the server resolved, never from file content.
        self.project_id = project_id

    @property
    def promoted(self) -> bool:
        """Whether the fit beat the rules by the promotion gain on OOF data."""
        return bool(self.meta.get("promoted"))

    @property
    def version(self) -> Optional[int]:
        return _as_int(self.meta.get("model_version"))

    def predict(self, measurements) -> Optional[dict]:
        try:
            vector = feature_vector(measurements)
            probabilities = self._model.predict_proba([vector])[0]
            labels = list(self._model.classes_)
            if len(labels) != len(probabilities):
                return None
            best = max(range(len(probabilities)), key=lambda index: probabilities[index])
            confidence = float(probabilities[best])
            behavior = str(labels[best])
        except Exception as exc:  # a prediction must never break the caller
            log.debug("behaviour model for project %s could not predict: %s",
                      self.project_id, type(exc).__name__)
            return None
        if confidence < float(config.BEHAVIOR_ML_MIN_PROBA):
            return None
        return {"behavior": behavior, "confidence": confidence,
                "source": "classifier"}


def _as_int(value) -> Optional[int]:
    """``int(value)`` or ``None`` — the seam for a JSON field typed ``Any``."""
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
def artifact_directory() -> str:
    """``models/behavior`` — created on save, never assumed to exist."""
    return os.path.join(config.MODEL_DIR, ARTIFACT_DIRECTORY)


def artifact_path(project_id) -> str:
    """Absolute path of the current ``.pkl`` for one project."""
    return os.path.join(
        artifact_directory(),
        f"behavior_clf_project_{int(project_id)}{ARTIFACT_VERSION_SUFFIX}.pkl")


def meta_path(project_id) -> str:
    """Absolute path of the current ``.meta.json`` for one project."""
    return os.path.join(
        artifact_directory(),
        f"behavior_clf_project_{int(project_id)}{ARTIFACT_VERSION_SUFFIX}.meta.json")


def legacy_artifact_path(project_id) -> str:
    """The retired artifact location: reported stale, never unpickled."""
    return os.path.join(config.MODEL_DIR,
                        f"behavior_clf_project_{int(project_id)}.pkl")


def _stat_time(path: str) -> Optional[float]:
    try:
        return os.path.getmtime(path)
    except OSError:
        return None


def invalidate_model_cache(project_id=None) -> None:
    """Drop the cached handles of one project, or all of them.

    Called after a save so the next prediction sees the new artifact without
    waiting for a file timestamp that a fast test can miss. ``None`` clears
    everything.
    """
    with _LOAD_CACHE_LOCK:
        if project_id is None:
            _LOAD_CACHE.clear()
            return
        prefix = artifact_path(project_id)
        for key in [key for key in _LOAD_CACHE if key[0] == prefix]:
            del _LOAD_CACHE[key]


# ---------------------------------------------------------------------------
# Vetting and loading
# ---------------------------------------------------------------------------
def _unpickle(path: str) -> Any:
    """The one unpickling seam, so a test can substitute an estimator.

    Only files this module wrote into ``models/behavior`` reach it: the path is
    built from an integer project id, never from a request field.
    """
    with open(path, "rb") as handle:
        return pickle.load(handle)


def _inspect_files(project_id, pkl_path: str, meta_file: str, legacy_path: str):
    """``(state, reason, meta, model)`` for one artifact pair.

    ``state`` is ``"ok"``, ``"stale"`` or ``"absent"``; ``reason`` is the enum
    the API reports (``feature_schema_mismatch``, ``model_version_mismatch``,
    ``legacy_artifact``, ``meta_missing``, ``unreadable``) or ``None``.
    """
    if not os.path.exists(pkl_path):
        if os.path.exists(legacy_path):
            return ("stale", "legacy_artifact", None, None)
        return ("absent", None, None, None)
    if not os.path.exists(meta_file):
        return ("stale", "meta_missing", None, None)
    try:
        with open(meta_file, "r", encoding="utf-8") as handle:
            meta = json.load(handle)
    except (OSError, ValueError):
        return ("stale", "unreadable", None, None)
    if not isinstance(meta, dict):
        return ("stale", "unreadable", None, None)
    model_version = _as_int(meta.get("model_version"))
    if model_version is None or model_version != int(config.BEHAVIOR_ML_MODEL_VERSION):
        return ("stale", "model_version_mismatch", None, None)
    schema_version = _as_int(meta.get("feature_schema_version"))
    if schema_version is None or schema_version != int(config.BEHAVIOR_FEATURE_SCHEMA_VERSION):
        return ("stale", "feature_schema_mismatch", None, None)
    stored_names = meta.get("feature_names")
    if not isinstance(stored_names, list) or list(stored_names) != list(feature_names()):
        # Same schema number but a different vector: the model would read the
        # right number of wrong numbers.
        return ("stale", "feature_schema_mismatch", None, None)
    classes = meta.get("classes")
    if (not isinstance(classes, list) or not classes
            or not all(isinstance(name, str) and name for name in classes)):
        return ("stale", "unreadable", None, None)
    try:
        model = _unpickle(pkl_path)
    except Exception as exc:  # a corrupt pickle is a report, not a 500
        log.warning("behaviour artifact for project %s is unreadable: %s",
                    project_id, type(exc).__name__)
        return ("stale", "unreadable", None, None)
    # A `.pkl` and a `.meta.json` are published by two separate ``os.replace``
    # calls. The per-project training lock stops this module from mixing them,
    # but a pair that still disagrees (an older writer, a hand-copied file) must
    # not answer: the report would show one fit's classes/promoted while the
    # model predicts another fit's labels.
    stored_classes = sorted(str(name) for name in classes)
    fitted = getattr(model, "classes_", None)
    fitted_classes = sorted(str(name) for name in fitted) if fitted is not None else []
    if fitted_classes != stored_classes:
        log.warning("behaviour artifact for project %s has classes %s but its "
                    "meta says %s", project_id, fitted_classes, stored_classes)
        return ("stale", "unreadable", None, None)
    return ("ok", None, meta, model)


def _inspect(project_id):
    """Cached :func:`_inspect_files` keyed by the identity of both files."""
    if project_id is None:
        return ("absent", None, None, None)
    pkl_path = artifact_path(project_id)
    meta_file = meta_path(project_id)
    legacy_path = legacy_artifact_path(project_id)
    key = (pkl_path, _stat_time(pkl_path), meta_file, _stat_time(meta_file),
           legacy_path, _stat_time(legacy_path))
    with _LOAD_CACHE_LOCK:
        hit = _LOAD_CACHE.get(key)
    if hit is not None:
        return hit
    value = _inspect_files(project_id, pkl_path, meta_file, legacy_path)
    with _LOAD_CACHE_LOCK:
        for stale_key in [existing for existing in _LOAD_CACHE
                          if existing[0] == pkl_path]:
            del _LOAD_CACHE[stale_key]
        _LOAD_CACHE[key] = value
    return value


def load_model(project_id) -> Optional[ModelHandle]:
    """The project's usable artifact, or ``None``.

    ``None`` when nothing is on disk, when only the legacy ``.pkl`` is, when the
    meta is missing, foreign (``model_version``/``feature_schema_version``), has
    no classes, or when the pickle raises. Never raises on a corrupt file.
    """
    state, _reason, meta, model = _inspect(project_id)
    if state != "ok" or meta is None:
        return None
    return ModelHandle(meta, model, project_id=project_id)


def predict(project_id, measurements) -> Optional[dict]:
    """``{"behavior", "confidence", "source": "classifier"}`` or ``None``."""
    handle = load_model(project_id)
    if handle is None:
        return None
    return handle.predict(measurements)


def classifier_report(project_id, current_fingerprint: Optional[str] = None) -> dict:
    """``GET /behavior/classifier_meta``: the one place that decides the state.

    * nothing on disk -> ``{"exists": False}`` (byte-identical to S2);
    * usable -> the contract keys plus every meta key;
    * present but unusable -> ``exists/stale/reason`` with nulls, never a 404
      and never a 500.

    ``outdated`` needs the project's current label fingerprint, which is the
    caller's job (this module does no database work); without it ``outdated`` is
    ``False`` — "cannot tell" is not "changed".
    """
    state, reason, meta, _model = _inspect(project_id)
    if state == "absent":
        return {"exists": False}
    if state == "stale" or meta is None:
        return {"exists": True, "stale": True, "outdated": False,
                "reason": reason, "promoted": False, "version": None,
                "metrics": None}
    stored_fingerprint = meta.get("data_fingerprint")
    outdated = bool(current_fingerprint
                    and stored_fingerprint not in (None, current_fingerprint))
    report = {
        "exists": True,
        "stale": False,
        "outdated": outdated,
        "reason": None,
        "version": int(meta.get("model_version") or 0) or None,
        "promoted": bool(meta.get("promoted")),
        "metrics": meta.get("metrics"),
    }
    for key, value in meta.items():
        report.setdefault(key, value)
    return report


# ---------------------------------------------------------------------------
# Training
# ---------------------------------------------------------------------------
def _new_pipeline():
    """The plan's estimator: median imputer + balanced RandomForest (§3.6/S3).

    No ``n_jobs=-1``: the fit is bounded by ``BEHAVIOR_ML_MAX_SAMPLES`` and a
    request-path fit should not saturate every core of the host.
    """
    from sklearn.ensemble import RandomForestClassifier
    from sklearn.impute import SimpleImputer
    from sklearn.pipeline import Pipeline

    return Pipeline([
        ("impute", SimpleImputer(strategy="median")),
        ("rf", RandomForestClassifier(n_estimators=200, class_weight="balanced",
                                      min_samples_leaf=2, random_state=42)),
    ])


def _grouped_split(matrix, labels, groups, n_folds):
    """``GroupKFold(n_splits=min(5, n_groups))`` over the fold groups.

    A fold boundary never splits a group, so a model scored on it was never
    shown that animal (the leak the plan forbids and the S1 gate deferred).
    """
    from sklearn.model_selection import GroupKFold

    n_splits = max(2, min(int(n_folds), len(set(groups))))
    splitter = GroupKFold(n_splits=n_splits)
    return list(splitter.split(matrix, labels, groups))


def _per_class_metrics(truth, predicted, classes):
    """``{cls: {precision, recall, f1, support}}``, fractions rounded to 4."""
    rows: dict[str, dict[str, Any]] = {}
    for cls in classes:
        true_positive = sum(1 for actual, guess in zip(truth, predicted)
                            if actual == cls and guess == cls)
        false_positive = sum(1 for actual, guess in zip(truth, predicted)
                             if actual != cls and guess == cls)
        false_negative = sum(1 for actual, guess in zip(truth, predicted)
                             if actual == cls and guess != cls)
        precision = (true_positive / (true_positive + false_positive)
                     if (true_positive + false_positive) else 0.0)
        recall = (true_positive / (true_positive + false_negative)
                  if (true_positive + false_negative) else 0.0)
        f1 = ((2.0 * precision * recall / (precision + recall))
              if (precision + recall) else 0.0)
        rows[cls] = {
            "precision": round(precision, 4),
            "recall": round(recall, 4),
            "f1": round(f1, 4),
            "support": sum(1 for actual in truth if actual == cls),
        }
    return rows


def _confusion_cells(truth, predicted):
    """Non-zero ``[true, predicted, count]`` cells, sorted for a stable diff."""
    from collections import Counter

    cells = Counter(zip(truth, predicted))
    return sorted([[str(actual), str(guess), int(count)]
                   for (actual, guess), count in cells.items() if count])


def _replace_file(path: str, payload: bytes) -> None:
    """Write ``payload`` beside ``path`` and ``os.replace`` it into place.

    A reader sees the old file or the new one, never a half-written one; a
    failure leaves no ``.part`` behind.
    """
    directory = os.path.dirname(path)
    descriptor, temporary = tempfile.mkstemp(dir=directory, prefix=".tmp-",
                                             suffix=".part")
    try:
        with os.fdopen(descriptor, "wb") as handle:
            handle.write(payload)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, path)
    except BaseException:
        try:
            os.remove(temporary)
        except OSError:
            pass
        raise


def _sample_ceiling_refusal(trainable_count: int) -> Optional[dict]:
    """The plan §4 ceiling: above it the fit is a refusal, not a blocked request."""
    if trainable_count > int(config.BEHAVIOR_ML_MAX_SAMPLES):
        return {
            "key": "error.mlTooManySamples",
            "fallback": ("Too many labelled frames to fit in a request; "
                         "train on a smaller project"),
            "n_samples": int(trainable_count),
            "max_samples": int(config.BEHAVIOR_ML_MAX_SAMPLES),
        }
    return None


def train(db, project_id) -> dict:
    """Fit, cross-validate, gate and save one project's behaviour model.

    Returns the ``POST /behavior/train_classifier`` body. Every refusal raises
    :class:`ModelRefused` **before** a single tree is fitted and before a file is
    touched, so a refusal never damages an artifact that is already there.

    The whole read → fit → save runs under one per-project lock: two overlapping
    requests for the same project (a few clicks on a slow fit) serialise instead
    of publishing a ``.pkl`` from one fit beside a ``.meta.json`` from the other.
    """
    with _project_training_lock(project_id):
        return _train_locked(db, project_id)


def _train_locked(db, project_id) -> dict:
    from services import behavior_service

    # Count before measuring: a project above the ceiling is refused on a
    # ``COUNT(*)``, so a caller cannot make one request measure 12 000 frames
    # only to be told the number is too large.
    refusal = _sample_ceiling_refusal(
        behavior_service.count_trainable_labels(db, project_id))
    if refusal is not None:
        raise ModelRefused(refusal)

    dataset = behavior_service.ml_training_set(db, project_id)
    trainable = dataset["trainable"]
    refusal = _sample_ceiling_refusal(len(trainable))
    if refusal is not None:
        raise ModelRefused(refusal)

    samples = dataset["samples"]
    n_groups = int(dataset["n_groups"])
    if (len(samples) < int(config.BEHAVIOR_ML_MIN_SAMPLES)
            or n_groups < int(config.BEHAVIOR_ML_MIN_GROUPS)):
        raise ModelRefused({
            "key": "error.mlNotEnoughSamples",
            "fallback": "Not enough labelled frames to train a model",
            "n_samples": len(samples),
            "n_groups": n_groups,
            "min_samples": int(config.BEHAVIOR_ML_MIN_SAMPLES),
            "min_groups": int(config.BEHAVIOR_ML_MIN_GROUPS),
        })

    support = dataset["classes"]
    weak = {name: int(count) for name, count in sorted(support.items())
            if int(count) < int(config.BEHAVIOR_ML_MIN_PER_CLASS)}
    if weak:
        raise ModelRefused({
            "key": "error.mlNotEnoughClassSamples",
            "fallback": "Every class needs enough labelled frames to be learned",
            "missing": weak,
            "min_per_class": int(config.BEHAVIOR_ML_MIN_PER_CLASS),
        })

    matrix = [feature_vector(sample["measurements"]) for sample in samples]
    labels = [str(sample["human"]) for sample in samples]
    groups = [sample["group"] for sample in samples]
    classes = sorted(set(labels))

    thresholds = behavior_service._get_thresholds_cached(project_id, db=db)
    rules_predictions = [rules.predict(sample["measurements"],
                                       thresholds)["behavior"]
                         for sample in samples]
    target_classes = [name for name in rules.PRODUCIBLE_CLASSES
                      if name in set(labels)]

    out_of_fold: list[Optional[str]] = [None] * len(samples)
    try:
        folds = _grouped_split(matrix, labels, groups, _MAX_FOLDS)
        for train_index, test_index in folds:
            fold = _new_pipeline()
            fold.fit([matrix[index] for index in train_index],
                     [labels[index] for index in train_index])
            # One call per test fold, not one per row: ``predict`` pays a fixed
            # per-call cost on a 200-tree forest, and the per-row loop made a
            # 9 999-label fit spend ~125 s of its 171 s here alone.
            if len(test_index):
                fold_predictions = fold.predict(
                    [matrix[index] for index in test_index])
                for index, prediction in zip(test_index, fold_predictions):
                    out_of_fold[index] = str(prediction)
    except Exception as exc:
        log.error("behaviour model cross-validation failed for project %s: %s",
                  project_id, type(exc).__name__)
        raise

    predictions = [guess or "" for guess in out_of_fold]
    macro_f1 = behavior_service._macro_f1
    oof_macro_f1 = macro_f1(labels, predictions, target_classes) if target_classes else 0.0
    rules_macro_f1 = (macro_f1(labels, rules_predictions, target_classes)
                      if target_classes else 0.0)
    oof_accuracy = (sum(1 for actual, guess in zip(labels, predictions)
                        if actual == guess) / len(samples))
    rules_accuracy = (sum(1 for actual, guess in zip(labels, rules_predictions)
                          if actual == guess) / len(samples))

    metrics = {
        "oof_macro_f1": round(oof_macro_f1, 4),
        "oof_accuracy": round(oof_accuracy, 4),
        "rules_macro_f1": round(rules_macro_f1, 4),
        "rules_accuracy": round(rules_accuracy, 4),
        "per_class": _per_class_metrics(labels, predictions, classes),
        "confusion": _confusion_cells(labels, predictions),
    }
    # The gate reads the numbers the meta reports, so the body a reader checks
    # agrees with `promoted` to the last digit (`test_promotion_gate`).
    promoted = bool(metrics["oof_macro_f1"]
                    >= metrics["rules_macro_f1"] + float(config.BEHAVIOR_ML_PROMOTE_GAIN))

    try:
        fitted = _new_pipeline().fit(matrix, labels)
    except Exception as exc:
        log.error("behaviour model fit failed for project %s: %s",
                  project_id, type(exc).__name__)
        raise

    import sklearn

    meta = {
        "model_version": int(config.BEHAVIOR_ML_MODEL_VERSION),
        "feature_schema_version": int(config.BEHAVIOR_FEATURE_SCHEMA_VERSION),
        "project_id": int(project_id),
        "object_class": dataset.get("object_class"),
        "feature_names": list(feature_names()),
        "classes": classes,
        # Empty by construction: a class below `BEHAVIOR_ML_MIN_PER_CLASS` refused
        # the fit above. The key stays because plan §3.6 names it.
        "weak_classes": {},
        "n_samples": len(samples),
        "n_groups": n_groups,
        "metrics": metrics,
        "promoted": promoted,
        "sklearn_version": str(sklearn.__version__),
        "trained_at": utcnow().isoformat(),
        "data_fingerprint": dataset.get("fingerprint"),
    }

    directory = artifact_directory()
    os.makedirs(directory, exist_ok=True)
    saved_path = artifact_path(project_id)
    try:
        _replace_file(saved_path, pickle.dumps(fitted))
        _replace_file(meta_path(project_id),
                      json.dumps(meta, ensure_ascii=False, indent=2).encode("utf-8"))
    except OSError as exc:
        # No path in the log line (doctrine §6); the type names the failure.
        log.error("behaviour model save failed for project %s: %s",
                  project_id, type(exc).__name__)
        raise
    invalidate_model_cache(project_id)

    log.info("behaviour model trained for project %s: n=%s promoted=%s "
             "oof_f1=%s rules_f1=%s", project_id, len(samples), promoted,
             metrics["oof_macro_f1"], metrics["rules_macro_f1"])
    return {
        "trained": True,
        "promoted": promoted,
        "n_samples": len(samples),
        "classes": classes,
        "manual_only": bool(dataset["manual_only"]),
        "path": saved_path,
        "metrics": metrics,
    }
