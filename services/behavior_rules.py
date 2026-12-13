"""[BEHAVIOR-V2] Rules v2: torso-relative measurements -> one behaviour class.

The rules read :class:`services.behavior_geometry.Measurements` and nothing else.
They know no database, no HTTP and no model: the same call answers
``POST /api/images/{id}/predict_behavior``, the offline evaluation script, the
calibration cross-validation and the "check labelling" review. Because every
number is already divided by the torso length (``services/behavior_geometry``
docstring), one threshold set works across cameras and animal sizes — that is
caught by ``tests/test_behavior_rules.py::test_scale_invariance_of_rule``.

Order (first match wins, ``docs/behavior-v2-plan.md`` §3.4)
----------------------------------------------------------
1. motion present, ``speed >= active_speed`` and
   ``displacement >= active_displacement`` -> ``active``
2. motion present, ``speed >= walk_speed`` -> ``walk``
3. ``hoof_offset < lie_hoof``, or (no hooves) ``body_extent < lie_extent``
   -> ``lie``
4. ``nose_drop >= head_down`` -> ``eat``
5. otherwise -> ``stand``

``walk`` and ``active`` can only be produced when the caller measured motion: a
single frame has no seconds, and a pose with no previous frame must not be read
as walking. ``drink`` is never produced here (owner decision, plan §2.1): ``eat``
and ``drink`` are one pose without a drinking zone, which S2 does not add. The
class stays in the dictionary, the export and manual labelling.

Missing evidence
----------------
``nose_drop is None`` means the nose or the spine is not visible. The answer is
then ``None`` with a reason, never a guess and never ``0.0`` — the caller (the
review mode) shows those frames instead of scoring them.

Cost
----
O(1) in the measurement count: six comparisons and one dict build. No I/O.

``reason`` always carries the numbers it compared (``"nose_drop=1.26 >= 1.00"``)
so the review modal and the audit can explain a disagreement to a human.
"""
from __future__ import annotations

from typing import Any, Mapping, Optional

from config import (
    BEHAVIOR_ACTIVE_DISPLACEMENT,
    BEHAVIOR_ACTIVE_SPEED,
    BEHAVIOR_HEAD_DOWN,
    BEHAVIOR_LIE_EXTENT,
    BEHAVIOR_LIE_HOOF,
    BEHAVIOR_WALK_SPEED,
)
from services.behavior_geometry import Measurements

#: The six thresholds the rules read, all from ``config.py`` so the calibration
#: grid and the defaults cannot drift apart. Keys are the wire names the
#: ``/behavior/thresholds`` response carries.
DEFAULT_THRESHOLDS: dict[str, float] = {
    "head_down": float(BEHAVIOR_HEAD_DOWN),
    "lie_hoof": float(BEHAVIOR_LIE_HOOF),
    "lie_extent": float(BEHAVIOR_LIE_EXTENT),
    "walk_speed": float(BEHAVIOR_WALK_SPEED),
    "active_speed": float(BEHAVIOR_ACTIVE_SPEED),
    "active_displacement": float(BEHAVIOR_ACTIVE_DISPLACEMENT),
}

#: Stable order for the API, the settings JSON and the review reason.
THRESHOLD_KEYS: tuple[str, ...] = tuple(DEFAULT_THRESHOLDS)

#: Classes these rules can emit. ``drink`` is deliberately absent.
PRODUCIBLE_CLASSES: tuple[str, ...] = ("stand", "lie", "eat", "walk", "active")

#: Classes that exist in the data but are never produced by this engine.
EXCLUDED_CLASSES: tuple[str, ...] = ("drink",)

#: Fixed per branch: a UI hint and an audit sort key, never a veto. A rule that
#: matched is a fact about the measurement, not a probability.
CONFIDENCE: dict[str, float] = {
    "active": 0.75,
    "walk": 0.72,
    "lie": 0.78,
    "eat": 0.80,
    "stand": 0.60,
}


