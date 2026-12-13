"""Calibration v2 (plan §3.5): grouped CV, the +2 pp guard, and the reset.

Synthetic projects are built from torso-relative numbers instead of frames:
withers ``(0.40, 0.40)`` and hip ``(0.60, 0.40)`` fix one torso length at 0.20,
so a test asks for ``nose_drop = 0.85`` and gets exactly that measurement. That
keeps every expectation readable ("eat starts at 0.80") and independent of the
fixture.
"""
from __future__ import annotations

import json
from datetime import datetime

import pytest

from config import (
    BEHAVIOR_CALIB_MIN_GAIN,
    BEHAVIOR_WALK_SPEED,
)
from app import SessionLocal, Project, ImageModel, Annotation, Keypoint
from models import BehaviorCalibration
from services import behavior_rules as rules
from services.behavior_service import (
    _get_thresholds_cached,
    _grouped_folds,
    calibrate_behavior_thresholds,
    get_behavior_thresholds,
    invalidate_thresholds_cache,
    reset_behavior_calibration,
)

TORSO = 0.20  # withers (0.40, 0.40) -> hip (0.60, 0.40)


def _mk_project(name="behavior_calib"):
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


def _add_sample(project_id, behavior, nose_drop, hoof_offset=1.5,
                animal_id=None, behavior_source=None):
    """One labelled annotation whose measurement is the numbers it is given."""
    db = SessionLocal()
    try:
        image = ImageModel(project_id=project_id,
                           filename=f"calib_{behavior}_{nose_drop}.jpg",
                           path="", width=640, height=640, is_deleted=False)
        db.add(image)
        db.flush()
        annotation = Annotation(image_id=image.id, x=0.3, y=0.3, w=0.4, h=0.4,
                                label="pig", behavior=behavior,
                                behavior_source=behavior_source,
                                animal_id=animal_id)
        db.add(annotation)
        db.flush()
        points = [
            ("withers", 0.40, 0.40),
            ("hip", 0.60, 0.40),
            ("nose", 0.38, 0.40 + TORSO * nose_drop),
        ]
        if hoof_offset is not None:
            leg_y = 0.40 + TORSO * hoof_offset
            points.extend([("hoof_FL", 0.45, leg_y), ("hoof_FR", 0.55, leg_y)])
        for name, x, y in points:
            db.add(Keypoint(annotation_id=annotation.id, name=name, x=x, y=y,
                            visibility=1.0))
        db.commit()
        return int(annotation.id)
    finally:
        db.close()


def _stored(project_id):
    """The payload as it sits in ``behavior_calibrations``, parsed.

    Read straight from the table (not through the service) so a truncation or a
    write to the wrong store fails the test that looks at it.
    """
    db = SessionLocal()
    try:
        row = (db.query(BehaviorCalibration)
                 .filter(BehaviorCalibration.project_id == project_id)
                 .first())
        return json.loads(row.payload) if row is not None else None
    finally:
        db.close()


def _seed_calibration(project_id, thresholds, fingerprint="stale"):
    """Write a v2 row the way a previous successful calibration would have."""
    db = SessionLocal()
    try:
        db.merge(BehaviorCalibration(
            project_id=project_id,
            payload=json.dumps({
                "version": 2,
                "thresholds": dict(thresholds),
                "metrics": {"cv_macro_f1": 0.9, "baseline_macro_f1": 0.5},
                "producible_classes": list(rules.PRODUCIBLE_CLASSES),
                "data_fingerprint": fingerprint,
                "manual_only": False,
                "created_at": "2026-12-13T00:00:00",
            }, ensure_ascii=False),
            created_at=datetime.utcnow(),
        ))
        db.commit()
    finally:
        db.close()


def _calibrate(project_id):
    invalidate_thresholds_cache(project_id)
    db = SessionLocal()
    try:
        return calibrate_behavior_thresholds(db, project_id)
    finally:
        db.close()


def _thresholds(project_id):
    invalidate_thresholds_cache(project_id)
    db = SessionLocal()
    try:
        return get_behavior_thresholds(db, project_id)
    finally:
        db.close()


def _separated_project(eat_drop=0.85, stand_drop=0.35):
    """12 eat (0.85) + 12 stand (0.35): head_down must land in (0.35, 0.85]."""
    project_id = _mk_project("behavior_calib_separated")
    for index in range(12):
        _add_sample(project_id, "eat", eat_drop, animal_id=index)
        _add_sample(project_id, "stand", stand_drop, animal_id=100 + index)
    return project_id


