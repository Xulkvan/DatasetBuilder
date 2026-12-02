"""Explicit, confirmed removal of keypoints outside the live schema — plan §7.4.

ADR-0022 D6 keeps a row whose point name left the schema: the data is intact,
it is just invisible to the canvas, training and export. §7.4 adds the one
action that removes exactly those rows, so this module pins the filter and the
gate:

* the count and the delete share :func:`services.keypoint_schema_service.
  _orphan_filter` — the test proves they agree instead of trusting it;
* nothing else moves: a live name survives, a trashed image keeps its rows, the
  same orphan name in another project is untouched;
* ``project.manage`` on both verbs, project scope from ``check_project_access``,
  CSRF from the existing middleware;
* an empty schema is a 400, never a table wipe.

Nothing calls the delete on its own: it is reachable through the ``DELETE``
route only, which is why every assertion below talks HTTP.
"""
from __future__ import annotations

import importlib
import hashlib
import json
import uuid
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from app import SessionLocal, Project, ImageModel, Annotation, Keypoint
from models import ProjectKeypointSchema
from services import keypoint_schema_service as kss


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
def _mk_project() -> int:
    db = SessionLocal()
    try:
        project = Project(name=f"kps_orphans_{uuid.uuid4().hex[:8]}",
                          created_at=datetime.utcnow(), is_deleted=False,
                          object_class="pig", object_class_source="list")
        db.add(project)
        db.commit()
        db.refresh(project)
        return int(project.id)
    finally:
        db.close()


def _write_schema(project_id: int, *names: str) -> None:
    """Store ``names`` as the project's custom schema (the live points)."""
    db = SessionLocal()
    try:
        payload = kss.dump_schema_doc(
            [{"name": name, "label_ru": name, "label_en": name, "parent": None}
             for name in names], [])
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


def _corrupt_schema(project_id: int, raw: str) -> None:
    """Store ``raw`` verbatim as the schema document (a damaged row)."""
    db = SessionLocal()
    try:
        row = (db.query(ProjectKeypointSchema)
                 .filter(ProjectKeypointSchema.project_id == project_id).first())
        if row is None:
            db.add(ProjectKeypointSchema(project_id=project_id, schema_json=raw))
        else:
            row.schema_json = raw
        db.commit()
    finally:
        db.close()


def _mk_image(project_id: int, *, is_deleted: bool = False) -> int:
    db = SessionLocal()
    try:
        image = ImageModel(project_id=project_id,
                           filename=f"{uuid.uuid4().hex}.jpg", path="",
                           width=640, height=640, is_deleted=is_deleted)
        db.add(image)
        db.commit()
        db.refresh(image)
        return int(image.id)
    finally:
        db.close()


def _mk_annotation(image_id: int) -> int:
    db = SessionLocal()
    try:
        annotation = Annotation(image_id=image_id, x=0.1, y=0.1, w=0.5, h=0.5,
                                label="pig")
        db.add(annotation)
        db.commit()
        db.refresh(annotation)
        return int(annotation.id)
    finally:
        db.close()


def _mk_keypoints(annotation_id: int, *names: str) -> None:
    db = SessionLocal()
    try:
        for index, name in enumerate(names):
            db.add(Keypoint(annotation_id=annotation_id, name=name,
                            x=0.1 + index * 0.01, y=0.2, visibility=1.0))
        db.commit()
    finally:
        db.close()


def _names_of(annotation_id: int) -> list[str]:
    db = SessionLocal()
    try:
        rows = (db.query(Keypoint.name)
                  .filter(Keypoint.annotation_id == annotation_id)
                  .order_by(Keypoint.name).all())
        return [str(row[0]) for row in rows]
    finally:
        db.close()


def _count_rows(annotation_id: int) -> int:
    db = SessionLocal()
    try:
        return int(db.query(Keypoint)
                     .filter(Keypoint.annotation_id == annotation_id).count())
    finally:
        db.close()


@pytest.fixture
def client():
    from app import app as fastapi_app
    return TestClient(fastapi_app)


def _orphans_url(project_id: int) -> str:
    return f"/api/projects/{project_id}/keypoint_schema/orphans"


# ---------------------------------------------------------------------------
# Bullet 1 — GET: schema nose/neck, rows nose/neck/old_tail -> 1, old_tail
# ---------------------------------------------------------------------------
def test_get_reports_only_the_rows_outside_the_live_schema(client):
    project_id = _mk_project()
    _write_schema(project_id, "nose", "neck")
    annotation = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(annotation, "nose", "neck", "old_tail")

    response = client.get(_orphans_url(project_id))

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["project_id"] == project_id
    assert body["count"] == 1
    assert body["names"] == [{"name": "old_tail", "count": 1}]


def test_get_never_counts_a_trashed_image(client):
    project_id = _mk_project()
    _write_schema(project_id, "nose", "neck")
    _mk_keypoints(_mk_annotation(_mk_image(project_id, is_deleted=True)),
                  "old_tail")

    response = client.get(_orphans_url(project_id))

    assert response.status_code == 200, response.text
    assert response.json()["count"] == 0
    assert response.json()["names"] == []


