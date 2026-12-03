"""Phase 2: the import schema-conflict hand-off (ADR-0023).

``inspect`` reports what a dataset archive would do to the project schema,
``commit`` runs the import with the chosen policy, ``cancel`` throws the archive
away. The token is one-shot, bound to one project and one user, and dies after
an hour. Everything here builds a tiny synthetic dataset in memory; the
Mendeley archive is the orchestrator's acceptance fixture, never a unit test.

The invariant behind every assertion: a ``replace`` never deletes or renames a
keypoint (ADR-0022 §4), so the response has to say how many rows became
invisible (``orphan_keypoints``), and a caller without ``project.manage`` can
import but never rewrite the schema (ADR-0022 §2.1).
"""
from __future__ import annotations

import io
import json
import os
import threading
import time
import uuid
import zipfile
import zlib

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

import routers.imports as imports_router
import services.zip_import_service as zip_import_service
from config import KEYPOINT_SCHEMA
from models import ProjectKeypointSchema, User, UserProjectAccess
from services import keypoint_schema_service as kss

PASSWORD = "pass12345678"

#: The 22 points of the Mendeley pig-pose acceptance dataset.
NAMES_22 = [
    "Snout", "Neck", "Base left ear", "Base right ear", "Tip left ear",
    "Tip right ear", "Left shoulder", "Right shoulder", "Left elbow",
    "Right elbow", "Left hand", "Right hand", "Left flank", "Right flank",
    "Left hip", "Right hip", "Left knee", "Right knee", "Left foot",
    "Right foot", "Base tail", "Tip tail",
]
DEFAULT_NAMES = [row[0] for row in KEYPOINT_SCHEMA]


# ---------------------------------------------------------------------------
# fixtures
# ---------------------------------------------------------------------------
@pytest.fixture
def client():
    from app import app as fastapi_app
    return TestClient(fastapi_app)


@pytest.fixture(autouse=True)
def _clean_class_state():
    """Reset the shared import limiter and drop leftover inspections.

    ``inspect`` uses the same ``local`` bucket as the legacy import route, so a
    test that forgets to reset it makes the next module's import a 429.
    """
    _reset_limiter()
    yield
    _reset_limiter()
    tokens = list(imports_router.IMPORT_INSPECTIONS)
    for token in tokens:
        imports_router._drop_inspection(token)


def _reset_limiter() -> None:
    """Inspect shares the legacy ``local`` bucket: 5 per 600 s."""
    from services.rate_limiter import _limiter_import
    with _limiter_import._lock:
        _limiter_import._buckets.clear()


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
def _session():
    from app import SessionLocal
    return SessionLocal()


def _jpeg(seed: int = 1) -> bytes:
    image = Image.new("RGB", (640, 640), (20, 20, 20))
    draw = ImageDraw.Draw(image)
    x = (seed * 37) % 500
    y = (seed * 53) % 500
    draw.rectangle([x, y, x + 96, y + 96], fill=(235, 235, 235))
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=92)
    return buffer.getvalue()


def _mk_project(object_class: str = "pig") -> int:
    from app import Project
    from logger import utcnow
    db = _session()
    try:
        project = Project(name=f"phase2_{uuid.uuid4().hex[:8]}",
                          created_at=utcnow(), is_deleted=False,
                          object_class=object_class,
                          object_class_source="list")
        db.add(project)
        db.commit()
        db.refresh(project)
        return int(project.id)
    finally:
        db.close()


def _pose_zip(names, image_count: int = 1) -> bytes:
    """A COCO pose archive: every frame carries every point."""
    flat = []
    for index in range(len(names)):
        flat.extend([100.0 + index * 8.0, 100.0 + index * 8.0, 2.0])
    skeleton = [[1, 2], [2, 3]] if len(names) > 2 else [[1, 2]]
    images = []
    annotations = []
    frames = {}
    for index in range(image_count):
        image_id = index + 1
        frame_name = f"pig_{image_id}.jpg"
        images.append({"id": image_id, "file_name": frame_name,
                       "width": 640, "height": 640})
        annotations.append({"id": image_id, "image_id": image_id,
                            "category_id": 1, "bbox": [100.0, 100.0, 120.0, 120.0],
                            "keypoints": list(flat)})
        frames[frame_name] = _jpeg(seed=image_id)
    payload = {
        "images": images,
        "annotations": annotations,
        "categories": [{"id": 1, "name": "pig", "keypoints": list(names),
                        "skeleton": skeleton}],
    }
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for frame_name, data in frames.items():
            archive.writestr(frame_name, data)
        archive.writestr("ann.json", json.dumps(payload))
    return buffer.getvalue()


def _set_schema(project_id: int, names) -> None:
    payload = json.dumps([{"name": name, "label_ru": name, "label_en": name,
                           "parent": None} for name in names])
    db = _session()
    try:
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


def _schema_names(project_id: int):
    db = _session()
    try:
        row = (db.query(ProjectKeypointSchema)
                 .filter(ProjectKeypointSchema.project_id == project_id).first())
        if row is None or not row.schema_json:
            return None
        raw = json.loads(row.schema_json)
        # ADR-0024: a row may hold the legacy list or {"schema_list", "edges"}.
        if isinstance(raw, dict):
            raw = raw.get("schema_list") or []
        return [item["name"] for item in raw]
    finally:
        db.close()


def _add_keypoint(project_id: int, name: str) -> None:
    from app import Annotation, ImageModel, Keypoint
    db = _session()
    try:
        image = ImageModel(project_id=project_id,
                           filename=f"{uuid.uuid4().hex}.jpg", path="",
                           width=640, height=640,
                           original_width=640, original_height=640,
                           is_deleted=False)
        db.add(image)
        db.flush()
        annotation = Annotation(image_id=image.id, x=0.1, y=0.1, w=0.2, h=0.2,
                                label="pig")
        db.add(annotation)
        db.flush()
        db.add(Keypoint(annotation_id=annotation.id, name=name, x=0.2, y=0.2,
                        visibility=1.0))
        db.commit()
    finally:
        db.close()


def _count(project_id: int, model) -> int:
    from app import Annotation, ImageModel
    db = _session()
    try:
        if model is ImageModel:
            return int(db.query(ImageModel)
                         .filter(ImageModel.project_id == project_id).count())
        return int(db.query(Annotation)
                     .join(ImageModel, ImageModel.id == Annotation.image_id)
                     .filter(ImageModel.project_id == project_id).count())
    finally:
        db.close()


def _keypoint_names(project_id: int) -> list:
    from app import Annotation, ImageModel, Keypoint
    db = _session()
    try:
        rows = (db.query(Keypoint.name)
                  .join(Annotation, Annotation.id == Keypoint.annotation_id)
                  .join(ImageModel, ImageModel.id == Annotation.image_id)
                  .filter(ImageModel.project_id == project_id,
                          ImageModel.is_deleted.is_(False)).all())
        return sorted(name for (name,) in rows)
    finally:
        db.close()


