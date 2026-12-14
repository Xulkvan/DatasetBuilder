"""[BEHAVIOR-V2] Every behaviour HTTP endpoint, in one domain router.

The paths are byte-identical to the ones the shipped UI and API v2 clients call,
and ``services/route_permissions`` already lists each ``(method, path)`` pair, so
the RBAC middleware answers exactly as before the move. Do not renumber a path:
an unlisted ``/api/`` path fails closed with 403 even in local mode.

Rights (docs/behavior-v2-plan.md §3.7) are enforced by
``_global_auth_middleware`` against that table: ``model.inference`` for predict,
audit and calibrate, ``model.manage`` for training and for the engine switch
(project configuration), ``pipeline.run`` for "recompute behaviour" (it starts a
background pipeline), ``annotation.write`` for the GETs (thresholds, summary,
review, classifier meta). Explicit ``check_project_access`` /
``check_image_access`` calls add the per-project IDOR rule on top.
"""
from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy.orm import Session

from database import get_db
from models import Annotation, ImageModel, Keypoint
from schemas import PredictBehaviorIn
from services import behavior_model
from services.auth_service import get_current_user
from services.behavior_service import BehaviorEngineError, predict_behavior_from_keypoints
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
    the calibration, the engine word and the ADR-0025 canonical map belong to it.
    The session is handed over for the same reason: without it the predictor
    cannot read the project's engine or its canonical map and would open a
    second connection for the thresholds anyway.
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
                                             project_id=img.project_id, db=db)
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
    """Delete the v2 calibration and both retired v1 keys, then drop the cache."""
    check_project_access(db, project_id, user)
    from services.behavior_service import reset_behavior_calibration
    return reset_behavior_calibration(db, project_id)


@router.get("/api/projects/{project_id}/behavior/thresholds")
def get_behavior_thresholds(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    """The live rule thresholds: values, source, metrics, staleness, engine.

    Only the six thresholds the rules read are returned (torso lengths and
    torso lengths per second); the retired v1 names (``drink_thr``,
    ``active_delta``, ``active_per_frame``, ``active_bbox_ratio``) are gone
    because no rule reads them any more.
    """
    check_project_access(db, project_id, user)
    from services.behavior_service import get_behavior_thresholds as _payload
    return _payload(db, project_id)


@router.get("/api/projects/{project_id}/behavior/summary")
def behavior_summary(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    """What the settings panel shows: label counts, weak classes, calibration state."""
    check_project_access(db, project_id, user)
    from services.behavior_service import behavior_summary as _summary
    return _summary(db, project_id)


@router.get("/api/projects/{project_id}/behavior/review")
def behavior_review(project_id: int, limit: int = 100,
                    only_disagreements: bool = True,
                    user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    """Frames where the rules disagree with the human label ("check labelling").

    ``limit`` defaults to 100 and is clamped to 500 (not a 4xx: the panel asks
    for a page, not for a validation error). ``only_disagreements=true`` filters
    the rows; ``total``/``disagreements`` always describe the whole set.
    """
    check_project_access(db, project_id, user)
    from services.behavior_service import behavior_review as _review
    return _review(db, project_id, limit=limit,
                   only_disagreements=only_disagreements)


@router.post("/api/projects/{project_id}/behavior/train_classifier")
def train_behavior_clf(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    """Train the project's behaviour model; refusals are honest 400s.

    The refusal order, the grouped CV and the promotion gate live in
    ``services.behavior_model.train``; this handler only turns its
    :class:`ModelRefused` body into the plan's ``{"detail": {...}}`` so the panel
    can print ``t(detail.key)`` and the exact numbers.
    """
    check_project_access(db, project_id, user)
    try:
        return behavior_model.train(db, project_id)
    except behavior_model.ModelRefused as refusal:
        raise HTTPException(400, refusal.body) from refusal


@router.get("/api/projects/{project_id}/behavior/classifier_meta")
def behavior_classifier_meta(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    """What the ML artifact is: absent, usable, or stale with a reason.

    Never a 404 and never a 500 for a corrupt file: an unreadable artifact is a
    report the settings panel renders.
    """
    check_project_access(db, project_id, user)
    from services.behavior_service import get_behavior_classifier_meta
    return get_behavior_classifier_meta(db, project_id)


@router.post("/api/projects/{project_id}/behavior/engine")
def set_behavior_engine(project_id: int,
                        payload: dict = Body(default_factory=dict),
                        user: dict = Depends(get_current_user),
                        db: Session = Depends(get_db)):
    """Store the project's engine word: ``auto``, ``rules`` or ``ml``.

    ``ml`` on a project with no loadable artifact is a 409 (a state conflict,
    not malformed input) and leaves the stored word untouched. The service owns
    both refusals so the panel can rely on one table of answers.
    """
    check_project_access(db, project_id, user)
    from services.behavior_service import set_project_engine
    engine = payload.get("engine") if isinstance(payload, dict) else None
    try:
        return set_project_engine(db, project_id, engine)
    except BehaviorEngineError as refusal:
        raise HTTPException(refusal.status_code, refusal.body) from refusal


@router.post("/api/projects/{project_id}/behavior/recompute")
def recompute_behavior(project_id: int,
                       payload: dict = Body(default_factory=dict),
                       user: dict = Depends(get_current_user),
                       db: Session = Depends(get_db)):
    """Apply the project's engine to every frame — in the background.

    Only the behaviour stage runs: ``empty`` (the default, and the answer for a
    missing or unknown mode) fills frames without a label, ``all`` rewrites them
    (``mode="replace"``). The behaviour stage itself writes
    ``Annotation.behavior_source`` (``heuristic``/``classifier``); progress is the
    shipped ``GET /pipeline/status``. A pipeline that is already running is a
    409, so two recomputes cannot interleave.
    """
    check_project_access(db, project_id, user)
    mode = payload.get("mode") if isinstance(payload, dict) else None
    mode = "all" if mode == "all" else "empty"
    from services.pipeline_service import start_pipeline
    try:
        start_pipeline(
            project_id,
            mode=("replace" if mode == "all" else "add"),
            enabled_stages={"autolabel": False, "pose": False,
                            "track": False, "behavior": True},
        )
    except RuntimeError as busy:
        raise HTTPException(409, {"key": "behavior.recompute.busy",
                                 "fallback": "Pipeline is running"}) from busy
    return {"status": "started", "mode": mode}