def test_names_are_sorted_by_count_then_name_and_capped(client):
    project_id = _mk_project()
    _write_schema(project_id, "nose")
    live = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(live, "nose", "old_tail")
    # Counts: old_tail 3, ears 2, tail 2 -> count desc, then name asc.
    for _ in range(2):
        _mk_keypoints(_mk_annotation(_mk_image(project_id)), "old_tail")
    for _ in range(2):
        _mk_keypoints(_mk_annotation(_mk_image(project_id)), "tail")
        _mk_keypoints(_mk_annotation(_mk_image(project_id)), "ears")

    response = client.get(_orphans_url(project_id))

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["count"] == 7
    assert [item["name"] for item in body["names"]] == [
        "old_tail", "ears", "tail"]
    assert {item["name"]: item["count"] for item in body["names"]} == {
        "old_tail": 3, "ears": 2, "tail": 2}
    assert len(body["names"]) <= kss.ORPHAN_NAMES_LIMIT


def test_more_than_the_batch_are_deleted_and_the_list_stays_a_summary(client):
    project_id = _mk_project()
    _write_schema(project_id, "nose")
    annotation = _mk_annotation(_mk_image(project_id))
    total = kss.ORPHAN_DELETE_BATCH + 5
    _mk_keypoints(annotation, *[f"old_{index:04d}" for index in range(total)])

    summary = client.get(_orphans_url(project_id)).json()
    deleted = client.delete(_orphans_url(project_id)).json()

    assert summary["count"] == total
    assert len(summary["names"]) == kss.ORPHAN_NAMES_LIMIT  # summary, not truth
    assert deleted["deleted"] == total
    assert deleted["remaining"] == 0
    assert _count_rows(annotation) == 0


# ---------------------------------------------------------------------------
# Bullet 2 — DELETE: exactly old_tail goes, a shared annotation keeps two
# ---------------------------------------------------------------------------
def test_delete_removes_only_the_orphan_rows_and_is_idempotent(client):
    project_id = _mk_project()
    _write_schema(project_id, "nose", "neck")
    annotation = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(annotation, "nose", "neck", "old_tail")

    response = client.delete(_orphans_url(project_id))

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["project_id"] == project_id
    assert body["deleted"] == 1
    assert body["names"] == [{"name": "old_tail", "count": 1}]
    assert body["remaining"] == 0
    assert _names_of(annotation) == ["neck", "nose"]

    again = client.delete(_orphans_url(project_id))
    assert again.status_code == 200, again.text
    assert again.json()["deleted"] == 0
    assert again.json()["remaining"] == 0
    assert _names_of(annotation) == ["neck", "nose"]


def test_delete_keeps_the_annotation_and_its_box(client):
    project_id = _mk_project()
    _write_schema(project_id, "nose")
    annotation = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(annotation, "nose", "old_tail")

    client.delete(_orphans_url(project_id))

    db = SessionLocal()
    try:
        row = db.query(Annotation).filter(Annotation.id == annotation).first()
        assert row is not None
        assert (row.x, row.y, row.w, row.h) == (0.1, 0.1, 0.5, 0.5)
        assert row.label == "pig"
    finally:
        db.close()


# ---------------------------------------------------------------------------
# Bullet 3 — another project's row with the same orphan name is untouched
# ---------------------------------------------------------------------------
def test_the_same_orphan_name_in_another_project_is_untouched(client):
    project_a = _mk_project()
    project_b = _mk_project()
    _write_schema(project_a, "nose", "neck")
    _write_schema(project_b, "nose", "neck")
    annotation_a = _mk_annotation(_mk_image(project_a))
    annotation_b = _mk_annotation(_mk_image(project_b))
    _mk_keypoints(annotation_a, "nose", "old_tail")
    _mk_keypoints(annotation_b, "nose", "old_tail")

    assert client.get(_orphans_url(project_b)).json()["count"] == 1
    deleted = client.delete(_orphans_url(project_a)).json()

    assert deleted["deleted"] == 1
    assert _names_of(annotation_b) == ["nose", "old_tail"]
    assert client.get(_orphans_url(project_b)).json()["count"] == 1


# ---------------------------------------------------------------------------
# Bullet 4 — a trashed image keeps its rows, and count == deleted
# ---------------------------------------------------------------------------
def test_a_trashed_image_keeps_its_rows_and_is_not_counted(client):
    project_id = _mk_project()
    _write_schema(project_id, "nose", "neck")
    live = _mk_annotation(_mk_image(project_id))
    trashed = _mk_annotation(_mk_image(project_id, is_deleted=True))
    _mk_keypoints(live, "nose", "old_tail")
    _mk_keypoints(trashed, "old_tail")

    summary = client.get(_orphans_url(project_id)).json()
    deleted = client.delete(_orphans_url(project_id)).json()

    assert summary["count"] == 1
    assert deleted["deleted"] == summary["count"]  # count == deleted
    assert _names_of(live) == ["nose"]
    assert _names_of(trashed) == ["old_tail"]
    assert client.get(_orphans_url(project_id)).json()["count"] == 0


# ---------------------------------------------------------------------------
# The guard: no point in effect must never become "delete everything"
# ---------------------------------------------------------------------------
def test_an_empty_schema_is_a_400_and_deletes_nothing(client, monkeypatch):
    project_id = _mk_project()
    _write_schema(project_id, "nose")
    annotation = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(annotation, "nose", "old_tail")
    # ``get_keypoint_schema_for_project`` falls back to the default 17, so this
    # state is unreachable through the API; the guard is tested directly.
    monkeypatch.setattr(kss, "schema_names_for_delete", lambda db, pid: [])

    response = client.delete(_orphans_url(project_id))

    assert response.status_code == 400, response.text
    detail = response.json()["detail"]
    assert detail["key"] == "error.schemaEmpty"
    assert detail["fallback"]
    assert _count_rows(annotation) == 2


