"""ML artifact v2 (plan S3): refusals, grouped CV, the gate, the loader, the engine.

Every fixture is a synthetic project built from torso-relative numbers, the way
``tests/test_behavior_calibration.py`` builds them: withers ``(0.40, 0.40)`` and
hip ``(0.60, 0.40)`` fix one torso length at 0.20, so ``rig(nose_drop=1.4)``
measures ``nose_drop = 1.4`` exactly and a test never has to read an image. The
annotation bbox is the same box the training read uses, so a prediction made with
``BBOX`` sees the same feature vector the fit saw.
"""
from __future__ import annotations

import json
import os
import pickle
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from app import app, SessionLocal, Project, ImageModel, Annotation, Keypoint
from config import (
    BEHAVIOR_ML_MIN_GROUPS,
    BEHAVIOR_ML_MIN_PER_CLASS,
    BEHAVIOR_ML_MIN_SAMPLES,
    BEHAVIOR_ML_MODEL_VERSION,
    BEHAVIOR_ML_PROMOTE_GAIN,
)
from services import behavior_model, behavior_service
from services.behavior_geometry import feature_names, feature_vector, measure

client = TestClient(app, headers={"X-Requested-With": "DatasetBuilder"})

TORSO = 0.20  # withers (0.40, 0.40) -> hip (0.60, 0.40)
BBOX = {"x": 0.3, "y": 0.3, "w": 0.4, "h": 0.4}


@pytest.fixture(autouse=True)
def _fresh_caches():
    """Every test starts with no cached artifact, thresholds or engine word."""
    behavior_model.invalidate_model_cache()
    behavior_service.invalidate_thresholds_cache()
    behavior_service.invalidate_engine_cache()
    yield
    behavior_model.invalidate_model_cache()
    behavior_service.invalidate_thresholds_cache()
    behavior_service.invalidate_engine_cache()


def _mk_project(name="behavior_ml"):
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


def rig(nose_drop, hoof_offset=1.5, with_hooves=True):
    """Keypoints whose measurements are the numbers asked for (torso = 0.20)."""
    points = [("withers", 0.40, 0.40), ("hip", 0.60, 0.40),
              ("nose", 0.38, 0.40 + TORSO * nose_drop)]
    if with_hooves:
        leg_y = 0.40 + TORSO * hoof_offset
        points.extend([("hoof_FL", 0.45, leg_y), ("hoof_FR", 0.55, leg_y)])
    return [{"name": name, "x": x, "y": y, "visibility": 1.0}
            for name, x, y in points]


def _add_sample(project_id, behavior, nose_drop, hoof_offset=1.5,
                animal_id=None, behavior_source=None):
    """One labelled annotation whose measurement is the numbers it is given."""
    db = SessionLocal()
    try:
        image = ImageModel(project_id=project_id,
                           filename=f"ml_{behavior}_{nose_drop}_{hoof_offset}.jpg",
                           path="", width=640, height=640, is_deleted=False)
        db.add(image)
        db.flush()
        annotation = Annotation(image_id=image.id, x=BBOX["x"], y=BBOX["y"],
                                w=BBOX["w"], h=BBOX["h"], label="pig",
                                behavior=behavior,
                                behavior_source=behavior_source,
                                animal_id=animal_id)
        db.add(annotation)
        db.flush()
        for point in rig(nose_drop, hoof_offset):
            db.add(Keypoint(annotation_id=annotation.id, name=point["name"],
                            x=point["x"], y=point["y"], visibility=1.0))
        db.commit()
        return int(annotation.id)
    finally:
        db.close()


def _synthetic_project():
    """3 classes x 10 samples in 5 animal groups (the stage's own fixture)."""
    project_id = _mk_project("behavior_ml_synthetic")
    for index in range(10):
        _add_sample(project_id, "eat", 1.4, animal_id=index % 5)
        _add_sample(project_id, "stand", 0.2, animal_id=index % 5)
        _add_sample(project_id, "lie", 0.2, hoof_offset=0.1, animal_id=index % 5)
    return project_id


def _rules_are_wrong_project():
    """Two classes the rules cannot separate but the pose can.

    ``eat`` and ``stand`` share ``nose_drop = 0.5`` (below ``head_down``), so the
    rules answer ``stand`` for both; ``hoof_offset`` 0.5 vs 1.6 is the evidence a
    model can use. This is the project whose model must be promoted.
    """
    project_id = _mk_project("behavior_ml_promoted")
    for index in range(10):
        _add_sample(project_id, "eat", 0.5, hoof_offset=0.5, animal_id=index)
        _add_sample(project_id, "stand", 0.5, hoof_offset=1.6, animal_id=100 + index)
    return project_id


