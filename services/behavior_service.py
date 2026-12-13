"""[BEHAVIOR-V2] Behaviour orchestration: measurements -> rules, and calibration.

This is the only behaviour module that touches the database. It resolves the
project's live thresholds (v2 calibration, else the ``config.py`` defaults),
measures the frame through :mod:`services.behavior_geometry`, asks
:mod:`services.behavior_rules` for a class and keeps the classifier branch
wired for S3. It also owns the three project-level read models the settings
panel and the review mode need (:func:`behavior_summary`,
:func:`get_behavior_thresholds`, :func:`behavior_review`) — each is O(labelled)
in one project and chunked at 500 rows, never O(images).

Settings keys and tables
------------------------
``behavior_calibrations`` (``project_id`` PK, ``payload`` TEXT, ``created_at``) —
the v2 JSON ``{"version": 2, "thresholds": {...}, "metrics": {...},
"producible_classes": [...], "data_fingerprint": "...", "manual_only": bool,
"created_at": "..."}``. It is the only threshold store read. The payload is
600+ characters, so it lives in its own ``TEXT`` column: ``Setting.value`` is
``varchar(255)`` (``models.py``) and the table is created by
``Base.metadata.create_all`` on an existing database — an additive migration.

``behavior_thresholds_<id>`` / ``behavior_thresholds_global`` — the shipped v1
settings keys. **Not read anywhere**: a stored legacy JSON must not change a
decision (acceptance 3). ``DELETE /calibrate`` still removes them, and any
pre-fix ``behavior_calibration_<id>`` settings row, so a project reset leaves
nothing behind.

The legacy heuristic (:func:`_predict_behavior_from_keypoints_orig`) stays
byte-identical because ``scripts/behavior_eval.py --engine legacy`` is the S1
baseline and must keep printing ``4/23``.
"""
import json
import logging
from collections import Counter, defaultdict

from config import (
    BEHAVIOR_CALIB_GRID_ACTIVE_DISPLACEMENT, BEHAVIOR_CALIB_GRID_ACTIVE_SPEED,
    BEHAVIOR_CALIB_GRID_HEAD_DOWN, BEHAVIOR_CALIB_GRID_LIE_EXTENT,
    BEHAVIOR_CALIB_GRID_LIE_HOOF, BEHAVIOR_CALIB_GRID_WALK_SPEED,
    BEHAVIOR_CALIB_MIN_GAIN, BEHAVIOR_ML_MIN_PER_CLASS,
    # The legacy heuristic below reads these; they are kept so its numbers and
    # `scripts/behavior_eval.py --engine legacy` stay byte-identical.
    BEHAVIOR_DRINK_NOSE_Y, BEHAVIOR_EAT_HEAD_TILT, BEHAVIOR_EAT_MID_OFFSET,
    BEHAVIOR_EAT_HEAD_BELOW_SPINE, BEHAVIOR_HOOF_OFFSET_STAND, BEHAVIOR_BODY_H_STAND,
    BEHAVIOR_WALK_DELTA, BEHAVIOR_ACTIVE_DELTA,
    BEHAVIOR_ACTIVE_DELTA_PER_FRAME, BEHAVIOR_ACTIVE_BBOX_RATIO,
)
from services import behavior_rules as rules
from services.behavior_geometry import measure
from services.keypoint_aliases import canonical_keypoints

log = logging.getLogger("db")

# Кэш pickle-классификатора и порогов
import threading as _threading
import time as _time_mod
_CLF_CACHE: dict = {}
_CLF_CACHE_LOCK = _threading.Lock()
_THRESHOLDS_CACHE: dict = {}
_THRESHOLDS_CACHE_LOCK = _threading.Lock()
_THRESHOLDS_CACHE_TTL = 60.0

#: Chunk size for every "load the keypoints of these annotations" query.
#: AGENTS.md §6: batch in 500s, never one ``IN (...)`` over a project.
_WORK_CHUNK = 500

#: Calibration refuses below this many usable labels (plan §3.5). Same number the
#: shipped endpoint already used, and the one the plan prints in its error text.
_CALIB_MIN_SAMPLES = 10

#: A class smaller than this is excluded from the calibration metric (plan §3.5):
#: one example cannot support a threshold. ``walk``/``active`` thresholds are
#: only tuned when their support reaches it — otherwise the search would fit the
#: movement rules on data where the animal never moved.
_CALIB_MIN_CLASS_SUPPORT = 3

#: ``GroupKFold(n_splits=min(5, n_groups))`` — plan §3.5.
_CALIB_MAX_FOLDS = 5

#: Coordinate descent passes over the six grids (plan §3.5: two).
_CALIB_PASSES = 2


def _load_classifier_cached(clf_path):
    """Кэш pickle по mtime — не читаем .pkl на каждый вызов."""
    import os as _os, pickle as _pickle
    if not _os.path.exists(clf_path):
        return None
    try:
        mtime = _os.path.getmtime(clf_path)
    except OSError:
        mtime = 0
    key = (clf_path, mtime)
    with _CLF_CACHE_LOCK:
        if key in _CLF_CACHE:
            return _CLF_CACHE[key]
    try:
        with open(clf_path, 'rb') as _f:
            clf = _pickle.load(_f)
    except Exception:
        return None
    with _CLF_CACHE_LOCK:
        for _k in [k for k in _CLF_CACHE if k[0] == clf_path]:
            del _CLF_CACHE[_k]
        _CLF_CACHE[key] = clf
    return clf


def _read_calibration(db, project_id):
    """The stored v2 calibration payload for a project, or ``None``.

    Reads the ``behavior_calibrations`` row and only accepts ``version == 2``
    with a dict of thresholds. A broken JSON, a future version or a database
    that predates the table is treated as "no calibration" — the rules then run
    on the defaults rather than on numbers nobody can interpret.

    The lookup runs inside a savepoint: a missing table on a database that has
    not been migrated yet (the app creates it with ``Base.metadata.create_all``
    at start-up) must answer "no calibration", not poison the caller's session.
    """
    if db is None or project_id is None:
        return None
    from models import BehaviorCalibration
    try:
        with db.begin_nested():
            row = (db.query(BehaviorCalibration)
                     .filter(BehaviorCalibration.project_id == int(project_id))
                     .first())
    except Exception as exc:  # a broken session must not break prediction
        log.debug("calibration lookup failed for project %s: %s", project_id, exc)
        return None
    raw = row.payload if row is not None else None
    if not raw:
        return None
    try:
        payload = json.loads(raw)
    except (TypeError, ValueError):
        log.warning("project #%s has an unreadable behaviour calibration; "
                    "falling back to the defaults", project_id)
        return None
    if not isinstance(payload, dict) or payload.get("version") != 2:
        return None
    if not isinstance(payload.get("thresholds"), dict):
        return None
    return payload


