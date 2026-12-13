"""Rules v2 read the pose relative to the torso (plan §3.4).

Every assertion is on :func:`services.behavior_rules.predict` with a measured
:class:`services.behavior_geometry.Measurements`, so a rule change is visible
without a database, an HTTP client or a model.
"""
from __future__ import annotations

from dataclasses import replace

import pytest

from config import (
    BEHAVIOR_ACTIVE_DISPLACEMENT,
    BEHAVIOR_ACTIVE_SPEED,
    BEHAVIOR_HEAD_DOWN,
    BEHAVIOR_LIE_EXTENT,
    BEHAVIOR_LIE_HOOF,
    BEHAVIOR_WALK_SPEED,
)
from services import behavior_rules as rules
from services.behavior_geometry import Measurements, measure


def measured(**overrides):
    """A standing pig unless the test replaces a number.

    One torso length, hooves 1.5 of it below the spine, ``body_extent`` 2.0 and
    no motion: the defaults answer ``stand`` for this object.
    """
    base = Measurements(
        body_len=0.20, nose_drop=0.0, nose_forward=0.0, head_drop=0.0,
        head_clearance=1.5, hoof_offset=1.5, body_extent=2.0, spine_tilt=0.0,
        speed=None, displacement=None, cx=0.5, cy=0.5, w=0.4, h=0.4,
        aspect=1.0, visible=("nose", "withers", "hip", "hoof_FL"),
        missing=(), quality=1.0,
    )
    return replace(base, **overrides)


def rig(scale=1.0):
    """A standing animal at ``scale``, in the letterboxed frame.

    Withers -> hip is 0.20 * scale, hooves 0.30 * scale below the spine. Halving
    the scale halves every coordinate, so every ratio the rules read is
    unchanged — that is what "one threshold set works on every camera" means.
    """
    def pt(name, x, y):
        return {"name": name, "x": x * scale, "y": y * scale, "visibility": 1.0}
    return [
        pt("nose", 0.38, 0.38),
        pt("withers", 0.40, 0.40),
        pt("hip", 0.60, 0.40),
        pt("hoof_FL", 0.45, 0.70),
        pt("hoof_FR", 0.55, 0.70),
    ]


def test_scale_invariance_of_rule():
    """The same pose at half size is the same class, with the same numbers."""
    full = rules.predict(measure(rig(1.0)), rules.DEFAULT_THRESHOLDS)
    half = rules.predict(measure(rig(0.5)), rules.DEFAULT_THRESHOLDS)
    assert full["behavior"] == half["behavior"] == "stand", (full, half)
    assert full["reason"] == half["reason"]
    assert full["diag"]["hoof_offset"] == pytest.approx(
        half["diag"]["hoof_offset"], abs=1e-4)
    assert full["diag"]["nose_drop"] == pytest.approx(
        half["diag"]["nose_drop"], abs=1e-4)


def test_head_down_eat():
    result = rules.predict(measured(nose_drop=1.3))
    assert result["behavior"] == "eat"
    assert result["confidence"] == pytest.approx(rules.CONFIDENCE["eat"])
    assert result["reason"] == "nose_drop=1.30 >= 1.00"


def test_head_up_stand():
    result = rules.predict(measured(nose_drop=0.4))
    assert result["behavior"] == "stand"
    assert "nose_drop=0.40 < 1.00" in result["reason"]


def test_lie_beats_eat():
    """Hooves against the spine beat a nose on the ground: the animal lies."""
    result = rules.predict(measured(hoof_offset=0.1, nose_drop=1.5))
    assert result["behavior"] == "lie"
    assert result["reason"].startswith("hoof_offset=0.10 < 0.35")


def test_lie_from_body_extent_without_hooves():
    result = rules.predict(measured(hoof_offset=None, body_extent=0.7,
                                    nose_drop=0.2))
    assert result["behavior"] == "lie"
    assert result["reason"].startswith("body_extent=0.70 < 1.10")


def test_active_beats_walk_and_eat():
    result = rules.predict(measured(speed=1.2, displacement=0.7,
                                    nose_drop=1.9, hoof_offset=0.0))
    assert result["behavior"] == "active"
    assert result["reason"].startswith("speed=1.20 >= 1.00")


