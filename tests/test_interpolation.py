"""V16.1.0 interpolation contract: GET candidates and POST apply.

Covers plan §9.1 plus the reason matrix of §6.6 and the fail-closed rules of
§6.3: the range is resolved server-side from one ``annotation_id``, an
annotator never writes through a hidden frame, and an id from another project
is a 404 that touches nothing.

Note on ``overwrite``: with the plan's own counterpart rule (nearest frame that
carries the ``animal_id``) an intermediate frame cannot carry that id in a
single request — such a frame would be nearer and therefore the endpoint. An
occupied intermediate frame is still reachable when a concurrent apply commits
between this request's neighbour query and its mid-frame query (plan §12), and
from legacy data. Those paths are covered here by stubbing ``_neighbour`` to
pin the endpoint, so the skip/overwrite writer is exercised exactly.
"""
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from app import app, SessionLocal, Project, ImageModel, Annotation, Video, Keypoint
import services.interpolation_service as interpolation_service
from services.interpolation_service import apply_interpolation, build_candidates

client = TestClient(app, headers={"X-Requested-With": "DatasetBuilder"})
LOCAL_USER = {"local": True, "id": 0, "role": "admin"}


# ---------------------------------------------------------------------------
# Row helpers (real rows, isolated test DB from conftest)
# ---------------------------------------------------------------------------

def _mk_project(name):
    db = SessionLocal()
    try:
        p = Project(name=name, created_at=datetime.utcnow(), is_deleted=False,
                    object_class="pig", object_class_source="list")
        db.add(p); db.commit(); db.refresh(p)
        return p.id
    finally:
        db.close()


def _mk_video(pid):
    db = SessionLocal()
    try:
        v = Video(project_id=pid, filename="v.mp4", path="/tmp/_nonexist.mp4",
                  fps=25.0, extract_fps=2.0, is_deleted=False)
        db.add(v); db.commit(); db.refresh(v)
        return v.id
    finally:
        db.close()


def _mk_frame(pid, vid, fidx, assigned_to=None, is_deleted=False):
    db = SessionLocal()
    try:
        im = ImageModel(project_id=pid, filename=f"f{fidx}.jpg",
                        path=f"/tmp/_nonexist_f{fidx}.jpg",
                        width=640, height=640, is_deleted=is_deleted,
                        video_id=vid, frame_index=fidx, assigned_to=assigned_to)
        db.add(im); db.commit(); db.refresh(im)
        return im.id
    finally:
        db.close()


def _mk_user(uid, name):
    """Real user rows: ``images.assigned_to`` has an FK to ``users.id``."""
    db = SessionLocal()
    try:
        from models import User
        if db.get(User, uid) is None:
            db.add(User(id=uid, username=name, password_hash="x",
                        role="annotator", is_active=1,
                        created_at=datetime.utcnow()))
            db.commit()
        return uid
    finally:
        db.close()


def _mk_still(pid, name="still.jpg"):
    """An image that is not a video frame (video_id / frame_index NULL)."""
    db = SessionLocal()
    try:
        im = ImageModel(project_id=pid, filename=name,
                        path=f"/tmp/_nonexist_{name}",
                        width=640, height=640, is_deleted=False)
        db.add(im); db.commit(); db.refresh(im)
        return im.id
    finally:
        db.close()


def _mk_ann(iid, x, y, w, h, aid=1, behavior="eat", label="pig"):
    db = SessionLocal()
    try:
        a = Annotation(image_id=iid, x=x, y=y, w=w, h=h, label=label,
                       confidence=None, is_frozen=False, behavior=behavior,
                       animal_id=aid)
        db.add(a); db.commit(); db.refresh(a)
        return a.id
    finally:
        db.close()


def _mk_kp(ann_id, name, x, y, visibility=1.0):
    db = SessionLocal()
    try:
        k = Keypoint(annotation_id=ann_id, name=name, x=x, y=y,
                     visibility=visibility)
        db.add(k); db.commit(); db.refresh(k)
        return k.id
    finally:
        db.close()


def _snapshot(ann_id):
    db = SessionLocal()
    try:
        a = db.get(Annotation, ann_id)
        return {"x": a.x, "y": a.y, "w": a.w, "h": a.h,
                "behavior": a.behavior, "label": a.label,
                "confidence": a.confidence, "is_frozen": a.is_frozen,
                "animal_id": a.animal_id}
    finally:
        db.close()


def _keypoints(ann_id):
    db = SessionLocal()
    try:
        return {k.name: (k.x, k.y, k.visibility)
                for k in db.query(Keypoint)
                .filter(Keypoint.annotation_id == ann_id).all()}
    finally:
        db.close()


