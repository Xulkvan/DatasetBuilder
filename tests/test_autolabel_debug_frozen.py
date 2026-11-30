"""P2-138 - debug autolabel in `replace` mode must keep the frozen annotations.

The contract this file protects:

* `/api/images/{id}/autolabel_debug` with `mode=replace` deletes only the
  **editable** annotations, exactly like the regular autolabel
  (`services.ml_service._save_autolabel_no_commit`).
* A frozen annotation survives with its keypoints, `saved_boxes` reports it
  (`frozen: true`) so the client keeps it in `State.boxes`, and the following
  save (an upsert of the ids the client sends) does not delete it.
* `mode=add` is unchanged: it only appends.

Before the fix the endpoint ran `db.query(Annotation).filter(image_id == ...)
.delete()`, so the frozen rows went away and the FK `ondelete="CASCADE"` took
their keypoints with them. `git stash`-free negative control: restore that
delete and `test_replace_preserves_the_frozen_box_and_its_keypoints` turns red.
"""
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
    """Every box is returned regardless of `conf`; the endpoint filters."""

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


def _mk_image(db, pid, path="/tmp/_p2138.jpg", fname="p2138.jpg"):
    from models import ImageModel
    im = ImageModel(project_id=pid, filename=fname, path=path,
                    width=640, height=640, is_deleted=False,
                    created_at=datetime.utcnow())
    db.add(im)
    db.commit()
    db.refresh(im)
    return im.id


def _mk_annotation(db, iid, *, frozen=False, confidence=None,
                   x=0.1, y=0.1, w=0.2, h=0.2):
    from models import Annotation
    a = Annotation(image_id=iid, x=x, y=y, w=w, h=h, label="pig",
                   confidence=confidence, is_frozen=frozen)
    db.add(a)
    db.commit()
    db.refresh(a)
    return a.id


def _mk_keypoint(db, ann_id, name="nose", x=0.2, y=0.3):
    from models import Keypoint
    kp = Keypoint(annotation_id=ann_id, name=name, x=x, y=y, visibility=1.0)
    db.add(kp)
    db.commit()
    db.refresh(kp)
    return kp.id


def _patch_model(monkeypatch, fake):
    import app as app_mod
    monkeypatch.setattr(app_mod, "get_active_model_path", lambda db: "/fake/model.pt")
    monkeypatch.setattr(app_mod, "_get_yolo_model", lambda p: fake)


def _rows(iid):
    """(annotation id, frozen, confidence, x, y) for one image, oldest first."""
    from models import Annotation
    db = _db()
    try:
        return [
            (a.id, bool(a.is_frozen), a.confidence, a.x, a.y)
            for a in db.query(Annotation)
            .filter(Annotation.image_id == iid)
            .order_by(Annotation.id)
            .all()
        ]
    finally:
        db.close()


def _keypoint_names(ann_id):
    from models import Keypoint
    db = _db()
    try:
        return sorted(kp.name for kp in db.query(Keypoint)
                      .filter(Keypoint.annotation_id == ann_id).all())
    finally:
        db.close()


