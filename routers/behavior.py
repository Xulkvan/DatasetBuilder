"""[BEHAVIOR-V2] Every behaviour HTTP endpoint, in one domain router.

The paths are byte-identical to the ones the shipped UI and API v2 clients call,
and ``services/route_permissions`` already lists each ``(method, path)`` pair, so
the RBAC middleware answers exactly as before the move. Do not renumber a path:
an unlisted ``/api/`` path fails closed with 403 even in local mode.

Rights (docs/behavior-v2-plan.md §3.7) are enforced by
``_global_auth_middleware`` against that table: ``model.inference`` for predict,
audit and calibrate, ``model.manage`` for training, ``annotation.write`` for the
GETs. Explicit ``check_project_access`` / ``check_image_access`` calls add the
per-project IDOR rule on top.
"""
from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy.orm import Session

from database import get_db
from models import Annotation, ImageModel, Keypoint, Project, Setting
from schemas import PredictBehaviorIn
from services.auth_service import get_current_user
from services.behavior_service import predict_behavior_from_keypoints
from services.motion_service import _check_motion
from services.project_access import check_image_access, check_project_access

router = APIRouter()


@router.post("/api/images/{image_id}/predict_behavior")
def predict_behavior(image_id: int,
                     payload: PredictBehaviorIn = Body(default_factory=PredictBehaviorIn),
                     user: dict = Depends(get_current_user),
                     db: Session = Depends(get_db)):
    """V8.8.2: определить поведение по скелету + движению.

    ``payload.bbox`` reaches the predictor: without it the rules cannot
    normalise to the frame and answer ``deprecated`` (bug 1). The project is
    the **image's** project — never a client-supplied or "current" one — because
    the calibration and the ADR-0025 canonical map belong to it.
    """
    img = check_image_access(db, image_id, user)
    kps = payload.keypoints or []
    motion = None
    if payload.animal_id is not None:
        motion = _check_motion(db, image_id, payload.animal_id)
    if not kps and not motion:
        return {"behavior": None, "confidence": 0.0,
                "reason": "no_keypoints_supplied"}
    result = predict_behavior_from_keypoints(kps, motion=motion, bbox=payload.bbox,
                                             project_id=img.project_id)
    result["received_points"] = len(kps)
    result["visible_names"] = sorted([
        str(p.get("name", "")) for p in kps
        if float(p.get("visibility", 1.0)) >= 0.5
    ])
    return result


@router.post("/api/images/{image_id}/behavior_audit")
def behavior_audit(image_id: int, payload: PredictBehaviorIn = Body(default_factory=PredictBehaviorIn),
                   user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    """Сравнивает эвристику с ручной разметкой; возвращает согласие."""
    check_image_access(db, image_id, user)
    img = db.query(ImageModel).filter(ImageModel.id == image_id).first()
    if not img:
        raise HTTPException(404, {"key": "error.imageNotFound", "fallback": "Image not found"})
    anns = db.query(Annotation).filter(Annotation.image_id == image_id).order_by(Annotation.id).all()
    rows = []
    agree = 0
    total = 0
    for a in anns:
        if not a.behavior:
            continue
        kps = [{"name": k.name, "x": k.x, "y": k.y, "visibility": k.visibility}
               for k in db.query(Keypoint).filter(Keypoint.annotation_id == a.id).all()]
        if not kps:
            continue
        bbox = {"x": a.x, "y": a.y, "w": a.w, "h": a.h}
        r = predict_behavior_from_keypoints(kps, motion=None, bbox=bbox, project_id=img.project_id, db=db)
        heuristic = r.get("behavior")
        human = a.behavior
        ok = (heuristic == human)
        total += 1
        if ok:
            agree += 1
        rows.append({"ann_id": a.id, "animal_id": a.animal_id,
                     "heuristic": heuristic, "human": human,
                     "agree": ok, "reason": r.get("reason")})
    return {"image_id": image_id, "total": total, "agree": agree,
            "agreement": (agree / total) if total else 0.0, "rows": rows}


@router.post("/api/projects/{project_id}/behavior/calibrate")
def run_calibration(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user)
    from services.behavior_service import calibrate_behavior_thresholds
    return calibrate_behavior_thresholds(db, project_id)


@router.delete("/api/projects/{project_id}/behavior/calibrate")
def reset_calibration(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user)
    key = f"behavior_thresholds_{project_id}"
    row = db.query(Setting).filter(Setting.key == key).first()
    if row:
        db.delete(row)
        db.commit()
    # сбрасываем кэш,
    # чтобы дефолты применились без ожидания TTL
    from services.behavior_service import invalidate_thresholds_cache
    invalidate_thresholds_cache(project_id)
    return {"status": "reset"}


@router.get("/api/projects/{project_id}/behavior/thresholds")
def get_behavior_thresholds(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user)
    from services.settings_service import get_setting
    from config import (BEHAVIOR_DRINK_NOSE_Y, BEHAVIOR_ACTIVE_DELTA,
                        BEHAVIOR_ACTIVE_DELTA_PER_FRAME, BEHAVIOR_ACTIVE_BBOX_RATIO)
    import json
    t_json = get_setting(db, f"behavior_thresholds_{project_id}", None)
    if t_json is None:
        t_json = get_setting(db, "behavior_thresholds_global", None)
    if t_json:
        return json.loads(t_json)
    return {
        "drink_thr": BEHAVIOR_DRINK_NOSE_Y,
        "active_delta": BEHAVIOR_ACTIVE_DELTA,
        "active_per_frame": BEHAVIOR_ACTIVE_DELTA_PER_FRAME,
        "active_bbox_ratio": BEHAVIOR_ACTIVE_BBOX_RATIO
    }


@router.post("/api/projects/{project_id}/behavior/train_classifier")
def train_behavior_clf(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    """Обучить RandomForest-классификатор поведения из текущей разметки."""
    check_project_access(db, project_id, user)
    from services.behavior_service import train_behavior_classifier
    proj = (db.query(Project)
              .filter(Project.id == project_id).first())
    if not proj:
        raise HTTPException(404, {"key": "error.projectNotFound",
                                 "fallback": "Project not found"})
    result = train_behavior_classifier(db, project_id)
    if result.get("error"):
        raise HTTPException(400, result["error"])
    return result


@router.get("/api/projects/{project_id}/behavior/classifier_meta")
def behavior_classifier_meta(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    """[FIX:v1341-backend] Мета обученного классификатора."""
    check_project_access(db, project_id, user)
    from services.behavior_service import get_behavior_classifier_meta
    m = get_behavior_classifier_meta(project_id)
    if not m:
        return {"exists": False}
    return m
