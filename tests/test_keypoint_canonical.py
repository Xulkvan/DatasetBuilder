"""Explicit canonical names on schema points — ADR-0025.

A dataset whose point names no heuristic recognises (``p1``, ``kp_3``, an exotic
spelling) can carry ``"canonical": "<name>"`` on the schema point. Behavior
resolves that map before the name matcher, so the rules see the canonical 17
names without any point being renamed. The field lives inside the existing
point object, so the 7.1 document format, the PUT point merge and the full
backup carry it without a second serialiser.

Every acceptance bullet of the brief ``2026-12-02-import-pose-p3-2-canonical``
has a test below.
"""
from __future__ import annotations

import json
import logging
import uuid
import zipfile
from datetime import datetime

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app import SessionLocal, Project, ImageModel, Annotation, Keypoint
from models import ProjectKeypointSchema
from services import keypoint_schema_service as kss
from services.keypoint_aliases import canonical_keypoints


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
def _mk_project(object_class: str = "pig") -> int:
    db = SessionLocal()
    try:
        project = Project(name=f"kps_canon_{uuid.uuid4().hex[:8]}",
                          created_at=datetime.utcnow(), is_deleted=False,
                          object_class=object_class, object_class_source="list")
        db.add(project)
        db.commit()
        db.refresh(project)
        return int(project.id)
    finally:
        db.close()


def _stored_raw(project_id: int):
    db = SessionLocal()
    try:
        row = (db.query(ProjectKeypointSchema)
                 .filter(ProjectKeypointSchema.project_id == project_id).first())
        return row.schema_json if row is not None else None
    finally:
        db.close()


def _stored_doc(project_id: int):
    raw = _stored_raw(project_id)
    return kss.parse_schema_doc(raw) if raw else None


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


def _points(*names, canonical=None):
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


def _predict(points, project_id=None, db=None):
    from services.behavior_service import predict_behavior_from_keypoints

    return predict_behavior_from_keypoints(
        points, project_id=project_id, db=db, thresholds={},
        bbox={"x": 0.1, "y": 0.1, "w": 0.5, "h": 0.5})


@pytest.fixture
def client():
    from app import app as fastapi_app
    return TestClient(fastapi_app)


# ---------------------------------------------------------------------------
# 1. PUT stores ``canonical``, GET returns it, the document round-trips it
# ---------------------------------------------------------------------------
def test_put_stores_canonical_and_get_and_parse_round_trip(client):
    project_id = _mk_project()
    schema = [
        {"name": "p1", "label_ru": "P1", "label_en": "P1", "parent": None,
         "canonical": " nose "},
        {"name": "p2", "label_ru": "P2", "label_en": "P2", "parent": "p1"},
        {"name": "p3", "label_ru": "P3", "label_en": "P3", "parent": "p2"},
    ]

    put = client.put(f"/api/projects/{project_id}/keypoint_schema",
                     json={"schema": schema})

    assert put.status_code == 200, put.text
    assert put.json()["schema"][0]["canonical"] == "nose"  # trimmed
    assert "canonical" not in put.json()["schema"][1]

    get = client.get(f"/api/projects/{project_id}/keypoint_schema")
    assert get.status_code == 200, get.text
    assert get.json()["schema"][0]["canonical"] == "nose"

    doc = kss.parse_schema_doc(_stored_raw(project_id))
    assert doc["schema_list"][0]["canonical"] == "nose"
    assert "canonical" not in doc["schema_list"][1]


# ---------------------------------------------------------------------------
# 2. the editor's ``{name, label_ru, label_en, parent}`` PUT keeps the field
# ---------------------------------------------------------------------------
def test_editor_style_put_keeps_canonical(client):
    project_id = _mk_project()
    _write_doc(project_id, _points("p1", "p2", canonical={"p1": "nose"}))

    response = client.put(f"/api/projects/{project_id}/keypoint_schema", json={
        "schema": [
            {"name": "p1", "label_ru": "P1", "label_en": "P1", "parent": None},
            {"name": "p2", "label_ru": "P2", "label_en": "P2", "parent": "p1"},
        ]})

    assert response.status_code == 200, response.text
    assert response.json()["schema"][0]["canonical"] == "nose"
    assert _stored_doc(project_id)["schema_list"][0]["canonical"] == "nose"