def _paths(project_id):
    return behavior_model.artifact_path(project_id), behavior_model.meta_path(project_id)


def _meta(project_id):
    with open(behavior_model.meta_path(project_id), "r", encoding="utf-8") as handle:
        return json.load(handle)


def _train_via_http(project_id):
    response = client.post(
        f"/api/projects/{project_id}/behavior/train_classifier")
    assert response.status_code == 200, response.text
    return response.json()


def _write_artifact(project_id, matrix, labels, promoted, **overrides):
    """A real fitted pipeline plus a hand-written meta the loader vets.

    Used where the assertion is about the *loader* or the gate's flag rather
    than about what the data teaches: the meta is the input under test.
    """
    pipeline = behavior_model._new_pipeline().fit(matrix, labels)
    directory = behavior_model.artifact_directory()
    os.makedirs(directory, exist_ok=True)
    with open(behavior_model.artifact_path(project_id), "wb") as handle:
        pickle.dump(pipeline, handle)
    meta = {
        "model_version": int(BEHAVIOR_ML_MODEL_VERSION),
        "feature_schema_version": 1,
        "project_id": int(project_id),
        "object_class": "pig",
        "feature_names": list(feature_names()),
        "classes": sorted(set(labels)),
        "weak_classes": {},
        "n_samples": len(labels),
        "n_groups": len(labels),
        "metrics": {"oof_macro_f1": 0.9, "rules_macro_f1": 0.4},
        "promoted": bool(promoted),
        "sklearn_version": "0.0",
        "trained_at": "2026-12-14T00:00:00",
        "data_fingerprint": None,
    }
    meta.update(overrides)
    with open(behavior_model.meta_path(project_id), "w", encoding="utf-8") as handle:
        json.dump(meta, handle)
    behavior_model.invalidate_model_cache(project_id)
    return meta


# ---------------------------------------------------------------------------
# 1. Refusals: exact numbers, no file
# ---------------------------------------------------------------------------
def test_train_refuses_without_min_per_class():
    """A class below the per-class floor is a 400 that names it — not a bad model."""
    project_id = _mk_project("behavior_ml_weak")
    for index in range(10):
        _add_sample(project_id, "eat", 1.4, animal_id=index)
        _add_sample(project_id, "stand", 0.2, animal_id=100 + index)
    _add_sample(project_id, "walk", 0.5, animal_id=500)

    response = client.post(
        f"/api/projects/{project_id}/behavior/train_classifier")

    assert response.status_code == 400, response.text
    detail = response.json()["detail"]
    assert detail["key"] == "error.mlNotEnoughClassSamples"
    assert detail["missing"] == {"walk": 1}
    assert detail["min_per_class"] == BEHAVIOR_ML_MIN_PER_CLASS
    artifact, meta_file = _paths(project_id)
    assert not os.path.exists(artifact), "a refusal must not write a model"
    assert not os.path.exists(meta_file)


def test_train_refuses_too_few_samples_with_the_exact_numbers():
    project_id = _mk_project("behavior_ml_small")
    for index in range(3):
        _add_sample(project_id, "eat", 1.4, animal_id=index)
        _add_sample(project_id, "stand", 0.2, animal_id=100 + index)

    response = client.post(
        f"/api/projects/{project_id}/behavior/train_classifier")

    assert response.status_code == 400, response.text
    detail = response.json()["detail"]
    assert detail["key"] == "error.mlNotEnoughSamples"
    assert detail["n_samples"] == 6
    assert detail["n_groups"] == 6
    assert detail["min_samples"] == BEHAVIOR_ML_MIN_SAMPLES
    assert detail["min_groups"] == BEHAVIOR_ML_MIN_GROUPS
    assert not os.path.exists(behavior_model.artifact_path(project_id))


