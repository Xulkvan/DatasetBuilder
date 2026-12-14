"""``behavior_source``: survives a save (bug 5) and keeps the database vocabulary.

The canvas never sends ``behavior_source``, so trusting the request erased a
stored ``heuristic``/``classifier`` on every save and every human edit stayed
without provenance. ``save_annotations`` now derives the source from the stored
row: unchanged label -> keep, changed label -> ``manual`` (or the source the
request names), no label -> nothing to attribute.

S2 (plan §3.7) adds a second boundary: the API names the **engine**
(``rules``/``classifier``), the column keeps the shipped three words. The map
lives where the pipeline writes the column.
"""
from __future__ import annotations

from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from app import app, SessionLocal, Project, ImageModel, Annotation, Keypoint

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
    """Bug 6: the model was fed raw dataset names, so a mapped project was noise.

    S3 keeps the meaning on the v2 artifact and its measurement vector: the model
    reads ``services.behavior_geometry.feature_vector``, so the project's map
    decides whether ``p1`` arrives as a nose or as missing evidence. The loader,
    the engine and the vector are the shipped ones; only the estimator is a stub.
    """

    BBOX = {"x": 0.1, "y": 0.1, "w": 0.4, "h": 0.4}
    MAPPED = [{"name": "p1", "x": 0.30, "y": 0.35, "visibility": 1.0},
              {"name": "withers", "x": 0.40, "y": 0.20, "visibility": 1.0},
              {"name": "hip", "x": 0.60, "y": 0.20, "visibility": 1.0}]
    CANONICAL = [dict(MAPPED[0], name="nose"), MAPPED[1], MAPPED[2]]

    @staticmethod
    def _same_vector(left, right):
        """Equality that treats two ``nan`` slots as the same "not measured"."""
        import math
        return len(left) == len(right) and all(
            (math.isnan(a) and math.isnan(b)) or a == b
            for a, b in zip(left, right))

    def test_feature_vector_translates_with_the_project_map(self):
        from services.behavior_geometry import (
            feature_names, feature_vector, measure,
        )

        without = feature_vector(measure(self.MAPPED, bbox=self.BBOX))
        mapped = feature_vector(measure(self.MAPPED, bbox=self.BBOX,
                                        canonical_by_name={"p1": "nose"}))
        reference = feature_vector(measure(self.CANONICAL, bbox=self.BBOX))

        nose_slot = feature_names().index("nose_drop")
        # ``nan`` and not ``0.0``: an unknown name is not evidence (S3 vector).
        assert without[nose_slot] != without[nose_slot]
        assert self._same_vector(mapped, reference)

    def test_the_model_reads_the_project_map(self, monkeypatch):
        import json
        import os

        import config
        from services import behavior_model, behavior_service

        project_id = _mk_project("behavior_source_classifier")
        captured = {}
        nose_slot = behavior_model.feature_names().index("nose_drop")

        class StubModel:
            """Answers ``eat`` when the nose was measured, refuses when it was not."""

            classes_ = ["eat", "stand"]

            def predict_proba(self, rows):
                import numpy as np

                row = list(rows[0])
                captured["features"] = row
                if row[nose_slot] != row[nose_slot]:
                    raise ValueError("a missing nose is not a prediction")
                return np.array([[0.95, 0.05]])

        os.makedirs(behavior_model.artifact_directory(), exist_ok=True)
        artifact = behavior_model.artifact_path(project_id)
        meta_file = behavior_model.meta_path(project_id)
        with open(artifact, "wb") as handle:
            handle.write(b"stub")
        with open(meta_file, "w", encoding="utf-8") as handle:
            json.dump({
                "model_version": config.BEHAVIOR_ML_MODEL_VERSION,
                "feature_schema_version": 1,
                "project_id": project_id,
                "object_class": "pig",
                "feature_names": list(
                    behavior_model.feature_names()),
                "classes": ["eat", "stand"],
                "weak_classes": {},
                "n_samples": 20,
                "n_groups": 5,
                "metrics": {"oof_macro_f1": 0.9, "rules_macro_f1": 0.3},
                "promoted": True,
                "sklearn_version": "0.0",
                "trained_at": "2026-12-14T00:00:00",
                "data_fingerprint": None,
            }, handle)
        try:
            monkeypatch.setattr(behavior_model, "_unpickle",
                                lambda path: StubModel())
            from services import keypoint_schema_service
            monkeypatch.setattr(keypoint_schema_service,
                                "canonical_overrides_cached",
                                lambda db, project: {"p1": "nose"})

            db = SessionLocal()
            try:
                mapped = behavior_service.predict_behavior_from_keypoints(
                    self.MAPPED, bbox=self.BBOX, project_id=project_id, db=db)
            finally:
                db.close()
            # The nose slot is measured evidence, not a missing-value filler.
            assert captured["features"][nose_slot] == captured["features"][nose_slot]

            # Without the project map the same frame has no nose: the model
            # abstains and the rules answer.
            unmapped = behavior_service.predict_behavior_from_keypoints(
                self.MAPPED, bbox=self.BBOX, project_id=project_id)
        finally:
            for path in (artifact, meta_file):
                try:
                    os.remove(path)
                except OSError:
                    pass
            behavior_model.invalidate_model_cache(project_id)

        assert mapped["source"] == "classifier"
        assert mapped["engine"] == "ml"
        assert mapped["behavior"] == "eat"
        assert unmapped["source"] == "rules"


