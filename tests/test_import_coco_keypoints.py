"""COCO keypoint import: names, placeholders, splits and the 640 remap.

Everything here builds a tiny synthetic dataset in ``tmp_path``. The 258 MB
Mendeley archive is the acceptance dataset for the orchestrator, never a test
fixture.

The invariant under test is AGENTS.md section 2: after an import,
``Annotation.x/y/w/h`` and ``Keypoint.x/y`` are 0..1 in the 640x640 letterbox,
even when the dataset frame is 1280x720.
"""
from __future__ import annotations

import io
import json
import uuid
import zipfile
from datetime import datetime

import pytest
from PIL import Image, ImageDraw

from app import SessionLocal, Project, ImageModel, Annotation, Keypoint
from config import KEYPOINT_SCHEMA
from models import ProjectKeypointSchema
from services import zip_import_service as zis

MENDELEY_NAMES = [
    "Snout", "Neck", "Base left ear", "Base right ear", "Tip left ear",
    "Tip right ear", "Left shoulder", "Right shoulder", "Left elbow",
    "Right elbow", "Left hand", "Right hand", "Left flank", "Right flank",
    "Left hip", "Right hip", "Left knee", "Right knee", "Left foot",
    "Right foot", "Base tail", "Tip tail",
]


# ---------------------------------------------------------------------------
# fixtures
# ---------------------------------------------------------------------------
def _pattern_jpeg(size=(640, 640), seed=1) -> bytes:
    """A JPEG with a seed-dependent block, so two images never share a pHash."""
    image = Image.new("RGB", size, (20, 20, 20))
    draw = ImageDraw.Draw(image)
    x = (seed * 37) % max(1, size[0] - 96)
    y = (seed * 53) % max(1, size[1] - 96)
    draw.rectangle([x, y, x + 96, y + 96], fill=(235, 235, 235))
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=92)
    return buffer.getvalue()


def _mk_project(object_class: str = "pig") -> int:
    db = SessionLocal()
    try:
        project = Project(name=f"imp_coco_{uuid.uuid4().hex[:8]}",
                          created_at=datetime.utcnow(), is_deleted=False,
                          object_class=object_class, object_class_source="list")
        db.add(project)
        db.commit()
        db.refresh(project)
        return int(project.id)
    finally:
        db.close()


def _write_zip(tmp_path, files: dict, name: str = "dataset.zip") -> str:
    path = tmp_path / name
    with zipfile.ZipFile(path, "w") as archive:
        for arcname, payload in files.items():
            archive.writestr(arcname, payload)
    return str(path)


def _coco(images, annotations, categories) -> bytes:
    return json.dumps({"images": images, "annotations": annotations,
                       "categories": categories}).encode("utf-8")


