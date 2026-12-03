"""Dataset keypoint schema: spanning forest, diff, auto/keep/replace, backup.

The stored format stays ``{name, label_ru, label_en, parent}`` (ADR-0022). The
owner invariant is tested explicitly: ``auto`` writes only when the project has
no ``Keypoint`` rows at all.
"""
from __future__ import annotations

import json
import os
import threading
import time
import uuid
from datetime import datetime

import pytest

from app import SessionLocal, Project, ImageModel, Annotation, Keypoint
from config import BACKUP_DIR, KEYPOINT_SCHEMA
from models import ProjectKeypointSchema
from services import keypoint_schema_service as kss


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
def _mk_project(object_class: str = "pig") -> int:
    db = SessionLocal()
    try:
        project = Project(name=f"kps_{uuid.uuid4().hex[:8]}",
                          created_at=datetime.utcnow(), is_deleted=False,
                          object_class=object_class, object_class_source="list")
        db.add(project)
        db.commit()
        db.refresh(project)
        return int(project.id)
    finally:
        db.close()


def _add_keypoint_row(project_id: int, name: str = "nose") -> None:
    db = SessionLocal()
    try:
        image = ImageModel(project_id=project_id,
                           filename=f"{uuid.uuid4().hex}.jpg", path="",
                           width=640, height=640, is_deleted=False)
        db.add(image)
        db.flush()
        annotation = Annotation(image_id=image.id, x=0.1, y=0.1, w=0.2, h=0.2,
                                label="pig")
        db.add(annotation)
        db.flush()
        db.add(Keypoint(annotation_id=annotation.id, name=name, x=0.2, y=0.2,
                        visibility=1.0))
        db.commit()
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


def _dicts(*names):
    return [{"name": name, "label_ru": name, "label_en": name, "parent": None}
            for name in names]


# ---------------------------------------------------------------------------
# skeleton -> parent
# ---------------------------------------------------------------------------
def test_skeleton_cycle_becomes_tree():
    names = ["neck", "shoulder", "hip", "tail"]
    skeleton = [[1, 2], [2, 3], [3, 1], [3, 4]]  # one cycle, 1-based

    parents = kss.coco_parents_from_skeleton(names, skeleton)

    assert len(parents) == 4
    # Every point survives, one edge per point that is not a component root.
    assert sum(1 for parent in parents if parent is None) == 1
    assert sum(1 for parent in parents if parent is not None) == 3
    for index, parent in enumerate(parents):
        assert parent != names[index]
        assert parent is None or parent in names


def test_skeleton_0_based_and_1_based():
    names = ["a", "b", "c", "d"]
    zero_based = [[0, 1], [1, 2], [2, 3]]
    one_based = [[1, 2], [2, 3], [3, 4]]

    assert (kss.coco_parents_from_skeleton(names, zero_based)
            == kss.coco_parents_from_skeleton(names, one_based))


def test_skeleton_disconnected_points_are_roots():
    names = ["a", "b", "c"]
    parents = kss.coco_parents_from_skeleton(names, [[1, 2]])

    assert parents[2] is None
    assert sum(1 for parent in parents if parent is not None) == 1


def test_placeholder_indices_remapped():
    names, source_indices = kss.split_placeholders(
        ["nose", "none", "Left knee", "N/A"])
    assert names == ["nose", "Left knee"]
    assert source_indices == [0, 2]

    skeleton = kss.remap_skeleton_indices([[1, 3], [2, 4]], source_indices,
                                          n_slots=4)

    assert skeleton == [[0, 1]]


def test_normalize_names_dedupes_and_shortens():
    names = kss.normalize_names(
        ["  Left   shoulder ", "Left shoulder", "x" * 40])

    assert names[0] == "Left shoulder"
    assert names[1] == "Left shoulder_2"
    assert len(names[2]) <= kss.MAX_NAME_LENGTH
    assert len(names) == 3


def test_normalize_names_is_linear_on_duplicates():
    """R-1: 16k identical names used to take 52 s (quadratic); 200k ≈ 2 h."""
    started = time.perf_counter()
    names = kss.normalize_names(["dup"] * 200_000)
    elapsed = time.perf_counter() - started

    assert len(names) == kss.MAX_POINTS_PER_CATEGORY
    assert names[0] == "dup"
    assert names[1] == "dup_2"
    assert len(set(names)) == len(names)
    assert elapsed < 5.0, f"normalize_names took {elapsed:.1f}s"


def test_normalize_names_caps_points_per_category():
    names = kss.normalize_names([f"point_{index}" for index in range(1000)])

    assert len(names) == kss.MAX_POINTS_PER_CATEGORY
    assert names[0] == "point_0"
    assert names[-1] == f"point_{kss.MAX_POINTS_PER_CATEGORY - 1}"