def _annotation_ids(image_id, animal_id=None):
    db = SessionLocal()
    try:
        q = db.query(Annotation.id).filter(Annotation.image_id == image_id)
        if animal_id is not None:
            q = q.filter(Annotation.animal_id == animal_id)
        return [row[0] for row in q.order_by(Annotation.id).all()]
    finally:
        db.close()


def _first_annotation(image_id, animal_id=1):
    ids = _annotation_ids(image_id, animal_id)
    assert ids, f"no annotation on image {image_id}"
    return ids[0]


def _frame_id(vid, fidx):
    db = SessionLocal()
    try:
        row = (db.query(ImageModel.id)
               .filter(ImageModel.video_id == vid,
                       ImageModel.frame_index == fidx)
               .first())
        assert row, f"no frame {fidx} in video {vid}"
        return row[0]
    finally:
        db.close()


def _stub_neighbour(monkeypatch, frame_id, ann_id, direction="prev"):
    """Pin the counterpart so an occupied intermediate frame is reachable."""
    def _fake(db, image, animal_id, wanted, reference, user):
        if wanted != direction:
            return interpolation_service._Neighbour()
        return interpolation_service._Neighbour(
            frame=db.get(ImageModel, frame_id),
            annotation=db.get(Annotation, ann_id),
        )
    monkeypatch.setattr(interpolation_service, "_neighbour", _fake)


# ---------------------------------------------------------------------------
# Apply: geometry, direction, counts, batching
# ---------------------------------------------------------------------------

class TestApplyRange:
    def test_prev_direction_creates_middle_frames(self):
        pid = _mk_project("interpP")
        vid = _mk_video(pid)
        f0 = _mk_frame(pid, vid, 0)
        f1 = _mk_frame(pid, vid, 1)
        f2 = _mk_frame(pid, vid, 2)
        _mk_ann(f0, 0.1, 0.1, 0.2, 0.2)
        ann2 = _mk_ann(f2, 0.3, 0.3, 0.2, 0.2)

        r = client.post(f"/api/projects/{pid}/interpolate", json={
            "annotation_id": ann2, "direction": "prev", "overwrite": False,
        })
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["created"] == 1
        assert body["updated"] == 0
        assert body["skipped"] == 0
        assert body["interpolated_frames"] == 1
        assert body["from_frame"] == 0
        assert body["to_frame"] == 2
        assert body["reason"] is None

        box = _snapshot(_first_annotation(f1))
        assert box["x"] == pytest.approx(0.2)
        assert box["y"] == pytest.approx(0.2)
        assert box["w"] == pytest.approx(0.2)
        assert box["h"] == pytest.approx(0.2)

    def test_next_direction_from_first_frame(self):
        pid = _mk_project("interpNext")
        vid = _mk_video(pid)
        f0 = _mk_frame(pid, vid, 0)
        f1 = _mk_frame(pid, vid, 1)
        f2 = _mk_frame(pid, vid, 2)
        ann0 = _mk_ann(f0, 0.1, 0.1, 0.2, 0.2)
        _mk_ann(f2, 0.3, 0.3, 0.2, 0.2)

        r = client.post(f"/api/projects/{pid}/interpolate", json={
            "annotation_id": ann0, "direction": "next",
        })
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["created"] == 1
        assert body["from_frame"] == 0
        assert body["to_frame"] == 2
        assert _snapshot(_first_annotation(f1))["x"] == pytest.approx(0.2)

    def test_duplicate_animal_id_picks_max_iou(self):
        pid = _mk_project("interpIou")
        vid = _mk_video(pid)
        f0 = _mk_frame(pid, vid, 0)
        f1 = _mk_frame(pid, vid, 1)
        f2 = _mk_frame(pid, vid, 2)
        _mk_ann(f0, 0.05, 0.1, 0.2, 0.2)   # far from the current box
        _mk_ann(f0, 0.50, 0.1, 0.2, 0.2)   # closest by IoU
        current = _mk_ann(f2, 0.60, 0.1, 0.2, 0.2)

        r = client.post(f"/api/projects/{pid}/interpolate", json={
            "annotation_id": current, "direction": "prev",
        })
        assert r.status_code == 200, r.text
        assert r.json()["created"] == 1
        # (0.50 + 0.60) / 2 — the far counterpart would give (0.05 + 0.60) / 2.
        assert _snapshot(_first_annotation(f1))["x"] == pytest.approx(0.55)

    def test_writes_in_chunks(self, monkeypatch):
        monkeypatch.setattr(interpolation_service, "INTERPOLATE_CHUNK", 1)
        pid = _mk_project("interpChunk")
        vid = _mk_video(pid)
        frames = [_mk_frame(pid, vid, i) for i in range(5)]
        ann0 = _mk_ann(frames[0], 0.1, 0.1, 0.2, 0.2)
        _mk_ann(frames[4], 0.5, 0.5, 0.2, 0.2)

        db = SessionLocal()
        try:
            body = apply_interpolation(
                db, project_id=pid, annotation_id=ann0, direction="next",
                overwrite=False, user=LOCAL_USER,
            )
        finally:
            db.close()
        assert body["created"] == 3
        assert body["interpolated_frames"] == 3
        for frame in frames[1:4]:
            assert len(_annotation_ids(frame)) == 1

    def test_chunk_failure_rolls_back_the_whole_range(self, monkeypatch):
        pid = _mk_project("interpRollback")
        vid = _mk_video(pid)
        frames = [_mk_frame(pid, vid, i) for i in range(4)]
        ann0 = _mk_ann(frames[0], 0.1, 0.1, 0.2, 0.2)
        _mk_ann(frames[3], 0.4, 0.4, 0.2, 0.2)

        def _boom(*_a, **_kw):
            raise RuntimeError("keypoint write failed")

        monkeypatch.setattr(interpolation_service, "_upsert_keypoints", _boom)
        db = SessionLocal()
        try:
            with pytest.raises(RuntimeError):
                apply_interpolation(
                    db, project_id=pid, annotation_id=ann0, direction="next",
                    overwrite=False, user=LOCAL_USER,
                )
        finally:
            db.close()
        for frame in frames[1:3]:
            assert _annotation_ids(frame) == []