# ---------------------------------------------------------------------------
# 1. the grouped split never puts one animal on both sides
# ---------------------------------------------------------------------------
def test_grouped_split_keeps_animals_apart():
    samples = [{"group": f"animal:{index // 3}"} for index in range(15)]
    folds = _grouped_folds(samples, 5)
    assert len(folds) == 5
    seen: dict[str, int] = {}
    for fold_index, (train, test) in enumerate(folds):
        assert not set(train) & set(test)
        for i in test:
            group = samples[i]["group"]
            assert group not in seen or seen[group] == fold_index, group
            seen[group] = fold_index
    covered = sorted(i for _train, test in folds for i in test)
    assert covered == list(range(len(samples)))


def test_grouped_folds_never_exceed_the_group_count():
    samples = [{"group": "animal:1"}, {"group": "animal:2"},
               {"group": "animal:2"}]
    folds = _grouped_folds(samples, 5)
    assert len(folds) == 2


# ---------------------------------------------------------------------------
# 2. a real improvement is saved, and only then
# ---------------------------------------------------------------------------
def test_calibration_saves_when_better():
    project_id = _separated_project()

    result = _calibrate(project_id)

    assert result["saved"] is True, result
    assert result["n_pairs"] == 24
    assert result["manual_only"] is False
    assert result["metrics"]["n_samples"] == 24
    assert result["metrics"]["n_groups"] == 24
    assert result["metrics"]["folds"] == 5
    assert result["metrics"]["cv_accuracy"] == 1.0
    assert result["metrics"]["cv_macro_f1"] >= result["metrics"]["baseline_macro_f1"]
    assert result["metrics"]["baseline_accuracy"] == 0.5
    # Both classes are named, the gain is real and reported.
    assert set(result["metrics"]["per_class"]) == {"eat", "stand"}
    assert result["metrics"]["excluded_classes"] == []

    stored = _stored(project_id)
    assert stored is not None
    assert stored["version"] == 2
    assert 0.35 < stored["thresholds"]["head_down"] <= 0.85, stored["thresholds"]
    assert stored["thresholds"] == pytest.approx(result["thresholds"])
    assert stored["producible_classes"] == list(rules.PRODUCIBLE_CLASSES)
    assert len(stored["data_fingerprint"]) == 64

    # GET /thresholds answers with the stored set, and nothing else.
    payload = _thresholds(project_id)
    assert payload["source"] == "calibrated"
    assert payload["stale"] is False
    assert payload["engine"] == "rules"
    assert payload["excluded_classes"] == ["drink"]
    assert payload["effective"] == pytest.approx(stored["thresholds"])
    assert payload["metrics"] == stored["metrics"]


def test_calibration_payload_round_trips_through_its_own_table():
    """600+ characters survive byte-identically; ``settings.value`` is not used.

    ``Setting.value`` is ``varchar(255)``, so the v2 JSON cannot live there on
    PostgreSQL/MySQL. It is stored in ``behavior_calibrations`` (TEXT) and read
    back as the same object, and no ``behavior_calibration_*`` settings row is
    written at all.
    """
    from models import Setting

    project_id = _separated_project()
    result = _calibrate(project_id)
    assert result["saved"] is True, result

    db = SessionLocal()
    try:
        row = (db.query(BehaviorCalibration)
                 .filter(BehaviorCalibration.project_id == project_id)
                 .first())
        assert row is not None
        assert len(row.payload) > 600, len(row.payload)
        assert json.dumps(json.loads(row.payload), ensure_ascii=False) == row.payload
        stored = json.loads(row.payload)
        settings_rows = (db.query(Setting)
                           .filter(Setting.key.like(
                               f"behavior_calibration_{project_id}%"))
                           .count())
        assert settings_rows == 0
    finally:
        db.close()

    assert stored["thresholds"] == pytest.approx(result["thresholds"])
    assert stored["metrics"] == result["metrics"]
    payload = _thresholds(project_id)
    assert payload["source"] == "calibrated"
    assert payload["effective"] == pytest.approx(stored["thresholds"])
    assert payload["metrics"] == stored["metrics"]


def test_calibration_refuses_on_noise():
    """Identical measurements and alternating labels: 50 %, so nothing is saved."""
    project_id = _mk_project("behavior_calib_noise")
    for index in range(30):
        # Same pose every time; the label alternates, so no threshold can win.
        _add_sample(project_id, "eat" if index % 2 == 0 else "stand",
                    1.0, animal_id=index)

    result = _calibrate(project_id)

    assert result["saved"] is False, result
    assert result["reason"] == "no_improvement"
    assert result["metrics"]["cv_macro_f1"] == pytest.approx(
        result["metrics"]["baseline_macro_f1"])
    assert result["metrics"]["cv_accuracy"] == 0.5
    # Nothing written: the project keeps answering "default".
    assert _stored(project_id) is None
    payload = _thresholds(project_id)
    assert payload["source"] == "default"
    assert payload["effective"] == pytest.approx(rules.DEFAULT_THRESHOLDS)
    assert payload["metrics"] is None


