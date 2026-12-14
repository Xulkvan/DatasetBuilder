"""[BEHAVIOR-V2] Behaviour measurements: ``(keypoints, bbox, motion)`` -> numbers.

One deterministic implementation of "what the pig's skeleton looks like". It
knows nothing about the database, the rules or HTTP: ``services.behavior_rules``
(S2) reads :class:`Measurements`, the ML artifact (S3) reads
:func:`feature_vector`, and no caller re-implements the maths.

Units
-----
* ``body_len`` is a fraction of the frame: the withers -> hip distance, or
  ``0.6 * hypot(bbox.w, bbox.h)`` when those two anchors are not visible.
* Every pose number is expressed **in torso lengths**, so the same animal on a
  frame where it looks twice as small yields the same value. Scale and shift
  invariance are what make one threshold set usable across cameras.
* ``speed`` is torso lengths per second, ``displacement`` is torso lengths.
  Seconds come from ``motion["dt_sec"]``, else ``frame_gap / motion["fps"]``,
  else ``frame_gap`` frames — the same order ``services.motion_service`` uses.

Evidence
--------
``services.keypoint_aliases.canonical_keypoints`` drops points below visibility
0.5 and translates dataset names to the canonical vocabulary; the project's
explicit ``canonical_by_name`` map (ADR-0025) wins over the name matcher. This
module never re-implements that matcher, so a mapped dataset measures the same
as a canonical one.

Missing evidence is ``None``, never ``0.0``: "the nose is not visible" and "the
nose sits exactly on the spine" must not collapse into one number, because the
rules distinguish them (``need_nose_and_spine`` vs ``stand``).

Cost
----
O(n log n) in the keypoints of one annotation (medians over at most four spine
anchors); no I/O, no allocation beyond the frozen dataclass and its tuples.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any, Iterable, Mapping, Optional, Sequence

from config import BEHAVIOR_FEATURE_SCHEMA_VERSION
from services.keypoint_aliases import canonical_keypoints

#: Version of the numeric contract below. The ML artifact (S3) refuses to load
#: when its metadata disagrees, so this number may only move with a new stage.
FEATURE_SCHEMA_VERSION = BEHAVIOR_FEATURE_SCHEMA_VERSION

#: Spine anchors: their median is the body axis. Ordered for readability only;
#: every value is order-independent.
SPINE_NAMES: tuple[str, ...] = ("withers", "mid_spine", "hip", "tail_base")

#: Leg anchors, most distal first: hooves, then knees, then hocks. The first
#: group with at least one visible point wins, so a frame with only one hoof
#: still measures instead of falling back to the bbox.
LEG_GROUPS: tuple[str, ...] = ("hoof", "knee", "hock")
LEG_SIDES: tuple[str, ...] = ("FL", "FR", "RL", "RR")

#: The anchors the rules and the ML model look for. Anything absent here is
#: reported in :attr:`Measurements.missing`.
EXPECTED_POINTS: tuple[str, ...] = (
    ("nose", "head_top", "neck") + SPINE_NAMES
    + tuple(f"hoof_{side}" for side in LEG_SIDES)
)

#: Numeric fields of :class:`Measurements`, in the one stable order that
#: :func:`feature_names` and :func:`feature_vector` share. Metadata
#: (``visible``, ``missing``, ``quality``) is deliberately not a feature.
_FEATURE_FIELDS: tuple[str, ...] = (
    "body_len",
    "nose_drop",
    "nose_forward",
    "head_drop",
    "head_clearance",
    "hoof_offset",
    "body_extent",
    "spine_tilt",
    "speed",
    "displacement",
    "cx",
    "cy",
    "w",
    "h",
    "aspect",
)

_NAN = float("nan")


@dataclass(frozen=True)
class Measurements:
    """One annotation measured once. Immutable so two callers cannot drift.

    ``body_len`` and ``cx/cy/w/h/aspect`` are fractions of the frame; the
    remaining numbers are ratios to ``body_len`` (``spine_tilt`` is radians).
    A ``None`` means "the anchors for this number are not visible".
    """

    body_len: Optional[float] = None      # torso length, fraction of the frame
    nose_drop: Optional[float] = None     # (nose_y - spine_y) / body_len
    nose_forward: Optional[float] = None  # (nose_x - spine_x) / body_len
    head_drop: Optional[float] = None     # (nose_y - withers|neck_y) / body_len
    head_clearance: Optional[float] = None  # (leg_y - nose_y) / body_len
    hoof_offset: Optional[float] = None   # (leg_y - spine_y) / body_len
    body_extent: Optional[float] = None   # spine+legs vertical span / body_len
    spine_tilt: Optional[float] = None    # radians, hip -> withers
    speed: Optional[float] = None         # torso lengths / second
    displacement: Optional[float] = None  # torso lengths
    cx: Optional[float] = None
    cy: Optional[float] = None
    w: Optional[float] = None
    h: Optional[float] = None
    aspect: Optional[float] = None
    visible: tuple[str, ...] = ()
    missing: tuple[str, ...] = ()
    quality: float = 0.0                  # 0..1, share of mandatory anchors


def feature_names() -> tuple[str, ...]:
    """The feature order the ML artifact is trained and loaded with."""
    return _FEATURE_FIELDS


def feature_vector(m: Measurements) -> list[float]:
    """Numeric vector in :func:`feature_names` order; ``None`` becomes ``nan``.

    ``nan`` rather than ``0.0`` so the imputer of the model (S3) can tell "this
    anchor is missing" from "this anchor is at the origin" — a zero would teach
    it a pose that no annotation has.
    """
    out: list[float] = []
    for name in _FEATURE_FIELDS:
        value = getattr(m, name)
        out.append(_NAN if value is None else float(value))
    return out


def _mean(values: Sequence[float]) -> Optional[float]:
    return sum(values) / len(values) if values else None


def _bbox_geometry(
    bbox: Optional[Mapping[str, Any]],
    points: Mapping[str, tuple[float, float]],
) -> tuple[Optional[float], Optional[float], Optional[float], Optional[float],
           Optional[float]]:
    """``cx, cy, w, h, aspect`` — from the bbox, else from the visible points.

    A bbox that is absent, incomplete or non-numeric is treated as absent: a
    malformed frame must not raise inside a prediction. ``aspect`` is ``None``
    when the height is zero, because a degenerate frame has no ratio.
    """
    if bbox is not None:
        try:
            bx = float(bbox["x"])
            by = float(bbox["y"])
            bw = float(bbox["w"])
            bh = float(bbox["h"])
        except (KeyError, TypeError, ValueError):
            pass
        else:
            aspect = (bw / bh) if bh > 0 else None
            return bx + bw / 2.0, by + bh / 2.0, bw, bh, aspect
    if not points:
        return None, None, None, None, None
    xs = [pt[0] for pt in points.values()]
    ys = [pt[1] for pt in points.values()]
    w = max(xs) - min(xs)
    h = max(ys) - min(ys)
    aspect = (w / h) if h > 0 else None
    return min(xs) + w / 2.0, min(ys) + h / 2.0, w, h, aspect


def _dt_sec(motion: Optional[Mapping[str, Any]]) -> Optional[float]:
    """Seconds between the two frames a ``motion`` block describes."""
    if not motion:
        return None
    try:
        dt = motion.get("dt_sec")
        if dt is not None and float(dt) > 0:
            return float(dt)
    except (TypeError, ValueError):
        pass
    try:
        gap = int(motion.get("frame_gap") or 0)
    except (TypeError, ValueError):
        return None
    if gap <= 0:
        return None
    try:
        fps = motion.get("fps")
        fps_value = float(fps) if fps is not None else 0.0
    except (TypeError, ValueError):
        fps_value = 0.0
    return (gap / fps_value) if fps_value > 0 else float(gap)


def measure(
    keypoints: Optional[Iterable[Any]],
    bbox: Optional[Mapping[str, Any]] = None,
    motion: Optional[Mapping[str, Any]] = None,
    canonical_by_name: Optional[dict[str, str]] = None,
) -> Measurements:
    """Measure one annotation. Pure, deterministic, no database.

    ``keypoints`` accepts dicts and ORM ``Keypoint`` rows alike (the matcher
    owns that), so the HTTP path, the pipeline and the offline eval script all
    produce the same numbers from the same rows.
    """
    points = canonical_keypoints(
        keypoints or (), aggregate=True, canonical_by_name=canonical_by_name)
    visible = tuple(sorted(points))
    missing = tuple(name for name in EXPECTED_POINTS if name not in points)

    spine = [points[name] for name in SPINE_NAMES if name in points]
    spine_x = _median([pt[0] for pt in spine])
    spine_y = _median([pt[1] for pt in spine])

    legs: list[tuple[float, float]] = []
    for group in LEG_GROUPS:
        legs = [points[f"{group}_{side}"]
                for side in LEG_SIDES if f"{group}_{side}" in points]
        if legs:
            break
    leg_y = _mean([pt[1] for pt in legs])

    withers = points.get("withers")
    hip = points.get("hip")
    nose = points.get("nose")
    head_ref = withers if withers is not None else points.get("neck")

    cx, cy, width, height, aspect = _bbox_geometry(bbox, points)

    if withers is not None and hip is not None:
        body_len: Optional[float] = math.hypot(withers[0] - hip[0],
                                               withers[1] - hip[1])
    elif width is not None and height is not None and (width > 0 or height > 0):
        body_len = 0.6 * math.hypot(width, height)
    else:
        body_len = None
    # A zero torso would make every ratio infinite; treat it as unmeasured.
    length = body_len if (body_len is not None and body_len > 0) else None
    body_len = length

    def _over_length(dy: Optional[float]) -> Optional[float]:
        return (dy / length) if (dy is not None and length) else None

    nose_drop = None
    nose_forward = None
    head_drop = None
    head_clearance = None
    hoof_offset = None
    body_extent = None
    spine_tilt = None

    if nose is not None:
        if spine_y is not None:
            nose_drop = _over_length(nose[1] - spine_y)
        if spine_x is not None:
            nose_forward = _over_length(nose[0] - spine_x)
        if head_ref is not None:
            head_drop = _over_length(nose[1] - head_ref[1])
        if leg_y is not None:
            head_clearance = _over_length(leg_y - nose[1])
    if leg_y is not None and spine_y is not None:
        hoof_offset = _over_length(leg_y - spine_y)

    span_ys = [pt[1] for pt in spine] + [pt[1] for pt in legs]
    if span_ys:
        body_extent = _over_length(max(span_ys) - min(span_ys))
    if withers is not None and hip is not None:
        spine_tilt = math.atan2(withers[1] - hip[1], withers[0] - hip[0])

    dt_sec = _dt_sec(motion)
    displacement = None
    speed = None
    if motion and length:
        try:
            delta = float(motion.get("delta") or 0.0)
        except (TypeError, ValueError):
            delta = 0.0
        displacement = delta / length
        if dt_sec:
            speed = displacement / dt_sec

    anchors = (nose is not None, bool(spine), length is not None)
    quality = sum(1 for present in anchors if present) / 3.0

    return Measurements(
        body_len=body_len,
        nose_drop=nose_drop,
        nose_forward=nose_forward,
        head_drop=head_drop,
        head_clearance=head_clearance,
        hoof_offset=hoof_offset,
        body_extent=body_extent,
        spine_tilt=spine_tilt,
        speed=speed,
        displacement=displacement,
        cx=cx,
        cy=cy,
        w=width,
        h=height,
        aspect=aspect,
        visible=visible,
        missing=missing,
        quality=quality,
    )


def _median(values: Sequence[float]) -> Optional[float]:
    if not values:
        return None
    ordered = sorted(values)
    middle = len(ordered) // 2
    if len(ordered) % 2:
        return float(ordered[middle])
    return (ordered[middle - 1] + ordered[middle]) / 2.0