def test_put_can_clear_canonical_with_an_empty_string(client):
    project_id = _mk_project()
    _write_doc(project_id, _points("p1", canonical={"p1": "nose"}))

    response = client.put(f"/api/projects/{project_id}/keypoint_schema", json={
        "schema": [{"name": "p1", "label_ru": "P1", "label_en": "P1",
                    "parent": None, "canonical": ""}]})

    assert response.status_code == 200, response.text
    assert "canonical" not in response.json()["schema"][0]
    assert "canonical" not in _stored_doc(project_id)["schema_list"][0]


@pytest.mark.parametrize("bad", [123, ["nose"], "x" * 33])
def test_put_rejects_a_malformed_canonical_without_touching_the_row(client, bad):
    project_id = _mk_project()
    _write_doc(project_id, _points("p1", canonical={"p1": "nose"}))
    before = _stored_raw(project_id)

    response = client.put(f"/api/projects/{project_id}/keypoint_schema", json={
        "schema": [{"name": "p1", "label_ru": "P1", "label_en": "P1",
                    "parent": None, "canonical": bad}]})

    assert response.status_code == 400, response.text
    detail = response.json()["detail"]
    assert detail["key"] == "error.schemaCanonicalInvalid"
    assert detail["fallback"]
    assert _stored_raw(project_id) == before


# ---------------------------------------------------------------------------
# 3. the override map groups an unrecognised point name under a canonical name
# ---------------------------------------------------------------------------
def test_override_map_groups_p1_under_nose_and_is_absent_without_it():
    points = [{"name": "p1", "x": 0.2, "y": 0.3, "visibility": 1.0}]

    assert canonical_keypoints(points) == {}
    grouped = canonical_keypoints(points, canonical_by_name={"p1": "Nose"})

    assert grouped["nose"] == pytest.approx((0.2, 0.3))


# ---------------------------------------------------------------------------
# 4. end to end: p1/p2/p3 + canonical == literal nose/withers/hip
# ---------------------------------------------------------------------------
def test_canonical_geometry_matches_the_literal_names():
    project_id = _mk_project()
    _write_doc(project_id, _points("p1", "p2", "p3",
                                   canonical={"p1": "nose", "p2": "withers",
                                              "p3": "hip"}))
    rows = _add_keypoint_rows(project_id, [
        ("p1", (0.20, 0.30)), ("p2", (0.50, 0.45)), ("p3", (0.60, 0.45))])

    db = SessionLocal()
    try:
        with_override = _predict(rows, project_id=project_id, db=db)
    finally:
        db.close()

    literal_schema_project = _mk_project()  # no custom row: the default 17
    literal = [
        {"name": "nose", "x": 0.20, "y": 0.30, "visibility": 1.0},
        {"name": "withers", "x": 0.50, "y": 0.45, "visibility": 1.0},
        {"name": "hip", "x": 0.60, "y": 0.45, "visibility": 1.0},
    ]
    without_override = _predict(literal, project_id=literal_schema_project)

    assert with_override["behavior"] == without_override["behavior"] == "lie"
    assert with_override["confidence"] == without_override["confidence"]
    assert with_override["reason"] == without_override["reason"]


# ---------------------------------------------------------------------------
# 5. no override: the matcher is still the rule; unknown names still drop
# ---------------------------------------------------------------------------
def test_matcher_still_wins_when_no_override_exists():
    assert canonical_keypoints(
        [{"name": "Snout", "x": 0.2, "y": 0.3, "visibility": 1.0}]
    )["nose"] == pytest.approx((0.2, 0.3))

    project_id = _mk_project()
    result = _predict([{"name": "p1", "x": 0.2, "y": 0.3, "visibility": 1.0}],
                      project_id=project_id)
    assert result["reason"] == "no_visible_keypoints"
    assert result["behavior"] is None


