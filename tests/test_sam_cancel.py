"""V16 S5/W7 — cooperative SAM cancel.

`POST /api/images/{id}/sam_predict` runs inside ultralytics and cannot be
preempted, so the client marks the request id it no longer wants with
`POST /api/images/{id}/sam_cancel`, and the predict path asks twice: before the
model is loaded and again when the run returns. These tests pin the registry
(TTL, bound, idempotency), the endpoint's guards, and both predict answers —
without loading or running a model.
"""
import importlib
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from services import sam_service

SAM_BODY = {"points": [{"x": 0.5, "y": 0.5, "positive": True}]}


@pytest.fixture(autouse=True)
def _clean_registry():
    """The registry is process state; no test may inherit an id from another."""
    with sam_service._sam_cancel_lock:
        sam_service._sam_cancelled.clear()
    yield
    with sam_service._sam_cancel_lock:
        sam_service._sam_cancelled.clear()


def _reload_app(monkeypatch, tmp_path, mode):
    monkeypatch.setenv("AUTH_MODE", mode)
    monkeypatch.setenv("DB_ENGINE", "sqlite")
    monkeypatch.setenv("DB_PATH", str(tmp_path / "sam_cancel.db"))
    monkeypatch.setenv("DATA_ROOT", str(tmp_path))
    import config as _cfg
    importlib.reload(_cfg)
    import app as app_mod
    importlib.reload(app_mod)
    return TestClient(app_mod.app, headers={"X-Requested-With": "DatasetBuilder"}), app_mod


@pytest.fixture
def sam_env(monkeypatch, tmp_path, clean_auth_db):
    """Local mode: the single user passes every permission and access check."""
    return _reload_app(monkeypatch, tmp_path, "local")


@pytest.fixture
def sam_team(monkeypatch, tmp_path, clean_auth_db):
    """Team mode: an admin owns the project, an annotator is the other user."""
    client, app_mod = _reload_app(monkeypatch, tmp_path, "team")
    assert client.post("/api/setup/admin",
                       json={"username": "admin", "password": "admin12345678"}).status_code == 200
    r = client.post("/api/users", json={
        "username": "ann", "password": "ann12345678", "role": "annotator"})
    assert r.status_code == 200, r.text
    return client, app_mod, r.json()["id"]


def _mk_image(app_mod, name="sam"):
    """One project with one image row — no file on disk, no model involved."""
    db = app_mod.SessionLocal()
    try:
        p = app_mod.Project(name=name, created_at=datetime.utcnow(), is_deleted=False,
                            object_class="pig", object_class_source="list")
        db.add(p)
        db.commit()
        db.refresh(p)
        im = app_mod.ImageModel(project_id=p.id, filename="sam.jpg",
                                path=str(p.id) + "/sam.jpg", width=640, height=640,
                                is_deleted=False)
        db.add(im)
        db.commit()
        db.refresh(im)
        return im.id
    finally:
        db.close()


def _login_annotator(client):
    client.post("/api/auth/logout")
    r = client.post("/api/auth/login", json={"username": "ann", "password": "ann12345678"})
    assert r.status_code == 200, r.text


# --------------------------------------------------------------------------
# Registry
# --------------------------------------------------------------------------

def test_mark_is_idempotent_and_clear_consumes(monkeypatch):
    monkeypatch.setattr(sam_service, "_sam_now", lambda: 1000.0)
    assert sam_service.is_sam_cancelled("rid-1") is False
    sam_service.mark_sam_cancelled("rid-1")
    sam_service.mark_sam_cancelled("rid-1")
    assert sam_service.is_sam_cancelled("rid-1") is True
    assert len(sam_service._sam_cancelled) == 1
    sam_service.clear_sam_cancelled("rid-1")
    assert sam_service.is_sam_cancelled("rid-1") is False
    sam_service.clear_sam_cancelled("rid-1")   # clearing twice is fine
    assert len(sam_service._sam_cancelled) == 0


