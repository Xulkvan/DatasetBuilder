"""Schema history: list the backups and restore one through the schema PUT.

Plan §7.5. ``backup_schema()`` already wrote a safety copy before a replace; this
stage makes those files a history (``GET .../keypoint_schema/history``) and makes
one of them restorable through the same ``PUT`` that saves a schema, so a restore
takes the same validation, the same edges check and the same safety copy of what
it replaces. The points differ on purpose: a save merges by name (ADR-0024, the
editor sends only what it edits), a restore applies the backup verbatim (a
backup is a document, not an editor payload).

``BACKUP_DIR`` is the whole store: there is no table and no migration. A file is
part of a project's history only when its name is exactly the name
``backup_schema`` writes for *that* project **and** its payload is stamped with
that project row's ``created_at`` — the id alone is reusable (SQLite hands a new
project ``max(id) + 1``), so a hard-deleted project's backup must not become the
next holder's history. A file with no stamp at all is a legacy file from a build
before §7.5: it proves nothing, so it is retained on disk and exposed to no
project — not listed, not restorable. ``_purge_projects`` also removes those
files after its commit, by name *and* payload identity. A request value can only
ever select a file the listing already read: the path is never built from the
request.

Every acceptance bullet of the brief
``2026-12-02-import-pose-p3-5-schema-history`` has a test below.
"""
from __future__ import annotations

import json
import os
import re
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app import SessionLocal, Project
from config import KEYPOINT_SCHEMA
from models import ProjectKeypointSchema
from services import keypoint_schema_service as kss
from services.route_permissions import match_permission

try:  # pytest imports tests as a package (tests/__init__.py)
    from ._auth_db_cleanup import clear_auth_state
except ImportError:  # `tests/` itself is on sys.path
    from _auth_db_cleanup import clear_auth_state


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
SCHEMA_A = [
    {"name": "Snout", "label_ru": "Snout", "label_en": "Snout", "parent": None,
     "canonical": "nose"},
    {"name": "Neck", "label_ru": "Neck", "label_en": "Neck", "parent": "Snout"},
    {"name": "Hip", "label_ru": "Hip", "label_en": "Hip", "parent": "Neck",
     "canonical": "hip"},
]
EDGES_A = [["Snout", "Neck"], ["Neck", "Hip"]]

SCHEMA_B = [
    {"name": "kp_1", "label_ru": "kp_1", "label_en": "kp_1", "parent": None,
     "canonical": "head_top"},
    {"name": "kp_2", "label_ru": "kp_2", "label_en": "kp_2", "parent": "kp_1"},
]
EDGES_B = [["kp_1", "kp_2"]]

BACKUP_NAME_HINT = re.compile(r"_(\d{8}T\d{6}Z)\.json$")


def _mk_project(object_class: str = "pig") -> int:
    db = SessionLocal()
    try:
        project = Project(name=f"kps_hist_{uuid.uuid4().hex[:8]}",
                          created_at=datetime.utcnow(), is_deleted=False,
                          object_class=object_class, object_class_source="list")
        db.add(project)
        db.commit()
        db.refresh(project)
        return int(project.id)
    finally:
        db.close()


def _raw(project_id: int):
    db = SessionLocal()
    try:
        row = (db.query(ProjectKeypointSchema)
                 .filter(ProjectKeypointSchema.project_id == project_id).first())
        return row.schema_json if row is not None else None
    finally:
        db.close()


def _names(schema):
    return [point["name"] for point in schema]


def _expected_saved_at(file_name: str) -> str:
    stamp = BACKUP_NAME_HINT.search(file_name).group(1)
    moment = datetime.strptime(stamp, "%Y%m%dT%H%M%SZ")
    return moment.replace(tzinfo=timezone.utc).isoformat()


def _history(client, project_id: int) -> list[dict]:
    response = client.get(f"/api/projects/{project_id}/keypoint_schema/history")
    assert response.status_code == 200, response.text
    return response.json()["backups"]


def _restore(client, project_id: int, file_name):
    return client.put(f"/api/projects/{project_id}/keypoint_schema",
                      json={"restore_file": file_name})


@pytest.fixture
def client():
    from app import app as fastapi_app
    return TestClient(fastapi_app)


@pytest.fixture
def project() -> int:
    return _mk_project()


@pytest.fixture
def backups_dir(tmp_path, monkeypatch):
    """``BACKUP_DIR`` for one test, so the store is the test's own directory."""
    path = tmp_path / "backups"
    monkeypatch.setattr(kss, "BACKUP_DIR", str(path))
    return path


@pytest.fixture
def backup_clock(monkeypatch):
    """A UTC clock that moves a second per call.

    ``backup_schema`` names its file by the second and adds ``_001``, ``_002``,
    ... when the name is taken, so the history is correct either way; this fake
    clock keeps the ordinary tests' stamps distinct so a listing assertion is
    about the feature and not about timing.
    """
    state = {"now": datetime(2026, 12, 2, 10, 0, 0)}

    def _utcnow():
        state["now"] += timedelta(seconds=1)
        return state["now"]

    monkeypatch.setattr(kss, "utcnow", _utcnow)
    return state