def _write_calibration(db, project_id, payload):
    """Store a v2 payload in its own table, upserting the project's row.

    ``merge`` covers both the first save and a recalibration. Two concurrent
    saves can both find no row; the loser gets an ``IntegrityError`` on the
    primary key, rolls back and retries once, by which time the row exists.
    """
    from sqlalchemy.exc import IntegrityError

    from logger import utcnow
    from models import BehaviorCalibration
    values = {
        "project_id": int(project_id),
        "payload": json.dumps(payload, ensure_ascii=False),
        "created_at": utcnow(),
    }
    for attempt in range(2):
        db.merge(BehaviorCalibration(**values))
        try:
            db.commit()
            return
        except IntegrityError:
            db.rollback()
            if attempt:
                raise


def _get_thresholds_cached(project_id, db=None):
    """The project's live rule thresholds, cached for 60 s.

    Reads the project's ``behavior_calibrations`` row and falls back to
    ``behavior_rules.DEFAULT_THRESHOLDS`` (built from ``config.py``). The legacy
    ``behavior_thresholds_*`` keys are never read. If a session is passed it is
    used instead of opening a second one; without a session and without a
    project the defaults come back and no connection is opened.
    """
    now = _time_mod.time()
    with _THRESHOLDS_CACHE_LOCK:
        hit = _THRESHOLDS_CACHE.get(project_id)
        if hit and (now - hit[0]) < _THRESHOLDS_CACHE_TTL:
            return hit[1]
    payload = None
    if project_id is not None:
        from database import SessionLocal as _SL
        _own_db = db is None
        _db = db if db is not None else _SL()
        try:
            payload = _read_calibration(_db, project_id)
        except Exception as exc:
            log.debug("thresholds unavailable for project %s: %s", project_id, exc)
        finally:
            if _own_db:
                _db.close()
    value = rules.resolve_thresholds(payload["thresholds"] if payload else None)
    with _THRESHOLDS_CACHE_LOCK:
        _THRESHOLDS_CACHE[project_id] = (now, value)
    return value


def invalidate_thresholds_cache(project_id=None):
    """[STAGE3:invalidate-thresholds-cache] Сбросить кэш порогов поведения.

    project_id=None — сбросить весь кэш.
    Вызывается после calibrate_behavior_thresholds / reset_calibration,
    чтобы новые пороги применились без ожидания TTL (60 с).
    """
    with _THRESHOLDS_CACHE_LOCK:
        if project_id is None:
            _THRESHOLDS_CACHE.clear()
        else:
            _THRESHOLDS_CACHE.pop(project_id, None)


def _kp_lookup(keypoints, canonical_by_name=None):
    """Visible points grouped by canonical name (see services.keypoint_aliases).

    A dataset spells the same point differently (``Snout``, ``Left shoulder``,
    ``l_paw``); the rules below only know the canonical vocabulary, so the
    translation happens here and every caller of ``_kp_lookup`` gets it. The
    project's explicit ``canonical`` map (ADR-0025) wins over the name matcher.
    """
    return canonical_keypoints(keypoints, aggregate=True,
                               canonical_by_name=canonical_by_name)


def _avg_y(pts, names):
    ys = [pts[n][1] for n in names if n in pts]
    return sum(ys) / len(ys) if ys else None

def _get_stable_center(ann, kps, canonical_by_name=None):
    stable_names = {'nose', 'withers', 'mid_spine', 'hip', 'neck'}
    # ``kps`` are ORM rows; the canonical matcher accepts both rows and dicts.
    points = canonical_keypoints(kps, aggregate=True,
                                 canonical_by_name=canonical_by_name)
    valid = [name for name in stable_names if name in points]
    if len(valid) >= 2:
        cx = sum(points[n][0] for n in valid) / len(valid)
        cy = sum(points[n][1] for n in valid) / len(valid)
        return [round(cx, 5), round(cy, 5)], "keypoints"
    cx = ann.x + ann.w / 2
    cy = ann.y + ann.h / 2
    return [round(cx, 5), round(cy, 5)], "bbox"

