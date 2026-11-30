"""Display assets: cropped, aspect-preserving derivatives of the model asset.

The model asset is still the stored 640x640 letterbox JPEG. This module only
derives a view of it for the UI; annotations, export metadata and the ML input
stay in the 640 space (AGENTS.md section 2). A missing ``original_*`` falls back
to the full frame - we never guess a crop from grey pixels.

Files (versioned, never overwrite a legacy thumb):

    thumbs/<id>_v2.jpg          128px square crop for list rows
    thumbs/<id>_v2_display.jpg  aspect-preserving preview (480px wide)
"""
from __future__ import annotations

import hashlib
import io
import os
import threading

from PIL import Image, ImageFilter

from config import FIXED_SIZE, THUMB_DIR

CROP_VERSION = 2
DISPLAY_SIZE = FIXED_SIZE[0]
SQUARE_THUMB_SIZE = 128
DEFAULT_DISPLAY_WIDTH = 1200
MIN_DISPLAY_WIDTH = 64
MAX_DISPLAY_WIDTH = 2000
# Rounded widths keep the cache cardinality low without visible steps.
DISPLAY_WIDTH_STEPS = (
    64, 96, 128, 160, 200, 240, 320, 400, 480, 640, 800, 960, 1200, 1600, 2000,
)

_RENDER_CACHE: dict[str, bytes] = {}
_RENDER_LOCK = threading.Lock()
_RENDER_CACHE_MAX = 64


class BlurRegionError(RuntimeError):
    """The blur-region query failed.

    Serving the image without its privacy regions would be fail-open, so every
    caller must surface this instead of a clean picture (V16 release fix).
    """


def crop_box(
    org_w: int | None, org_h: int | None, size: int = DISPLAY_SIZE
) -> tuple[int, int, int, int]:
    """Visible rectangle ``(x, y, w, h)`` of the letterboxed model asset.

    Mirrors ``services.file_service.letterbox`` so the rectangle is exact even
    after integer rounding.
    """
    if not org_w or not org_h or org_w <= 0 or org_h <= 0:
        return (0, 0, size, size)
    scale = min(size / org_w, size / org_h)
    new_w = max(1, int(round(org_w * scale)))
    new_h = max(1, int(round(org_h * scale)))
    return ((size - new_w) // 2, (size - new_h) // 2, new_w, new_h)


def clamp_display_width(width: int | str | None) -> int:
    """Clamp a requested width and snap it to the nearest cached step."""
    try:
        value = int(width)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return DEFAULT_DISPLAY_WIDTH
    value = max(MIN_DISPLAY_WIDTH, min(MAX_DISPLAY_WIDTH, value))
    return min(DISPLAY_WIDTH_STEPS, key=lambda step: (abs(step - value), -step))


def _thumb_path(image_id: int, suffix: str) -> str:
    if not isinstance(image_id, int) or image_id <= 0:
        raise ValueError(f"invalid image_id: {image_id!r}")
    return os.path.join(THUMB_DIR, f"{image_id}_{suffix}.jpg")


def _blur_token(regions) -> str:
    """Short suffix for a derived asset, so a new blur region re-renders it."""
    if not regions:
        return ""
    return hashlib.md5(_blur_signature(regions).encode()).hexdigest()[:8]


def square_thumb_path(image_id: int, blur_token: str = "") -> str:
    suffix = "v2" if not blur_token else f"v2b_{blur_token}"
    return _thumb_path(image_id, suffix)


def display_thumb_path(image_id: int, blur_token: str = "") -> str:
    suffix = "v2_display" if not blur_token else f"v2b_{blur_token}_display"
    return _thumb_path(image_id, suffix)


def _blur_regions(db, image_id: int | None):
    """Privacy regions for one image.

    ``[]`` means "no regions are known" only when there is no DB or no image
    (the pure-helper path). A failed query raises ``BlurRegionError``: an
    empty list there would silently produce an unblurred image.
    """
    if db is None or not image_id:
        return []
    try:
        from models import BlurRegion

        return db.query(BlurRegion).filter(
            BlurRegion.image_id == image_id).all()
    except Exception as exc:
        raise BlurRegionError(
            f"blur-region query failed for image {image_id}") from exc


def _blur_signature(regions) -> str:
    return ",".join(
        f"{r.x:.4f}:{r.y:.4f}:{r.w:.4f}:{r.h:.4f}"
        for r in sorted(regions, key=lambda r: (r.x, r.y, r.w, r.h))
    )


def _apply_blur(img: Image.Image, regions) -> Image.Image:
    """Blur normalized regions in the 640 space, before any cropping."""
    if not regions:
        return img
    width, height = img.size
    for region in regions:
        x1 = max(0, int(region.x * width))
        y1 = max(0, int(region.y * height))
        x2 = min(width, int((region.x + region.w) * width))
        y2 = min(height, int((region.y + region.h) * height))
        if x2 <= x1 or y2 <= y1:
            continue
        patch = img.crop((x1, y1, x2, y2)).filter(
            ImageFilter.GaussianBlur(radius=14))
        img.paste(patch, (x1, y1))
    return img


def _crop_to_content(img: Image.Image, original) -> Image.Image:
    size = min(img.size)
    org_w, org_h = original if original else (None, None)
    x, y, w, h = crop_box(org_w, org_h, size=size)
    w = max(1, min(w, img.width - x))
    h = max(1, min(h, img.height - y))
    return img.crop((x, y, x + w, y + h))


def _square(img: Image.Image) -> Image.Image:
    side = min(img.size)
    left = (img.width - side) // 2
    top = (img.height - side) // 2
    return img.crop((left, top, left + side, top + side))


def _save(img: Image.Image, path: str, quality: int = 82) -> str:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, "JPEG", quality=quality)
    return path