@pytest.fixture
def frozen_clock(monkeypatch):
    """One fixed UTC instant: every backup of the test shares its stamp."""
    moment = datetime(2026, 12, 2, 10, 0, 0)
    monkeypatch.setattr(kss, "utcnow", lambda: moment)
    return moment


def _store_a_then_b(client, project_id: int) -> str:
    """A, then B; returns the name of the one backup, which holds A."""
    first = client.put(f"/api/projects/{project_id}/keypoint_schema",
                       json={"schema": SCHEMA_A, "edges": EDGES_A})
    assert first.status_code == 200, first.text
    second = client.put(f"/api/projects/{project_id}/keypoint_schema",
                        json={"schema": SCHEMA_B, "edges": EDGES_B})
    assert second.status_code == 200, second.text
    backups = _history(client, project_id)
    assert len(backups) == 1, backups
    return backups[0]["file"]


# ---------------------------------------------------------------------------
# 1. two saves leave one backup of the first schema, and the listing describes it
# ---------------------------------------------------------------------------
def test_two_saves_leave_one_backup_of_the_first_schema(
        client, project, backups_dir, backup_clock):
    file_name = _store_a_then_b(client, project)

    entry = _history(client, project)[0]
    assert entry["file"] == file_name
    assert entry["reason"] == "replace"
    assert entry["points"] == len(SCHEMA_A)
    assert entry["edges"] == EDGES_A
    # ``saved_at`` is the name's stamp, in the contract's ISO form.
    assert entry["saved_at"] == _expected_saved_at(file_name)

    stored = json.loads((backups_dir / file_name).read_text(encoding="utf-8"))
    assert _names(stored["schema"]) == _names(SCHEMA_A)
    assert stored["reason"] == "replace"
    assert stored["edges"] == EDGES_A
    assert stored["schema"][0]["canonical"] == "nose"


def test_a_project_without_backups_lists_nothing(client, backups_dir):
    project_id = _mk_project()
    assert _history(client, project_id) == []


def _project_identity(project_id: int) -> str:
    """The row's ``created_at`` as the backup payload stamps it."""
    db = SessionLocal()
    try:
        return kss._project_identity(kss.project_row_created_at(db, project_id))
    finally:
        db.close()


def _write_backup_file(backups_dir, project_id: int, stamp: str,
                       schema, reason: str = "replace", edges=None,
                       stamped: bool = True) -> str:
    """Write a backup by hand, stamped for the row unless ``stamped`` is False.

    ``stamped=False`` writes what a build before §7.5 wrote: a file with no
    ``project_created_at``, which this stage retains but never exposes.
    """
    backups_dir.mkdir(parents=True, exist_ok=True)
    name = f"keypoint_schema_project_{project_id}_{stamp}.json"
    payload = {"schema": schema, "replaced_at": "2026-01-01T00:00:00",
               "reason": reason}
    if stamped:
        identity = _project_identity(project_id)
        if identity is not None:
            payload["project_created_at"] = identity
    if edges:
        payload["edges"] = edges
    (backups_dir / name).write_text(json.dumps(payload), encoding="utf-8")
    return name


def test_the_history_is_capped_at_fifty_newest_first(client, project,
                                                     backups_dir):
    names = [
        _write_backup_file(backups_dir, project, f"20260101T00{minute:02d}00Z",
                           [{"name": f"p{minute}", "label_ru": "p",
                             "label_en": "p", "parent": None}])
        for minute in range(55)
    ]

    history = _history(client, project)

    assert len(history) == 50
    assert [entry["file"] for entry in history] == sorted(names,
                                                          reverse=True)[:50]
    # The five oldest fell off the cap, not the five newest.
    assert names[0] not in [entry["file"] for entry in history]


def test_a_superstring_project_id_is_not_this_project(client, project,
                                                      backups_dir):
    """The name must be *this* id: project 3 never sees project 30's files."""
    other_ids = (int(f"{project}0"), int(f"{project}{project}"))
    for other_id in other_ids:
        _write_backup_file(backups_dir, other_id, "20261202T101010Z",
                           [{"name": "kp", "label_ru": "kp", "label_en": "kp",
                             "parent": None}])

    assert _history(client, project) == []
    for other_id in other_ids:
        response = _restore(
            client, project,
            f"keypoint_schema_project_{other_id}_20261202T101010Z.json")
        assert response.status_code == 400, response.text
        assert response.json()["detail"]["key"] == "error.schemaHistoryInvalid"


# ---------------------------------------------------------------------------
# 2. the restore returns A exactly, through the same PUT
# ---------------------------------------------------------------------------
def test_restore_returns_the_saved_points_and_edges(
        client, project, backups_dir, backup_clock):
    file_name = _store_a_then_b(client, project)

    response = _restore(client, project, file_name)

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["restored_from"] == file_name
    assert body["source"] == "custom"
    assert body["count"] == len(SCHEMA_A)
    assert body["schema"] == SCHEMA_A          # parent + canonical included
    assert body["edges"] == EDGES_A

    current = client.get(f"/api/projects/{project}/keypoint_schema")
    assert current.status_code == 200, current.text
    assert current.json()["source"] == "custom"
    assert current.json()["schema"] == SCHEMA_A
    assert current.json()["edges"] == EDGES_A
    by_name = {point["name"]: point for point in current.json()["schema"]}
    assert by_name["Snout"]["canonical"] == "nose"
    assert by_name["Hip"]["canonical"] == "hip"
    assert by_name["Neck"]["parent"] == "Snout"