def _predict_behavior_from_keypoints_orig(keypoints, motion=None, bbox=None,
                                          thresholds=None,
                                          canonical_by_name=None):
    pts = _kp_lookup(keypoints, canonical_by_name)
    thresholds = thresholds or {}
    if bbox is not None:
        try:
            _bbox_y = float(bbox.get("y", 0.0))
            _bbox_h = float(bbox.get("h", 1.0)) or 1e-6
        except (TypeError, ValueError):
            _bbox_y, _bbox_h = 0.0, 1.0
        _drink_thr = _bbox_y + _bbox_h * 0.80
        _body_h_thr = _bbox_h * 0.60
    else:
        _drink_thr = BEHAVIOR_DRINK_NOSE_Y
        _body_h_thr = BEHAVIOR_BODY_H_STAND
    motion_block = None
    if motion:
        motion_block = {
            "delta": round(float(motion.get("delta", 0.0)), 4),
            "from": motion.get("from"),
            "to": motion.get("to"),
            "walk_threshold": BEHAVIOR_WALK_DELTA,
            "active_threshold": BEHAVIOR_ACTIVE_DELTA,
        }

    if not pts:
        return {"behavior": None, "confidence": 0.0,
                "reason": "no_visible_keypoints",
                "motion": motion_block,
                "received_names": sorted(pts.keys())}

    nose = pts.get("nose")
    head_top = pts.get("head_top")
    neck = pts.get("neck")
    spine_names = ("withers", "mid_spine", "hip", "tail_base")
    spine_ys = [pts[n][1] for n in spine_names if n in pts]
    spine_y = sum(spine_ys) / len(spine_ys) if spine_ys else None

    if nose is None or spine_y is None:
        missing = []
        if nose is None: missing.append("nose")
        if spine_y is None: missing.append("spine")
        return {"behavior": None, "confidence": 0.0,
                "reason": "need_" + "_and_".join(missing),
                "motion": motion_block,
                "received_names": sorted(pts.keys())}

    nose_y = nose[1]
    head_top_y = head_top[1] if head_top is not None else None
    head_ref_y = head_top_y if head_top_y is not None else (neck[1] if neck is not None else None)
    head_tilt = None
    if head_ref_y is not None:
        head_tilt = max(0.0, nose_y - head_ref_y)

    hooves_y = _avg_y(pts, ["hoof_FL", "hoof_FR", "hoof_RL", "hoof_RR"])
    visible_hooves = [n for n in ("hoof_FL", "hoof_FR", "hoof_RL", "hoof_RR") if n in pts]
    all_ys = [p[1] for p in pts.values()]
    body_h = max(all_ys) - min(all_ys) if all_ys else None

    diag = {
        "nose_y": round(nose_y, 3),
        "head_tilt": None if head_tilt is None else round(head_tilt, 3),
        "head_top_y": None if head_top_y is None else round(head_top_y, 3),
        "spine_y": round(spine_y, 3),
        "hooves_y": None if hooves_y is None else round(hooves_y, 3),
        "body_h": None if body_h is None else round(body_h, 3),
        "visible_hooves": len(visible_hooves),
    }


    if nose_y > _drink_thr:
        return {"behavior": "drink", "confidence": 0.8,
                "reason": "nose_y=%.2f > %.2f" % (nose_y, _drink_thr),
                "diag": diag, "motion": motion_block,
                "received_names": sorted(pts.keys())}

    eat_reasons = []
    if hooves_y is not None and len(visible_hooves) >= 2:
        eat_mid = (spine_y + hooves_y) / 2 + BEHAVIOR_EAT_MID_OFFSET
        diag["eat_mid"] = round(eat_mid, 3)
        if nose_y > eat_mid:
            eat_reasons.append("nose=%.2f > mid+off=%.2f" % (nose_y, eat_mid))
    if head_tilt is not None and head_tilt > BEHAVIOR_EAT_HEAD_TILT:
        eat_reasons.append("tilt=%.2f > %.2f" % (head_tilt, BEHAVIOR_EAT_HEAD_TILT))
    if head_top_y is not None and head_top_y > (spine_y + BEHAVIOR_EAT_HEAD_BELOW_SPINE):
        eat_reasons.append("head_top=%.2f > spine+%.2f=%.2f"
                           % (head_top_y, BEHAVIOR_EAT_HEAD_BELOW_SPINE,
                              spine_y + BEHAVIOR_EAT_HEAD_BELOW_SPINE))
    if eat_reasons:
        return {"behavior": "eat", "confidence": 0.78,
                "reason": " OR ".join(eat_reasons),
                "diag": diag, "motion": motion_block,
                "received_names": sorted(pts.keys())}

    _is_active = False
    if motion is not None:
        d = motion.get("delta", 0.0)
        fg = max(1, motion.get("frame_gap", 1))
        d_pf = d / fg
        b_ratio = motion.get("bbox_moved_ratio", 0.0)
        thr_d = thresholds.get("active_delta", BEHAVIOR_ACTIVE_DELTA)
        thr_pf = thresholds.get("active_per_frame", BEHAVIOR_ACTIVE_DELTA_PER_FRAME)
        thr_br = thresholds.get("active_bbox_ratio", BEHAVIOR_ACTIVE_BBOX_RATIO)
        if d > thr_d and d_pf > thr_pf and b_ratio > thr_br:
            _is_active = True

    if _is_active:
        return {"behavior": "active", "confidence": 0.75,
                "reason": "delta=%.3f > %.3f" % (motion.get("delta", 0.0), BEHAVIOR_ACTIVE_DELTA),
                "diag": diag, "motion": motion_block,
                "received_names": sorted(pts.keys())}

    if motion is not None and motion.get("delta", 0.0) > BEHAVIOR_WALK_DELTA:
        return {"behavior": "walk", "confidence": 0.7,
                "reason": "delta=%.3f > %.3f" % (motion["delta"], BEHAVIOR_WALK_DELTA),
                "diag": diag, "motion": motion_block,
                "received_names": sorted(pts.keys())}

    offset = None
    if hooves_y is not None and len(visible_hooves) >= 2:
        offset = hooves_y - spine_y
        diag["hoof_offset"] = round(offset, 3)

    if offset is not None:
        if offset >= BEHAVIOR_HOOF_OFFSET_STAND:
            return {"behavior": "stand", "confidence": 0.75,
                    "reason": "hoof_offset=%.2f >= %.2f" % (offset, BEHAVIOR_HOOF_OFFSET_STAND),
                    "diag": diag, "motion": motion_block,
                    "received_names": sorted(pts.keys())}
        if offset < 0.18:
            return {"behavior": "lie", "confidence": 0.75,
                    "reason": "hoof_offset=%.2f < 0.18" % offset,
                    "diag": diag, "motion": motion_block,
                    "received_names": sorted(pts.keys())}
        if body_h is not None and body_h >= _body_h_thr:
            return {"behavior": "stand", "confidence": 0.65,
                    "reason": "hoof_offset=%.2f borderline, body_h=%.2f" % (offset, body_h),
                    "diag": diag, "motion": motion_block,
                    "received_names": sorted(pts.keys())}
        return {"behavior": "lie", "confidence": 0.65,
                "reason": "hoof_offset=%.2f borderline" % offset,
                "diag": diag, "motion": motion_block,
                "received_names": sorted(pts.keys())}

    if body_h is not None:
        if body_h >= _body_h_thr:
            return {"behavior": "stand", "confidence": 0.4,
                    "reason": "no_hooves, body_h=%.2f" % body_h,
                    "diag": diag, "motion": motion_block,
                    "received_names": sorted(pts.keys())}
        if body_h < 0.30:
            return {"behavior": "lie", "confidence": 0.4,
                    "reason": "no_hooves, body_h=%.2f" % body_h,
                    "diag": diag, "motion": motion_block,
                    "received_names": sorted(pts.keys())}

    return {"behavior": None, "confidence": 0.0,
            "reason": "no_rule_matched",
            "diag": diag, "motion": motion_block,
            "received_names": sorted(pts.keys())}


