"""YOLO-pose import: ``data.yaml``, 5+3N label lines and the 640 remap.

The importer has no PyYAML dependency, so the tests exercise the mini parser
(``_read_pose_yaml``) and the round-trip with the writer in
``services.export_service.pose_yaml_extras`` (ADR-0022).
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
from models import ProjectKeypointSchema
from services import zip_import_service as zis
from services.export_service import pose_yaml_extras
from services.keypoint_schema_service import schema_from_yolo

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
    image = Image.new("RGB", size, (25, 25, 25))
    draw = ImageDraw.Draw(image)
    x = (seed * 41) % max(1, size[0] - 96)
    y = (seed * 59) % max(1, size[1] - 96)
    draw.rectangle([x, y, x + 96, y + 96], fill=(240, 240, 240))
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=92)
    return buffer.getvalue()


def _mk_project(object_class: str = "pig") -> int:
    db = SessionLocal()
    try:
        project = Project(name=f"imp_yolo_{uuid.uuid4().hex[:8]}",
                          created_at=datetime.utcnow(), is_deleted=False,
                          object_class=object_class, object_class_source="list")
        db.add(project)
        db.commit()
        db.refresh(project)
        return int(project.id)
    finally:
        db.close()


def _write_zip(tmp_path, files: dict, name: str = "pose.zip") -> str:
    path = tmp_path / name
    with zipfile.ZipFile(path, "w") as archive:
        for arcname, payload in files.items():
            archive.writestr(arcname, payload)
    return str(path)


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


DATA_YAML_22 = (
    "nc: 1\n"
    "names: ['pig']\n"
    "kpt_shape: [22, 3]\n"
    "kpt_names: " + json.dumps(MENDELEY_NAMES) + "\n"
    "skeleton: [[1, 2], [2, 3], [3, 4]]\n"
)


# ---------------------------------------------------------------------------
# data.yaml parsing
# ---------------------------------------------------------------------------
def test_yolo_pose_reads_kpt_names_and_skeleton(tmp_path):
    root = tmp_path / "ds"
    (root / "labels").mkdir(parents=True)
    (root / "data.yaml").write_text(DATA_YAML_22, encoding="utf-8")

    pose = zis._read_pose_yaml(str(root / "data.yaml"))

    assert pose["nc"] == 1
    assert pose["names"] == ["pig"]
    assert pose["kpt_shape"] == [22, 3]
    assert pose["kpt_names"] == MENDELEY_NAMES
    assert pose["skeleton"] == [[1, 2], [2, 3], [3, 4]]

    schema = schema_from_yolo({
        "names": pose["kpt_names"], "skeleton": pose["skeleton"]})
    assert [point["name"] for point in schema] == MENDELEY_NAMES
    # 1-based COCO-style skeleton becomes a 3-edge forest.
    assert sum(1 for point in schema if point["parent"]) == 3


def test_yolo_pose_reads_names_from_keypoint_schema_json(tmp_path):
    root = tmp_path / "ds"
    (root / "labels").mkdir(parents=True)
    (root / "data.yaml").write_text("nc: 1\nkpt_shape: [2, 3]\n",
                                    encoding="utf-8")
    (root / "keypoint_schema.json").write_text(json.dumps(
        {"names": ["Snout", "Neck"], "skeleton": [[1, 2]]}), encoding="utf-8")

    _boxes, meta = zis.parse_yolo_detailed(str(root))

    assert meta["names"] == ["Snout", "Neck"]
    assert meta["n_keypoints"] == 2
    assert meta["unnamed_keypoints"] is False


def test_yolo_pose_generates_names_when_missing(tmp_path):
    project_id = _mk_project()
    label = "0 0.5 0.5 0.2 0.2 0.25 0.25 2 0.75 0.75 2\n"
    zip_path = _write_zip(tmp_path, {
        "data.yaml": "nc: 1\nnames: ['pig']\nkpt_shape: [2, 3]\n",
        "images/pig_0001.jpg": _pattern_jpeg((1280, 720), 11),
        "labels/pig_0001.txt": label,
    })

    result = _import(zip_path, project_id)

    assert result["unnamed_keypoints"] is True
    schema = _schema_row(project_id)
    assert [point["name"] for point in schema] == ["kp_1", "kp_2"]
    assert result["keypoints_imported"] == 2

    db = SessionLocal()
    try:
        names = {row.name for row in
                 db.query(Keypoint)
                   .join(Annotation, Annotation.id == Keypoint.annotation_id)
                   .join(ImageModel, ImageModel.id == Annotation.image_id)
                   .filter(ImageModel.project_id == project_id).all()}
    finally:
        db.close()
    assert names == {"kp_1", "kp_2"}


# ---------------------------------------------------------------------------
# label lines
# ---------------------------------------------------------------------------
def test_yolo_pose_parses_5_plus_3n(tmp_path):
    root = tmp_path / "ds"
    (root / "labels").mkdir(parents=True)
    (root / "images").mkdir(parents=True)
    (root / "images" / "a.jpg").write_bytes(b"not decoded by the parser")
    (root / "data.yaml").write_text(
        "kpt_shape: [3, 3]\nkpt_names: ['Snout', 'Neck', 'Left shoulder']\n",
        encoding="utf-8")
    (root / "labels" / "a.txt").write_text(
        "0 0.5 0.5 0.2 0.2 0.10 0.10 2 0.20 0.20 0 0.30 0.30 1\n"
        "0 0.7 0.7 0.1 0.1\n",
        encoding="utf-8")

    boxes, meta = zis.parse_yolo_detailed(str(root))

    assert meta["n_keypoints"] == 3
    assert meta["annotation_count"] == 2
    first, second = boxes["a"]
    assert [kp["name"] for kp in first["keypoints"]] == ["Snout", "Left shoulder"]
    assert first["keypoints"][0]["visibility"] == 1.0
    assert "keypoints" not in second
    # xc/yc -> top-left, unchanged from the previous 5-column behaviour.
    assert second["x"] == pytest.approx(0.65)
    assert second["y"] == pytest.approx(0.65)


def test_yolo_pose_remaps_to_letterbox(tmp_path):
    project_id = _mk_project()
    label = "0 0.5 0.5 0.1 0.1 0.25 0.25 2\n"
    zip_path = _write_zip(tmp_path, {
        "data.yaml": "kpt_shape: [1, 3]\nkpt_names: ['Snout']\n",
        "images/pig_0001.jpg": _pattern_jpeg((1280, 720), 12),
        "labels/pig_0001.txt": label,
    })

    result = _import(zip_path, project_id)

    assert result["format"] == "yolo"
    assert result["added_annotations"] == 1
    assert result["keypoints_imported"] == 1

    db = SessionLocal()
    try:
        annotation = (db.query(Annotation)
                        .join(ImageModel, ImageModel.id == Annotation.image_id)
                        .filter(ImageModel.project_id == project_id).one())
        keypoint = (db.query(Keypoint)
                      .filter(Keypoint.annotation_id == annotation.id).one())
    finally:
        db.close()

    # Source 1280x720 -> content 640x360 with pad_y 140, scale 0.5.
    assert annotation.x == pytest.approx(0.45)
    assert annotation.y == pytest.approx(302 / 640)
    assert annotation.w == pytest.approx(0.1)
    assert annotation.h == pytest.approx(36 / 640)
    assert keypoint.x == pytest.approx(0.25)
    assert keypoint.y == pytest.approx(230 / 640)


# ---------------------------------------------------------------------------
# export round-trip
# ---------------------------------------------------------------------------
def test_pose_yaml_extras_round_trips_through_the_parser():
    project_id = _mk_project()
    db = SessionLocal()
    try:
        from models import ProjectKeypointSchema as _Schema
        schema = [
            {"name": "Left shoulder", "label_ru": "Left shoulder",
             "label_en": "Left shoulder", "parent": None},
            {"name": "Right shoulder", "label_ru": "Right shoulder",
             "label_en": "Right shoulder", "parent": None},
            {"name": "Left hip", "label_ru": "Left hip",
             "label_en": "Left hip", "parent": "Left shoulder"},
        ]
        db.add(_Schema(project_id=project_id,
                       schema_json=json.dumps(schema, ensure_ascii=False)))
        db.commit()

        block = pose_yaml_extras(db, project_id)
    finally:
        db.close()

    assert "kpt_shape: [3, 3]" in block
    # flip_idx swaps Left/Right on both pairs; Left hip has no mirror.
    assert "flip_idx: [1, 0, 2]" in block
    assert "skeleton: [[1, 3]]" in block

    import tempfile
    from pathlib import Path
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "data.yaml"
        path.write_text(block, encoding="utf-8")
        parsed = zis._read_pose_yaml(str(path))

    assert parsed["kpt_names"] == ["Left shoulder", "Right shoulder", "Left hip"]
    assert parsed["skeleton"] == [[1, 3]]
    rebuilt = schema_from_yolo({"names": parsed["kpt_names"],
                                "skeleton": parsed["skeleton"]})
    assert rebuilt[2]["parent"] == "Left shoulder"
    assert rebuilt[0]["parent"] is None and rebuilt[1]["parent"] is None


# ---------------------------------------------------------------------------
# Owner decision (Round 2 delta): pHash must not drop pose frames
# ---------------------------------------------------------------------------
def test_yolo_pose_keeps_every_frame_despite_phash(tmp_path):
    project_id = _mk_project()
    label = "0 0.5 0.5 0.2 0.2 0.25 0.25 2\n"
    # Two byte-identical frames: one pHash, so today's dedupe keeps one.
    same = _pattern_jpeg((640, 640), 13)
    zip_path = _write_zip(tmp_path, {
        "data.yaml": "kpt_shape: [1, 3]\nkpt_names: ['Snout']\n",
        "images/a.jpg": same,
        "labels/a.txt": label,
        "images/b.jpg": same,
        "labels/b.txt": label,
    })

    result = _import(zip_path, project_id)

    assert result["format"] == "yolo"
    assert result["imported_images"] == 2
    assert result["skipped_duplicates"] == 0
    assert result["keypoints_imported"] == 2
