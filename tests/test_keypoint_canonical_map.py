"""The ``kp_N -> canonical`` mapping table in project settings — plan §7.6.

A YOLO-pose dataset imported without ``kpt_names`` has points ``kp_1..kp_N``,
which no alias matches, so behavior reports ``no_visible_keypoints``. The
settings table declares the mapping once and saves it into each point's
``canonical`` field (ADR-0025), so behavior starts working without renaming the
imported points.

The server half is one additive field on the read endpoint:
``GET .../keypoint_schema`` returns ``canonical_names`` — the exact ordered
vocabulary of :data:`services.keypoint_aliases.CANONICAL_NAMES` — so the UI does
not keep a second copy of the 17 names. Saving reuses the existing 7.2 ``PUT``;
nothing else changes.

Acceptance bullets 3 and 5 of the brief
``2026-12-02-import-pose-p3-6-yolo-mapping`` have a test below.
"""
from __future__ import annotations

import uuid
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from app import SessionLocal, Project, ImageModel, Annotation, Keypoint
from models import ProjectKeypointSchema
from services import keypoint_schema_service as kss
from services.keypoint_aliases import CANONICAL_NAMES


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
def _mk_project() -> int:
    db = SessionLocal()
    try:
        project = Project(name=f"kps_map_{uuid.uuid4().hex[:8]}",
                          created_at=datetime.utcnow(), is_deleted=False,
                          object_class="pig", object_class_source="list")
        db.add(project)
        db.commit()
        db.refresh(project)
        return int(project.id)
    finally:
        db.close()


def _write_doc(project_id: int, schema_list, edges=None) -> None:
    db = SessionLocal()
    try:
        payload = kss.dump_schema_doc(schema_list, edges or [])
        row = (db.query(ProjectKeypointSchema)
                 .filter(ProjectKeypointSchema.project_id == project_id).first())
        if row is None:
            db.add(ProjectKeypointSchema(project_id=project_id,
                                         schema_json=payload))
        else:
            row.schema_json = payload
        db.commit()
    finally:
        db.close()
    kss.invalidate_canonical_cache(project_id)


def _kp_points(*names, canonical=None):
    canonical = canonical or {}
    return [{"name": name, "label_ru": name, "label_en": name, "parent": None,
             **({"canonical": canonical[name]} if name in canonical else {})}
            for name in names]


def _add_keypoint_rows(project_id: int, named_coords):
    """One image + annotation with visible ``Keypoint`` rows; returns the rows."""
    db = SessionLocal()
    try:
        image = ImageModel(project_id=project_id,
                           filename=f"{uuid.uuid4().hex}.jpg", path="",
                           width=640, height=640, is_deleted=False)
        db.add(image)
        db.flush()
        annotation = Annotation(image_id=image.id, x=0.1, y=0.1, w=0.5, h=0.5,
                                label="pig")
        db.add(annotation)
        db.flush()
        rows = []
        for name, (x, y) in named_coords:
            row = Keypoint(annotation_id=annotation.id, name=name, x=x, y=y,
                           visibility=1.0)
            db.add(row)
            rows.append(row)
        db.commit()
        for row in rows:
            db.refresh(row)
        return rows
    finally:
        db.close()


def _predict(db, project_id: int, rows):
    from services.behavior_service import predict_behavior_from_keypoints

    return predict_behavior_from_keypoints(
        rows, project_id=project_id, db=db, thresholds={},
        bbox={"x": 0.1, "y": 0.1, "w": 0.5, "h": 0.5})


#: The geometry both projects share: nose high and forward, withers and hip
#: level behind it — the shape the ``lie`` heuristic reads.
_SAME_GEOMETRY = [(0.20, 0.30), (0.50, 0.45), (0.60, 0.45)]


@pytest.fixture
def client():
    from app import app as fastapi_app
    return TestClient(fastapi_app)


# ---------------------------------------------------------------------------
# 5. the vocabulary is served in order, on both branches, and the editor's
#    own payload still round-trips
# ---------------------------------------------------------------------------
def test_get_schema_serves_the_canonical_vocabulary_in_order(client):
    default_project = _mk_project()
    default_body = client.get(
        f"/api/projects/{default_project}/keypoint_schema").json()

    assert default_body["source"] == "default"
    assert default_body["canonical_names"] == list(CANONICAL_NAMES)
    assert len(default_body["canonical_names"]) == 17
    # Additive: every key the editor reads is still there.
    assert default_body["schema"] and default_body["edges"]

    custom_project = _mk_project()
    _write_doc(custom_project, _kp_points("kp_1", "kp_2"))
    custom_body = client.get(
        f"/api/projects/{custom_project}/keypoint_schema").json()

    assert custom_body["source"] == "custom"
    assert custom_body["canonical_names"] == list(CANONICAL_NAMES)


