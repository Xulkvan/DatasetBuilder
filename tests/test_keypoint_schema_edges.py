"""Exact dataset skeleton graph (``edges``) — ADR-0024.

``project_keypoint_schemas.schema_json`` may hold the legacy bare list or the
object ``{"schema_list": [...], "edges": [["a", "b"], ...]}``. The object keeps
the dataset's *exact* skeleton (cycles included) so the canvas can draw it 1:1,
while ``parent`` stays the only tree training, export and behavior read.

Every acceptance bullet of the brief ``2026-12-02-import-pose-p3-1-edges`` has a
test below. The invariant behind them: no path may drop an edge the dataset
declared, and no path may invent one.
"""
from __future__ import annotations

import io
import json
import uuid
import zipfile
from datetime import datetime

import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from app import SessionLocal, Project, ImageModel, Annotation, Keypoint
from config import KEYPOINT_SCHEMA, get_keypoint_schema_for_project
from models import ProjectKeypointSchema
from services import keypoint_schema_service as kss
from services import zip_import_service as zis


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
def _mk_project(object_class: str = "pig") -> int:
    db = SessionLocal()
    try:
        project = Project(name=f"kps_edges_{uuid.uuid4().hex[:8]}",
                          created_at=datetime.utcnow(), is_deleted=False,
                          object_class=object_class, object_class_source="list")
        db.add(project)
        db.commit()
        db.refresh(project)
        return int(project.id)
    finally:
        db.close()


def _stored_raw(project_id: int):
    db = SessionLocal()
    try:
        row = (db.query(ProjectKeypointSchema)
                 .filter(ProjectKeypointSchema.project_id == project_id).first())
        return row.schema_json if row is not None else None
    finally:
        db.close()


def _stored_doc(project_id: int):
    raw = _stored_raw(project_id)
    return kss.parse_schema_doc(raw) if raw else None


def _write_raw(project_id: int, payload) -> None:
    db = SessionLocal()
    try:
        row = (db.query(ProjectKeypointSchema)
                 .filter(ProjectKeypointSchema.project_id == project_id).first())
        if row is None:
            db.add(ProjectKeypointSchema(project_id=project_id,
                                         schema_json=payload))
        else:
            row.schema_json = payload
        db.commit()
    finally:
        db.close()


def _write_doc(project_id: int, schema_list, edges=None) -> None:
    _write_raw(project_id, kss.dump_schema_doc(schema_list, edges or []))


def _pairs(edges):
    """Unordered pairs: ``[["a","b"]]`` and ``[["b","a"]]`` are the same edge."""
    return {frozenset(pair) for pair in edges or []}


def _points(*names):
    return [{"name": name, "label_ru": name, "label_en": name, "parent": None}
            for name in names]


def _pattern_jpeg(size=(640, 640), seed=1) -> bytes:
    image = Image.new("RGB", size, (20, 20, 20))
    draw = ImageDraw.Draw(image)
    x = (seed * 37) % max(1, size[0] - 96)
    y = (seed * 53) % max(1, size[1] - 96)
    draw.rectangle([x, y, x + 96, y + 96], fill=(235, 235, 235))
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=92)
    return buffer.getvalue()


def _write_zip(tmp_path, files: dict, name: str = "dataset.zip") -> str:
    path = tmp_path / name
    with zipfile.ZipFile(path, "w") as archive:
        for arcname, payload in files.items():
            archive.writestr(arcname, payload)
    return str(path)


def _single_image_coco(names, keypoints, skeleton, file_name="pig.jpg") -> bytes:
    category = {"id": 5, "name": "pig", "keypoints": list(names)}
    if skeleton is not None:
        category["skeleton"] = skeleton
    return json.dumps({
        "images": [{"id": 1, "file_name": file_name, "width": 640,
                    "height": 640}],
        "annotations": [{"id": 1, "image_id": 1, "category_id": 5,
                         "bbox": [100.0, 100.0, 120.0, 120.0],
                         "keypoints": list(keypoints)}],
        "categories": [category],
    }).encode("utf-8")