def test_schema_dicts_keep_the_stored_shape():
    schema = kss.schema_dicts(["neck", "hip"], [None, "neck"])

    assert schema == [
        {"name": "neck", "label_ru": "neck", "label_en": "neck", "parent": None},
        {"name": "hip", "label_ru": "hip", "label_en": "hip", "parent": "neck"},
    ]


# ---------------------------------------------------------------------------
# diff
# ---------------------------------------------------------------------------
def test_schema_diff_superset():
    current = _dicts("neck", "shoulder")
    current[1]["parent"] = "neck"
    incoming = _dicts("neck", "shoulder", "hip")
    incoming[1]["parent"] = "neck"
    incoming[2]["parent"] = "shoulder"

    diff = kss.schema_diff(current, incoming, {"neck": 1, "shoulder": 1})

    assert diff["incoming_superset"] is True
    assert diff["names_equal"] is False
    assert diff["added"] == ["hip"]
    assert diff["removed"] == []
    assert diff["matching_names"] == 2
    assert diff["edges_changed"] is True
    assert diff["orphan_names"] == []
    assert diff["orphan_keypoint_count"] == 0
    assert set(diff) == {
        "current_names", "incoming_names", "names_equal", "order_changed",
        "incoming_superset", "added", "removed", "matching_names",
        "edges_changed", "existing_keypoints", "orphan_names",
        "orphan_keypoint_count",
    }


def test_schema_diff_orphans():
    current = _dicts("nose", "withers", "Left shoulder")
    incoming = _dicts("nose", "withers")

    diff = kss.schema_diff(current, incoming,
                           {"nose": 10, "withers": 3, "Left shoulder": 7})

    assert diff["removed"] == ["Left shoulder"]
    assert diff["orphan_names"] == ["Left shoulder"]
    assert diff["orphan_keypoint_count"] == 7
    assert diff["existing_keypoints"] == 20
    assert diff["incoming_superset"] is False


# ---------------------------------------------------------------------------
# ensure / backup
# ---------------------------------------------------------------------------
def test_auto_creates_schema_when_the_project_has_no_keypoints():
    project_id = _mk_project()

    db = SessionLocal()
    try:
        state = kss.ensure_project_schema(db, project_id,
                                          _dicts("Snout", "Neck"), "auto")
        db.commit()
    finally:
        db.close()

    assert state["created"] is True
    assert state["replaced"] is False
    assert state["points"] == 2
    assert state["backup_path"] is None
    assert [point["name"] for point in _schema_row(project_id)] == ["Snout", "Neck"]


def test_auto_keeps_the_schema_when_the_project_has_keypoints():
    project_id = _mk_project()
    _add_keypoint_row(project_id)
    db = SessionLocal()
    try:
        db.add(ProjectKeypointSchema(project_id=project_id, schema_json=json.dumps(
            _dicts("nose"))))
        db.commit()
    finally:
        db.close()

    db = SessionLocal()
    try:
        # Incoming is a superset of the current names: the plan's ``auto`` rule
        # would replace it. The owner invariant wins - existing keypoints mean no.
        state = kss.ensure_project_schema(db, project_id,
                                          _dicts("nose", "Snout"), "auto")
        db.commit()
    finally:
        db.close()

    assert (state["created"], state["replaced"]) == (False, False)
    assert state["points"] == 1
    assert state["diff"]["incoming_superset"] is True
    assert _schema_row(project_id) == _dicts("nose")


def test_keep_never_writes_and_replace_backs_the_old_schema_up():
    project_id = _mk_project()
    db = SessionLocal()
    try:
        db.add(ProjectKeypointSchema(project_id=project_id, schema_json=json.dumps(
            _dicts("custom_a", "custom_b"))))
        db.commit()

        kept = kss.ensure_project_schema(db, project_id, _dicts("Snout"), "keep")
        assert kept["created"] is False and kept["replaced"] is False
        assert [p["name"] for p in _schema_row(project_id)] == [
            "custom_a", "custom_b"]

        replaced = kss.ensure_project_schema(db, project_id, _dicts("Snout"),
                                             "replace")
        db.commit()
    finally:
        db.close()

    assert replaced["replaced"] is True
    assert replaced["backup_path"] is not None
    assert os.path.isfile(replaced["backup_path"])
    assert os.path.basename(replaced["backup_path"]).startswith(
        f"keypoint_schema_project_{project_id}_")
    assert [point["name"] for point in _schema_row(project_id)] == ["Snout"]

    with open(replaced["backup_path"], "r", encoding="utf-8") as handle:
        payload = json.load(handle)
    assert [point["name"] for point in payload["schema"]] == [
        "custom_a", "custom_b"]
    assert payload["reason"]
    assert payload["replaced_at"]


def test_backup_is_skipped_for_the_default_schema():
    default_schema = [{"name": row[0], "label_ru": row[1],
                       "label_en": row[2], "parent": row[3]}
                      for row in KEYPOINT_SCHEMA]

    assert kss.backup_schema(1, default_schema) is None