def test_editor_style_put_keeps_the_vocabulary_and_ignores_the_new_key(client):
    """The existing table saves ``{name, label_ru, label_en, parent}`` only."""
    project_id = _mk_project()
    _write_doc(project_id, _kp_points("kp_1", "kp_2", canonical={"kp_1": "nose"}))

    put = client.put(f"/api/projects/{project_id}/keypoint_schema", json={
        "schema": [
            {"name": "kp_1", "label_ru": "Точка 1", "label_en": "Point 1",
             "parent": None},
            {"name": "kp_2", "label_ru": "Точка 2", "label_en": "Point 2",
             "parent": "kp_1"},
        ]})

    assert put.status_code == 200, put.text
    body = client.get(f"/api/projects/{project_id}/keypoint_schema").json()
    assert body["canonical_names"] == list(CANONICAL_NAMES)
    assert [point["name"] for point in body["schema"]] == ["kp_1", "kp_2"]
    # 7.1/7.2 merge: the editor's payload did not erase the mapping.
    assert body["schema"][0]["canonical"] == "nose"
    assert "canonical" not in body["schema"][1]
    assert body["edges"] == [["kp_1", "kp_2"]]


# ---------------------------------------------------------------------------
# 3. mapped kp_1..kp_3 behave exactly like points named nose/withers/hip
# ---------------------------------------------------------------------------
def test_kp_rows_with_canonical_match_the_literally_named_points():
    mapped_project = _mk_project()
    _write_doc(mapped_project,
               _kp_points("kp_1", "kp_2", "kp_3",
                          canonical={"kp_1": "nose", "kp_2": "withers",
                                     "kp_3": "hip"}))
    mapped_rows = _add_keypoint_rows(mapped_project, [
        (f"kp_{index}", coords)
        for index, coords in enumerate(_SAME_GEOMETRY, start=1)])

    literal_project = _mk_project()  # no custom row: the default 17
    literal_rows = _add_keypoint_rows(literal_project, [
        (name, coords)
        for name, coords in zip(("nose", "withers", "hip"), _SAME_GEOMETRY)])

    db = SessionLocal()
    try:
        mapped = _predict(db, mapped_project, mapped_rows)
        literal = _predict(db, literal_project, literal_rows)
    finally:
        db.close()

    assert mapped["behavior"] == literal["behavior"] == "lie", mapped
    assert mapped["confidence"] == literal["confidence"]
    assert mapped["reason"] == literal["reason"]


# ---------------------------------------------------------------------------
# saving the mapping is visible to behavior at once (the PUT invalidates the
# cache), and clearing a row returns that point to the name matcher
# ---------------------------------------------------------------------------
def test_save_of_the_mapping_is_visible_to_the_cache_immediately(client):
    project_id = _mk_project()
    _write_doc(project_id, _kp_points("kp_1", "kp_2", "kp_3"))
    rows = _add_keypoint_rows(project_id, [
        (f"kp_{index}", coords)
        for index, coords in enumerate(_SAME_GEOMETRY, start=1)])

    db = SessionLocal()
    try:
        before = _predict(db, project_id, rows)
        assert before["reason"] == "no_visible_keypoints", before
        db.commit()  # end the read transaction so the PUT is visible next read

        saved = client.put(f"/api/projects/{project_id}/keypoint_schema", json={
            "schema": _kp_points("kp_1", "kp_2", "kp_3",
                                 canonical={"kp_1": "nose",
                                            "kp_2": "withers",
                                            "kp_3": "hip"})})
        assert saved.status_code == 200, saved.text

        after = _predict(db, project_id, rows)
        assert kss.canonical_overrides_cached(db, project_id) == {
            "kp_1": "nose", "kp_2": "withers", "kp_3": "hip"}
    finally:
        db.close()

    assert after["behavior"] == "lie", after

    cleared = client.put(f"/api/projects/{project_id}/keypoint_schema", json={
        "schema": [{"name": "kp_1", "canonical": ""},
                   {"name": "kp_2", "canonical": "withers"},
                   {"name": "kp_3", "canonical": "hip"}]})
    assert cleared.status_code == 200, cleared.text

    db = SessionLocal()
    try:
        assert kss.canonical_overrides_cached(db, project_id) == {
            "kp_2": "withers", "kp_3": "hip"}
    finally:
        db.close()