def test_train_refuses_above_the_synchronous_ceiling(monkeypatch):
    """Plan §4: above the ceiling the fit is a refusal, not a blocked request."""
    import config as config_module

    project_id = _synthetic_project()
    monkeypatch.setattr(config_module, "BEHAVIOR_ML_MAX_SAMPLES", 5)

    response = client.post(
        f"/api/projects/{project_id}/behavior/train_classifier")

    assert response.status_code == 400, response.text
    detail = response.json()["detail"]
    assert detail["key"] == "error.mlTooManySamples"
    assert detail["n_samples"] == 30
    assert detail["max_samples"] == 5
    assert not os.path.exists(behavior_model.artifact_path(project_id))


def test_refusal_leaves_an_existing_artifact_untouched():
    """A refusal writes nothing: the artifact a project already has survives."""
    project_id = _rules_are_wrong_project()
    _train_via_http(project_id)
    artifact = behavior_model.artifact_path(project_id)
    with open(artifact, "rb") as handle:
        payload = handle.read()

    # One label of a new class is a weak class, so the next fit is refused.
    _add_sample(project_id, "walk", 0.5, animal_id=999)
    response = client.post(
        f"/api/projects/{project_id}/behavior/train_classifier")

    assert response.status_code == 400, response.text
    assert response.json()["detail"]["missing"] == {"walk": 1}
    with open(artifact, "rb") as handle:
        assert handle.read() == payload
    assert _meta(project_id)["promoted"] is True


# ---------------------------------------------------------------------------
# 2. A successful fit: the meta is the plan's contract
# ---------------------------------------------------------------------------
def test_train_succeeds_on_synthetic():
    project_id = _synthetic_project()

    body = _train_via_http(project_id)

    assert body["trained"] is True
    assert body["n_samples"] == 30
    assert body["classes"] == ["eat", "lie", "stand"]
    assert body["manual_only"] is False
    assert os.path.exists(behavior_model.artifact_path(project_id))
    assert os.path.exists(behavior_model.meta_path(project_id))
    assert body["path"] == behavior_model.artifact_path(project_id)

    meta = _meta(project_id)
    assert set(meta) == {
        "model_version", "feature_schema_version", "project_id", "object_class",
        "feature_names", "classes", "weak_classes", "n_samples", "n_groups",
        "metrics", "promoted", "sklearn_version", "trained_at",
        "data_fingerprint"}
    assert meta["model_version"] == BEHAVIOR_ML_MODEL_VERSION
    assert meta["feature_schema_version"] == 1
    assert meta["feature_names"] == list(feature_names())
    assert meta["project_id"] == project_id
    assert meta["classes"] == ["eat", "lie", "stand"]
    assert meta["n_samples"] == 30
    assert meta["n_groups"] == 5
    assert meta["weak_classes"] == {}
    assert len(meta["data_fingerprint"]) == 64
    assert set(meta["metrics"]) == {"oof_macro_f1", "oof_accuracy",
                                    "rules_macro_f1", "rules_accuracy",
                                    "per_class", "confusion"}
    assert set(meta["metrics"]["per_class"]["eat"]) == {
        "precision", "recall", "f1", "support"}
    assert meta["metrics"]["confusion"], "every non-zero cell is reported"
    for cell in meta["metrics"]["confusion"]:
        assert len(cell) == 3 and isinstance(cell[2], int)

    # The gate reads the numbers the meta reports.
    metrics = meta["metrics"]
    assert meta["promoted"] is (
        metrics["oof_macro_f1"] >= metrics["rules_macro_f1"]
        + BEHAVIOR_ML_PROMOTE_GAIN)


def test_manual_only_training_prefers_the_human_labels():
    """With 20+ manual labels the machine's own answers are not training data."""
    project_id = _mk_project("behavior_ml_manual_only")
    for index in range(10):
        _add_sample(project_id, "eat", 1.4, animal_id=index,
                    behavior_source="manual")
        _add_sample(project_id, "stand", 0.2, animal_id=100 + index,
                    behavior_source="manual")
    # Machine labels that would poison the fit if they were used.
    for index in range(10):
        _add_sample(project_id, "lie", 0.2, hoof_offset=0.1,
                    animal_id=500 + index, behavior_source="heuristic")

    body = _train_via_http(project_id)

    assert body["manual_only"] is True
    assert body["n_samples"] == 20
    assert body["classes"] == ["eat", "stand"]
    assert _meta(project_id)["n_samples"] == 20