def _motion_block(motion, thresholds):
    """The ``motion`` block the response has always carried, in v2 units.

    ``walk_threshold``/``active_threshold`` are now the torso-relative thresholds
    the rules compared against (``speed``), not the retired frame-fraction
    ``BEHAVIOR_WALK_DELTA``/``BEHAVIOR_ACTIVE_DELTA``.
    """
    if not motion:
        return None
    try:
        delta = round(float(motion.get("delta", 0.0) or 0.0), 4)
    except (TypeError, ValueError):
        delta = None
    return {
        "delta": delta,
        "from": motion.get("from"),
        "to": motion.get("to"),
        "walk_threshold": thresholds["walk_speed"],
        "active_threshold": thresholds["active_speed"],
    }


# public wrapper
def predict_behavior_from_keypoints(keypoints, motion=None, bbox=None, thresholds=None, project_id=None, db=None):
    """Behaviour of one annotated animal. Rules first, classifier second.

    ``thresholds is None`` means "use the project's live thresholds"
    (``_get_thresholds_cached``: the v2 calibration, else the defaults). An
    explicit dict is the caller's own and is overlaid on the defaults, so
    ``thresholds={}`` still means "defaults" and a retired v1 dict changes
    nothing.

    The response keeps every key it shipped with (``behavior``, ``confidence``,
    ``reason``, ``motion``, ``diag``, ``received_names``, ``deprecated``,
    ``warning``) and adds ``source`` (``rules``/``classifier``) and ``engine``
    (``rules``/``ml``) — plan §3.7. ``diag.bbox_provided`` is always present.

    Priority is unchanged: a frame the rules call ``walk``/``active`` is final
    (the animal moved; a pose classifier must not overrule it), then a confident
    classifier, then the rules.
    """
    if thresholds is None:
        thresholds = _get_thresholds_cached(project_id, db=db)
    resolved = rules.resolve_thresholds(thresholds)

    # ADR-0025: the project's explicit canonical map, resolved once per call.
    # Without a session the map is empty and the name matcher runs unchanged;
    # never open a session here just for an optional override.
    canonical_by_name: dict[str, str] = {}
    if db is not None and project_id is not None:
        try:
            from services.keypoint_schema_service import canonical_overrides_cached
            canonical_by_name = canonical_overrides_cached(db, project_id)
        except Exception as exc:  # a broken session must not break prediction
            log.debug("canonical overrides unavailable for project %s: %s",
                      project_id, exc)
            canonical_by_name = {}

    measured = measure(keypoints, bbox=bbox, motion=motion,
                       canonical_by_name=canonical_by_name)
    prediction = rules.predict(measured, resolved)
    result = {
        "behavior": prediction["behavior"],
        "confidence": prediction["confidence"],
        "reason": prediction["reason"],
        "source": "rules",
        "engine": "rules",
        "diag": dict(prediction["diag"], bbox_provided=bbox is not None),
        "motion": _motion_block(motion, resolved),
        "received_names": list(measured.visible),
    }

    # Motion (walk/active) — эвристика не перебивается классификатором.
    if motion and result["behavior"] in ("walk", "active"):
        if bbox is None:
            result["deprecated"] = True
        return result

    # Классификатор (per-project) — если уверенно предсказал.
    clf_pred = _try_classifier(project_id, keypoints, bbox, canonical_by_name)
    if clf_pred is not None:
        # Если эвристика уверена сильнее — оставим её.
        if (result.get("confidence", 0) or 0) >= 0.8 \
           and (clf_pred.get("confidence", 0) or 0) < 0.7:
            return result
        clf_pred["engine"] = "ml"
        clf_pred["deprecated"] = bbox is None
        clf_pred["diag"] = {"bbox_provided": bbox is not None}
        return clf_pred

    # Fallback — правила.
    if bbox is None:
        result["deprecated"] = True
        result["warning"] = ("bbox not provided, torso length falls back to the "
                             "keypoint spread")
    return result


# ============================================================================
# [BEHAVIOR-V2] Calibration v2 and the project read models.
# ============================================================================
def _keypoints_by_annotation(db, annotation_ids):
    """``{annotation_id: [{"name", "x", "y", "visibility"}]}``, 500 rows at a time."""
    from models import Keypoint
    out: dict[int, list[dict]] = defaultdict(list)
    ids = list(annotation_ids)
    for start in range(0, len(ids), _WORK_CHUNK):
        chunk = ids[start:start + _WORK_CHUNK]
        for row in (db.query(Keypoint)
                      .filter(Keypoint.annotation_id.in_(chunk))
                      .order_by(Keypoint.annotation_id, Keypoint.id).all()):
            out[row.annotation_id].append({
                "name": row.name, "x": row.x, "y": row.y,
                "visibility": row.visibility,
            })
    return out


def _fold_group(annotation, image):
    """CV fold group: the animal, else the video, else the frame.

    Prefixed so ``animal_id == 1`` and ``video_id == 1`` can never share a fold
    (the leak the plan forbids in §3.5, and the S1 gate's deferred item).
    """
    if annotation.animal_id is not None:
        return f"animal:{int(annotation.animal_id)}"
    if getattr(image, "video_id", None) is not None:
        return f"video:{int(image.video_id)}"
    return f"image:{int(image.id)}"


def _labelled_samples(db, project_id, canonical_by_name=None):
    """Every labelled annotation of the project, measured once.

    ``motion=None``: a label describes one frame, and the review mode and
    ``behavior_audit`` judge the same input (a frame has no seconds without a
    previous frame). Cost is O(labelled annotations) with a 500-row keypoint
    query per chunk — never O(images) of the project.
    """
    from models import Annotation, ImageModel
    pairs = (db.query(Annotation, ImageModel)
               .join(ImageModel, Annotation.image_id == ImageModel.id)
               .filter(ImageModel.project_id == project_id,
                       ImageModel.is_deleted.is_(False),
                       Annotation.behavior.isnot(None))
               .order_by(Annotation.id).all())
    points_by_annotation = _keypoints_by_annotation(db, [a.id for a, _ in pairs])
    samples = []
    for annotation, image in pairs:
        bbox = {"x": annotation.x, "y": annotation.y,
                "w": annotation.w, "h": annotation.h}
        measured = measure(points_by_annotation.get(annotation.id, ()),
                           bbox=bbox, motion=None,
                           canonical_by_name=canonical_by_name)
        samples.append({
            "annotation_id": int(annotation.id),
            "image_id": int(image.id),
            "filename": image.filename,
            "animal_id": annotation.animal_id,
            "group": _fold_group(annotation, image),
            "human": annotation.behavior,
            "behavior_source": annotation.behavior_source,
            "measurements": measured,
        })
    return samples


