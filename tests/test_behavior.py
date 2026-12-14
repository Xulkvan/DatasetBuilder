"""Тесты predict_behavior_from_keypoints.

S2 (``docs/behavior-v2-plan.md`` §3.4) swapped the frame-reading heuristic for
rules that read the pose **relative to the torso**: every threshold is in torso
lengths (``services/behavior_geometry``), ``drink`` is never produced by the
rules (owner decision), and ``walk``/``active`` need a measured motion. Each test
below keeps the meaning it had before that swap and asserts the new contract.
"""
from __future__ import annotations
import pytest

from app import (
    predict_behavior_from_keypoints,
    BEHAVIOR_HEAD_DOWN,
    BEHAVIOR_LIE_HOOF,
    BEHAVIOR_WALK_SPEED,
)
from services import behavior_rules as rules


def kp(name, x, y, vis=1.0):
    return {"name": name, "x": x, "y": y, "visibility": vis}


def kps(**kv):
    return [kp(n, x, y) for n, (x, y) in kv.items()]


def stand_rig(**overrides):
    """Withers -> hip = 0.20 of the frame, so one torso length is 0.20.

    Legal coordinates in the letterboxed 640x640 space; ``hoof`` sits 0.30 below
    the spine (1.5 torso lengths) and the nose slightly above it, i.e. a standing
    animal under rules v2.
    """
    points = {
        "nose": (0.38, overrides.pop("nose_y", 0.38)),
        "withers": (0.40, 0.40),
        "mid_spine": (0.50, 0.40),
        "hip": (0.60, 0.40),
        "hoof_FL": (0.45, overrides.pop("hoof_y", 0.70)),
        "hoof_FR": (0.55, overrides.pop("hoof2_y", 0.70)),
    }
    points.update(overrides)
    return kps(**points)


class TestEmptyAndIncomplete:
    def test_empty_returns_no_visible(self):
        r = predict_behavior_from_keypoints([])
        assert r["behavior"] is None
        assert r["reason"] == "no_visible_keypoints"

    def test_none_returns_no_visible(self):
        r = predict_behavior_from_keypoints(None)
        assert r["behavior"] is None
        assert r["reason"] == "no_visible_keypoints"

    def test_only_nose_returns_need_spine(self):
        r = predict_behavior_from_keypoints(kps(nose=(0.5, 0.5)))
        assert r["behavior"] is None
        assert "spine" in r["reason"]

    def test_only_spine_returns_need_nose(self):
        r = predict_behavior_from_keypoints(kps(withers=(0.5, 0.3)))
        assert r["behavior"] is None
        assert "nose" in r["reason"]

    def test_invisible_points_ignored(self):
        data = [
            kp("nose", 0.5, 0.4, vis=0.3),
            kp("withers", 0.5, 0.3, vis=0.3),
        ]
        r = predict_behavior_from_keypoints(data)
        assert r["behavior"] is None
        assert r["reason"] == "no_visible_keypoints"


class TestHeadDown:
    """The shipped ``TestDrink``: a nose at the bottom of the frame.

    Rules v2 never answer ``drink`` (``eat`` and ``drink`` are one pose without a
    drinking zone), so the same pose is now ``eat`` and the class is simply never
    produced. The name of the class moved with the behaviour it pins.
    """

    def test_head_down_is_eat_and_never_drink(self):
        data = stand_rig(nose_y=0.62)
        r = predict_behavior_from_keypoints(data)
        assert r["behavior"] == "eat", r["reason"]
        assert r["reason"].startswith("nose_drop=")

    def test_old_bottom_of_frame_pose_is_not_drink(self):
        # The exact shape the shipped test used (no hooves, no hip): whatever the
        # rules answer, "drink" is not in the vocabulary any more.
        data = kps(nose=(0.5, 0.85), withers=(0.5, 0.4))
        r = predict_behavior_from_keypoints(data)
        assert r["behavior"] != "drink"
        assert r["behavior"] in rules.PRODUCIBLE_CLASSES


class TestEat:
    def test_head_below_the_spine_triggers_eat(self):
        # Nose 1.1 torso lengths below the spine: over the head_down threshold.
        data = stand_rig(nose_y=0.62)
        r = predict_behavior_from_keypoints(data)
        assert r["behavior"] == "eat"

    def test_head_above_the_spine_is_not_eat(self):
        data = stand_rig(nose_y=0.34)
        r = predict_behavior_from_keypoints(data)
        assert r["behavior"] != "eat"


class TestLieStand:
    def test_stand_when_hooves_far_below_spine(self):
        data = stand_rig()
        r = predict_behavior_from_keypoints(data)
        assert r["behavior"] == "stand"
        assert r["reason"].startswith("hoof_offset=")

    def test_lie_when_hooves_close_to_spine(self):
        # Hooves 0.05 below the spine = 0.25 torso lengths < lie_hoof (0.35).
        data = stand_rig(hoof_y=0.45, hoof2_y=0.45)
        r = predict_behavior_from_keypoints(data)
        assert r["behavior"] == "lie", r["reason"]
        assert r["reason"].startswith("hoof_offset=")


