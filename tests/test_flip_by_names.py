"""``flip_idx`` from keypoint names, and the YOLO-pose ``data.yaml`` metadata.

``flip_idx`` used to be the identity permutation, which silently disabled
horizontal-flip augmentation for every schema whose pairs are spelled
``Left shoulder`` / ``Right shoulder`` instead of ``_L`` / ``_R``.
"""
from __future__ import annotations

import json
import uuid
from datetime import datetime

import pytest

from app import SessionLocal, Project, ImageModel, Annotation, Keypoint
from config import KEYPOINT_FLIP_IDX, KEYPOINT_SCHEMA
from models import ProjectKeypointSchema
from services.export_service import pose_yaml_extras
from services.train_service import _compute_flip_by_names

MENDELEY_NAMES = [
    "Snout", "Neck", "Base left ear", "Base right ear", "Tip left ear",
    "Tip right ear", "Left shoulder", "Right shoulder", "Left elbow",
    "Right elbow", "Left hand", "Right hand", "Left flank", "Right flank",
    "Left hip", "Right hip", "Left knee", "Right knee", "Left foot",
    "Right foot", "Base tail", "Tip tail",
]

MENDELEY_FLIP = [0, 1, 3, 2, 5, 4, 7, 6, 9, 8, 11, 10, 13, 12, 15, 14,
                 17, 16, 19, 18, 20, 21]

BAMA_NAMES = [
    "nose", "l_ear", "r_ear", "l_shoulder", "r_shoulder", "center", "l_hip",
    "r_hip", "tail", "l_elbow", "r_elbow", "l_paw", "r_paw", "l_knee",
    "r_knee", "l_foot", "r_foot", "l_ankle", "r_ankle",
]

BAMA_FLIP = [0, 2, 1, 4, 3, 5, 7, 6, 8, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17]

AP10K_NAMES = [
    "Nose", "Neck", "Root of Tail", "L_Shoulder", "R_Shoulder", "L_Elbow",
    "R_Elbow", "L_Front_Paw", "R_Front_Paw", "L_Hip", "R_Hip", "L_Knee",
    "R_Knee", "L_Back_Paw", "R_Back_Paw", "L_Eye", "R_Eye",
]

AP10K_FLIP = [0, 1, 2, 4, 3, 6, 5, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15]


def test_flip_default_17():
    names = [row[0] for row in KEYPOINT_SCHEMA]

    assert _compute_flip_by_names(names) == KEYPOINT_FLIP_IDX


def test_flip_mendeley_22():
    assert _compute_flip_by_names(MENDELEY_NAMES) == MENDELEY_FLIP


def test_flip_bama_names():
    assert _compute_flip_by_names(BAMA_NAMES) == BAMA_FLIP


def test_flip_ap10k_17():
    assert _compute_flip_by_names(AP10K_NAMES) == AP10K_FLIP


def test_flip_unmatched_names_are_identity():
    names = ["marker", "center", "tail"]

    assert _compute_flip_by_names(names) == [0, 1, 2]
    assert _compute_flip_by_names([]) == []


def test_flip_ignores_case_and_separators():
    names = ["LEFT_SHOULDER", "Right-Shoulder", "left hip", "Right_Hip"]

    assert _compute_flip_by_names(names) == [1, 0, 3, 2]


# ---------------------------------------------------------------------------
# the exported data.yaml
# ---------------------------------------------------------------------------
def _mk_project_with_schema(schema_names) -> int:
    db = SessionLocal()
    try:
        project = Project(name=f"flip_{uuid.uuid4().hex[:8]}",
                          created_at=datetime.utcnow(), is_deleted=False,
                          object_class="pig", object_class_source="list")
        db.add(project)
        db.flush()
        schema = [{"name": name, "label_ru": name, "label_en": name,
                   "parent": schema_names[index - 1] if index else None}
                  for index, name in enumerate(schema_names)]
        db.add(ProjectKeypointSchema(project_id=project.id,
                                     schema_json=json.dumps(schema,
                                                            ensure_ascii=False)))
        db.commit()
        return int(project.id)
    finally:
        db.close()


def test_pose_yaml_extras_declares_shape_names_and_skeleton():
    project_id = _mk_project_with_schema(["Snout", "Neck", "Left shoulder",
                                          "Right shoulder"])
    db = SessionLocal()
    try:
        block = pose_yaml_extras(db, project_id)
    finally:
        db.close()

    lines = dict(line.split(": ", 1) for line in block.strip().splitlines())
    assert lines["kpt_shape"] == "[4, 3]"
    assert json.loads(lines["kpt_names"]) == ["Snout", "Neck",
                                              "Left shoulder", "Right shoulder"]
    assert json.loads(lines["skeleton"]) == [[1, 2], [2, 3], [3, 4]]
    assert json.loads(lines["flip_idx"]) == [0, 1, 3, 2]


def test_prepare_pose_dataset_writes_a_real_flip_idx(tmp_path):
    project_id = _mk_project_with_schema(MENDELEY_NAMES)
    image_path = tmp_path / "frame.jpg"
    from PIL import Image
    Image.new("RGB", (640, 640), (30, 30, 30)).save(image_path, format="JPEG")

    db = SessionLocal()
    try:
        image = ImageModel(project_id=project_id, filename="frame.jpg",
                           path=str(image_path), width=640, height=640,
                           original_width=1280, original_height=720,
                           is_deleted=False, file_size=image_path.stat().st_size)
        db.add(image)
        db.flush()
        annotation = Annotation(image_id=image.id, x=0.2, y=0.2, w=0.4, h=0.4,
                                label="pig")
        db.add(annotation)
        db.flush()
        db.add(Keypoint(annotation_id=annotation.id, name="Snout",
                        x=0.25, y=0.3, visibility=1.0))
        db.commit()

        from services.train_service import prepare_training_dataset_pose
        yaml_path = prepare_training_dataset_pose(db, project_id,
                                                  str(tmp_path / "run"))
    finally:
        db.close()

    text = open(yaml_path, "r", encoding="utf-8").read()
    lines = dict(line.split(": ", 1) for line in text.strip().splitlines())
    assert lines["kpt_shape"] == "[22, 3]"
    assert json.loads(lines["flip_idx"]) == MENDELEY_FLIP
    assert json.loads(lines["kpt_names"]) == MENDELEY_NAMES
    assert "Left shoulder" in lines["kpt_names"]

    # The label file carries the 22-point row with the one visible point.
    labels = list((tmp_path / "run" / "dataset" / "labels").rglob("*.txt"))
    assert labels
    row = labels[0].read_text(encoding="utf-8").split()
    assert len(row) == 5 + 3 * 22