def _class_support(samples):
    return Counter(sample["human"] for sample in samples)


def _target_classes(support):
    """Producible classes with enough support to justify a threshold (plan §3.5)."""
    return [cls for cls in rules.PRODUCIBLE_CLASSES
            if support.get(cls, 0) >= _CALIB_MIN_CLASS_SUPPORT]


def _score(samples, thresholds, target_classes):
    """``(macro_f1 over the target classes, accuracy over every label)``."""
    if not samples:
        return 0.0, 0.0
    predictions = [rules.predict(s["measurements"], thresholds)["behavior"]
                   for s in samples]
    matches = sum(1 for sample, predicted in zip(samples, predictions)
                  if predicted == sample["human"])
    accuracy = matches / len(samples)
    if not target_classes:
        return 0.0, accuracy
    return _macro_f1([s["human"] for s in samples], predictions, target_classes), accuracy


def _macro_f1(truth, predicted, target_classes):
    """Unweighted mean of per-class F1 over ``target_classes``.

    ``f1_score(labels=..., average="macro", zero_division=0)`` semantics: a class
    with no true positives and no false positives scores 0, not 1. Written out
    so the number the guard compares is checkable line by line and needs no
    vendored metric on a request path.
    """
    total = 0.0
    for cls in target_classes:
        tp = sum(1 for actual, guess in zip(truth, predicted)
                 if actual == cls and guess == cls)
        fp = sum(1 for actual, guess in zip(truth, predicted)
                 if actual != cls and guess == cls)
        fn = sum(1 for actual, guess in zip(truth, predicted)
                 if actual == cls and guess != cls)
        denominator = 2 * tp + fp + fn
        total += (2.0 * tp / denominator) if denominator else 0.0
    return total / len(target_classes)


def _calib_grids(support):
    """``{threshold: grid}`` for the parameters the labels can support.

    ``walk_speed``/``active_speed``/``active_displacement`` are only searched when
    that class has support: otherwise the search would fit the movement rules on
    a project where the animal never moved and the defaults stay.
    """
    grids = {
        "head_down": BEHAVIOR_CALIB_GRID_HEAD_DOWN,
        "lie_hoof": BEHAVIOR_CALIB_GRID_LIE_HOOF,
        "lie_extent": BEHAVIOR_CALIB_GRID_LIE_EXTENT,
    }
    if support.get("walk", 0) >= _CALIB_MIN_CLASS_SUPPORT:
        grids["walk_speed"] = BEHAVIOR_CALIB_GRID_WALK_SPEED
    if support.get("active", 0) >= _CALIB_MIN_CLASS_SUPPORT:
        grids["active_speed"] = BEHAVIOR_CALIB_GRID_ACTIVE_SPEED
        grids["active_displacement"] = BEHAVIOR_CALIB_GRID_ACTIVE_DISPLACEMENT
    return grids


def _coordinate_descent(samples, target_classes, support):
    """Fit the six thresholds one at a time, two passes (plan §3.5).

    Each pass walks the grids in a fixed order and keeps a value only when it
    strictly improves macro-F1; ties keep the earlier value, so the defaults win
    unless the data really prefers something else. Deterministic: same labels in,
    same thresholds out, which is what the tests and the audit compare.
    """
    thresholds = dict(rules.DEFAULT_THRESHOLDS)
    best, _ = _score(samples, thresholds, target_classes)
    for _pass in range(_CALIB_PASSES):
        improved = False
        for key, grid in _calib_grids(support).items():
            current = thresholds[key]
            best_value = current
            for candidate in grid:
                if candidate == current:
                    continue
                tentative = dict(thresholds, **{key: float(candidate)})
                score, _accuracy = _score(samples, tentative, target_classes)
                if score > best + 1e-12:
                    best = score
                    best_value = float(candidate)
            if best_value != current:
                thresholds[key] = best_value
                improved = True
        if not improved:
            break
    return thresholds


def _grouped_folds(samples, n_folds):
    """``GroupKFold`` over the fold group: an animal never spans two folds."""
    from sklearn.model_selection import GroupKFold
    n_splits = max(2, min(n_folds, len({s["group"] for s in samples})))
    splitter = GroupKFold(n_splits=n_splits)
    placeholder = list(range(len(samples)))
    groups = [s["group"] for s in samples]
    return list(splitter.split(placeholder, groups=groups))


def _cross_validated(samples, target_classes, support):
    """Out-of-fold metrics: fit on the training folds, predict the held-out one."""
    folds = _grouped_folds(samples, _CALIB_MAX_FOLDS)
    out_of_fold = [None] * len(samples)
    for train_index, test_index in folds:
        trained = [samples[i] for i in train_index]
        thresholds = _coordinate_descent(trained, target_classes, support)
        for i in test_index:
            out_of_fold[i] = rules.predict(samples[i]["measurements"],
                                           thresholds)["behavior"]
    truth = [s["human"] for s in samples]
    accuracy = (sum(1 for a, b in zip(truth, out_of_fold) if a == b) / len(samples))
    macro_f1 = (_macro_f1(truth, out_of_fold, target_classes)
                if target_classes else 0.0)
    return {
        "macro_f1": macro_f1,
        "accuracy": accuracy,
        "folds": len(folds),
        "predictions": out_of_fold,
    }


def _data_fingerprint(samples):
    """``sha256`` over sorted ``id:label:source`` — staleness only, no secrets."""
    import hashlib
    lines = sorted(f"{s['annotation_id']}:{s['human']}:"
                   f"{s['behavior_source'] or ''}" for s in samples)
    return hashlib.sha256("\n".join(lines).encode("utf-8")).hexdigest()