# ---------------------------------------------------------------------------
# 3. the restore backs up what it replaces, so both directions round-trip
# ---------------------------------------------------------------------------
def test_restore_backs_up_what_it_replaces_and_both_ways_round_trip(
        client, project, backups_dir, backup_clock):
    file_a = _store_a_then_b(client, project)

    restored = _restore(client, project, file_a)
    assert restored.status_code == 200, restored.text

    history = _history(client, project)
    assert len(history) == 2, history                      # the history grew
    assert history[1]["file"] == file_a                    # newest first
    assert history[0]["reason"] == "restore"
    assert history[0]["points"] == len(SCHEMA_B)

    stored = json.loads((backups_dir / history[0]["file"])
                        .read_text(encoding="utf-8"))
    assert _names(stored["schema"]) == _names(SCHEMA_B)
    assert stored["edges"] == EDGES_B

    # B is restorable in turn: back to B, and the points are exactly B's.
    back_to_b = _restore(client, project, history[0]["file"])
    assert back_to_b.status_code == 200, back_to_b.text
    assert back_to_b.json()["restored_from"] == history[0]["file"]
    assert back_to_b.json()["schema"] == SCHEMA_B
    assert back_to_b.json()["edges"] == EDGES_B
    assert client.get(f"/api/projects/{project}/keypoint_schema").json()[
        "schema"] == SCHEMA_B
    assert len(_history(client, project)) == 3


# ---------------------------------------------------------------------------
# 4. traversal, an absolute path, a foreign file, a missing name, an ambiguous
#    body: one 400 and nothing written
# ---------------------------------------------------------------------------
def test_restore_refusals_leave_the_stored_schema_untouched(
        client, project, backups_dir, backup_clock):
    own_file = _store_a_then_b(client, project)
    own_path = str(backups_dir / own_file)
    before = _raw(project)

    other_project = _mk_project()
    foreign_file = _store_a_then_b(client, other_project)

    bodies = [
        {"restore_file": "../" + own_file},
        {"restore_file": "..\\" + own_file},
        {"restore_file": "%2e%2e%2f" + own_file},
        {"restore_file": own_path},
        {"restore_file": "/data/backups/" + own_file},
        {"restore_file": foreign_file},
        {"restore_file": "keypoint_schema_project_%d_20200101T000000Z.json"
                         % project},
        {"restore_file": own_file, "schema": SCHEMA_B},
        {"restore_file": own_file, "edges": EDGES_B},
        {"restore_file": 123},
        {"restore_file": None},
        {"restore_file": ""},
    ]

    for body in bodies:
        response = client.put(
            f"/api/projects/{project}/keypoint_schema", json=body)
        assert response.status_code == 400, (body, response.text)
        detail = response.json()["detail"]
        assert detail["key"] == "error.schemaHistoryInvalid", (body, detail)
        assert detail["fallback"], (body, detail)
        assert _raw(project) == before, body

    # The foreign project's own listing still has its backup: nothing of it was
    # consumed or changed by the refused attempt.
    assert [entry["file"] for entry in _history(client, other_project)] == [
        foreign_file]
    # And project N's listing never showed project M's file.
    assert [entry["file"] for entry in _history(client, project)] == [own_file]


def test_restore_without_any_backup_is_refused(client, backups_dir):
    project_id = _mk_project()
    body = {"restore_file": "keypoint_schema_project_%d_20261202T101010Z.json"
                            % project_id}

    response = _restore(client, project_id, body["restore_file"])

    assert response.status_code == 400, response.text
    assert response.json()["detail"]["key"] == "error.schemaHistoryInvalid"
    assert _raw(project_id) is None


# ---------------------------------------------------------------------------
# 5. a hand-written garbage file is skipped by the listing and refused if named
# ---------------------------------------------------------------------------
def test_a_garbage_backup_file_is_skipped_and_refused(
        client, project, backups_dir, backup_clock):
    good_file = _store_a_then_b(client, project)
    before = _raw(project)

    garbage = backups_dir / (
        f"keypoint_schema_project_{project}_20990101T000000Z.json")
    garbage.write_text("this is not json", encoding="utf-8")
    empty_document = backups_dir / (
        f"keypoint_schema_project_{project}_20990102T000000Z.json")
    empty_document.write_text(json.dumps({"schema": [],
                                          "reason": "replace"}),
                              encoding="utf-8")
    not_utf8 = backups_dir / (
        f"keypoint_schema_project_{project}_20990103T000000Z.json")
    not_utf8.write_bytes(b"\xff\xfe\x00not text")
    a_directory = backups_dir / (
        f"keypoint_schema_project_{project}_20990104T000000Z.json")
    a_directory.mkdir()

    # All of them are newer than the good file, so they are scanned first and
    # skipped — including the directory, which is never opened as a file.
    assert [entry["file"] for entry in _history(client, project)] == [good_file]

    for path in (garbage, empty_document, not_utf8, a_directory):
        response = _restore(client, project, path.name)
        assert response.status_code == 400, response.text
        assert response.json()["detail"]["key"] == "error.schemaHistoryInvalid"
        assert _raw(project) == before