# ---------------------------------------------------------------------------
# 3. Grouped cross-validation: a group never spans two folds
# ---------------------------------------------------------------------------
def test_grouped_cv_has_no_leakage(monkeypatch):
    project_id = _synthetic_project()
    real_split = behavior_model._grouped_split
    captured = {}

    def spy(matrix, labels, groups, n_folds):
        folds = real_split(matrix, labels, groups, n_folds)
        captured["folds"] = folds
        captured["groups"] = list(groups)
        return folds

    monkeypatch.setattr(behavior_model, "_grouped_split", spy)

    db = SessionLocal()
    try:
        behavior_model.train(db, project_id)
    finally:
        db.close()

    folds = captured["folds"]
    groups = captured["groups"]
    assert len(folds) == 5
    assert sorted(index for _train, test in folds for index in test) == list(
        range(len(groups)))
    for group in set(groups):
        indexes = {index for index, name in enumerate(groups) if name == group}
        holders = [number for number, (_train, test) in enumerate(folds)
                   if indexes & set(test)]
        assert len(holders) == 1, f"group {group} is in {len(holders)} test folds"
        assert indexes <= set(folds[holders[0]][1])


# ---------------------------------------------------------------------------
# 4. The promotion gate
# ---------------------------------------------------------------------------
def test_promotion_gate_refuses_a_model_no_better_than_the_rules():
    """The rules already solve this project, so the model is not promoted."""
    project_id = _mk_project("behavior_ml_no_gain")
    for index in range(10):
        _add_sample(project_id, "eat", 1.4, animal_id=index)
        _add_sample(project_id, "stand", 0.2, animal_id=100 + index)

    body = _train_via_http(project_id)

    assert body["metrics"]["rules_macro_f1"] == 1.0
    assert body["metrics"]["oof_macro_f1"] <= 1.0
    assert body["promoted"] is False
    assert _meta(project_id)["promoted"] is False


def test_promotion_gate_promotes_a_model_that_beats_the_rules():
    project_id = _rules_are_wrong_project()

    body = _train_via_http(project_id)

    assert body["metrics"]["rules_macro_f1"] < 0.5, body["metrics"]
    assert body["metrics"]["oof_macro_f1"] >= 0.9, body["metrics"]
    assert body["promoted"] is True
    assert _meta(project_id)["promoted"] is True


# ---------------------------------------------------------------------------
# 5-6. The engine answers, exclusively
# ---------------------------------------------------------------------------
def test_promoted_model_is_used_and_rules_engine_ignores_it():
    project_id = _rules_are_wrong_project()
    _train_via_http(project_id)
    keypoints = rig(0.5, hoof_offset=0.5)

    auto = behavior_service.predict_behavior_from_keypoints(
        keypoints, bbox=BBOX, project_id=project_id)
    assert auto["source"] == "classifier", auto
    assert auto["engine"] == "ml"
    assert auto["behavior"] == "eat"

    db = SessionLocal()
    try:
        behavior_service.set_project_engine(db, project_id, "rules")
        rules_answer = behavior_service.predict_behavior_from_keypoints(
            keypoints, bbox=BBOX, project_id=project_id, db=db)
        # The same artifact is still on disk; the project simply does not use it.
        assert behavior_model.load_model(project_id) is not None
        assert rules_answer["source"] == "rules"
        assert rules_answer["engine"] == "rules"
    finally:
        db.close()


def test_engine_ml_without_a_model_answers_ml_unavailable():
    project_id = _mk_project("behavior_ml_switched_off")
    _add_sample(project_id, "stand", 0.2, animal_id=1)

    db = SessionLocal()
    try:
        summary = behavior_service.behavior_summary(db, project_id)
        assert summary["engine"] == {"configured": "auto", "effective": "rules"}
        # The switch is refused: no model to switch to.
        with pytest.raises(behavior_service.BehaviorEngineError) as refused:
            behavior_service.set_project_engine(db, project_id, "ml")
        assert refused.value.status_code == 409
        assert refused.value.body["key"] == "error.mlUnavailable"
        behavior_service.invalidate_engine_cache(project_id)
        assert behavior_service._get_engine(project_id, db) == "auto"

        # And if it were stored, the answer would be ml_unavailable, not rules.
        from services.settings_service import set_setting
        set_setting(db, f"behavior_engine_{project_id}", "ml")
        behavior_service.invalidate_engine_cache(project_id)
        answer = behavior_service.predict_behavior_from_keypoints(
            rig(0.2), bbox=BBOX, project_id=project_id, db=db)
    finally:
        db.close()

    assert answer["behavior"] is None
    assert answer["reason"] == "ml_unavailable"
    assert answer["source"] == "classifier"
    assert answer["engine"] == "ml"
    assert answer["deprecated"] is False