def _per_class_metrics(samples, predictions, target_classes):
    out = {}
    for cls in target_classes:
        tp = sum(1 for s, p in zip(samples, predictions)
                 if s["human"] == cls and p == cls)
        fp = sum(1 for s, p in zip(samples, predictions)
                 if s["human"] != cls and p == cls)
        fn = sum(1 for s, p in zip(samples, predictions)
                 if s["human"] == cls and p != cls)
        denominator = 2 * tp + fp + fn
        out[cls] = {
            "support": sum(1 for s in samples if s["human"] == cls),
            "f1": round((2.0 * tp / denominator) if denominator else 0.0, 4),
        }
    return out


def calibrate_behavior_thresholds(db, project_id):
    """Calibrate the six rule thresholds against the project's own labels.

    Plan §3.5. The fit is a grouped cross-validation (an animal never sits on
    both sides of a fold), the guard is ``BEHAVIOR_CALIB_MIN_GAIN`` of macro-F1
    over the defaults, and a project that cannot be improved is left alone: the
    settings row is written only on a real improvement.

    Manual labels win: with 10 or more of them only ``manual`` labels are fitted
    (``manual_only: true``). Fewer than 10 manual but 10 or more usable labels
    of any source falls back to all of them (``manual_only: false``). Fewer than
    10 usable labels, or fewer than 2 fold groups, answers the plan's error
    object and writes nothing.

    Returns the response dict of ``POST /behavior/calibrate``; ``thresholds`` is
    what the rules will use after this call (the fitted set when saved, the set
    already in force when the fit is refused), so the UI can render
    "before/after" without a second GET.
    """
    from services.keypoint_schema_service import canonical_overrides_cached
    canonical_by_name = canonical_overrides_cached(db, project_id)

    labelled = _labelled_samples(db, project_id, canonical_by_name)
    all_samples = [s for s in labelled if s["measurements"].nose_drop is not None]
    manual = [s for s in all_samples if s["behavior_source"] == "manual"]
    manual_only = len(manual) >= _CALIB_MIN_SAMPLES
    samples = manual if manual_only else all_samples

    if len(samples) < _CALIB_MIN_SAMPLES or len({s["group"] for s in samples}) < 2:
        return {
            "error": "Мало данных (нужно >= 10 размеченных поведений)",
            "key": "behavior.calibrate.notEnough",
            "min_required": _CALIB_MIN_SAMPLES,
        }

    support = _class_support(samples)
    target_classes = _target_classes(support)
    excluded = sorted(set(support) - set(target_classes))

    baseline_accuracy = _score(samples, rules.DEFAULT_THRESHOLDS,
                               target_classes)[1]
    baseline_macro_f1 = _score(samples, rules.DEFAULT_THRESHOLDS,
                               target_classes)[0]
    cross_validated = _cross_validated(samples, target_classes, support)
    best = _coordinate_descent(samples, target_classes, support)

    saved = (cross_validated["macro_f1"]
             >= baseline_macro_f1 + BEHAVIOR_CALIB_MIN_GAIN)
    metrics = {
        "cv_macro_f1": round(cross_validated["macro_f1"], 4),
        "baseline_macro_f1": round(baseline_macro_f1, 4),
        "cv_accuracy": round(cross_validated["accuracy"], 4),
        "baseline_accuracy": round(baseline_accuracy, 4),
        "n_samples": len(samples),
        "n_groups": len({s["group"] for s in samples}),
        "folds": cross_validated["folds"],
        "per_class": _per_class_metrics(samples, cross_validated["predictions"],
                                        target_classes),
        "excluded_classes": excluded,
    }

    if saved:
        from logger import utcnow
        payload = {
            "version": 2,
            "thresholds": dict(best),
            "metrics": metrics,
            "producible_classes": list(rules.PRODUCIBLE_CLASSES),
            # Every labelled annotation, measurable or not: a label added,
            # changed or re-sourced flips `stale`, which is the honest meaning of
            # "the data this calibration saw is no longer the data we have".
            "data_fingerprint": _data_fingerprint(labelled),
            "manual_only": manual_only,
            "created_at": utcnow().isoformat(),
        }
        _write_calibration(db, project_id, payload)
        invalidate_thresholds_cache(project_id)
        effective = dict(best)
        log.info("behaviour calibration saved for project %s: cv_f1=%s "
                 "baseline_f1=%s n=%s", project_id, metrics["cv_macro_f1"],
                 metrics["baseline_macro_f1"], len(samples))
    else:
        # Nothing was written, so whatever the rules read before this call still
        # governs: the stored calibration when the project has one, the defaults
        # otherwise. Reporting the constants here would name thresholds the
        # engine is not using.
        stored = _read_calibration(db, project_id)
        effective = rules.resolve_thresholds(
            stored["thresholds"] if stored else None)
        log.info("behaviour calibration refused for project %s: cv_f1=%s "
                 "baseline_f1=%s gain<%.2f", project_id,
                 metrics["cv_macro_f1"], metrics["baseline_macro_f1"],
                 BEHAVIOR_CALIB_MIN_GAIN)

    response = {
        "saved": saved,
        "accuracy": metrics["cv_accuracy"],
        "baseline_accuracy": metrics["baseline_accuracy"],
        "n_pairs": len(samples),
        "thresholds": effective,
        "metrics": metrics,
        "manual_only": manual_only,
    }
    if not saved:
        response["reason"] = "no_improvement"
    return response


def reset_behavior_calibration(db, project_id):
    """Delete the v2 calibration row and the retired v1 keys, then drop the cache.

    ``behavior_calibrations`` is the live store. The three settings keys are
    removed because the plan's reset contract says so and a project reset should
    leave nothing behind: two are the retired v1 keys (not read since S2, so
    deleting ``behavior_thresholds_global`` cannot change a decision) and
    ``behavior_calibration_<id>`` is where a pre-fix build wrote the payload.
    """
    from models import BehaviorCalibration, Setting
    deleted = (
        db.query(BehaviorCalibration)
          .filter(BehaviorCalibration.project_id == int(project_id))
          .delete()
    )
    keys = (f"behavior_calibration_{project_id}",
            f"behavior_thresholds_{project_id}",
            "behavior_thresholds_global")
    rows = db.query(Setting).filter(Setting.key.in_(keys)).all()
    for row in rows:
        db.delete(row)
    if deleted or rows:
        db.commit()
    invalidate_thresholds_cache(project_id)
    return {"status": "reset"}