def test_refused_calibration_reports_the_thresholds_still_in_force():
    """A refusal writes nothing, so the stored calibration keeps governing.

    The response must name what the rules read after the call, not the
    constants: the settings panel and any API client compare before/after.
    """
    project_id = _mk_project("behavior_calib_refused_stored")
    stored = dict(rules.DEFAULT_THRESHOLDS, head_down=1.35, lie_hoof=0.42)
    _seed_calibration(project_id, stored)
    for index in range(30):
        _add_sample(project_id, "eat" if index % 2 == 0 else "stand",
                    1.0, animal_id=index)

    result = _calibrate(project_id)

    assert result["saved"] is False, result
    assert result["reason"] == "no_improvement"
    assert result["thresholds"] == pytest.approx(stored)
    payload = _thresholds(project_id)
    assert payload["source"] == "calibrated"
    assert payload["effective"] == pytest.approx(stored)
    assert _stored(project_id)["thresholds"] == pytest.approx(stored)


def test_calibration_never_worse_than_defaults():
    """A project the defaults already solve keeps the defaults and says so."""
    project_id = _mk_project("behavior_calib_already_right")
    for index in range(6):
        _add_sample(project_id, "eat", 1.4, animal_id=index)
        _add_sample(project_id, "stand", 0.2, animal_id=100 + index)

    result = _calibrate(project_id)

    assert result["metrics"]["cv_macro_f1"] >= result["metrics"]["baseline_macro_f1"]
    if result["saved"]:
        assert (result["metrics"]["cv_macro_f1"]
                >= result["metrics"]["baseline_macro_f1"] + BEHAVIOR_CALIB_MIN_GAIN)
    else:
        assert result["reason"] == "no_improvement"


def test_calibration_goes_stale_when_a_label_changes():
    """The fingerprint is over every labelled frame, so any label edit flips it."""
    project_id = _separated_project()
    assert _calibrate(project_id)["saved"] is True
    assert _thresholds(project_id)["stale"] is False

    _add_sample(project_id, "stand", 0.95, animal_id=777)

    payload = _thresholds(project_id)
    assert payload["source"] == "calibrated"
    assert payload["stale"] is True


# ---------------------------------------------------------------------------
# 3. movement thresholds are not fitted without movement
# ---------------------------------------------------------------------------
def test_walk_threshold_untouched_without_walk_support():
    project_id = _separated_project()
    # Two walk labels: motion is not measured during calibration (one frame has
    # no seconds), so `walk` has support 2 < 3 and must stay out of the search.
    _add_sample(project_id, "walk", 0.50, animal_id=500)
    _add_sample(project_id, "walk", 0.50, animal_id=501)

    result = _calibrate(project_id)

    assert result["saved"] is True, result
    assert "walk" in result["metrics"]["excluded_classes"]
    stored = _stored(project_id)
    assert stored["thresholds"]["walk_speed"] == pytest.approx(BEHAVIOR_WALK_SPEED)
    assert stored["thresholds"]["active_speed"] == pytest.approx(
        rules.DEFAULT_THRESHOLDS["active_speed"])
    assert stored["thresholds"]["active_displacement"] == pytest.approx(
        rules.DEFAULT_THRESHOLDS["active_displacement"])


# ---------------------------------------------------------------------------
# 4. manual labels win; fewer than ten usable labels is an honest refusal
# ---------------------------------------------------------------------------
def test_manual_labels_win_when_there_are_ten_of_them():
    project_id = _mk_project("behavior_calib_manual")
    for index in range(12):
        _add_sample(project_id, "eat", 0.85, animal_id=index,
                    behavior_source="manual")
        _add_sample(project_id, "stand", 0.35, animal_id=100 + index,
                    behavior_source="manual")
    # Two machine labels that would poison the fit if they were used.
    _add_sample(project_id, "eat", 0.10, animal_id=900, behavior_source="heuristic")

    result = _calibrate(project_id)

    assert result["manual_only"] is True
    assert result["n_pairs"] == 24
    assert result["metrics"]["n_samples"] == 24


def test_calibration_needs_ten_labels():
    project_id = _mk_project("behavior_calib_small")
    for index in range(3):
        _add_sample(project_id, "stand", 0.2, animal_id=index)

    result = _calibrate(project_id)

    assert result["error"] == "Мало данных (нужно >= 10 размеченных поведений)"
    assert result["key"] == "behavior.calibrate.notEnough"
    assert result["min_required"] == 10
    assert _stored(project_id) is None


