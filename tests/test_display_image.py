"""W5 display assets: crop maths, derived thumbs and the display API.

The model asset stays the 640x640 letterbox. Everything here is a derived,
read-only view of it: the crop is a viewport transform, annotations stay in the
640 space, and blur regions are applied before the crop.
"""
from __future__ import annotations

import importlib
import io
import uuid
from pathlib import Path

import pytest
from PIL import Image


# ---------------------------------------------------------------------------
# pure crop maths
# ---------------------------------------------------------------------------

@pytest.mark.parametrize(
    ("org_w", "org_h", "expected"),
    [
        (1920, 1080, (0, 140, 640, 360)),   # 16:9
        (1080, 1920, (140, 0, 360, 640)),   # 9:16
        (640, 640, (0, 0, 640, 640)),       # 1:1
        (800, 600, (0, 80, 640, 480)),      # 4:3
        (2560, 640, (0, 240, 640, 160)),    # 4:1 panorama
        (100, 4000, (312, 0, 16, 640)),     # extreme portrait
    ],
)
def test_crop_box_matches_the_letterbox(org_w, org_h, expected):
    from services.display_image_service import crop_box

    assert crop_box(org_w, org_h) == expected


def test_crop_box_accepts_a_custom_size():
    from services.display_image_service import crop_box

    assert crop_box(1920, 1080, size=320) == (0, 70, 320, 180)


def test_crop_box_legacy_rows_use_the_full_frame():
    from services.display_image_service import crop_box

    assert crop_box(None, None) == (0, 0, 640, 640)
    assert crop_box(0, 1080) == (0, 0, 640, 640)


def test_display_width_is_clamped_and_rounded():
    from services.display_image_service import clamp_display_width

    assert clamp_display_width(10) == 64
    assert clamp_display_width(5000) == 2000
    assert clamp_display_width(333) == 320
    assert clamp_display_width(1200) == 1200
    assert clamp_display_width("480") == 480
    assert clamp_display_width("nonsense") == 1200


# ---------------------------------------------------------------------------
# derived assets
# ---------------------------------------------------------------------------

def _two_tone_model(path: Path) -> Path:
    """640x640 model asset: red|blue visible band inside the grey letterbox."""
    im = Image.new("RGB", (640, 640), (114, 114, 114))
    im.paste(Image.new("RGB", (320, 360), (220, 20, 20)), (0, 140))
    im.paste(Image.new("RGB", (320, 360), (20, 20, 220)), (320, 140))
    path.parent.mkdir(parents=True, exist_ok=True)
    im.save(path, "JPEG", quality=95)
    return path


def test_square_thumb_crops_to_content_without_fill(tmp_path):
    from services.display_image_service import ensure_square_thumb

    src = _two_tone_model(tmp_path / "uploads" / "m.jpg")
    out = ensure_square_thumb(41, str(src), None, original=(1920, 1080))
    with Image.open(out) as im:
        assert im.size == (128, 128)
        # top-left corner must be content, not the 114 grey letterbox fill
        r, g, b = im.convert("RGB").getpixel((0, 0))
        assert abs(r - 114) + abs(g - 114) + abs(b - 114) > 60


def test_display_thumb_keeps_the_aspect_ratio(tmp_path):
    from services.display_image_service import ensure_display_thumb

    src = _two_tone_model(tmp_path / "uploads" / "m.jpg")
    out = ensure_display_thumb(42, str(src), None, original=(1920, 1080), width=480)
    with Image.open(out) as im:
        assert im.size == (480, 270)