# ---------------------------------------------------------------------------
# 6. an out-of-vocabulary value is ignored, the matcher runs, one warning
# ---------------------------------------------------------------------------
def test_unknown_canonical_value_is_ignored_and_logged(client, caplog):
    project_id = _mk_project()
    schema = [
        {"name": "p1", "label_ru": "P1", "label_en": "P1", "parent": None,
         "canonical": "toe"},
        {"name": "p2", "label_ru": "P2", "label_en": "P2", "parent": None,
         "canonical": "nose"},
        {"name": "withers", "label_ru": "W", "label_en": "W", "parent": None},
    ]
    put = client.put(f"/api/projects/{project_id}/keypoint_schema",
                     json={"schema": schema})
    assert put.status_code == 200, put.text
    kss.invalidate_canonical_cache(project_id)
    rows = _add_keypoint_rows(project_id, [
        ("p1", (0.9, 0.9)), ("p2", (0.20, 0.30)), ("withers", (0.50, 0.45))])

    db = SessionLocal()
    try:
        with caplog.at_level(logging.WARNING, logger="db"):
            result = _predict(rows, project_id=project_id, db=db)
    finally:
        db.close()

    assert result["behavior"] is not None, result
    assert result["reason"] != "no_visible_keypoints"
    warnings = [record.getMessage() for record in caplog.records
                if record.levelno == logging.WARNING]
    expected = (f"project #{project_id} has 1 canonical value(s) "
                f"outside the vocabulary, ignored")
    assert any(expected in message for message in warnings), warnings
    # ``toe`` did not become a canonical point; only nose + withers were used.
    assert "toe" not in result["received_names"]


# ---------------------------------------------------------------------------
# 7. the cache is invalidated by PUT: a saved mapping is visible at once
# ---------------------------------------------------------------------------
def test_put_invalidates_the_cached_override(client):
    project_id = _mk_project()
    first = client.put(f"/api/projects/{project_id}/keypoint_schema", json={
        "schema": _points("p1", "p2", "p3",
                          canonical={"p1": "nose", "p2": "withers",
                                     "p3": "hip"})})
    assert first.status_code == 200, first.text
    rows = _add_keypoint_rows(project_id, [
        ("p1", (0.20, 0.30)), ("p2", (0.50, 0.45)), ("p3", (0.60, 0.45))])

    db = SessionLocal()
    try:
        before = _predict(rows, project_id=project_id, db=db)
        assert before["behavior"] == "lie"
        db.commit()  # end the read transaction so the PUT is visible next read

        changed = client.put(f"/api/projects/{project_id}/keypoint_schema", json={
            "schema": _points("p1", "p2", "p3",
                              canonical={"p1": "head_top", "p2": "withers",
                                         "p3": "hip"})})
        assert changed.status_code == 200, changed.text

        after = _predict(rows, project_id=project_id, db=db)
    finally:
        db.close()

    assert before["behavior"] == "lie"
    # S2 (rules v2) folds "needs a nose" and "needs a spine" into one refusal:
    # without a nose the pose rules cannot decide at all.
    assert after["behavior"] is None, after
    assert after["reason"] == "need_nose_and_spine", after
    assert before["reason"] != after["reason"]


# ---------------------------------------------------------------------------
# 8. full backup export -> restore keeps ``canonical`` on every point
# ---------------------------------------------------------------------------
def test_full_backup_roundtrip_preserves_canonical(tmp_path):
    from services.backup_service import export_full_project, import_full_project

    project_id = _mk_project()
    _write_doc(project_id, _points("p1", "p2", "p3",
                                   canonical={"p1": "nose", "p2": "withers",
                                              "p3": "hip"}))

    out_path = tmp_path / "full_backup.zip"
    db = SessionLocal()
    try:
        export_full_project(db, project_id, out_path=str(out_path),
                            include_videos=False)
    finally:
        db.close()

    with zipfile.ZipFile(out_path) as archive:
        exported = json.loads(archive.read("keypoint_schema.json"))
    assert [point["canonical"] for point in exported["schema_list"]] == [
        "nose", "withers", "hip"]

    db = SessionLocal()
    try:
        restored_id = int(import_full_project(db, str(out_path))["project_id"])
    finally:
        db.close()

    restored = _stored_doc(restored_id)
    assert [point["canonical"] for point in restored["schema_list"]] == [
        "nose", "withers", "hip"]