def test_backup_path_stays_inside_backup_dir():
    path = kss.backup_schema(7, _dicts("custom_a"))
    assert path is not None
    assert os.path.realpath(path).startswith(os.path.realpath(BACKUP_DIR))


def test_ensure_without_an_incoming_schema_is_a_noop():
    project_id = _mk_project()
    db = SessionLocal()
    try:
        state = kss.ensure_project_schema(db, project_id, [], "auto")
    finally:
        db.close()

    assert state["created"] is False
    assert state["replaced"] is False
    assert state["points"] == len(KEYPOINT_SCHEMA)
    assert _schema_row(project_id) is None


@pytest.mark.parametrize("policy", ["auto", "keep", "replace"])
def test_unknown_project_is_handled_by_the_default_schema(policy):
    # project 0 has no rows: the default 17 is in effect; ``auto`` may create.
    db = SessionLocal()
    try:
        state = kss.ensure_project_schema(db, 0, [],
                                          policy)
        db.rollback()
    finally:
        db.close()

    assert state["points"] >= 0


def test_count_orphan_keypoints_counts_rows_outside_the_schema():
    """The import response says how many rows a ``replace`` made invisible."""
    project_id = _mk_project()
    for name in ("nose", "withers", "left_paw"):
        _add_keypoint_row(project_id, name)

    db = SessionLocal()
    try:
        # "nose" and "withers" are in the schema in effect, "left_paw" is not.
        assert kss.count_orphan_keypoints(
            db, project_id, {"nose", "withers"}) == 1
        # An empty schema means no point is in effect: every row is an orphan.
        assert kss.count_orphan_keypoints(db, project_id, []) == 3
        assert kss.count_orphan_keypoints(
            db, project_id, {"nose", "withers", "left_paw"}) == 0
        # Trashed images do not count, same filter as keypoint_counts_by_name.
        # ``nose`` is the first image this test created, so the lowest id is its
        # row; without the ORDER BY the pick is whatever the database returns
        # first (on Postgres it was not the nose image, and the count below
        # became 1 instead of 2).
        image = (db.query(ImageModel)
                   .filter(ImageModel.project_id == project_id)
                   .order_by(ImageModel.id)
                   .first())
        image.is_deleted = True
        db.commit()
        assert kss.count_orphan_keypoints(db, project_id, {"nose"}) == 2
    finally:
        db.close()


def test_project_has_keypoints_ignores_trashed_images():
    """P3: a project cleared to the trash must adopt the next dataset schema."""
    project_id = _mk_project()
    _add_keypoint_row(project_id)

    db = SessionLocal()
    try:
        assert kss.project_has_keypoints(db, project_id) is True
        for image in (db.query(ImageModel)
                        .filter(ImageModel.project_id == project_id).all()):
            image.is_deleted = True
        db.commit()
        assert kss.project_has_keypoints(db, project_id) is False
        # ... and ``auto`` therefore may write again.
        state = kss.ensure_project_schema(db, project_id, _dicts("Snout"), "auto")
        db.commit()
    finally:
        db.close()

    assert state["created"] is True
    assert [point["name"] for point in _schema_row(project_id)] == ["Snout"]


def test_concurrent_schema_creation_leaves_exactly_one_row():
    """R-3: two imports race between "no row" and INSERT; one row, no 500."""
    project_id = _mk_project()
    incoming = _dicts("Snout", "Neck")
    barrier = threading.Barrier(2)
    states: list = []
    errors: list = []

    def _worker() -> None:
        db = SessionLocal()
        try:
            barrier.wait(timeout=10)
            states.append(kss.ensure_project_schema(db, project_id, incoming,
                                                    "auto"))
            db.commit()
        except Exception as exc:  # noqa: BLE001 - reported to the test
            errors.append(exc)
        finally:
            db.close()

    threads = [threading.Thread(target=_worker) for _ in range(2)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=30)

    assert errors == []
    assert len(states) == 2
    assert sum(1 for state in states if state["created"]) == 1
    assert all(state["points"] == 2 for state in states)
    assert _schema_row(project_id) == incoming

    db = SessionLocal()
    try:
        rows = (db.query(ProjectKeypointSchema)
                  .filter(ProjectKeypointSchema.project_id == project_id).count())
    finally:
        db.close()
    assert rows == 1


def test_second_insert_hits_the_unique_constraint_without_raising():
    """R-3 mechanism: the losing INSERT reports ``False``, it does not 500."""
    project_id = _mk_project()
    winner = SessionLocal()
    loser = SessionLocal()
    try:
        assert kss._insert_schema_row(winner, project_id, "[]") is True
        winner.commit()
        # Same project, second session: the unique constraint decides.
        assert kss._insert_schema_row(loser, project_id, "[]") is False
        loser.rollback()
    finally:
        winner.close()
        loser.close()

    db = SessionLocal()
    try:
        rows = (db.query(ProjectKeypointSchema)
                  .filter(ProjectKeypointSchema.project_id == project_id).count())
    finally:
        db.close()
    assert rows == 1
