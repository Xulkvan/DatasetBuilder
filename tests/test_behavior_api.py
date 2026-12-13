"""[BEHAVIOR-V2] routers/behavior.py: the moved endpoints keep their contract.

Pins the three shipped defects this stage closes on the HTTP surface: the bbox
reaches the predictor (bug 1), the project comes from the image (bug 4 "foreign
project"), and every moved path exists once, at its old address, behind the
same RBAC row.
"""
from __future__ import annotations

import importlib
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from app import (
    app, SessionLocal, Project, ImageModel, Annotation, Keypoint,
)

client = TestClient(app, headers={"X-Requested-With": "DatasetBuilder"})

#: Every behaviour endpoint this stage moved. Method + path are frozen: the RBAC
#: table keys on them and an unlisted path fails closed with 403.
MOVED_ROUTES = (
    ("post", "/api/images/{image_id}/predict_behavior"),
    ("post", "/api/images/{image_id}/behavior_audit"),
    ("post", "/api/projects/{project_id}/behavior/calibrate"),
    ("delete", "/api/projects/{project_id}/behavior/calibrate"),
    ("get", "/api/projects/{project_id}/behavior/thresholds"),
    ("post", "/api/projects/{project_id}/behavior/train_classifier"),
    ("get", "/api/projects/{project_id}/behavior/classifier_meta"),
)


def kp(name, x, y, visibility=1.0):
    return {"name": name, "x": x, "y": y, "visibility": visibility}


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
                           path="/tmp/_behavior_api_" + filename,
                           width=640, height=640, is_deleted=False)
        db.add(image)
        db.commit()
        db.refresh(image)
        return image.id
    finally:
        db.close()


def _mk_annotation(image_id, behavior="eat", animal_id=None):
    db = SessionLocal()
    try:
        annotation = Annotation(image_id=image_id, x=0.1, y=0.2, w=0.4, h=0.4,
                                label="pig", behavior=behavior,
                                animal_id=animal_id)
        db.add(annotation)
        db.commit()
        db.refresh(annotation)
        return annotation.id
    finally:
        db.close()


def _iter_routes(routes):
    """Flatten FastAPI's lazy ``_IncludedRouter`` wrappers.

    ``app.include_router`` stores each included router as a wrapper object in
    this FastAPI version, so ``app.routes`` is not flat and a wrapper has no
    ``path``; the real routes hang off ``original_router``.
    """
    for route in routes:
        inner = getattr(route, "original_router", None)
        if inner is not None and hasattr(inner, "routes"):
            yield from _iter_routes(inner.routes)
        else:
            yield route


def _route_pairs():
    pairs = []
    for route in _iter_routes(app.routes):
        path = getattr(route, "path", None)
        for method in (getattr(route, "methods", None) or set()):
            if method in ("HEAD", "OPTIONS"):
                continue
            pairs.append((method.lower(), path))
    return pairs


class TestRoutesAreNotDuplicated:
    def test_each_moved_route_is_registered_once(self):
        pairs = _route_pairs()
        for pair in MOVED_ROUTES:
            assert pairs.count(pair) == 1, f"{pair} registered {pairs.count(pair)}x"

    def test_openapi_lists_each_moved_path(self):
        paths = app.openapi()["paths"]
        for method, path in MOVED_ROUTES:
            assert path in paths, path
            assert method in paths[path], (method, path, sorted(paths[path]))


class TestBboxReachesThePredictor:
    """Bug 1: the local ``PredictBehaviorIn`` shadow dropped ``bbox``."""

    def test_bbox_is_forwarded(self):
        project_id = _mk_project("behavior_api_bbox")
        image_id = _mk_image(project_id, "bbox.jpg")

        response = client.post(
            f"/api/images/{image_id}/predict_behavior",
            json={"keypoints": [kp("nose", 0.4, 0.84), kp("withers", 0.5, 0.5)],
                  "bbox": {"x": 0.1, "y": 0.3, "w": 0.6, "h": 0.6}},
        )

        assert response.status_code == 200, response.text
        body = response.json()
        assert body["diag"]["bbox_provided"] is True
        assert "deprecated" not in body

    def test_missing_bbox_is_reported_as_deprecated(self):
        project_id = _mk_project("behavior_api_no_bbox")
        image_id = _mk_image(project_id, "no_bbox.jpg")

        response = client.post(
            f"/api/images/{image_id}/predict_behavior",
            json={"keypoints": [kp("nose", 0.5, 0.9), kp("withers", 0.5, 0.4)]},
        )

        assert response.status_code == 200, response.text
        body = response.json()
        assert body["deprecated"] is True
        assert body["diag"]["bbox_provided"] is False


class TestProjectComesFromTheImage:
    """Bug 4: the thresholds must never come from a "current" project."""

    def test_thresholds_are_looked_up_for_the_images_project(self, monkeypatch):
        from services import behavior_service

        project_a = _mk_project("behavior_api_project_a")
        project_b = _mk_project("behavior_api_project_b")
        image_a = _mk_image(project_a, "a.jpg")

        seen = []

        def fake_get_thresholds(project_id, db=None):
            seen.append(project_id)
            return None

        monkeypatch.setattr(behavior_service, "_get_thresholds_cached",
                            fake_get_thresholds)

        response = client.post(
            f"/api/images/{image_a}/predict_behavior",
            json={"keypoints": [kp("nose", 0.5, 0.4), kp("withers", 0.5, 0.3)],
                  "bbox": {"x": 0.1, "y": 0.1, "w": 0.5, "h": 0.5}},
        )

        assert response.status_code == 200, response.text
        assert seen, "the predictor did not resolve any thresholds"
        assert set(seen) == {project_a}, seen
        assert project_b not in seen


