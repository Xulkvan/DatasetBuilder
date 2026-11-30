"""W8 - per-project autolabel confidence threshold (owner item 1).

The contract this file protects:

* `Project.min_confidence` is NULL for "inherit the global 0.25"; the project
  settings API reads and writes it inside `[0.05, 0.95]` and can clear it.
* Every inference path resolves the same value through
  `services.ml_service.project_conf`: single image, batch worker, pipeline stage
  and debug.
* Debug autolabel may *display* target detections down to `DEBUG_CONF_FLOOR`
  but saves only `confidence >= threshold`; `below_threshold` tells the client
  how many frames it must paint and never persist.
* A manual box (`confidence is NULL`) is never dropped by the threshold.
"""
import sys
import types
from datetime import datetime
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient


# ---------------------------------------------------------------------------
# fakes
# ---------------------------------------------------------------------------
def _fake_box(cls_id, conf, xyxy):
    return SimpleNamespace(
        cls=[cls_id],
        conf=[conf],
        xyxy=[SimpleNamespace(tolist=lambda: list(xyxy))],
    )


class _FakeResult:
    def __init__(self, boxes):
        self.boxes = boxes


class _FakeYOLO:
    """Records every call. Returns *all* boxes regardless of `conf`, so a test
    can prove the endpoint - not the model - enforces the threshold."""

    names = {0: "pig", 1: "person"}

    def __init__(self, boxes=None):
        self._boxes = boxes or []
        self.calls = []

    def __call__(self, source, **kwargs):
        self.calls.append({"source": source, **kwargs})
        return [_FakeResult(self._boxes)]


# ---------------------------------------------------------------------------
# fixtures / helpers
# ---------------------------------------------------------------------------
@pytest.fixture
def api():
    """The app on the suite's isolated DB (conftest sets AUTH_MODE=local,
    CSRF bypass and a temp DB before the first import)."""
    import app as app_mod
    return TestClient(app_mod.app)


def _db():
    from app import SessionLocal
    return SessionLocal()


def _mk_project(db, name, conf=None):
    from models import Project
    p = Project(name=name, created_at=datetime.utcnow(), is_deleted=False,
                object_class="pig", object_class_source="list",
                min_confidence=conf)
    db.add(p)
    db.commit()
    db.refresh(p)
    return p.id


def _mk_image(db, pid, path="/tmp/_w8_a.jpg", fname="a.jpg"):
    from models import ImageModel
    im = ImageModel(project_id=pid, filename=fname, path=path,
                    width=640, height=640, is_deleted=False,
                    created_at=datetime.utcnow())
    db.add(im)
    db.commit()
    db.refresh(im)
    return im.id


def _mk_annotation(db, iid, confidence=None, x=0.1, y=0.1):
    from models import Annotation
    a = Annotation(image_id=iid, x=x, y=y, w=0.2, h=0.2, label="pig",
                   confidence=confidence)
    db.add(a)
    db.commit()
    db.refresh(a)
    return a.id


