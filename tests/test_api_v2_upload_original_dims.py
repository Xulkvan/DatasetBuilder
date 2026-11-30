"""Blocker 8 (V16): v2 upload records the pre-letterbox source size.

`width/height` stay the fixed 640 (the model asset), while
`original_width/original_height` describe the uploaded frame so exports can map
normalized coordinates back to it.
"""
import importlib
import io

import pytest
from fastapi.testclient import TestClient
from PIL import Image


@pytest.fixture
def v2(monkeypatch, tmp_path, clean_auth_db):
    monkeypatch.setenv("AUTH_MODE", "team")
    monkeypatch.setenv("DB_ENGINE", "sqlite")
    monkeypatch.setenv("DB_PATH", str(tmp_path / "v2_upload.db"))
    monkeypatch.setenv("DATA_ROOT", str(tmp_path))
    monkeypatch.setenv("API_KEY", "test_key_123")
    import config as _cfg
    importlib.reload(_cfg)
    import app as app_mod
    importlib.reload(app_mod)
    client = TestClient(app_mod.app, headers={"X-Requested-With": "DatasetBuilder"})
    assert client.post("/api/setup/admin",
                       json={"username": "admin", "password": "admin12345678"}
                       ).status_code == 200
    r = client.post("/api/projects", data={"name": "v2_upload",
                                          "object_class": "pig"})
    assert r.status_code == 200, r.text
    return client, r.json()["id"], app_mod


def test_upload_stores_the_source_dimensions(v2):
    client, pid, app_mod = v2
    buf = io.BytesIO()
    Image.new("RGB", (1920, 1080), (30, 120, 60)).save(buf, "PNG")

    r = client.post(
        f"/api/v2/projects/{pid}/images",
        headers={"Authorization": "Bearer test_key_123"},
        files={"file": ("wide.png", buf.getvalue(), "image/png")},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["width"] == 640 and body["height"] == 640

    db = app_mod.SessionLocal()
    try:
        im = db.query(app_mod.ImageModel).filter(
            app_mod.ImageModel.id == body["id"]).first()
        assert im is not None
        assert im.original_width == 1920, im.original_width
        assert im.original_height == 1080, im.original_height
        assert (im.width, im.height) == (640, 640)
        with Image.open(im.path) as stored:
            assert stored.size == (640, 640), stored.size
    finally:
        db.close()