# ---------------------------------------------------------------------------
# replace
# ---------------------------------------------------------------------------
class TestDebugReplaceKeepsFrozen:
    def test_replace_preserves_the_frozen_box_and_its_keypoints(self, api, monkeypatch):
        db = _db()
        try:
            pid = _mk_project(db, "p2138_replace", conf=0.6)
            iid = _mk_image(db, pid)
            frozen_id = _mk_annotation(db, iid, frozen=True, x=0.6, y=0.6)
            _mk_keypoint(db, frozen_id, "nose", 0.7, 0.7)
            _mk_keypoint(db, frozen_id, "tail_base", 0.8, 0.8)
            editable_id = _mk_annotation(db, iid, confidence=0.9, x=0.1, y=0.1)
            _mk_keypoint(db, editable_id, "nose", 0.1, 0.1)
        finally:
            db.close()

        fake = _FakeYOLO([_fake_box(0, 0.80, [10, 10, 60, 60])])
        _patch_model(monkeypatch, fake)

        r = api.post(f"/api/images/{iid}/autolabel_debug", json={"mode": "replace"})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["mode"] == "replace"

        # The frozen row is still there, with both keypoints; the editable row
        # and its keypoint are gone and the new detection took their place.
        assert _keypoint_names(frozen_id) == ["nose", "tail_base"]
        rows = _rows(iid)
        assert len(rows) == 2, rows
        # The editable row's id may come back (SQLite reuses the rowid after the
        # delete — the very reason P2-089 exists), so the edit is proven by the
        # geometry and the confidence, not by the id.
        assert [row[1] for row in rows] == [True, False], rows
        assert rows[0][0] == frozen_id
        assert (rows[0][3], rows[0][4]) == (0.6, 0.6)
        assert round(rows[1][2], 2) == 0.8
        assert abs(rows[1][3] - 0.1) > 1e-6, rows[1]
        assert _keypoint_names(rows[1][0]) == []

        # `saved_boxes` carries the frozen row first (id order) so the client
        # keeps it, and reports the freshly saved detection after it.
        saved = body["saved_boxes"]
        assert len(saved) == 2, saved
        assert saved[0]["id"] == frozen_id
        assert saved[0]["frozen"] is True
        assert sorted(kp["name"] for kp in saved[0]["keypoints"]) == ["nose", "tail_base"]
        assert saved[1]["frozen"] is False
        assert round(saved[1]["confidence"], 2) == 0.8
        assert body["added"] == 1

    def test_the_following_save_keeps_the_frozen_box(self, api, monkeypatch):
        """The client saves `saved_boxes` back; the upsert must not drop it."""
        db = _db()
        try:
            pid = _mk_project(db, "p2138_resave", conf=0.6)
            iid = _mk_image(db, pid, fname="resave.jpg")
            frozen_id = _mk_annotation(db, iid, frozen=True, x=0.6, y=0.6)
            _mk_keypoint(db, frozen_id, "nose", 0.7, 0.7)
        finally:
            db.close()

        fake = _FakeYOLO([_fake_box(0, 0.80, [10, 10, 60, 60])])
        _patch_model(monkeypatch, fake)
        body = api.post(f"/api/images/{iid}/autolabel_debug",
                        json={"mode": "replace"}).json()

        # What the client actually POSTs: every `saved_boxes` row with its id
        # and its keypoints (`State.boxes` -> `selectForSave`).
        payload = {
            "boxes": [
                {k: b[k] for k in ("id", "x", "y", "w", "h", "label",
                                   "confidence", "frozen", "keypoints")}
                for b in body["saved_boxes"]
            ]
        }
        r = api.post(f"/api/images/{iid}/annotations", json=payload["boxes"])
        assert r.status_code == 200, r.text

        rows = _rows(iid)
        assert frozen_id in [row[0] for row in rows], rows
        assert _keypoint_names(frozen_id) == ["nose"]
        assert len(rows) == 2, rows

    def test_editable_boxes_are_replaced_not_kept(self, api, monkeypatch):
        db = _db()
        try:
            pid = _mk_project(db, "p2138_editable", conf=0.6)
            iid = _mk_image(db, pid, fname="editable.jpg")
            _mk_annotation(db, iid, confidence=0.95, x=0.3, y=0.3)
            _mk_annotation(db, iid, confidence=None, x=0.4, y=0.4)
        finally:
            db.close()

        fake = _FakeYOLO([_fake_box(0, 0.80, [10, 10, 60, 60])])
        _patch_model(monkeypatch, fake)
        body = api.post(f"/api/images/{iid}/autolabel_debug",
                        json={"mode": "replace"}).json()
        assert len(body["saved_boxes"]) == 1, body["saved_boxes"]
        assert body["saved_boxes"][0]["frozen"] is False
        assert round(body["saved_boxes"][0]["confidence"], 2) == 0.8


# ---------------------------------------------------------------------------
# add is untouched
# ---------------------------------------------------------------------------
class TestDebugAddUnchanged:
    def test_add_appends_and_keeps_frozen_and_editable(self, api, monkeypatch):
        db = _db()
        try:
            pid = _mk_project(db, "p2138_add", conf=0.6)
            iid = _mk_image(db, pid, fname="add.jpg")
            frozen_id = _mk_annotation(db, iid, frozen=True, x=0.6, y=0.6)
            _mk_keypoint(db, frozen_id, "nose", 0.7, 0.7)
            _mk_annotation(db, iid, confidence=0.9, x=0.3, y=0.3)
        finally:
            db.close()

        fake = _FakeYOLO([_fake_box(0, 0.80, [10, 10, 60, 60])])
        _patch_model(monkeypatch, fake)
        body = api.post(f"/api/images/{iid}/autolabel_debug",
                        json={"mode": "add"}).json()

        assert body["added"] == 1
        assert len(body["saved_boxes"]) == 3
        assert _keypoint_names(frozen_id) == ["nose"]