# ---------------------------------------------------------------------------
# settings API
# ---------------------------------------------------------------------------
class TestProjectSettings:
    def test_list_and_info_expose_min_confidence(self, api):
        db = _db()
        try:
            pid = _mk_project(db, "w8_list")
        finally:
            db.close()

        rows = api.get("/api/projects").json()
        row = next(r for r in rows if r["id"] == pid)
        assert "min_confidence" in row
        assert row["min_confidence"] is None

        info = api.get(f"/api/projects/{pid}/info").json()
        assert info["min_confidence"] is None

    def test_patch_sets_and_returns_min_confidence(self, api):
        db = _db()
        try:
            pid = _mk_project(db, "w8_patch")
        finally:
            db.close()

        r = api.patch(f"/api/projects/{pid}/settings",
                      json={"min_confidence": 0.6})
        assert r.status_code == 200, r.text
        assert r.json()["min_confidence"] == 0.6
        assert api.get(f"/api/projects/{pid}/info").json()["min_confidence"] == 0.6

    def test_patch_rounds_to_percent(self, api):
        db = _db()
        try:
            pid = _mk_project(db, "w8_round")
        finally:
            db.close()
        r = api.patch(f"/api/projects/{pid}/settings",
                      json={"min_confidence": 0.6000000001})
        assert r.status_code == 200, r.text
        assert r.json()["min_confidence"] == 0.6

    def test_clear_min_confidence_restores_inherit(self, api):
        db = _db()
        try:
            pid = _mk_project(db, "w8_clear", conf=0.7)
        finally:
            db.close()
        r = api.patch(f"/api/projects/{pid}/settings",
                      json={"clear_min_confidence": True})
        assert r.status_code == 200, r.text
        assert r.json()["min_confidence"] is None
        assert api.get(f"/api/projects/{pid}/info").json()["min_confidence"] is None

    def test_unchanged_value_is_a_noop(self, api):
        db = _db()
        try:
            pid = _mk_project(db, "w8_noop", conf=0.6)
        finally:
            db.close()
        r = api.patch(f"/api/projects/{pid}/settings",
                      json={"min_confidence": 0.6})
        assert r.status_code == 200, r.text
        assert r.json() == {"status": "noop"}

    @pytest.mark.parametrize("value", [-0.5, 0.0, 0.01, 0.049, 0.951, 1.0, 5])
    def test_out_of_range_is_rejected(self, api, value):
        db = _db()
        try:
            pid = _mk_project(db, f"w8_bad_{value}")
        finally:
            db.close()
        r = api.patch(f"/api/projects/{pid}/settings",
                      json={"min_confidence": value})
        assert r.status_code == 400, r.text
        assert "invalidMinConfidence" in r.text
        assert api.get(f"/api/projects/{pid}/info").json()["min_confidence"] is None

    @pytest.mark.parametrize("value", [0.05, 0.25, 0.95])
    def test_bounds_are_accepted(self, api, value):
        db = _db()
        try:
            pid = _mk_project(db, f"w8_ok_{value}")
        finally:
            db.close()
        r = api.patch(f"/api/projects/{pid}/settings",
                      json={"min_confidence": value})
        assert r.status_code == 200, r.text
        assert r.json()["min_confidence"] == value

    def test_created_project_inherits_the_default(self, api):
        r = api.post("/api/projects", data={"name": "w8_created",
                                            "object_class": "pig",
                                            "object_class_source": "list"})
        assert r.status_code == 200, r.text
        pid = r.json()["id"]
        assert api.get(f"/api/projects/{pid}/info").json()["min_confidence"] is None


# ---------------------------------------------------------------------------
# threshold resolution
# ---------------------------------------------------------------------------
class TestProjectConf:
    def test_inherits_the_global_default(self):
        from config import CONF_THRESHOLD
        from services.ml_service import project_conf
        assert project_conf(SimpleNamespace(min_confidence=None)) == CONF_THRESHOLD
        assert project_conf(SimpleNamespace()) == CONF_THRESHOLD
        assert project_conf(None) == CONF_THRESHOLD

    def test_uses_the_project_value(self):
        from services.ml_service import project_conf
        assert project_conf(SimpleNamespace(min_confidence=0.6)) == 0.6
        assert project_conf(SimpleNamespace(min_confidence=0.05)) == 0.05

    def test_garbage_falls_back_to_the_default(self):
        from config import CONF_THRESHOLD
        from services.ml_service import project_conf
        assert project_conf(SimpleNamespace(min_confidence="oops")) == CONF_THRESHOLD


