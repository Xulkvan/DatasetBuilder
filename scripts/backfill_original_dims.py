"""Diagnostic only: report legacy rows missing ``original_*``.

``ImageModel.original_width/original_height`` mean the **source frame size
before** the letterbox, and exports map normalized coordinates back with them
(AGENTS.md section 2). This script can only see the stored 640x640 model asset,
so the grey-padding scan below finds the *content* size, not the source size.

That is why this is a diagnostic and not a backfill: writing the detected
content size would break the meaning of ``original_*`` for every consumer of
``_build_letterbox_meta``. ``--apply`` refuses and exits non-zero. A real
backfill must read the original files or an upload manifest.

Default mode is a dry run that logs how many rows could be measured. Rows that
already carry one of the two columns are reported as ``partial`` and left alone:
a measured content size must never be mixed with a real source dimension.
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
    parser.add_argument(
        "--apply",
        action="store_true",
        help="refused: this script cannot restore the true source dimensions",
    )
    parser.add_argument("--limit", type=int, default=0, help="process at most N legacy rows")
    args = parser.parse_args()

    if args.apply:
        log.error(
            "--apply is refused: the detected size is the letterboxed *content* "
            "size, not the pre-letterbox source size, so it must never be written "
            "to original_width/original_height. original_* has to come from the "
            "original source file or an upload manifest. This script is "
            "diagnostic only."
        )
        return 2

    db = SessionLocal()
    try:
        query = db.query(ImageModel).filter(
            (ImageModel.original_width.is_(None)) | (ImageModel.original_height.is_(None))
        ).order_by(ImageModel.id.asc())
        if args.limit > 0:
            query = query.limit(args.limit)
        rows = query.all()

        confident = 0
        partial = 0
        skipped = 0
        unsafe = 0
        for row in rows:
            if row.original_width is not None or row.original_height is not None:
                # Half-filled: one side already holds a real source dimension.
                # Writing the measured content size next to it would mix two
                # coordinate spaces, so report it and never touch it.
                partial += 1
                continue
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
    finally:
        db.close()

    log.info("[dry-run] total=%d confident=%d partial=%d skipped=%d unsafe=%d",
             len(rows), confident, partial, skipped, unsafe)
    log.info("Diagnostic only. Nothing written; original_* must come from the "
             "original source file.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