def _import(zip_path: str, project_id: int) -> dict:
    db = SessionLocal()
    try:
        return zis._process_dataset_zip(zip_path, project_id, db,
                                        can_manage_schema=True)
    finally:
        db.close()


def _dataset_pairs(names, skeleton):
    """COCO skeleton is 1-based; the expected unordered pairs by name."""
    return {frozenset((names[a - 1], names[b - 1])) for a, b in skeleton}


@pytest.fixture
def client():
    from app import app as fastapi_app
    return TestClient(fastapi_app)


# ---------------------------------------------------------------------------
# 1. a Phase 1/2 bare list still loads and derives edges from ``parent``
# ---------------------------------------------------------------------------
def test_legacy_list_row_still_loads_and_derives_edges(client):
    project_id = _mk_project()
    legacy = [
        {"name": "a", "label_ru": "А", "label_en": "A", "parent": None},
        {"name": "b", "label_ru": "Б", "label_en": "B", "parent": "a"},
        {"name": "c", "label_ru": "В", "label_en": "C", "parent": "b"},
        {"name": "d", "label_ru": "Г", "label_en": "D", "parent": None},
    ]
    _write_raw(project_id, json.dumps(legacy, ensure_ascii=False))

    db = SessionLocal()
    try:
        tuples = get_keypoint_schema_for_project(db, project_id)
    finally:
        db.close()
    assert tuples == [
        ("a", "А", "A", None),
        ("b", "Б", "B", "a"),
        ("c", "В", "C", "b"),
        ("d", "Г", "D", None),
    ]

    response = client.get(f"/api/projects/{project_id}/keypoint_schema")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["source"] == "custom"
    assert [point["name"] for point in body["schema"]] == ["a", "b", "c", "d"]
    assert body["edges"] == [["a", "b"], ["b", "c"]]


def test_project_without_a_row_reports_the_default_schema_and_parent_edges(client):
    project_id = _mk_project()

    response = client.get(f"/api/projects/{project_id}/keypoint_schema")

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["source"] == "default"
    assert [point["name"] for point in body["schema"]] == [
        row[0] for row in KEYPOINT_SCHEMA]
    assert body["edges"] == [[parent, name]
                             for name, _ru, _en, parent in KEYPOINT_SCHEMA
                             if parent]


# ---------------------------------------------------------------------------
# 2. a COCO cycle is stored exactly, not reduced to a spanning tree
# ---------------------------------------------------------------------------
CYCLE_NAMES = [
    "Snout", "Neck", "Base left ear", "Base right ear", "Left shoulder",
    "Left elbow", "Left knee", "Tip tail",
]
CYCLE_SKELETON = [
    [1, 2], [2, 3], [2, 4], [2, 5], [5, 6], [6, 7], [7, 8],
    [8, 2],  # the closing pair: a cycle, 8 pairs over 8 points
]


def test_imported_coco_cycle_keeps_every_dataset_pair(tmp_path):
    project_id = _mk_project()
    keypoints = [float(80 + index) for index in range(len(CYCLE_NAMES))
                 for _ in range(3)]
    payload = _single_image_coco(CYCLE_NAMES, keypoints, CYCLE_SKELETON)

    # The Phase 1 expectation: exactly the function the importer calls.
    json_path = tmp_path / "ann.json"
    json_path.write_bytes(payload)
    _boxes, meta = zis.parse_coco_detailed(str(json_path))
    expected_schema = kss.schema_from_coco_category(meta["categories"][0])
    expected_pairs = _dataset_pairs(CYCLE_NAMES, CYCLE_SKELETON)

    zip_path = _write_zip(tmp_path, {
        "pig.jpg": _pattern_jpeg(seed=3), "ann.json": payload})
    result = _import(zip_path, project_id)

    assert result["schema_created"] is True
    doc = _stored_doc(project_id)
    assert doc is not None
    # The point list and ``parent`` are unchanged from Phase 1 ...
    assert doc["schema_list"] == expected_schema
    # ... while every dataset pair survives, including the closing cycle edge.
    assert _pairs(doc["edges"]) == expected_pairs
    assert len(doc["edges"]) == len(CYCLE_SKELETON)
    assert len(doc["edges"]) > len(CYCLE_NAMES) - 1