# ---------------------------------------------------------------------------
# Preview
# ---------------------------------------------------------------------------

class TestCandidates:
    def test_candidates_report_both_directions(self):
        pid = _mk_project("interpPreview")
        vid = _mk_video(pid)
        f8 = _mk_frame(pid, vid, 8)
        _mk_frame(pid, vid, 9)
        f10 = _mk_frame(pid, vid, 10)
        _mk_frame(pid, vid, 11)
        _mk_frame(pid, vid, 12)
        _mk_ann(f8, 0.1, 0.1, 0.2, 0.2)
        current = _mk_ann(f10, 0.2, 0.2, 0.2, 0.2)
        _mk_ann(_frame_id(vid, 12), 0.3, 0.3, 0.2, 0.2)

        r = client.get(f"/api/projects/{pid}/interpolate/candidates",
                       params={"annotation_id": current})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["annotation_id"] == current
        assert body["animal_id"] == 1
        assert body["image_id"] == f10
        assert body["frame_index"] == 10
        assert body["prev"] == {"from_frame": 8, "to_frame": 10,
                                "count": 1, "existing": 0}
        # The nearest frame with animal_id 1 after f10 is f12; f11 is empty.
        assert body["next"] == {"from_frame": 10, "to_frame": 12,
                                "count": 1, "existing": 0}
        assert body["reason"] is None

    def test_candidates_count_occupied_intermediates(self, monkeypatch):
        pid = _mk_project("interpPreviewExisting")
        vid = _mk_video(pid)
        f0 = _mk_frame(pid, vid, 0)
        f1 = _mk_frame(pid, vid, 1)
        f2 = _mk_frame(pid, vid, 2)
        ann0 = _mk_ann(f0, 0.1, 0.1, 0.2, 0.2)
        _mk_ann(f1, 0.2, 0.2, 0.2, 0.2)
        current = _mk_ann(f2, 0.3, 0.3, 0.2, 0.2)
        _stub_neighbour(monkeypatch, f0, ann0)

        db = SessionLocal()
        try:
            body = build_candidates(db, project_id=pid,
                                    annotation_id=current, user=LOCAL_USER)
        finally:
            db.close()
        assert body["prev"] == {"from_frame": 0, "to_frame": 2,
                                "count": 1, "existing": 1}
        assert body["next"] is None
        assert body["reason"] is None
        assert len(_annotation_ids(f1)) == 1

    def test_candidates_single_direction(self):
        pid = _mk_project("interpOneWay")
        vid = _mk_video(pid)
        f0 = _mk_frame(pid, vid, 0)
        _mk_frame(pid, vid, 1)
        f2 = _mk_frame(pid, vid, 2)
        _mk_ann(f0, 0.1, 0.1, 0.2, 0.2)
        current = _mk_ann(f2, 0.3, 0.3, 0.2, 0.2)

        r = client.get(f"/api/projects/{pid}/interpolate/candidates",
                       params={"annotation_id": current})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["prev"]["count"] == 1
        assert body["next"] is None
        assert body["reason"] is None


# ---------------------------------------------------------------------------
# Reason matrix: 200 with zero counters
# ---------------------------------------------------------------------------

