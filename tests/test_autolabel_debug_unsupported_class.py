"""Blocker 4 (V16): debug autolabel must 422 on an unsupported class.

With `mode=replace` the endpoint used to delete every editable annotation even
when the active model had no class for the project (`target_ids` empty), so a
replace threw the user's work away and saved nothing. The contract is the same
as `services.ml_service._autolabel_image_with_model` and
`POST /api/images/{id}/autolabel`: 422 before any annotation is read or written.
"""
from datetime import datetime
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient


class _FakeYOLO:
    """Returns a box, but the class name does not match the project's class."""

    names = {0: "person"}

    def __init__(self):
        self.calls = []

    def __call__(self, source, **kwargs):
        self.calls.append({"source": source, **kwargs})
        box = SimpleNamespace(
            cls=[0], conf=[0.9],
            xyxy=[SimpleNamespace(tolist=lambda: [10.0, 10.0, 60.0, 60.0])],
        )
        return [SimpleNamespace(boxes=[box])]


@pytest.fixture
def api():
    import app as app_mod
    return TestClient(app_mod.app)


def _db():
    from app import SessionLocal
    return SessionLocal()


def _mk_image():
    from models import ImageModel, Project
    db = _db()
    try:
        p = Project(name="unsupported_class", created_at=datetime.utcnow(),
                    is_deleted=False, object_class="pig",
                    object_class_source="list")
        db.add(p)
        db.commit()
        db.refresh(p)
        im = ImageModel(project_id=p.id, filename="unsupported.jpg",
                        path="/tmp/_unsupported.jpg", width=640, height=640,
                        is_deleted=False, created_at=datetime.utcnow())
        db.add(im)
        db.commit()
        db.refresh(im)
        return im.id
    finally:
        db.close()


def _mk_annotation(iid, *, frozen=False, x=0.1, y=0.1, w=0.2, h=0.2):
    from models import Annotation, Keypoint
    db = _db()
    try:
        a = Annotation(image_id=iid, x=x, y=y, w=w, h=h, label="pig",
                       confidence=0.5, is_frozen=frozen)
        db.add(a)
        db.commit()
        db.refresh(a)
        db.add(Keypoint(annotation_id=a.id, name="nose", x=0.2, y=0.3,
                        visibility=1.0))
        db.commit()
        return a.id
    finally:
        db.close()


def _rows(iid):
    from models import Annotation, Keypoint
    db = _db()
    try:
        anns = (db.query(Annotation).filter(Annotation.image_id == iid)
                .order_by(Annotation.id).all())
        out = []
        for a in anns:
            kps = sorted(kp.name for kp in db.query(Keypoint)
                         .filter(Keypoint.annotation_id == a.id).all())
            out.append((a.id, a.x, a.y, a.w, a.h, a.label, a.confidence,
                        bool(a.is_frozen), a.behavior, a.animal_id, kps))
        return out
    finally:
        db.close()


def test_replace_with_an_unsupported_class_changes_nothing(api, monkeypatch):
    iid = _mk_image()
    frozen_id = _mk_annotation(iid, frozen=True, x=0.6, y=0.6)
    editable_id = _mk_annotation(iid, x=0.1, y=0.1)
    before = _rows(iid)

    fake = _FakeYOLO()
    import app as app_mod
    monkeypatch.setattr(app_mod, "get_active_model_path", lambda db: "/fake/model.pt")
    monkeypatch.setattr(app_mod, "_get_yolo_model", lambda p: fake)

    r = api.post(f"/api/images/{iid}/autolabel_debug", json={"mode": "replace"})

    assert r.status_code == 422, r.text
    assert "не поддерживается активной моделью" in r.text
    assert _rows(iid) == before, "annotations/keypoints/frozen flags must be untouched"
    assert {row[0] for row in before} == {frozen_id, editable_id}
    assert fake.calls == [], "the model must not run before the class check"


def test_add_with_an_unsupported_class_is_rejected_too(api, monkeypatch):
    iid = _mk_image()
    _mk_annotation(iid, x=0.1, y=0.1)
    before = _rows(iid)

    fake = _FakeYOLO()
    import app as app_mod
    monkeypatch.setattr(app_mod, "get_active_model_path", lambda db: "/fake/model.pt")
    monkeypatch.setattr(app_mod, "_get_yolo_model", lambda p: fake)

    r = api.post(f"/api/images/{iid}/autolabel_debug", json={"mode": "add"})
    assert r.status_code == 422, r.text
    assert _rows(iid) == before
