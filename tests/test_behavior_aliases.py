"""Behavior aliases: dataset keypoint names -> the canonical 17-point vocabulary.

Mendeley, Bama and AP-10K all describe the same animal with different spellings.
Before this matcher, ``predict_behavior_from_keypoints`` answered
``no_visible_keypoints`` for every imported dataset.
"""
from __future__ import annotations

from types import SimpleNamespace

import pytest

from services.keypoint_aliases import (
    CANONICAL_NAMES,
    canonical_keypoint_name,
    canonical_keypoints,
)

MENDELEY = {
    "Snout": "nose",
    "Neck": "neck",
    "Base left ear": "ear_L",
    "Base right ear": "ear_R",
    "Tip left ear": "ear_L",
    "Tip right ear": "ear_R",
    "Left shoulder": "withers",
    "Right shoulder": "withers",
    "Left elbow": "knee_FL",
    "Right elbow": "knee_FR",
    "Left hand": "hoof_FL",
    "Right hand": "hoof_FR",
    "Left flank": "mid_spine",
    "Right flank": "mid_spine",
    "Left hip": "hip",
    "Right hip": "hip",
    "Left knee": "hock_RL",
    "Right knee": "hock_RR",
    "Left foot": "hoof_RL",
    "Right foot": "hoof_RR",
    "Base tail": "tail_base",
    "Tip tail": "tail_base",
}

BAMA = {
    "nose": "nose",
    "l_ear": "ear_L",
    "r_ear": "ear_R",
    "l_shoulder": "withers",
    "r_shoulder": "withers",
    "center": "mid_spine",
    "l_hip": "hip",
    "r_hip": "hip",
    "tail": "tail_base",
    "l_elbow": "knee_FL",
    "l_paw": "hoof_FL",
    "r_paw": "hoof_FR",
    "l_knee": "hock_RL",
    "l_foot": "hoof_RL",
    "r_foot": "hoof_RR",
}

AP10K = {
    "Nose": "nose",
    "Neck": "neck",
    "Root of Tail": "tail_base",
    "L_Shoulder": "withers",
    "R_Shoulder": "withers",
    "L_Elbow": "knee_FL",
    "R_Elbow": "knee_FR",
    "L_Front_Paw": "hoof_FL",
    "R_Front_Paw": "hoof_FR",
    "L_Back_Paw": "hoof_RL",
    "R_Back_Paw": "hoof_RR",
    "L_Knee": "hock_RL",
    "R_Knee": "hock_RR",
    "L_Ear": "ear_L",
    "R_Ear": "ear_R",
    "L_Eye": None,
}


# ---------------------------------------------------------------------------
# name mapping
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(("name", "expected"),
                         list(MENDELEY.items()) + list(BAMA.items())
                         + list(AP10K.items()))
def test_dataset_names_map_to_canonical(name, expected):
    assert canonical_keypoint_name(name) == expected


def test_canonical_names_are_identity():
    for name in CANONICAL_NAMES:
        assert canonical_keypoint_name(name) == name


def test_unknown_names_are_none():
    assert canonical_keypoint_name("kp_1") is None
    assert canonical_keypoint_name("kp_22") is None
    assert canonical_keypoint_name("") is None
    assert canonical_keypoint_name("marker") is None


# ---------------------------------------------------------------------------
# aggregation
# ---------------------------------------------------------------------------
def test_left_and_right_shoulders_are_averaged():
    points = [
        {"name": "Left shoulder", "x": 0.40, "y": 0.30, "visibility": 1.0},
        {"name": "Right shoulder", "x": 0.60, "y": 0.30, "visibility": 1.0},
        {"name": "Left hip", "x": 0.50, "y": 0.60, "visibility": 1.0},
        {"name": "Right hip", "x": 0.70, "y": 0.60, "visibility": 1.0},
    ]

    canonical = canonical_keypoints(points)

    assert canonical["withers"] == pytest.approx((0.5, 0.3))
    assert canonical["hip"] == pytest.approx((0.6, 0.6))


def test_invisible_points_are_dropped():
    points = [
        {"name": "Left shoulder", "x": 0.4, "y": 0.3, "visibility": 1.0},
        {"name": "Right shoulder", "x": 0.9, "y": 0.9, "visibility": 0.0},
    ]

    canonical = canonical_keypoints(points)

    assert canonical["withers"] == pytest.approx((0.4, 0.3))


def test_kp_names_produce_no_canonical_points():
    points = [{"name": "kp_1", "x": 0.1, "y": 0.1, "visibility": 1.0}]

    assert canonical_keypoints(points) == {}


def test_matcher_accepts_orm_rows():
    rows = [
        SimpleNamespace(name="Snout", x=0.2, y=0.3, visibility=1.0),
        SimpleNamespace(name="Left shoulder", x=0.4, y=0.4, visibility=1.0),
        SimpleNamespace(name="Right shoulder", x=0.6, y=0.4, visibility=1.0),
    ]

    canonical = canonical_keypoints(rows)

    assert canonical["nose"] == pytest.approx((0.2, 0.3))
    assert canonical["withers"] == pytest.approx((0.5, 0.4))


# ---------------------------------------------------------------------------
# behavior on an imported pose
# ---------------------------------------------------------------------------
def _mendeley_stand_pose():
    return [
        {"name": "Snout", "x": 0.20, "y": 0.30, "visibility": 1.0},
        {"name": "Neck", "x": 0.30, "y": 0.40, "visibility": 1.0},
        {"name": "Left shoulder", "x": 0.40, "y": 0.45, "visibility": 1.0},
        {"name": "Right shoulder", "x": 0.50, "y": 0.45, "visibility": 1.0},
        {"name": "Left flank", "x": 0.40, "y": 0.45, "visibility": 1.0},
        {"name": "Right flank", "x": 0.50, "y": 0.45, "visibility": 1.0},
        {"name": "Left hip", "x": 0.60, "y": 0.45, "visibility": 1.0},
        {"name": "Right hip", "x": 0.70, "y": 0.45, "visibility": 1.0},
        {"name": "Left hand", "x": 0.40, "y": 0.85, "visibility": 1.0},
        {"name": "Right hand", "x": 0.50, "y": 0.85, "visibility": 1.0},
        {"name": "Left foot", "x": 0.60, "y": 0.85, "visibility": 1.0},
        {"name": "Right foot", "x": 0.70, "y": 0.85, "visibility": 1.0},
        {"name": "Base tail", "x": 0.75, "y": 0.45, "visibility": 1.0},
        {"name": "Tip tail", "x": 0.80, "y": 0.45, "visibility": 1.0},
    ]


def test_behavior_returns_a_class_for_an_imported_pose():
    from services.behavior_service import predict_behavior_from_keypoints

    result = predict_behavior_from_keypoints(
        _mendeley_stand_pose(), thresholds={})

    assert result["behavior"] == "stand", result
    assert result["reason"].startswith("hoof_offset=")
    # The heuristic reads canonical names; that is what ``received_names`` shows.
    assert "withers" in result["received_names"]
    assert "Left shoulder" not in result["received_names"]


def test_behavior_without_aliases_would_have_failed():
    from services.behavior_service import _kp_lookup

    assert _kp_lookup([{"name": "kp_1", "x": 0.1, "y": 0.1,
                        "visibility": 1.0}]) == {}
    assert "withers" in _kp_lookup(_mendeley_stand_pose())