def test_the_service_refuses_an_empty_schema(monkeypatch):
    project_id = _mk_project()
    monkeypatch.setattr(kss, "schema_names_for_delete", lambda db, pid: [])

    db = SessionLocal()
    try:
        with pytest.raises(ValueError):
            kss.delete_orphan_keypoints(db, project_id)
    finally:
        db.close()


# ---------------------------------------------------------------------------
# Security round 1, P2-1: a damaged row must never become the default 17
# ---------------------------------------------------------------------------
def test_an_unreadable_schema_row_is_a_400_and_deletes_nothing(client):
    """The read path falls back to the default 17; the delete must not.

    ``config.get_keypoint_schema_for_project`` catches every error and answers
    with the default 17, so a truncated ``schema_json`` used to make every
    custom point an orphan and the cleanup deleted all of them (security audit
    round 1, P2-1). The delete reads the column itself and refuses instead.
    """
    project_id = _mk_project()
    _corrupt_schema(project_id, '{"schema_list": [{"name": "no')
    annotation = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(annotation, "snout", "left_ear", "right_ear", "tail_root")

    response = client.delete(_orphans_url(project_id))

    assert response.status_code == 400, response.text
    detail = response.json()["detail"]
    assert detail["key"] == "error.schemaUnreadable"
    assert detail["fallback"]
    assert _names_of(annotation) == [
        "left_ear", "right_ear", "snout", "tail_root"]


def test_a_row_without_points_is_unreadable_and_not_the_default_schema(client):
    """A row that parses to an empty ``schema_list`` is damage, not "no schema"."""
    project_id = _mk_project()
    _corrupt_schema(project_id, '{"schema_list": []}')
    annotation = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(annotation, "nose", "old_tail")

    response = client.delete(_orphans_url(project_id))

    assert response.status_code == 400, response.text
    assert response.json()["detail"]["key"] == "error.schemaUnreadable"
    assert _count_rows(annotation) == 2


def test_a_project_without_a_schema_row_still_uses_the_default_17(client):
    """No row is a real state: the default 17 is the schema in effect."""
    project_id = _mk_project()
    annotation = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(annotation, "nose", "old_tail")

    response = client.delete(_orphans_url(project_id))

    assert response.status_code == 200, response.text
    assert response.json()["deleted"] == 1
    assert _names_of(annotation) == ["nose"]


# ---------------------------------------------------------------------------
# Security round 2, P2: the keep-set is one snapshot; a schema change mid-request
# must never widen the delete past what the owner confirmed
# ---------------------------------------------------------------------------
def test_the_keep_set_is_one_snapshot_and_a_later_read_cannot_change_it(
        client, monkeypatch):
    """The live schema is read once, and only once, for the whole delete.

    Round 1 re-read the schema per batch so a re-admitted name survived; round 2
    showed that a re-read can only *narrow* the keep-set, and so widened the
    delete: a schema reset or a name removal mid-request deleted rows that were
    inside the schema the owner confirmed. The safe direction is a single
    snapshot, which can only under-delete. The accepted price is pinned here: a
    name a concurrent ``PUT`` re-admits after the snapshot is still removed by
    this run (the save succeeds, the rows above it are already gone).
    """
    project_id = _mk_project()
    _write_schema(project_id, "nose")
    annotation = _mk_annotation(_mk_image(project_id))
    total = kss.ORPHAN_DELETE_BATCH + 10
    _mk_keypoints(annotation,
                  "nose", *[f"old_{index:04d}" for index in range(total)])
    re_admitted = f"old_{total - 1:04d}"

    real = kss.schema_names_for_delete
    reads = {"n": 0}

    def _changing_names(db, pid):
        reads["n"] += 1
        names = real(db, pid)
        return names if reads["n"] == 1 else names + [re_admitted]

    monkeypatch.setattr(kss, "schema_names_for_delete", _changing_names)

    body = client.delete(_orphans_url(project_id)).json()

    assert reads["n"] == 1, "the keep-set is one snapshot, not a per-batch read"
    assert body["deleted"] == total
    assert body["remaining"] == 0
    assert _names_of(annotation) == ["nose"]


def test_a_schema_reset_mid_request_deletes_only_the_confirmed_orphan(
        client, monkeypatch):
    """Security round-2 fixture, reproduced in reverse.

    Schema ``snout/left_ear/right_ear/tail_root`` with a row for each plus
    ``old_tail``: ``GET`` confirms 1. While the delete sits between its only
    schema snapshot and its first batch, a real second session resets the
    schema (removes the custom row, so the default 17 applies). The round-1
    per-batch re-read saw the reset and deleted all five rows for a confirmed
    count of 1; the single snapshot must keep the four custom rows.
    """
    project_id = _mk_project()
    _write_schema(project_id, "snout", "left_ear", "right_ear", "tail_root")
    annotation = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(annotation, "snout", "left_ear", "right_ear", "tail_root",
                  "old_tail")

    confirmed = client.get(_orphans_url(project_id)).json()
    assert confirmed["count"] == 1

    real = kss.schema_names_for_delete

    def _reset_after_snapshot(db, pid):
        snapshot = real(db, pid)
        # A real second session resets the schema (the ``DELETE .../keypoint_
        # schema`` route deletes this row) after the snapshot was taken.
        other = SessionLocal()
        try:
            (other.query(ProjectKeypointSchema)
                  .filter(ProjectKeypointSchema.project_id == pid)
                  .delete(synchronize_session=False))
            other.commit()
        finally:
            other.close()
        return snapshot

    monkeypatch.setattr(kss, "schema_names_for_delete", _reset_after_snapshot)

    body = client.delete(_orphans_url(project_id)).json()

    assert body["deleted"] == 1, "a reset must not widen the confirmed count"
    assert body["remaining"] == 0
    assert _names_of(annotation) == [
        "left_ear", "right_ear", "snout", "tail_root"]


