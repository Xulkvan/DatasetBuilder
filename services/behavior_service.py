"""[BEHAVIOR-V2] Behaviour orchestration: measurements -> rules, and calibration.

This is the only behaviour module that touches the database. It resolves the
project's live thresholds (v2 calibration, else the ``config.py`` defaults),
measures the frame through :mod:`services.behavior_geometry`, and asks **one**
engine for a class: the project's rules, or the ML artifact of
:mod:`services.behavior_model` when the project asks for it. It also owns the
project-level read models the settings panel and the review mode need
(:func:`behavior_summary`, :func:`get_behavior_thresholds`,
:func:`behavior_review`) — each is O(labelled) in one project and chunked at 500
rows, never O(images).

The engine word (plan §2.2/§3.7)
-------------------------------
``settings`` key ``behavior_engine_<id>`` holds ``auto`` (the default), ``rules``
or ``ml``. One engine answers a project; the retired "heuristic beats a
classifier" veto and the "motion wins" early return are gone. ``auto`` uses the
model only when the artifact is loadable **and** promoted by the grouped-CV gate,
``rules`` never loads one, and ``ml`` answers ``ml_unavailable`` rather than
quietly falling back — a debug switch must not mix two sources. A model below
``BEHAVIOR_ML_MIN_PROBA`` abstains, which under ``auto`` means the rules answer.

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
    BEHAVIOR_CALIB_MIN_GAIN, BEHAVIOR_ML_MIN_PER_CLASS, BEHAVIOR_ML_MIN_SAMPLES,
    # The legacy heuristic below reads these; they are kept so its numbers and
    # `scripts/behavior_eval.py --engine legacy` stay byte-identical.
    BEHAVIOR_DRINK_NOSE_Y, BEHAVIOR_EAT_HEAD_TILT, BEHAVIOR_EAT_MID_OFFSET,
    BEHAVIOR_EAT_HEAD_BELOW_SPINE, BEHAVIOR_HOOF_OFFSET_STAND, BEHAVIOR_BODY_H_STAND,
    BEHAVIOR_WALK_DELTA, BEHAVIOR_ACTIVE_DELTA,
    BEHAVIOR_ACTIVE_DELTA_PER_FRAME, BEHAVIOR_ACTIVE_BBOX_RATIO,
)
from services import behavior_model, behavior_rules as rules
from services.behavior_geometry import measure
from services.keypoint_aliases import canonical_keypoints

log = logging.getLogger("db")

# Кэш выбранного движка и порогов; pickle-кэш живёт в services.behavior_model
import threading as _threading
import time as _time_mod
_ENGINE_CACHE: dict = {}
_ENGINE_CACHE_LOCK = _threading.Lock()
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

    The engine word goes with them: both caches are project-scoped settings that
    ``services.project_service._purge_projects`` already invalidates through this
    function, and a reused project id must not inherit the deleted project's
    engine (the same defect the thresholds cache had). Dropping the entry costs
    one settings read, never a stored value.
    """
    with _THRESHOLDS_CACHE_LOCK:
        if project_id is None:
            _THRESHOLDS_CACHE.clear()
        else:
            _THRESHOLDS_CACHE.pop(project_id, None)
    invalidate_engine_cache(project_id)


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


# ============================================================================
# Engine selection (plan §2.2/§3.7): one answer per project, no veto.
# ============================================================================
#: The words ``behavior_engine_<id>`` accepts, first one is the default.
ENGINE_CHOICES: tuple[str, ...] = ("auto", "rules", "ml")
DEFAULT_ENGINE = "auto"


class BehaviorEngineError(Exception):
    """A refused engine change: ``status_code`` and the body the router returns.

    ``400`` for a word outside :data:`ENGINE_CHOICES`, ``409`` for ``ml`` on a
    project without a loadable artifact — a state conflict, not malformed input.
    """

    def __init__(self, status_code: int, body: dict) -> None:
        self.status_code = int(status_code)
        self.body = dict(body)
        super().__init__(str(body.get("key") or "engine_refused"))


