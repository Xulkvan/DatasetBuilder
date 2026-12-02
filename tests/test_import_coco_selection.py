"""Phase 7.3: the user picks the COCO files before the import runs.

``inspect`` reports every COCO payload as ``files.selected`` plus
``files.skipped`` and the endpoint records that candidate set on the one-shot
token. ``commit`` then accepts ``coco_files``: archive-relative *names* from
that set, compared as text. Without the key the Phase 1/2 heuristic runs
unchanged, byte for byte.

The security property under test: the request never contributes a path.
``../evil.json``, an absolute path, a name from another archive and a number
all fail the same membership test (400 ``error.importCocoFileInvalid``), the
upload is spent exactly once by the refusal, and nothing is imported.

Everything here builds a tiny synthetic dataset in memory. The Mendeley archive
is the orchestrator's acceptance fixture, never a unit test.
"""
from __future__ import annotations

import io
import json
import os
import uuid
import zipfile

import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

import routers.imports as imports_router
import services.zip_import_service as zis

#: ``_commit`` with no ``coco_files`` key at all (as opposed to ``null``).
_OMIT = object()


# ---------------------------------------------------------------------------
# fixtures
# ---------------------------------------------------------------------------
@pytest.fixture
def client():
    from app import app as fastapi_app
    return TestClient(fastapi_app)


@pytest.fixture(autouse=True)
def _clean_import_state():
    """Reset the shared import limiter and drop leftover inspections."""
    _reset_limiter()
    yield
    _reset_limiter()
    for token in list(imports_router.IMPORT_INSPECTIONS):
        imports_router._drop_inspection(token)


def _reset_limiter() -> None:
    """Inspect shares the legacy ``local`` bucket: 5 per 600 s."""
    from services.rate_limiter import _limiter_import
    with _limiter_import._lock:
        _limiter_import._buckets.clear()


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
def _session():
    from app import SessionLocal
    return SessionLocal()


def _mk_project(object_class: str = "pig") -> int:
    from app import Project
    from logger import utcnow
    db = _session()
    try:
        project = Project(name=f"pick_coco_{uuid.uuid4().hex[:8]}",
                          created_at=utcnow(), is_deleted=False,
                          object_class=object_class,
                          object_class_source="list")
        db.add(project)
        db.commit()
        db.refresh(project)
        return int(project.id)
    finally:
        db.close()


def _jpeg(seed: int) -> bytes:
    image = Image.new("RGB", (640, 640), (20, 20, 20))
    draw = ImageDraw.Draw(image)
    x = (seed * 37) % 500
    y = (seed * 53) % 500
    draw.rectangle([x, y, x + 96, y + 96], fill=(235, 235, 235))
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=92)
    return buffer.getvalue()


def _split_coco(stems) -> bytes:
    """One COCO payload for ``stems``; every frame has one pig with one point."""
    images = [{"id": index + 1, "file_name": f"{stem}.jpg",
               "width": 640, "height": 640}
              for index, stem in enumerate(stems)]
    annotations = [{"id": index + 1, "image_id": index + 1, "category_id": 1,
                    "bbox": [100.0, 100.0, 40.0, 40.0],
                    "keypoints": [120.0, 120.0, 2.0]}
                   for index in range(len(stems))]
    return json.dumps({
        "images": images,
        "annotations": annotations,
        "categories": [{"id": 1, "name": "pig", "keypoints": ["Snout"],
                        "skeleton": []}],
    }).encode("utf-8")


def _dataset_zip(splits: dict, extra: dict | None = None) -> bytes:
    """``{json_name: [stems]}`` -> a zip with those JSONs and their frames.

    A frame shared by two payloads (a split variant) is written once; zip
    duplicate entries would otherwise shadow each other on extraction.
    """
    buffer = io.BytesIO()
    written: set = set()
    with zipfile.ZipFile(buffer, "w") as archive:
        for json_name, stems in splits.items():
            archive.writestr(json_name, _split_coco(stems))
            for stem in stems:
                if stem in written:
                    continue
                written.add(stem)
                archive.writestr(f"{stem}.jpg", _jpeg(seed=len(written)))
        for name, payload in (extra or {}).items():
            archive.writestr(name, payload)
    return buffer.getvalue()


def _inspect(client, project_id: int, payload: bytes) -> dict:
    response = client.post(
        f"/api/projects/{project_id}/import/inspect",
        files={"file": ("dataset.zip", payload, "application/zip")},
    )
    assert response.status_code == 200, response.text
    return response.json()