def resolve_thresholds(thresholds: Optional[Mapping[str, Any]] = None) -> dict[str, float]:
    """The six live thresholds, defaults overlaid with ``thresholds``.

    Unknown keys are dropped, and so are the retired v1 names
    (``drink_thr``, ``active_delta``, ``active_per_frame``,
    ``active_bbox_ratio``): a stored legacy JSON must not change a decision
    (acceptance 3). A non-numeric or ``None`` value falls back to the default
    instead of raising inside a prediction.
    """
    resolved = dict(DEFAULT_THRESHOLDS)
    if not thresholds:
        return resolved
    for key in THRESHOLD_KEYS:
        value = thresholds.get(key)
        if value is None:
            continue
        try:
            resolved[key] = float(value)
        except (TypeError, ValueError):
            continue
    return resolved


def _round(value: Optional[float], digits: int = 4) -> Optional[float]:
    return None if value is None else round(float(value), digits)


def _diag(m: Measurements) -> dict[str, Any]:
    """Every measured number, so a disagreement can be explained without a profiler."""
    return {
        "body_len": _round(m.body_len),
        "nose_drop": _round(m.nose_drop),
        "nose_forward": _round(m.nose_forward),
        "head_drop": _round(m.head_drop),
        "head_clearance": _round(m.head_clearance),
        "hoof_offset": _round(m.hoof_offset),
        "body_extent": _round(m.body_extent),
        "spine_tilt": _round(m.spine_tilt),
        "speed": _round(m.speed),
        "displacement": _round(m.displacement),
        "visible": list(m.visible),
        "missing": list(m.missing),
        "quality": _round(m.quality),
    }


def _answer(behavior: Optional[str], reason: str, diag: dict[str, Any]) -> dict[str, Any]:
    return {
        "behavior": behavior,
        "confidence": CONFIDENCE.get(behavior or "", 0.0),
        "reason": reason,
        "diag": diag,
    }


def predict(m: Measurements, thresholds: Optional[Mapping[str, Any]] = None) -> dict[str, Any]:
    """One class for one measurement. See the module docstring for the order."""
    t = resolve_thresholds(thresholds)
    diag = _diag(m)

    if not m.visible:
        return _answer(None, "no_visible_keypoints", diag)
    if m.nose_drop is None:
        # Nose or spine absent: the two classes this engine owns are unreadable.
        return _answer(None, "need_nose_and_spine", diag)

    speed = m.speed
    displacement = m.displacement
    has_motion = speed is not None or displacement is not None

    if (has_motion and speed is not None and speed >= t["active_speed"]
            and displacement is not None
            and displacement >= t["active_displacement"]):
        return _answer(
            "active",
            f"speed={speed:.2f} >= {t['active_speed']:.2f}, "
            f"displacement={displacement:.2f} >= {t['active_displacement']:.2f}",
            diag)

    if has_motion and speed is not None and speed >= t["walk_speed"]:
        return _answer("walk", f"speed={speed:.2f} >= {t['walk_speed']:.2f}", diag)

    if m.hoof_offset is not None:
        if m.hoof_offset < t["lie_hoof"]:
            return _answer("lie",
                           f"hoof_offset={m.hoof_offset:.2f} < {t['lie_hoof']:.2f}",
                           diag)
    elif m.body_extent is not None and m.body_extent < t["lie_extent"]:
        return _answer("lie",
                       f"body_extent={m.body_extent:.2f} < {t['lie_extent']:.2f}",
                       diag)

    if m.nose_drop >= t["head_down"]:
        return _answer("eat",
                       f"nose_drop={m.nose_drop:.2f} >= {t['head_down']:.2f}",
                       diag)

    # Stand is "the hooves were measured and the nose was not down"; the reason
    # leads with the leg number the shipped reason led with, because that is the
    # measurement a reader checks first on a standing animal.
    if m.hoof_offset is not None:
        reason = (f"hoof_offset={m.hoof_offset:.2f} >= {t['lie_hoof']:.2f}, "
                  f"nose_drop={m.nose_drop:.2f} < {t['head_down']:.2f}")
    else:
        reason = f"nose_drop={m.nose_drop:.2f} < {t['head_down']:.2f}"
    return _answer("stand", reason, diag)
