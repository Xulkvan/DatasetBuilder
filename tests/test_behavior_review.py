"""Review mode and the settings summary (plan §3.7 "Проверка разметки").

Both endpoints exist to show a human what the rules think about their own
labels, so the tests pin three things: only labelled frames are listed, a
disagreement is separated from an agreement (and ordered first), and ``drink``
is always reported as something the rules cannot produce.
"""
from __future__ import annotations

from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from app import (
    app, SessionLocal, Project, ImageModel, Annotation, Keypoint,
)
from config import BEHAVIOR_ML_MIN_PER_CLASS
from services.behavior_service import (
    behavior_review,
    behavior_summary,
    invalidate_thresholds_cache,
)

client = TestClient(app, headers={"X-Requested-With": "DatasetBuilder"})

TORSO = 0.20  # withers (0.40, 0.40) -> hip (0.60, 0.40)


def _mk_project(name="behavior_review"):
    db = SessionLocal()
    try:
        project = Project(name=f"{name}_{datetime.utcnow().timestamp()}",
                          created_at=datetime.utcnow(), is_deleted=False,
                          object_class="pig", object_class_source="list")
        db.add(project)
        db.commit()
        db.refresh(project)
        return int(project.id)
    finally:
        db.close()


def _add_frame(project_id, filename, behavior=None, nose_drop=0.0,
               hoof_offset=1.5, behavior_source=None, animal_id=None,
               with_nose=True, deleted=False):
    """One image with one annotation; the pose is expressed in torso lengths."""
    db = SessionLocal()
    try:
        image = ImageModel(project_id=project_id, filename=filename, path="",
                           width=640, height=640, is_deleted=deleted)
        db.add(image)
        db.flush()
        annotation = Annotation(image_id=image.id, x=0.3, y=0.3, w=0.4, h=0.4,
                                label="pig", behavior=behavior,
                                behavior_source=behavior_source,
                                animal_id=animal_id)
        db.add(annotation)
        db.flush()
        points = [("withers", 0.40, 0.40), ("hip", 0.60, 0.40)]
        if with_nose:
            points.append(("nose", 0.38, 0.40 + TORSO * nose_drop))
        if hoof_offset is not None:
            leg_y = 0.40 + TORSO * hoof_offset
            points.extend([("hoof_FL", 0.45, leg_y), ("hoof_FR", 0.55, leg_y)])
        for name, x, y in points:
            db.add(Keypoint(annotation_id=annotation.id, name=name, x=x, y=y,
                            visibility=1.0))
        db.commit()
        return int(annotation.id), int(image.id)
    finally:
        db.close()


def _review(project_id, **kwargs):
    invalidate_thresholds_cache(project_id)
    db = SessionLocal()
    try:
        return behavior_review(db, project_id, **kwargs)
    finally:
        db.close()


def _summary(project_id):
    invalidate_thresholds_cache(project_id)
    db = SessionLocal()
    try:
        return behavior_summary(db, project_id)
    finally:
        db.close()


# ---------------------------------------------------------------------------
# review
# ---------------------------------------------------------------------------
def test_review_returns_only_labeled():
    project_id = _mk_project()
    _add_frame(project_id, "labelled_a.jpg", behavior="stand", nose_drop=0.2)
    _add_frame(project_id, "labelled_b.jpg", behavior="eat", nose_drop=1.3)
    _add_frame(project_id, "unlabelled.jpg", behavior=None)
    _add_frame(project_id, "deleted.jpg", behavior="stand", nose_drop=0.2,
               deleted=True)

    result = _review(project_id, only_disagreements=False)

    assert result["total"] == 2
    assert len(result["rows"]) == 2
    assert {row["filename"] for row in result["rows"]} == {
        "labelled_a.jpg", "labelled_b.jpg"}


