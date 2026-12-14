"""``POST /behavior/recompute`` (plan S3): one stage, background, source-aware.

"Recompute behaviour" must not become a second full pipeline: it starts the
behaviour stage alone, ``add`` (empty frames, the default) or ``replace`` (every
frame), behind ``pipeline.run``, and the stage itself writes
``Annotation.behavior_source``. The stage is the frozen
``services.pipeline_service._stage_behavior``; this file proves the endpoint's
wire arguments and the stage's stored source, so neither half can drift silently.
"""
from __future__ import annotations

import importlib
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from app import app, SessionLocal, Project, ImageModel, Annotation, Keypoint

client = TestClient(app, headers={"X-Requested-With": "DatasetBuilder"})

TORSO = 0.20
BBOX = {"x": 0.3, "y": 0.3, "w": 0.4, "h": 0.4}


def _mk_project(name="behavior_recompute"):
    db = SessionLocal()
    try:
        project = Project(name=f"{name}_{datetime.utcnow().timestamp()}",
                          created_at=datetime.utcnow(), is_deleted=False,
                          object_class="pig", object_class_source="list")
        db.add(project)
        db.commit()
        db.refresh(project)
        return int(project.id)
    finally:
        db.close()


def _rig(nose_drop=0.2, hoof_offset=1.5):
    points = [("withers", 0.40, 0.40), ("hip", 0.60, 0.40),
              ("nose", 0.38, 0.40 + TORSO * nose_drop),
              ("hoof_FL", 0.45, 0.40 + TORSO * hoof_offset),
              ("hoof_FR", 0.55, 0.40 + TORSO * hoof_offset)]
    return [{"name": name, "x": x, "y": y, "visibility": 1.0}
            for name, x, y in points]


def _add_frame(project_id, behavior, behavior_source=None, animal_id=None):
    """One annotated frame with keypoints; ``behavior`` may be ``None``."""
    db = SessionLocal()
    try:
        image = ImageModel(project_id=project_id,
                           filename=f"recompute_{behavior}.jpg", path="",
                           width=640, height=640, is_deleted=False)
        db.add(image)
        db.flush()
        annotation = Annotation(image_id=image.id, x=BBOX["x"], y=BBOX["y"],
                                w=BBOX["w"], h=BBOX["h"], label="pig",
                                behavior=behavior,
                                behavior_source=behavior_source,
                                animal_id=animal_id)
        db.add(annotation)
        db.flush()
        for point in _rig():
            db.add(Keypoint(annotation_id=annotation.id, name=point["name"],
                            x=point["x"], y=point["y"], visibility=1.0))
        db.commit()
        return int(annotation.id)
    finally:
        db.close()


def _stored(annotation_id):
    db = SessionLocal()
    try:
        row = db.query(Annotation).filter(Annotation.id == annotation_id).first()
        assert row is not None
        return row.behavior, row.behavior_source
    finally:
        db.close()


# ---------------------------------------------------------------------------
# 1. The wire: two modes, one stage
# ---------------------------------------------------------------------------
@pytest.mark.parametrize("mode,expected_mode,expected_stage_mode", [
    ("empty", "empty", "add"),
    ("all", "all", "replace"),
])
def test_recompute_starts_only_behavior_stage(monkeypatch, mode,
                                              expected_mode, expected_stage_mode):
    project_id = _mk_project()
    calls = []

    def fake_start_pipeline(project_id, mode="add", enabled_stages=None):
        calls.append({"project_id": project_id, "mode": mode,
                      "enabled_stages": dict(enabled_stages or {})})

    from services import pipeline_service
    monkeypatch.setattr(pipeline_service, "start_pipeline", fake_start_pipeline)

    response = client.post(f"/api/projects/{project_id}/behavior/recompute",
                           json={"mode": mode})

    assert response.status_code == 200, response.text
    assert response.json() == {"status": "started", "mode": expected_mode}
    assert len(calls) == 1, calls
    assert calls[0]["project_id"] == project_id
    assert calls[0]["mode"] == expected_stage_mode
    assert calls[0]["enabled_stages"] == {
        "autolabel": False, "pose": False, "track": False, "behavior": True}


@pytest.mark.parametrize("body", [{}, {"mode": "half"}, {"mode": None}])
def test_unknown_mode_clamps_to_empty(monkeypatch, body):
    """A missing or unknown mode is the safe one, never a 422."""
    project_id = _mk_project()
    calls = []

    def fake_start_pipeline(project_id, mode="add", enabled_stages=None):
        calls.append(mode)

    from services import pipeline_service
    monkeypatch.setattr(pipeline_service, "start_pipeline", fake_start_pipeline)

    response = client.post(f"/api/projects/{project_id}/behavior/recompute",
                           json=body)

    assert response.status_code == 200, response.text
    assert response.json() == {"status": "started", "mode": "empty"}
    assert calls == ["add"]