# ---------------------------------------------------------------------------
# 5. legacy keys, reset
# ---------------------------------------------------------------------------
def test_legacy_key_is_ignored():
    from services.settings_service import set_setting

    project_id = _mk_project("behavior_calib_legacy")
    db = SessionLocal()
    try:
        set_setting(db, f"behavior_thresholds_{project_id}", json.dumps({
            "drink_thr": 0.1, "active_delta": 0.0,
            "active_per_frame": 0.0, "active_bbox_ratio": 0.0,
        }))
    finally:
        db.close()

    invalidate_thresholds_cache(project_id)
    db = SessionLocal()
    try:
        assert _get_thresholds_cached(project_id, db) == rules.DEFAULT_THRESHOLDS
        payload = get_behavior_thresholds(db, project_id)
    finally:
        db.close()
    assert payload["source"] == "default"
    assert payload["effective"] == pytest.approx(rules.DEFAULT_THRESHOLDS)


def test_reset_deletes_v2_and_legacy():
    from models import Setting
    from services.settings_service import set_setting

    project_id = _mk_project("behavior_calib_reset")
    # A pre-fix build wrote the payload to `settings`; reset must clean that key
    # too, together with the row the live build writes.
    _seed_calibration(project_id, rules.DEFAULT_THRESHOLDS, fingerprint="x")
    db = SessionLocal()
    try:
        set_setting(db, f"behavior_calibration_{project_id}", json.dumps({
            "version": 2, "thresholds": dict(rules.DEFAULT_THRESHOLDS),
            "metrics": {"cv_macro_f1": 0.5}, "data_fingerprint": "x",
            "producible_classes": list(rules.PRODUCIBLE_CLASSES),
            "created_at": "2026-12-13T00:00:00",
        }))
        set_setting(db, f"behavior_thresholds_{project_id}", "{}")
        set_setting(db, "behavior_thresholds_global", "{}")
        assert get_behavior_thresholds(db, project_id)["source"] == "calibrated"

        result = reset_behavior_calibration(db, project_id)

        assert result == {"status": "reset"}
        keys = {row.key for row in db.query(Setting).filter(
            Setting.key.in_([f"behavior_calibration_{project_id}",
                             f"behavior_thresholds_{project_id}",
                             "behavior_thresholds_global"])).all()}
        assert keys == set()
        assert (db.query(BehaviorCalibration)
                  .filter(BehaviorCalibration.project_id == project_id)
                  .count()) == 0
        assert get_behavior_thresholds(db, project_id)["source"] == "default"
    finally:
        db.close()

    # The cache must not keep answering with the deleted set.
    invalidate_thresholds_cache(project_id)
    db = SessionLocal()
    try:
        assert _get_thresholds_cached(project_id, db) == rules.DEFAULT_THRESHOLDS
    finally:
        db.close()


# ---------------------------------------------------------------------------
# 6. project lifecycle: a hard delete takes the calibration with it
# ---------------------------------------------------------------------------
def test_purge_projects_removes_the_calibration_and_its_cache_entry():
    """A deleted project must not hand its calibration to whoever takes its id.

    ``behavior_calibrations`` is keyed by ``project_id`` without a foreign key,
    and SQLite gives a new project the id of a deleted one; the thresholds cache
    also keeps an id for 60 s. So the row **and** the cache entry have to go with
    the project: after ``_purge_projects`` the id must answer ``source="default"``
    with no metrics — the defect the security audit reproduced over HTTP.
    """
    from services.project_service import _purge_projects

    project_id = _mk_project("behavior_calib_purge")
    purged = {"head_down": 1.55, "lie_hoof": 0.4, "lie_extent": 1.2,
              "walk_speed": 0.3, "active_speed": 1.1, "active_displacement": 0.7}
    _seed_calibration(project_id, purged, fingerprint="purged")

    # The row governs the project, and the read lands in the 60 s cache.
    db = SessionLocal()
    try:
        assert _get_thresholds_cached(project_id, db) == pytest.approx(purged)
    finally:
        db.close()

    # The real delete path: `DELETE /projects/{id}/permanent`, the trash-TTL
    # purge and `empty trash` all call this helper.
    db = SessionLocal()
    try:
        assert _purge_projects(db, [project_id]) == 1
        assert db.query(Project).filter(Project.id == project_id).count() == 0
        assert (db.query(BehaviorCalibration)
                  .filter(BehaviorCalibration.project_id == project_id)
                  .count()) == 0
    finally:
        db.close()

    # No cache reset here on purpose: the purge itself must have dropped the
    # entry, or the same id keeps answering the deleted project's thresholds.
    db = SessionLocal()
    try:
        assert _get_thresholds_cached(project_id, db) == rules.DEFAULT_THRESHOLDS
        payload = get_behavior_thresholds(db, project_id)
    finally:
        db.close()
    assert payload["source"] == "default"
    assert payload["metrics"] is None
    assert payload["effective"] == pytest.approx(rules.DEFAULT_THRESHOLDS)

    invalidate_thresholds_cache(project_id)