def _commit(client, project_id: int, token: str, coco_files=_OMIT,
            policy: str = "auto"):
    body: dict = {"token": token, "schema_policy": policy}
    if coco_files is not _OMIT:
        body["coco_files"] = coco_files
    return client.post(f"/api/projects/{project_id}/import/commit", json=body)


def _image_names(project_id: int) -> list:
    from app import ImageModel
    db = _session()
    try:
        return sorted(name for (name,) in
                      db.query(ImageModel.filename)
                        .filter(ImageModel.project_id == project_id,
                                ImageModel.is_deleted.is_(False)).all())
    finally:
        db.close()


def _annotation_count(project_id: int) -> int:
    from app import Annotation, ImageModel
    db = _session()
    try:
        return int(db.query(Annotation)
                     .join(ImageModel, ImageModel.id == Annotation.image_id)
                     .filter(ImageModel.project_id == project_id,
                             ImageModel.is_deleted.is_(False)).count())
    finally:
        db.close()


# ---------------------------------------------------------------------------
# acceptance 1: only the picked files contribute
# ---------------------------------------------------------------------------
def test_commit_imports_only_the_selected_coco_files(client):
    project_id = _mk_project()
    payload = _dataset_zip({
        "train.json": ["train_1", "train_2"],
        "val.json": ["val_1"],
        "test.json": ["test_1"],
    })

    body = _inspect(client, project_id, payload)
    assert body["format"] == "coco"
    # Three disjoint splits: the heuristic selects all of them, and all three
    # are therefore in the candidate set the dialog offers.
    assert sorted(body["files"]["selected"]) == [
        "test.json", "train.json", "val.json"]
    assert body["files"]["skipped"] == []

    committed = _commit(client, project_id, body["token"],
                        ["val.json", "test.json"])

    assert committed.status_code == 200, committed.text
    result = committed.json()
    assert result["coco_files_used"] == ["val.json", "test.json"]
    assert result["coco_files_selected"] == ["val.json", "test.json"]
    assert result["coco_files_skipped"] == ["train.json"]
    assert result["imported_images"] == 2
    assert result["matched_images"] == 2
    assert result["added_annotations"] == 2
    # The train split contributed neither an image nor an annotation.
    assert _image_names(project_id) == ["test_1.jpg", "val_1.jpg"]
    assert _annotation_count(project_id) == 2


def test_duplicate_names_collapse_to_a_single_parse(client):
    project_id = _mk_project()
    body = _inspect(client, project_id,
                    _dataset_zip({"train.json": ["train_1"],
                                  "val.json": ["val_1"]}))

    committed = _commit(client, project_id, body["token"],
                        ["val.json", "val.json"])

    assert committed.status_code == 200, committed.text
    result = committed.json()
    assert result["coco_files_used"] == ["val.json"]
    assert result["imported_images"] == 1
    assert _image_names(project_id) == ["val_1.jpg"]


def test_inspect_records_the_candidate_set_on_the_token(client):
    project_id = _mk_project()
    body = _inspect(client, project_id,
                    _dataset_zip({"train.json": ["train_1"],
                                  "val.json": ["val_1"]}))

    entry = imports_router.IMPORT_INSPECTIONS[body["token"]]
    assert entry["format"] == "coco"
    assert entry["coco_candidates"] == frozenset({"train.json", "val.json"})
    # The retention budget still reads the archive size, unchanged.
    assert entry["bytes"] == os.path.getsize(entry["path"])


# ---------------------------------------------------------------------------
# acceptance 2: without ``coco_files`` nothing changes
# ---------------------------------------------------------------------------
def test_commit_without_coco_files_keeps_the_heuristic(client):
    project_id = _mk_project()
    payload = _dataset_zip({
        "train.json": ["train_1"],
        # A variant of train (name marker): the heuristic skips it.
        "train_old.json": ["train_1"],
        "val.json": ["val_1"],
    })

    body = _inspect(client, project_id, payload)
    assert sorted(body["files"]["selected"]) == ["train.json", "val.json"]
    assert body["files"]["skipped"] == ["train_old.json"]

    committed = _commit(client, project_id, body["token"])  # no key at all

    assert committed.status_code == 200, committed.text
    result = committed.json()
    assert result["coco_files_selected"] == ["train.json", "val.json"]
    assert result["coco_files_skipped"] == ["train_old.json"]
    assert result["coco_files_used"] == ["train.json", "val.json"]
    assert result["added_annotations"] == 2
    # The heuristic path still imports every extracted photo, as before.
    assert _image_names(project_id) == ["train_1.jpg", "val_1.jpg"]

    # An explicit ``null`` is the same request.
    _reset_limiter()
    other_id = _mk_project()
    second = _inspect(client, other_id, payload)
    null_body = _commit(client, other_id, second["token"], None)
    assert null_body.status_code == 200, null_body.text
    assert null_body.json()["coco_files_selected"] == ["train.json", "val.json"]
    assert null_body.json()["coco_files_used"] == ["train.json", "val.json"]