class TestMovedEndpointsAnswer:
    """One request per moved endpoint: none is missing, none answers 405/5xx."""

    def test_every_moved_endpoint_responds(self):
        project_id = _mk_project("behavior_api_reach")
        image_id = _mk_image(project_id, "reach.jpg")
        _mk_annotation(image_id, behavior="eat")

        calls = [
            ("post", f"/api/images/{image_id}/predict_behavior",
             {"keypoints": [kp("nose", 0.5, 0.6), kp("withers", 0.5, 0.4)],
              "bbox": {"x": 0.1, "y": 0.1, "w": 0.5, "h": 0.5}}, 200),
            ("post", f"/api/images/{image_id}/behavior_audit", {}, 200),
            ("post", f"/api/projects/{project_id}/behavior/calibrate", None, 200),
            ("get", f"/api/projects/{project_id}/behavior/thresholds", None, 200),
            ("post", f"/api/projects/{project_id}/behavior/train_classifier", None, 400),
            ("get", f"/api/projects/{project_id}/behavior/classifier_meta", None, 200),
            ("delete", f"/api/projects/{project_id}/behavior/calibrate", None, 200),
        ]
        for method, url, payload, expected in calls:
            kwargs = {} if payload is None else {"json": payload}
            response = getattr(client, method)(url, **kwargs)
            assert response.status_code == expected, (method, url, response.text)

    def test_classifier_meta_shape_without_an_artifact(self):
        project_id = _mk_project("behavior_api_meta")

        response = client.get(
            f"/api/projects/{project_id}/behavior/classifier_meta")

        assert response.status_code == 200
        assert response.json() == {"exists": False}

    def test_thresholds_keep_the_shipped_default_keys(self):
        """The endpoint answers the shipped defaults — now the v2 key set.

        S2 replaced the v1 payload (``drink_thr``, ``active_delta``,
        ``active_per_frame``, ``active_bbox_ratio``) with the six values the
        rules actually read, plus where they came from. Same meaning, new key
        set: a project with no calibration answers the defaults from `config.py`.
        """
        project_id = _mk_project("behavior_api_thresholds")

        response = client.get(f"/api/projects/{project_id}/behavior/thresholds")

        assert response.status_code == 200
        body = response.json()
        assert set(body) == {"effective", "source", "metrics", "stale",
                             "engine", "excluded_classes"}
        assert set(body["effective"]) == {"head_down", "lie_hoof", "lie_extent",
                                          "walk_speed", "active_speed",
                                          "active_displacement"}
        assert body["source"] == "default"
        assert body["metrics"] is None
        assert body["stale"] is False
        assert body["engine"] == "rules"
        assert body["excluded_classes"] == ["drink"]


class TestRbacTable:
    """Task 23: every moved path is already in the RBAC table, unchanged."""

    CASES = (
        ("POST", "/api/images/7/predict_behavior", "model.inference"),
        ("POST", "/api/images/7/behavior_audit", "model.inference"),
        ("POST", "/api/projects/3/behavior/calibrate", "model.inference"),
        ("DELETE", "/api/projects/3/behavior/calibrate", "model.inference"),
        ("GET", "/api/projects/3/behavior/thresholds", "annotation.write"),
        ("POST", "/api/projects/3/behavior/train_classifier", "model.manage"),
        ("GET", "/api/projects/3/behavior/classifier_meta", "annotation.write"),
    )

    def test_moved_routes_keep_their_permission(self):
        from services.route_permissions import match_permission

        for method, path, expected in self.CASES:
            assert match_permission(method, path) == expected, (method, path)


class TestAccessControl:
    """Task 22: no session -> 401, no project access -> 403, admin -> 200."""

    def test_predict_requires_a_session_and_project_access(
            self, monkeypatch, tmp_path, clean_auth_db):
        monkeypatch.setenv("AUTH_MODE", "team")
        monkeypatch.setenv("DB_ENGINE", "sqlite")
        monkeypatch.setenv("DB_PATH", str(tmp_path / "behavior_api_team.db"))
        monkeypatch.setenv("DATA_ROOT", str(tmp_path))
        import config as config_module
        importlib.reload(config_module)
        import app as app_module
        importlib.reload(app_module)

        team = TestClient(app_module.app)
        created = team.post("/api/setup/admin",
                            json={"username": "admin",
                                  "password": "admin12345678"})
        assert created.status_code == 200, created.text
        assert team.post("/api/users", json={
            "username": "ann", "password": "ann12345678",
            "role": "annotator"}).status_code == 200
        project = team.post("/api/projects",
                            data={"name": "BEHAVIOR_API_P1", "object_class": "pig"})
        assert project.status_code == 200, project.text
        project_id = project.json()["id"]

        db = app_module.SessionLocal()
        try:
            image = app_module.ImageModel(
                project_id=project_id, filename="team.jpg",
                path="/tmp/_behavior_api_team.jpg", width=640, height=640,
                is_deleted=False)
            db.add(image)
            db.commit()
            db.refresh(image)
            image_id = image.id
        finally:
            db.close()

        body = {"keypoints": [kp("nose", 0.5, 0.4), kp("withers", 0.5, 0.3)]}
        url = f"/api/images/{image_id}/predict_behavior"

        # annotator without access to the project
        team.post("/api/auth/logout")
        assert team.post("/api/auth/login", json={
            "username": "ann", "password": "ann12345678"}).status_code == 200
        assert team.post(url, json=body).status_code == 403

        # no session at all
        team.post("/api/auth/logout")
        assert team.post(url, json=body).status_code == 401

        # the admin owns the project
        assert team.post("/api/auth/login", json={
            "username": "admin", "password": "admin12345678"}).status_code == 200
        assert team.post(url, json=body).status_code == 200