# ---------------------------------------------------------------------------
# 9. export payloads are unchanged: no ``canonical`` key, same key set
# ---------------------------------------------------------------------------
def _has_key(value, key: str) -> bool:
    if isinstance(value, dict):
        return key in value or any(_has_key(v, key) for v in value.values())
    if isinstance(value, list):
        return any(_has_key(item, key) for item in value)
    return False


def test_exports_do_not_gain_a_canonical_key(tmp_path):
    from services.export_service import export_coco_impl, pose_yaml_extras

    project_id = _mk_project()
    _write_doc(project_id, _points("p1", "p2", "p3",
                                   canonical={"p1": "nose", "p2": "withers",
                                              "p3": "hip"}))
    image_path = tmp_path / "frame.jpg"
    Image.new("RGB", (640, 640), (30, 30, 30)).save(image_path, format="JPEG")

    db = SessionLocal()
    try:
        image = ImageModel(project_id=project_id, filename="frame.jpg",
                           path=str(image_path), width=640, height=640,
                           original_width=640, original_height=640,
                           is_deleted=False)
        db.add(image)
        db.flush()
        annotation = Annotation(image_id=image.id, x=0.1, y=0.1, w=0.2,
                                h=0.2, label="pig")
        db.add(annotation)
        db.flush()
        db.add(Keypoint(annotation_id=annotation.id, name="p1",
                        x=0.2, y=0.2, visibility=1.0))
        db.commit()

        coco_zip = export_coco_impl(db, project_id, naming="original")
        yaml_block = pose_yaml_extras(db, project_id)
    finally:
        db.close()

    with zipfile.ZipFile(coco_zip) as archive:
        coco_name = next(name for name in archive.namelist()
                         if name.endswith(".json") and "coco" in name)
        coco = json.loads(archive.read(coco_name))

    assert _has_key(coco, "canonical") is False
    # The COCO category keys are the same set as before this change.
    assert set(coco["categories"][0]) == {"id", "name", "keypoints", "skeleton"}
    assert "canonical" not in yaml_block


# ---------------------------------------------------------------------------
# 10. no session: overrides are empty, the matcher runs, nothing is opened
# ---------------------------------------------------------------------------
def test_prediction_without_db_opens_no_session(monkeypatch):
    from services import behavior_service

    def _boom(*_args, **_kwargs):  # pragma: no cover - must never run
        raise AssertionError("behavior prediction opened a database session")

    monkeypatch.setattr("database.SessionLocal", _boom)

    result = behavior_service.predict_behavior_from_keypoints(
        [{"name": "Snout", "x": 0.20, "y": 0.30, "visibility": 1.0},
         {"name": "withers", "x": 0.50, "y": 0.45, "visibility": 1.0}],
        project_id=987654, thresholds={})

    assert result["behavior"] == "lie", result


# ---------------------------------------------------------------------------
# cache contract beyond PUT: db guard, DELETE, ensure_project_schema, TTL
# ---------------------------------------------------------------------------
class _UntouchableSession:
    """Any attribute access means the guard executed a query on the session."""

    def __getattr__(self, name):
        raise AssertionError(
            f"canonical_overrides_cached touched the session ({name})")


def test_cached_overrides_without_a_session_is_empty_and_never_queries():
    assert kss.canonical_overrides_cached(None, 12345) == {}
    assert kss.canonical_overrides_cached(_UntouchableSession(), None) == {}
    assert kss.canonical_overrides_cached(None, None) == {}


def test_delete_schema_invalidates_the_cached_override(client):
    project_id = _mk_project()
    _write_doc(project_id, _points("p1", canonical={"p1": "nose"}))

    db = SessionLocal()
    try:
        assert kss.canonical_overrides_cached(db, project_id) == {"p1": "nose"}
    finally:
        db.close()

    response = client.delete(f"/api/projects/{project_id}/keypoint_schema")
    assert response.status_code == 200, response.text

    db = SessionLocal()
    try:
        assert kss.canonical_overrides_cached(db, project_id) == {}
    finally:
        db.close()