class TestReasons:
    def test_no_counterpart_returns_zero(self):
        pid = _mk_project("interpLonely")
        vid = _mk_video(pid)
        f0 = _mk_frame(pid, vid, 0)
        f1 = _mk_frame(pid, vid, 1)
        current = _mk_ann(f0, 0.1, 0.1, 0.2, 0.2)

        r = client.post(f"/api/projects/{pid}/interpolate", json={
            "annotation_id": current, "direction": "next",
        })
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["reason"] == "no_counterpart"
        assert (body["created"], body["updated"], body["skipped"]) == (0, 0, 0)
        assert body["interpolated_frames"] == 0
        assert _annotation_ids(f1) == []

        preview = client.get(f"/api/projects/{pid}/interpolate/candidates",
                             params={"annotation_id": current}).json()
        assert preview["reason"] == "no_counterpart"

    def test_adjacent_frames_return_zero(self):
        pid = _mk_project("interpAdjacent")
        vid = _mk_video(pid)
        f0 = _mk_frame(pid, vid, 0)
        f1 = _mk_frame(pid, vid, 1)
        _mk_ann(f0, 0.1, 0.1, 0.2, 0.2)
        current = _mk_ann(f1, 0.2, 0.2, 0.2, 0.2)

        r = client.post(f"/api/projects/{pid}/interpolate", json={
            "annotation_id": current, "direction": "prev",
        })
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["reason"] == "no_intermediate_frames"
        assert body["interpolated_frames"] == 0

    def test_non_video_image_returns_no_video(self):
        pid = _mk_project("interpStill")
        still = _mk_still(pid)
        ann = _mk_ann(still, 0.1, 0.1, 0.2, 0.2)

        r = client.get(f"/api/projects/{pid}/interpolate/candidates",
                       params={"annotation_id": ann})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["reason"] == "no_video"
        assert body["prev"] is None and body["next"] is None

        r = client.post(f"/api/projects/{pid}/interpolate", json={
            "annotation_id": ann, "direction": "prev",
        })
        assert r.status_code == 200, r.text
        assert r.json()["reason"] == "no_video"
        assert r.json()["interpolated_frames"] == 0

    def test_annotation_without_animal_id_returns_no_animal_id(self):
        pid = _mk_project("interpNoAnimal")
        vid = _mk_video(pid)
        f0 = _mk_frame(pid, vid, 0)
        _mk_frame(pid, vid, 1)
        ann = _mk_ann(f0, 0.1, 0.1, 0.2, 0.2, aid=None)

        r = client.get(f"/api/projects/{pid}/interpolate/candidates",
                       params={"annotation_id": ann})
        assert r.status_code == 200, r.text
        assert r.json()["reason"] == "no_animal_id"

    def test_missing_annotation_returns_404(self):
        pid = _mk_project("interpMissing")
        r = client.get(f"/api/projects/{pid}/interpolate/candidates",
                       params={"annotation_id": 999999})
        assert r.status_code == 404
        assert r.json()["detail"]["key"] == "error.annotationNotFound"


# ---------------------------------------------------------------------------
# Overwrite semantics
# ---------------------------------------------------------------------------