def test_derived_thumbs_pick_up_a_blur_region_added_later(tmp_path, monkeypatch):
    """A cached v2 thumb must not outlive the privacy state it was made in.

    Legacy thumbs keep a separate ``_blur.jpg``; the v2 assets are keyed by the
    blur signature so adding a region re-renders instead of serving the clear
    image for 24h.
    """
    from services import display_image_service as svc

    src = _two_tone_model(tmp_path / "uploads" / "b.jpg")
    clear_thumb = svc.ensure_square_thumb(43, str(src), None, original=(1920, 1080))
    clear_display = svc.ensure_display_thumb(
        43, str(src), None, original=(1920, 1080), width=480)
    assert clear_thumb and clear_display

    class Region:
        x, y, w, h = 0.35, 0.20, 0.30, 0.60

    monkeypatch.setattr(svc, "_blur_regions", lambda db, image_id: [Region()])
    blurred_thumb = svc.ensure_square_thumb(43, str(src), None, original=(1920, 1080))
    blurred_display = svc.ensure_display_thumb(
        43, str(src), None, original=(1920, 1080), width=480)

    assert blurred_thumb != clear_thumb
    assert blurred_display != clear_display
    # the red|blue boundary must be blended, not the untouched 220/20 pair
    with Image.open(blurred_thumb) as im:
        r0, g0, b0 = im.convert("RGB").getpixel((64, 64))
    assert not (abs(r0 - 220) < 12 and b0 < 60)
    assert not (abs(b0 - 220) < 12 and r0 < 60)


def test_permanent_delete_removes_derived_v2_assets(tmp_path, monkeypatch):
    """Hard delete must not orphan the W5 derived thumbs (M3 P2 #6).

    ``_remove_thumb`` only knew ``<id>.jpg`` and ``<id>_blur.jpg``; the square
    crop, the display preview and both blur-signed variants stayed on disk
    forever after a permanent delete.
    """
    from services import image_service as svc

    monkeypatch.setattr(svc, "THUMB_DIR", str(tmp_path))
    monkeypatch.setattr(svc, "DATA_ROOT", str(tmp_path))
    suffixes = ("", "_blur", "_v2", "_v2_display", "_v2b_1a2b3c4d",
                "_v2b_1a2b3c4d_display")
    derived = [tmp_path / f"7{suffix}.jpg" for suffix in suffixes]
    for path in derived:
        path.write_bytes(b"x")
    neighbour = tmp_path / "70_v2.jpg"
    neighbour.write_bytes(b"x")

    svc._remove_thumb(7)

    assert not any(path.exists() for path in derived), "derived thumbs survived"
    assert neighbour.exists(), "an id that only shares a prefix was deleted"


# ---------------------------------------------------------------------------
# API
# ---------------------------------------------------------------------------

@pytest.fixture
def display_ctx(monkeypatch, tmp_path, clean_auth_db):
    monkeypatch.setenv("AUTH_MODE", "local")
    monkeypatch.setenv("DB_ENGINE", "sqlite")
    monkeypatch.setenv("DB_PATH", str(tmp_path / "display.db"))
    monkeypatch.setenv("DATA_ROOT", str(tmp_path))
    monkeypatch.setenv("CSRF_STRICT", "0")

    import config as _cfg
    importlib.reload(_cfg)
    import app as app_mod
    importlib.reload(app_mod)

    from app import Project
    from models import ImageModel

    src = _two_tone_model(tmp_path / "uploads" / "api.jpg")
    db = app_mod.SessionLocal()
    try:
        sfx = uuid.uuid4().hex[:6]
        project = Project(name=f"display_{sfx}", object_class="pig",
                          object_class_source="list", is_deleted=False)
        db.add(project)
        db.commit()
        db.refresh(project)
        model = ImageModel(
            project_id=int(project.id), filename="api.jpg", path=str(src),
            width=640, height=640, original_width=1920, original_height=1080,
            is_deleted=False,
        )
        legacy = ImageModel(
            project_id=int(project.id), filename="legacy.jpg", path=str(src),
            width=640, height=640, original_width=None, original_height=None,
            is_deleted=False,
        )
        db.add_all([model, legacy])
        db.commit()
        db.refresh(model)
        db.refresh(legacy)
        ids = (int(model.id), int(legacy.id))
        project_id = int(project.id)
    finally:
        db.close()

    from fastapi.testclient import TestClient
    return TestClient(app_mod.app), ids, app_mod, project_id