class TestMotion:
    """Motion classes are read as torso lengths per second, not per frame."""

    @staticmethod
    def _motion(delta, dt_sec=None):
        block = {"delta": delta, "from": [0.5, 0.5], "to": [0.5 + delta, 0.5]}
        if dt_sec is not None:
            block["dt_sec"] = dt_sec
        return block

    def test_active_on_a_fast_animal(self):
        # 0.30 of the frame in 0.1 s across a 0.20 torso = 15 torso lengths/s,
        # far above active_speed (1.0) with a 1.5-torso displacement.
        data = stand_rig()
        r = predict_behavior_from_keypoints(data, motion=self._motion(0.30, dt_sec=0.1))
        assert r["behavior"] == "active", r["reason"]
        assert r["motion"]["active_threshold"] == pytest.approx(
            rules.DEFAULT_THRESHOLDS["active_speed"])

    def test_walk_on_a_slow_animal(self):
        # 0.06 of the frame in 1 s across a 0.20 torso = 0.30 torso lengths/s:
        # above walk_speed (0.25), below active_speed (1.0).
        data = stand_rig()
        r = predict_behavior_from_keypoints(data, motion=self._motion(0.06, dt_sec=1.0))
        assert r["behavior"] == "walk", r["reason"]

    def test_static_when_delta_small(self):
        data = stand_rig()
        r = predict_behavior_from_keypoints(
            data, motion=self._motion(0.001, dt_sec=1.0))
        assert r["behavior"] in ("stand", "lie")

    def test_motion_outranks_a_low_head(self):
        # Plan §3.4: the movement branches come first, so a drinking/eating pose
        # on a moving animal is "active", not "eat". ``drink`` is not produced.
        data = stand_rig(nose_y=0.62)
        r = predict_behavior_from_keypoints(
            data, motion=self._motion(0.30, dt_sec=0.1))
        assert r["behavior"] == "active", r["reason"]

    def test_motion_without_seconds_is_not_walk(self):
        # A motion block with no dt/frame_gap measures a displacement, not a
        # speed: rules v2 must not invent a velocity for it.
        data = stand_rig()
        r = predict_behavior_from_keypoints(data, motion=self._motion(0.30))
        assert r["behavior"] not in ("walk", "active"), r["reason"]


class TestResponseShape:
    def test_always_has_required_keys(self):
        r = predict_behavior_from_keypoints([])
        for key in ("behavior", "confidence", "reason"):
            assert key in r

    def test_rules_response_names_its_source_and_engine(self):
        r = predict_behavior_from_keypoints(stand_rig())
        assert r["source"] == "rules"
        assert r["engine"] == "rules"

    def test_motion_block_is_passed_through(self):
        data = stand_rig()
        motion = {"delta": 0.10, "from": [0.5, 0.5], "to": [0.6, 0.5]}
        r = predict_behavior_from_keypoints(data, motion=motion)
        assert r["motion"] is not None
        assert r["motion"]["delta"] == pytest.approx(0.10)

    def test_diag_carries_the_measurements(self):
        data = stand_rig()
        r = predict_behavior_from_keypoints(data)
        assert "diag" in r
        assert r["diag"]["nose_drop"] == pytest.approx((0.38 - 0.40) / 0.20, abs=1e-4)
        assert r["diag"]["hoof_offset"] == pytest.approx((0.70 - 0.40) / 0.20, abs=1e-4)
        assert r["diag"]["bbox_provided"] is False

    def test_thresholds_come_from_config_by_default(self):
        r = predict_behavior_from_keypoints(stand_rig(), thresholds={})
        thresholds = rules.DEFAULT_THRESHOLDS
        assert thresholds["head_down"] == pytest.approx(BEHAVIOR_HEAD_DOWN)
        assert thresholds["lie_hoof"] == pytest.approx(BEHAVIOR_LIE_HOOF)
        assert thresholds["walk_speed"] == pytest.approx(BEHAVIOR_WALK_SPEED)
        assert r["behavior"] == "stand"


def test_calibrate_invalidates_cache():
    """[STAGE3] После калибровки кэш порогов должен очищаться."""
    from services.behavior_service import (
        _THRESHOLDS_CACHE, _THRESHOLDS_CACHE_LOCK,
        invalidate_thresholds_cache,
    )
    with _THRESHOLDS_CACHE_LOCK:
        _THRESHOLDS_CACHE[999] = (0, {"drink_thr": 0.5})
    invalidate_thresholds_cache(999)
    with _THRESHOLDS_CACHE_LOCK:
        assert 999 not in _THRESHOLDS_CACHE, "cache not invalidated"


def test_calibrate_invalidates_cache_all():
    """[STAGE3] invalidate_thresholds_cache(None) чистит весь кэш."""
    from services.behavior_service import (
        _THRESHOLDS_CACHE, _THRESHOLDS_CACHE_LOCK,
        invalidate_thresholds_cache,
    )
    with _THRESHOLDS_CACHE_LOCK:
        _THRESHOLDS_CACHE[1001] = (0, {"drink_thr": 0.5})
        _THRESHOLDS_CACHE[1002] = (0, {"drink_thr": 0.6})
    invalidate_thresholds_cache(None)
    with _THRESHOLDS_CACHE_LOCK:
        assert 1001 not in _THRESHOLDS_CACHE
        assert 1002 not in _THRESHOLDS_CACHE
