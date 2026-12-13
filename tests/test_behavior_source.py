"""[BEHAVIOR-V2] ``behavior_source`` survives a save (bug 5).

The canvas never sends ``behavior_source``, so trusting the request erased a
stored ``heuristic``/``classifier`` on every save and every human edit stayed
without provenance. ``save_annotations`` now derives the source from the stored
row: unchanged label -> keep, changed label -> ``manual`` (or the source the
request names), no label -> nothing to attribute.
"""
from __future__ import annotations

from datetime import datetime

from fastapi.testclient import TestClient

from app import app, SessionLocal, Project, ImageModel, Annotation

client = TestClient(app, headers={"X-Requested-With": "DatasetBuilder"})


def _mk_project(name):
    db = SessionLocal()
    try:
        project = Project(name=name, created_at=datetime.utcnow(),
                          is_deleted=False, object_class="pig",
                          object_class_source="list")
        db.add(project)
        db.commit()
        db.refresh(project)
        return project.id
    finally:
        db.close()


def _mk_image(project_id, filename):
    db = SessionLocal()
    try:
        image = ImageModel(project_id=project_id, filename=filename,
                           path="/tmp/_behavior_source_" + filename,
                           width=640, height=640, is_deleted=False)
        db.add(image)
        db.commit()
        db.refresh(image)
        return image.id
    finally:
        db.close()


def _mk_annotation(image_id, behavior, source):
    db = SessionLocal()
    try:
        annotation = Annotation(image_id=image_id, x=0.1, y=0.2, w=0.4, h=0.4,
                                label="pig", behavior=behavior,
                                behavior_source=source)
        db.add(annotation)
        db.commit()
        db.refresh(annotation)
        return annotation.id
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


def _payload(annotation_id, behavior, **extra):
    body = {"id": annotation_id, "x": 0.1, "y": 0.2, "w": 0.4, "h": 0.4,
            "label": "pig", "behavior": behavior}
    body.update(extra)
    return body


def _save(image_id, annotations):
    response = client.post(f"/api/images/{image_id}/annotations", json=annotations)
    assert response.status_code == 200, response.text
    return response.json()


class TestHumanChangeBecomesManual:
    def test_changed_behavior_without_source_is_manual(self):
        project_id = _mk_project("behavior_source_change")
        image_id = _mk_image(project_id, "change.jpg")
        annotation_id = _mk_annotation(image_id, "stand", "heuristic")

        _save(image_id, [_payload(annotation_id, "eat")])

        assert _stored(annotation_id) == ("eat", "manual")

    def test_changed_behavior_with_manual_source_stays_manual(self):
        project_id = _mk_project("behavior_source_manual")
        image_id = _mk_image(project_id, "manual.jpg")
        annotation_id = _mk_annotation(image_id, "stand", "heuristic")

        _save(image_id, [_payload(annotation_id, "eat", behavior_source="manual")])

        assert _stored(annotation_id) == ("eat", "manual")

    def test_changed_behavior_honours_a_named_source(self):
        """A pipeline/import client may attribute a machine label explicitly."""
        project_id = _mk_project("behavior_source_named")
        image_id = _mk_image(project_id, "named.jpg")
        annotation_id = _mk_annotation(image_id, "stand", "manual")

        _save(image_id, [_payload(annotation_id, "eat", behavior_source="classifier")])

        assert _stored(annotation_id) == ("eat", "classifier")


class TestUnchangedLabelKeepsTheStoredSource:
    def test_saving_the_same_behavior_keeps_the_source(self):
        project_id = _mk_project("behavior_source_keep")
        image_id = _mk_image(project_id, "keep.jpg")
        annotation_id = _mk_annotation(image_id, "eat", "heuristic")

        _save(image_id, [_payload(annotation_id, "eat")])

        assert _stored(annotation_id) == ("eat", "heuristic")

    def test_clearing_the_label_does_not_null_the_stored_source(self):
        project_id = _mk_project("behavior_source_null")
        image_id = _mk_image(project_id, "null.jpg")
        annotation_id = _mk_annotation(image_id, "eat", "heuristic")

        _save(image_id, [_payload(annotation_id, None)])

        assert _stored(annotation_id) == (None, "heuristic")