def test_a_name_removal_mid_request_does_not_orphan_the_removed_name(
        client, monkeypatch):
    """Mirror of the reset case: a PUT removing a name must not delete its rows.

    Schema ``nose/neck``; more orphans than one batch plus a ``neck`` row after
    them (the batch a per-batch re-read would have swept with the narrower
    schema). A second session commits a ``PUT`` to ``["nose"]`` mid-request; the
    row of the removed name was in the confirmed schema and must survive.
    """
    project_id = _mk_project()
    _write_schema(project_id, "nose", "neck")
    annotation = _mk_annotation(_mk_image(project_id))
    total = kss.ORPHAN_DELETE_BATCH + 3
    _mk_keypoints(annotation, "nose",
                  *[f"old_{index:04d}" for index in range(total)], "neck")

    confirmed = client.get(_orphans_url(project_id)).json()
    assert confirmed["count"] == total

    real = kss.schema_names_for_delete

    def _remove_name_after_snapshot(db, pid):
        snapshot = real(db, pid)
        # A real second session commits a schema PUT that drops ``neck``.
        _write_schema(pid, "nose")
        return snapshot

    monkeypatch.setattr(kss, "schema_names_for_delete",
                        _remove_name_after_snapshot)

    body = client.delete(_orphans_url(project_id)).json()

    assert body["deleted"] == total, "the removed name is not a late orphan"
    assert body["remaining"] == 0
    assert _names_of(annotation) == ["neck", "nose"]


# ---------------------------------------------------------------------------
# Release 16.1.0, hardening A: the delete is bound to the count the owner saw
# ---------------------------------------------------------------------------
def _reset_schema(project_id: int) -> None:
    """Remove the project's schema row in a second session (what the reset route
    commits), so the default 17 is the schema in effect afterwards."""
    db = SessionLocal()
    try:
        (db.query(ProjectKeypointSchema)
           .filter(ProjectKeypointSchema.project_id == project_id)
           .delete(synchronize_session=False))
        db.commit()
    finally:
        db.close()


def _delete_with_body(client, project_id: int, **kwargs):
    """``TestClient.delete`` forwards no body; ``request`` does, and the new
    contract puts an optional ``{"expected_fingerprint", "expected_count"}`` on
    the DELETE."""
    return client.request("DELETE", _orphans_url(project_id), **kwargs)


def test_a_matching_expected_count_deletes_and_reads_the_schema_once(client,
                                                                     monkeypatch):
    """The confirmed number and the snapshot agree -> the delete goes ahead.

    Bullet 4 rides along: the guard compares against the one snapshot, it does
    not read the schema a second time.
    """
    project_id = _mk_project()
    _write_schema(project_id, "nose", "neck")
    annotation = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(annotation, "nose", "neck", "old_tail")

    real = kss.schema_names_for_delete
    reads = {"n": 0}

    def _counting_names(db, pid):
        reads["n"] += 1
        return real(db, pid)

    monkeypatch.setattr(kss, "schema_names_for_delete", _counting_names)

    confirmed = client.get(_orphans_url(project_id)).json()
    # The GET is a separate request with its own session; the DELETE below is
    # the only request whose reads are counted.
    reads["n"] = 0
    response = _delete_with_body(client, project_id,
                                 json={"expected_count": confirmed["count"]})

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["project_id"] == project_id
    assert body["deleted"] == 1
    assert body["names"] == [{"name": "old_tail", "count": 1}]
    assert body["remaining"] == 0
    assert reads["n"] == 1, "the guard must use the one snapshot"
    assert _names_of(annotation) == ["neck", "nose"]


def test_a_schema_reset_between_the_preview_and_the_delete_is_a_409(client):
    """The reproduced defect: the preview said 1, the delete would remove 5.

    A real second session resets the schema (the reset route deletes the row, so
    the default 17 applies) after the panel read ``count: 1`` and before the
    owner's confirmed request arrives. The confirmed count is compared with this
    request's own snapshot, so the five rows stay.
    """
    project_id = _mk_project()
    _write_schema(project_id, "snout", "left_ear", "right_ear", "tail_root")
    annotation = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(annotation, "snout", "left_ear", "right_ear", "tail_root",
                  "old_tail")

    confirmed = client.get(_orphans_url(project_id)).json()
    assert confirmed["count"] == 1
    _reset_schema(project_id)

    response = _delete_with_body(client, project_id,
                                 json={"expected_count": confirmed["count"]})

    assert response.status_code == 409, response.text
    detail = response.json()["detail"]
    assert detail["key"] == "error.schemaChanged"
    assert detail["fallback"]
    assert detail["expected"] == 1
    assert detail["count"] == 5
    assert "deleted" not in response.json()
    assert _names_of(annotation) == [
        "left_ear", "old_tail", "right_ear", "snout", "tail_root"]