def test_a_file_of_another_project_is_not_listed(
        client, project, backups_dir, backup_clock):
    other_project = _mk_project()
    own_file = _store_a_then_b(client, project)
    foreign_file = _store_a_then_b(client, other_project)

    assert [entry["file"] for entry in _history(client, project)] == [own_file]
    assert [entry["file"] for entry in _history(client, other_project)] == [
        foreign_file]


# ---------------------------------------------------------------------------
# 6. permissions: the history is project configuration, same gate as the PUT
# ---------------------------------------------------------------------------
def test_history_and_restore_routes_are_registered_as_project_manage():
    assert match_permission(
        "GET", "/api/projects/3/keypoint_schema/history") == "project.manage"
    assert match_permission(
        "PUT", "/api/projects/3/keypoint_schema") == "project.manage"


@pytest.fixture(autouse=True)
def _clean_users():
    clear_auth_state()
    yield
    # Later tests in the suite need an empty users table for /api/setup/admin.
    clear_auth_state()


@pytest.fixture
def team(monkeypatch, tmp_path, clean_auth_db):
    """Team mode: an admin, an annotator with access and a project it cannot see."""
    monkeypatch.setenv("AUTH_MODE", "team")
    monkeypatch.setenv("DB_ENGINE", "sqlite")
    monkeypatch.setenv("DB_PATH", str(tmp_path / "schema_history.db"))
    monkeypatch.setenv("DATA_ROOT", str(tmp_path))
    import importlib
    import config as _cfg
    importlib.reload(_cfg)
    import app as app_mod
    importlib.reload(app_mod)
    client = TestClient(app_mod.app,
                        headers={"X-Requested-With": "DatasetBuilder"})
    assert client.post("/api/setup/admin",
                       json={"username": "admin",
                             "password": "admin12345678"}).status_code == 200
    created = client.post("/api/users", json={
        "username": "ann", "password": "ann12345678", "role": "annotator"})
    assert created.status_code == 200, created.text
    annotator_id = created.json()["id"]

    db = app_mod.SessionLocal()
    try:
        from models import UserProjectAccess as _UserProjectAccess
        allowed = app_mod.Project(name="schema_history_allowed",
                                  created_at=datetime.utcnow(),
                                  is_deleted=False, object_class="pig",
                                  object_class_source="list")
        denied = app_mod.Project(name="schema_history_denied",
                                 created_at=datetime.utcnow(),
                                 is_deleted=False, object_class="pig",
                                 object_class_source="list")
        db.add_all([allowed, denied])
        db.commit()
        db.refresh(allowed)
        db.refresh(denied)
        db.add(_UserProjectAccess(user_id=annotator_id,
                                  project_id=allowed.id))
        db.commit()
        ids = (int(allowed.id), int(denied.id))
    finally:
        db.close()
    return client, ids


def _login_annotator(client):
    client.post("/api/auth/logout")
    response = client.post("/api/auth/login",
                           json={"username": "ann",
                                 "password": "ann12345678"})
    assert response.status_code == 200, response.text


def test_annotator_cannot_list_or_restore_a_schema_history(team):
    client, (allowed_id, _denied_id) = team
    _login_annotator(client)

    listing = client.get(
        f"/api/projects/{allowed_id}/keypoint_schema/history")
    assert listing.status_code == 403, listing.text

    restore = client.put(
        f"/api/projects/{allowed_id}/keypoint_schema",
        json={"restore_file": "keypoint_schema_project_%d_20261202T101010Z.json"
                              % allowed_id})
    assert restore.status_code == 403, restore.text


def test_a_user_without_project_access_is_refused_as_before(team):
    client, (allowed_id, denied_id) = team
    _login_annotator(client)

    # The pre-existing read gate is unchanged: annotation.write reaches the
    # route, which then refuses a project the annotator cannot see.
    schema = client.get(f"/api/projects/{denied_id}/keypoint_schema")
    assert schema.status_code == 403, schema.text
    visible = client.get(f"/api/projects/{allowed_id}/keypoint_schema")
    assert visible.status_code == 200, visible.text


# ---------------------------------------------------------------------------
# 7. a restored ``canonical`` is visible at once (the §7.2 invalidation)
# ---------------------------------------------------------------------------
def test_restore_makes_the_canonical_override_visible_at_once(
        client, project, backups_dir, backup_clock):
    file_a = _store_a_then_b(client, project)

    db = SessionLocal()
    try:
        assert kss.canonical_overrides_cached(db, project) == {
            "kp_1": "head_top"}
    finally:
        db.close()

    restored = _restore(client, project, file_a)
    assert restored.status_code == 200, restored.text

    db = SessionLocal()
    try:
        # No TTL expiry, no restart: the PUT invalidated the entry it replaced.
        assert kss.canonical_overrides_cached(db, project) == {
            "Snout": "nose", "Hip": "hip"}
    finally:
        db.close()