# ---------------------------------------------------------------------------
# acceptance 3: a name outside the candidate set is refused, exactly once
# ---------------------------------------------------------------------------
@pytest.mark.parametrize("bad", [
    "../evil.json",
    "/etc/passwd",
    "train.json/../../x",
    "nope.json",
    [1],
    ["train.json", 1],
], ids=["parent-escape", "absolute", "mixed-escape", "unknown",
        "non-string", "one-junk"])
def test_a_name_outside_the_candidate_set_is_refused_once(client, bad):
    project_id = _mk_project()
    body = _inspect(client, project_id,
                    _dataset_zip({"train.json": ["train_1"],
                                  "val.json": ["val_1"]}))
    zip_path = imports_router.IMPORT_INSPECTIONS[body["token"]]["path"]

    refused = _commit(client, project_id, body["token"], bad)

    assert refused.status_code == 400, refused.text
    assert refused.json()["detail"]["key"] == "error.importCocoFileInvalid"
    # No import ran, and the archive did not outlive the refusal.
    assert _image_names(project_id) == []
    assert _annotation_count(project_id) == 0
    assert not os.path.exists(zip_path)
    assert body["token"] not in imports_router.IMPORT_INSPECTIONS

    # The refusal spent the upload: a valid retry on the same token is a 404.
    again = _commit(client, project_id, body["token"], ["train.json"])
    assert again.status_code == 404, again.text
    assert again.json()["detail"]["key"] == "error.importInspectInvalid"


# ---------------------------------------------------------------------------
# acceptance 4: a present but empty array
# ---------------------------------------------------------------------------
def test_an_empty_selection_is_refused(client):
    project_id = _mk_project()
    body = _inspect(client, project_id,
                    _dataset_zip({"train.json": ["train_1"]}))

    refused = _commit(client, project_id, body["token"], [])

    assert refused.status_code == 400, refused.text
    assert refused.json()["detail"]["key"] == "error.importCocoFileEmpty"
    assert _image_names(project_id) == []
    assert body["token"] not in imports_router.IMPORT_INSPECTIONS


def test_the_service_refuses_an_empty_selection_without_the_router(tmp_path):
    """The backstop fails closed too, not just the endpoint.

    The router refuses ``[]`` with ``error.importCocoFileEmpty``. Called
    directly, the service used to accept it: the image narrowing kept no frame
    and the COCO parse then took the ``src`` fallback, parsing and reporting the
    archive's first payload — ``aaa_train.json`` here, a file the caller never
    named (security audit 1, P2). The same refusal must come from this layer.
    """
    from fastapi import HTTPException

    project_id = _mk_project()
    archive = tmp_path / "dataset.zip"
    archive.write_bytes(_dataset_zip({
        # ``aaa_*`` sorts first: it is the payload the old fallback imported.
        "aaa_train.json": ["train_1"],
        "zzz_val.json": ["val_1"],
    }))

    db = _session()
    try:
        with pytest.raises(HTTPException) as refused:
            zis._process_dataset_zip(str(archive), project_id, db, coco_files=[])
    finally:
        db.close()

    assert refused.value.status_code == 400
    assert refused.value.detail["key"] == "error.importCocoFileEmpty"
    # Nothing was parsed or written, and no scratch tree was left behind.
    assert _image_names(project_id) == []
    assert _annotation_count(project_id) == 0