def test_a_re_admitted_name_between_the_preview_and_the_delete_is_a_409(client):
    """The guard is not one-sided: fewer orphans than confirmed is a conflict.

    Schema ``nose/neck`` with ``old_tail`` -> preview 1. A second session saves a
    schema that re-admits ``old_tail`` before the confirmed request, so this
    snapshot would delete 0. Deleting less than confirmed is not what the owner
    agreed to either; the panel re-previews on the next click.
    """
    project_id = _mk_project()
    _write_schema(project_id, "nose", "neck")
    annotation = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(annotation, "nose", "neck", "old_tail")

    confirmed = client.get(_orphans_url(project_id)).json()
    assert confirmed["count"] == 1
    _write_schema(project_id, "nose", "neck", "old_tail")

    response = _delete_with_body(client, project_id,
                                 json={"expected_count": confirmed["count"]})

    assert response.status_code == 409, response.text
    detail = response.json()["detail"]
    assert detail["key"] == "error.schemaChanged"
    assert detail["expected"] == 1
    assert detail["count"] == 0
    assert _names_of(annotation) == ["neck", "nose", "old_tail"]


# ---------------------------------------------------------------------------
# The set fingerprint: a swap of equal cardinality is a conflict too
# ---------------------------------------------------------------------------
def _swap_orphan_set(project_id: int) -> None:
    """The reproduced attack: the schema now adopts ``old_tail`` and drops
    ``tail_root``, so the orphan set changes while the count stays 1."""
    _write_schema(project_id, "snout", "left_ear", "right_ear", "old_tail")


def test_the_preview_returns_a_stable_set_fingerprint(client):
    """``GET`` returns a digest of the orphan ``(name, count)`` set, not a guess.

    It is a 64-char lowercase SHA-256, identical across two reads of the same
    rows, and it changes as soon as the set does.
    """
    project_id = _mk_project()
    _write_schema(project_id, "nose", "neck")
    annotation = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(annotation, "nose", "neck", "old_tail")

    first = client.get(_orphans_url(project_id)).json()
    second = client.get(_orphans_url(project_id)).json()

    fingerprint = first["fingerprint"]
    assert isinstance(fingerprint, str)
    assert len(fingerprint) == 64
    assert fingerprint == fingerprint.lower()
    assert all(ch in "0123456789abcdef" for ch in fingerprint)
    assert second["fingerprint"] == fingerprint, "same set, same digest"
    assert first["count"] == second["count"] == 1

    _mk_keypoints(annotation, "stray_ear")

    grown = client.get(_orphans_url(project_id)).json()
    assert grown["count"] == 2
    assert grown["fingerprint"] != fingerprint, "a new group changes the set"


def test_a_set_swap_with_the_same_count_is_a_409_when_the_fingerprint_is_sent(
        client):
    """The reproduced P2: preview said ``old_tail``, the swap made it
    ``tail_root``, both times 1.

    A count-only guard passes and deletes the group the dialog never named, so
    the shipped client sends the fingerprint: a different set is a conflict and
    *neither* group is touched.
    """
    project_id = _mk_project()
    _write_schema(project_id, "snout", "left_ear", "right_ear", "tail_root")
    annotation = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(annotation, "snout", "left_ear", "right_ear", "tail_root",
                  "old_tail")

    confirmed = client.get(_orphans_url(project_id)).json()
    assert confirmed["count"] == 1
    assert [row["name"] for row in confirmed["names"]] == ["old_tail"]

    _swap_orphan_set(project_id)
    swapped = client.get(_orphans_url(project_id)).json()
    assert swapped["count"] == confirmed["count"] == 1, "the count alone cannot see it"
    assert [row["name"] for row in swapped["names"]] == ["tail_root"]
    assert swapped["fingerprint"] != confirmed["fingerprint"]

    response = _delete_with_body(
        client, project_id,
        json={"expected_count": confirmed["count"],
              "expected_fingerprint": confirmed["fingerprint"]})

    assert response.status_code == 409, response.text
    detail = response.json()["detail"]
    assert detail["key"] == "error.schemaChanged"
    assert detail["expected"] == 1
    assert detail["count"] == 1
    assert "deleted" not in response.json()
    assert _names_of(annotation) == [
        "left_ear", "old_tail", "right_ear", "snout", "tail_root"]


def test_a_count_only_delete_still_cannot_see_a_set_swap(client):
    """The documented one-release compatibility path, pinned so the next release
    remembers to remove it: a client that sends only the count keeps the old
    comparison and deletes the swapped group. The shipped panel never does."""
    project_id = _mk_project()
    _write_schema(project_id, "snout", "left_ear", "right_ear", "tail_root")
    annotation = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(annotation, "snout", "left_ear", "right_ear", "tail_root",
                  "old_tail")

    confirmed = client.get(_orphans_url(project_id)).json()
    _swap_orphan_set(project_id)

    response = _delete_with_body(client, project_id,
                                 json={"expected_count": confirmed["count"]})

    assert response.status_code == 200, response.text
    assert response.json()["deleted"] == 1
    assert response.json()["names"] == [{"name": "tail_root", "count": 1}]
    assert _names_of(annotation) == [
        "left_ear", "old_tail", "right_ear", "snout"]


def test_a_matching_fingerprint_deletes_the_confirmed_set(client):
    """Both values, unchanged set: the delete proceeds and reports the group."""
    project_id = _mk_project()
    _write_schema(project_id, "nose", "neck")
    annotation = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(annotation, "nose", "neck", "old_tail")

    confirmed = client.get(_orphans_url(project_id)).json()
    response = _delete_with_body(
        client, project_id,
        json={"expected_count": confirmed["count"],
              "expected_fingerprint": confirmed["fingerprint"]})

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["deleted"] == 1
    assert body["names"] == [{"name": "old_tail", "count": 1}]
    assert body["remaining"] == 0
    assert _names_of(annotation) == ["neck", "nose"]