def test_mark_expires_after_the_ttl(monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(sam_service, "_sam_now", lambda: now[0])
    sam_service.mark_sam_cancelled("rid-ttl", ttl=60.0)
    now[0] = 1059.0
    assert sam_service.is_sam_cancelled("rid-ttl") is True
    now[0] = 1061.0
    assert sam_service.is_sam_cancelled("rid-ttl") is False
    assert "rid-ttl" not in sam_service._sam_cancelled


def test_registry_is_bounded_and_prunes_the_oldest(monkeypatch):
    monkeypatch.setattr(sam_service, "_sam_now", lambda: 2000.0)
    total = sam_service._SAM_CANCEL_MAX + 40
    for i in range(total):
        sam_service.mark_sam_cancelled("rid-%d" % i)
    assert len(sam_service._sam_cancelled) <= sam_service._SAM_CANCEL_MAX
    assert sam_service.is_sam_cancelled("rid-%d" % (total - 1)) is True
    assert sam_service.is_sam_cancelled("rid-0") is False


def test_an_empty_id_is_never_marked():
    sam_service.mark_sam_cancelled("")
    assert sam_service.is_sam_cancelled("") is False
    assert sam_service._sam_cancelled == {}


# --------------------------------------------------------------------------
# Endpoint
# --------------------------------------------------------------------------

def test_unknown_id_is_accepted_and_idempotent(sam_env):
    client, app_mod = sam_env
    iid = _mk_image(app_mod)
    first = client.post("/api/images/%d/sam_cancel" % iid, json={"request_id": "rid-abc"})
    second = client.post("/api/images/%d/sam_cancel" % iid, json={"request_id": "rid-abc"})
    assert first.status_code == 200, first.text
    assert first.json() == {"cancelled": True}
    assert second.status_code == 200
    assert second.json() == {"cancelled": True}
    assert sam_service.is_sam_cancelled("rid-abc") is True


@pytest.mark.parametrize("bad", ["", "a b", "a/b", "a\\b", "a\nb", "x" * 65, "../../etc/passwd"])
def test_a_bad_request_id_is_rejected(sam_env, bad):
    client, app_mod = sam_env
    iid = _mk_image(app_mod)
    r = client.post("/api/images/%d/sam_cancel" % iid, json={"request_id": bad})
    assert r.status_code == 422, (bad, r.status_code, r.text)


def test_a_missing_request_id_is_rejected(sam_env):
    client, app_mod = sam_env
    iid = _mk_image(app_mod)
    assert client.post("/api/images/%d/sam_cancel" % iid, json={}).status_code == 422


def test_cancel_404s_for_an_image_that_does_not_exist(sam_env):
    client, _app = sam_env
    r = client.post("/api/images/999999/sam_cancel", json={"request_id": "rid-gone"})
    assert r.status_code == 404, r.text
    assert sam_service.is_sam_cancelled("rid-gone") is False


def test_both_sam_routes_are_behind_model_inference(sam_team, monkeypatch):
    client, _app_mod, _ann_id = sam_team
    _login_annotator(client)
    import services.auth_service as auth
    # No shipped role lacks `model.inference`, so drop it from the annotator for
    # this test: the 403 then proves the route carries the dependency.
    monkeypatch.setitem(auth.ROLE_PERMISSIONS, "annotator", frozenset({"annotation.write"}))
    cancel = client.post("/api/images/1/sam_cancel", json={"request_id": "rid-auth"})
    predict = client.post("/api/images/1/sam_predict", json={**SAM_BODY, "request_id": "rid-auth"})
    assert cancel.status_code == 403, cancel.text
    assert predict.status_code == 403, predict.text
    assert sam_service.is_sam_cancelled("rid-auth") is False


def test_cancel_refuses_an_image_the_user_cannot_reach(sam_team):
    client, app_mod, _ann_id = sam_team
    iid = _mk_image(app_mod)   # the admin's project
    _login_annotator(client)
    r = client.post("/api/images/%d/sam_cancel" % iid, json={"request_id": "rid-foreign"})
    assert r.status_code == 403, r.text
    assert sam_service.is_sam_cancelled("rid-foreign") is False


# --------------------------------------------------------------------------
# Predict path
# --------------------------------------------------------------------------

def test_a_cancelled_id_never_loads_the_model(sam_env, monkeypatch):
    client, app_mod = sam_env
    iid = _mk_image(app_mod)
    import routers.ml as ml

    def _never(*_args, **_kwargs):
        raise AssertionError("a cancelled request must not load or run the model")

    monkeypatch.setattr(ml, "_get_sam_model", _never)
    monkeypatch.setattr(ml, "_run_sam_predict", _never)
    assert client.post("/api/images/%d/sam_cancel" % iid,
                       json={"request_id": "rid-pre"}).status_code == 200
    r = client.post("/api/images/%d/sam_predict" % iid, json={**SAM_BODY, "request_id": "rid-pre"})
    assert r.status_code == 200, r.text
    assert r.json() == {"found": False, "cancelled": True}
    assert sam_service.is_sam_cancelled("rid-pre") is False   # consumed


def test_a_cancel_that_arrives_mid_run_drops_the_answer(sam_env, monkeypatch):
    client, app_mod = sam_env
    iid = _mk_image(app_mod)
    import routers.ml as ml
    monkeypatch.setattr(ml, "_get_sam_model", lambda _name: object())

    def _run(_model, path, _points, _labels):
        # What the real function does on a warm predictor...
        sam_service._SAM_LAST_IMAGE_KEY = path
        # ...and the client gives up while it is still inside ultralytics.
        sam_service.mark_sam_cancelled("rid-mid")
        return {"bbox_px": (10.0, 10.0, 100.0, 100.0), "score": 0.5, "mask_b64": ""}

    monkeypatch.setattr(ml, "_run_sam_predict", _run)
    r = client.post("/api/images/%d/sam_predict" % iid, json={**SAM_BODY, "request_id": "rid-mid"})
    assert r.status_code == 200, r.text
    assert r.json() == {"found": False, "cancelled": True}
    assert sam_service._SAM_LAST_IMAGE_KEY is None
    assert sam_service.is_sam_cancelled("rid-mid") is False


def test_a_normal_predict_is_unchanged(sam_env, monkeypatch):
    client, app_mod = sam_env
    iid = _mk_image(app_mod)
    import routers.ml as ml
    monkeypatch.setattr(ml, "_get_sam_model", lambda _name: object())
    monkeypatch.setattr(ml, "_run_sam_predict", lambda *_a: {
        "bbox_px": (64.0, 128.0, 320.0, 384.0), "score": 0.91, "mask_b64": "AAA"})
    r = client.post("/api/images/%d/sam_predict" % iid, json=SAM_BODY)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["found"] is True
    assert "cancelled" not in body
    assert body["bbox"] == {"x": 0.1, "y": 0.2, "w": 0.4, "h": 0.4}
    assert body["score"] == 0.91 and body["mask"] == "AAA" and body["model"]


def test_a_normal_predict_with_an_unused_id_is_unchanged(sam_env, monkeypatch):
    client, app_mod = sam_env
    iid = _mk_image(app_mod)
    import routers.ml as ml
    monkeypatch.setattr(ml, "_get_sam_model", lambda _name: object())
    monkeypatch.setattr(ml, "_run_sam_predict", lambda *_a: {
        "bbox_px": (0.0, 0.0, 640.0, 640.0), "score": 0.8, "mask_b64": ""})
    r = client.post("/api/images/%d/sam_predict" % iid, json={**SAM_BODY, "request_id": "rid-fresh"})
    assert r.status_code == 200, r.text
    assert r.json()["found"] is True
    assert sam_service.is_sam_cancelled("rid-fresh") is False


def test_predict_keeps_its_400_shapes(sam_env):
    client, app_mod = sam_env
    iid = _mk_image(app_mod)
    assert client.post("/api/images/%d/sam_predict" % iid, json={"points": []}).status_code == 400
    too_many = {"points": [{"x": 0.1, "y": 0.1}] * 9}
    assert client.post("/api/images/%d/sam_predict" % iid, json=too_many).status_code == 400
    assert client.post("/api/images/999999/sam_predict", json=SAM_BODY).status_code == 404
