"""Blocker 6 (V16): privacy rendering is fail-closed.

A DB error in the blur-region query used to look like "no regions", and a
failed v2 generation served the raw model asset. Both produced a *clean* image
for a photo the operator had explicitly blurred. These tests pin the 503.
"""
from datetime import datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from services import display_image_service as dis
from services.display_image_service import BlurRegionError


@pytest.fixture
def env(monkeypatch, tmp_path):
    import app as app_mod
    client = TestClient(app_mod.app, headers={"X-Requested-With": "DatasetBuilder"})
    pid = client.post("/api/projects", data={"name": "privacy_fc",
                                            "object_class": "pig"}).json()["id"]

    asset = tmp_path / "asset.jpg"
    Image.new("RGB", (640, 640), (114, 114, 114)).save(asset, "JPEG", quality=95)
    db = app_mod.SessionLocal()
    try:
        im = app_mod.ImageModel(project_id=pid, filename="asset.jpg",
                                path=str(asset), width=640, height=640,
                                is_deleted=False, created_at=datetime.utcnow())
        db.add(im)
        db.commit()
        db.refresh(im)
        iid = im.id
    finally:
        db.close()
    return client, app_mod, iid, asset


def _add_region(app_mod, iid):
    from models import BlurRegion
    db = app_mod.SessionLocal()
    try:
        db.add(BlurRegion(image_id=iid, x=0.1, y=0.1, w=0.2, h=0.2))
        db.commit()
    finally:
        db.close()


def _raising_regions(*_a, **_k):
    raise BlurRegionError("simulated query failure")


def _raising_render(*_a, **_k):
    """Not a BlurRegionError: the route's `except Exception` must catch it."""
    raise RuntimeError("simulated render failure")


# ---------------------------------------------------------------------------
# pure helpers
# ---------------------------------------------------------------------------
def test_blur_regions_raises_when_the_query_fails(monkeypatch):
    class _Broken:
        def query(self, *_a, **_k):
            raise RuntimeError("db down")

    with pytest.raises(BlurRegionError):
        dis._blur_regions(_Broken(), 1)


def test_blur_regions_is_empty_without_a_db():
    assert dis._blur_regions(None, 1) == []
    assert dis._blur_regions(object(), 0) == []


def test_ensure_square_thumb_and_render_display_propagate(env, monkeypatch):
    _client, _app, iid, asset = env
    monkeypatch.setattr(dis, "_blur_regions", _raising_regions)
    with pytest.raises(BlurRegionError):
        dis.ensure_square_thumb(iid, str(asset), object())
    with pytest.raises(BlurRegionError):
        dis.render_display(iid, str(asset), object(), width=320)


def test_helpers_still_work_with_no_db(env):
    _client, _app, iid, asset = env
    square = dis.ensure_square_thumb(iid, str(asset), None)
    assert square and Path(square).exists()
    data, etag = dis.render_display(iid, str(asset), None, width=320)
    assert data[:2] == b"\xff\xd8" and etag


# ---------------------------------------------------------------------------
# HTTP routes
# ---------------------------------------------------------------------------
def test_v2_thumb_is_503_when_the_region_query_fails(env, monkeypatch):
    client, _app, iid, asset = env
    raw = asset.read_bytes()
    monkeypatch.setattr(dis, "_blur_regions", _raising_regions)
    r = client.get(f"/api/images/{iid}/thumb", params={"v": 2})
    assert r.status_code == 503, r.text
    assert r.content != raw
    assert b"privacy" in r.content.lower()


def test_v1_thumb_is_503_when_the_region_query_fails(env, monkeypatch):
    client, _app, iid, asset = env
    raw = asset.read_bytes()
    monkeypatch.setattr(dis, "_blur_regions", _raising_regions)
    r = client.get(f"/api/images/{iid}/thumb")
    assert r.status_code == 503, r.text
    assert r.content != raw


def test_display_is_503_when_render_fails(env, monkeypatch):
    client, _app, iid, asset = env
    monkeypatch.setattr(dis, "render_display", _raising_regions)
    r = client.get(f"/api/images/{iid}/display")
    assert r.status_code == 503, r.text
    assert r.content != asset.read_bytes()


def test_display_is_503_on_an_unexpected_render_error(env, monkeypatch):
    """Any render failure is privacy-ambiguous, not just BlurRegionError."""
    client, _app, iid, asset = env
    monkeypatch.setattr(dis, "render_display", _raising_render)
    r = client.get(f"/api/images/{iid}/display")
    assert r.status_code == 503, r.text
    assert r.json()["detail"].get("key") == "error.privacyRenderFailed", r.text
    assert r.content != asset.read_bytes()


def test_a_region_with_a_failed_generation_never_serves_the_raw_asset(env, monkeypatch):
    client, app_mod, iid, asset = env
    _add_region(app_mod, iid)
    monkeypatch.setattr(dis, "ensure_square_thumb", lambda *a, **k: "")
    r = client.get(f"/api/images/{iid}/thumb", params={"v": 2})
    assert r.status_code == 503, r.text
    assert r.content != asset.read_bytes()


def test_no_regions_still_serves_the_thumb(env):
    client, _app, iid, _asset = env
    v2 = client.get(f"/api/images/{iid}/thumb", params={"v": 2})
    assert v2.status_code == 200, v2.text
    assert v2.headers["content-type"].startswith("image/jpeg")
    v1 = client.get(f"/api/images/{iid}/thumb")
    assert v1.status_code == 200, v1.text
    assert v1.headers["content-type"].startswith("image/jpeg")