def test_imported_yolo_skeleton_keeps_every_pair(tmp_path):
    project_id = _mk_project()
    label = "0 0.5 0.5 0.4 0.4 " + " ".join(
        f"0.{20 + index} 0.{30 + index} 2" for index in range(4)) + "\n"
    yaml = ("kpt_shape: [4, 3]\n"
            "kpt_names: ['Snout', 'Neck', 'Left knee', 'Tip tail']\n"
            "skeleton: [[1, 2], [2, 3], [3, 4], [4, 1]]\n")
    zip_path = _write_zip(tmp_path, {
        "data.yaml": yaml,
        "images/f1.jpg": _pattern_jpeg(seed=9),
        "labels/f1.txt": label,
    })

    result = _import(zip_path, project_id)

    assert result["schema_created"] is True
    doc = _stored_doc(project_id)
    assert [point["name"] for point in doc["schema_list"]] == [
        "Snout", "Neck", "Left knee", "Tip tail"]
    assert _pairs(doc["edges"]) == _pairs([
        ["Snout", "Neck"], ["Neck", "Left knee"],
        ["Left knee", "Tip tail"], ["Tip tail", "Snout"]])


# ---------------------------------------------------------------------------
# 3. the editor's ``{schema}`` PUT keeps the graph; deleting a point cuts
#    exactly the edges that touch it
# ---------------------------------------------------------------------------
CHAIN_POINTS = [
    {"name": "a", "label_ru": "A", "label_en": "A", "parent": None},
    {"name": "b", "label_ru": "B", "label_en": "B", "parent": "a"},
    {"name": "c", "label_ru": "C", "label_en": "C", "parent": "b"},
]


def test_put_with_schema_only_keeps_the_edges_and_drops_only_the_deleted_ones(client):
    project_id = _mk_project()
    edges = [["a", "b"], ["b", "c"], ["c", "a"]]
    first = client.put(f"/api/projects/{project_id}/keypoint_schema",
                       json={"schema": CHAIN_POINTS, "edges": edges})
    assert first.status_code == 200, first.text
    assert _pairs(_stored_doc(project_id)["edges"]) == _pairs(edges)

    # What js/main.js sends today: only the point list, without ``c``.
    response = client.put(f"/api/projects/{project_id}/keypoint_schema",
                          json={"schema": CHAIN_POINTS[:2]})

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["count"] == 2
    assert body["edges"] == [["a", "b"]]
    doc = _stored_doc(project_id)
    assert [point["name"] for point in doc["schema_list"]] == ["a", "b"]
    # Only the two edges touching ``c`` disappeared.
    assert doc["edges"] == [["a", "b"]]


# ---------------------------------------------------------------------------
# 4. an explicit ``edges`` list replaces the stored one; bad input is a 400
#    and leaves the row untouched
# ---------------------------------------------------------------------------
def test_put_with_edges_persists_and_clears(client):
    project_id = _mk_project()
    base = client.put(f"/api/projects/{project_id}/keypoint_schema",
                      json={"schema": CHAIN_POINTS})
    assert base.status_code == 200, base.text

    replaced = client.put(f"/api/projects/{project_id}/keypoint_schema",
                          json={"schema": CHAIN_POINTS,
                                "edges": [["a", "c"], ["a", "b"]]})
    assert replaced.status_code == 200, replaced.text
    assert _pairs(_stored_doc(project_id)["edges"]) == _pairs(
        [["a", "c"], ["a", "b"]])

    cleared = client.put(f"/api/projects/{project_id}/keypoint_schema",
                         json={"schema": CHAIN_POINTS, "edges": []})
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["edges"] == []
    raw = json.loads(_stored_raw(project_id))
    # An empty graph omits the key: the document stays legacy-readable.
    assert "edges" not in raw