def test_low_confidence_falls_back_to_rules():
    """A promoted model that cannot tell the frames apart abstains under auto."""
    project_id = _mk_project("behavior_ml_unsure")
    measurements = measure(rig(0.5, hoof_offset=0.5), bbox=BBOX)
    vector = feature_vector(measurements)
    matrix = [list(vector) for _ in range(60)]
    labels = ["eat" if index % 2 == 0 else "stand" for index in range(60)]
    _write_artifact(project_id, matrix, labels, promoted=True)

    handle = behavior_model.load_model(project_id)
    assert handle is not None and handle.promoted is True
    assert handle.predict(measurements) is None, "0.5 probability must abstain"

    answer = behavior_service.predict_behavior_from_keypoints(
        rig(0.5, hoof_offset=0.5), bbox=BBOX, project_id=project_id)

    assert answer["source"] == "rules"
    assert answer["engine"] == "rules"


# ---------------------------------------------------------------------------
# 7-8. The loader's gates and the legacy artifact
# ---------------------------------------------------------------------------
def test_old_artifact_is_stale():
    project_id = _mk_project("behavior_ml_legacy")
    legacy = behavior_model.legacy_artifact_path(project_id)
    os.makedirs(os.path.dirname(legacy), exist_ok=True)
    with open(legacy, "wb") as handle:
        handle.write(b"stub")
    behavior_model.invalidate_model_cache(project_id)
    try:
        db = SessionLocal()
        try:
            report = behavior_service.get_behavior_classifier_meta(db, project_id)
        finally:
            db.close()

        assert report["exists"] is True
        assert report["stale"] is True
        assert report["reason"] == "legacy_artifact"
        assert report["promoted"] is False
        assert report["version"] is None
        assert report["metrics"] is None

        answer = behavior_service.predict_behavior_from_keypoints(
            rig(0.2), bbox=BBOX, project_id=project_id)
        assert answer["source"] == "rules"
        assert answer["engine"] == "rules"
    finally:
        os.remove(legacy)


@pytest.mark.parametrize("field,value,reason", [
    ("feature_schema_version", 999, "feature_schema_mismatch"),
    ("model_version", 1, "model_version_mismatch"),
])
def test_schema_or_version_mismatch_is_stale(field, value, reason):
    project_id = _mk_project("behavior_ml_foreign")
    measurements = measure(rig(0.5, hoof_offset=0.5), bbox=BBOX)
    vector = feature_vector(measurements)
    _write_artifact(project_id, [vector, vector], ["eat", "stand"],
                    promoted=True, **{field: value})

    assert behavior_model.load_model(project_id) is None
    report = behavior_model.classifier_report(project_id)
    assert report == {"exists": True, "stale": True, "outdated": False,
                      "reason": reason, "promoted": False, "version": None,
                      "metrics": None}

    answer = behavior_service.predict_behavior_from_keypoints(
        rig(0.5, hoof_offset=0.5), bbox=BBOX, project_id=project_id)
    assert answer["source"] == "rules"


def test_missing_meta_is_stale():
    project_id = _mk_project("behavior_ml_no_meta")
    measurements = measure(rig(0.5), bbox=BBOX)
    _write_artifact(project_id, [feature_vector(measurements)], ["stand"],
                    promoted=True)
    os.remove(behavior_model.meta_path(project_id))
    behavior_model.invalidate_model_cache(project_id)

    assert behavior_model.load_model(project_id) is None
    assert behavior_model.classifier_report(project_id)["reason"] == "meta_missing"


def test_unreadable_artifact_is_a_report_not_an_error():
    project_id = _mk_project("behavior_ml_corrupt")
    measurements = measure(rig(0.5), bbox=BBOX)
    _write_artifact(project_id, [feature_vector(measurements)], ["stand"],
                    promoted=True)
    with open(behavior_model.artifact_path(project_id), "wb") as handle:
        handle.write(b"not a pickle")
    behavior_model.invalidate_model_cache(project_id)

    assert behavior_model.load_model(project_id) is None
    report = behavior_model.classifier_report(project_id)
    assert report["stale"] is True
    assert report["reason"] == "unreadable"

    response = client.get(
        f"/api/projects/{project_id}/behavior/classifier_meta")
    assert response.status_code == 200, response.text
    assert response.json()["reason"] == "unreadable"