def test_display_endpoint_clamps_and_revalidates(display_ctx):
    """The display URL is not versioned, so it revalidates instead of caching.

    A 24h max-age here would hide a blur added after the first request; the
    ETag still turns a repeat view into a 304 with no body.
    """
    client, (img_id, _legacy_id), _app, _project = display_ctx

    r = client.get(f"/api/images/{img_id}/display?w=10")
    assert r.status_code == 200, r.text
    assert r.headers["content-type"] == "image/jpeg"
    assert r.headers["cache-control"] == "no-cache"
    assert r.headers.get("etag")
    with Image.open(io.BytesIO(r.content)) as im:
        assert im.size == (64, 36)

    r2 = client.get(f"/api/images/{img_id}/display?w=5000")
    assert r2.status_code == 200, r2.text
    with Image.open(io.BytesIO(r2.content)) as im:
        assert im.size == (2000, 1125)

    cached = client.get(f"/api/images/{img_id}/display?w=10",
                        headers={"If-None-Match": r.headers["etag"]})
    assert cached.status_code == 304
    assert cached.content == b""


def test_display_endpoint_falls_back_for_legacy_rows(display_ctx):
    client, (_img_id, legacy_id), _app, _project = display_ctx

    r = client.get(f"/api/images/{legacy_id}/display?w=640")
    assert r.status_code == 200, r.text
    with Image.open(io.BytesIO(r.content)) as im:
        # no original dimensions: the full frame, not a guessed crop
        assert im.size == (640, 640)


def test_thumb_v2_is_a_square_crop(display_ctx):
    client, (img_id, _legacy_id), _app, _project = display_ctx

    r = client.get(f"/api/images/{img_id}/thumb?v=2&size=96")
    assert r.status_code == 200, r.text
    # blur state can change behind the same URL: revalidate, keep the ETag
    assert r.headers["cache-control"] == "no-cache"
    assert r.headers.get("etag")
    with Image.open(io.BytesIO(r.content)) as im:
        assert im.size == (96, 96)
        r0, g0, b0 = im.convert("RGB").getpixel((0, 0))
        assert abs(r0 - 114) + abs(g0 - 114) + abs(b0 - 114) > 60

    # the legacy route is unchanged
    legacy = client.get(f"/api/images/{img_id}/thumb")
    assert legacy.status_code == 200, legacy.text
    with Image.open(io.BytesIO(legacy.content)) as im:
        assert im.size == (64, 64)


def test_blur_is_applied_before_the_crop(display_ctx):
    client, (img_id, _legacy_id), app_mod, _project = display_ctx
    from models import BlurRegion

    db = app_mod.SessionLocal()
    try:
        # straddle the red|blue boundary in the 640 space
        db.add(BlurRegion(image_id=img_id, x=0.40, y=0.30, w=0.20, h=0.20))
        db.commit()
    finally:
        db.close()

    r = client.get(f"/api/images/{img_id}/display?w=640")
    assert r.status_code == 200, r.text
    with Image.open(io.BytesIO(r.content)) as im:
        r0, g0, b0 = im.convert("RGB").getpixel((320, 60))
    # a blended pixel, not the untouched red (220,20,20) or blue (20,20,220)
    assert not (abs(r0 - 220) < 12 and b0 < 60)
    assert not (abs(b0 - 220) < 12 and r0 < 60)


def test_upload_records_original_dimensions(display_ctx):
    client, _ids, _app, project_id = display_ctx
    from PIL import Image as _Image

    buf = io.BytesIO()
    _Image.new("RGB", (1920, 1080), (200, 40, 40)).save(buf, "JPEG")
    buf.seek(0)
    r = client.post(f"/api/projects/{project_id}/images",
                    files={"file": ("wide.jpg", buf, "image/jpeg")})
    assert r.status_code == 200, r.text
    assert (r.json()["original_width"], r.json()["original_height"]) == (1920, 1080)

    listed = client.get(f"/api/projects/{project_id}/images?limit=10").json()["items"]
    row = next(i for i in listed if i["id"] == r.json()["id"])
    assert (row["original_width"], row["original_height"]) == (1920, 1080)