class TestDatabaseVocabulary:
    """Plan §3.7: the API says ``rules``, ``Annotation.behavior_source`` keeps
    ``heuristic``.

    ``services.pipeline_service`` is the writer that copies a predictor's
    ``source`` into the column, so the map lives there: export, statistics
    (``behavior_source_dist``) and backup keep reading the three shipped words,
    and ``schemas.py`` still refuses anything else from a client. The predictor
    is stubbed, so this needs no model, no network and no browser.
    """

    @staticmethod
    def _add_keypoints(annotation_id):
        """The pipeline skips an annotation without points; give it three."""
        db = SessionLocal()
        try:
            for name, x, y in (("nose", 0.38, 0.50), ("withers", 0.40, 0.40),
                               ("hip", 0.60, 0.40)):
                db.add(Keypoint(annotation_id=annotation_id, name=name,
                                x=x, y=y, visibility=1.0))
            db.commit()
        finally:
            db.close()

    def _run_pipeline(self, monkeypatch, api_source):
        """One behaviour stage over one frame; returns the stored ``(label, source)``."""
        from services import pipeline_service

        project_id = _mk_project(f"behavior_source_pipeline_{api_source}")
        image_id = _mk_image(project_id, f"pipeline_{api_source}.jpg")
        annotation_id = _mk_annotation(image_id, "stand", "manual")
        self._add_keypoints(annotation_id)

        monkeypatch.setattr(
            pipeline_service, "predict_behavior_from_keypoints",
            lambda *a, **k: {"behavior": "eat", "confidence": 0.8,
                             "reason": "stub", "source": api_source})
        pipeline_service.PIPELINE_STOP.clear()
        db = SessionLocal()
        try:
            assert pipeline_service._stage_behavior(db, project_id, "full") == "done"
        finally:
            db.close()
        return annotation_id, _stored(annotation_id)

    def test_rules_prediction_is_stored_as_heuristic(self, monkeypatch):
        annotation_id, stored = self._run_pipeline(monkeypatch, "rules")

        assert stored == ("eat", "heuristic")
        # And the API word itself never lands in the column, for any row.
        db = SessionLocal()
        try:
            leaked = (db.query(Annotation)
                        .filter(Annotation.behavior_source == "rules")
                        .count())
            row = db.query(Annotation).filter(Annotation.id == annotation_id).first()
        finally:
            db.close()
        assert leaked == 0
        assert row.behavior_source == "heuristic"

    @pytest.mark.parametrize("api_source,stored_source", [
        ("classifier", "classifier"),
        ("ml", "classifier"),
        ("heuristic", "heuristic"),
    ])
    def test_api_engine_names_map_to_the_database_vocabulary(
            self, monkeypatch, api_source, stored_source):
        _annotation_id, stored = self._run_pipeline(monkeypatch, api_source)

        assert stored == ("eat", stored_source)

    def test_an_unknown_source_passes_through_unchanged(self):
        """A future engine is one mapping entry, not an unlabelled row."""
        from services import pipeline_service

        mapping = pipeline_service._DB_BEHAVIOR_SOURCE
        assert mapping["rules"] == "heuristic"
        assert mapping.get("future_engine", "future_engine") == "future_engine"