# ---------------------------------------------------------------------------
# 8. the import path's own backup keeps every stored point field, and the
#    decision path keeps its normalised view
# ---------------------------------------------------------------------------
def test_the_backup_view_keeps_the_stored_point_fields():
    """The payload is the stored document; the decision view is normalised."""
    project_id = _mk_project()
    db = SessionLocal()
    try:
        kss.ensure_project_schema(db, project_id, SCHEMA_A, policy="replace",
                                  edges=EDGES_A)
        db.commit()
        current = kss.current_schema_dicts(db, project_id)
        for_backup = kss.schema_dicts_for_backup(db, project_id)
    finally:
        db.close()

    # What the import path compares and diffs: the 4-tuple view, no extras.
    assert current == [{key: point[key]
                        for key in ("name", "label_ru", "label_en", "parent")}
                       for point in SCHEMA_A]
    assert all("canonical" not in point for point in current)
    # What a safety copy writes: the row, field for field.
    assert for_backup == SCHEMA_A                 # canonical included
    assert for_backup[0]["canonical"] == "nose"
    assert for_backup[2]["canonical"] == "hip"


def test_an_import_into_an_editor_written_row_is_still_a_no_op(
        project, backups_dir, backup_clock):
    """The delta's P1: the import path's "same schema" answer must not move.

    The editor stores ``parent: ""`` for a root and ``label_ru: ""`` for a point
    renamed to nothing (``js/main.js``); a dataset schema carries ``None`` and
    the name. Before §7.5 the comparison saw the normalised 4-tuple view, so an
    import of the equivalent schema was a silent no-op — no rewrite, no backup.
    This pins that at the same level the auditor probed.
    """
    editor_written = [
        {"name": "Snout", "label_ru": "", "label_en": "", "parent": ""},
        {"name": "Neck", "label_ru": None, "label_en": None, "parent": "Snout"},
        {"name": "Hip", "parent": "Neck"},
    ]
    incoming = [
        {"name": "Snout", "label_ru": "Snout", "label_en": "Snout",
         "parent": None},
        {"name": "Neck", "label_ru": "Neck", "label_en": "Neck",
         "parent": "Snout"},
        {"name": "Hip", "label_ru": "Hip", "label_en": "Hip", "parent": "Neck"},
    ]

    db = SessionLocal()
    try:
        db.add(ProjectKeypointSchema(
            project_id=project,
            schema_json=kss.dump_schema_doc(editor_written, [])))
        db.commit()
        before = _raw(project)
        result = kss.ensure_project_schema(db, project, incoming,
                                           policy="replace")
        db.commit()
    finally:
        db.close()

    assert result["replaced"] is False, result
    assert result["backup_path"] is None, result
    assert _raw(project) == before          # the row was not rewritten
    assert list(backups_dir.glob("*.json")) == []


def test_an_editor_written_copy_of_the_default_is_not_backed_up(backups_dir):
    """The default 17 with ``parent: ""`` is still the default: no history entry.

    ``backup_schema`` compares ``(name, parent)``; the editor writes ``""`` where
    the config table has ``None``, so the comparison normalises it — otherwise
    two "save" clicks in the settings panel would fill the history with copies
    of a schema ``DELETE /keypoint_schema`` already returns to.
    """
    editor_default = [{"name": row[0], "label_ru": row[1], "label_en": row[2],
                       "parent": row[3] or ""} for row in KEYPOINT_SCHEMA]

    assert kss._is_default_schema(editor_default) is True
    assert kss.backup_schema(7, editor_default) is None
    assert list(backups_dir.glob("*.json")) == []


def test_a_backup_written_by_the_import_path_keeps_canonical(
        client, project, backups_dir, backup_clock):
    db = SessionLocal()
    try:
        created = kss.ensure_project_schema(db, project, SCHEMA_A,
                                            policy="replace", edges=EDGES_A)
        db.commit()
        assert created["created"] is True, created
        replaced = kss.ensure_project_schema(db, project, SCHEMA_B,
                                             policy="replace", edges=EDGES_B)
        db.commit()
        assert replaced["replaced"] is True, replaced
        assert replaced["backup_path"], replaced
    finally:
        db.close()

    entry = _history(client, project)[0]
    assert entry["reason"] == "replace"
    assert entry["edges"] == EDGES_A

    # The safety copy of an import ``replace`` carries the mapping it replaced.
    on_disk = json.loads((backups_dir / entry["file"]).read_text(encoding="utf-8"))
    assert on_disk["schema"] == SCHEMA_A
    assert [point.get("canonical") for point in on_disk["schema"]] == [
        "nose", None, "hip"]

    response = _restore(client, project, entry["file"])

    assert response.status_code == 200, response.text
    assert response.json()["schema"] == SCHEMA_A    # fields exactly as stored
    assert response.json()["edges"] == EDGES_A
    # The stored document keeps the one shape import and export read (ADR-0024).
    stored = kss.parse_schema_doc(_raw(project))
    assert stored["schema_list"] == SCHEMA_A
    assert stored["edges"] == EDGES_A