class TestOverwrite:
    def _seed(self, monkeypatch, name):
        pid = _mk_project(name)
        vid = _mk_video(pid)
        f0 = _mk_frame(pid, vid, 0)
        f1 = _mk_frame(pid, vid, 1)
        f2 = _mk_frame(pid, vid, 2)
        src = _mk_ann(f0, 0.1, 0.1, 0.2, 0.2, behavior="eat")
        dst = _mk_ann(f2, 0.3, 0.3, 0.2, 0.2, behavior="run")
        _mk_kp(src, "nose", 0.1, 0.1, 1.0)
        _mk_kp(dst, "nose", 0.3, 0.3, 1.0)
        mid = _mk_ann(f1, 0.9, 0.9, 0.05, 0.05, behavior="walk")
        _mk_kp(mid, "nose", 0.95, 0.95, 1.0)
        # Pin f0 as the endpoint so f1 stays an occupied intermediate frame.
        _stub_neighbour(monkeypatch, f0, src)
        return pid, f1, f2, mid

    def test_overwrite_false_skips_existing(self, monkeypatch):
        pid, _f1, f2, mid = self._seed(monkeypatch, "interpSkip")
        current = _first_annotation(f2)

        r = client.post(f"/api/projects/{pid}/interpolate", json={
            "annotation_id": current, "direction": "prev", "overwrite": False,
        })
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["created"] == 0
        assert body["updated"] == 0
        assert body["skipped"] == 1
        assert body["interpolated_frames"] == 0

        box = _snapshot(mid)
        assert box["x"] == pytest.approx(0.9)
        assert box["behavior"] == "walk"
        assert _keypoints(mid)["nose"][0] == pytest.approx(0.95)

    def test_overwrite_true_rewrites_geometry_keypoints_behavior(self, monkeypatch):
        pid, _f1, f2, mid = self._seed(monkeypatch, "interpRewrite")
        current = _first_annotation(f2)

        r = client.post(f"/api/projects/{pid}/interpolate", json={
            "annotation_id": current, "direction": "prev", "overwrite": True,
        })
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["created"] == 0
        assert body["updated"] == 1
        assert body["skipped"] == 0
        assert body["interpolated_frames"] == 1

        box = _snapshot(mid)
        assert box["x"] == pytest.approx(0.2)
        assert box["y"] == pytest.approx(0.2)
        assert box["behavior"] == "eat"          # copied from the source endpoint
        assert _keypoints(mid)["nose"][0] == pytest.approx(0.2)

    def test_keypoints_visibility_rule(self, monkeypatch):
        pid = _mk_project("interpVis")
        vid = _mk_video(pid)
        f0 = _mk_frame(pid, vid, 0)
        f1 = _mk_frame(pid, vid, 1)
        f2 = _mk_frame(pid, vid, 2)
        src = _mk_ann(f0, 0.1, 0.1, 0.2, 0.2)
        dst = _mk_ann(f2, 0.3, 0.3, 0.2, 0.2)
        _mk_kp(src, "nose", 0.1, 0.1, 1.0)
        _mk_kp(dst, "nose", 0.3, 0.3, 1.0)
        _mk_kp(src, "tail", 0.2, 0.2, 1.0)
        _mk_kp(dst, "tail", 0.4, 0.4, 0.0)       # hidden on one endpoint
        _mk_kp(src, "ear", 0.5, 0.5, 1.0)        # source-only, non-common
        _mk_kp(dst, "back", 0.6, 0.6, 1.0)       # target-only, non-common
        mid = _mk_ann(f1, 0.9, 0.9, 0.05, 0.05)
        _mk_kp(mid, "leg", 0.7, 0.7, 1.0)        # untouched, never deleted
        _mk_kp(mid, "tail", 0.99, 0.99, 1.0)
        _stub_neighbour(monkeypatch, f0, src)

        r = client.post(f"/api/projects/{pid}/interpolate", json={
            "annotation_id": dst, "direction": "prev", "overwrite": True,
        })
        assert r.status_code == 200, r.text
        assert r.json()["updated"] == 1

        kps = _keypoints(mid)
        assert kps["nose"][2] == pytest.approx(1.0)
        assert kps["nose"][0] == pytest.approx(0.2)
        assert kps["tail"][2] == pytest.approx(0.0)
        assert kps["tail"][0] == pytest.approx(0.3)
        assert kps["leg"][0] == pytest.approx(0.7)
        assert kps["leg"][2] == pytest.approx(1.0)
        assert "ear" not in kps
        assert "back" not in kps


# ---------------------------------------------------------------------------
# Security: project isolation and annotator scope
# ---------------------------------------------------------------------------

def test_cross_project_annotation_is_rejected():
    pid_a = _mk_project("interpCrossA")
    _mk_video(pid_a)
    pid_b = _mk_project("interpCrossB")
    vid_b = _mk_video(pid_b)
    f0 = _mk_frame(pid_b, vid_b, 0)
    f1 = _mk_frame(pid_b, vid_b, 1)
    f2 = _mk_frame(pid_b, vid_b, 2)
    _mk_ann(f0, 0.1, 0.1, 0.2, 0.2)
    foreign = _mk_ann(f2, 0.3, 0.3, 0.2, 0.2)

    r = client.post(f"/api/projects/{pid_a}/interpolate", json={
        "annotation_id": foreign, "direction": "prev",
    })
    assert r.status_code == 404, r.text
    assert r.json()["detail"] == {"key": "error.annotationNotFound",
                                 "fallback": "Annotation not found"}
    r = client.get(f"/api/projects/{pid_a}/interpolate/candidates",
                   params={"annotation_id": foreign})
    assert r.status_code == 404, r.text

    # Nothing in the annotation's own project changed either.
    assert _annotation_ids(f1) == []
    assert _annotation_ids(f2) == [foreign]