def get_behavior_thresholds(db, project_id):
    """``GET /behavior/thresholds``: the live values, their source and staleness.

    ``stale`` compares the fingerprint stored with the calibration against the
    project's current labels; with no calibration it is ``false`` (there is
    nothing to be stale). ``engine`` is ``"rules"`` in this stage — S3 adds the ML
    engine — and ``excluded_classes`` names the class the rules never produce.
    """
    payload = _read_calibration(db, project_id)
    thresholds = rules.resolve_thresholds(payload["thresholds"] if payload else None)
    stale = False
    if payload is not None:
        from services.keypoint_schema_service import canonical_overrides_cached
        try:
            current = _data_fingerprint(
                _labelled_samples(db, project_id,
                                  canonical_overrides_cached(db, project_id)))
        except Exception as exc:  # a read model must not 500 on a broken row
            log.debug("staleness unavailable for project %s: %s", project_id, exc)
            current = None
        stale = bool(current is not None
                     and payload.get("data_fingerprint") not in (None, current))
    return {
        "effective": thresholds,
        "source": "calibrated" if payload is not None else "default",
        "metrics": (payload or {}).get("metrics"),
        "stale": stale,
        "engine": "rules",
        "excluded_classes": list(rules.EXCLUDED_CLASSES),
    }


def behavior_model_exists(project_id):
    """Whether a classifier artifact is on disk (S2 reports existence only)."""
    import os
    if project_id is None:
        return False
    return os.path.exists(_clf_path(project_id))


def behavior_summary(db, project_id):
    """``GET /behavior/summary``: what the settings panel needs, in one round trip.

    ``anchors_ok`` counts labelled frames the rules can measure (a nose and a
    spine): it is the honest denominator of "how much of my labelling is readable
    by the engine". Cost is O(labelled annotations) with 500-row keypoint
    chunks; a human opens this panel, not the annotation hot path.
    """
    from services.keypoint_schema_service import canonical_overrides_cached
    samples = _labelled_samples(db, project_id,
                                canonical_overrides_cached(db, project_id))
    per_class = Counter(sample["human"] for sample in samples)
    min_per_class = int(BEHAVIOR_ML_MIN_PER_CLASS)
    calibration_payload = _read_calibration(db, project_id)
    source = "calibrated" if calibration_payload is not None else "default"
    stale = False
    if calibration_payload is not None:
        stale = bool(calibration_payload.get("data_fingerprint")
                     not in (None, _data_fingerprint(samples)))
    return {
        "labeled": len(samples),
        "manual": sum(1 for s in samples if s["behavior_source"] == "manual"),
        "without_source": sum(1 for s in samples if s["behavior_source"] is None),
        "per_class": dict(sorted(per_class.items())),
        "anchors_ok": sum(1 for s in samples
                          if s["measurements"].nose_drop is not None),
        "min_per_class": min_per_class,
        "weak_classes": {cls: count for cls, count in sorted(per_class.items())
                         if count < min_per_class},
        "calibration": {"source": source, "stale": stale},
        "model": {"exists": behavior_model_exists(project_id)},
    }


def behavior_review(db, project_id, limit=100, only_disagreements=False):
    """``GET /behavior/review``: where the rules confidently disagree with a human.

    Rows are every labelled annotation of the project, each predicted by the
    live rules on the single frame (no motion: a frame has no seconds, the same
    input ``behavior_audit`` uses). A row is a disagreement when the rules
    produced a class and it differs from the human label, **or** when the human
    label is ``drink`` — the rules never produce ``drink`` (owner decision), so an
    unlabelled-by-the-engine ``drink`` is exactly what a reviewer must look at.

    Order: disagreements first, then confidence desc, then annotation id.
    ``total`` and ``disagreements`` always describe the whole set; ``limit``
    clamps ``rows`` only. Cost is O(labelled annotations), chunked at 500.
    """
    from services.keypoint_schema_service import canonical_overrides_cached
    thresholds = _get_thresholds_cached(project_id, db=db)
    samples = _labelled_samples(db, project_id,
                                canonical_overrides_cached(db, project_id))
    rows = []
    for sample in samples:
        prediction = rules.predict(sample["measurements"], thresholds)
        predicted = prediction["behavior"]
        human = sample["human"]
        disagreement = ((predicted is not None and predicted != human)
                        or human == "drink")
        if human == "drink":
            reason = "drink_not_producible"
        else:
            reason = prediction["reason"]
        rows.append({
            "annotation_id": sample["annotation_id"],
            "image_id": sample["image_id"],
            "filename": sample["filename"],
            "animal_id": sample["animal_id"],
            "human": human,
            "predicted": predicted,
            "confidence": float(prediction["confidence"] or 0.0),
            "reason": reason,
            "measurements": {
                "nose_drop": _round_measurement(sample["measurements"].nose_drop),
                "hoof_offset": _round_measurement(sample["measurements"].hoof_offset),
            },
            "disagreement": disagreement,
        })
    rows.sort(key=lambda row: (0 if row["disagreement"] else 1,
                               -row["confidence"], row["annotation_id"]))
    total = len(rows)
    disagreements = sum(1 for row in rows if row["disagreement"])
    if only_disagreements:
        rows = [row for row in rows if row["disagreement"]]
    try:
        limit = int(limit)
    except (TypeError, ValueError):
        limit = 100
    limit = max(1, min(limit, 500))
    return {"rows": rows[:limit], "total": total, "disagreements": disagreements}


def _round_measurement(value):
    return None if value is None else round(float(value), 4)