def test_two_backups_in_one_frozen_second_are_both_listed(
        client, project, backups_dir, frozen_clock):
    """A second replace inside the same second must not destroy the first."""
    schema_c = [
        {"name": "Ear", "label_ru": "Ear", "label_en": "Ear", "parent": None},
        {"name": "Eye", "label_ru": "Eye", "label_en": "Eye", "parent": "Ear"},
    ]
    for schema, edges in ((SCHEMA_A, EDGES_A), (SCHEMA_B, EDGES_B),
                          (schema_c, [["Ear", "Eye"]])):
        response = client.put(f"/api/projects/{project}/keypoint_schema",
                              json={"schema": schema, "edges": edges})
        assert response.status_code == 200, response.text

    history = _history(client, project)
    assert len(history) == 2, history
    plain, suffixed = sorted(entry["file"] for entry in history)
    stamp = frozen_clock.strftime("%Y%m%dT%H%M%SZ")
    assert plain == f"keypoint_schema_project_{project}_{stamp}.json"
    assert suffixed == f"keypoint_schema_project_{project}_{stamp}_001.json"
    # Newest first: the ``_001`` write is the later one, holding B.
    assert [entry["file"] for entry in history] == [suffixed, plain]
    assert history[0]["points"] == len(SCHEMA_B)
    assert history[1]["points"] == len(SCHEMA_A)
    assert {entry["saved_at"] for entry in history} == {
        frozen_clock.replace(tzinfo=timezone.utc).isoformat()}
    assert (backups_dir / plain).is_file()
    assert (backups_dir / suffixed).is_file()

    # Both are restorable and return their own document.
    back_to_a = _restore(client, project, plain)
    assert back_to_a.status_code == 200, back_to_a.text
    assert back_to_a.json()["schema"] == SCHEMA_A
    back_to_b = _restore(client, project, suffixed)
    assert back_to_b.status_code == 200, back_to_b.text
    assert back_to_b.json()["schema"] == SCHEMA_B


# ---------------------------------------------------------------------------
# 9. a restore is a whole-document replace; a save still merges by name
# ---------------------------------------------------------------------------
def test_a_restore_does_not_inherit_a_field_the_backup_lacks(
        client, project, backups_dir, backup_clock):
    """Restoring A after B added ``canonical`` returns A, not A plus B's field."""
    schema_a = [
        {"name": "Snout", "label_ru": "Snout", "label_en": "Snout",
         "parent": None},
        {"name": "Neck", "label_ru": "Neck", "label_en": "Neck",
         "parent": "Snout"},
    ]
    schema_b = [
        {"name": "Snout", "label_ru": "Snout", "label_en": "Snout",
         "parent": None, "canonical": "nose"},
        {"name": "Neck", "label_ru": "Neck", "label_en": "Neck",
         "parent": "Snout", "canonical": "neck"},
    ]
    first = client.put(f"/api/projects/{project}/keypoint_schema",
                       json={"schema": schema_a, "edges": [["Snout", "Neck"]]})
    assert first.status_code == 200, first.text
    second = client.put(f"/api/projects/{project}/keypoint_schema",
                        json={"schema": schema_b, "edges": [["Snout", "Neck"]]})
    assert second.status_code == 200, second.text
    file_a = _history(client, project)[0]["file"]

    restored = _restore(client, project, file_a)

    assert restored.status_code == 200, restored.text
    # A verbatim: the ``canonical`` that only B had is gone, not inherited.
    assert restored.json()["schema"] == schema_a
    assert client.get(f"/api/projects/{project}/keypoint_schema").json()[
        "schema"] == schema_a
    assert kss.parse_schema_doc(_raw(project))["schema_list"] == schema_a
    assert all("canonical" not in point
               for point in kss.parse_schema_doc(_raw(project))["schema_list"])

    # The reverse round trip returns B with its field, and the history grew.
    restore_of_b = [entry for entry in _history(client, project)
                    if entry["reason"] == "restore"]
    assert len(restore_of_b) == 1, restore_of_b
    back_to_b = _restore(client, project, restore_of_b[0]["file"])
    assert back_to_b.status_code == 200, back_to_b.text
    assert back_to_b.json()["schema"] == schema_b
    assert back_to_b.json()["schema"][0]["canonical"] == "nose"

    # A normal save still merges (ADR-0024): the editor sends only the fields
    # it edits, and the stored ``canonical`` survives it.
    save = client.put(f"/api/projects/{project}/keypoint_schema",
                      json={"schema": [
                          {"name": "Snout", "label_ru": "Snout",
                           "label_en": "Snout", "parent": None},
                          {"name": "Neck", "label_ru": "Neck",
                           "label_en": "Neck", "parent": "Snout"},
                      ]})
    assert save.status_code == 200, save.text
    assert save.json()["schema"][0]["canonical"] == "nose"


