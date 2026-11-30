"""Blocker 5 (V16): the two missing routes are in the RBAC table.

Without a rule `match_permission` returns `__deny__` and the middleware answers
403 for every non-local user, so a permitted annotator could not load the
cropped display asset or cancel a SAM request. The table entries restore the
route-level checks (`check_image_access` still decides per image).
"""
import importlib
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from services.route_permissions import match_permission

try:  # pytest imports tests as a package (tests/__init__.py)
    from ._auth_db_cleanup import clear_auth_state
except ImportError:  # `tests/` itself is on sys.path
    from _auth_db_cleanup import clear_auth_state


def test_display_route_is_registered_as_annotation_write():
    assert match_permission("GET", "/api/images/1/display") == "annotation.write"


def test_sam_cancel_route_is_registered_as_model_inference():
    assert match_permission("POST", "/api/images/1/sam_cancel") == "model.inference"


@pytest.fixture(autouse=True)
def _clean_users():
    clear_auth_state()
    yield
    # The setup tests later in the suite need an empty users table.
    clear_auth_state()


@pytest.fixture
def team(monkeypatch, tmp_path, clean_auth_db):
    monkeypatch.setenv("AUTH_MODE", "team")
    monkeypatch.setenv("DB_ENGINE", "sqlite")
    monkeypatch.setenv("DB_PATH", str(tmp_path / "rbac16.db"))
    monkeypatch.setenv("DATA_ROOT", str(tmp_path))
    import config as _cfg
    importlib.reload(_cfg)
    import app as app_mod
    importlib.reload(app_mod)
    client = TestClient(app_mod.app, headers={"X-Requested-With": "DatasetBuilder"})
    assert client.post("/api/setup/admin",
                       json={"username": "admin", "password": "admin12345678"}
                       ).status_code == 200
    r = client.post("/api/users", json={
        "username": "ann", "password": "ann12345678", "role": "annotator"})
    assert r.status_code == 200, r.text
    ann_id = r.json()["id"]

    db = app_mod.SessionLocal()
    try:
        p_admin = app_mod.Project(name="rbac16_admin", created_at=datetime.utcnow(),
                                  is_deleted=False, object_class="pig",
                                  object_class_source="list")
        p_ann = app_mod.Project(name="rbac16_ann", created_at=datetime.utcnow(),
                                is_deleted=False, object_class="pig",
                                object_class_source="list")
        db.add_all([p_admin, p_ann])
        db.commit()
        db.refresh(p_admin)
        db.refresh(p_ann)
        admin_image = app_mod.ImageModel(
            project_id=p_admin.id, filename="admin.jpg", path="missing/admin.jpg",
            width=640, height=640, is_deleted=False,
            created_at=datetime.utcnow())
        ann_image = app_mod.ImageModel(
            project_id=p_ann.id, filename="ann.jpg", path="missing/ann.jpg",
            width=640, height=640, is_deleted=False,
            assigned_to=ann_id, created_at=datetime.utcnow())
        db.add_all([admin_image, ann_image])
        db.commit()
        db.refresh(admin_image)
        db.refresh(ann_image)
        ids = (admin_image.id, ann_image.id)
    finally:
        db.close()
    return client, ids


def _login_annotator(client):
    client.post("/api/auth/logout")
    r = client.post("/api/auth/login", json={"username": "ann", "password": "ann12345678"})
    assert r.status_code == 200, r.text


def test_admin_gets_past_the_permission_middleware(team):
    client, (admin_image, _ann_image) = team
    # No file on disk: 404 is fine, 403 from the fail-closed table is not.
    display = client.get(f"/api/images/{admin_image}/display")
    assert display.status_code != 403, display.text
    assert display.status_code in (200, 404, 503), display.text
    cancel = client.post(f"/api/images/{admin_image}/sam_cancel",
                         json={"request_id": "rid-admin"})
    assert cancel.status_code == 200, cancel.text


def test_annotator_gets_past_the_permission_middleware_on_an_own_image(team):
    client, (_admin_image, ann_image) = team
    _login_annotator(client)
    display = client.get(f"/api/images/{ann_image}/display")
    assert display.status_code != 403, display.text
    assert display.status_code in (200, 404, 503), display.text
    cancel = client.post(f"/api/images/{ann_image}/sam_cancel",
                         json={"request_id": "rid-ann"})
    assert cancel.status_code == 200, cancel.text


def test_sam_cancel_still_403s_for_a_foreign_image(team):
    client, (admin_image, _ann_image) = team
    _login_annotator(client)
    r = client.post(f"/api/images/{admin_image}/sam_cancel",
                    json={"request_id": "rid-foreign"})
    assert r.status_code == 403, r.text