def _engine_key(project_id) -> str:
    return f"behavior_engine_{int(project_id)}"


def _get_engine(project_id, db=None) -> str:
    """The project's stored engine word, ``auto`` when it cannot be read.

    Without a session the answer is ``auto``: the prediction path never opens a
    connection just to read a preference. Cached for ``_THRESHOLDS_CACHE_TTL``
    like the thresholds — the pipeline predicts thousands of frames in one run
    and one settings read per frame is pointless — and dropped by
    :func:`set_project_engine`, so a switch is felt by the next prediction.
    """
    if project_id is None or db is None:
        return DEFAULT_ENGINE
    now = _time_mod.time()
    with _ENGINE_CACHE_LOCK:
        hit = _ENGINE_CACHE.get(project_id)
        if hit and (now - hit[0]) < _THRESHOLDS_CACHE_TTL:
            return hit[1]
    try:
        from services.settings_service import get_setting
        with db.begin_nested():
            stored = get_setting(db, _engine_key(project_id), DEFAULT_ENGINE)
    except Exception as exc:  # an unreadable preference must not break prediction
        log.debug("behaviour engine unreadable for project %s: %s",
                  project_id, type(exc).__name__)
        stored = DEFAULT_ENGINE
    word = stored if stored in ENGINE_CHOICES else DEFAULT_ENGINE
    with _ENGINE_CACHE_LOCK:
        _ENGINE_CACHE[project_id] = (now, word)
    return word


def invalidate_engine_cache(project_id=None):
    """Drop the cached engine word of one project, or every project's."""
    with _ENGINE_CACHE_LOCK:
        if project_id is None:
            _ENGINE_CACHE.clear()
        else:
            _ENGINE_CACHE.pop(project_id, None)


def set_project_engine(db, project_id, engine):
    """Store the project's engine word (``POST /behavior/engine``).

    Raises :class:`BehaviorEngineError` for a word outside the vocabulary (400)
    and for ``ml`` on a project with no loadable artifact (409). The stored word
    is unchanged when either fires: the panel restores its previous value.
    """
    word = engine.strip() if isinstance(engine, str) else ""
    if word not in ENGINE_CHOICES:
        raise BehaviorEngineError(
            400, {"key": "error.badEngine", "fallback": "Unknown engine"})
    if word == "ml" and behavior_model.load_model(project_id) is None:
        raise BehaviorEngineError(
            409, {"key": "error.mlUnavailable", "fallback": "No trained model"})
    from services.settings_service import set_setting
    set_setting(db, _engine_key(project_id), word)
    invalidate_engine_cache(project_id)
    return {"project_id": int(project_id), "engine": word}


def _engine_decision(project_id, db=None):
    """``(configured, effective, handle)`` for one project, resolved once.

    ``configured`` is the stored word; ``effective`` is what the next answer
    uses: ``ml`` for a configured ``ml`` with a loadable artifact, or ``auto``
    with a loadable **promoted** one; ``rules`` otherwise. ``handle`` is the
    loaded artifact (or ``None``) so a caller predicts without loading twice.
    """
    configured = _get_engine(project_id, db=db)
    if configured == "rules":
        return configured, "rules", None
    handle = behavior_model.load_model(project_id)
    if configured == "ml":
        return configured, ("ml" if handle is not None else "rules"), handle
    promoted = handle is not None and handle.promoted
    return configured, ("ml" if promoted else "rules"), handle