# ---------------------------------------------------------------------------
# 10. a hard-deleted project leaves no history behind for the next holder of
#     its id (SQLite hands a new project ``max(rowid) + 1``)
# ---------------------------------------------------------------------------
def test_a_hard_deleted_project_leaves_no_history_for_its_id_successor(
        client, backups_dir, backup_clock):
    project_id = _mk_project()
    file_name = _store_a_then_b(client, project_id)
    assert (backups_dir / file_name).is_file()

    deleted = client.delete(f"/api/projects/{project_id}/permanent")
    assert deleted.status_code == 200, deleted.text
    # The purge removes the files after its commit, best effort.
    assert not (backups_dir / file_name).exists()

    reused = _mk_project()
    if reused != project_id:
        pytest.skip("this backend does not reuse project ids; the id-successor case is SQLite-only")

    assert _history(client, reused) == []
    refused = _restore(client, reused, file_name)
    assert refused.status_code == 400, refused.text
    assert refused.json()["detail"]["key"] == "error.schemaHistoryInvalid"
    assert _raw(reused) is None


def test_a_backup_stamped_for_another_project_row_is_hidden(
        client, project, backups_dir, backup_clock):
    """The payload identity, not the file name, decides — the second half.

    A file that survived the purge (a failed unlink, or one written by a build
    before the purge removed them) must still not be readable by the project that
    received the id.
    """
    own_file = _store_a_then_b(client, project)
    source = json.loads((backups_dir / own_file).read_text(encoding="utf-8"))
    assert "project_created_at" in source, source.keys()

    other = _mk_project()
    stolen = backups_dir / f"keypoint_schema_project_{other}_20990101T000000Z.json"
    stolen.write_text(json.dumps(source), encoding="utf-8")
    # A file without the stamp cannot prove whose it is either: it is retained
    # but exposed to nobody (see the legacy test below).
    legacy = _write_backup_file(backups_dir, other, "20990102T000000Z", [
        {"name": "kp", "label_ru": "kp", "label_en": "kp", "parent": None}],
        stamped=False)

    assert _history(client, other) == []
    for name in (stolen.name, legacy):
        refused = _restore(client, other, name)
        assert refused.status_code == 400, refused.text
        assert refused.json()["detail"]["key"] == "error.schemaHistoryInvalid"
    # Nothing was deleted by the reader: the files are still there.
    assert stolen.is_file()
    assert (backups_dir / legacy).is_file()
    # The original owner still sees its own backup.
    assert own_file in [entry["file"] for entry in _history(client, project)]


def test_a_legacy_backup_without_the_identity_is_not_listed_or_restored(
        client, project, backups_dir, backup_clock):
    """A backup written before the identity existed belongs to no project.

    The file name carries the project id, but nothing proves it: a pre-§7.5 build
    wrote ``keypoint_schema_project_<id>_<stamp>.json`` with no
    ``project_created_at`` and the id is reusable, so exposing the file would
    hand the next project of that id a schema it never had. It is kept on disk
    (the stage does not delete history) and refused everywhere else.
    """
    _store_a_then_b(client, project)                      # the stored schema is B
    before = _raw(project)
    legacy = _write_backup_file(backups_dir, project, "20990101T000000Z", [
        {"name": "LEGACY_OWNER", "label_ru": "LEGACY_OWNER",
         "label_en": "LEGACY_OWNER", "parent": None}], stamped=False)
    payload = json.loads((backups_dir / legacy).read_text(encoding="utf-8"))
    assert "project_created_at" not in payload             # the file is a legacy one

    listed = [entry["file"] for entry in _history(client, project)]
    assert legacy not in listed                            # not exposed
    assert len(listed) == 1                                # the stamped one still is

    refused = _restore(client, project, legacy)
    assert refused.status_code == 400, refused.text
    assert refused.json()["detail"]["key"] == "error.schemaHistoryInvalid"
    assert _raw(project) == before                         # unchanged
    stored = client.get(f"/api/projects/{project}/keypoint_schema").json()
    assert "LEGACY_OWNER" not in _names(stored["schema"])
    assert (backups_dir / legacy).is_file()                # retained, untouched


# ---------------------------------------------------------------------------
# 11. the store is not trusted: no link, nothing outside ``BACKUP_DIR``, and a
#     bounded amount of work per request
# ---------------------------------------------------------------------------
def test_a_backup_path_outside_the_directory_is_not_read(backups_dir, tmp_path):
    outside = tmp_path / "keypoint_schema_project_7_20261202T101010Z.json"
    outside.write_text(json.dumps({"schema": [{"name": "LEAKED"}]}),
                       encoding="utf-8")

    item, size = kss._read_backup_entry(
        str(outside), outside.name, kss._backup_name_pattern(7))

    assert item is None, item
    assert size == 0