def test_review_separates_disagreements():
    project_id = _mk_project()
    _add_frame(project_id, "agrees.jpg", behavior="eat", nose_drop=1.3)
    _add_frame(project_id, "disagrees.jpg", behavior="stand", nose_drop=1.3)

    both = _review(project_id, only_disagreements=False)
    assert both["total"] == 2
    assert both["disagreements"] == 1
    # Disagreements come first, whatever the ids and confidences are.
    assert both["rows"][0]["filename"] == "disagrees.jpg"
    assert both["rows"][0]["disagreement"] is True
    assert both["rows"][1]["filename"] == "agrees.jpg"
    assert both["rows"][1]["disagreement"] is False

    only = _review(project_id, only_disagreements=True)
    assert [row["filename"] for row in only["rows"]] == ["disagrees.jpg"]
    # The counts always describe the whole set, not the page.
    assert only["total"] == 2
    assert only["disagreements"] == 1


def test_review_marks_drink_as_not_producible():
    project_id = _mk_project()
    _add_frame(project_id, "drinks.jpg", behavior="drink", nose_drop=1.2)

    result = _review(project_id, only_disagreements=True)

    assert result["disagreements"] == 1
    row = result["rows"][0]
    assert row["human"] == "drink"
    assert row["predicted"] == "eat"
    assert row["reason"] == "drink_not_producible"
    assert row["disagreement"] is True


def test_review_row_carries_the_numbers_and_the_threshold():
    project_id = _mk_project()
    _add_frame(project_id, "numbers.jpg", behavior="stand", nose_drop=1.26)

    row = _review(project_id)["rows"][0]

    assert row["human"] == "stand"
    assert row["predicted"] == "eat"
    assert row["measurements"]["nose_drop"] == pytest.approx(1.26, abs=1e-3)
    assert row["measurements"]["hoof_offset"] == pytest.approx(1.5, abs=1e-3)
    assert "nose_drop=1.26" in row["reason"]
    assert "1.00" in row["reason"]
    assert row["confidence"] == pytest.approx(0.80)
    assert row["filename"] == "numbers.jpg"


def test_review_row_without_a_nose_is_not_a_disagreement():
    project_id = _mk_project()
    _add_frame(project_id, "no_nose.jpg", behavior="stand", with_nose=False)

    result = _review(project_id, only_disagreements=False)

    assert result["total"] == 1
    assert result["disagreements"] == 0
    row = result["rows"][0]
    assert row["predicted"] is None
    assert row["reason"] == "need_nose_and_spine"
    assert row["disagreement"] is False
    assert row["measurements"]["nose_drop"] is None


def test_review_limit_is_clamped_not_rejected():
    project_id = _mk_project()
    for index in range(3):
        _add_frame(project_id, f"limit_{index}.jpg", behavior="stand",
                   nose_drop=1.3, animal_id=index)

    one = _review(project_id, limit=1)
    assert len(one["rows"]) == 1
    assert one["total"] == 3
    assert one["disagreements"] == 3

    huge = _review(project_id, limit=10_000)
    assert len(huge["rows"]) == 3  # clamped to 500, which is more than we have

    zero = _review(project_id, limit=0)
    assert len(zero["rows"]) == 1  # clamped up, never a 4xx


def test_review_orders_by_confidence_then_id():
    project_id = _mk_project()
    first, _ = _add_frame(project_id, "first.jpg", behavior="stand", nose_drop=1.3)
    second, _ = _add_frame(project_id, "second.jpg", behavior="stand", nose_drop=2.0)

    rows = _review(project_id, only_disagreements=True)["rows"]

    # Same branch (eat) => same confidence, so the id decides: lowest first.
    assert [row["annotation_id"] for row in rows] == [first, second]