# ---------------------------------------------------------------------------
# single-image autolabel
# ---------------------------------------------------------------------------
class TestSingleAutolabel:
    def test_uses_the_project_threshold(self):
        from services.ml_service import _autolabel_image_with_model
        db = _db()
        try:
            pid = _mk_project(db, "w8_single", conf=0.6)
            iid = _mk_image(db, pid)
            fake = _FakeYOLO([_fake_box(0, 0.9, [10, 10, 60, 60])])
            img = SimpleNamespace(id=iid, path="/tmp/_w8_a.jpg",
                                  width=640, height=640)
            project = SimpleNamespace(object_class="pig", min_confidence=0.6)
            _autolabel_image_with_model(db, img, fake, project, mode="add")
            assert fake.calls[0]["conf"] == 0.6
        finally:
            db.close()

    def test_inherits_when_the_project_has_no_value(self):
        from config import CONF_THRESHOLD
        from services.ml_service import _autolabel_image_with_model
        db = _db()
        try:
            pid = _mk_project(db, "w8_single_inherit")
            iid = _mk_image(db, pid, fname="b.jpg")
            fake = _FakeYOLO([])
            img = SimpleNamespace(id=iid, path="/tmp/_w8_b.jpg",
                                  width=640, height=640)
            project = SimpleNamespace(object_class="pig", min_confidence=None)
            _autolabel_image_with_model(db, img, fake, project, mode="add")
            assert fake.calls[0]["conf"] == CONF_THRESHOLD
        finally:
            db.close()

    def test_explicit_conf_wins(self):
        from services.ml_service import _autolabel_image_with_model
        db = _db()
        try:
            pid = _mk_project(db, "w8_single_explicit", conf=0.6)
            iid = _mk_image(db, pid, fname="c.jpg")
            fake = _FakeYOLO([])
            img = SimpleNamespace(id=iid, path="/tmp/_w8_c.jpg",
                                  width=640, height=640)
            project = SimpleNamespace(object_class="pig", min_confidence=0.6)
            _autolabel_image_with_model(db, img, fake, project, conf=0.9)
            assert fake.calls[0]["conf"] == 0.9
        finally:
            db.close()


# ---------------------------------------------------------------------------
# batch worker and pipeline stage
# ---------------------------------------------------------------------------
class TestBatchAndPipeline:
    def test_batch_worker_passes_the_project_threshold(self, monkeypatch, tmp_path):
        from routers import autolabel_batch as ab

        image_path = tmp_path / "batch.jpg"
        image_path.write_bytes(b"jpeg")
        db = _db()
        try:
            pid = _mk_project(db, "w8_batch", conf=0.6)
            iid = _mk_image(db, pid, path=str(image_path), fname="batch.jpg")
        finally:
            db.close()

        class _Model:
            names = {0: "pig"}

        captured = {}

        def _predict(paths, model, W, H, ids, label, conf=None, tta=False):
            captured["conf"] = conf
            return [[{"x": 0.1, "y": 0.1, "w": 0.2, "h": 0.2,
                      "label": label, "confidence": 0.9}] for _ in paths]

        monkeypatch.setattr(ab, "_get_yolo_model", lambda p: _Model())
        monkeypatch.setattr(ab, "_autolabel_batch_predict", _predict)
        # `_batch_worker` builds `YOLO(model_path)` itself; a fake module keeps
        # the fast suite free of the real (heavy) ultralytics import.
        fake_ultralytics = types.ModuleType("ultralytics")
        fake_ultralytics.YOLO = lambda p: _Model()  # type: ignore[attr-defined]
        monkeypatch.setitem(sys.modules, "ultralytics", fake_ultralytics)
        try:
            ab._batch_worker([iid], "/fake/model.pt", pid, mode="add")
        finally:
            with ab.BATCH_LOCK:
                ab.BATCH_STATE["status"] = "idle"

        assert captured["conf"] == 0.6

    def test_pipeline_stage_passes_the_project_threshold(self, monkeypatch, tmp_path):
        import services.pipeline_service as ps

        image_path = tmp_path / "pipeline.jpg"
        image_path.write_bytes(b"jpeg")
        db = _db()
        try:
            pid = _mk_project(db, "w8_pipeline", conf=0.6)
            _mk_image(db, pid, path=str(image_path), fname="pipeline.jpg")

            class _Model:
                names = {0: "pig"}

            captured = {}

            def _predict(paths, model, W, H, ids, label, conf=None, tta=False):
                captured["conf"] = conf
                return [[] for _ in paths]

            monkeypatch.setattr(ps, "get_active_model_path", lambda d: "/fake/model.pt")
            monkeypatch.setattr(ps, "_get_yolo_model", lambda p: _Model())
            monkeypatch.setattr(ps, "_autolabel_batch_predict", _predict)
            assert ps._stage_autolabel(db, pid, mode="add") == "done"
            assert captured["conf"] == 0.6
        finally:
            db.close()


# ---------------------------------------------------------------------------
# debug autolabel
# ---------------------------------------------------------------------------
def _patch_model(monkeypatch, fake):
    import app as app_mod
    monkeypatch.setattr(app_mod, "get_active_model_path", lambda db: "/fake/model.pt")
    monkeypatch.setattr(app_mod, "_get_yolo_model", lambda p: fake)