def test_annotator_scope_is_fail_closed():
    _mk_user(7, "interp_ann7")
    _mk_user(8, "interp_ann8")
    pid = _mk_project("interpScope")
    vid = _mk_video(pid)
    f0 = _mk_frame(pid, vid, 0)                       # unassigned: visible
    f1 = _mk_frame(pid, vid, 1, assigned_to=8)        # foreign: hidden
    f2 = _mk_frame(pid, vid, 2, assigned_to=7)        # the annotator's own frame
    _mk_ann(f0, 0.1, 0.1, 0.2, 0.2)
    current = _mk_ann(f2, 0.3, 0.3, 0.2, 0.2)
    annotator = {"id": 7, "role": "annotator"}

    db = SessionLocal()
    try:
        preview = build_candidates(db, project_id=pid,
                                   annotation_id=current, user=annotator)
        assert preview["prev"] is None
        assert preview["next"] is None
        assert preview["reason"] == "out_of_scope"

        body = apply_interpolation(db, project_id=pid, annotation_id=current,
                                   direction="prev", overwrite=False,
                                   user=annotator)
        assert body["reason"] == "out_of_scope"
        assert body["interpolated_frames"] == 0
        assert body["created"] == 0

        # No frame of the video lies after the current one: the empty direction
        # answers ``no_counterpart``, and the hidden intermediate does not leak
        # into it.
        next_body = apply_interpolation(db, project_id=pid,
                                        annotation_id=current,
                                        direction="next", overwrite=False,
                                        user=annotator)
        assert next_body["reason"] == "no_counterpart"
        assert next_body["interpolated_frames"] == 0
    finally:
        db.close()

    assert _annotation_ids(f1) == []


def test_annotator_hidden_counterpart_is_out_of_scope():
    """A hidden *nearest* counterpart blocks the range, not just hidden mids."""
    _mk_user(7, "interp_ann7b")
    _mk_user(8, "interp_ann8b")
    pid = _mk_project("interpScopeCounterpart")
    vid = _mk_video(pid)
    hidden = _mk_frame(pid, vid, 0, assigned_to=8)   # the nearest counterpart
    f2 = _mk_frame(pid, vid, 2, assigned_to=7)
    _mk_ann(hidden, 0.1, 0.1, 0.2, 0.2)
    current = _mk_ann(f2, 0.3, 0.3, 0.2, 0.2)
    before = _annotation_ids(hidden, 1)
    annotator = {"id": 7, "role": "annotator"}

    db = SessionLocal()
    try:
        preview = build_candidates(db, project_id=pid,
                                   annotation_id=current, user=annotator)
        assert preview["prev"] is None
        assert preview["reason"] == "out_of_scope"
        # The same direction must answer the same way on apply: before R1 this
        # returned ``no_counterpart`` while the preview said ``out_of_scope``.
        body = apply_interpolation(db, project_id=pid, annotation_id=current,
                                   direction="prev", overwrite=False,
                                   user=annotator)
        assert body["reason"] == "out_of_scope"
        assert body["interpolated_frames"] == 0
        assert body["created"] == 0
    finally:
        db.close()
    assert _annotation_ids(hidden, 1) == before


def test_annotator_hidden_counterpart_does_not_block_the_other_direction():
    """R1: the probe must stay inside the requested direction.

    The hidden frame sits *after* the current frame; the fully visible ``prev``
    range must resolve, and the preview must agree with apply on both sides.
    """
    _mk_user(7, "interp_ann7c")
    _mk_user(8, "interp_ann8c")
    pid = _mk_project("interpScopeDirection")
    vid = _mk_video(pid)
    f0 = _mk_frame(pid, vid, 0)                       # visible counterpart
    mids = [_mk_frame(pid, vid, i) for i in range(1, 5)]
    f5 = _mk_frame(pid, vid, 5, assigned_to=7)        # the annotator's frame
    _mk_frame(pid, vid, 6)
    _mk_frame(pid, vid, 7)
    _mk_frame(pid, vid, 8)
    hidden = _mk_frame(pid, vid, 9, assigned_to=8)    # same animal_id, later
    _mk_ann(f0, 0.1, 0.1, 0.2, 0.2)
    current = _mk_ann(f5, 0.5, 0.5, 0.2, 0.2)
    _mk_ann(hidden, 0.9, 0.9, 0.2, 0.2)
    before = _annotation_ids(hidden, 1)
    annotator = {"id": 7, "role": "annotator"}

    db = SessionLocal()
    try:
        preview = build_candidates(db, project_id=pid,
                                   annotation_id=current, user=annotator)
        assert preview["prev"] == {"from_frame": 0, "to_frame": 5,
                                   "count": 4, "existing": 0}
        # The hidden frame is the nearest one in ``next``: refused, fail-closed.
        assert preview["next"] is None
        assert preview["reason"] is None

        body = apply_interpolation(db, project_id=pid, annotation_id=current,
                                   direction="prev", overwrite=False,
                                   user=annotator)
        assert body["reason"] is None
        assert (body["from_frame"], body["to_frame"]) == (0, 5)
        assert body["created"] == 4
        assert body["interpolated_frames"] == 4
    finally:
        db.close()

    assert len(_annotation_ids(f0, 1)) == 1
    for mid in mids:
        assert len(_annotation_ids(mid, 1)) == 1
    assert _annotation_ids(hidden, 1) == before


