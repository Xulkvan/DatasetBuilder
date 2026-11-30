"""W3.5: the annotation save race is decided by one atomic revision check.

Reproduction of the reported defect: two overlapping POSTs of the same image
with the same `revision` (a double-clicked Save, two quick image switches, each
running its own autosave) both passed the old read-then-compare check and each
created a row for every box that had lost its `id`. The endpoint now reserves
the revision with a single conditional UPDATE, so exactly one save wins and the
loser gets `409 error.staleRevision`; the image ends with one annotation per
intended box.

Measured before the fix on SQLite: 14 of 15 overlapping pairs returned two
`200`s and 5 of those left two identical rows.
"""
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

from fastapi.testclient import TestClient

from app import app, SessionLocal, Project, ImageModel, Annotation

client = TestClient(app, headers={"X-Requested-With": "DatasetBuilder"})

PAYLOAD = [{"x": 0.1, "y": 0.1, "w": 0.2, "h": 0.2, "label": "pig", "keypoints": []}]


def _mk_image(name="race.jpg"):
    db = SessionLocal()
    try:
        p = Project(name=f"w35_{name}", created_at=datetime.utcnow(),
                    is_deleted=False, object_class="pig",
                    object_class_source="list")
        db.add(p); db.commit(); db.refresh(p)
        im = ImageModel(project_id=p.id, filename=name,
                        path="/tmp/_w35_" + name,
                        width=640, height=640, is_deleted=False, revision=1)
        db.add(im); db.commit(); db.refresh(im)
        return im.id
    finally:
        db.close()


def _revision(iid):
    db = SessionLocal()
    try:
        return int(db.query(ImageModel).filter(ImageModel.id == iid).first().revision)
    finally:
        db.close()


def _annotation_ids(iid):
    db = SessionLocal()
    try:
        rows = db.query(Annotation).filter(Annotation.image_id == iid).all()
        return sorted(int(a.id) for a in rows)
    finally:
        db.close()


def _race(iid, revision):
    """Two POSTs of the same payload, released at the same moment."""
    barrier = threading.Barrier(2)

    def save():
        barrier.wait()
        return client.post(f"/api/images/{iid}/annotations?revision={revision}",
                           json=PAYLOAD)

    with ThreadPoolExecutor(max_workers=2) as pool:
        return [f.result() for f in [pool.submit(save) for _ in range(2)]]


def test_overlapping_saves_of_one_revision_do_not_duplicate():
    for attempt in range(5):
        iid = _mk_image(f"race{attempt}.jpg")
        responses = _race(iid, 1)
        codes = sorted(r.status_code for r in responses)
        assert codes == [200, 409], [r.text for r in responses]
        loser = [r for r in responses if r.status_code == 409][0]
        assert loser.json()["detail"]["key"] == "error.staleRevision"
        assert len(_annotation_ids(iid)) == 1, (
            f"attempt {attempt}: duplicate annotations "
            f"{_annotation_ids(iid)}")
        assert _revision(iid) == 2


def test_conflict_does_not_bump_the_revision():
    iid = _mk_image("stale.jpg")
    assert client.post(f"/api/images/{iid}/annotations?revision=1",
                       json=PAYLOAD).status_code == 200
    stale = client.post(f"/api/images/{iid}/annotations?revision=1", json=PAYLOAD)
    assert stale.status_code == 409, stale.text
    # The rejected save must not have consumed a revision: the winner's revision
    # still works.
    assert _revision(iid) == 2
    fresh = client.post(f"/api/images/{iid}/annotations?revision=2", json=PAYLOAD)
    assert fresh.status_code == 200, fresh.text
    assert fresh.json()["revision"] == 3


def test_unknown_image_still_404():
    r = client.post("/api/images/999999999/annotations?revision=1", json=PAYLOAD)
    assert r.status_code == 404


def test_saved_ids_follow_payload_order():
    """The response echoes one id per payload entry, in the same order."""
    iid = _mk_image("ids.jpg")
    payload = [
        {"x": 0.10, "y": 0.10, "w": 0.20, "h": 0.20, "label": "pig"},
        {"x": 0.50, "y": 0.50, "w": 0.10, "h": 0.10, "label": "pig"},
    ]
    first = client.post(f"/api/images/{iid}/annotations?revision=1", json=payload)
    assert first.status_code == 200, first.text
    ids = first.json()["ids"]
    assert len(ids) == 2
    assert sorted(ids) == _annotation_ids(iid)

    # Re-post with the ids in the opposite order: the echo must follow the
    # payload, and the rows must be updated in place (no new ids).
    payload = [dict(payload[1], id=ids[1]), dict(payload[0], id=ids[0])]
    second = client.post(f"/api/images/{iid}/annotations?revision=2", json=payload)
    assert second.status_code == 200, second.text
    assert second.json()["ids"] == [ids[1], ids[0]]
    assert second.json()["created"] == 0 and second.json()["updated"] == 2
    assert _annotation_ids(iid) == sorted(ids)


def test_mixed_create_and_update_echoes_ids_in_order():
    iid = _mk_image("mixed.jpg")
    created = client.post(f"/api/images/{iid}/annotations?revision=1",
                          json=[{"x": 0.1, "y": 0.1, "w": 0.2, "h": 0.2, "label": "pig"}])
    existing = created.json()["ids"][0]

    payload = [
        {"x": 0.3, "y": 0.3, "w": 0.1, "h": 0.1, "label": "pig"},
        {"id": existing, "x": 0.1, "y": 0.1, "w": 0.2, "h": 0.2, "label": "pig"},
    ]
    r = client.post(f"/api/images/{iid}/annotations?revision=2", json=payload)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["created"] == 1 and body["updated"] == 1
    assert body["ids"][1] == existing
    assert body["ids"][0] != existing
    assert _annotation_ids(iid) == sorted(body["ids"])