# ============================================================================
# RandomForest-классификатор поведения из скелета.
# ============================================================================
def _behavior_features(keypoints, bbox=None, canonical_by_name=None):
    """[FIX:v1341-backend] Числовой вектор признаков из keypoints.

    Точки НОРМАЛИЗУЮТСЯ относительно bbox (если передан), чтобы модель
    не зависела от абсолютных пропорций кадра. Если bbox не передан —
    используются абсолютные координаты (для обратной совместимости).

    ``canonical_by_name`` (ADR-0025) — карта проекта «имя точки → каноническое
    имя»; без неё датасет с ``p1/p2/p3`` кормил бы модель одними ``-1.0``."""
    pts = _kp_lookup(keypoints, canonical_by_name)
    if not pts:
        return None
    if bbox and bbox.get("w") and bbox.get("h"):
        _bx = float(bbox["x"]); _by = float(bbox["y"])
        _bw = float(bbox["w"]) or 1e-6
        _bh = float(bbox["h"]) or 1e-6
        def _norm(pt):
            return ((pt[0] - _bx) / _bw, (pt[1] - _by) / _bh)
    else:
        def _norm(pt):
            return pt
    names = ("nose", "head_top", "neck", "withers", "mid_spine", "hip",
             "tail_base", "hoof_FL", "hoof_FR", "hoof_RL", "hoof_RR")
    feats = []
    npts = {}
    for nm in names:
        if nm in pts:
            nx, ny = _norm(pts[nm])
            feats.extend([float(nx), float(ny)])
            npts[nm] = (nx, ny)
        else:
            feats.extend([-1.0, -1.0])
    if "nose" in npts and "withers" in npts:
        nx, ny = npts["nose"]; wx, wy = npts["withers"]
        feats.append(float(ny - wy))
        feats.append(((nx - wx) ** 2 + (ny - wy) ** 2) ** 0.5)
    else:
        feats.extend([0.0, 0.0])
    if "hoof_FL" in npts and "withers" in npts:
        feats.append(float(npts["hoof_FL"][1] - npts["withers"][1]))
    else:
        feats.append(0.0)
    return feats

def _clf_path(project_id):
    import os
    from config import MODEL_DIR
    return os.path.join(MODEL_DIR, f"behavior_clf_project_{project_id}.pkl")

def _clf_meta_path(project_id):
    import os
    from config import MODEL_DIR
    return os.path.join(MODEL_DIR, f"behavior_clf_project_{project_id}.meta.json")

def get_behavior_classifier_meta(project_id):
    """Метаданные обученного классификатора или None."""
    import os
    import json
    if project_id is None:
        return None
    mp = _clf_meta_path(project_id)
    cp = _clf_path(project_id)
    if not os.path.exists(cp):
        return None
    try:
        if os.path.exists(mp):
            with open(mp, "r", encoding="utf-8") as f:
                return json.load(f)
    except Exception:
        pass
    return {"project_id": project_id, "exists": True}

# unused `motion` param removed
def _try_classifier(project_id, keypoints, bbox, canonical_by_name=None):
    """Возвращает предсказание классификатора (>=0.6 proba) или None.

    ``canonical_by_name`` forwarded to :func:`_behavior_features`: the model
    must read the same point meanings as the rules (ADR-0025)."""
    import os
    import pickle
    if project_id is None:
        return None
    clf_path = _clf_path(project_id)
    if not os.path.exists(clf_path):
        return None
    feat = _behavior_features(keypoints, bbox, canonical_by_name)
    if feat is None:
        return None
    try:
        clf = _load_classifier_cached(clf_path)
        if clf is None:
            return None
        proba = clf.predict_proba([feat])[0]
        classes = list(clf.classes_)
        idx = int(proba.argmax())
        pred = str(classes[idx])
        conf = float(proba[idx])
        if conf < 0.6:
            return None
        return {
            "behavior": pred,
            "confidence": conf,
            "reason": f"classifier proba={conf:.2f}",
            "source": "classifier",
            "motion": None,
            "received_names": sorted(
                [p.get("name", "") for p in (keypoints or [])
                 if isinstance(p, dict)]),
        }
    except Exception:
        return None


def train_behavior_classifier(db, project_id: int) -> dict:
    """Обучает RandomForestClassifier на размеченных behavior из БД.

    Сохраняет модель в models/behavior_clf.pkl. Требует >=20 примеров
    с размеченным поведением и видимыми keypoints.
    """
    import os as _os
    import pickle as _pickle
    from config import MODEL_DIR as _MODEL_DIR
    try:
        from sklearn.ensemble import RandomForestClassifier
    except ImportError:
        return {"error": "sklearn not installed (pip install scikit-learn)"}
    from models import Annotation, Keypoint, ImageModel, Project
    rows = (db.query(Annotation)
              .join(ImageModel, Annotation.image_id == ImageModel.id)
              .filter(ImageModel.project_id == project_id,
                      ImageModel.is_deleted.is_(False),
                      Annotation.behavior.isnot(None))
              .all())
    X, y = [], []
    for a in rows:
        kps = [{"name": k.name, "x": k.x, "y": k.y,
                "visibility": k.visibility}
               for k in db.query(Keypoint)
                          .filter(Keypoint.annotation_id == a.id).all()]
        if not kps:
            continue
        feat = _behavior_features(kps,
                                  {"x": a.x, "y": a.y, "w": a.w, "h": a.h})
        if feat is None:
            continue
        X.append(feat)
        y.append(a.behavior)
    if len(X) < 20:
        return {"error": f"need >=20 annotated behaviors, got {len(X)}"}
    clf = RandomForestClassifier(n_estimators=200, random_state=42, n_jobs=-1)
    clf.fit(X, y)
    _os.makedirs(_MODEL_DIR, exist_ok=True)
    # per-project .pkl + meta.json
    path = _os.path.join(_MODEL_DIR, f"behavior_clf_project_{project_id}.pkl")
    meta_path = _os.path.join(_MODEL_DIR, f"behavior_clf_project_{project_id}.meta.json")
    with open(path, "wb") as f:
        _pickle.dump(clf, f)
    try:
        import json as _json
        from logger import utcnow as _utcnow
        _proj = (db.query(Project)
                   .filter(Project.id == project_id).first())
        with open(meta_path, "w", encoding="utf-8") as mf:
            _json.dump({
                "project_id": project_id,
                "object_class": (_proj.object_class if _proj else None),
                "n_samples": len(X),
                "classes": [str(c) for c in clf.classes_],
                "trained_at": _utcnow().isoformat(),
            }, mf, ensure_ascii=False, indent=2)
    except Exception:
        pass
    return {
        "trained": True,
        "n_samples": len(X),
        "classes": [str(c) for c in clf.classes_],
        "path": path,
    }