def test_the_fingerprint_decides_when_both_values_are_sent(client):
    """The owner's rule: with both sent, the digest wins over the count.

    The fingerprint covers every ``(name, count)`` group, so it already fixes the
    total; a count that disagrees with it is not a conflict about the set. Upper
    case hex is accepted (it is the same digest)."""
    project_id = _mk_project()
    _write_schema(project_id, "nose", "neck")
    annotation = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(annotation, "nose", "neck", "old_tail")

    confirmed = client.get(_orphans_url(project_id)).json()
    response = _delete_with_body(
        client, project_id,
        json={"expected_count": 99,
              "expected_fingerprint": confirmed["fingerprint"].upper()})

    assert response.status_code == 200, response.text
    assert response.json()["deleted"] == 1
    assert _names_of(annotation) == ["neck", "nose"]


def test_a_fingerprint_only_mismatch_is_a_409_with_a_null_expected(client):
    """A client that confirms the set alone gets the conflict too; there is no
    count to echo, so ``expected`` is ``null`` and ``count`` is the fresh one."""
    project_id = _mk_project()
    _write_schema(project_id, "snout", "left_ear", "right_ear", "tail_root")
    annotation = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(annotation, "snout", "left_ear", "right_ear", "tail_root",
                  "old_tail")

    confirmed = client.get(_orphans_url(project_id)).json()
    _swap_orphan_set(project_id)

    response = _delete_with_body(
        client, project_id,
        json={"expected_fingerprint": confirmed["fingerprint"]})

    assert response.status_code == 409, response.text
    detail = response.json()["detail"]
    assert detail["key"] == "error.schemaChanged"
    assert detail["expected"] is None
    assert detail["count"] == 1
    assert "deleted" not in response.json()
    assert _names_of(annotation) == [
        "left_ear", "old_tail", "right_ear", "snout", "tail_root"]


@pytest.mark.parametrize("sent", [
    "",
    "abc",
    "a" * 63,
    "a" * 65,
    "z" * 64,
    "g1" * 32,
    1,
    1.5,
    True,
    ["a" * 64],
    {"fingerprint": "a" * 64},
])
def test_a_malformed_fingerprint_is_a_400_and_deletes_nothing(client, sent):
    """Only a 64-character hex digest can be a confirmed set. Everything else is
    ``400 error.schemaFingerprintInvalid``, refused before the service runs."""
    project_id = _mk_project()
    _write_schema(project_id, "nose")
    annotation = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(annotation, "nose", "old_tail")

    response = _delete_with_body(client, project_id,
                                 json={"expected_fingerprint": sent})

    assert response.status_code == 400, response.text
    detail = response.json()["detail"]
    assert detail["key"] == "error.schemaFingerprintInvalid"
    assert detail["fallback"]
    assert _names_of(annotation) == ["nose", "old_tail"]


def test_the_service_refuses_a_fingerprint_the_snapshot_does_not_match():
    """The service is the boundary, not the route (no HTTP here)."""
    project_id = _mk_project()
    _write_schema(project_id, "nose")
    row = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(row, "nose", "old_tail")

    db = SessionLocal()
    try:
        with pytest.raises(kss.SchemaChangedError) as raised:
            kss.delete_orphan_keypoints(db, project_id,
                                        expected_fingerprint="0" * 64)
    finally:
        db.close()

    assert raised.value.expected is None
    assert raised.value.count == 1
    assert _names_of(row) == ["nose", "old_tail"]


def test_a_reset_after_the_snapshot_still_deletes_only_the_confirmed_count(
        client, monkeypatch):
    """The guard does not weaken the single snapshot: a reset that lands after
    the snapshot leaves the snapshot's count unchanged, so the confirmed delete
    proceeds and still removes only the one confirmed row."""
    project_id = _mk_project()
    _write_schema(project_id, "snout", "left_ear", "right_ear", "tail_root")
    annotation = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(annotation, "snout", "left_ear", "right_ear", "tail_root",
                  "old_tail")

    confirmed = client.get(_orphans_url(project_id)).json()
    assert confirmed["count"] == 1

    real = kss.schema_names_for_delete

    def _reset_after_snapshot(db, pid):
        snapshot = real(db, pid)
        _reset_schema(pid)
        return snapshot

    monkeypatch.setattr(kss, "schema_names_for_delete", _reset_after_snapshot)

    response = _delete_with_body(client, project_id,
                                 json={"expected_count": confirmed["count"]})

    assert response.status_code == 200, response.text
    assert response.json()["deleted"] == 1
    assert _names_of(annotation) == [
        "left_ear", "right_ear", "snout", "tail_root"]


def test_a_delete_without_a_confirmed_count_keeps_the_old_behaviour(client):
    """Bullet 2: no promise, no guard — absent body, a ``null`` body, a null
    field and a body without the key all delete the snapshot's orphans. An older
    or simpler client must not be refused by the new contract."""
    project_id = _mk_project()
    _write_schema(project_id, "nose", "neck")
    annotation = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(annotation, "nose", "neck", "old_tail")

    response = client.delete(_orphans_url(project_id))

    assert response.status_code == 200, response.text
    assert response.json()["deleted"] == 1
    assert _names_of(annotation) == ["neck", "nose"]

    # Each unguarded shape is exercised on its own project so one delete cannot
    # hide the refusal of the next.
    def _project_with_one_orphan() -> tuple[int, int]:
        other = _mk_project()
        _write_schema(other, "nose")
        row = _mk_annotation(_mk_image(other))
        _mk_keypoints(row, "nose", "old_tail")
        return other, row

    other, row = _project_with_one_orphan()
    literal_null = _delete_with_body(client, other,
                                     content=b"null",
                                     headers={"Content-Type": "application/json"})
    assert literal_null.status_code == 200, literal_null.text
    assert literal_null.json()["deleted"] == 1
    assert _names_of(row) == ["nose"]

    for payload in ({"expected_count": None}, {}):
        other, row = _project_with_one_orphan()
        body = _delete_with_body(client, other, json=payload)
        assert body.status_code == 200, body.text
        assert body.json()["deleted"] == 1, payload
        assert _names_of(row) == ["nose"], payload


