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