class TestDebugAutolabel:
    def test_saves_only_above_threshold_and_reports_the_rest(self, api, monkeypatch):
        db = _db()
        try:
            pid = _mk_project(db, "w8_debug", conf=0.6)
            iid = _mk_image(db, pid)
        finally:
            db.close()

        fake = _FakeYOLO([
            _fake_box(0, 0.90, [10, 10, 60, 60]),      # pig, above
            _fake_box(0, 0.40, [100, 100, 140, 140]),  # pig, below
            _fake_box(0, 0.10, [200, 200, 240, 240]),  # pig, below
            _fake_box(1, 0.30, [300, 300, 340, 340]),  # person (non-target)
        ])
        _patch_model(monkeypatch, fake)

        r = api.post(f"/api/images/{iid}/autolabel_debug", json={"mode": "add"})
        assert r.status_code == 200, r.text
        body = r.json()

        # the model is asked for everything down to the debug floor
        assert fake.calls[0]["conf"] == 0.05
        assert body["threshold"] == 0.6
        assert body["debug_floor"] == 0.05

        # all four detections are returned, the two weak pigs are flagged
        assert body["total"] == 4
        assert body["below_threshold"] == 2
        flagged = [d for d in body["detections"] if d["below_threshold"]]
        assert len(flagged) == 2
        assert all(d["is_target"] for d in flagged)
        assert sorted(round(d["confidence"], 2) for d in flagged) == [0.1, 0.4]
        assert body["target_count"] == 1

        # only the 0.90 box reached the database
        assert [round(b["confidence"], 2) for b in body["saved_boxes"]] == [0.9]
        db = _db()
        try:
            from models import Annotation
            rows = db.query(Annotation).filter(Annotation.image_id == iid).all()
            assert [round(a.confidence, 2) for a in rows] == [0.9]
        finally:
            db.close()

    def test_replace_mode_never_saves_below_threshold(self, api, monkeypatch):
        db = _db()
        try:
            pid = _mk_project(db, "w8_debug_replace", conf=0.6)
            iid = _mk_image(db, pid, fname="r.jpg")
            _mk_annotation(db, iid, confidence=0.9)
        finally:
            db.close()

        fake = _FakeYOLO([
            _fake_box(0, 0.80, [10, 10, 60, 60]),
            _fake_box(0, 0.30, [100, 100, 140, 140]),
        ])
        _patch_model(monkeypatch, fake)

        r = api.post(f"/api/images/{iid}/autolabel_debug",
                     json={"mode": "replace"})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["below_threshold"] == 1
        assert [round(b["confidence"], 2) for b in body["saved_boxes"]] == [0.8]

    def test_manual_box_survives(self, api, monkeypatch):
        db = _db()
        try:
            pid = _mk_project(db, "w8_debug_manual", conf=0.6)
            iid = _mk_image(db, pid, fname="m.jpg")
            _mk_annotation(db, iid, confidence=None, x=0.6, y=0.6)
        finally:
            db.close()

        fake = _FakeYOLO([
            _fake_box(0, 0.90, [10, 10, 60, 60]),
            _fake_box(0, 0.20, [200, 200, 240, 240]),  # far from the manual box
        ])
        _patch_model(monkeypatch, fake)

        r = api.post(f"/api/images/{iid}/autolabel_debug", json={"mode": "add"})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["added"] == 1

        confidences = sorted(
            (b["confidence"] is None, round(b["confidence"] or 0, 2))
            for b in body["saved_boxes"]
        )
        assert confidences == [(False, 0.9), (True, 0.0)], body["saved_boxes"]

    def test_project_without_value_uses_the_global_default(self, api, monkeypatch):
        from config import CONF_THRESHOLD
        db = _db()
        try:
            pid = _mk_project(db, "w8_debug_default")
            iid = _mk_image(db, pid, fname="d.jpg")
        finally:
            db.close()

        fake = _FakeYOLO([_fake_box(0, 0.90, [10, 10, 60, 60])])
        _patch_model(monkeypatch, fake)

        r = api.post(f"/api/images/{iid}/autolabel_debug", json={"mode": "add"})
        assert r.status_code == 200, r.text
        assert r.json()["threshold"] == CONF_THRESHOLD
        assert fake.calls[0]["conf"] == 0.05
