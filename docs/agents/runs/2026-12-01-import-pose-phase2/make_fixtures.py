"""Build the COCO-pose archives the visual audit needs.

Run with the pipeline interpreter (Pillow is installed there):

    C:\\Users\\shsak\\PycharmProjects\\PythonProject\\.venv\\Scripts\\python.exe `
        docs/agents/runs/2026-12-01-import-pose-phase2/make_fixtures.py

Writes into ``%TEMP%\\pdb-pose-p2-fixtures`` (never into the repository):

* ``fresh_17.zip``    - two 1280x720 images, 17 named keypoints each. Import it
  into a brand-new project: no keypoints yet -> no dialog, schema created.
* ``conflict_22.zip`` - 22 points: the same 17 names plus 5 new ones. Import it
  into the project that already holds ``fresh_17`` -> the conflict dialog with
  matching=17, added=5, removed=0, orphans=0, recommended=replace.
* ``other_22.zip``    - 22 points with disjoint names (``pt_01``..``pt_22``).
  Import it into the ``fresh_17`` project -> removed=17, orphans>0,
  recommended=keep; ``replace`` leaves the old rows orphaned and writes a backup.

Each archive has its own image file names so the second import lands on new
images and never touches the first pair.
"""
from __future__ import annotations

import io
import json
import os
import sys
import zipfile

from PIL import Image, ImageDraw

NAMES = [
    "Snout", "Neck", "Base left ear", "Base right ear", "Left eye", "Right eye",
    "Withers", "Mid back", "Base tail", "Left shoulder", "Right shoulder",
    "Left elbow", "Right elbow", "Left hip", "Right hip", "Left knee",
    "Right knee", "Left hoof", "Right hoof", "Left flank", "Right flank",
    "Tail tip",
]
EXTRA = ["Ear tip left", "Ear tip right", "Jowl left", "Jowl right", "Dewclaw"]
OTHER = [f"pt_{index:02d}" for index in range(1, 23)]


def _jpeg(seed: int) -> bytes:
    image = Image.new("RGB", (1280, 720), (32, 40, 32))
    draw = ImageDraw.Draw(image)
    x = 200 + (seed * 137) % 500
    y = 180 + (seed * 71) % 220
    draw.ellipse([x, y, x + 420, y + 260], fill=(198, 168, 148))
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=88)
    return buffer.getvalue()


def _payload(stem: str, names: list[str]) -> dict:
    keypoints = []
    for index in range(len(names)):
        keypoints.extend([260.0 + index * 24.0, 300.0 + (index % 7) * 18.0, 2])
    return {
        "images": [{"id": 1, "file_name": stem, "width": 1280, "height": 720}],
        "annotations": [{
            "id": 1, "image_id": 1, "category_id": 1,
            "bbox": [250.0, 280.0, 560.0, 300.0],
            "keypoints": keypoints, "num_keypoints": len(names),
        }],
        "categories": [{
            "id": 1, "name": "pig", "keypoints": list(names),
            "skeleton": [[i, i + 1] for i in range(1, len(names))],
        }],
    }


def build(path: str, names: list[str], stems: list[str]) -> None:
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
        for index, stem in enumerate(stems):
            archive.writestr(stem, _jpeg(index + 1))
            archive.writestr(f"annotations/{stem.rsplit('.', 1)[0]}.json",
                             json.dumps(_payload(stem, names)))
    print(f"{os.path.basename(path)}: {os.path.getsize(path)} bytes, "
          f"{len(names)} points")


def schema17() -> list[dict]:
    return [{"name": name, "label_ru": name, "label_en": name, "parent": None}
            for name in NAMES[:17]]


def main() -> None:
    if "--print-schema17" in sys.argv:
        print(json.dumps({"schema": schema17()}, ensure_ascii=False))
        return
    out = os.path.join(os.environ.get("TEMP", os.getcwd()), "pdb-pose-p2-fixtures")
    os.makedirs(out, exist_ok=True)
    build(os.path.join(out, "fresh_17.zip"), NAMES[:17],
          ["fresh_a.jpg", "fresh_b.jpg"])
    build(os.path.join(out, "conflict_22.zip"), NAMES[:17] + EXTRA,
          ["conflict_a.jpg", "conflict_b.jpg"])
    build(os.path.join(out, "other_22.zip"), OTHER,
          ["other_a.jpg", "other_b.jpg"])
    print(out)


if __name__ == "__main__":
    main()