# ---------------------------------------------------------------------------
# 9. Read models: summary, thresholds, review, classifier_meta
# ---------------------------------------------------------------------------
def test_summary_counts_labels_and_reports_the_engine():
    project_id = _mk_project("behavior_ml_summary")
    _add_sample(project_id, "stand", 0.2, animal_id=1, behavior_source="manual")
    _add_sample(project_id, "stand", 0.2, animal_id=2)
    _add_sample(project_id, "eat", 1.4, animal_id=3)
    _add_sample(project_id, "walk", 0.5, animal_id=4)

    db = SessionLocal()
    try:
        summary = behavior_service.behavior_summary(db, project_id)
    finally:
        db.close()

    assert summary["labeled"] == 4
    assert summary["manual"] == 1
    assert summary["without_source"] == 3
    assert summary["per_class"] == {"eat": 1, "stand": 2, "walk": 1}
    assert summary["weak_classes"] == {"eat": 1, "stand": 2, "walk": 1}
    assert summary["engine"] == {"configured": "auto", "effective": "rules"}
    # Nothing on disk: the seven contract keys with falsy values (decision 11).
    assert summary["model"] == {
        "exists": False, "stale": False, "outdated": False, "promoted": False,
        "version": None, "reason": None, "metrics": None}


def test_summary_and_thresholds_follow_a_promoted_model():
    project_id = _rules_are_wrong_project()
    _train_via_http(project_id)

    db = SessionLocal()
    try:
        summary = behavior_service.behavior_summary(db, project_id)
        thresholds = behavior_service.get_behavior_thresholds(db, project_id)
    finally:
        db.close()

    assert summary["engine"] == {"configured": "auto", "effective": "ml"}
    assert summary["model"]["exists"] is True
    assert summary["model"]["stale"] is False
    assert summary["model"]["outdated"] is False
    assert summary["model"]["promoted"] is True
    assert summary["model"]["version"] == BEHAVIOR_ML_MODEL_VERSION
    assert summary["model"]["reason"] is None
    assert summary["model"]["metrics"]["oof_macro_f1"] >= 0.9
    assert thresholds["engine"] == "ml"


def test_models_are_outdated_but_still_used_after_a_label_changes():
    project_id = _rules_are_wrong_project()
    _train_via_http(project_id)
    _add_sample(project_id, "stand", 0.5, hoof_offset=1.6, animal_id=900)

    db = SessionLocal()
    try:
        report = behavior_service.get_behavior_classifier_meta(db, project_id)
        summary = behavior_service.behavior_summary(db, project_id)
    finally:
        db.close()

    assert report["stale"] is False
    assert report["outdated"] is True
    assert summary["model"]["outdated"] is True
    assert summary["engine"]["effective"] == "ml"


def test_review_follows_the_engine():
    """With a promoted model a review row reports the model, not the rules."""
    project_id = _rules_are_wrong_project()
    _train_via_http(project_id)

    db = SessionLocal()
    try:
        review = behavior_service.behavior_review(db, project_id,
                                                  only_disagreements=False)
    finally:
        db.close()

    eat_rows = [row for row in review["rows"] if row["human"] == "eat"]
    assert eat_rows, review
    row = eat_rows[0]
    assert row["predicted"] == "eat"
    assert row["reason"].startswith("classifier proba=")
    # The measurements stay the rules' two numbers.
    assert set(row["measurements"]) == {"nose_drop", "hoof_offset"}


def test_classifier_meta_reports_the_usable_artifact():
    project_id = _synthetic_project()
    _train_via_http(project_id)

    response = client.get(
        f"/api/projects/{project_id}/behavior/classifier_meta")

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["exists"] is True
    assert body["stale"] is False
    assert body["outdated"] is False
    assert body["reason"] is None
    assert body["version"] == BEHAVIOR_ML_MODEL_VERSION
    assert body["feature_names"] == list(feature_names())
    assert body["metrics"]["oof_macro_f1"] is not None
    metrics = body["metrics"]
    assert body["promoted"] == (
        metrics["oof_macro_f1"] >= metrics["rules_macro_f1"] + BEHAVIOR_ML_PROMOTE_GAIN)


