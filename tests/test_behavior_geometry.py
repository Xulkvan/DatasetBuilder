"""[BEHAVIOR-V2] services/behavior_geometry: the measurement layer.

Every test here pins one property the rules (S2) and the ML model (S3) rely on:
scale and shift invariance, honest ``None`` for missing anchors, one stable
feature order, and seconds (not frames) in ``speed``.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

import pytest

from services.behavior_geometry import (
    FEATURE_SCHEMA_VERSION,
    Measurements,
    feature_names,
    feature_vector,
    measure,
)
from services.keypoint_aliases import canonical_keypoints

FIXTURE = Path(__file__).resolve().parent / "fixtures" / "behavior_project31.json"
SPINE_NAMES = {"withers", "mid_spine", "hip", "tail_base"}


def kp(name, x, y, visibility=1.0):
    return {"name": name, "x": x, "y": y, "visibility": visibility}


#: A standing pig with every anchor the rules may look for. The nose sits
#: above the spine, the hooves far below it, so ``nose_drop`` is small and
#: ``hoof_offset`` is large.
STAND_RIG = [
    kp("nose", 0.42, 0.42),
    kp("head_top", 0.38, 0.36),
    kp("neck", 0.48, 0.38),
    kp("withers", 0.55, 0.36),
    kp("mid_spine", 0.62, 0.38),
    kp("hip", 0.75, 0.40),
    kp("tail_base", 0.80, 0.40),
    kp("hoof_FL", 0.55, 0.74),
    kp("hoof_FR", 0.57, 0.75),
    kp("hoof_RL", 0.73, 0.76),
    kp("hoof_RR", 0.75, 0.77),
]
STAND_BBOX = {"x": 0.30, "y": 0.30, "w": 0.55, "h": 0.52}


def _scaled(points, factor):
    return [kp(p["name"], p["x"] * factor, p["y"] * factor, p["visibility"])
            for p in points]


def _scaled_bbox(bbox, factor):
    return {key: bbox[key] * factor for key in ("x", "y", "w", "h")}


def _shifted(points, delta):
    return [kp(p["name"], p["x"] - delta, p["y"] - delta, p["visibility"])
            for p in points]


def _with(point_name, **changes):
    out = []
    for point in STAND_RIG:
        if point["name"] == point_name:
            out.append({**point, **changes})
        else:
            out.append(dict(point))
    return out


class TestMeasurementInvariance:
    def test_scale_does_not_change_pose_ratios(self):
        """The same pose twice as small measures the same (Review Focus 1)."""
        base = measure(STAND_RIG, STAND_BBOX)
        half = measure(_scaled(STAND_RIG, 0.5), _scaled_bbox(STAND_BBOX, 0.5))

        for field in ("nose_drop", "hoof_offset", "body_extent", "nose_forward",
                      "head_drop", "head_clearance"):
            assert getattr(half, field) == pytest.approx(
                getattr(base, field), abs=1e-9), field
        assert half.body_len == pytest.approx(base.body_len * 0.5, abs=1e-12)

    def test_shift_does_not_change_pose_ratios(self):
        """A translated frame measures the same pose (Review Focus 1)."""
        base = measure(STAND_RIG, STAND_BBOX)
        moved_bbox = {"x": STAND_BBOX["x"] - 0.1, "y": STAND_BBOX["y"] - 0.1,
                      "w": STAND_BBOX["w"], "h": STAND_BBOX["h"]}
        moved = measure(_shifted(STAND_RIG, 0.1), moved_bbox)

        for field in ("nose_drop", "hoof_offset", "body_extent", "nose_forward",
                      "spine_tilt", "head_clearance"):
            assert getattr(moved, field) == pytest.approx(
                getattr(base, field), abs=1e-9), field


class TestMissingAnchors:
    def test_lost_withers_falls_back_to_the_bbox(self):
        """``withers`` at visibility 0 is reported, not fatal (Review Focus 2)."""
        m = measure(_with("withers", visibility=0.0), STAND_BBOX)

        assert "withers" in m.missing
        assert m.body_len == pytest.approx(
            0.6 * math.hypot(STAND_BBOX["w"], STAND_BBOX["h"]), abs=1e-12)
        assert m.nose_drop is not None, "hip is still visible, so the nose can be measured"
        assert m.spine_tilt is None, "tilt needs withers and hip"

    def test_invisible_point_is_ignored(self):
        """visibility 0.4 is below the matcher's 0.5 floor: not evidence."""
        m = measure(_with("hip", visibility=0.4), STAND_BBOX)

        assert "hip" in m.missing
        assert "hip" not in m.visible
        assert m.spine_tilt is None

    def test_empty_input_measures_nothing(self):
        m = measure([], None, None)

        for field in feature_names():
            assert getattr(m, field) is None, field
        assert m.quality == 0.0
        assert m.visible == ()
        assert all(math.isnan(value) for value in feature_vector(m))

    def test_degenerate_bbox_does_not_divide_by_zero(self):
        points = [kp("nose", 0.4, 0.4), kp("mid_spine", 0.5, 0.4)]
        m = measure(points, {"x": 0.1, "y": 0.1, "w": 0.0, "h": 0.0})

        assert m.body_len is None
        assert m.aspect is None
        assert m.nose_drop is None
        assert m.quality < 1.0