def test_ensure_project_schema_invalidates_the_cache_on_create_and_replace():
    project_id = _mk_project()

    db = SessionLocal()
    try:
        created = kss.ensure_project_schema(
            db, project_id,
            _points("p1", "p2", canonical={"p1": "nose", "p2": "withers"}))
        db.commit()
        assert created["created"] is True, created
        assert kss.canonical_overrides_cached(db, project_id) == {
            "p1": "nose", "p2": "withers"}

        replaced = kss.ensure_project_schema(
            db, project_id, _points("p1", canonical={"p1": "hip"}))
        db.commit()
        assert replaced["replaced"] is True, replaced
        assert kss.canonical_overrides_cached(db, project_id) == {"p1": "hip"}
    finally:
        db.close()


def test_cached_override_expires_after_the_ttl(monkeypatch):
    project_id = _mk_project()
    _write_doc(project_id, _points("p1", canonical={"p1": "nose"}))

    db = SessionLocal()
    try:
        assert kss.canonical_overrides_cached(db, project_id) == {"p1": "nose"}
        # A writer in another process (or an import that has flushed but not
        # committed) changes the row; nothing tells this process, so only the
        # TTL can make the value visible.
        _write_doc(project_id, _points("p1", canonical={"p1": "hip"}))
        db.commit()  # end the read transaction so the next read sees the row
        assert kss.canonical_overrides_cached(db, project_id) == {"p1": "nose"}

        monkeypatch.setattr(kss, "_CANONICAL_CACHE_TTL", 0.0)
        assert kss.canonical_overrides_cached(db, project_id) == {"p1": "hip"}
    finally:
        db.close()


def _add_behavior_sample(project_id: int, behavior: str, coords) -> None:
    db = SessionLocal()
    try:
        image = ImageModel(project_id=project_id,
                           filename=f"{uuid.uuid4().hex}.jpg", path="",
                           width=640, height=640, is_deleted=False)
        db.add(image)
        db.flush()
        annotation = Annotation(image_id=image.id, x=0.1, y=0.1, w=0.5, h=0.5,
                                label="pig", behavior=behavior)
        db.add(annotation)
        db.flush()
        for name, (x, y) in coords:
            db.add(Keypoint(annotation_id=annotation.id, name=name, x=x, y=y,
                            visibility=1.0))
        db.commit()
    finally:
        db.close()


def test_calibration_reads_the_canonical_overrides():
    """Calibration must see a mapped dataset, not ``no_visible_keypoints``.

    S2 measures in torso lengths, so the fixture carries a hip (the torso) and
    two hooves (``lie`` is decided by ``hoof_offset``; without legs the rules
    would read the spine span and the label would not be reproducible). The
    point of the test is unchanged: the project's ``canonical`` map is what
    turns ``p1..p5`` into a measurable pig.
    """
    from services.behavior_service import calibrate_behavior_thresholds

    project_id = _mk_project()
    _write_doc(project_id, _points("p1", "p2", "p3", "p4", "p5",
                                   canonical={"p1": "nose", "p2": "withers",
                                              "p3": "hip", "p4": "hoof_FL",
                                              "p5": "hoof_FR"}))
    coords = [("p1", (0.20, 0.30)), ("p2", (0.50, 0.45)), ("p3", (0.60, 0.45)),
              ("p4", (0.48, 0.48)), ("p5", (0.52, 0.48))]
    for _ in range(10):
        _add_behavior_sample(project_id, "lie", coords)

    db = SessionLocal()
    try:
        result = calibrate_behavior_thresholds(db, project_id)
    finally:
        db.close()

    assert result["n_pairs"] == 10, result
    # Without the override every sample would be ``no_visible_keypoints``, the
    # answer would be the "not enough data" object and there would be no CV.
    assert "metrics" in result, result
    assert result["metrics"]["cv_accuracy"] == 1.0, result
    assert set(result["metrics"]["per_class"]) == {"lie"}, result["metrics"]