def test_a_directory_entry_outside_the_backup_directory_is_not_listed(
        client, project, backups_dir, tmp_path, monkeypatch):
    """The listing refuses an entry that resolves outside ``BACKUP_DIR``.

    A symlink reaches this guard in production (the test below, skipped where the
    host forbids symlinks); the fake directory entry exercises the same branch on
    any host.
    """
    outside = tmp_path / "outside_schema.json"
    outside.write_text(json.dumps({"schema": [{"name": "LEAKED"}]}),
                       encoding="utf-8")
    name = f"keypoint_schema_project_{project}_20990101T000000Z.json"

    class _Entry:
        def __init__(self):
            self.name = name
            self.path = str(outside)

    class _Scan:
        def __enter__(self):
            return iter([_Entry()])

        def __exit__(self, *_exc):
            return False

    monkeypatch.setattr(kss.os, "scandir", lambda _path: _Scan())

    assert _history(client, project) == []
    refused = _restore(client, project, name)
    assert refused.status_code == 400, refused.text
    assert refused.json()["detail"]["key"] == "error.schemaHistoryInvalid"


def test_a_link_planted_in_the_backup_directory_is_not_listed(
        client, project, backups_dir, tmp_path):
    outside = tmp_path / "outside_schema.json"
    outside.write_text(json.dumps({"schema": [{"name": "LEAKED"}]}),
                       encoding="utf-8")
    backups_dir.mkdir(parents=True, exist_ok=True)
    link = backups_dir / f"keypoint_schema_project_{project}_20990101T000000Z.json"
    try:
        os.symlink(outside, link)
    except (OSError, NotImplementedError, AttributeError) as exc:
        pytest.skip(f"symlinks are not available here: {exc}")

    assert _history(client, project) == []
    response = _restore(client, project, link.name)
    assert response.status_code == 400, response.text
    assert response.json()["detail"]["key"] == "error.schemaHistoryInvalid"


def test_the_history_stops_at_the_byte_budget(client, project, backups_dir,
                                              monkeypatch):
    """The per-file cap alone would let 50 files cost ~200 MiB per request."""
    assert kss.SCHEMA_BACKUP_TOTAL_BYTES == 16 * 1024 * 1024
    names = [
        _write_backup_file(backups_dir, project, f"20260101T0000{minute:02d}Z",
                           [{"name": f"p{minute}", "label_ru": "p",
                             "label_en": "p", "parent": None}])
        for minute in range(3)
    ]
    one_file = (backups_dir / names[0]).stat().st_size
    monkeypatch.setattr(kss, "SCHEMA_BACKUP_TOTAL_BYTES", one_file + 1)

    assert [entry["file"] for entry in _history(client, project)] == [names[2]]


def test_a_damaged_file_spends_the_byte_budget_too(client, project, backups_dir,
                                                   monkeypatch):
    """A file that fails to parse still costs what was read of it.

    The skip path used to run before the budget check, so 200 damaged files of
    ≤4 MiB each were read and parsed while the budget never moved. The budget
    bounds the work of one ``GET``, not the number of entries it returns.
    """
    valid = _write_backup_file(backups_dir, project, "20260101T000000Z",
                               [{"name": "kept", "label_ru": "kept",
                                 "label_en": "kept", "parent": None}])
    damaged = []
    for stamp in ("20260101T000100Z", "20260101T000200Z"):
        broken = backups_dir / f"keypoint_schema_project_{project}_{stamp}.json"
        broken.write_text('{"schema": [' + "x" * 300, encoding="utf-8")
        damaged.append(broken)

    # Room for exactly one file: the two damaged ones are newer, so they are
    # read first and the second one exhausts the budget before the valid file.
    one_file = damaged[0].stat().st_size
    assert damaged[1].stat().st_size == one_file
    monkeypatch.setattr(kss, "SCHEMA_BACKUP_TOTAL_BYTES", one_file + 1)
    assert _history(client, project) == []

    # The same store with room for everything lists the only readable backup:
    # the empty answer above is the budget, not a missing entry.
    monkeypatch.setattr(kss, "SCHEMA_BACKUP_TOTAL_BYTES", 10 * one_file)
    assert [entry["file"] for entry in _history(client, project)] == [valid]


def test_the_purge_keeps_a_file_stamped_for_another_row(project, backups_dir):
    """The purge's name match must not take the successor row's files.

    The window is between ``_purge_projects``' commit and its scan of
    ``BACKUP_DIR``: a project that takes the id there writes files whose name is
    the purged project's. The payload identity tells them apart.
    """
    identity = _project_identity(project)
    ours = _write_backup_file(backups_dir, project, "20260101T000000Z",
                              [{"name": "ours", "label_ru": "ours",
                                "label_en": "ours", "parent": None}])
    theirs = _write_backup_file(
        backups_dir, project, "20260101T000100Z",
        [{"name": "theirs", "label_ru": "theirs", "label_en": "theirs",
          "parent": None}], stamped=False)
    payload = json.loads((backups_dir / theirs).read_text(encoding="utf-8"))
    payload["project_created_at"] = "1999-01-01T00:00:00"
    (backups_dir / theirs).write_text(json.dumps(payload), encoding="utf-8")

    removed = kss.remove_schema_backups([project], {project: identity})

    # The purged row's own file goes; the one stamped for another row stays.
    assert removed == 1, removed
    assert not (backups_dir / ours).exists()
    assert (backups_dir / theirs).is_file()