def test_a_one_shot_iterable_selects_like_the_equivalent_list(tmp_path):
    """A generator argument must mean the list it yields, not an empty one.

    The empty check and the membership loop are two passes over ``coco_files``;
    a one-shot iterable survived the check, was exhausted by the loop, and the
    second pass built no selection — so the COCO parse took the ``src`` fallback
    and imported ``aaa_train.json``, a file the caller never named (security
    audit 2, P2). The argument is materialised once at the branch entry.
    """
    from fastapi import HTTPException

    project_id = _mk_project()
    archive = tmp_path / "dataset.zip"
    archive.write_bytes(_dataset_zip({
        "aaa_train.json": ["train_1"],
        "zzz_val.json": ["val_1"],
    }))

    db = _session()
    try:
        result = zis._process_dataset_zip(
            str(archive), project_id, db,
            coco_files=(name for name in ["zzz_val.json"]))

        # The same answer the equivalent list gives — the named split only.
        assert result["coco_files_selected"] == ["zzz_val.json"]
        assert result["coco_files_used"] == ["zzz_val.json"]
        assert result["coco_files_skipped"] == ["aaa_train.json"]
        assert result["imported_images"] == 1
        assert result["unmatched_count"] == 0
        assert _image_names(project_id) == ["val_1.jpg"]
        assert _annotation_count(project_id) == 1

        # An empty generator is still an explicit empty selection, so it is
        # refused as such rather than falling through to a payload.
        empty_project_id = _mk_project()
        with pytest.raises(HTTPException) as refused:
            zis._process_dataset_zip(
                str(archive), empty_project_id, db,
                coco_files=(name for name in ()))
    finally:
        db.close()

    assert refused.value.status_code == 400
    assert refused.value.detail["key"] == "error.importCocoFileEmpty"
    assert _image_names(empty_project_id) == []


# ---------------------------------------------------------------------------
# acceptance 5: a payload the scan refused is not a candidate
# ---------------------------------------------------------------------------
def test_a_json_over_the_scan_cap_is_not_a_candidate(client, monkeypatch):
    project_id = _mk_project()
    big = json.loads(_split_coco(["big_1"]).decode("utf-8"))
    # Padding pushes the payload over the cap without changing its shape; the
    # scan refuses to decode it, so it can never be offered or selected.
    big["padding"] = "x" * 4096
    payload = _dataset_zip(
        {"small.json": ["small_1"]},
        extra={"big.json": json.dumps(big).encode("utf-8")})
    monkeypatch.setattr(zis, "MAX_COCO_JSON_BYTES", 2048)

    body = _inspect(client, project_id, payload)

    assert body["format"] == "coco"
    assert body["files"]["selected"] == ["small.json"]
    assert imports_router.IMPORT_INSPECTIONS[body["token"]][
        "coco_candidates"] == frozenset({"small.json"})

    refused = _commit(client, project_id, body["token"], ["big.json"])

    # A 400 with the selection error, not a 500 from the import.
    assert refused.status_code == 400, refused.text
    assert refused.json()["detail"]["key"] == "error.importCocoFileInvalid"


# ---------------------------------------------------------------------------
# acceptance 6: ``coco_files`` needs a COCO archive
# ---------------------------------------------------------------------------
def test_coco_files_on_a_yolo_archive_is_refused(client):
    project_id = _mk_project()
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("images/f1.jpg", _jpeg(seed=7))
        archive.writestr("labels/f1.txt", "0 0.5 0.5 0.4 0.4\n")
        archive.writestr("data.yaml", "names: ['pig']\n")

    body = _inspect(client, project_id, buffer.getvalue())
    assert body["format"] == "yolo"
    assert imports_router.IMPORT_INSPECTIONS[body["token"]][
        "coco_candidates"] == frozenset()

    refused = _commit(client, project_id, body["token"], ["labels/f1.txt"])

    assert refused.status_code == 400, refused.text
    assert refused.json()["detail"]["key"] == "error.importCocoFileInvalid"
    assert _image_names(project_id) == []


def test_coco_files_on_a_full_backup_is_refused(client):
    """A restore is not a dataset import, and it has no candidate set."""
    project_id = _mk_project()
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("manifest.json", json.dumps(
            {"format": "datasetbuilder_full_backup", "version": 1}))

    body = _inspect(client, project_id, buffer.getvalue())
    assert body["format"] == "full_backup"

    refused = _commit(client, project_id, body["token"], ["manifest.json"])

    assert refused.status_code == 400, refused.text
    assert refused.json()["detail"]["key"] == "error.importCocoFileInvalid"
    assert body["token"] not in imports_router.IMPORT_INSPECTIONS