def _single_image_coco(names, keypoints, bbox=(160, 180, 128, 72),
                       width=1280, height=720, skeleton=None,
                       file_name="pig_0001.jpg") -> bytes:
    category = {"id": 5, "name": "pig", "keypoints": names}
    if skeleton is not None:
        category["skeleton"] = skeleton
    return _coco(
        [{"id": 1, "file_name": file_name, "width": width, "height": height}],
        [{"id": 1, "image_id": 1, "category_id": 5, "bbox": list(bbox),
          "keypoints": list(keypoints), "num_keypoints": len(keypoints) // 3}],
        [category],
    )


def _import(zip_path: str, project_id: int, *,
            can_manage_schema: bool = True) -> dict:
    """Run the importer as a manager unless the test says otherwise (S-1)."""
    db = SessionLocal()
    try:
        return zis._process_dataset_zip(zip_path, project_id, db,
                                        can_manage_schema=can_manage_schema)
    finally:
        db.close()


def _schema_row(project_id: int):
    db = SessionLocal()
    try:
        row = (db.query(ProjectKeypointSchema)
                 .filter(ProjectKeypointSchema.project_id == project_id).first())
        raw = json.loads(row.schema_json) if row and row.schema_json else None
        # ADR-0024: a row may hold the legacy list or {"schema_list", "edges"}.
        if isinstance(raw, dict):
            raw = raw.get("schema_list") or []
        return raw
    finally:
        db.close()


def _dump_json(tmp_path, name: str, payload: bytes):
    path = tmp_path / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(payload)
    return path


# ---------------------------------------------------------------------------
# parse_coco_detailed
# ---------------------------------------------------------------------------
def test_letterbox_helpers_share_the_remap_maths():
    from services.file_service import (letterbox_content_rect,
                                       original_norm_to_letterbox)

    assert letterbox_content_rect(1280, 720) == (0, 140, 640, 360)
    assert original_norm_to_letterbox(0.5, 0.5, 1280, 720) == pytest.approx(
        (0.5, 0.5))
    assert original_norm_to_letterbox(0.0, 0.0, 1280, 720) == pytest.approx(
        (0.0, 140 / 640))
    # A 640x640 source is already in the target space.
    assert original_norm_to_letterbox(0.25, 0.25, 640, 640) == pytest.approx(
        (0.25, 0.25))


def test_parse_coco_reads_names_and_keypoints(tmp_path):
    payload = _single_image_coco(
        ["nose", "Left shoulder"],
        [640.0, 360.0, 2.0, 320.0, 180.0, 1.0],
        skeleton=[[1, 2]],
    )
    path = _dump_json(tmp_path, "ann/a.json", payload)

    boxes, meta = zis.parse_coco_detailed(str(path))

    assert "pig_0001" in boxes
    box = boxes["pig_0001"][0]
    names = [kp["name"] for kp in box["keypoints"]]
    assert names == ["nose", "Left shoulder"]
    assert box["keypoints"][0]["visibility"] == 1.0
    assert (box["_src_w"], box["_src_h"]) == (1280, 720)
    # The parser normalises to the source frame; the letterbox remap is separate.
    assert box["x"] == pytest.approx(0.125)
    assert box["y"] == pytest.approx(0.25)

    category = meta["categories"][0]
    assert category["name"] == "pig"
    assert category["names"] == ["nose", "Left shoulder"]
    assert category["skeleton"] == [[0, 1]]
    assert category["ann_count"] == 1

    # The old wrapper still returns boxes only, as app.py re-exports it.
    assert zis.parse_coco(str(path))["pig_0001"][0]["x"] == pytest.approx(0.125)


def test_parse_coco_skips_v0(tmp_path):
    payload = _single_image_coco(
        ["nose", "withers"],
        [640.0, 360.0, 2.0, 0.0, 0.0, 0.0],
    )
    path = _dump_json(tmp_path, "a.json", payload)

    boxes, _meta = zis.parse_coco_detailed(str(path))

    points = boxes["pig_0001"][0]["keypoints"]
    assert [kp["name"] for kp in points] == ["nose"]
    assert len(points) == 1


def test_parse_coco_removes_none_placeholders_and_remaps(tmp_path):
    payload = _single_image_coco(
        ["nose", "none", "Left knee", "", "n/a"],
        [640.0, 360.0, 2.0, 10.0, 10.0, 2.0,
         320.0, 180.0, 2.0, 20.0, 20.0, 2.0, 30.0, 30.0, 2.0],
        skeleton=[[1, 3], [2, 4]],
    )
    path = _dump_json(tmp_path, "a.json", payload)

    boxes, meta = zis.parse_coco_detailed(str(path))

    category = meta["categories"][0]
    assert category["names"] == ["nose", "Left knee"]
    assert category["source_indices"] == [0, 2]
    # Edge 1-3 survives as 0-1; edge 2-4 touches placeholders and is dropped.
    assert category["skeleton"] == [[0, 1]]
    assert [kp["name"] for kp in boxes["pig_0001"][0]["keypoints"]] == [
        "nose", "Left knee"]


def test_parse_coco_normalizes_duplicate_and_long_names(tmp_path):
    long_name = "Left shoulder blade attachment point"
    payload = _single_image_coco(
        ["nose", "nose", long_name],
        [1.0, 1.0, 2.0, 2.0, 2.0, 2.0, 3.0, 3.0, 2.0],
    )
    path = _dump_json(tmp_path, "a.json", payload)

    _boxes, meta = zis.parse_coco_detailed(str(path))

    names = meta["categories"][0]["names"]
    assert names[0] == "nose"
    assert names[1] == "nose_2"
    assert len(names[2]) <= 32
    assert names[2].startswith("Left shoulder blade")


# ---------------------------------------------------------------------------
# multiple COCO files
# ---------------------------------------------------------------------------
def _split_coco(stems, count, offset=0) -> bytes:
    images = [{"id": i + 1, "file_name": f"{stem}.jpg", "width": 640,
               "height": 640} for i, stem in enumerate(stems)]
    annotations = []
    ann_id = 1
    for image in images:
        for k in range(count):
            annotations.append({"id": ann_id, "image_id": image["id"],
                                "category_id": 1,
                                "bbox": [10 + k + offset, 10, 40, 40],
                                "keypoints": [80.0, 80.0, 2.0]})
            ann_id += 1
    categories = [{"id": 1, "name": "pig", "keypoints": ["nose"],
                   "skeleton": []}]
    return _coco(images, annotations, categories)


def test_parse_coco_merges_disjoint_splits(tmp_path):
    _dump_json(tmp_path, "train.json", _split_coco(["train_a", "train_b"], 2))
    _dump_json(tmp_path, "nested/val.json", _split_coco(["val_a"], 1))

    found = zis._find_coco_files(str(tmp_path))
    assert len(found) == 2

    selected, skipped = zis._select_coco_files(found)

    assert sorted(p.rsplit("\\", 1)[-1].rsplit("/", 1)[-1] for p in selected) == [
        "train.json", "val.json"]
    assert skipped == []


def test_parse_coco_skips_old_and_filtered_variants(tmp_path):
    train = ["t1", "t2", "t3"]
    val = ["v1", "v2"]
    _dump_json(tmp_path, "train.json", _split_coco(train, 2))
    _dump_json(tmp_path, "train_old.json", _split_coco(train, 2))
    _dump_json(tmp_path, "train_occ-filtered.json", _split_coco(train, 2))
    _dump_json(tmp_path, "val.json", _split_coco(val, 3))
    # A variant of val that no name marker catches: only the overlap rule can
    # drop it (all of its frames are val's frames).
    _dump_json(tmp_path, "val_side-only.json", _split_coco(val, 1))

    selected, skipped = zis._select_coco_files(
        zis._find_coco_files(str(tmp_path)))

    picked = sorted(p.replace("\\", "/").rsplit("/", 1)[-1] for p in selected)
    dropped = sorted(p.replace("\\", "/").rsplit("/", 1)[-1] for p in skipped)
    assert picked == ["train.json", "val.json"]
    assert dropped == ["train_occ-filtered.json", "train_old.json",
                       "val_side-only.json"]


def test_select_coco_files_keeps_the_biggest_of_a_split_group(tmp_path):
    stems = ["s1", "s2", "s3"]
    _dump_json(tmp_path, "split_a.json", _split_coco(stems, 1))
    _dump_json(tmp_path, "split_b.json", _split_coco(stems, 3))

    selected, skipped = zis._select_coco_files(
        zis._find_coco_files(str(tmp_path)))

    assert len(selected) == 1
    assert selected[0].endswith("split_b.json")
    assert len(skipped) == 1


# ---------------------------------------------------------------------------
# the import itself
# ---------------------------------------------------------------------------
def test_import_coco_remaps_1280x720_to_letterbox(tmp_path):
    project_id = _mk_project()
    payload = _single_image_coco(
        ["Snout", "Neck"],
        [640.0, 360.0, 2.0, 640.0, 180.0, 2.0],
        bbox=(320.0, 180.0, 128.0, 72.0),
        skeleton=[[1, 2]],
    )
    zip_path = _write_zip(tmp_path, {"images/pig_0001.jpg": _pattern_jpeg(
        (1280, 720), seed=3), "ann/pig_0001.json": payload})

    result = _import(zip_path, project_id)

    assert result["format"] == "coco"
    assert result["imported_images"] == 1
    assert result["added_annotations"] == 1
    assert result["keypoints_imported"] == 2
    assert result["schema_created"] is True
    assert result["schema_points"] == 2
    assert result["coco_files_selected"] == ["ann/pig_0001.json"]

    db = SessionLocal()
    try:
        image = (db.query(ImageModel)
                   .filter(ImageModel.project_id == project_id).one())
        assert (image.original_width, image.original_height) == (1280, 720)
        assert (image.width, image.height) == (640, 640)
        annotation = (db.query(Annotation)
                        .filter(Annotation.image_id == image.id).one())
        # 1280x720 -> content 640x360 centred: pad_y = 140, scale 0.5.
        assert annotation.x == pytest.approx(0.25, abs=1e-6)
        assert annotation.y == pytest.approx(230 / 640, abs=1e-6)
        assert annotation.w == pytest.approx(0.1, abs=1e-6)
        assert annotation.h == pytest.approx(36 / 640, abs=1e-6)
        points = {kp.name: kp for kp in db.query(Keypoint)
                  .filter(Keypoint.annotation_id == annotation.id).all()}
    finally:
        db.close()

    assert set(points) == {"Snout", "Neck"}
    assert points["Snout"].x == pytest.approx(0.5, abs=1e-6)
    assert points["Snout"].y == pytest.approx(0.5, abs=1e-6)
    assert points["Neck"].x == pytest.approx(0.5, abs=1e-6)
    assert points["Neck"].y == pytest.approx((180 * 0.5 + 140) / 640, abs=1e-6)


def test_import_coco_creates_custom_schema(tmp_path):
    project_id = _mk_project()
    payload = _single_image_coco(
        MENDELEY_NAMES,
        [float(10 * i) for i in range(22) for _ in range(3)],
        skeleton=[[1, 2], [2, 3], [3, 4]],
        file_name="pig.jpg",
    )
    zip_path = _write_zip(tmp_path, {"pig.jpg": _pattern_jpeg((1280, 720), 4),
                                     "ann.json": payload})

    result = _import(zip_path, project_id)

    assert result["schema_created"] is True
    assert result["schema_replaced"] is False
    assert result["schema_points"] == 22
    schema = _schema_row(project_id)
    assert schema is not None
    assert [point["name"] for point in schema] == MENDELEY_NAMES
    assert set(schema[0]) == {"name", "label_ru", "label_en", "parent"}
    # 1-2-3-4 chain: exactly one parent per point except the root.
    parents = {point["name"]: point["parent"] for point in schema}
    assert sum(1 for parent in parents.values() if parent is None) == 19


def test_import_coco_keeps_existing_schema(tmp_path):
    project_id = _mk_project()
    db = SessionLocal()
    try:
        image = ImageModel(project_id=project_id, filename="old.jpg",
                           path=str(tmp_path / "old.jpg"), width=640, height=640,
                           original_width=640, original_height=640,
                           is_deleted=False)
        (tmp_path / "old.jpg").write_bytes(_pattern_jpeg((64, 64), 9))
        db.add(image)
        db.flush()
        annotation = Annotation(image_id=image.id, x=0.1, y=0.1, w=0.2, h=0.2,
                                label="pig")
        db.add(annotation)
        db.flush()
        db.add(Keypoint(annotation_id=annotation.id, name="nose",
                        x=0.15, y=0.15, visibility=1.0))
        db.add(ProjectKeypointSchema(project_id=project_id, schema_json=json.dumps(
            [{"name": "nose", "label_ru": "nose", "label_en": "nose",
              "parent": None}])))
        db.commit()
    finally:
        db.close()

    payload = _single_image_coco(["Snout", "nose"], [64.0, 36.0, 2.0,
                                                     64.0, 36.0, 2.0],
                                 file_name="pig.jpg")
    zip_path = _write_zip(tmp_path, {"pig.jpg": _pattern_jpeg((1280, 720), 5),
                                     "ann.json": payload})

    result = _import(zip_path, project_id)

    assert result["schema_created"] is False
    assert result["schema_replaced"] is False
    assert result["schema_points"] == 1
    assert result["keypoints_imported"] == 1
    assert result["keypoints_skipped_schema"] == 1
    assert [point["name"] for point in _schema_row(project_id)] == ["nose"]


def test_import_coco_without_keypoints_does_not_create_schema(tmp_path):
    project_id = _mk_project()
    payload = _coco(
        [{"id": 1, "file_name": "pig.jpg", "width": 1280, "height": 720}],
        [{"id": 1, "image_id": 1, "category_id": 1,
          "bbox": [320.0, 180.0, 128.0, 72.0]}],
        [{"id": 1, "name": "pig"}],
    )
    zip_path = _write_zip(tmp_path, {"pig.jpg": _pattern_jpeg((1280, 720), 6),
                                     "ann.json": payload})

    result = _import(zip_path, project_id)

    assert result["added_annotations"] == 1
    assert result["keypoints_imported"] == 0
    assert result["schema_created"] is False
    assert result["schema_replaced"] is False
    assert _schema_row(project_id) is None


def test_reimporting_our_own_coco_export_does_not_move_coordinates(tmp_path):
    """640 source is a no-op: the remap must never run through ``original_*``."""
    from services.export_service import export_coco_impl

    project_id = _mk_project()
    image_path = tmp_path / "frame.jpg"
    image_path.write_bytes(_pattern_jpeg((640, 640), 21))
    db = SessionLocal()
    try:
        image = ImageModel(project_id=project_id, filename="frame.jpg",
                           path=str(image_path), width=640, height=640,
                           original_width=1280, original_height=720,
                           is_deleted=False, file_size=image_path.stat().st_size)
        db.add(image)
        db.flush()
        annotation = Annotation(image_id=image.id, x=0.25, y=0.359375, w=0.1,
                                h=0.05625, label="pig")
        db.add(annotation)
        db.flush()
        db.add(Keypoint(annotation_id=annotation.id, name="Snout",
                        x=0.5, y=0.5, visibility=1.0))
        db.add(Keypoint(annotation_id=annotation.id, name="Neck",
                        x=0.5, y=0.359375, visibility=1.0))
        db.add(ProjectKeypointSchema(project_id=project_id, schema_json=json.dumps(
            [{"name": "Snout", "label_ru": "Snout", "label_en": "Snout",
              "parent": None},
             {"name": "Neck", "label_ru": "Neck", "label_en": "Neck",
              "parent": "Snout"}])))
        db.commit()
        zip_path = export_coco_impl(db, project_id, naming="original")
    finally:
        db.close()

    result = _import(zip_path, project_id)

    assert result["coco_files_selected"] == ["coco_train.json"]
    assert result["added_annotations"] == 1
    assert result["schema_created"] is False
    assert result["schema_replaced"] is False

    db = SessionLocal()
    try:
        annotation = (db.query(Annotation)
                        .join(ImageModel, ImageModel.id == Annotation.image_id)
                        .filter(ImageModel.project_id == project_id).one())
        points = {kp.name: kp for kp in db.query(Keypoint)
                  .filter(Keypoint.annotation_id == annotation.id).all()}
        coords = (annotation.x, annotation.y, annotation.w, annotation.h)
        snout = (points["Snout"].x, points["Snout"].y)
        neck = (points["Neck"].x, points["Neck"].y)
    finally:
        db.close()

    assert coords == pytest.approx((0.25, 0.359375, 0.1, 0.05625), abs=1e-6)
    assert snout == pytest.approx((0.5, 0.5), abs=1e-6)
    assert neck == pytest.approx((0.5, 0.359375), abs=1e-6)


def test_import_coco_multi_category_uses_dominant(tmp_path):
    project_id = _mk_project(object_class="pig")
    payload = _coco(
        [{"id": 1, "file_name": "a.jpg", "width": 1280, "height": 720},
         {"id": 2, "file_name": "b.jpg", "width": 1280, "height": 720}],
        [{"id": 1, "image_id": 1, "category_id": 1,
          "bbox": [10.0, 10.0, 40.0, 40.0],
          "keypoints": [20.0, 20.0, 2.0, 30.0, 30.0, 2.0, 40.0, 40.0, 2.0]},
         {"id": 2, "image_id": 2, "category_id": 2,
          "bbox": [10.0, 10.0, 40.0, 40.0],
          "keypoints": [20.0, 20.0, 2.0, 30.0, 30.0, 2.0]}],
        [{"id": 1, "name": "cow",
          "keypoints": ["cow_a", "cow_b", "cow_c"], "skeleton": []},
         {"id": 2, "name": "pig", "keypoints": ["Snout", "Neck"],
          "skeleton": [[1, 2]]}],
    )
    zip_path = _write_zip(tmp_path,
                          {"a.jpg": _pattern_jpeg((1280, 720), 7),
                           "b.jpg": _pattern_jpeg((1280, 720), 8),
                           "ann.json": payload})

    result = _import(zip_path, project_id)

    assert result["added_annotations"] == 2
    # The category named like the project wins even with fewer annotations.
    assert [point["name"] for point in _schema_row(project_id)] == ["Snout", "Neck"]
    assert result["keypoints_imported"] == 2
    assert result["keypoints_skipped_schema"] == 3


# ---------------------------------------------------------------------------
# S-1: import is not a way around ``project.manage`` on the schema
# ---------------------------------------------------------------------------
MANAGER_SCHEMA = [{"name": f"point_{index}", "label_ru": f"point_{index}",
                   "label_en": f"point_{index}", "parent": None}
                  for index in range(6)]


def test_import_without_schema_permission_keeps_a_manager_schema(tmp_path):
    project_id = _mk_project()
    db = SessionLocal()
    try:
        db.add(ProjectKeypointSchema(project_id=project_id,
                                     schema_json=json.dumps(MANAGER_SCHEMA)))
        db.commit()
    finally:
        db.close()

    payload = _single_image_coco(["Snout", "Neck"],
                                 [64.0, 36.0, 2.0, 64.0, 36.0, 2.0],
                                 file_name="pig.jpg")
    zip_path = _write_zip(tmp_path, {"pig.jpg": _pattern_jpeg((1280, 720), 13),
                                     "ann.json": payload})

    result = _import(zip_path, project_id, can_manage_schema=False)

    assert result["schema_created"] is False
    assert result["schema_replaced"] is False
    assert result["schema_points"] == len(MANAGER_SCHEMA)
    assert result["keypoints_imported"] == 0
    assert result["keypoints_skipped_schema"] == 2
    assert [point["name"] for point in _schema_row(project_id)] == [
        point["name"] for point in MANAGER_SCHEMA]


def test_import_without_schema_permission_leaves_a_fresh_project_default(tmp_path):
    project_id = _mk_project()
    payload = _single_image_coco(["Snout", "Neck"],
                                 [64.0, 36.0, 2.0, 64.0, 36.0, 2.0],
                                 file_name="pig.jpg")
    zip_path = _write_zip(tmp_path, {"pig.jpg": _pattern_jpeg((1280, 720), 14),
                                     "ann.json": payload})

    result = _import(zip_path, project_id, can_manage_schema=False)

    assert result["schema_created"] is False
    assert result["schema_replaced"] is False
    assert result["schema_points"] == len(KEYPOINT_SCHEMA)
    assert _schema_row(project_id) is None


# ---------------------------------------------------------------------------
# S-3: hostile numbers are skipped, never converted to int
# ---------------------------------------------------------------------------
def test_import_skips_non_finite_frame_dimensions(tmp_path):
    project_id = _mk_project()
    payload = _coco(
        [{"id": 1, "file_name": "broken.jpg", "width": 1e400, "height": 720},
         {"id": 2, "file_name": "fine.jpg", "width": 1280, "height": 720}],
        [{"id": 1, "image_id": 1, "category_id": 1,
          "bbox": [10.0, 10.0, 40.0, 40.0]},
         {"id": 2, "image_id": 2, "category_id": 1,
          "bbox": [320.0, 180.0, 128.0, 72.0]}],
        [{"id": 1, "name": "pig"}],
    )
    zip_path = _write_zip(tmp_path,
                          {"broken.jpg": _pattern_jpeg((1280, 720), 15),
                           "fine.jpg": _pattern_jpeg((1280, 720), 16),
                           "ann.json": payload})

    result = _import(zip_path, project_id)

    # The broken frame is skipped instead of raising OverflowError; the good
    # annotation still lands (no 500, no half-import).
    assert result["added_annotations"] == 1
    assert result["matched_images"] == 1


def test_import_skips_non_finite_skeleton_indices(tmp_path):
    project_id = _mk_project()
    payload = _single_image_coco(["Snout", "Neck"],
                                 [64.0, 36.0, 2.0, 64.0, 36.0, 2.0],
                                 skeleton=[[1e400, 2]], file_name="pig.jpg")
    zip_path = _write_zip(tmp_path, {"pig.jpg": _pattern_jpeg((1280, 720), 17),
                                     "ann.json": payload})

    result = _import(zip_path, project_id)

    assert result["schema_created"] is True
    assert result["keypoints_imported"] == 2
    assert [point["parent"] for point in _schema_row(project_id)] == [None, None]


# ---------------------------------------------------------------------------
# R-2 + security-2 F-1: the number of decodes per candidate is bounded
# ---------------------------------------------------------------------------
def test_import_parses_each_coco_file_once(tmp_path, monkeypatch):
    """Two passes, not three or four, and never more.

    Round 2 (security-2 F-1) re-based this on the metadata-only scan: a
    *selected* candidate is decoded once for its summary and once for insertion
    (2), a skipped one once (1). The old cache kept every payload alive for the
    whole request, so 68 MB of JSON retained 308 MB.
    """
    project_id = _mk_project()
    _dump_json(tmp_path, "train.json", _split_coco(["t1", "t2"], 1))
    _dump_json(tmp_path, "val.json", _split_coco(["v1"], 1))
    files = {"ann/train.json": (tmp_path / "train.json").read_bytes(),
             "ann/val.json": (tmp_path / "val.json").read_bytes()}
    for seed, stem in enumerate(("t1", "t2", "v1"), start=1):
        files[f"{stem}.jpg"] = _pattern_jpeg((640, 640), seed=seed)
    zip_path = _write_zip(tmp_path, files)

    calls: dict = {}
    original = zis._read_coco_json

    def _counting(path):
        calls[path] = calls.get(path, 0) + 1
        return original(path)

    monkeypatch.setattr(zis, "_read_coco_json", _counting)
    result = _import(zip_path, project_id)

    assert result["added_annotations"] == 3
    assert len(calls) == 2
    assert set(calls.values()) == {2}


def test_coco_scan_keeps_one_payload_at_a_time(tmp_path):
    """security-2 F-1: the scan's peak is one payload, not the sum of all.

    The audit measured 68 MB of JSON retaining 308 MB: every candidate payload
    lived until the request ended. Peak and retained memory must now be
    proportional to one file, whatever the number of candidates.
    """
    import tracemalloc

    def _write_split(root, index):
        images = [{"id": i, "file_name": f"s{index}_{i}.jpg",
                   "width": 640, "height": 640} for i in range(1200)]
        annotations = [{"id": i, "image_id": i, "category_id": 1,
                        "bbox": [1.0, 2.0, 30.0, 40.0],
                        "keypoints": [5.0, 6.0, 2.0]} for i in range(1200)]
        path = root / f"split{index}.json"
        path.write_bytes(_coco(images, annotations,
                               [{"id": 1, "name": "pig",
                                 "keypoints": ["Snout"]}]))
        return path

    def _measure(callable_):
        tracemalloc.start()
        try:
            outcome = callable_()
            current, peak = tracemalloc.get_traced_memory()
        finally:
            tracemalloc.stop()
        return outcome, current, peak

    one_dir = tmp_path / "one"
    one_dir.mkdir()
    _write_split(one_dir, 0)
    three_dir = tmp_path / "three"
    three_dir.mkdir()
    for index in range(3):
        _write_split(three_dir, index)

    (one_paths, _one_summaries), _one_now, one_peak = _measure(
        lambda: zis._scan_coco_files(str(one_dir)))
    (paths, summaries), retained, scan_peak = _measure(
        lambda: zis._scan_coco_files(str(three_dir)))

    assert len(one_paths) == 1
    assert len(paths) == 3
    # A summary is metadata only: the payload was released.
    assert set(summaries[paths[0]]) == {"stems", "ann_count", "has_keypoints"}
    assert summaries[paths[0]]["ann_count"] == 1200
    assert summaries[paths[0]]["has_keypoints"] is True
    # Three files must not cost three payloads.
    assert scan_peak < one_peak * 1.6, f"scan peak {scan_peak} vs one {one_peak}"
    assert retained < one_peak * 0.5, (
        f"summaries retain {retained} bytes vs one payload {one_peak}")


# ---------------------------------------------------------------------------
# P2-1: variant markers are tokens, not substrings
# ---------------------------------------------------------------------------
def test_variant_markers_match_tokens_not_substrings(tmp_path):
    assert zis._is_variant_coco_file("train_holdout.json") is False
    assert zis._is_variant_coco_file("gold_split.json") is False
    assert zis._is_variant_coco_file("val_side-only.json") is False
    assert zis._is_variant_coco_file("cluster_selection.json") is False
    assert zis._is_variant_coco_file("vitpose_train_old.json") is True
    assert zis._is_variant_coco_file("vitpose_train_occ-filtered.json") is True
    assert zis._is_variant_coco_file("train-old.json") is True
    assert zis._is_variant_coco_file("split.copy.json") is True

    _dump_json(tmp_path, "train.json", _split_coco(["t1"], 1))
    _dump_json(tmp_path, "train_holdout.json", _split_coco(["h1"], 1))
    selected, skipped = zis._select_coco_files(
        zis._find_coco_files(str(tmp_path)))

    picked = sorted(p.replace("\\", "/").rsplit("/", 1)[-1] for p in selected)
    assert picked == ["train.json", "train_holdout.json"]
    assert skipped == []


# ---------------------------------------------------------------------------
# Owner decision (Round 2 delta): pHash must not drop pose frames
# ---------------------------------------------------------------------------
def test_import_keeps_every_pose_frame_despite_phash(tmp_path):
    project_id = _mk_project()
    images = [{"id": index, "file_name": f"pig_{index}.jpg",
               "width": 640, "height": 640} for index in (1, 2, 3)]
    annotations = [{"id": index, "image_id": index, "category_id": 1,
                    "bbox": [100.0, 100.0, 100.0, 100.0],
                    "keypoints": [150.0, 150.0, 2.0]} for index in (1, 2, 3)]
    payload = _coco(images, annotations,
                    [{"id": 1, "name": "pig", "keypoints": ["Snout"]}])
    # Three byte-identical frames: the same pHash, so today's dedupe would
    # keep one and silently drop two annotated frames.
    same = _pattern_jpeg((640, 640), seed=5)
    zip_path = _write_zip(tmp_path, {**{f"pig_{index}.jpg": same
                                       for index in (1, 2, 3)},
                                     "ann.json": payload})

    result = _import(zip_path, project_id)

    assert result["imported_images"] == 3
    assert result["skipped_duplicates"] == 0
    assert result["added_annotations"] == 3


def test_import_coco_without_keypoints_still_dedupes(tmp_path):
    project_id = _mk_project()
    payload = _coco(
        [{"id": 1, "file_name": "a.jpg", "width": 640, "height": 640},
         {"id": 2, "file_name": "b.jpg", "width": 640, "height": 640}],
        [{"id": 1, "image_id": 1, "category_id": 1,
          "bbox": [100.0, 100.0, 100.0, 100.0]},
         {"id": 2, "image_id": 2, "category_id": 1,
          "bbox": [100.0, 100.0, 100.0, 100.0]}],
        [{"id": 1, "name": "pig"}],
    )
    same = _pattern_jpeg((640, 640), seed=6)
    zip_path = _write_zip(tmp_path, {"a.jpg": same, "b.jpg": same,
                                     "ann.json": payload})

    result = _import(zip_path, project_id)

    assert result["imported_images"] == 1
    assert result["skipped_duplicates"] == 1


def test_import_photo_archive_keeps_phash_dedupe(tmp_path):
    project_id = _mk_project()
    same = _pattern_jpeg((640, 640), seed=7)
    zip_path = _write_zip(tmp_path, {f"photo_{index}.jpg": same
                                     for index in (1, 2, 3)})

    result = _import(zip_path, project_id)

    assert result["format"] == "images_only"
    assert result["imported_images"] == 1
    assert result["skipped_duplicates"] == 2


# ---------------------------------------------------------------------------
# security-2 F-5: a non-scalar id must not 500 after the image commit
# ---------------------------------------------------------------------------
def test_import_skips_an_unhashable_image_id(tmp_path):
    """``images[].id = [1]`` was a dict key: ``TypeError: unhashable type``.

    The image loop had already committed, so the user got a 500 with the image
    imported and no annotations. The junk entry is skipped instead.
    """
    project_id = _mk_project()
    payload = _coco(
        [{"id": [1], "file_name": "frame.jpg", "width": 640, "height": 720}],
        [{"id": 1, "image_id": 1, "category_id": 1,
          "bbox": [10.0, 10.0, 40.0, 40.0], "keypoints": [20.0, 20.0, 2.0]}],
        [{"id": 1, "name": "pig", "keypoints": ["Snout"]}],
    )
    zip_path = _write_zip(tmp_path, {
        "frame.jpg": _pattern_jpeg((1280, 720), seed=31),
        "ann.json": payload})

    result = _import(zip_path, project_id)

    assert result["status"] == "ok"
    assert result["imported_images"] == 1
    assert result["added_annotations"] == 0
    assert result["matched_images"] == 0


def test_import_skips_unhashable_image_and_category_ids(tmp_path):
    """``image_id: [1]`` and ``categories[].id: [1]`` take the same path.

    ``file_name`` being a number is the third variant: it used to raise inside
    ``_split_name_ext`` before the image loop.
    """
    cases = {
        "annotations": (_coco(
            [{"id": 1, "file_name": "frame.jpg", "width": 640, "height": 720}],
            [{"id": 1, "image_id": [1], "category_id": 1,
              "bbox": [10.0, 10.0, 40.0, 40.0],
              "keypoints": [20.0, 20.0, 2.0]}],
            [{"id": 1, "name": "pig", "keypoints": ["Snout"]}]), 0),
        # A junk category id costs the keypoints, not the box (the bbox is fine).
        "categories": (_coco(
            [{"id": 1, "file_name": "frame.jpg", "width": 640, "height": 720}],
            [{"id": 1, "image_id": 1, "category_id": [1],
              "bbox": [10.0, 10.0, 40.0, 40.0],
              "keypoints": [20.0, 20.0, 2.0]}],
            [{"id": [1], "name": "pig", "keypoints": ["Snout"]}]), 1),
        "file_name": (_coco(
            [{"id": 1, "file_name": 123, "width": 640, "height": 720}],
            [{"id": 1, "image_id": 1, "category_id": 1,
              "bbox": [10.0, 10.0, 40.0, 40.0],
              "keypoints": [20.0, 20.0, 2.0]}],
            [{"id": 1, "name": "pig", "keypoints": ["Snout"]}]), 0),
    }
    for name, (payload, expected_annotations) in cases.items():
        project_id = _mk_project()
        zip_path = _write_zip(
            tmp_path,
            {"frame.jpg": _pattern_jpeg((1280, 720), seed=32),
             "ann.json": payload},
            name=f"junk_{name}.zip")
        result = _import(zip_path, project_id)
        assert result["status"] == "ok", name
        assert result["imported_images"] == 1, name
        assert result["added_annotations"] == expected_annotations, name
        assert result["keypoints_imported"] == 0, name

    # Control: the same payload with scalar ids still imports its annotation.
    project_id = _mk_project()
    control = _coco(
        [{"id": 1, "file_name": "frame.jpg", "width": 640, "height": 720}],
        [{"id": 1, "image_id": 1, "category_id": 1,
          "bbox": [10.0, 10.0, 40.0, 40.0], "keypoints": [20.0, 20.0, 2.0]}],
        [{"id": 1, "name": "pig", "keypoints": ["Snout"]}])
    zip_path = _write_zip(tmp_path, {
        "frame.jpg": _pattern_jpeg((1280, 720), seed=33),
        "ann.json": control}, name="control.zip")
    assert _import(zip_path, project_id)["added_annotations"] == 1


# ---------------------------------------------------------------------------
# security-2 F-4: a deeply nested .json must not fail the whole import
# ---------------------------------------------------------------------------
def test_import_ignores_a_deeply_nested_json(tmp_path):
    """``json.load`` raises ``RecursionError``, which is not a ``ValueError``.

    The scan runs before format detection for every archive, so the exception
    escaped and a photo zip that the base imported answered 500.
    """
    project_id = _mk_project()
    zip_path = _write_zip(tmp_path, {
        "photo.jpg": _pattern_jpeg((640, 640), seed=34),
        "notes.json": "[" * 100000})

    result = _import(zip_path, project_id)

    assert result["status"] == "ok"
    assert result["format"] == "images_only"
    assert result["imported_images"] == 1


# ---------------------------------------------------------------------------
# security-2 F-3: the per-file cap holds on the detect_format fallback path
# ---------------------------------------------------------------------------
def test_coco_file_over_the_size_cap_is_never_decoded(tmp_path, monkeypatch):
    """The cap used to be bypassed by ``detect_format`` + the ``src`` fallback."""
    project_id = _mk_project()
    payload = _single_image_coco(["Snout"], [64.0, 36.0, 2.0],
                                 file_name="frame.jpg")
    zip_path = _write_zip(tmp_path, {
        "frame.jpg": _pattern_jpeg((1280, 720), seed=35),
        "ann.json": payload})

    monkeypatch.setattr(zis, "MAX_COCO_JSON_BYTES", 64)
    calls: list = []
    original = zis._read_coco_json

    def _counting(path):
        calls.append(path)
        return original(path)

    monkeypatch.setattr(zis, "_read_coco_json", _counting)
    result = _import(zip_path, project_id)

    # Never decoded, not even to sniff the format, so no annotation is imported.
    assert calls == []
    assert result["status"] == "ok"
    assert result["imported_images"] == 1
    assert result["added_annotations"] == 0