def test_engine_switch_is_stored_and_validated():
    project_id = _rules_are_wrong_project()
    _train_via_http(project_id)

    saved = client.post(f"/api/projects/{project_id}/behavior/engine",
                        json={"engine": "ml"})
    assert saved.status_code == 200, saved.text
    assert saved.json() == {"project_id": project_id, "engine": "ml"}

    summary = client.get(f"/api/projects/{project_id}/behavior/summary").json()
    assert summary["engine"] == {"configured": "ml", "effective": "ml"}

    bad = client.post(f"/api/projects/{project_id}/behavior/engine",
                      json={"engine": "loud"})
    assert bad.status_code == 400, bad.text
    assert bad.json()["detail"]["key"] == "error.badEngine"

    flat = client.post(f"/api/projects/{project_id}/behavior/engine")
    assert flat.status_code == 400, flat.text
    assert flat.json()["detail"]["key"] == "error.badEngine"

    # ``ml`` on a project without an artifact is a state conflict, and the
    # stored word is untouched (the panel restores its previous value).
    other_id = _mk_project("behavior_ml_engine_refused")
    refused = client.post(f"/api/projects/{other_id}/behavior/engine",
                          json={"engine": "ml"})
    assert refused.status_code == 409, refused.text
    assert refused.json()["detail"]["key"] == "error.mlUnavailable"
    summary = client.get(f"/api/projects/{other_id}/behavior/summary").json()
    assert summary["engine"] == {"configured": "auto", "effective": "rules"}


# ---------------------------------------------------------------------------
# 10. Fix round 1: the lifecycle, the request cost and a mixed artifact pair
# ---------------------------------------------------------------------------
def test_purge_projects_removes_the_engine_word_and_the_artifact():
    """[S3 security P1] A project that takes the freed id must not inherit a model.

    The engine word (`settings.behavior_engine_<id>`), the v2 pair under
    ``models/behavior`` and the in-process handle are all keyed by the project
    id alone; SQLite hands a deleted project's id to the next one, so a survivor
    would make the new project predict with a model trained on the deleted
    project's images. ``_purge_projects`` must take them with the row (DB first,
    disk second), and the reused id must answer a clean ``summary``.
    """
    from models import Setting
    from services.project_service import _purge_projects

    project_id = _rules_are_wrong_project()
    _train_via_http(project_id)
    db = SessionLocal()
    try:
        behavior_service.set_project_engine(db, project_id, "ml")
    finally:
        db.close()
    artifact, meta_file = _paths(project_id)
    assert os.path.exists(artifact) and os.path.exists(meta_file)

    db = SessionLocal()
    try:
        assert _purge_projects(db, [project_id]) == 1
        assert db.query(Setting).filter(
            Setting.key == f"behavior_engine_{project_id}").count() == 0
        assert db.query(Project).filter(Project.id == project_id).count() == 0
    finally:
        db.close()

    assert not os.path.exists(artifact), "the deleted project's model survived"
    assert not os.path.exists(meta_file)
    assert behavior_model.load_model(project_id) is None

    # A recreated project on the freed id (inserted explicitly, so the assertion
    # does not depend on SQLite's rowid reuse order).
    db = SessionLocal()
    try:
        db.add(Project(id=project_id, name=f"recreated_{project_id}",
                       created_at=datetime.utcnow(), is_deleted=False,
                       object_class="pig", object_class_source="list"))
        db.commit()
    finally:
        db.close()

    summary = client.get(
        f"/api/projects/{project_id}/behavior/summary").json()
    assert summary["engine"] == {"configured": "auto", "effective": "rules"}
    assert summary["model"] == {
        "exists": False, "stale": False, "outdated": False, "promoted": False,
        "version": None, "reason": None, "metrics": None}


