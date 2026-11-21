"""Backfill original image dimensions for legacy letterboxed uploads.

Files on disk stay 640x640 letterboxed. Only ``ImageModel.original_width`` and
``ImageModel.original_height`` are filled, so exports can map normalized
coordinates back to the original frame.

The script detects the grey letterbox padding (114, 114, 114) by scanning the
border rows and columns. It is mathematically safe to store the *content* size
instead of the true source size: ``_build_letterbox_meta`` only uses the aspect
ratio, which is preserved by the letterbox scaling.

Default mode is a dry run. Pass ``--apply`` to write.
"""

from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from config import DATA_ROOT, FIXED_SIZE  # noqa: E402
from database import SessionLocal  # noqa: E402
from models import ImageModel  # noqa: E402

log = logging.getLogger("db")

FILL = 114
TOLERANCE = 2
MIN_PAD = 4
SYMMETRY = 2
UNIFORM_SHARE = 0.98


def _is_fill(px) -> bool:
    return all(abs(c - FILL) <= TOLERANCE for c in px[:3])


def _row_is_fill(img: Image.Image, y: int) -> bool:
    width = img.width
    row = [img.getpixel((x, y)) for x in range(width)]
    return sum(1 for px in row if _is_fill(px)) / width >= UNIFORM_SHARE


def _col_is_fill(img: Image.Image, x: int) -> bool:
    height = img.height
    col = [img.getpixel((x, y)) for y in range(height)]
    return sum(1 for px in col if _is_fill(px)) / height >= UNIFORM_SHARE


def detect_content_size(path: Path) -> tuple[int, int] | None:
    with Image.open(path) as img:
        rgb = img.convert("RGB")
        if rgb.size != FIXED_SIZE:
            return None
        top = bottom = left = right = 0
        while top < rgb.height // 2 and _row_is_fill(rgb, top):
            top += 1
        while bottom < rgb.height // 2 and _row_is_fill(rgb, rgb.height - 1 - bottom):
            bottom += 1
        while left < rgb.width // 2 and _col_is_fill(rgb, left):
            left += 1
        while right < rgb.width // 2 and _col_is_fill(rgb, rgb.width - 1 - right):
            right += 1

    if abs(top - bottom) > SYMMETRY or abs(left - right) > SYMMETRY:
        return None
    if max(top, bottom, left, right) < MIN_PAD:
        return None
    content_w = rgb.width - left - right
    content_h = rgb.height - top - bottom
    if content_w <= 0 or content_h <= 0:
        return None
    return content_w, content_h


def _inside_data_root(path: Path) -> bool:
    try:
        path.resolve().relative_to(Path(DATA_ROOT).resolve())
        return True
    except (ValueError, OSError):
        return False


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="write detected sizes to the database")
    parser.add_argument("--limit", type=int, default=0, help="process at most N legacy rows")
    args = parser.parse_args()

    db = SessionLocal()
    try:
        query = db.query(ImageModel).filter(
            (ImageModel.original_width.is_(None)) | (ImageModel.original_height.is_(None))
        ).order_by(ImageModel.id.asc())
        if args.limit > 0:
            query = query.limit(args.limit)
        rows = query.all()

        confident = 0
        skipped = 0
        unsafe = 0
        for row in rows:
            path = Path(row.path or "")
            if not path.is_file() or not _inside_data_root(path):
                unsafe += 1
                continue
            try:
                size = detect_content_size(path)
            except Exception:
                skipped += 1
                continue
            if not size:
                skipped += 1
                continue
            confident += 1
            if args.apply:
                row.original_width = size[0]
                row.original_height = size[1]
        if args.apply:
            db.commit()
    finally:
        db.close()

    mode = "apply" if args.apply else "dry-run"
    log.info("[%s] total=%d confident=%d skipped=%d unsafe=%d",
             mode, len(rows), confident, skipped, unsafe)
    if not args.apply:
        log.info("Nothing written. Re-run with --apply to store detected dimensions.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