@pytest.mark.parametrize("bad_edges", [
    [["a", "unknown"]],          # a point that is not in the schema
    [["a", "a"]],                # a self-loop
    [["a", "b", "c"]],           # a three-element pair
    [["a", 1]],                  # not a pair of strings
    "a-b",                       # not a list of pairs
])
def test_put_rejects_a_malformed_edge_without_touching_the_row(client, bad_edges):
    project_id = _mk_project()
    good = client.put(f"/api/projects/{project_id}/keypoint_schema",
                      json={"schema": CHAIN_POINTS,
                            "edges": [["a", "b"], ["b", "c"]]})
    assert good.status_code == 200, good.text
    before = _stored_raw(project_id)

    response = client.put(f"/api/projects/{project_id}/keypoint_schema",
                          json={"schema": CHAIN_POINTS, "edges": bad_edges})

    assert response.status_code == 400, response.text
    detail = response.json()["detail"]
    assert detail["key"] == "error.schemaEdgeUnknownPoint"
    assert detail["fallback"]
    assert _stored_raw(project_id) == before


# ---------------------------------------------------------------------------
# 5. point merge by name keeps a stored field the request does not send
# ---------------------------------------------------------------------------
def test_put_merges_points_by_name_and_request_keys_win(client):
    project_id = _mk_project()
    _write_doc(project_id, [
        {"name": "a", "label_ru": "A", "label_en": "A-en", "parent": None,
         "canonical": "a_canonical"},
        {"name": "b", "label_ru": "B", "label_en": "B-en", "parent": "a",
         "canonical": "b_canonical"},
    ], [["a", "b"]])

    response = client.put(f"/api/projects/{project_id}/keypoint_schema", json={
        "schema": [{"name": "a", "label_ru": "A2"}]})

    assert response.status_code == 200, response.text
    point = response.json()["schema"][0]
    assert point["label_ru"] == "A2"        # the request wins
    assert point["label_en"] == "A-en"      # stored field kept
    assert point["parent"] is None          # stored field kept
    assert point["canonical"] == "a_canonical"
    assert _stored_doc(project_id)["schema_list"][0]["canonical"] == "a_canonical"


# ---------------------------------------------------------------------------
# 6. full backup export -> restore preserves the graph; a legacy backup works
# ---------------------------------------------------------------------------
def _export_schema_backup(tmp_path, project_id: int) -> str:
    from services.backup_service import export_full_project

    out_path = tmp_path / "full_backup.zip"
    db = SessionLocal()
    try:
        export_full_project(db, project_id, out_path=str(out_path),
                            include_videos=False)
    finally:
        db.close()
    return str(out_path)


def _restore_schema_backup(zip_path: str) -> int:
    from services.backup_service import import_full_project

    db = SessionLocal()
    try:
        result = import_full_project(db, zip_path)
    finally:
        db.close()
    return int(result["project_id"])


def test_full_backup_roundtrip_preserves_the_edges(tmp_path):
    project_id = _mk_project()
    points = _points("a", "b", "c")
    edges = [["a", "b"], ["b", "c"], ["c", "a"]]
    _write_doc(project_id, points, edges)

    zip_path = _export_schema_backup(tmp_path, project_id)
    with zipfile.ZipFile(zip_path) as archive:
        exported = json.loads(archive.read("keypoint_schema.json"))
    assert _pairs(exported["edges"]) == _pairs(edges)

    new_project_id = _restore_schema_backup(zip_path)

    restored = _stored_doc(new_project_id)
    assert [point["name"] for point in restored["schema_list"]] == ["a", "b", "c"]
    assert _pairs(restored["edges"]) == _pairs(edges)


def _rewrite_legacy_backup(source: str, target: str) -> str:
    """Drop ``edges`` from the schema member: a pre-ADR-0024 archive."""
    with zipfile.ZipFile(source) as zin, zipfile.ZipFile(target, "w") as zout:
        for info in zin.infolist():
            data = zin.read(info.filename)
            if info.filename == "keypoint_schema.json":
                doc = json.loads(data)
                data = json.dumps({"schema_list": doc["schema_list"]}).encode(
                    "utf-8")
            zout.writestr(info, data)
    return target