def test_fold_batch_oof_equals_the_per_row_loop():
    """[S3 security P2] The vectorised OOF predictions equal the per-row loop.

    ``train`` predicts each test fold in one call now. The fold fits are
    deterministic (`random_state=42`), so the per-row loop that it replaced must
    produce the same out-of-fold labels: confusion and accuracy have to match the
    meta exactly, macro-F1 to its 4-decimal rounding.
    """
    from services import behavior_rules as rules

    project_id = _synthetic_project()
    db = SessionLocal()
    try:
        body = behavior_model.train(db, project_id)
        dataset = behavior_service.ml_training_set(db, project_id)
    finally:
        db.close()

    matrix = [feature_vector(sample["measurements"]) for sample in dataset["samples"]]
    labels = [str(sample["human"]) for sample in dataset["samples"]]
    groups = [sample["group"] for sample in dataset["samples"]]

    per_row: list = [None] * len(matrix)
    for train_index, test_index in behavior_model._grouped_split(
            matrix, labels, groups, behavior_model._MAX_FOLDS):
        fold = behavior_model._new_pipeline().fit(
            [matrix[i] for i in train_index], [labels[i] for i in train_index])
        for index in test_index:
            per_row[index] = str(fold.predict([matrix[index]])[0])

    predictions = [guess or "" for guess in per_row]
    target = [name for name in rules.PRODUCIBLE_CLASSES if name in set(labels)]
    accuracy = (sum(1 for actual, guess in zip(labels, predictions)
                    if actual == guess) / len(labels))
    assert behavior_model._confusion_cells(labels, predictions) == \
        body["metrics"]["confusion"]
    assert round(accuracy, 4) == body["metrics"]["oof_accuracy"]
    assert round(behavior_service._macro_f1(labels, predictions, target), 4) == \
        body["metrics"]["oof_macro_f1"]


def test_ceiling_is_refused_before_any_measurement(monkeypatch):
    """[S3 security P2] Above the ceiling the request pays a COUNT(*), not a read.

    The old order read and measured every label (2 s at 12 000 labels) and then
    refused; any ``model.manage`` caller could repeat that. The refusal now
    happens on the counted upper bound, before ``_labelled_samples`` runs.
    """
    import config as config_module

    project_id = _synthetic_project()
    monkeypatch.setattr(config_module, "BEHAVIOR_ML_MAX_SAMPLES", 5)
    measured = []
    original = behavior_service._labelled_samples

    def spy(*args, **kwargs):
        measured.append(1)
        return original(*args, **kwargs)

    monkeypatch.setattr(behavior_service, "_labelled_samples", spy)

    response = client.post(
        f"/api/projects/{project_id}/behavior/train_classifier")

    assert response.status_code == 400, response.text
    detail = response.json()["detail"]
    assert detail["key"] == "error.mlTooManySamples"
    assert detail["n_samples"] == 30
    assert detail["max_samples"] == 5
    assert measured == [], "the ceiling must be checked before the labels are read"


def test_train_holds_the_project_lock_while_fitting(monkeypatch):
    """[S3 security P3] Every fit runs under the per-project lock.

    The lock is what keeps two overlapping trainings from publishing a ``.pkl``
    of one fit beside the ``.meta.json`` of the other; the `.pkl`/meta class
    check in the loader is the second half (see the mismatch test below).
    """
    project_id = _synthetic_project()
    lock = behavior_model._project_training_lock(project_id)
    assert lock is behavior_model._project_training_lock(project_id)
    held: list = []
    real = behavior_model._new_pipeline

    def spy():
        held.append(lock.locked())
        return real()

    monkeypatch.setattr(behavior_model, "_new_pipeline", spy)

    db = SessionLocal()
    try:
        behavior_model.train(db, project_id)
    finally:
        db.close()

    assert held, "no fit ran"
    assert all(held), "a fit ran outside the per-project lock"


def test_artifact_whose_classes_disagree_with_its_meta_is_unreadable():
    """[S3 security P3] A mixed `.pkl`/meta pair is a report, not an answer.

    Before this check the loader compared neither `classes` nor the fit's
    identity, so a pair from two different fits could report one fit's metrics
    while another fit's model answered.
    """
    project_id = _mk_project("behavior_ml_mixed_pair")
    measurements = measure(rig(0.5, hoof_offset=0.5), bbox=BBOX)
    vector = feature_vector(measurements)
    _write_artifact(project_id, [vector, vector, vector],
                    ["eat", "stand", "lie"], promoted=True)

    meta = _meta(project_id)
    meta["classes"] = ["eat", "stand"]
    with open(behavior_model.meta_path(project_id), "w", encoding="utf-8") as handle:
        json.dump(meta, handle)
    behavior_model.invalidate_model_cache(project_id)

    assert behavior_model.load_model(project_id) is None
    report = behavior_model.classifier_report(project_id)
    assert report["exists"] is True
    assert report["stale"] is True
    assert report["reason"] == "unreadable"
    assert report["promoted"] is False

    answer = behavior_service.predict_behavior_from_keypoints(
        rig(0.5, hoof_offset=0.5), bbox=BBOX, project_id=project_id)
    assert answer["source"] == "rules"
    assert behavior_model.load_model(project_id) is None