def _inspect(client, project_id: int, payload: bytes) -> dict:
    response = client.post(
        f"/api/projects/{project_id}/import/inspect",
        files={"file": ("dataset.zip", payload, "application/zip")},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert set(body) >= {"token", "format", "files", "images", "annotations",
                         "incoming_schema", "current_schema", "diff",
                         "needs_confirmation", "recommended_policy",
                         "can_replace", "unnamed_keypoints", "warnings"}
    return body


def _commit(client, project_id: int, token: str, policy: str):
    return client.post(f"/api/projects/{project_id}/import/commit",
                       json={"token": token, "schema_policy": policy})


def _zip_bytes(members) -> bytes:
    """A zip from ``(name, payload)`` pairs, in the order given."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name, payload in members:
            archive.writestr(name, payload)
    return buffer.getvalue()


def _corrupt_first_deflate(payload: bytes) -> bytes:
    """Flip one byte of the first stored deflate stream; CRC stays wrong.

    The member decodes to garbage or fails mid-stream, which is what a truncated
    upload or a damaged disk produces: a ``zlib.error`` from the read, not from
    ``ZipFile()`` (the central directory is intact).
    """
    data = bytearray(payload)
    header = data.find(b"PK\x03\x04")
    assert header >= 0
    name_len = int.from_bytes(data[header + 26:header + 28], "little")
    extra_len = int.from_bytes(data[header + 28:header + 30], "little")
    data[header + 30 + name_len + extra_len] ^= 0xFF
    return bytes(data)


# ---------------------------------------------------------------------------
# inspect
# ---------------------------------------------------------------------------
def test_inspect_fresh_project_needs_no_confirmation(client):
    project_id = _mk_project()

    body = _inspect(client, project_id, _pose_zip(NAMES_22))

    assert body["format"] == "coco"
    assert body["files"] == {"selected": ["ann.json"], "skipped": []}
    assert body["images"] == 1
    assert body["annotations"] == 1
    assert body["incoming_schema"]["source"] == "coco"
    assert body["incoming_schema"]["names"] == NAMES_22
    assert body["incoming_schema"]["points"] == 22
    # A chain of two edges over 22 points: two parent links, as index pairs.
    assert len(body["incoming_schema"]["edges"]) == 2
    assert all(len(edge) == 2 for edge in body["incoming_schema"]["edges"])
    assert body["current_schema"]["source"] == "default"
    assert body["current_schema"]["names"] == DEFAULT_NAMES
    assert body["current_schema"]["points"] == len(KEYPOINT_SCHEMA)
    assert body["needs_confirmation"] is False
    assert body["recommended_policy"] == "auto"
    assert body["can_replace"] is True
    assert body["unnamed_keypoints"] is False
    assert "import.warn.noMatchingKeypoints" in body["warnings"]
    assert "import.warn.noSchema" not in body["warnings"]

    committed = _commit(client, project_id, body["token"],
                        body["recommended_policy"])

    assert committed.status_code == 200, committed.text
    result = committed.json()
    assert result["schema_created"] is True
    assert result["schema_replaced"] is False
    assert result["schema_points"] == 22
    assert result["keypoints_imported"] == 22
    assert result["keypoints_skipped_schema"] == 0
    assert result["orphan_keypoints"] == 0
    assert _schema_names(project_id) == NAMES_22


def test_inspect_conflict_reports_counts(client):
    project_id = _mk_project()
    _add_keypoint(project_id, DEFAULT_NAMES[0])
    incoming = DEFAULT_NAMES + ["new_a", "new_b", "new_c", "new_d", "new_e"]

    body = _inspect(client, project_id, _pose_zip(incoming))

    diff = body["diff"]
    assert body["needs_confirmation"] is True
    assert body["recommended_policy"] == "replace"
    assert body["can_replace"] is True
    assert diff["matching_names"] == 17
    assert diff["added"] == ["new_a", "new_b", "new_c", "new_d", "new_e"]
    assert diff["removed"] == []
    assert diff["incoming_superset"] is True
    assert diff["existing_keypoints"] == 1
    assert diff["orphan_names"] == []
    assert diff["orphan_keypoint_count"] == 0
    assert "import.warn.orphans" not in body["warnings"]
    assert "import.warn.noMatchingKeypoints" not in body["warnings"]


def test_inspect_yolo_reports_the_dataset_schema(client):
    """Labels are copied, image bytes are only stubbed: the YOLO layout holds."""
    project_id = _mk_project()
    label = "0 0.5 0.5 0.4 0.4 0.30 0.30 2 0.40 0.40 2\n"
    yaml = "kpt_shape: [2, 3]\nkpt_names: ['Snout', 'Neck']\n"
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("images/f1.jpg", _jpeg(seed=3))
        archive.writestr("labels/f1.txt", label)
        archive.writestr("data.yaml", yaml)

    body = _inspect(client, project_id, buffer.getvalue())

    assert body["format"] == "yolo"
    assert body["images"] == 1
    assert body["annotations"] == 1
    assert body["incoming_schema"]["source"] == "yolo"
    assert body["incoming_schema"]["names"] == ["Snout", "Neck"]
    assert body["incoming_schema"]["points"] == 2
    assert body["incoming_schema"]["edges"] == []
    assert body["unnamed_keypoints"] is False
    assert "import.warn.unnamedKeypoints" not in body["warnings"]


def test_inspect_photo_archive_is_not_an_error(client):
    project_id = _mk_project()
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("photo_1.jpg", _jpeg(seed=4))
        archive.writestr("photo_2.jpg", _jpeg(seed=5))

    body = _inspect(client, project_id, buffer.getvalue())

    assert body["format"] == "images_only"
    assert body["images"] == 2
    assert body["annotations"] == 0
    assert body["incoming_schema"] == {"source": None, "names": [],
                                       "edges": [], "points": 0}
    assert body["diff"]["added"] == []
    assert body["needs_confirmation"] is False
    assert body["recommended_policy"] == "auto"
    assert "import.warn.noSchema" in body["warnings"]


def test_inspect_schemaless_archive_skips_the_dialog_with_keypoints(client):
    """Only boxes: no schema to choose, so no dialog even with keypoints."""
    project_id = _mk_project()
    _add_keypoint(project_id, DEFAULT_NAMES[0])
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("photo_1.jpg", _jpeg(seed=8))

    body = _inspect(client, project_id, buffer.getvalue())

    assert body["format"] == "images_only"
    assert body["incoming_schema"]["points"] == 0
    # The removed names are reported, but they are not a choice: nothing would
    # change under any policy, so the dialog must not open (plan §6.1.1).
    assert body["diff"]["removed"] == DEFAULT_NAMES
    assert body["diff"]["existing_keypoints"] == 1
    assert body["needs_confirmation"] is False
    assert body["recommended_policy"] == "auto"
    assert "import.warn.noSchema" in body["warnings"]


# ---------------------------------------------------------------------------
# commit: keep / replace
# ---------------------------------------------------------------------------
def test_commit_keep_skips_nonmatching(client):
    project_id = _mk_project()
    _set_schema(project_id, ["old_a", "old_b"])
    _add_keypoint(project_id, "old_a")

    body = _inspect(client, project_id, _pose_zip(NAMES_22))
    assert body["diff"]["matching_names"] == 0
    # The one existing row would become invisible, so keep is recommended.
    assert body["diff"]["orphan_keypoint_count"] == 1
    assert body["recommended_policy"] == "keep"
    assert "import.warn.orphans" in body["warnings"]
    assert "import.warn.noMatchingKeypoints" in body["warnings"]

    committed = _commit(client, project_id, body["token"], "keep")

    assert committed.status_code == 200, committed.text
    result = committed.json()
    assert result["keypoints_imported"] == 0
    assert result["keypoints_skipped_schema"] == 22
    assert result["added_annotations"] == 1
    assert result["schema_created"] is False
    assert result["schema_replaced"] is False
    assert result["schema_points"] == 2
    assert result["orphan_keypoints"] == 0
    assert _schema_names(project_id) == ["old_a", "old_b"]
    assert _keypoint_names(project_id) == ["old_a"]


def test_commit_replace_creates_orphans_and_backup(client):
    project_id = _mk_project()
    _set_schema(project_id, ["old_a", "old_b"])
    _add_keypoint(project_id, "old_a")
    _add_keypoint(project_id, "old_b")

    body = _inspect(client, project_id, _pose_zip(NAMES_22))
    assert body["diff"]["orphan_keypoint_count"] == 2

    committed = _commit(client, project_id, body["token"], "replace")

    assert committed.status_code == 200, committed.text
    result = committed.json()
    assert result["schema_replaced"] is True
    assert result["schema_created"] is False
    assert result["schema_points"] == 22
    assert result["keypoints_imported"] == 22
    assert result["orphan_keypoints"] == 2
    backup = result["schema_backup"]
    assert backup and os.sep not in backup and "/" not in backup
    assert os.path.isfile(os.path.join(kss.BACKUP_DIR, backup)), backup
    assert _schema_names(project_id) == NAMES_22
    # Old rows are neither deleted nor renamed (ADR-0022 §4).
    names = _keypoint_names(project_id)
    assert names.count("old_a") == 1
    assert names.count("old_b") == 1


# ---------------------------------------------------------------------------
# token lifetime and scope
# ---------------------------------------------------------------------------
def test_commit_token_ttl_and_scope(client):
    project_id = _mk_project()
    other_project_id = _mk_project()

    # Unknown and malformed tokens are the same 404.
    assert _commit(client, project_id, "0" * 32, "auto").status_code == 404
    malformed = _commit(client, project_id, "not-a-token", "auto")
    assert malformed.status_code == 404
    assert malformed.json()["detail"]["key"] == "error.importInspectInvalid"

    # Another project cannot spend this project's token.
    _reset_limiter()
    body = _inspect(client, project_id, _pose_zip(NAMES_22))
    foreign = _commit(client, other_project_id, body["token"], "auto")
    assert foreign.status_code == 404
    assert foreign.json()["detail"]["key"] == "error.importInspectInvalid"
    assert body["token"] in imports_router.IMPORT_INSPECTIONS

    # Another user cannot spend it either (local mode: user id 0).
    imports_router.IMPORT_INSPECTIONS[body["token"]]["user_id"] = 987654
    other_user = _commit(client, project_id, body["token"], "auto")
    assert other_user.status_code == 404

    # An hour is the limit; the expired token is dropped with its archive.
    _reset_limiter()
    expired_body = _inspect(client, project_id, _pose_zip(NAMES_22))
    expired_path = imports_router.IMPORT_INSPECTIONS[expired_body["token"]]["path"]
    assert os.path.isfile(expired_path)
    imports_router.IMPORT_INSPECTIONS[expired_body["token"]]["created_at"] = (
        time.time() - 7200)
    expired = _commit(client, project_id, expired_body["token"], "auto")
    assert expired.status_code == 410
    assert expired.json()["detail"]["key"] == "error.importInspectExpired"
    assert not os.path.exists(expired_path)
    assert expired_body["token"] not in imports_router.IMPORT_INSPECTIONS

    # An unknown policy is rejected before anything is imported or consumed.
    _reset_limiter()
    bad_policy_body = _inspect(client, project_id, _pose_zip(NAMES_22))
    bad = _commit(client, project_id, bad_policy_body["token"], "shred")
    assert bad.status_code == 400
    assert bad.json()["detail"]["key"] == "error.importInvalidPolicy"

    # A consumed token cannot be replayed.
    replay_body = _inspect(client, project_id, _pose_zip(NAMES_22))
    first = _commit(client, project_id, replay_body["token"], "auto")
    assert first.status_code == 200, first.text
    replay = _commit(client, project_id, replay_body["token"], "auto")
    assert replay.status_code == 404


def test_cleanup_removes_expired_inspections(client):
    now = time.time()
    stale_token = "a" * 32
    live_token = "b" * 32
    stale_path = os.path.join(imports_router.IMPORT_DIR,
                              f"_inspect_{stale_token}.zip")
    live_path = os.path.join(imports_router.IMPORT_DIR,
                             f"_inspect_{live_token}.zip")
    for path in (stale_path, live_path):
        with open(path, "wb") as handle:
            handle.write(b"PK\x05\x06" + b"\x00" * 18)
    imports_router.IMPORT_INSPECTIONS[stale_token] = {
        "path": stale_path, "project_id": 0, "user_id": 0,
        "created_at": now - 7200,
    }
    imports_router.IMPORT_INSPECTIONS[live_token] = {
        "path": live_path, "project_id": 0, "user_id": 0,
        "created_at": now - 60,
    }

    assert imports_router._cleanup_inspections(now=now) == 1
    assert stale_token not in imports_router.IMPORT_INSPECTIONS
    assert live_token in imports_router.IMPORT_INSPECTIONS
    assert not os.path.exists(stale_path)
    assert os.path.exists(live_path)

    # Startup cleanup: 24 h of grace and the whole store goes away.
    old = now - 90000
    os.utime(live_path, (old, old))
    imports_router.cleanup_stale_inspections(now=now)
    assert not os.path.exists(live_path)
    assert imports_router.IMPORT_INSPECTIONS == {}


# ---------------------------------------------------------------------------
# cancel
# ---------------------------------------------------------------------------
def test_cancel_deletes_temp_zip(client):
    from app import Annotation, ImageModel
    project_id = _mk_project()

    body = _inspect(client, project_id, _pose_zip(NAMES_22))
    token = body["token"]
    zip_path = imports_router.IMPORT_INSPECTIONS[token]["path"]
    assert os.path.isfile(zip_path)

    cancelled = client.post(
        f"/api/projects/{project_id}/import/inspect/cancel",
        json={"token": token})

    assert cancelled.status_code == 200, cancelled.text
    assert cancelled.json() == {"status": "cancelled"}
    assert not os.path.exists(zip_path)
    assert token not in imports_router.IMPORT_INSPECTIONS
    assert _count(project_id, ImageModel) == 0
    assert _count(project_id, Annotation) == 0
    assert _schema_names(project_id) is None
    # Cancelling twice is an unknown token, not an error page.
    again = client.post(
        f"/api/projects/{project_id}/import/inspect/cancel",
        json={"token": token})
    assert again.status_code == 404


# ---------------------------------------------------------------------------
# permissions (team mode)
# ---------------------------------------------------------------------------
@pytest.fixture
def team(monkeypatch):
    monkeypatch.setenv("AUTH_MODE", "team")
    import app as app_mod
    from logger import utcnow
    from services.auth_service import hash_password

    suffix = uuid.uuid4().hex[:8]
    manager_name = f"phase2_mgr_{suffix}"
    annotator_name = f"phase2_ann_{suffix}"
    client = TestClient(app_mod.app)
    db = app_mod.SessionLocal()
    try:
        def _user(username: str, role: str) -> int:
            row = db.query(User).filter(User.username == username).first()
            if row is None:
                row = User(username=username,
                           password_hash=hash_password(PASSWORD),
                           role=role, is_active=1, created_at=utcnow())
                db.add(row)
                db.flush()
            return int(row.id)

        _user(manager_name, "manager")
        annotator_id = _user(annotator_name, "annotator")
        project = app_mod.Project(name=f"phase2_team_{suffix}",
                                  created_at=utcnow(), is_deleted=False,
                                  object_class="pig", object_class_source="list")
        db.add(project)
        db.flush()
        project_id = int(project.id)
        db.add(UserProjectAccess(user_id=annotator_id, project_id=project_id))
        db.commit()
    finally:
        db.close()

    yield client, project_id, manager_name, annotator_name

    db = app_mod.SessionLocal()
    try:
        (db.query(UserProjectAccess)
           .filter(UserProjectAccess.project_id == project_id)
           .delete(synchronize_session=False))
        db.commit()
    except Exception:  # pragma: no cover - best effort cleanup
        db.rollback()
    finally:
        db.close()


def _login(client, username: str) -> None:
    client.post("/api/auth/logout")
    response = client.post("/api/auth/login",
                           json={"username": username, "password": PASSWORD})
    assert response.status_code == 200, response.text


def test_annotator_cannot_replace_but_can_keep(team):
    client, project_id, manager_name, annotator_name = team
    _set_schema(project_id, ["old_a", "old_b"])
    _add_keypoint(project_id, "old_a")

    _login(client, annotator_name)
    # ``annotation.write`` on the new route: an unregistered team path is 403.
    body = _inspect(client, project_id, _pose_zip(NAMES_22))
    assert body["can_replace"] is False
    assert body["needs_confirmation"] is True
    assert body["recommended_policy"] == "keep"

    denied = _commit(client, project_id, body["token"], "replace")
    assert denied.status_code == 403, denied.text
    assert denied.json()["detail"]["key"] == "error.importSchemaForbidden"

    kept = _commit(client, project_id, body["token"], "keep")
    assert kept.status_code == 200, kept.text
    assert kept.json()["schema_replaced"] is False
    assert kept.json()["schema_points"] == 2
    assert kept.json()["keypoints_imported"] == 0
    assert _schema_names(project_id) == ["old_a", "old_b"]

    _login(client, manager_name)
    manager_view = _inspect(client, project_id, _pose_zip(NAMES_22))
    assert manager_view["can_replace"] is True
    replaced = _commit(client, project_id, manager_view["token"], "replace")
    assert replaced.status_code == 200, replaced.text
    assert replaced.json()["schema_replaced"] is True
    assert replaced.json()["schema_points"] == 22
    assert _schema_names(project_id) == NAMES_22


def test_annotator_replace_on_full_backup_is_not_forbidden(team, monkeypatch):
    """A restore creates a new project: no schema of *this* project changes."""
    client, project_id, _manager_name, annotator_name = team
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("manifest.json", json.dumps(
            {"format": "datasetbuilder_full_backup", "version": 1}))

    _login(client, annotator_name)
    body = _inspect(client, project_id, buffer.getvalue())
    assert body["format"] == "full_backup"
    assert body["can_replace"] is False

    import services.backup_service as backup_service
    monkeypatch.setattr(backup_service, "import_full_project",
                        lambda db, path: {"project_id": 0})

    # ``schema_policy`` is ignored on this path even for an annotator.
    committed = _commit(client, project_id, body["token"], "replace")

    assert committed.status_code == 200, committed.text
    assert committed.json()["is_full_backup"] is True
    assert body["token"] not in imports_router.IMPORT_INSPECTIONS


# ---------------------------------------------------------------------------
# a full project backup stays a restore, not a dataset import
# ---------------------------------------------------------------------------
def test_full_backup_is_delegated_to_the_backup_importer(client, monkeypatch):
    project_id = _mk_project()
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("manifest.json", json.dumps(
            {"format": "datasetbuilder_full_backup", "version": 1}))
        archive.writestr("photos/one.jpg", _jpeg(seed=6))

    body = _inspect(client, project_id, buffer.getvalue())

    assert body["format"] == "full_backup"
    assert body["files"] == {"selected": [], "skipped": []}
    assert body["images"] == 0
    assert body["annotations"] == 0
    assert body["incoming_schema"] == {"source": None, "names": [],
                                       "edges": [], "points": 0}
    assert body["current_schema"]["points"] == len(KEYPOINT_SCHEMA)
    assert body["needs_confirmation"] is False
    assert body["recommended_policy"] == "auto"
    assert body["can_replace"] is False
    assert body["unnamed_keypoints"] is False
    assert body["warnings"] == []
    assert body["token"] in imports_router.IMPORT_INSPECTIONS
    zip_path = imports_router.IMPORT_INSPECTIONS[body["token"]]["path"]
    assert os.path.isfile(zip_path)

    import services.backup_service as backup_service
    restored = {"project_id": 0}
    seen: list = []

    def _fake_import_full_project(db, path):
        seen.append(path)
        return {"project_id": restored["project_id"]}

    monkeypatch.setattr(backup_service, "import_full_project",
                        _fake_import_full_project)

    committed = _commit(client, project_id, body["token"], "auto")

    assert committed.status_code == 200, committed.text
    assert committed.json() == {"status": "ok", "is_full_backup": True,
                                "project_id": 0,
                                "project_name": "Imported Project"}
    assert seen == [zip_path]
    assert body["token"] not in imports_router.IMPORT_INSPECTIONS
    assert not os.path.exists(zip_path)

    # The token is one-shot for this path too.
    replay = _commit(client, project_id, body["token"], "auto")
    assert replay.status_code == 404


# ---------------------------------------------------------------------------
# the legacy endpoint keeps its Phase 1 behaviour
# ---------------------------------------------------------------------------
def test_legacy_import_still_auto(client):
    fresh_project_id = _mk_project()
    legacy = client.post(
        f"/api/projects/{fresh_project_id}/import",
        files={"file": ("dataset.zip", _pose_zip(NAMES_22), "application/zip")},
    )
    assert legacy.status_code == 200, legacy.text
    created = legacy.json()
    assert created["schema_created"] is True
    assert created["schema_points"] == 22
    assert created["keypoints_imported"] == 22
    assert created["orphan_keypoints"] == 0

    # With keypoints already in the project, ``auto`` keeps the schema.
    _reset_limiter()
    project_id = _mk_project()
    _set_schema(project_id, ["old_a", "old_b"])
    _add_keypoint(project_id, "old_a")
    kept = client.post(
        f"/api/projects/{project_id}/import",
        files={"file": ("dataset.zip", _pose_zip(NAMES_22), "application/zip")},
    )
    assert kept.status_code == 200, kept.text
    result = kept.json()
    assert result["schema_created"] is False
    assert result["schema_replaced"] is False
    assert result["schema_points"] == 2
    assert result["keypoints_imported"] == 0
    assert result["keypoints_skipped_schema"] == 22
    assert _schema_names(project_id) == ["old_a", "old_b"]


# ---------------------------------------------------------------------------
# inspect must not unpack images; the archive cap holds
# ---------------------------------------------------------------------------
def test_inspect_does_not_extract_images(client, monkeypatch):
    project_id = _mk_project()
    before = set(os.listdir(imports_router.IMPORT_DIR))

    body = _inspect(client, project_id, _pose_zip(NAMES_22, image_count=2))

    assert body["images"] == 2
    assert body["annotations"] == 2
    after = set(os.listdir(imports_router.IMPORT_DIR))
    added = after - before
    assert len(added) == 1, sorted(added)
    leftover = added.pop()
    assert leftover.startswith("_inspect_") and leftover.endswith(".zip"), leftover
    assert not [name for name in after if name.startswith("pdb_inspect_")]
    assert not [name for name in after if name.lower().endswith(".jpg")]

    # Over the size cap: 413 and the partial archive does not stay behind.
    _reset_limiter()
    monkeypatch.setattr(imports_router, "MAX_IMPORT_BYTES", 16)
    oversized = client.post(
        f"/api/projects/{project_id}/import/inspect",
        files={"file": ("dataset.zip", _pose_zip(NAMES_22), "application/zip")},
    )
    assert oversized.status_code == 413, oversized.text
    assert set(os.listdir(imports_router.IMPORT_DIR)) - before == {leftover}


# ---------------------------------------------------------------------------
# a hostile archive costs bounded work (security audit P1)
# ---------------------------------------------------------------------------
def test_inspect_refuses_a_junk_only_archive(client):
    """Entries the importer ignores still count against the file cap.

    Before the fix, 100 000 ``.bin`` entries ran the loop (with a ``realpath``
    per entry) and answered 200 after ~43 s, pinning a worker thread. The cap
    is now enforced before any per-entry work.
    """
    project_id = _mk_project()
    before = set(os.listdir(imports_router.IMPORT_DIR))
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for index in range(20_000):
            archive.writestr(f"junk/{index}.bin", b"")

    started = time.monotonic()
    response = client.post(
        f"/api/projects/{project_id}/import/inspect",
        files={"file": ("junk.zip", buffer.getvalue(), "application/zip")},
    )
    elapsed = time.monotonic() - started

    assert response.status_code == 413, response.text
    assert response.json()["detail"]["key"] == "error.zipTooManyFiles"
    assert elapsed < 5.0, f"junk archive took {elapsed:.1f}s to refuse"
    assert set(os.listdir(imports_router.IMPORT_DIR)) - before == set()


def test_inspect_refuses_a_directory_only_archive(client):
    """A directory flood is refused before the walk, without a syscall per entry.

    The auditor measured the pre-fix code at **25.04 s** for 20 000 flat ``dN/``
    entries and **119.25 s** for the depth-4 variant, both answering 200. Name
    checks and the total-member ceiling now run before the first syscall, so a
    flood answers 413 in the time it takes to read the name list.

    Directories no longer count against ``MAX_EXTRACTED_FILES`` (``commit``
    counts files, so ``inspect`` must too — security audit P2), so the ceiling
    that refuses a directory flood is :data:`MAX_ARCHIVE_MEMBERS`.
    """
    project_id = _mk_project()
    before = set(os.listdir(imports_router.IMPORT_DIR))
    over = zip_import_service.MAX_ARCHIVE_MEMBERS + 1

    for make_name in (lambda index: f"d{index}/",
                      lambda index: f"u{index}/a/a/a/"):
        payload = _zip_bytes([(make_name(index), b"") for index in range(over)])
        started = time.monotonic()
        response = client.post(
            f"/api/projects/{project_id}/import/inspect",
            files={"file": ("dirs.zip", payload, "application/zip")},
        )
        elapsed = time.monotonic() - started
        assert response.status_code == 413, response.text
        assert response.json()["detail"]["key"] == "error.zipTooManyFiles"
        assert response.json()["detail"]["params"]["max_files"] == \
            zip_import_service.MAX_ARCHIVE_MEMBERS
        assert elapsed < 5.0, (
            f"directory flood took {elapsed:.1f}s to refuse "
            "(25-119 s before the round-2 fix)")
        _reset_limiter()

    assert set(os.listdir(imports_router.IMPORT_DIR)) - before == set()


def test_inspect_admits_a_directory_only_archive_under_the_member_ceiling(client):
    """20 000 directories are admitted for the price of the name list.

    Directories carry no data and create no file, so they cost one name check
    each — no ``realpath``, no ``makedirs``, no placeholder.
    """
    project_id = _mk_project()

    payload = _zip_bytes([(f"d{index}/", b"") for index in range(20_000)])
    started = time.monotonic()
    body = _inspect(client, project_id, payload)
    elapsed = time.monotonic() - started

    assert body["format"] == "images_only"
    assert body["images"] == 0
    assert elapsed < 2.0, f"directory-only archive took {elapsed:.1f}s"


def test_inspect_pure_image_flood_creates_no_placeholders(client):
    """10 000 empty ``.jpg`` entries answered 200 after 15.08 s (P2).

    A pure image archive needs no placeholder file: the count comes from the
    member list and ``detect_format`` answers ``images_only``.
    """
    project_id = _mk_project()

    payload = _zip_bytes([(f"img/{index}.jpg", b"") for index in range(10_000)])

    started = time.monotonic()
    body = _inspect(client, project_id, payload)
    elapsed = time.monotonic() - started

    assert body["format"] == "images_only"
    assert body["images"] == 10_000
    assert body["annotations"] == 0
    assert elapsed < 5.0, f"image flood took {elapsed:.1f}s (15.08 s before)"


def test_a_pure_image_archive_writes_no_placeholder_file(tmp_path):
    """The extractor counts image entries without touching the disk."""
    payload = _zip_bytes([(f"photo_{index}.jpg", _jpeg(seed=index))
                          for index in range(3)])
    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        images = zip_import_service._extract_inspection_files(archive,
                                                              str(tmp_path))

    assert images == 3
    assert list(tmp_path.iterdir()) == []


def test_image_placeholders_are_one_per_label_directory(tmp_path):
    """A placeholder exists so the layout check sees an image next to a label.

    One per directory that ships a ``.txt`` member is enough for
    ``_find_yolo_label_dirs``; every other image entry costs a counter, however
    many there are (security audit P2).
    """
    members = [("labelled/a.jpg", b""), ("labelled/b.jpg", b""),
               ("labelled/a.txt", b"0 0.5 0.5 0.4 0.4\n"),
               ("labelled/c.png", b""), ("unlabelled/d.jpg", b"")]
    with zipfile.ZipFile(io.BytesIO(_zip_bytes(members))) as archive:
        images = zip_import_service._extract_inspection_files(archive,
                                                              str(tmp_path))

    assert images == 4
    written = {path.relative_to(tmp_path).as_posix()
               for path in tmp_path.rglob("*") if path.is_file()}
    assert written == {"labelled/a.jpg", "labelled/a.txt"}
    assert (tmp_path / "labelled" / "a.jpg").stat().st_size == 0


def test_inspect_rejects_an_over_long_member_name(client):
    """A 60 003-character name is refused before any per-name pass (P1).

    The name-level file/directory check walked ``"/".join(parts[:depth])`` for
    every depth, so a 30 000-segment name was O(len²): one 120 KB archive pinned
    a worker thread for 3.67 s, five for 22.66 s (security audit P1).
    """
    project_id = _mk_project()
    before = set(os.listdir(imports_router.IMPORT_DIR))
    long_name = "0y/" + "x/" * 29_999 + "y"
    assert len(long_name) == 60_002
    assert zip_import_service.MAX_INSPECTION_NAME_CHARS == 512

    payload = _zip_bytes([(long_name, b"")])
    started = time.monotonic()
    response = client.post(
        f"/api/projects/{project_id}/import/inspect",
        files={"file": ("deep.zip", payload, "application/zip")},
    )
    elapsed = time.monotonic() - started

    assert response.status_code == 400, response.text
    assert response.json()["detail"]["key"] == "error.zipDangerousPath"
    assert elapsed < 0.5, f"deep-name archive took {elapsed:.2f}s"
    assert set(os.listdir(imports_router.IMPORT_DIR)) - before == set()

    # The cap is a cap, not a ban on long-but-sane names: 512 characters pass
    # and the archive inspects as usual.
    _reset_limiter()
    at_cap = "p/" + "a" * (512 - len("p/") - len(".jpg")) + ".jpg"
    assert len(at_cap) == 512
    body = _inspect(client, project_id, _zip_bytes([(at_cap, b"")]))
    assert body["format"] == "images_only"
    assert body["images"] == 1

    _reset_limiter()
    over_cap = "p/" + "a" * (512 - len("p/") - len(".jpg") + 1) + ".jpg"
    response = client.post(
        f"/api/projects/{project_id}/import/inspect",
        files={"file": ("long.zip", _zip_bytes([(over_cap, b"")]),
                        "application/zip")},
    )
    assert response.status_code == 400, response.text
    assert response.json()["detail"]["key"] == "error.zipDangerousPath"


def test_a_single_txt_does_not_re_enable_the_placeholder_flood(client):
    """One 0-byte ``.txt`` used to buy one placeholder file per image (P2).

    ``labels/only.txt`` + 9 999 ``img/N.jpg`` (997 808 B) cost **13.00 s** of a
    worker thread: ``has_text_member`` switched the whole archive to the
    expensive branch. Placeholders are now per label directory, and ``labels``
    needs none (the layout check finds it by name).
    """
    project_id = _mk_project()

    payload = _zip_bytes([("labels/only.txt", b"")]
                         + [(f"img/{index}.jpg", b"") for index in range(9_999)])

    started = time.monotonic()
    body = _inspect(client, project_id, payload)
    elapsed = time.monotonic() - started

    assert body["format"] == "yolo"
    assert body["images"] == 9_999
    assert body["annotations"] == 0
    assert elapsed < 3.0, f"1-txt + 9 999 images took {elapsed:.1f}s (13.00 s before)"


def test_a_normal_yolo_archive_still_parses(client):
    """The one-placeholder-per-directory rule keeps a YOLO layout working.

    The ``images/`` + ``labels/`` layout needs no placeholder at all: the layout
    check finds ``labels`` by name, and the labels are copied as usual.
    """
    project_id = _mk_project()
    label = "0 0.5 0.5 0.4 0.4 0.30 0.30 2 0.40 0.40 2\n"
    yaml = "kpt_shape: [2, 3]\nkpt_names: ['Snout', 'Neck']\n"

    payload = _zip_bytes([("images/f1.jpg", _jpeg(seed=5)),
                          ("images/f2.jpg", _jpeg(seed=6)),
                          ("labels/f1.txt", label), ("labels/f2.txt", label),
                          ("data.yaml", yaml)])

    body = _inspect(client, project_id, payload)

    assert body["format"] == "yolo"
    assert body["images"] == 2
    assert body["annotations"] == 2
    assert body["incoming_schema"]["names"] == ["Snout", "Neck"]


def test_inspect_admits_the_file_cap_with_directory_entries(client):
    """``inspect`` counts files, as ``commit`` does, not every member.

    10 000 files + explicit ``images/`` and ``labels/`` entries is 10 002
    members: ``commit`` imported it while ``inspect`` answered 413 (security
    audit P2). One more file is still over the cap.
    """
    project_id = _mk_project()
    dirs = [("images/", b""), ("labels/", b"")]

    body = _inspect(client, project_id,
                    _zip_bytes(dirs + [(f"a{index}.bin", b"")
                                       for index in range(10_000)]))
    assert body["format"] == "images_only"
    assert body["images"] == 0

    _reset_limiter()
    response = client.post(
        f"/api/projects/{project_id}/import/inspect",
        files={"file": ("over.zip",
                        _zip_bytes(dirs + [(f"a{index}.bin", b"")
                                           for index in range(10_001)]),
                        "application/zip")},
    )
    assert response.status_code == 413, response.text
    assert response.json()["detail"]["key"] == "error.zipTooManyFiles"


def test_inspect_rejects_a_corrupt_deflate_payload(client):
    """A damaged deflate stream is a 400, not the 500 it used to be (audit-2 P2).

    ``zlib.error`` is neither ``OSError`` nor ``BadZipFile``, so it escaped both
    handlers and became an unhandled 500 ("the server broke") for an archive
    that is merely malformed.
    """
    project_id = _mk_project()
    before = set(os.listdir(imports_router.IMPORT_DIR))
    payload = io.BytesIO()
    with zipfile.ZipFile(payload, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("ann.json", json.dumps(
            {"images": [{"id": 1, "file_name": "a.jpg",
                         "width": 640, "height": 640}],
             "annotations": [{"id": 1, "image_id": 1, "category_id": 1,
                              "bbox": [1.0, 2.0, 3.0, 4.0]}],
             "categories": [{"id": 1, "name": "pig"}]}))
    corrupt = _corrupt_first_deflate(payload.getvalue())

    # The corruption is in the member payload, not in the container: the raw
    # read raises the exception the handler has to catch.
    with zipfile.ZipFile(io.BytesIO(corrupt)) as archive:
        with pytest.raises(zlib.error):
            archive.read("ann.json")

    response = client.post(
        f"/api/projects/{project_id}/import/inspect",
        files={"file": ("broken.zip", corrupt, "application/zip")},
    )

    assert response.status_code == 400, response.text
    assert response.json()["detail"]["key"] == "error.invalidZip"
    assert set(os.listdir(imports_router.IMPORT_DIR)) - before == set()


def test_commit_rejects_a_corrupt_image_payload(client):
    """A corrupt image used to reach ``commit`` as a 500 (security audit P3).

    ``inspect`` never reads image bytes, so the damage only surfaced in
    ``_safe_extract_zip``'s member copy, which caught ``BadZipFile`` but not the
    ``zlib.error`` a broken deflate stream raises. The archive is malformed, not
    the server: 400 ``error.invalidZip``, and the token/archive/scratch dir are
    all cleaned up by the existing ``finally``.
    """
    project_id = _mk_project()
    payload = io.BytesIO()
    with zipfile.ZipFile(payload, "w") as archive:
        # The image is the first deflated member, so the flip lands in its
        # payload; the annotation file is stored and stays readable.
        archive.writestr("photo.png", _jpeg(seed=11),
                         compress_type=zipfile.ZIP_DEFLATED)
        archive.writestr("ann.json", json.dumps(
            {"images": [{"id": 1, "file_name": "photo.png",
                         "width": 640, "height": 640}],
             "annotations": [{"id": 1, "image_id": 1, "category_id": 1,
                              "bbox": [1.0, 2.0, 3.0, 4.0]}],
             "categories": [{"id": 1, "name": "pig"}]}),
            compress_type=zipfile.ZIP_STORED)
    corrupt = _corrupt_first_deflate(payload.getvalue())

    with zipfile.ZipFile(io.BytesIO(corrupt)) as archive:
        with pytest.raises((zlib.error, zipfile.BadZipFile)):
            archive.read("photo.png")

    body = _inspect(client, project_id, corrupt)
    committed = _commit(client, project_id, body["token"],
                        body["recommended_policy"])

    assert committed.status_code == 400, committed.text
    assert committed.json()["detail"]["key"] == "error.invalidZip"
    assert body["token"] not in imports_router.IMPORT_INSPECTIONS


def test_inspect_rejects_a_parent_escape_whatever_the_extension(client):
    """An ignored ``../evil.bin`` was blessed by inspect and refused by commit.

    The ``..`` segment is now checked for every member before the extension
    filter, so inspect and commit agree (security audit P3).
    """
    project_id = _mk_project()
    before = set(os.listdir(imports_router.IMPORT_DIR))

    for names in (("ann.json", "../evil.bin"),
                  ("a/../../evil.bin",),
                  ("..\\evil.bin",)):
        payload = _zip_bytes([(name, b"x") for name in names])
        response = client.post(
            f"/api/projects/{project_id}/import/inspect",
            files={"file": ("escape.zip", payload, "application/zip")},
        )
        assert response.status_code == 400, response.text
        assert response.json()["detail"]["key"] == "error.zipDangerousPath"
        _reset_limiter()

    assert set(os.listdir(imports_router.IMPORT_DIR)) - before == set()


def test_inspection_copy_counts_the_bytes_it_writes(tmp_path):
    """The caps are counted on the stream, not on the declared ``file_size``."""
    class _Stream:
        def __init__(self, payload: bytes) -> None:
            self.payload = payload

        def read(self, size: int) -> bytes:
            chunk, self.payload = self.payload[:size], self.payload[size:]
            return chunk

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

    class _Archive:
        def __init__(self, payload: bytes) -> None:
            self.payload = payload

        def open(self, _member):
            return _Stream(self.payload)

    target = str(tmp_path / "ann.json")
    member = object()

    copied = zip_import_service._copy_inspection_entry(
        _Archive(b"x" * 10), member, target, 10, 100, 1)
    assert copied == 10
    assert os.path.getsize(target) == 10

    with pytest.raises(HTTPException) as over_entry:
        zip_import_service._copy_inspection_entry(
            _Archive(b"x" * 11), member, target, 10, 100, 1)
    assert over_entry.value.status_code == 413
    assert over_entry.value.detail["key"] == "error.zipTooLarge"

    with pytest.raises(HTTPException) as over_total:
        zip_import_service._copy_inspection_entry(
            _Archive(b"x" * 40), member, target, 100, 30, 1)
    assert over_total.value.status_code == 413


def test_inspect_rejects_inconsistent_entry_names(client):
    """`a.jpg` plus `a.jpg/ann.json` is a 400, not a 500 (audit P2-3)."""
    project_id = _mk_project()
    before = set(os.listdir(imports_router.IMPORT_DIR))

    for members in (
        [("photos/a.jpg", _jpeg(seed=9)), ("photos/a.jpg/ann.json", "{}")],
        [("photos/a.jpg/ann.json", "{}"), ("photos/a.jpg", _jpeg(seed=9))],
    ):
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w") as archive:
            for name, payload in members:
                archive.writestr(name, payload)
        _reset_limiter()
        response = client.post(
            f"/api/projects/{project_id}/import/inspect",
            files={"file": ("broken.zip", buffer.getvalue(), "application/zip")},
        )
        assert response.status_code == 400, response.text
        assert response.json()["detail"]["key"] == "error.invalidZip"

    assert set(os.listdir(imports_router.IMPORT_DIR)) - before == set()


# ---------------------------------------------------------------------------
# one-shot: the token is claimed, not merely read (security audit P2)
# ---------------------------------------------------------------------------
def test_commit_and_cancel_claim_the_token_exactly_once(client):
    project_id = _mk_project()

    # cancel first: the commit that follows cannot import anything.
    body = _inspect(client, project_id, _pose_zip(NAMES_22))
    cancelled = client.post(
        f"/api/projects/{project_id}/import/inspect/cancel",
        json={"token": body["token"]})
    assert cancelled.status_code == 200, cancelled.text
    late = _commit(client, project_id, body["token"], "auto")
    assert late.status_code == 404, late.text
    assert late.json()["detail"]["key"] == "error.importInspectInvalid"

    # commit first: the late cancel cannot unlink what the import is reading.
    _reset_limiter()
    second = _inspect(client, project_id, _pose_zip(NAMES_22))
    assert _commit(client, project_id, second["token"], "auto").status_code == 200
    late_cancel = client.post(
        f"/api/projects/{project_id}/import/inspect/cancel",
        json={"token": second["token"]})
    assert late_cancel.status_code == 404
    assert late_cancel.json()["detail"]["key"] == "error.importInspectInvalid"


def test_claim_inspection_pops_under_the_lock(client):
    """`_claim_inspection` is the pop: the second claim is an unknown token."""
    project_id = _mk_project()
    body = _inspect(client, project_id, _pose_zip(NAMES_22))
    user = {"id": 0}

    entry = imports_router._claim_inspection(project_id, body["token"], user)
    try:
        assert entry["path"].startswith(imports_router.IMPORT_DIR)
        with pytest.raises(HTTPException) as again:
            imports_router._claim_inspection(project_id, body["token"], user)
        assert again.value.status_code == 404
        assert body["token"] not in imports_router.IMPORT_INSPECTIONS
    finally:
        imports_router._unlink_inspection(entry["path"])


def test_a_foreign_token_is_not_consumed_by_the_claim(client):
    project_id = _mk_project()
    other_project_id = _mk_project()
    body = _inspect(client, project_id, _pose_zip(NAMES_22))

    with pytest.raises(HTTPException) as foreign:
        imports_router._claim_inspection(other_project_id, body["token"], {"id": 0})
    assert foreign.value.status_code == 404
    # Someone else's guess must not burn the owner's upload.
    assert body["token"] in imports_router.IMPORT_INSPECTIONS


# ---------------------------------------------------------------------------
# retention budget: two live archives per user, 4 GiB across the store
# ---------------------------------------------------------------------------
def test_retention_evicts_the_oldest_inspection(client):
    project_id = _mk_project()
    first = _inspect(client, project_id, _pose_zip(NAMES_22))
    first_path = imports_router.IMPORT_INSPECTIONS[first["token"]]["path"]
    _reset_limiter()
    second = _inspect(client, project_id, _pose_zip(NAMES_22))
    _reset_limiter()
    third = _inspect(client, project_id, _pose_zip(NAMES_22))

    assert imports_router.MAX_LIVE_INSPECTIONS_PER_USER == 2
    assert first["token"] not in imports_router.IMPORT_INSPECTIONS
    assert not os.path.exists(first_path)
    assert second["token"] in imports_router.IMPORT_INSPECTIONS
    assert third["token"] in imports_router.IMPORT_INSPECTIONS
    assert len(imports_router.IMPORT_INSPECTIONS) == 2


def test_retention_evicts_by_total_bytes(client, monkeypatch):
    project_id = _mk_project()
    first = _inspect(client, project_id, _pose_zip(NAMES_22))
    first_path = imports_router.IMPORT_INSPECTIONS[first["token"]]["path"]
    size = os.path.getsize(first_path)
    # The budget is computed from the size recorded at inspect time, not from a
    # ``getsize`` taken outside the lock.
    assert imports_router.IMPORT_INSPECTIONS[first["token"]]["bytes"] == size
    monkeypatch.setattr(imports_router, "MAX_RETAINED_INSPECTION_BYTES", size + 1)

    _reset_limiter()
    second = _inspect(client, project_id, _pose_zip(NAMES_22))

    assert first["token"] not in imports_router.IMPORT_INSPECTIONS
    assert not os.path.exists(first_path)
    assert second["token"] in imports_router.IMPORT_INSPECTIONS


def test_retention_refuses_to_evict_another_users_archive(client, monkeypatch):
    """A foreign archive is never a victim: the upload is refused instead.

    Eviction used to be global oldest-first, so any user with
    ``annotation.write`` somewhere could kill another user's in-flight
    inspection by uploading three zips (security audit P3). Now only the
    caller's own archives are evicted, and a budget that cannot be met without
    a foreign archive answers 429 ``error.rateLimitedImport`` with the
    just-written zip deleted.
    """
    project_id = _mk_project()
    foreign_token = "c" * 32
    foreign_path = os.path.join(imports_router.IMPORT_DIR,
                                f"_inspect_{foreign_token}.zip")
    with open(foreign_path, "wb") as handle:
        handle.write(b"x" * 1024)
    imports_router.IMPORT_INSPECTIONS[foreign_token] = {
        "path": foreign_path, "project_id": project_id, "user_id": 987654,
        "created_at": time.time() - 60, "format": "coco", "bytes": 1024,
    }
    # Room for the foreign archive only: the new one cannot fit without it.
    monkeypatch.setattr(imports_router, "MAX_RETAINED_INSPECTION_BYTES", 1025)
    before = set(os.listdir(imports_router.IMPORT_DIR))

    response = client.post(
        f"/api/projects/{project_id}/import/inspect",
        files={"file": ("dataset.zip", _pose_zip(NAMES_22), "application/zip")},
    )

    assert response.status_code == 429, response.text
    assert response.json()["detail"]["key"] == "error.rateLimitedImport"
    assert foreign_token in imports_router.IMPORT_INSPECTIONS
    assert os.path.isfile(foreign_path)
    # The refused upload left neither a token nor a file behind.
    assert set(os.listdir(imports_router.IMPORT_DIR)) - before == set()
    assert len(imports_router.IMPORT_INSPECTIONS) == 1


def test_store_inspection_evicts_only_the_callers_own_archive():
    """The store contract: own-oldest eviction, a foreign entry is untouched."""
    now = time.time()
    own_old, own_new, foreign = "a" * 32, "b" * 32, "c" * 32
    new_token = "d" * 32
    paths = {}
    for token in (own_old, own_new, foreign, new_token):
        path = os.path.join(imports_router.IMPORT_DIR, f"_inspect_{token}.zip")
        with open(path, "wb") as handle:
            handle.write(b"x")
        paths[token] = path

    def _entry(token: str, user_id: int, age: float) -> dict:
        return {"path": paths[token], "project_id": 1, "user_id": user_id,
                "created_at": now - age, "format": "coco", "bytes": 1}

    imports_router.IMPORT_INSPECTIONS.clear()
    imports_router.IMPORT_INSPECTIONS[own_old] = _entry(own_old, 0, 300)
    imports_router.IMPORT_INSPECTIONS[own_new] = _entry(own_new, 0, 200)
    imports_router.IMPORT_INSPECTIONS[foreign] = _entry(foreign, 987654, 100)

    assert imports_router.MAX_LIVE_INSPECTIONS_PER_USER == 2
    imports_router._store_inspection(token=new_token, project_id=1, user_id=0,
                                     path=paths[new_token], size=1, fmt="coco")

    assert set(imports_router.IMPORT_INSPECTIONS) == {own_new, foreign, new_token}
    assert not os.path.exists(paths[own_old])
    assert os.path.exists(paths[own_new])
    assert os.path.exists(paths[foreign])


def test_retention_refusal_unlinks_the_evicted_and_refused_archives(monkeypatch):
    """A 429 must not leave the caller's archives on disk (audit-3 P2).

    Eviction pops the entry from the store, so its file is unreachable; the
    unlink loop ran only after a successful insert, and the refusal ``raise``
    happened *inside* the lock, so the caller's evicted archive survived until
    the 24 h startup sweep — the disk growth the budget exists to prevent.
    """
    now = time.time()
    own, foreign, refused = "a" * 32, "c" * 32, "d" * 32
    paths = {}
    for token in (own, foreign, refused):
        path = os.path.join(imports_router.IMPORT_DIR, f"_inspect_{token}.zip")
        with open(path, "wb") as handle:
            handle.write(b"x")
        paths[token] = path

    def _entry(token: str, user_id: int, age: float, size: int) -> dict:
        return {"path": paths[token], "project_id": 1, "user_id": user_id,
                "created_at": now - age, "format": "coco", "bytes": size}

    imports_router.IMPORT_INSPECTIONS.clear()
    imports_router.IMPORT_INSPECTIONS[own] = _entry(own, 0, 300, 2_000)
    imports_router.IMPORT_INSPECTIONS[foreign] = _entry(foreign, 987654, 200, 3_000)
    # Room for neither the eviction's result nor the new archive.
    monkeypatch.setattr(imports_router, "MAX_RETAINED_INSPECTION_BYTES", 3_440)

    with pytest.raises(HTTPException) as refusal:
        imports_router._store_inspection(token=refused, project_id=1, user_id=0,
                                         path=paths[refused], size=441,
                                         fmt="coco")

    assert refusal.value.status_code == 429
    assert refusal.value.detail["key"] == "error.rateLimitedImport"
    assert set(imports_router.IMPORT_INSPECTIONS) == {foreign}
    assert not os.path.exists(paths[own]), "the evicted own archive is still on disk"
    assert not os.path.exists(paths[refused]), "the refused upload is still on disk"
    assert os.path.exists(paths[foreign])


def test_retention_budget_is_enforced_inside_the_insert_lock(client, monkeypatch):
    """Two concurrent inspects cannot overrun the per-user cap (security P3).

    The budget and the insert are one critical section over the store, so
    whatever the interleaving the caller ends with ``MAX_LIVE_INSPECTIONS_PER_USER``
    live archives — the check-then-insert pair let both requests keep one.
    """
    from app import app as fastapi_app

    project_id = _mk_project()
    monkeypatch.setattr(imports_router, "MAX_LIVE_INSPECTIONS_PER_USER", 1)
    payload = _pose_zip(NAMES_22)
    _reset_limiter()
    barrier = threading.Barrier(2)
    results: list = []

    def _one() -> None:
        thread_client = TestClient(fastapi_app)
        barrier.wait(timeout=20)
        results.append(thread_client.post(
            f"/api/projects/{project_id}/import/inspect",
            files={"file": ("dataset.zip", payload, "application/zip")}))

    threads = [threading.Thread(target=_one) for _ in range(2)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=60)

    assert len(results) == 2, [thread.is_alive() for thread in threads]
    assert all(response.status_code == 200 for response in results), \
        [response.text for response in results]
    own = [token for token, entry in imports_router.IMPORT_INSPECTIONS.items()
           if int(entry.get("user_id") or 0) == 0]
    assert len(own) == 1, own
    assert (sum(int(entry.get("bytes") or 0)
                for entry in imports_router.IMPORT_INSPECTIONS.values())
            <= imports_router.MAX_RETAINED_INSPECTION_BYTES)