def test_legacy_backup_without_edges_still_restores(tmp_path):
    project_id = _mk_project()
    _write_doc(project_id, _points("a", "b"), [["a", "b"]])
    modern = _export_schema_backup(tmp_path, project_id)
    legacy = _rewrite_legacy_backup(modern, str(tmp_path / "legacy_backup.zip"))

    new_project_id = _restore_schema_backup(legacy)

    restored = _stored_doc(new_project_id)
    assert [point["name"] for point in restored["schema_list"]] == ["a", "b"]
    assert restored["edges"] == []


# ---------------------------------------------------------------------------
# 7. ``none`` placeholders: names and edges are remapped through one index map
# ---------------------------------------------------------------------------
def test_placeholder_slots_remap_names_and_edges_identically(tmp_path):
    project_id = _mk_project()
    slots = ["nose", "none", "Left knee", ""]
    # 1-based: 1-3 survives as nose/Left knee; 2-4 touches placeholders;
    # 3-1 is the same unordered pair and must dedupe.
    skeleton = [[1, 3], [2, 4], [3, 1]]
    payload = _single_image_coco(
        slots, [10.0, 10.0, 2.0, 20.0, 20.0, 2.0,
                30.0, 30.0, 2.0, 40.0, 40.0, 2.0], skeleton)
    zip_path = _write_zip(tmp_path, {
        "pig.jpg": _pattern_jpeg(seed=11), "ann.json": payload})

    result = _import(zip_path, project_id)

    assert result["keypoints_imported"] == 2
    doc = _stored_doc(project_id)
    assert [point["name"] for point in doc["schema_list"]] == [
        "nose", "Left knee"]
    assert doc["edges"] == [["nose", "Left knee"]]
    # Every endpoint is a real point: no edge lands on a discarded slot.
    known = {point["name"] for point in doc["schema_list"]}
    for pair in doc["edges"]:
        assert set(pair) <= known


# ---------------------------------------------------------------------------
# 8. training/export payloads do not change: no ``edges`` key anywhere
# ---------------------------------------------------------------------------
def _has_edges_key(value) -> bool:
    if isinstance(value, dict):
        return "edges" in value or any(_has_edges_key(v) for v in value.values())
    if isinstance(value, list):
        return any(_has_edges_key(item) for item in value)
    return False


def test_exports_do_not_gain_an_edges_key(tmp_path):
    from services.export_service import export_coco_impl, pose_yaml_extras

    project_id = _mk_project()
    points = _points("a", "b", "c")
    _write_doc(project_id, points, [["a", "b"], ["b", "c"], ["c", "a"]])
    image_path = tmp_path / "frame.jpg"
    image_path.write_bytes(_pattern_jpeg(seed=13))

    db = SessionLocal()
    try:
        image = ImageModel(project_id=project_id, filename="frame.jpg",
                           path=str(image_path), width=640, height=640,
                           original_width=640, original_height=640,
                           is_deleted=False)
        db.add(image)
        db.flush()
        annotation = Annotation(image_id=image.id, x=0.1, y=0.1, w=0.2,
                                h=0.2, label="pig")
        db.add(annotation)
        db.flush()
        db.add(Keypoint(annotation_id=annotation.id, name="a",
                        x=0.2, y=0.2, visibility=1.0))
        db.commit()

        coco_zip = export_coco_impl(db, project_id, naming="original")
        yaml_block = pose_yaml_extras(db, project_id)
    finally:
        db.close()

    with zipfile.ZipFile(coco_zip) as archive:
        coco_name = next(name for name in archive.namelist()
                         if name.endswith(".json") and "coco" in name)
        coco = json.loads(archive.read(coco_name))
    assert _has_edges_key(coco) is False
    # The COCO category keys are the pre-change ones, no more, no less.
    assert set(coco["categories"][0]) == {"id", "name", "keypoints", "skeleton"}

    assert "edges" not in yaml_block
    assert "skeleton:" in yaml_block