def test_annotator_nearest_hidden_in_direction_is_out_of_scope():
    """Fail-closed: the filter must not skip past a hidden nearer frame."""
    _mk_user(7, "interp_ann7d")
    _mk_user(8, "interp_ann8d")
    pid = _mk_project("interpScopeHiddenNear")
    vid = _mk_video(pid)
    f2 = _mk_frame(pid, vid, 2)                       # visible but farther away
    hidden = _mk_frame(pid, vid, 3, assigned_to=8)    # nearest prev, hidden
    f4 = _mk_frame(pid, vid, 4, assigned_to=7)        # the current frame
    _mk_ann(f2, 0.2, 0.2, 0.2, 0.2)
    _mk_ann(hidden, 0.3, 0.3, 0.2, 0.2)
    current = _mk_ann(f4, 0.4, 0.4, 0.2, 0.2)
    before = _annotation_ids(hidden, 1)
    farther = _annotation_ids(f2, 1)
    annotator = {"id": 7, "role": "annotator"}

    db = SessionLocal()
    try:
        preview = build_candidates(db, project_id=pid,
                                   annotation_id=current, user=annotator)
        assert preview["prev"] is None
        assert preview["next"] is None
        assert preview["reason"] == "out_of_scope"

        body = apply_interpolation(db, project_id=pid, annotation_id=current,
                                   direction="prev", overwrite=False,
                                   user=annotator)
        assert body["reason"] == "out_of_scope"
        assert (body["created"], body["updated"], body["skipped"]) == (0, 0, 0)
        assert body["interpolated_frames"] == 0

        # The empty direction answers ``no_counterpart`` on both paths.
        body_next = apply_interpolation(db, project_id=pid,
                                        annotation_id=current,
                                        direction="next", overwrite=False,
                                        user=annotator)
        assert body_next["reason"] == "no_counterpart"
        assert body_next["interpolated_frames"] == 0
    finally:
        db.close()

    assert _annotation_ids(hidden, 1) == before
    assert _annotation_ids(f2, 1) == farther   # the farther frame was not used


def test_annotator_hidden_intermediate_frame_is_out_of_scope():
    """Both endpoints visible, one hidden frame between them: refuse the range."""
    _mk_user(7, "interp_ann7e")
    _mk_user(8, "interp_ann8e")
    pid = _mk_project("interpScopeMid")
    vid = _mk_video(pid)
    f0 = _mk_frame(pid, vid, 0)                       # visible counterpart
    f1 = _mk_frame(pid, vid, 1)                       # visible intermediate
    hidden = _mk_frame(pid, vid, 2, assigned_to=8)    # hidden intermediate
    f3 = _mk_frame(pid, vid, 3, assigned_to=7)        # the annotator's frame
    _mk_ann(f0, 0.1, 0.1, 0.2, 0.2)
    current = _mk_ann(f3, 0.4, 0.4, 0.2, 0.2)
    before = _annotation_ids(hidden, 1)
    annotator = {"id": 7, "role": "annotator"}

    db = SessionLocal()
    try:
        preview = build_candidates(db, project_id=pid,
                                   annotation_id=current, user=annotator)
        assert preview["prev"] is None
        assert preview["reason"] == "out_of_scope"

        body = apply_interpolation(db, project_id=pid, annotation_id=current,
                                   direction="prev", overwrite=False,
                                   user=annotator)
        assert body["reason"] == "out_of_scope"
        assert (body["created"], body["updated"], body["skipped"]) == (0, 0, 0)
        assert body["interpolated_frames"] == 0
    finally:
        db.close()

    assert _annotation_ids(f1, 1) == []
    assert _annotation_ids(hidden, 1) == before