class TestCanonicalNames:
    def test_canonical_map_measures_a_mapped_dataset(self):
        """``p1/p2/p3`` + the ADR-0025 map measure as nose/withers/hip."""
        mapped = [kp("p1", 0.42, 0.42), kp("p2", 0.55, 0.36), kp("p3", 0.75, 0.40)]
        canonical_by_name = {"p1": "nose", "p2": "withers", "p3": "hip"}

        m = measure(mapped, canonical_by_name=canonical_by_name)
        reference = measure([kp("nose", 0.42, 0.42), kp("withers", 0.55, 0.36),
                             kp("hip", 0.75, 0.40)])

        assert set(m.visible) == {"nose", "withers", "hip"}
        assert m.body_len == pytest.approx(reference.body_len, abs=1e-12)
        assert m.nose_drop == pytest.approx(reference.nose_drop, abs=1e-12)

    def test_unknown_points_are_not_evidence(self):
        m = measure([kp("kp_1", 0.4, 0.3), kp("kp_2", 0.8, 0.4)])

        assert m.visible == ()
        assert m.quality == 0.0


class TestTime:
    def test_speed_uses_dt_sec_from_motion(self):
        """delta 0.1 over 2 s with a 0.2 torso = 0.25 torso lengths/second."""
        points = [kp("nose", 0.5, 0.4), kp("withers", 0.5, 0.4),
                  kp("hip", 0.5, 0.6)]
        m = measure(points, motion={"delta": 0.1, "frame_gap": 2, "dt_sec": 2.0})

        assert m.body_len == pytest.approx(0.2, abs=1e-12)
        assert m.displacement == pytest.approx(0.5, abs=1e-9)
        assert m.speed == pytest.approx(0.25, abs=1e-9)

    def test_speed_falls_back_to_frame_gap_over_fps(self):
        """No ``dt_sec``: 2 frames at 2 fps are 1 s, so the same delta is faster."""
        points = [kp("nose", 0.5, 0.4), kp("withers", 0.5, 0.4),
                  kp("hip", 0.5, 0.6)]
        m = measure(points, motion={"delta": 0.1, "frame_gap": 2, "fps": 2.0})

        assert m.speed == pytest.approx(0.5, abs=1e-9)

    def test_no_motion_means_no_speed(self):
        m = measure(STAND_RIG, STAND_BBOX)

        assert m.speed is None
        assert m.displacement is None


class TestFeatureOrder:
    def test_vector_matches_names(self):
        m = measure(STAND_RIG, STAND_BBOX)
        names = feature_names()
        vector = feature_vector(m)

        assert len(vector) == len(names)
        assert len(set(names)) == len(names), "names must be unique"
        for name in ("body_len", "nose_drop", "hoof_offset", "spine_tilt", "aspect"):
            assert vector[names.index(name)] == getattr(m, name)

    def test_schema_version_is_published(self):
        assert FEATURE_SCHEMA_VERSION == 1
        assert isinstance(measure(STAND_RIG), Measurements)


class TestProject31Fixture:
    """The committed fixture is data, not a hand-written expectation."""

    def test_shape_is_24_records_with_23_measurable(self):
        records = json.loads(FIXTURE.read_text(encoding="utf-8"))

        assert len(records) == 24
        measurable = 0
        for record in records:
            assert set(record) == {"annotation_id", "image_id", "group",
                                   "behavior", "bbox", "points"}
            points = canonical_keypoints(record["points"])
            if "nose" in points and (set(points) & SPINE_NAMES):
                measurable += 1
        assert measurable == 23

    def test_fixture_keeps_labels_and_groups(self):
        records = json.loads(FIXTURE.read_text(encoding="utf-8"))
        labels = sorted(record["behavior"] for record in records)

        assert labels.count("stand") == 13
        assert labels.count("eat") == 10
        assert labels.count("walk") == 1
        assert all(record["group"].startswith(("animal:", "video:", "image:"))
                   for record in records)