# ---------------------------------------------------------------------------
# summary
# ---------------------------------------------------------------------------
def test_summary_counts_labels_and_weak_classes():
    project_id = _mk_project()
    for index in range(3):
        _add_frame(project_id, f"stand_{index}.jpg", behavior="stand",
                   nose_drop=0.2, animal_id=index)
    _add_frame(project_id, "walk_0.jpg", behavior="walk", nose_drop=0.5,
               animal_id=50)
    _add_frame(project_id, "no_nose.jpg", behavior="lie", nose_drop=0.0,
               with_nose=False, animal_id=51)
    _add_frame(project_id, "unlabelled.jpg", behavior=None, animal_id=52)

    summary = _summary(project_id)

    assert summary["labeled"] == 5
    assert summary["manual"] == 0
    assert summary["without_source"] == 5
    assert summary["per_class"] == {"lie": 1, "stand": 3, "walk": 1}
    assert summary["anchors_ok"] == 4  # every frame but the one without a nose
    assert summary["min_per_class"] == BEHAVIOR_ML_MIN_PER_CLASS
    assert summary["weak_classes"] == {"lie": 1, "stand": 3, "walk": 1}
    assert summary["calibration"] == {"source": "default", "stale": False}
    # Decision 11 (2026-12-14): `model` carries the contract's seven keys whether
    # or not an artifact exists. This project has none, so every field is falsy.
    assert summary["model"] == {
        "exists": False, "stale": False, "outdated": False, "promoted": False,
        "version": None, "reason": None, "metrics": None}


def test_summary_counts_manual_and_sourced_labels():
    project_id = _mk_project()
    _add_frame(project_id, "manual.jpg", behavior="stand", nose_drop=0.2,
               behavior_source="manual")
    _add_frame(project_id, "heuristic.jpg", behavior="stand", nose_drop=0.2,
               behavior_source="heuristic")
    _add_frame(project_id, "bare.jpg", behavior="stand", nose_drop=0.2)

    summary = _summary(project_id)

    assert summary["labeled"] == 3
    assert summary["manual"] == 1
    assert summary["without_source"] == 1


# ---------------------------------------------------------------------------
# HTTP surface: the shapes the panel consumes
# ---------------------------------------------------------------------------
def test_review_endpoint_shape():
    project_id = _mk_project()
    _add_frame(project_id, "http.jpg", behavior="stand", nose_drop=1.3)

    response = client.get(
        f"/api/projects/{project_id}/behavior/review",
        params={"limit": 100, "only_disagreements": "true"})

    assert response.status_code == 200, response.text
    body = response.json()
    assert set(body) == {"rows", "total", "disagreements"}
    assert body["total"] == 1 and body["disagreements"] == 1
    row = body["rows"][0]
    assert set(row) == {
        "annotation_id", "image_id", "filename", "animal_id", "human",
        "predicted", "confidence", "reason", "measurements", "disagreement"}
    assert set(row["measurements"]) == {"nose_drop", "hoof_offset"}


def test_review_defaults_to_disagreements_only():
    project_id = _mk_project()
    _add_frame(project_id, "agree.jpg", behavior="eat", nose_drop=1.3)

    response = client.get(f"/api/projects/{project_id}/behavior/review")

    assert response.status_code == 200, response.text
    assert response.json()["rows"] == []
    assert response.json()["total"] == 1


def test_summary_endpoint_shape():
    project_id = _mk_project()
    _add_frame(project_id, "summary.jpg", behavior="stand", nose_drop=0.2)

    response = client.get(f"/api/projects/{project_id}/behavior/summary")

    assert response.status_code == 200, response.text
    body = response.json()
    assert set(body) == {
        "labeled", "manual", "without_source", "per_class", "anchors_ok",
        "min_per_class", "weak_classes", "calibration", "engine", "model"}
    assert body["calibration"] == {"source": "default", "stale": False}
    assert set(body["model"]) == {
        "exists", "stale", "outdated", "promoted", "version", "reason", "metrics"}


@pytest.mark.parametrize("path", [
    "/api/projects/3/behavior/review",
    "/api/projects/3/behavior/summary",
])
def test_read_models_are_behind_annotation_write(path):
    """Every new GET has its RBAC row, or the fail-closed middleware answers 403."""
    from services.route_permissions import match_permission
    assert match_permission("GET", path) == "annotation.write"