class TestCreatedAnnnotation:
    def test_new_annotation_with_a_label_is_manual(self):
        project_id = _mk_project("behavior_source_create")
        image_id = _mk_image(project_id, "create.jpg")

        result = _save(image_id, [{"x": 0.1, "y": 0.2, "w": 0.4, "h": 0.4,
                                   "label": "pig", "behavior": "eat"}])

        assert result["created"] == 1
        assert _stored(result["ids"][0]) == ("eat", "manual")

    def test_new_annotation_without_a_label_has_no_source(self):
        project_id = _mk_project("behavior_source_empty")
        image_id = _mk_image(project_id, "empty.jpg")

        result = _save(image_id, [{"x": 0.1, "y": 0.2, "w": 0.4, "h": 0.4,
                                   "label": "pig", "behavior": None}])

        assert _stored(result["ids"][0]) == (None, None)

    def test_invalid_source_is_not_stored(self):
        """``schemas`` validates the vocabulary; junk must not reach the row."""
        project_id = _mk_project("behavior_source_invalid")
        image_id = _mk_image(project_id, "invalid.jpg")

        result = _save(image_id, [{"x": 0.1, "y": 0.2, "w": 0.4, "h": 0.4,
                                   "label": "pig", "behavior": "eat",
                                   "behavior_source": "guess"}])

        assert _stored(result["ids"][0]) == ("eat", "manual")


class TestClassifierReadsCanonicalNames:
    """Bug 6: the model was fed raw dataset names, so a mapped project was noise."""

    BBOX = {"x": 0.1, "y": 0.1, "w": 0.4, "h": 0.4}

    def _fake_classifier(self, captured):
        # ``predict_proba`` must behave like sklearn's: a numpy array, because
        # ``_try_classifier`` calls ``.argmax()`` on one row of it.
        import numpy as np

        class FakeClassifier:
            classes_ = ["stand", "eat"]

            def predict_proba(self, rows):
                captured["features"] = rows[0]
                return np.array([[0.1, 0.9]])

        return FakeClassifier()

    def test_behavior_features_translates_with_the_project_map(self):
        from services.behavior_service import _behavior_features

        mapped = [{"name": "p1", "x": 0.3, "y": 0.3, "visibility": 1.0},
                  {"name": "withers", "x": 0.4, "y": 0.2, "visibility": 1.0}]
        canonical = [{"name": "nose", "x": 0.3, "y": 0.3, "visibility": 1.0},
                     {"name": "withers", "x": 0.4, "y": 0.2, "visibility": 1.0}]

        without = _behavior_features(mapped, self.BBOX)
        mapped_feats = _behavior_features(mapped, self.BBOX,
                                          canonical_by_name={"p1": "nose"})
        reference = _behavior_features(canonical, self.BBOX)

        assert without[0:2] == [-1.0, -1.0], "an unknown name is not evidence"
        assert mapped_feats == reference

    def test_try_classifier_reads_the_map(self, monkeypatch, tmp_path):
        import os

        from config import MODEL_DIR
        from services import behavior_service

        project_id = 987654
        os.makedirs(MODEL_DIR, exist_ok=True)
        artifact = os.path.join(MODEL_DIR,
                                f"behavior_clf_project_{project_id}.pkl")
        with open(artifact, "wb") as fh:
            fh.write(b"stub")
        captured = {}
        try:
            monkeypatch.setattr(behavior_service, "_load_classifier_cached",
                                lambda path: self._fake_classifier(captured))
            keypoints = [{"name": "p1", "x": 0.3, "y": 0.3, "visibility": 1.0},
                         {"name": "withers", "x": 0.4, "y": 0.2, "visibility": 1.0}]

            result = behavior_service._try_classifier(
                project_id, keypoints, self.BBOX,
                canonical_by_name={"p1": "nose"})
        finally:
            try:
                os.remove(artifact)
            except OSError:
                pass

        assert result is not None
        assert result["source"] == "classifier"
        assert result["behavior"] == "eat"
        # The nose slot is normalised evidence, not the "-1.0 = missing" filler.
        assert captured["features"][0] != -1.0