def test_a_running_pipeline_is_a_conflict(monkeypatch):
    project_id = _mk_project()

    def busy(project_id, mode="add", enabled_stages=None):
        raise RuntimeError("Pipeline уже запущен")

    from services import pipeline_service
    monkeypatch.setattr(pipeline_service, "start_pipeline", busy)

    response = client.post(f"/api/projects/{project_id}/behavior/recompute",
                           json={"mode": "empty"})

    assert response.status_code == 409, response.text
    assert response.json()["detail"] == {"key": "behavior.recompute.busy",
                                         "fallback": "Pipeline is running"}


# ---------------------------------------------------------------------------
# 2. The stage writes the source; "add" leaves labelled frames alone
# ---------------------------------------------------------------------------
def test_recompute_sets_source():
    """``mode=empty`` fills the empty frame only; ``mode=all`` rewrites both."""
    from services import pipeline_service

    project_id = _mk_project()
    empty_id = _add_frame(project_id, None)
    # A label the rules would not produce, so a rewrite is visible.
    labelled_id = _add_frame(project_id, "walk", behavior_source="manual")

    pipeline_service.PIPELINE_STOP.clear()
    db = SessionLocal()
    try:
        assert pipeline_service._stage_behavior(db, project_id, "add") == "done"
    finally:
        db.close()

    filled, filled_source = _stored(empty_id)
    assert filled == "stand", "the rules measured a standing frame"
    assert filled_source in ("heuristic", "classifier")
    assert filled_source != "rules"
    assert _stored(labelled_id) == ("walk", "manual"), "add must not overwrite"

    pipeline_service.PIPELINE_STOP.clear()
    db = SessionLocal()
    try:
        assert pipeline_service._stage_behavior(db, project_id, "replace") == "done"
    finally:
        db.close()

    rewritten, rewritten_source = _stored(labelled_id)
    assert rewritten == "stand"
    assert rewritten_source in ("heuristic", "classifier")


# ---------------------------------------------------------------------------
# 3. Permissions (acceptance 10): the table plus 401/403 over HTTP
# ---------------------------------------------------------------------------
@pytest.mark.parametrize("method,path,permission", [
    ("POST", "/api/projects/3/behavior/recompute", "pipeline.run"),
    ("POST", "/api/projects/3/behavior/engine", "project.manage"),
])
def test_new_write_paths_are_registered(method, path, permission):
    from services.route_permissions import match_permission

    assert match_permission(method, path) == permission


@pytest.fixture
def team_ctx(monkeypatch, tmp_path, clean_auth_db):
    """Two accounts, one project: an annotator without access and the admin."""
    monkeypatch.setenv("AUTH_MODE", "team")
    monkeypatch.setenv("DB_ENGINE", "sqlite")
    monkeypatch.setenv("DB_PATH", str(tmp_path / "behavior_recompute.db"))
    monkeypatch.setenv("DATA_ROOT", str(tmp_path))
    import config as config_module
    importlib.reload(config_module)
    import app as app_module
    importlib.reload(app_module)
    team = TestClient(app_module.app)
    created = team.post("/api/setup/admin", json={
        "username": "admin", "password": "admin12345678"})
    assert created.status_code == 200, created.text
    assert team.post("/api/users", json={
        "username": "ann", "password": "ann12345678",
        "role": "annotator"}).status_code == 200
    project = team.post("/api/projects",
                        data={"name": "BEHAVIOR_RECOMPUTE", "object_class": "pig"})
    assert project.status_code == 200, project.text
    return team, project.json()["id"]


@pytest.mark.parametrize("path,body", [
    ("/behavior/recompute", {"mode": "empty"}),
    ("/behavior/engine", {"engine": "auto"}),
])
def test_both_writes_require_a_session_and_project_access(team_ctx, path, body):
    team, project_id = team_ctx
    url = f"/api/projects/{project_id}{path}"

    team.post("/api/auth/logout")
    assert team.post(url, json=body).status_code == 401

    assert team.post("/api/auth/login", json={
        "username": "ann", "password": "ann12345678"}).status_code == 200
    assert team.post(url, json=body).status_code == 403

    # The admin owns the project; the engine switch is a plain store, and the
    # recompute is stubbed so this test never starts a pipeline thread.
    assert team.post("/api/auth/logout").status_code == 200
    assert team.post("/api/auth/login", json={
        "username": "admin", "password": "admin12345678"}).status_code == 200
    assert team.post(f"/api/projects/{project_id}/behavior/engine",
                     json={"engine": "rules"}).status_code == 200