def _answer_from_engine(measured, rules_answer, decision):
    """One answer dict (``behavior``, ``confidence``, ``reason``, ``source``,
    ``engine``) for the project's engine.

    ``engine=ml`` never falls back to the rules: no artifact, or an artifact
    whose confidence is below the floor, answers ``ml_unavailable``. Under
    ``auto`` an abstaining model is not an error — the rules answer, and they
    name themselves.
    """
    configured, effective, handle = decision
    if effective == "ml" and handle is not None:
        model_answer = handle.predict(measured)
        if model_answer is not None:
            return {
                "behavior": model_answer["behavior"],
                "confidence": model_answer["confidence"],
                "reason": "classifier proba=%.2f" % model_answer["confidence"],
                "source": "classifier",
                "engine": "ml",
            }
    if configured == "ml":
        return {
            "behavior": None,
            "confidence": 0.0,
            "reason": "ml_unavailable",
            "source": "classifier",
            "engine": "ml",
        }
    return {
        "behavior": rules_answer["behavior"],
        "confidence": rules_answer["confidence"],
        "reason": rules_answer["reason"],
        "source": "rules",
        "engine": "rules",
    }


# public wrapper
def predict_behavior_from_keypoints(keypoints, motion=None, bbox=None, thresholds=None, project_id=None, db=None):
    """Behaviour of one annotated animal, from the project's chosen engine.

    ``thresholds is None`` means "use the project's live thresholds"
    (``_get_thresholds_cached``: the v2 calibration, else the defaults). An
    explicit dict is the caller's own and is overlaid on the defaults, so
    ``thresholds={}`` still means "defaults" and a retired v1 dict changes
    nothing.

    The response keeps every key it shipped with (``behavior``, ``confidence``,
    ``reason``, ``motion``, ``diag``, ``received_names``, ``deprecated``,
    ``warning``) and reports ``source`` (``rules``/``classifier``) and ``engine``
    (``rules``/``ml``) — plan §3.7. ``diag`` always describes the frame
    (``diag.bbox_provided`` included), whichever engine answered.

    Which engine answers is ``_engine_decision``: ``auto`` (the model only when
    it is loadable *and* promoted), ``rules`` (never a model) or ``ml`` (the
    model, or ``ml_unavailable``). Two sources never mix, and no confidence vetos
    another engine (plan §2.2).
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
    rules_answer = rules.predict(measured, resolved)
    answer = _answer_from_engine(measured, rules_answer,
                                 _engine_decision(project_id, db))
    result = {
        "behavior": answer["behavior"],
        "confidence": answer["confidence"],
        "reason": answer["reason"],
        "source": answer["source"],
        "engine": answer["engine"],
        "diag": dict(rules_answer["diag"], bbox_provided=bbox is not None),
        "motion": _motion_block(motion, resolved),
        "received_names": list(measured.visible),
    }

    if answer["engine"] == "ml":
        # The shipped classifier branch always named it; keep it explicit.
        result["deprecated"] = bbox is None
    elif bbox is None:
        result["deprecated"] = True
        if answer["source"] == "rules":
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
    nothing to be stale). ``engine`` is the **effective** engine the next
    prediction would use (plan §3.7), and ``excluded_classes`` names the class
    the rules never produce.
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
    _configured, effective, _handle = _engine_decision(project_id, db)
    return {
        "effective": thresholds,
        "source": "calibrated" if payload is not None else "default",
        "metrics": (payload or {}).get("metrics"),
        "stale": stale,
        "engine": effective,
        "excluded_classes": list(rules.EXCLUDED_CLASSES),
    }


def behavior_summary(db, project_id):
    """``GET /behavior/summary``: what the settings panel needs, in one round trip.

    ``anchors_ok`` counts labelled frames the rules can measure (a nose and a
    spine): it is the honest denominator of "how much of my labelling is readable
    by the engine". ``engine`` names the stored word and the one the next
    prediction would use; ``model`` is the artifact report. Cost is O(labelled
    annotations) with 500-row keypoint chunks plus one fingerprint query; a human
    opens this panel, not the annotation hot path.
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
    configured, effective, _handle = _engine_decision(project_id, db)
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
        "engine": {"configured": configured, "effective": effective},
        "model": _summary_model(project_id, db),
    }


