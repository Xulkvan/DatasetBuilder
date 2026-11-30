"""IDOR coverage for autolabel (V16 release blocker 1).

Team mode: an annotator must not run the debug autolabel on a foreign image or
start a batch over ids they cannot reach, and a mixed-project batch must be
rejected before any state changes or a worker thread starts.

The access gate runs before any model work, so these tests never load YOLO:
where a request is allowed to continue it is handed a stub model.
"""
from datetime import datetime
from types import SimpleNamespace

import importlib

import pytest
from fastapi.testclient import TestClient

try:  # pytest imports tests as a package (tests/__init__.py)
    from ._auth_db_cleanup import clear_auth_state
except ImportError:  # `tests/` itself is on sys.path
    from _auth_db_cleanup import clear_auth_state


class _StubYOLO:
    """No detections; the endpoint's bookkeeping still runs."""

    names = {0: "pig", 1: "person"}

    def __init__(self):
        self.calls = []

    def __call__(self, source, **kwargs):
        self.calls.append({"source": source, **kwargs})
        return [SimpleNamespace(boxes=[])]


def _reload(monkeypatch, tmp_path, mode):
    monkeypatch.setenv("AUTH_MODE", mode)
    monkeypatch.setenv("DB_ENGINE", "sqlite")
    monkeypatch.setenv("DB_PATH", str(tmp_path / "autolabel_access.db"))
    monkeypatch.setenv("DATA_ROOT", str(tmp_path))
    import config as _cfg
    importlib.reload(_cfg)
    import app as app_mod
    importlib.reload(app_mod)
    return TestClient(app_mod.app, headers={"X-Requested-With": "DatasetBuilder"}), app_mod


@pytest.fixture(autouse=True)
def _reset_batch_state():
    from routers import autolabel_batch as ab
    with ab.BATCH_LOCK:
        ab.BATCH_STATE["status"] = "idle"
        ab.BATCH_STATE["project_id"] = None
        ab.BATCH_STATE["total"] = 0
        ab.BATCH_STATE["done"] = 0
        ab.BATCH_STATE["failed"] = 0
    ab.BATCH_THREAD = None
    clear_auth_state()
    yield
    with ab.BATCH_LOCK:
        ab.BATCH_STATE["status"] = "idle"
    ab.BATCH_THREAD = None
    # Leave the shared test DB as clean as we found it: otherwise the setup
    # tests further down see an admin that is already there.
    clear_auth_state()


@pytest.fixture
def ctx(monkeypatch, tmp_path, clean_auth_db):
    client, app_mod = _reload(monkeypatch, tmp_path, "team")
    assert client.post("/api/setup/admin",
                       json={"username": "admin", "password": "admin12345678"}
                       ).status_code == 200
    ann = client.post("/api/users", json={
        "username": "ann", "password": "ann12345678", "role": "annotator"})
    assert ann.status_code == 200, ann.text
    bob = client.post("/api/users", json={
        "username": "bob", "password": "bob12345678", "role": "annotator"})
    assert bob.status_code == 200, bob.text
    ann_id = ann.json()["id"]
    bob_id = bob.json()["id"]

    def mk_project(name):
        r = client.post("/api/projects", data={"name": name, "object_class": "pig"})
        assert r.status_code == 200, r.text
        return r.json()["id"]

    p_foreign = mk_project("idor_foreign")
    p_ann = mk_project("idor_ann")
    p_shared = mk_project("idor_shared")

    db = app_mod.SessionLocal()
    try:
        # p_shared is reachable for ann directly, but its image belongs to bob.
        from models import UserProjectAccess
        db.add(UserProjectAccess(user_id=ann_id, project_id=p_shared))
        db.commit()
    finally:
        db.close()

    img_foreign = _mk_image(app_mod, p_foreign, "foreign.jpg")
    img_ann = _mk_image(app_mod, p_ann, "ann.jpg", assigned_to=ann_id)
    img_bob = _mk_image(app_mod, p_shared, "bob.jpg", assigned_to=bob_id)
    return SimpleNamespace(
        client=client, app_mod=app_mod, ann_id=ann_id, bob_id=bob_id,
        p_foreign=p_foreign, p_ann=p_ann, p_shared=p_shared,
        img_foreign=img_foreign, img_ann=img_ann, img_bob=img_bob,
    )


def _mk_image(app_mod, project_id, filename, assigned_to=None):
    db = app_mod.SessionLocal()
    try:
        im = app_mod.ImageModel(
            project_id=project_id, filename=filename,
            path=str(project_id) + "/" + filename,
            width=640, height=640, is_deleted=False,
            assigned_to=assigned_to, created_at=datetime.utcnow(),
        )
        db.add(im)
        db.commit()
        db.refresh(im)
        return im.id
    finally:
        db.close()


def _login_annotator(client, username="ann", password="ann12345678"):
    client.post("/api/auth/logout")
    r = client.post("/api/auth/login", json={"username": username, "password": password})
    assert r.status_code == 200, r.text