def ensure_square_thumb(
    image_id: int, src_path: str, db, original=None,
    size: int = SQUARE_THUMB_SIZE,
) -> str:
    """Square crop for list rows: no fill bars, real aspect ratio content."""
    regions = _blur_regions(db, image_id)
    try:
        path = square_thumb_path(image_id, _blur_token(regions))
    except ValueError:
        return ""
    if os.path.exists(path):
        return path
    if not src_path or not os.path.exists(src_path):
        return ""
    try:
        img = _apply_blur(Image.open(src_path).convert("RGB"), regions)
        img = _square(_crop_to_content(img, original))
        img = img.resize((size, size), Image.Resampling.LANCZOS)
        return _save(img, path)
    except Exception:
        return ""


def ensure_display_thumb(
    image_id: int, src_path: str, db, original=None, width: int = 480,
) -> str:
    """Aspect-preserving preview, used for the modal and as a pre-warm."""
    regions = _blur_regions(db, image_id)
    try:
        path = display_thumb_path(image_id, _blur_token(regions))
    except ValueError:
        return ""
    if os.path.exists(path):
        return path
    if not src_path or not os.path.exists(src_path):
        return ""
    try:
        img = _apply_blur(Image.open(src_path).convert("RGB"), regions)
        img = _crop_to_content(img, original)
        height = max(1, int(round(img.height * width / img.width)))
        img = img.resize((width, height), Image.Resampling.LANCZOS)
        return _save(img, path, quality=84)
    except Exception:
        return ""


def _render_key(image_id: int, mtime: float, width: int, sig: str) -> str:
    return hashlib.md5(
        f"{image_id}|{mtime:.3f}|{width}|{sig}|v{CROP_VERSION}".encode()
    ).hexdigest()


def render_display(image_id: int, src_path: str, db, original=None,
                   width: int = DEFAULT_DISPLAY_WIDTH) -> tuple[bytes, str]:
    """Return ``(jpeg_bytes, etag)`` for a cropped display image."""
    width = clamp_display_width(width)
    regions = _blur_regions(db, image_id)
    try:
        mtime = os.path.getmtime(src_path)
    except OSError:
        mtime = 0.0
    key = _render_key(image_id, mtime, width, _blur_signature(regions))
    etag = f'"{key}"'

    with _RENDER_LOCK:
        cached = _RENDER_CACHE.get(key)
    if cached is not None:
        return cached, etag

    if width == 480:
        path = ensure_display_thumb(image_id, src_path, db,
                                    original=original, width=480)
        if path:
            with open(path, "rb") as fh:
                data = fh.read()
            _cache_put(key, data)
            return data, etag

    img = _apply_blur(Image.open(src_path).convert("RGB"), regions)
    img = _crop_to_content(img, original)
    height = max(1, int(round(img.height * width / img.width)))
    img = img.resize((width, height), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=85)
    data = buf.getvalue()
    _cache_put(key, data)
    return data, etag


def _cache_put(key: str, data: bytes) -> None:
    with _RENDER_LOCK:
        if len(_RENDER_CACHE) >= _RENDER_CACHE_MAX:
            _RENDER_CACHE.pop(next(iter(_RENDER_CACHE)))
        _RENDER_CACHE[key] = data