@pytest.mark.parametrize("sent", [-1, "1", 1.5, True])
def test_an_invalid_expected_count_is_a_400_and_deletes_nothing(client, sent,
                                                                 monkeypatch):
    """Bullet 3: a value that is not a non-negative whole number is malformed
    input (``400``), not a schema conflict, and it is refused before the service
    reads anything. ``True`` is the trap: ``bool`` is an ``int`` in Python, so
    without the explicit check it would authorise a confirmed count of one."""
    project_id = _mk_project()
    _write_schema(project_id, "nose")
    annotation = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(annotation, "nose", "old_tail")

    def _must_not_run(*args, **kwargs):  # pragma: no cover - the assertion fails
        raise AssertionError("a malformed count must not reach the delete")

    monkeypatch.setattr(kss, "delete_orphan_keypoints", _must_not_run)

    response = _delete_with_body(client, project_id,
                                 json={"expected_count": sent})

    assert response.status_code == 400, response.text
    detail = response.json()["detail"]
    assert detail["key"] == "error.schemaCountInvalid"
    assert detail["fallback"]
    assert _names_of(annotation) == ["nose", "old_tail"]


def test_a_body_that_is_not_an_object_is_refused_and_deletes_nothing(client):
    """FastAPI's request validation rejects a non-object body (422) before the
    handler, so no shape of body can bypass the guard. Pinned so a future
    loosening of the parameter type is noticed."""
    project_id = _mk_project()
    _write_schema(project_id, "nose")
    annotation = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(annotation, "nose", "old_tail")

    response = _delete_with_body(client, project_id,
                                 content=b"[1]",
                                 headers={"Content-Type": "application/json"})

    assert response.status_code == 422, response.text
    assert _names_of(annotation) == ["nose", "old_tail"]


def test_the_service_refuses_a_confirmed_count_the_snapshot_does_not_match():
    """The service is the boundary for the guard, not the route (no HTTP here)."""
    project_id = _mk_project()
    _write_schema(project_id, "nose")
    row = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(row, "nose", "old_tail")

    db = SessionLocal()
    try:
        with pytest.raises(kss.SchemaChangedError) as raised:
            kss.delete_orphan_keypoints(db, project_id, expected_count=0)
    finally:
        db.close()

    assert raised.value.expected == 0
    assert raised.value.count == 1
    assert _names_of(row) == ["nose", "old_tail"]


# ---------------------------------------------------------------------------
# Audit round 2, P2: GET and DELETE agree on a damaged schema row
# ---------------------------------------------------------------------------
def test_get_refuses_a_damaged_schema_row_like_the_delete_does(client):
    """The preview and the action must not disagree on a damaged row.

    ``GET`` used the default-17 fallback and offered a count while ``DELETE``
    answered 400, so the panel could open a confirm for a count the action then
    refused. Both now read the stored document through the same reader.
    """
    project_id = _mk_project()
    _corrupt_schema(project_id, '{"schema_list": [{"name": "no')
    annotation = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(annotation, "snout", "old_tail")

    response = client.get(_orphans_url(project_id))

    assert response.status_code == 400, response.text
    detail = response.json()["detail"]
    assert detail["key"] == "error.schemaUnreadable"
    assert detail["fallback"]
    assert _count_rows(annotation) == 2


def test_count_and_delete_share_one_definition_of_orphan():
    """The service's own pair agrees on a live project (no HTTP in between)."""
    project_id = _mk_project()
    _write_schema(project_id, "nose", "neck")
    mutation_image_id = _mk_image(project_id)
    _mk_keypoints(_mk_annotation(mutation_image_id), "nose", "neck", "old_tail")

    db = SessionLocal()
    try:
        breakdown = kss.orphan_breakdown(db, project_id)
        result = kss.delete_orphan_keypoints(db, project_id)
    finally:
        db.close()

    assert breakdown["count"] == result["deleted"] == 1
    assert result["remaining"] == 0


# ---------------------------------------------------------------------------
# Audit round 2, P2: the preview's count, names and digest are one read
# ---------------------------------------------------------------------------
def test_the_preview_count_and_fingerprint_describe_one_result_set(monkeypatch):
    """``count == sum(counts)`` and ``fingerprint == hash(sorted pairs)``.

    The preview used to read the count and the digest in separate statements, so
    a keypoint committed in between made ``GET`` print 30 001 while returning the
    digest of 30 002 rows; the ``DELETE`` that matched the digest then removed
    the late row as well (the auditor's 30 001 -> 30 002 repro). All three values
    now come from one aggregate, which this pins twice:

    * the three old readers are stubbed to a *different* set — the preview must
      not consult any of them;
    * the count and the digest still cover the rows the 100-name list cannot
      show, and the digest recomputed independently in the test is the returned
      one.
    """
    project_id = _mk_project()
    _write_schema(project_id, "nose")
    annotation = _mk_annotation(_mk_image(project_id))
    # 105 groups, one row each: more than the summary list the response shows.
    _mk_keypoints(annotation, "nose")
    _mk_keypoints(annotation, *[f"old_{index:03d}" for index in range(105)])

    monkeypatch.setattr(kss, "count_orphan_keypoints",
                        lambda *args, **kwargs: 30_001)
    monkeypatch.setattr(kss, "orphan_name_counts",
                        lambda *args, **kwargs: [{"name": "late", "count": 1}])
    monkeypatch.setattr(kss, "orphan_fingerprint",
                        lambda *args, **kwargs: "0" * 64)

    db = SessionLocal()
    try:
        breakdown = kss.orphan_breakdown(db, project_id)
    finally:
        db.close()

    rows = sorted((f"old_{index:03d}", 1) for index in range(105))
    lines = [json.dumps([name, count], ensure_ascii=False, separators=(",", ":"))
             for name, count in rows]
    expected = hashlib.sha256("\n".join(lines).encode("utf-8")).hexdigest()

    assert breakdown["count"] == sum(count for _name, count in rows) == 105
    assert breakdown["fingerprint"] == expected, "the digest covers every group"
    assert [item["name"] for item in breakdown["names"]] == [
        f"old_{index:03d}" for index in range(kss.ORPHAN_NAMES_LIMIT)]
    assert sum(item["count"] for item in breakdown["names"]) == 100