def test_active_needs_both_speed_and_displacement():
    """Fast but short is a walk; the displacement gate is what stops it."""
    result = rules.predict(measured(speed=1.2, displacement=0.3))
    assert result["behavior"] == "walk"


def test_walk_needs_motion():
    """Without a motion block the movement classes cannot be produced."""
    for measurement in (measured(), measured(nose_drop=1.5),
                        measured(speed=None, displacement=None, nose_drop=0.2)):
        result = rules.predict(measurement)
        assert result["behavior"] not in ("walk", "active"), result
        assert result["behavior"] in ("stand", "lie", "eat")


def test_walk_threshold_is_torso_lengths_per_second():
    below = rules.predict(measured(speed=BEHAVIOR_WALK_SPEED - 0.01,
                                   displacement=0.2))
    above = rules.predict(measured(speed=BEHAVIOR_WALK_SPEED + 0.01,
                                   displacement=0.2))
    assert below["behavior"] == "stand"
    assert above["behavior"] == "walk"


def test_no_nose_returns_none_with_reason():
    result = rules.predict(measured(nose_drop=None))
    assert result["behavior"] is None
    assert result["confidence"] == 0.0
    assert result["reason"] == "need_nose_and_spine"


def test_no_visible_points_returns_none_with_reason():
    result = rules.predict(measured(visible=(), nose_drop=None, hoof_offset=None,
                                    body_extent=None))
    assert result["behavior"] is None
    assert result["reason"] == "no_visible_keypoints"


def test_drink_is_never_produced():
    """No measurement may yield ``drink``: the class needs a zone, not a pose."""
    assert "drink" not in rules.PRODUCIBLE_CLASSES
    assert rules.EXCLUDED_CLASSES == ("drink",)
    for nose_drop in (-1.0, 0.0, 0.5, 0.99, 1.0, 1.5, 3.0, 10.0):
        for hoof_offset in (None, 0.0, 0.2, 0.35, 1.0):
            for speed in (None, 0.0, 0.3, 2.0):
                result = rules.predict(measured(
                    nose_drop=nose_drop, hoof_offset=hoof_offset,
                    speed=speed, displacement=None if speed is None else 0.8))
                assert result["behavior"] != "drink", (nose_drop, hoof_offset, speed)


def test_default_thresholds_come_from_config():
    assert rules.DEFAULT_THRESHOLDS == {
        "head_down": BEHAVIOR_HEAD_DOWN,
        "lie_hoof": BEHAVIOR_LIE_HOOF,
        "lie_extent": BEHAVIOR_LIE_EXTENT,
        "walk_speed": BEHAVIOR_WALK_SPEED,
        "active_speed": BEHAVIOR_ACTIVE_SPEED,
        "active_displacement": BEHAVIOR_ACTIVE_DISPLACEMENT,
    }
    assert rules.THRESHOLD_KEYS == tuple(rules.DEFAULT_THRESHOLDS)


def test_retired_v1_threshold_names_change_nothing():
    """A stored legacy JSON must not reach a decision (acceptance 3)."""
    legacy = {"drink_thr": 0.10, "active_delta": 0.00,
              "active_per_frame": 0.00, "active_bbox_ratio": 0.00}
    assert rules.resolve_thresholds(legacy) == rules.DEFAULT_THRESHOLDS
    object_ = measured(nose_drop=0.4)
    assert (rules.predict(object_, legacy)["behavior"]
            == rules.predict(object_, rules.DEFAULT_THRESHOLDS)["behavior"])


def test_unknown_and_malformed_threshold_values_fall_back_to_defaults():
    resolved = rules.resolve_thresholds({"head_down": "not a number",
                                         "lie_hoof": None,
                                         "walk_speed": 0.4,
                                         "invented": 99})
    assert resolved["head_down"] == BEHAVIOR_HEAD_DOWN
    assert resolved["lie_hoof"] == BEHAVIOR_LIE_HOOF
    assert resolved["walk_speed"] == 0.4
    assert "invented" not in resolved