def test_preview_and_apply_agree_on_the_reason_per_direction():
    """R1: preview said ``out_of_scope`` while apply (same direction) said
    ``no_counterpart``. Both entry points resolve through one path now."""
    _mk_user(7, "interp_ann7f")
    _mk_user(8, "interp_ann8f")
    pid = _mk_project("interpScopeAgree")
    vid = _mk_video(pid)
    hidden = _mk_frame(pid, vid, 0, assigned_to=8)    # nearest prev, hidden
    for fidx in (1, 2, 3):
        _mk_frame(pid, vid, fidx)
    f4 = _mk_frame(pid, vid, 4, assigned_to=7)        # the current frame
    mids = [_mk_frame(pid, vid, i) for i in (5, 6, 7)]
    f8 = _mk_frame(pid, vid, 8)                       # visible next counterpart
    _mk_ann(hidden, 0.0, 0.0, 0.2, 0.2)
    current = _mk_ann(f4, 0.4, 0.4, 0.2, 0.2)
    _mk_ann(f8, 0.8, 0.8, 0.2, 0.2)
    before = _annotation_ids(hidden, 1)
    annotator = {"id": 7, "role": "annotator"}

    db = SessionLocal()
    try:
        preview = build_candidates(db, project_id=pid,
                                   annotation_id=current, user=annotator)
        assert preview["prev"] is None
        assert preview["next"] == {"from_frame": 4, "to_frame": 8,
                                   "count": 3, "existing": 0}
        assert preview["reason"] is None          # the visible direction exists

        # ``prev``: hidden nearest counterpart, refused by both entry points.
        body_prev = apply_interpolation(db, project_id=pid,
                                        annotation_id=current,
                                        direction="prev", overwrite=False,
                                        user=annotator)
        assert body_prev["reason"] == "out_of_scope"
        assert body_prev["interpolated_frames"] == 0

        # ``next``: the preview promised three frames, apply writes three.
        body_next = apply_interpolation(db, project_id=pid,
                                        annotation_id=current,
                                        direction="next", overwrite=False,
                                        user=annotator)
        assert body_next["reason"] is None
        assert (body_next["from_frame"], body_next["to_frame"]) == (4, 8)
        assert body_next["created"] == preview["next"]["count"] == 3
    finally:
        db.close()

    for mid in mids:
        assert len(_annotation_ids(mid, 1)) == 1
    assert _annotation_ids(hidden, 1) == before


def test_deleted_image_annotation_returns_404():
    pid = _mk_project("interpDeletedImage")
    vid = _mk_video(pid)
    deleted = _mk_frame(pid, vid, 0, is_deleted=True)
    ann = _mk_ann(deleted, 0.1, 0.1, 0.2, 0.2)

    r = client.get(f"/api/projects/{pid}/interpolate/candidates",
                   params={"annotation_id": ann})
    assert r.status_code == 404, r.text
    assert r.json()["detail"]["key"] == "error.annotationNotFound"


def test_candidates_route_permission_rule():
    from services.route_permissions import match_permission
    assert match_permission(
        "GET", "/api/projects/42/interpolate/candidates") == "annotation.write"
    assert match_permission(
        "POST", "/api/projects/42/interpolate") == "annotation.write"


# ---------------------------------------------------------------------------
# Request contract
# ---------------------------------------------------------------------------

def test_response_shapes_are_stable():
    """Both payloads keep every key on the zero-write path too (plan §5)."""
    pid = _mk_project("interpShape")
    still = _mk_still(pid, "shape.jpg")
    ann = _mk_ann(still, 0.1, 0.1, 0.2, 0.2)

    preview = client.get(f"/api/projects/{pid}/interpolate/candidates",
                         params={"annotation_id": ann}).json()
    assert set(preview) == {"annotation_id", "animal_id", "image_id",
                            "frame_index", "prev", "next", "reason"}

    applied = client.post(f"/api/projects/{pid}/interpolate", json={
        "annotation_id": ann, "direction": "next",
    }).json()
    assert set(applied) == {"direction", "from_frame", "to_frame", "created",
                            "updated", "skipped", "interpolated_frames",
                            "reason"}


def test_old_body_is_rejected():
    pid = _mk_project("interpOldBody")
    vid = _mk_video(pid)
    f0 = _mk_frame(pid, vid, 0)
    f2 = _mk_frame(pid, vid, 2)
    a1 = _mk_ann(f0, 0.1, 0.1, 0.2, 0.2)
    a2 = _mk_ann(f2, 0.3, 0.3, 0.2, 0.2)

    r = client.post(f"/api/projects/{pid}/interpolate", json={
        "animal_id": 1, "from_ann_id": a1, "to_ann_id": a2,
    })
    assert r.status_code == 422, r.text


def test_direction_is_prev_or_next_only():
    pid = _mk_project("interpDirection")
    vid = _mk_video(pid)
    f0 = _mk_frame(pid, vid, 0)
    ann = _mk_ann(f0, 0.1, 0.1, 0.2, 0.2)

    r = client.post(f"/api/projects/{pid}/interpolate", json={
        "annotation_id": ann, "direction": "auto",
    })
    assert r.status_code == 422, r.text


def test_candidates_require_annotation_id():
    pid = _mk_project("interpNoParam")
    r = client.get(f"/api/projects/{pid}/interpolate/candidates")
    assert r.status_code == 422, r.text