# ---------------------------------------------------------------------------
# Bullet 5 — permission, project scope and CSRF
# ---------------------------------------------------------------------------
PASSWORD = "pass12345678"


@pytest.fixture
def team(monkeypatch, tmp_path):
    """Team mode with an admin, an annotator attached to the project and a
    second project the annotator cannot see."""
    monkeypatch.setenv("AUTH_MODE", "team")
    monkeypatch.setenv("DATA_ROOT", str(tmp_path))
    import config as _cfg
    importlib.reload(_cfg)
    import app as app_mod
    importlib.reload(app_mod)
    client = TestClient(app_mod.app)

    from logger import utcnow
    from models import User, UserProjectAccess
    from services.auth_service import hash_password

    db = app_mod.SessionLocal()
    try:
        def _user(username: str, role: str) -> int:
            row = db.query(User).filter(User.username == username).first()
            if row is None:
                row = User(username=username,
                           password_hash=hash_password(PASSWORD),
                           role=role, is_active=1, created_at=utcnow())
                db.add(row)
                db.flush()
            return int(row.id)

        _user("orphans_rbac_admin", "admin")
        annotator_id = _user("orphans_rbac_ann", "annotator")
        project = Project(name=f"orphans_rbac_{uuid.uuid4().hex[:8]}",
                          created_at=utcnow(), is_deleted=False,
                          object_class="pig", object_class_source="list")
        db.add(project)
        db.flush()
        project_id = int(project.id)
        db.add(UserProjectAccess(user_id=annotator_id,
                                 project_id=project_id))
        db.commit()
    finally:
        db.close()

    yield client, app_mod, project_id

    # ``clean_auth_db`` deletes users between tests; a leftover access row
    # would be blocked by the foreign key for the rest of the session.
    db = app_mod.SessionLocal()
    try:
        db.query(UserProjectAccess).filter(
            UserProjectAccess.project_id == project_id
        ).delete(synchronize_session=False)
        db.commit()
    except Exception:  # pragma: no cover - best effort cleanup
        db.rollback()
    finally:
        db.close()


def _login(client, username: str) -> None:
    client.post("/api/auth/logout")
    response = client.post("/api/auth/login", json={
        "username": username, "password": PASSWORD})
    assert response.status_code == 200, response.text


def test_annotator_without_project_manage_gets_403_on_both_verbs(team):
    client, _app_mod, project_id = team
    _write_schema(project_id, "nose")
    annotation = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(annotation, "nose", "old_tail")

    _login(client, "orphans_rbac_ann")
    get = client.get(_orphans_url(project_id))
    delete = client.delete(_orphans_url(project_id))

    assert get.status_code == 403, get.text
    assert delete.status_code == 403, delete.text
    assert _names_of(annotation) == ["nose", "old_tail"]


def test_a_user_without_project_access_is_refused(team):
    """The annotator has no ``UserProjectAccess`` row for the second project and
    is refused; an unknown project is 404 for a manager, so
    ``check_project_access`` still scopes the route behind the RBAC gate."""
    client, _app_mod, project_id = team
    _login(client, "orphans_rbac_ann")

    other_project = _mk_project()
    _write_schema(other_project, "nose")
    annotation = _mk_annotation(_mk_image(other_project))
    _mk_keypoints(annotation, "old_tail")
    assert client.get(_orphans_url(other_project)).status_code == 403
    assert client.delete(_orphans_url(other_project)).status_code == 403
    assert _names_of(annotation) == ["old_tail"]

    _login(client, "orphans_rbac_admin")
    assert client.get(_orphans_url(999_999_999)).status_code == 404
    assert client.delete(_orphans_url(999_999_999)).status_code == 404


def test_delete_without_the_csrf_header_is_refused(client):
    project_id = _mk_project()
    _write_schema(project_id, "nose")
    annotation = _mk_annotation(_mk_image(project_id))
    _mk_keypoints(annotation, "nose", "old_tail")

    refused = client.delete(_orphans_url(project_id),
                            headers={"X-Requested-With": "NotDatasetBuilder"})

    assert refused.status_code == 403, refused.text
    assert "CSRF" in refused.text
    assert _names_of(annotation) == ["nose", "old_tail"]

    # The same request with the header the middleware expects goes through, so
    # the 403 above is the CSRF gate, not a permission error.
    allowed = client.delete(_orphans_url(project_id))
    assert allowed.status_code == 200, allowed.text
    assert allowed.json()["deleted"] == 1