# ---------------------------------------------------------------------------
# autolabel_debug
# ---------------------------------------------------------------------------
def test_debug_denied_for_an_image_in_a_foreign_project(ctx):
    _login_annotator(ctx.client)
    r = ctx.client.post(f"/api/images/{ctx.img_foreign}/autolabel_debug",
                        json={"mode": "add"})
    assert r.status_code == 403, r.text


def test_debug_denied_for_an_image_assigned_to_another_annotator(ctx):
    _login_annotator(ctx.client)
    r = ctx.client.post(f"/api/images/{ctx.img_bob}/autolabel_debug",
                        json={"mode": "replace"})
    assert r.status_code == 403, r.text


def test_debug_allowed_for_an_own_image(ctx, monkeypatch):
    _login_annotator(ctx.client)
    fake = _StubYOLO()
    monkeypatch.setattr(ctx.app_mod, "get_active_model_path",
                        lambda db: "/fake/model.pt")
    monkeypatch.setattr(ctx.app_mod, "_get_yolo_model", lambda p: fake)
    r = ctx.client.post(f"/api/images/{ctx.img_ann}/autolabel_debug",
                        json={"mode": "add"})
    # Access passed: the stub model was actually called and the endpoint answered.
    assert r.status_code == 200, r.text
    assert fake.calls, "the access gate must not block an own image"


# ---------------------------------------------------------------------------
# batch start
# ---------------------------------------------------------------------------
def test_batch_denied_for_a_foreign_project(ctx):
    _login_annotator(ctx.client)
    r = ctx.client.post("/api/autolabel/batch/start", json={
        "project_id": ctx.p_foreign, "image_ids": [ctx.img_foreign]})
    assert r.status_code == 403, r.text
    from routers import autolabel_batch as ab
    assert ab.BATCH_STATE["status"] == "idle"


def test_batch_denied_for_a_foreign_image_and_state_stays_idle(ctx, monkeypatch):
    from routers import autolabel_batch as ab
    monkeypatch.setattr(ab, "_batch_worker",
                        lambda *a, **k: pytest.fail("worker must not start"))
    _login_annotator(ctx.client)
    r = ctx.client.post("/api/autolabel/batch/start", json={
        "project_id": ctx.p_ann, "image_ids": [ctx.img_foreign]})
    assert r.status_code == 403, r.text
    assert ab.BATCH_STATE["status"] == "idle", ab.BATCH_STATE


def test_batch_rejects_mixed_projects(ctx, monkeypatch):
    from routers import autolabel_batch as ab
    monkeypatch.setattr(ab, "_batch_worker",
                        lambda *a, **k: pytest.fail("worker must not start"))
    # Admin: project access passes for both, the membership check then rejects.
    r = ctx.client.post("/api/autolabel/batch/start", json={
        "project_id": ctx.p_foreign,
        "image_ids": [ctx.img_foreign, ctx.img_ann]})
    assert r.status_code == 400, r.text
    assert r.json()["detail"].get("key") == "error.imageNotInProject", r.text
    assert ab.BATCH_STATE["status"] == "idle", ab.BATCH_STATE


def test_batch_allowed_for_a_permitted_user(ctx, monkeypatch):
    from routers import autolabel_batch as ab
    started = []
    monkeypatch.setattr(ab, "get_active_model_path", lambda db: "/fake/model.pt")
    monkeypatch.setattr(ab, "_get_yolo_model", lambda p: _StubYOLO())
    monkeypatch.setattr(ab, "_batch_worker",
                        lambda ids, *a, **k: started.append(list(ids)))
    r = ctx.client.post("/api/autolabel/batch/start", json={
        "project_id": ctx.p_foreign,
        "image_ids": [ctx.img_foreign], "mode": "add"})
    assert r.status_code == 200, r.text
    if ab.BATCH_THREAD is not None:
        ab.BATCH_THREAD.join(2)
    assert started == [[ctx.img_foreign]], started


def test_local_mode_batch_still_works(monkeypatch, tmp_path, clean_auth_db):
    from routers import autolabel_batch as ab
    client, app_mod = _reload(monkeypatch, tmp_path, "local")
    pid = client.post("/api/projects", data={"name": "idor_local",
                                            "object_class": "pig"}).json()["id"]
    iid = _mk_image(app_mod, pid, "local.jpg")
    started = []
    monkeypatch.setattr(ab, "get_active_model_path", lambda db: "/fake/model.pt")
    monkeypatch.setattr(ab, "_get_yolo_model", lambda p: _StubYOLO())
    monkeypatch.setattr(ab, "_batch_worker", lambda ids, *a, **k: started.append(ids))
    r = client.post("/api/autolabel/batch/start",
                    json={"project_id": pid, "image_ids": [iid]})
    assert r.status_code == 200, r.text
    if ab.BATCH_THREAD is not None:
        ab.BATCH_THREAD.join(2)
    assert started
