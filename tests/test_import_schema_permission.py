"""S-1: the project keypoint schema is configuration, not an import side effect.

``PUT /api/projects/{id}/keypoint_schema`` requires ``project.manage``. Import
requires only ``annotation.write``, so an annotator must be able to import a
pose dataset without creating or replacing the project schema — while a manager
keeps the old behaviour. This file reproduces the audit's endpoint scenario:
the annotator's ``PUT`` is 403 and the same mutation through ``POST import``
must not happen either.

The users and the project are created directly in the database with unique
names, so the test does not depend on the shared first-run setup state.
"""
from __future__ import annotations

import importlib
import io
import json
import uuid
import zipfile

import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw


PASSWORD = "pass12345678"
MANAGER_SCHEMA = [{"name": f"point_{index}", "label_ru": f"point_{index}",
                   "label_en": f"point_{index}", "parent": None}
                  for index in range(6)]


def _jpeg(seed: int = 1) -> bytes:
    image = Image.new("RGB", (640, 640), (20, 20, 20))
    draw = ImageDraw.Draw(image)
    x = (seed * 37) % 500
    y = (seed * 53) % 500
    draw.rectangle([x, y, x + 96, y + 96], fill=(235, 235, 235))
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=92)
    return buffer.getvalue()


def _pose_zip(names, seed: int = 1) -> bytes:
    keypoints = []
    for index in range(len(names)):
        keypoints.extend([100.0 + index * 10.0, 100.0 + index * 10.0, 2.0])
    payload = {
        "images": [{"id": 1, "file_name": "pig.jpg",
                    "width": 640, "height": 640}],
        "annotations": [{"id": 1, "image_id": 1, "category_id": 1,
                         "bbox": [100.0, 100.0, 100.0, 100.0],
                         "keypoints": keypoints}],
        "categories": [{"id": 1, "name": "pig", "keypoints": list(names),
                        "skeleton": [[1, 2]] if len(names) > 1 else []}],
    }
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("pig.jpg", _jpeg(seed))
        archive.writestr("ann.json", json.dumps(payload))
    return buffer.getvalue()


@pytest.fixture
def team(monkeypatch, tmp_path):
    monkeypatch.setenv("AUTH_MODE", "team")
    monkeypatch.setenv("DATA_ROOT", str(tmp_path))
    import config as _cfg
    importlib.reload(_cfg)
    import app as app_mod
    importlib.reload(app_mod)
    client = TestClient(app_mod.app)

    from logger import utcnow
    from models import Project, User, UserProjectAccess
    from services.auth_service import hash_password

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

        _user("schema_rbac_admin", "admin")
        annotator_id = _user("schema_rbac_ann", "annotator")
        project = Project(name=f"schema_rbac_{uuid.uuid4().hex[:8]}",
                          created_at=utcnow(), is_deleted=False,
                          object_class="pig", object_class_source="list")
        db.add(project)
        db.flush()
        project_id = int(project.id)
        db.add(UserProjectAccess(user_id=annotator_id,
                                 project_id=project_id))
        db.commit()
    finally:
        db.close()

    yield client, app_mod, project_id

    # Leave no UserProjectAccess row behind: ``clean_auth_db`` deletes users
    # between tests and a foreign key would block it for the whole session.
    db = app_mod.SessionLocal()
    try:
        db.query(UserProjectAccess).filter(
            UserProjectAccess.project_id == project_id
        ).delete(synchronize_session=False)
        db.commit()
    except Exception:  # pragma: no cover - best effort cleanup
        db.rollback()
    finally:
        db.close()


def _login(client, username: str) -> None:
    client.post("/api/auth/logout")
    response = client.post("/api/auth/login", json={
        "username": username, "password": PASSWORD})
    assert response.status_code == 200, response.text


def test_annotator_import_cannot_create_or_replace_the_schema(team):
    client, _app_mod, project_id = team
    _login(client, "schema_rbac_admin")
    authored = client.put(f"/api/projects/{project_id}/keypoint_schema",
                          json={"schema": MANAGER_SCHEMA})
    assert authored.status_code == 200, authored.text

    _login(client, "schema_rbac_ann")
    # The schema route is closed for this role ...
    forbidden = client.put(f"/api/projects/{project_id}/keypoint_schema",
                           json={"schema": [{"name": "hijack"}]})
    assert forbidden.status_code == 403, forbidden.text

    # ... and so is the same mutation smuggled through an import.
    response = client.post(
        f"/api/projects/{project_id}/import",
        files={"file": ("pose.zip", _pose_zip(["Snout", "Neck", "Base tail"]),
                        "application/zip")},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["schema_created"] is False
    assert body["schema_replaced"] is False
    assert body["schema_points"] == len(MANAGER_SCHEMA)
    assert body["keypoints_imported"] == 0
    assert body["keypoints_skipped_schema"] == 3
    assert body["added_annotations"] == 1

    schema = client.get(f"/api/projects/{project_id}/keypoint_schema").json()
    assert schema["source"] == "custom"
    assert [point["name"] for point in schema["schema"]] == [
        point["name"] for point in MANAGER_SCHEMA]


def test_manager_import_still_creates_the_schema(team):
    client, _app_mod, project_id = team
    _login(client, "schema_rbac_admin")

    response = client.post(
        f"/api/projects/{project_id}/import",
        files={"file": ("pose.zip", _pose_zip(["Snout", "Neck"]),
                        "application/zip")},
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["schema_created"] is True
    assert body["schema_replaced"] is False
    assert body["schema_points"] == 2
    assert body["keypoints_imported"] == 2
    schema = client.get(f"/api/projects/{project_id}/keypoint_schema").json()
    assert schema["source"] == "custom"
    assert [point["name"] for point in schema["schema"]] == ["Snout", "Neck"]