def _summary_model(project_id, db):
    """The panel's model line: the same seven keys whether or not one is trained.

    A fixed key set is what lets the panel read `summary.model.stale` without a
    branch; `exists: false` carries the "nothing trained" state and every other
    field is its falsy value (or `None`) — the brief's contract example.
    """
    try:
        report = behavior_model.classifier_report(
            project_id, current_fingerprint=_label_fingerprint(db, project_id))
    except Exception as exc:  # a read model must not 500 on a broken row
        log.debug("model report unavailable for project %s: %s",
                  project_id, type(exc).__name__)
        report = behavior_model.classifier_report(project_id)
    return {
        "exists": bool(report.get("exists")),
        "stale": bool(report.get("stale")),
        "outdated": bool(report.get("outdated")),
        "promoted": bool(report.get("promoted")),
        "version": report.get("version"),
        "reason": report.get("reason"),
        "metrics": report.get("metrics"),
    }


def behavior_review(db, project_id, limit=100, only_disagreements=False):
    """``GET /behavior/review``: where the engine confidently disagrees with a human.

    Rows are every labelled annotation of the project, each predicted by the
    project's **effective engine** on the single frame (no motion: a frame has no
    seconds, the same input ``behavior_audit`` uses), so with a promoted model a
    row can say ``classifier proba=0.87``. A row is a disagreement when the engine
    produced a class and it differs from the human label, **or** when the human
    label is ``drink`` — the rules never produce ``drink`` (owner decision), so an
    unlabelled-by-the-engine ``drink`` is exactly what a reviewer must look at.

    Order: disagreements first, then confidence desc, then annotation id.
    ``total`` and ``disagreements`` always describe the whole set; ``limit``
    clamps ``rows`` only. ``measurements`` stays the rules' two numbers, so the
    panel compares like with like. Cost is O(labelled annotations), chunked at 500.
    """
    from services.keypoint_schema_service import canonical_overrides_cached
    thresholds = _get_thresholds_cached(project_id, db=db)
    decision = _engine_decision(project_id, db)
    samples = _labelled_samples(db, project_id,
                                canonical_overrides_cached(db, project_id))
    rows = []
    for sample in samples:
        answer = _answer_from_engine(sample["measurements"],
                                     rules.predict(sample["measurements"], thresholds),
                                     decision)
        predicted = answer["behavior"]
        human = sample["human"]
        disagreement = ((predicted is not None and predicted != human)
                        or human == "drink")
        if human == "drink":
            reason = "drink_not_producible"
        else:
            reason = answer["reason"]
        rows.append({
            "annotation_id": sample["annotation_id"],
            "image_id": sample["image_id"],
            "filename": sample["filename"],
            "animal_id": sample["animal_id"],
            "human": human,
            "predicted": predicted,
            "confidence": float(answer["confidence"] or 0.0),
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
# [BEHAVIOR-V2] The ML training set, the label fingerprint and the model report.
# The estimator, the cross-validation and the artifact live in
# services/behavior_model; the database read stays here, the only DB module.
# ============================================================================
def _label_fingerprint(db, project_id):
    """``sha256`` over ``id:label:source`` of the project's labelled annotations.

    The same string :func:`_data_fingerprint` hashes, computed without measuring
    a frame: the ML ``outdated`` hint compares "the labels the fit saw" with "the
    labels the project has" and needs no keypoints. Cost is one query over the
    project's labelled annotations, not one per label.
    """
    import hashlib
    from models import Annotation, ImageModel
    rows = (db.query(Annotation.id, Annotation.behavior, Annotation.behavior_source)
              .join(ImageModel, Annotation.image_id == ImageModel.id)
              .filter(ImageModel.project_id == project_id,
                      ImageModel.is_deleted.is_(False),
                      Annotation.behavior.isnot(None))
              .all())
    lines = sorted(f"{int(annotation_id)}:{label}:{source or ''}"
                   for annotation_id, label, source in rows)
    return hashlib.sha256("\n".join(lines).encode("utf-8")).hexdigest()


def count_trainable_labels(db, project_id) -> int:
    """How many labels *could* train, counted without measuring a frame.

    The sample ceiling (``config.BEHAVIOR_ML_MAX_SAMPLES``) guards the request
    path: reading and measuring 12 000 labels only to refuse them is work any
    ``model.manage`` caller can repeat at will, so the refusal happens on a
    ``COUNT(*)`` first. The count applies the same source filter as
    :func:`ml_training_set` — ``manual`` or no source, never the machine's own
    answers — and is an **upper bound** of the fit's sample count: the "has a
    visible keypoint" test needs the rows to be read, and the exact check stays
    in front of the fit as well. So a project only gets refused here when even
    the bound exceeds the ceiling.
    """
    from sqlalchemy import func, or_
    from models import Annotation, ImageModel
    return int((db.query(func.count(Annotation.id))
                  .join(ImageModel, Annotation.image_id == ImageModel.id)
                  .filter(ImageModel.project_id == project_id,
                          ImageModel.is_deleted.is_(False),
                          Annotation.behavior.isnot(None),
                          or_(Annotation.behavior_source.is_(None),
                              Annotation.behavior_source == "manual"))
                  .scalar()) or 0)


def ml_training_set(db, project_id):
    """The rows :func:`services.behavior_model.train` may fit on, and its flags.

    Only ``manual`` labels and rows with **no** source (projects that predate
    ``Annotation.behavior_source``) are trainable: a ``heuristic``/``classifier``
    label is the machine's own answer, and training on it would teach the model
    to copy the engine it exists to beat. A frame with no visible keypoint has no
    evidence at all and is not a sample either (plan S3, step 1).

    ``manual_only`` becomes true once the project has
    ``BEHAVIOR_ML_MIN_SAMPLES`` manual labels; the human set then wins outright,
    exactly as the calibration does at ten. ``classes`` counts the labels of the
    chosen set, which is what the weak-class refusal reports.

    Cost is O(labelled annotations) with 500-row keypoint chunks — the same read
    the calibration makes, never O(images).
    """
    from models import Project
    from services.keypoint_schema_service import canonical_overrides_cached
    labelled = _labelled_samples(db, project_id,
                                 canonical_overrides_cached(db, project_id))
    measurable = [sample for sample in labelled if sample["measurements"].visible]
    trainable = [sample for sample in measurable
                 if sample["behavior_source"] in (None, "manual")]
    manual = [sample for sample in trainable
              if sample["behavior_source"] == "manual"]
    manual_only = len(manual) >= int(BEHAVIOR_ML_MIN_SAMPLES)
    samples = manual if manual_only else trainable
    project = db.query(Project).filter(Project.id == project_id).first()
    return {
        "samples": samples,
        "trainable": trainable,
        "manual_only": manual_only,
        "n_groups": len({sample["group"] for sample in samples}),
        "classes": dict(Counter(sample["human"] for sample in samples)),
        "fingerprint": _label_fingerprint(db, project_id),
        "object_class": (project.object_class if project is not None else None),
    }


def get_behavior_classifier_meta(db, project_id):
    """``GET /behavior/classifier_meta``: what the artifact is, never a 500.

    ``outdated`` compares the fingerprint stored at training time with the
    project's current labels (a retrain hint; it does not stop the engine).
    Without a session the report still answers, with ``outdated: false`` — a read
    model must not depend on a connection it was not given.
    """
    fingerprint = None
    if db is not None:
        try:
            fingerprint = _label_fingerprint(db, project_id)
        except Exception as exc:  # a broken row must not hide a healthy artifact
            log.debug("label fingerprint unavailable for project %s: %s",
                      project_id, type(exc).__name__)
    return behavior_model.classifier_report(project_id,
                                            current_fingerprint=fingerprint)
