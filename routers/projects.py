import os
from fastapi import APIRouter, HTTPException, Form, Depends, Body
from sqlalchemy.orm import Session
from sqlalchemy import func
from datetime import timedelta
from typing import Optional

from database import get_db
from services.auth_service import get_current_user, require_permission
from fastapi import Request  # noqa: F811
from sqlalchemy import or_
from services.project_access import (
    check_project_access, check_image_access,
    ADMIN_MANAGER_ROLES,
)
from models import UserProjectAccess
from models import Project, ImageModel, Annotation, Tag, ImageTag, Keypoint
from schemas import ProjectSettingsIn
from logger import utcnow, log_status
from services.image_service import _invalidate_stats_cache
from services.project_service import _purge_projects
from services.settings_service import get_trash_ttl_days
from services.export_service import (
    _split_images,
    _build_letterbox_meta,
    _kp_yolo_row,
    _project_has_keypoints,
)


import re
from fastapi import HTTPException
from config import MAX_OBJECT_CLASS_LEN, MIN_CONFIDENCE, MAX_CONFIDENCE

def _validate_object_class(name: str) -> str:
    n = (name or "").strip()
    if not n:
        raise HTTPException(400, {"key": "error.emptyClassName", "fallback": "Имя класса не может быть пустым"})
    if len(n) > MAX_OBJECT_CLASS_LEN:
        raise HTTPException(400, {"key": "error.classNameTooLong", "fallback": f"Слишком длинное имя класса (макс. {MAX_OBJECT_CLASS_LEN})", "params": {"max_len": MAX_OBJECT_CLASS_LEN}})
    # Unicode-friendly: only exclude control chars
    # and Windows-reserved characters.
    if re.search(r'[<>:"|?*\x00-\x1f]', n):
        raise HTTPException(400, {"key": "error.invalidClassName", "fallback": "Недопустимые символы в имени класса"})
    return n

def _validate_object_class_source(src: str) -> str:
    s = (src or "").strip().lower()
    if s not in ("list", "custom"):
        return "list"
    return s

router = APIRouter()

@router.get("/api/projects")
def list_projects(request: Request, db: Session = Depends(get_db),
                  user: dict = Depends(get_current_user)):
    _q = db.query(Project).filter(Project.is_deleted.is_(False))
    if not user.get("local") and user.get("role") not in ADMIN_MANAGER_ROLES:
        _uid = int(user.get("id") or 0)
        if _uid > 0:
            _direct = db.query(UserProjectAccess.project_id).filter(
                UserProjectAccess.user_id == _uid).subquery()
            _assigned = db.query(ImageModel.project_id).filter(
                ImageModel.assigned_to == _uid,
                ImageModel.is_deleted.is_(False)).distinct().subquery()
            _q = _q.filter(or_(
                Project.id.in_(db.query(_direct.c.project_id)),
                Project.id.in_(db.query(_assigned.c.project_id)),
            ))
        else:
            _q = _q.filter(Project.id == -1)
    rows = _q.order_by(Project.id).all()
    counts = dict(db.query(ImageModel.project_id, func.count(ImageModel.id)).filter(ImageModel.is_deleted.is_(False)).group_by(ImageModel.project_id).all())
    ann_counts = dict(db.query(ImageModel.project_id, func.count(Annotation.id)).join(Annotation, Annotation.image_id == ImageModel.id).filter(ImageModel.is_deleted.is_(False)).group_by(ImageModel.project_id).all())
    return [{
        "id": p.id, "name": p.name, "images_count": int(counts.get(p.id, 0)),
        "annotations_count": int(ann_counts.get(p.id, 0)),
        "object_class": p.object_class or "pig", "object_class_source": p.object_class_source or "list",
        "trash_ttl_days_override": p.trash_ttl_days_override, "data_retention_days": p.data_retention_days, "thumbnail_size": p.thumbnail_size, "default_zoom": p.default_zoom,
        "min_confidence": p.min_confidence,
    } for p in rows]

@router.post("/api/projects")
def create_project(name: str = Form(...), object_class: str = Form("pig"), object_class_source: str = Form("list"), db: Session = Depends(get_db)):
    name = name.strip()
    if not name: raise HTTPException(400, {"key": "error.emptyProjectName", "fallback": "Пустое имя проекта"})
    if len(name) > 255: raise HTTPException(400, {"key": "error.nameTooLong", "fallback": "Слишком длинное имя"})
    cls = _validate_object_class(object_class)
    src = _validate_object_class_source(object_class_source)
    p = Project(name=name, created_at=utcnow(), is_deleted=False, object_class=cls, object_class_source=src)
    db.add(p); db.commit(); db.refresh(p)
    log_status("success", "project", f"Создан проект «{name}» (id={p.id}, класс={cls})")
    return {"id": p.id, "name": p.name, "images_count": 0, "annotations_count": 0, "object_class": p.object_class, "object_class_source": p.object_class_source}

@router.delete("/api/projects/{project_id}")
def soft_delete_project(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user, allow_deleted=True)
    proj = db.query(Project).filter(Project.id == project_id).first()
    if not proj: raise HTTPException(404, {"key": "error.projectNotFound", "fallback": "Project not found"})
    if proj.is_deleted: return {"status": "ok", "deleted_id": project_id, "soft": True, "already_deleted": True}
    proj.is_deleted = True; proj.deleted_at = utcnow(); db.commit()
    log_status("warning", "project", f"Проект «{proj.name}» перемещён в корзину")
    return {"status": "ok", "deleted_id": project_id, "soft": True, "name": proj.name}

@router.post("/api/projects/{project_id}/restore")
def restore_project(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user, allow_deleted=True)
    proj = db.query(Project).filter(Project.id == project_id).first()
    if not proj: raise HTTPException(404, {"key": "error.projectNotFound", "fallback": "Project not found"})
    if not proj.is_deleted: return {"status": "ok", "restored_id": project_id, "name": proj.name, "already_active": True}
    proj.is_deleted = False; proj.deleted_at = None; db.commit()
    log_status("info", "project", f"Проект «{proj.name}» восстановлен из корзины")
    return {"status": "ok", "restored_id": project_id, "name": proj.name}

@router.delete("/api/projects/{project_id}/permanent", dependencies=[Depends(require_permission("project.delete_hard"))])
def permanent_delete_project(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user, allow_deleted=True)
    proj = db.query(Project).filter(Project.id == project_id).first()
    if not proj: raise HTTPException(404, {"key": "error.projectNotFound", "fallback": "Project not found"})
    name = proj.name
    _purge_projects(db, [project_id])
    log_status("warning", "project", f"Проект «{name}» удалён навсегда")
    return {"status": "ok", "deleted_id": project_id, "permanent": True}

@router.get("/api/projects/{project_id}/info")
def project_info(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user)
    proj = db.query(Project).filter(Project.id == project_id).first()
    if not proj: raise HTTPException(404, {"key": "error.projectNotFound", "fallback": "Project not found"})
    images_count = (db.query(func.count(ImageModel.id)).filter(ImageModel.project_id == project_id, ImageModel.is_deleted.is_(False)).scalar() or 0)
    ann_count = (db.query(func.count(Annotation.id)).join(ImageModel, Annotation.image_id == ImageModel.id).filter(ImageModel.project_id == project_id, ImageModel.is_deleted.is_(False)).scalar() or 0)
    _ret = int(getattr(proj, "data_retention_days", 0) or 0)
    return {"id": proj.id, "name": proj.name, "object_class": proj.object_class or "pig", "object_class_source": proj.object_class_source or "list", "images_count": int(images_count), "annotations_count": int(ann_count), "is_deleted": bool(proj.is_deleted), "trash_ttl_days_override": proj.trash_ttl_days_override, "data_retention_days": proj.data_retention_days, "retention_days_effective": (_ret if _ret > 0 else None), "thumbnail_size": proj.thumbnail_size, "default_zoom": proj.default_zoom, "min_confidence": proj.min_confidence, "global_trash_ttl": get_trash_ttl_days(db), "auto_blur_enabled": bool(getattr(proj, "auto_blur_enabled", False)), "auto_blur_classes": getattr(proj, "auto_blur_classes", None)}

@router.patch("/api/projects/{project_id}/settings")
def update_project_settings(project_id: int, payload: ProjectSettingsIn, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user)
    proj = db.query(Project).filter(Project.id == project_id).first()
    if not proj: raise HTTPException(404, {"key": "error.projectNotFound", "fallback": "Project not found"})
    changed = []
    if payload.name is not None:
        new_name = payload.name.strip()
        if not new_name: raise HTTPException(400, {"key": "error.emptyProjectName", "fallback": "Имя проекта не может быть пустым"})
        if len(new_name) > 255: raise HTTPException(400, {"key": "error.nameTooLong", "fallback": "Слишком длинное имя проекта"})
        if proj.name != new_name: proj.name = new_name; changed.append("name")
    if payload.object_class is not None:
        new_class = _validate_object_class(payload.object_class)
        new_src = _validate_object_class_source(payload.object_class_source if payload.object_class_source is not None else (proj.object_class_source or "list"))
        if (proj.object_class or "pig") != new_class or (proj.object_class_source or "list") != new_src:
            ann_count = (db.query(func.count(Annotation.id)).join(ImageModel, Annotation.image_id == ImageModel.id).filter(ImageModel.project_id == project_id, ImageModel.is_deleted.is_(False)).scalar() or 0)
            if ann_count > 0: raise HTTPException(409, {"key": "error.projectHasAnnotations", "fallback": f"В проекте уже размечено {ann_count} рамок.", "params": {"n": ann_count}})
            proj.object_class = new_class; proj.object_class_source = new_src; changed.append(f"класс={new_class}")
    if payload.clear_ttl_override:
        if proj.trash_ttl_days_override is not None: proj.trash_ttl_days_override = None; changed.append("ttl=global")
    elif payload.trash_ttl_days_override is not None:
        v = max(0, min(3650, int(payload.trash_ttl_days_override)))
        if proj.trash_ttl_days_override != v: proj.trash_ttl_days_override = v; changed.append(f"ttl={v}")
    # data_retention_days вне TTL-ветки
    _retention_in = getattr(payload, "data_retention_days", None)
    if _retention_in is not None:
        _rv = max(0, min(3650, int(_retention_in)))
        if proj.data_retention_days != _rv:
            proj.data_retention_days = _rv
            changed.append(f"retention={_rv}")
    if payload.clear_thumbnail_size:
        if proj.thumbnail_size is not None: proj.thumbnail_size = None; changed.append("thumb=default")
    elif payload.thumbnail_size is not None:
        v = int(payload.thumbnail_size)
        if v not in (32, 48, 64, 96): raise HTTPException(400, {"key": "error.invalidThumbSize", "fallback": "thumbnail_size должен быть 32, 48, 64 или 96"})
        if proj.thumbnail_size != v: proj.thumbnail_size = v; changed.append(f"thumb={v}")
    if payload.clear_default_zoom:
        if proj.default_zoom is not None: proj.default_zoom = None; changed.append("zoom=default")
    elif payload.default_zoom is not None:
        zoom = float(payload.default_zoom)
        if zoom not in (None, 1.0, 1.5, 2.0, 3.0, 4.0): raise HTTPException(400, {"key": "error.invalidDefaultZoom", "fallback": "default_zoom некорректен"})
        if proj.default_zoom != zoom: proj.default_zoom = zoom; changed.append(f"zoom={zoom}")
    # V16 W8: autolabel confidence, NULL = inherit CONF_THRESHOLD (0.25).
    if payload.clear_min_confidence:
        if proj.min_confidence is not None: proj.min_confidence = None; changed.append("conf=default")  # type: ignore[assignment]
    elif payload.min_confidence is not None:
        try:
            raw_conf = float(payload.min_confidence)
        except (TypeError, ValueError):
            raise HTTPException(400, {"key": "error.invalidMinConfidence", "fallback": "min_confidence должен быть числом 0.05..0.95"})
        if not (MIN_CONFIDENCE <= raw_conf <= MAX_CONFIDENCE):
            raise HTTPException(400, {"key": "error.invalidMinConfidence", "fallback": "min_confidence должен быть числом 0.05..0.95"})
        conf = round(raw_conf, 2)
        if proj.min_confidence != conf: proj.min_confidence = conf; changed.append(f"conf={conf}")  # type: ignore[assignment]
    # auto-blur settings
    if getattr(payload, "auto_blur_enabled", None) is not None:
        v = bool(payload.auto_blur_enabled)
        if bool(getattr(proj, "auto_blur_enabled", False)) != v:
            proj.auto_blur_enabled = v
            changed.append(f"auto_blur={'on' if v else 'off'}")
    _auto_blur_in = getattr(payload, "auto_blur_classes", None)
    if _auto_blur_in is not None:
        import json as _json
        try:
            classes_json = _json.dumps(list(_auto_blur_in))
        except Exception:
            raise HTTPException(400, {"key": "error.invalidAutoBlurClasses", "fallback": "auto_blur_classes должен быть списком"})
        if (getattr(proj, "auto_blur_classes", None) or None) != classes_json:
            proj.auto_blur_classes = classes_json
            changed.append("auto_blur_classes")
    if not changed: return {"status": "noop"}
    db.commit()
    log_status("info", "project", f"Проект «{proj.name}»: изменения — {', '.join(changed)}")
    return {"id": proj.id, "object_class": proj.object_class, "object_class_source": proj.object_class_source, "trash_ttl_days_override": proj.trash_ttl_days_override, "data_retention_days": proj.data_retention_days, "thumbnail_size": proj.thumbnail_size, "default_zoom": proj.default_zoom, "min_confidence": proj.min_confidence}

@router.post("/api/projects/{project_id}/clear_annotations")
def clear_project_annotations(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user)
    proj = db.query(Project).filter(Project.id == project_id).first()
    if not proj: raise HTTPException(404, {"key": "error.projectNotFound", "fallback": "Project not found"})
    img_ids_q = db.query(ImageModel.id).filter(ImageModel.project_id == project_id, ImageModel.is_deleted.is_(False))
    img_ids = [iid for (iid,) in img_ids_q.all()]
    if not img_ids: return {"status": "ok", "cleared": 0}
    total = (db.query(func.count(Annotation.id)).filter(Annotation.image_id.in_(img_ids)).scalar() or 0)
    _ann_ids = [row.id for row in db.query(Annotation.id).filter(
        Annotation.image_id.in_(img_ids)).all()]
    if _ann_ids:
        db.query(Keypoint).filter(Keypoint.annotation_id.in_(_ann_ids)).delete(synchronize_session=False)
    db.query(Annotation).filter(Annotation.image_id.in_(img_ids)).delete(synchronize_session=False)
    db.commit()
    _invalidate_stats_cache(project_id)
    log_status("warning", "project", f"Проект «{proj.name}»: очищено рамок {total}")
    return {"status": "ok", "cleared": int(total)}

@router.get("/api/projects/trash")
def list_projects_trash(request: Request, db: Session = Depends(get_db),
                        user: dict = Depends(get_current_user)):
    _q = db.query(Project).filter(Project.is_deleted.is_(True))
    if not user.get("local") and user.get("role") not in ADMIN_MANAGER_ROLES:
        _uid = int(user.get("id") or 0)
        if _uid > 0:
            _direct = db.query(UserProjectAccess.project_id).filter(
                UserProjectAccess.user_id == _uid).subquery()
            _q = _q.filter(Project.id.in_(db.query(_direct.c.project_id)))
        else:
            _q = _q.filter(Project.id == -1)
    rows = _q.order_by(Project.deleted_at.desc(), Project.id.desc()).all()
    ttl = get_trash_ttl_days(db)
    now = utcnow()
    out = []
    for r in rows:
        cnt = db.query(func.count(ImageModel.id)).filter(ImageModel.project_id == r.id).scalar() or 0
        days_left = None
        eff_ttl = r.trash_ttl_days_override if r.trash_ttl_days_override is not None else ttl
        if r.deleted_at and eff_ttl > 0: days_left = max(0, (r.deleted_at + timedelta(days=eff_ttl) - now).days)
        out.append({"id": r.id, "name": r.name, "images_count": int(cnt), "deleted_at": r.deleted_at.isoformat() if r.deleted_at else None, "days_left": days_left})
    return out

@router.post("/api/projects/trash/empty", dependencies=[Depends(require_permission("project.delete_hard"))])
def empty_projects_trash(user: dict = Depends(get_current_user),
                         db: Session = Depends(get_db)):
    _all = [r.id for r in db.query(Project.id).filter(Project.is_deleted.is_(True)).all()]
    ids = []
    for _pid in _all:
        try:
            check_project_access(db, _pid, user, allow_deleted=True)
            ids.append(_pid)
        except HTTPException:
            continue
    if not ids: return {"status": "ok", "deleted": 0}
    _purge_projects(db, ids)
    return {"status": "ok", "deleted": len(ids)}

from services.image_service import get_project_stats_cached

@router.get("/api/projects/{project_id}/stats")
def project_stats(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user)
    res = get_project_stats_cached(project_id, db)

    # Добавляем расширенную статистику
    from models import ImageModel, Annotation, Keypoint, ImageTag
    from sqlalchemy import func
    from collections import Counter

    # 1. Распределение поведения
    beh_rows = db.query(Annotation.behavior, func.count(Annotation.id)).join(ImageModel).filter(ImageModel.project_id == project_id, ImageModel.is_deleted == False, Annotation.behavior.isnot(None)).group_by(Annotation.behavior).all()
    res["behavior_dist"] = {b: c for b, c in beh_rows}

    # 2. Источник поведения
    src_rows = db.query(Annotation.behavior_source, func.count(Annotation.id)).join(ImageModel).filter(ImageModel.project_id == project_id, ImageModel.is_deleted == False, Annotation.behavior.isnot(None)).group_by(Annotation.behavior_source).all()
    res["behavior_source_dist"] = {s or 'unknown': c for s, c in src_rows}

    # 3. Треки (одиночки vs длинные)
    track_rows = db.query(Annotation.animal_id, func.count(Annotation.id)).join(ImageModel).filter(ImageModel.project_id == project_id, ImageModel.is_deleted == False, Annotation.animal_id.isnot(None)).group_by(Annotation.animal_id).all()
    single = sum(1 for _, c in track_rows if c == 1)
    long = sum(1 for _, c in track_rows if c >= 10)
    res["track_stats"] = {"total": len(track_rows), "single": single, "long": long}

    return res


@router.get("/api/projects/{project_id}/behavior_agreement")
def behavior_agreement(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    """Cohen's kappa между ручным поведением и эвристикой."""
    check_project_access(db, project_id, user)
    from services.behavior_service import predict_behavior_from_keypoints
    from models import Keypoint
    anns = (db.query(Annotation)
              .join(ImageModel, Annotation.image_id == ImageModel.id)
              .filter(ImageModel.project_id == project_id, ImageModel.is_deleted.is_(False),
                      Annotation.behavior.isnot(None))
              .all())
    pairs = []
    for a in anns:
        kps = [{"name": k.name, "x": k.x, "y": k.y, "visibility": k.visibility}
               for k in db.query(Keypoint).filter(Keypoint.annotation_id == a.id).all()]
        if not kps:
            continue
        bbox = {"x": a.x, "y": a.y, "w": a.w, "h": a.h}
        r = predict_behavior_from_keypoints(kps, bbox=bbox)
        h = r.get("behavior")
        if h:
            pairs.append((a.behavior, h))
    n = len(pairs)
    if n == 0:
        return {"n": 0, "kappa": None, "note": "no_pairs"}
    labels = sorted(set([p[0] for p in pairs] + [p[1] for p in pairs]))
    idx = {l: i for i, l in enumerate(labels)}
    mat = [[0] * len(labels) for _ in labels]
    for human, heur in pairs:
        mat[idx[human]][idx[heur]] += 1
    po = sum(mat[i][i] for i in range(len(labels))) / n
    row_sum = [sum(row) for row in mat]
    col_sum = [sum(mat[i][j] for i in range(len(labels))) for j in range(len(labels))]
    pe = sum(row_sum[i] * col_sum[i] for i in range(len(labels))) / (n * n)
    kappa = (po - pe) / (1 - pe) if (1 - pe) != 0 else None
    return {"n": n, "po": round(po, 4), "pe": round(pe, 4),
            "kappa": round(kappa, 4) if kappa is not None else None,
            "labels": labels, "matrix": mat}


@router.get("/api/projects/{project_id}/tracks/quality")
def tracks_quality(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user)
    from collections import defaultdict
    rows = (db.query(Annotation.animal_id, ImageModel.id, ImageModel.video_id, ImageModel.frame_index)
              .join(ImageModel, Annotation.image_id == ImageModel.id)
              .filter(ImageModel.project_id == project_id, ImageModel.is_deleted.is_(False),
                      Annotation.animal_id.isnot(None))
              .all())
    by_aid = defaultdict(list)
    for aid, iid, vid, fidx in rows:
        by_aid[int(aid)].append((vid, fidx or 0))
    single_frame = []
    big_gaps = []
    for aid, frames in by_aid.items():
        if len(frames) == 1:
            single_frame.append(aid)
            continue
        frames_sorted = sorted(frames, key=lambda x: (x[0] or 0, x[1]))
        for i in range(1, len(frames_sorted)):
            v1, f1 = frames_sorted[i-1]
            v2, f2 = frames_sorted[i]
            if v1 != v2:
                continue
            gap = f2 - f1
            if gap > 3:
                big_gaps.append({"animal_id": aid, "from_frame": f1, "to_frame": f2, "gap": gap})
    total_tracks = len(by_aid)
    return {
        "total_tracks": total_tracks,
        "single_frame_tracks": single_frame,
        "single_frame_pct": (len(single_frame) / total_tracks * 100) if total_tracks else 0.0,
        "big_gaps": sorted(big_gaps, key=lambda x: -x["gap"])[:20],
    }

# Снимок версии датасета
@router.post("/api/projects/{project_id}/version")
def create_dataset_version(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user)
    from models import DatasetVersion
    from services.versioning_service import calculate_dataset_hash
    proj = db.query(Project).filter(Project.id == project_id).first()
    if not proj:
        raise HTTPException(404, {"key": "error.projectNotFound",
                                 "fallback": "Project not found"})
    h = calculate_dataset_hash(db, project_id)
    img_count = int(db.query(func.count(ImageModel.id)).filter(
        ImageModel.project_id == project_id,
        ImageModel.is_deleted.is_(False)).scalar() or 0)
    ann_count = int(db.query(func.count(Annotation.id)).join(
        ImageModel, Annotation.image_id == ImageModel.id).filter(
        ImageModel.project_id == project_id,
        ImageModel.is_deleted.is_(False)).scalar() or 0)
    kp_count = int(db.query(func.count(Keypoint.id))
                     .join(Annotation, Keypoint.annotation_id == Annotation.id)
                     .join(ImageModel, Annotation.image_id == ImageModel.id)
                     .filter(ImageModel.project_id == project_id,
                             ImageModel.is_deleted.is_(False)).scalar() or 0)
    beh_count = int(db.query(func.count(Annotation.id))
                      .join(ImageModel, Annotation.image_id == ImageModel.id)
                      .filter(ImageModel.project_id == project_id,
                              ImageModel.is_deleted.is_(False),
                              Annotation.behavior.isnot(None)).scalar() or 0)
    row = DatasetVersion(project_id=project_id, hash=h,
                         created_at=utcnow(),
                         image_count=img_count,
                         annotation_count=ann_count,
                         keypoint_count=kp_count,
                         behavior_count=beh_count)
    db.add(row); db.commit(); db.refresh(row)
    log_status("info", "project",
               f"Snapshot проекта #{project_id}: hash={h[:12]}…")
    return {"id": row.id, "hash": h,
            "image_count": img_count, "annotation_count": ann_count,
            "created_at": row.created_at.isoformat() if row.created_at else None}


@router.get("/api/projects/{project_id}/versions")
def list_dataset_versions(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user)
    from models import DatasetVersion
    rows = (db.query(DatasetVersion)
              .filter(DatasetVersion.project_id == project_id)
              .order_by(DatasetVersion.id.desc())
              .limit(50).all())
    return [{"id": r.id, "hash": r.hash,
             "image_count": r.image_count,
             "annotation_count": r.annotation_count,
             "created_at": r.created_at.isoformat() if r.created_at else None}
            for r in rows]

# ============================================================================
# Parquet, SQL, CVAT
# ============================================================================
@router.get("/api/projects/{project_id}/export/parquet")
def export_parquet(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user)
    import io as _io
    import zipfile as _zip
    try:
        import pandas as _pd
    except ImportError:
        raise HTTPException(501, "pandas не установлен — Parquet недоступен")
    proj = db.query(Project).filter(Project.id == project_id).first()
    if not proj:
        raise HTTPException(404, {"key": "error.projectNotFound",
                                 "fallback": "Project not found"})
    rows = (db.query(Annotation, ImageModel)
              .join(ImageModel, Annotation.image_id == ImageModel.id)
              .filter(ImageModel.project_id == project_id,
                      ImageModel.is_deleted.is_(False))
              .yield_per(1000))
    data = []
    for a, im in rows:
        data.append({
            "image_id": im.id,
            "filename": im.filename,
            "video_id": im.video_id,
            "frame_index": im.frame_index,
            "timestamp_sec": im.timestamp_sec,
            "x": a.x, "y": a.y, "w": a.w, "h": a.h,
            "label": a.label,
            "confidence": a.confidence,
            "frozen": bool(a.is_frozen),
            "behavior": a.behavior,
            "animal_id": a.animal_id,
        })
    df = _pd.DataFrame(data)
    csv_buf = _io.BytesIO()
    df.to_csv(csv_buf, index=False, encoding="utf-8")
    parquet_buf = _io.BytesIO()
    try:
        df.to_parquet(parquet_buf, index=False)
    except Exception:
        parquet_buf = None
    zip_buf = _io.BytesIO()
    with _zip.ZipFile(zip_buf, "w", _zip.ZIP_DEFLATED) as z:
        z.writestr("annotations.csv", csv_buf.getvalue())
        if parquet_buf is not None:
            z.writestr("annotations.parquet", parquet_buf.getvalue())
    from fastapi.responses import Response as _Resp
    return _Resp(content=zip_buf.getvalue(),
                 media_type="application/zip",
                 headers={"Content-Disposition":
                          f"attachment; filename=parquet_project_{project_id}.zip"})


@router.get("/api/projects/{project_id}/export/sql")
def export_sql_dump(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user)
    import io as _io
    proj = db.query(Project).filter(Project.id == project_id).first()
    if not proj:
        raise HTTPException(404, {"key": "error.projectNotFound",
                                 "fallback": "Project not found"})
    imgs = (db.query(ImageModel)
              .filter(ImageModel.project_id == project_id,
                      ImageModel.is_deleted.is_(False)).all())
    img_ids = [im.id for im in imgs]
    img_by_id = {im.id: im for im in imgs}
    anns = []
    for _i in range(0, len(img_ids), 500):
        _c = img_ids[_i:_i + 500]
        anns.extend(db.query(Annotation)
                      .filter(Annotation.image_id.in_(_c)).all())
    import tempfile as _tf_sql
    from fastapi.responses import StreamingResponse as _StreamResp_sql
    import config as _cfg_sql
    _fd, _tmp_path = _tf_sql.mkstemp(suffix=".sql", prefix=f"sql_{project_id}_",
                                     dir=_cfg_sql.EXPORT_DIR)
    os.close(_fd)
    def esc(v):
        if v is None:
            return "NULL"
        if isinstance(v, (int, float)):
            return str(v)
        s = str(v).replace("\\", "\\\\").replace("'", "''")
        return "'" + s + "'"
    try:
        with open(_tmp_path, "w", encoding="utf-8") as _f_sql:
            _f_sql.write("-- DatasetBuilder annotation dump\n")
            _f_sql.write("-- project: %s (id=%s)\n\n" % (proj.name, proj.id))
            _f_sql.write("CREATE TABLE IF NOT EXISTS annotations_dump (\n")
            _f_sql.write("  image_id INTEGER, filename TEXT, video_id INTEGER,\n")
            _f_sql.write("  frame_index INTEGER, x REAL, y REAL, w REAL, h REAL,\n")
            _f_sql.write("  label TEXT, behavior TEXT, animal_id INTEGER\n);\n\n")
            for a in anns:
                im = img_by_id.get(a.image_id)
                if im is None:
                    continue
                _f_sql.write("INSERT INTO annotations_dump VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s);\n" % (
                    esc(im.id), esc(im.filename), esc(im.video_id), esc(im.frame_index),
                    esc(a.x), esc(a.y), esc(a.w), esc(a.h),
                    esc(a.label), esc(a.behavior), esc(a.animal_id)))
        def _iter_sql():
            try:
                with open(_tmp_path, "rb") as _rf:
                    while True:
                        _chunk = _rf.read(65536)
                        if not _chunk:
                            break
                        yield _chunk
            finally:
                try:
                    os.remove(_tmp_path)
                except OSError:
                    pass
        return _StreamResp_sql(
            _iter_sql(),
            media_type="application/sql; charset=utf-8",
            headers={"Content-Disposition":
                     f"attachment; filename=sql_project_{project_id}.sql"},
        )
    except Exception:
        try:
            os.remove(_tmp_path)
        except OSError:
            pass
        raise


@router.get("/api/projects/{project_id}/export/cvat")
def export_cvat(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user)
    from services.cvat_service import export_cvat_xml
    from fastapi.responses import Response as _Resp
    try:
        body = export_cvat_xml(db, project_id)
    except ValueError:
        raise HTTPException(404, {"key": "error.projectNotFound",
                                 "fallback": "Project not found"})
    return _Resp(content=body, media_type="application/xml; charset=utf-8",
                 headers={"Content-Disposition":
                          f"attachment; filename=cvat_project_{project_id}.xml"})


@router.get("/api/projects/{project_id}/dataset_card")
def get_dataset_card(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user)
    from services.dataset_card_service import generate_dataset_card
    from fastapi.responses import Response as _Resp
    md = generate_dataset_card(db, project_id)
    return _Resp(content=md.encode("utf-8"),
                 media_type="text/markdown; charset=utf-8",
                 headers={"Content-Disposition":
                          f"attachment; filename=dataset_card_{project_id}.md"})


# ============================================================================
# diff версий + кастомная схема скелета.
# ============================================================================
from fastapi import Body as _Body  # noqa: E402


@router.get("/api/projects/{project_id}/versions/diff")
def versions_diff(project_id: int,
                  hash1: str = "",
                  hash2: str = "",
                  user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    """GET /api/projects/{id}/versions/diff?hash1=...&hash2=..."""
    check_project_access(db, project_id, user)
    from services.versioning_service import calculate_dataset_diff
    if not hash1 or not hash2:
        raise HTTPException(400, "hash1 и hash2 обязательны")
    proj = (db.query(Project)
              .filter(Project.id == project_id).first())
    if not proj:
        raise HTTPException(404, {"key": "error.projectNotFound",
                                 "fallback": "Project not found"})
    diff = calculate_dataset_diff(db, project_id, hash1, hash2)
    if diff.get("error") == "version_not_found":
        raise HTTPException(404, diff)
    return diff


@router.get("/api/projects/{project_id}/keypoint_schema")
def get_project_keypoint_schema(project_id: int,
                                user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    """The schema in effect plus the vocabulary a point's ``canonical`` may use.

    ``canonical_names`` is the exact, ordered vocabulary from
    :data:`services.keypoint_aliases.CANONICAL_NAMES` — the settings panel's
    ``kp_N -> canonical`` table (plan §7.6) reads it instead of keeping a second
    copy in JavaScript, so the two halves cannot drift. Additive: the schema
    editor reads only ``schema``/``edges`` and ignores an unknown key.
    """
    check_project_access(db, project_id, user)
    from models import ProjectKeypointSchema
    from config import KEYPOINT_SCHEMA
    from services.keypoint_aliases import CANONICAL_NAMES
    from services.keypoint_schema_service import edges_from_parents, parse_schema_doc
    canonical_names = list(CANONICAL_NAMES)
    row = (db.query(ProjectKeypointSchema)
             .filter(ProjectKeypointSchema.project_id == project_id).first())
    if row and row.schema_json:
        doc = parse_schema_doc(row.schema_json)
        if doc["schema_list"]:
            # ADR-0024: a legacy list row has no stored graph, so the canvas
            # draws the parent tree exactly as before this change.
            return {"project_id": project_id, "source": "custom",
                    "schema": doc["schema_list"],
                    "edges": doc["edges"] or edges_from_parents(doc["schema_list"]),
                    "canonical_names": canonical_names}
    default_schema = [
        {"name": n, "label_ru": ru, "label_en": en, "parent": p}
        for (n, ru, en, p) in KEYPOINT_SCHEMA
    ]
    return {
        "project_id": project_id,
        "source": "default",
        "schema": default_schema,
        "edges": edges_from_parents(default_schema),
        "canonical_names": canonical_names,
    }


@router.get("/api/projects/{project_id}/keypoint_schema/history")
def get_project_keypoint_schema_history(
        project_id: int,
        user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    """The schemas this project replaced, newest first (plan §7.5).

    Read-only and file-based: ``BACKUP_DIR`` is the whole store, nothing is
    written and no table exists. ``403`` without ``project.manage`` comes from
    the route table, the same gate as the ``PUT`` that restores one. A file for
    another project, a damaged file, a linked file and a file this app did not
    write are not listed, so a listed ``file`` is always a name the restore
    accepts.

    Only identity-stamped backups are exposed: a file without
    ``project_created_at`` (a legacy file written before §7.5) is kept on disk
    but not listed and cannot be restored, because it cannot prove which project
    it belongs to. The project row's ``created_at`` is handed to the service for
    that check and for the id reuse: a backup of a hard-deleted project whose id
    SQLite reused is not this project's history.
    """
    proj = check_project_access(db, project_id, user)
    from services.keypoint_schema_service import list_schema_backups
    return {"project_id": project_id,
            "backups": list_schema_backups(project_id, proj.created_at)}


@router.put("/api/projects/{project_id}/keypoint_schema")
def put_project_keypoint_schema(project_id: int,
                                payload: dict = _Body(...),
                                user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    """Save a schema, or restore one the history lists (plan §7.5).

    Two bodies, one apply step:

    * ``{"schema": [...], "edges": [...]?}`` — today's save;
    * ``{"restore_file": "<basename>"}`` — restore a backup listed by
      ``GET .../keypoint_schema/history``. The name is resolved *through that
      listing* (``read_schema_backup``), so a request value is never joined to
      ``BACKUP_DIR``; the backup's points and edges then take the same path as a
      save: same point validation, same edges validation, and the schema being
      replaced is backed up with reason ``restore`` (a save uses ``replace``).

    The two bodies differ in one policy, and only one: a **restore replaces the
    whole document** (the backup's points verbatim, no merge with the schema
    being replaced), because a backup is a document, not an editor payload —
    restoring A after B added a ``canonical`` must return A, not A with B's
    mapping attached. A normal save keeps the by-name merge (ADR-0024), because
    the editor sends only the fields it edits.

    A body carrying both is ambiguous and gets the same ``400`` as an unknown
    name; nothing is written in either case.
    """
    check_project_access(db, project_id, user)
    proj = (db.query(Project)
              .filter(Project.id == project_id).first())
    if not proj:
        raise HTTPException(404, {"key": "error.projectNotFound",
                                 "fallback": "Project not found"})
    if "restore_file" in payload:
        if "schema" in payload or "edges" in payload:
            raise _schema_history_invalid()
        backup = _read_restore_backup(project_id, payload.get("restore_file"),
                                      proj.created_at)
        result = _apply_keypoint_schema(db, project_id, backup["schema"],
                                        backup["edges"], edges_given=True,
                                        backup_reason="restore", merge=False,
                                        project_created_at=proj.created_at)
        result["restored_from"] = backup["file"]
        log_status("info", "project",
                   f"keypoint schema of project #{project_id} restored from "
                   f"{backup['file']}")
        return result
    edges_given = "edges" in payload and payload.get("edges") is not None
    return _apply_keypoint_schema(db, project_id, payload.get("schema"),
                                  payload.get("edges"), edges_given=edges_given,
                                  project_created_at=proj.created_at)


def _apply_keypoint_schema(db, project_id: int, schema, request_edges,
                           *, edges_given: bool,
                           backup_reason: str = "replace",
                           merge: bool = True,
                           project_created_at=None) -> dict:
    """Validate, merge and store one schema document; the only apply step.

    A normal save and a restore of a listed backup both arrive here, so the point
    validation, the edges validation and the safety copy of the schema being
    replaced cannot drift apart between the two bodies. ``edges_given`` says the
    caller's ``request_edges`` are authoritative; when they are not, the stored
    graph is kept so an editor that sends only ``schema`` cannot erase it.

    One implementation, two policies, and they differ only in ``merge``:

    * ``merge=True`` (a save) starts every point from the stored point of the
      same name (ADR-0024): an editor that sends only ``{name, parent}`` must not
      erase a stored field it does not know about (``canonical`` next);
    * ``merge=False`` (a restore) applies the backup's points **verbatim**: a
      field that exists only in the schema being replaced (a ``canonical`` added
      after the backup was written) does not survive, so restoring A returns A.

    ``project_created_at`` is stamped into the safety copy (see
    :func:`services.keypoint_schema_service.backup_schema`), which is what keeps
    a purged project's backup out of the history of the project that reuses its
    id. The replaced schema goes to ``BACKUP_DIR`` before the row is written
    with ``backup_reason`` — ``restore`` for a restore, ``replace`` for a save.
    The default 17 is never backed up: ``DELETE /keypoint_schema`` returns to it.
    The canonical override cache is invalidated after the commit, so a restored
    ``canonical`` is visible in this process at once; the 60 s TTL covers the
    other worker processes.
    """
    from models import ProjectKeypointSchema
    from services.keypoint_schema_service import (
        backup_schema,
        dump_schema_doc,
        invalidate_canonical_cache,
        merge_edges_by_name,
        parse_schema_doc,
    )
    if not isinstance(schema, list) or not schema:
        raise HTTPException(400, "schema должен быть непустым массивом")
    for pt in schema:
        if not isinstance(pt, dict) or not str(pt.get("name") or "").strip():
            raise HTTPException(400, "Каждая точка должна иметь 'name'")
    names = {str(pt["name"]).strip() for pt in schema}

    row = (db.query(ProjectKeypointSchema)
             .filter(ProjectKeypointSchema.project_id == project_id).first())
    stored = (parse_schema_doc(row.schema_json) if row is not None
              else {"schema_list": [], "edges": []})
    stored_by_name = {point["name"]: point for point in stored["schema_list"]}

    # Merge by name (ADR-0024): an editor that sends only ``{name, parent}``
    # must not erase a stored field it does not know about (``canonical`` next).
    # A restore opts out (``merge=False``): its backup is a whole document.
    merged: list[dict] = []
    for pt in schema:
        name = str(pt["name"]).strip()
        point = dict(stored_by_name.get(name) or {}) if merge else {}
        point.update(pt)
        point["name"] = name
        if "canonical" in pt:
            canonical = _clean_canonical(pt.get("canonical"))
            if canonical is None:
                point.pop("canonical", None)
            else:
                point["canonical"] = canonical
        merged.append(point)

    if edges_given:
        _validate_schema_edges(request_edges, names)
        edges = merge_edges_by_name(request_edges, merged)
    else:
        # The editor sends only ``schema``; the dataset graph must survive it.
        edges = merge_edges_by_name(stored["edges"], merged)

    stored_json = dump_schema_doc(merged, edges)
    if row is None:
        row = ProjectKeypointSchema(project_id=project_id,
                                    schema_json=stored_json)
        db.add(row)
    else:
        backup_schema(project_id, stored["schema_list"],
                      reason=backup_reason, edges=stored["edges"],
                      project_created_at=project_created_at)
        row.schema_json = stored_json
    db.commit()
    invalidate_canonical_cache(project_id)
    return {"project_id": project_id, "source": "custom",
            "schema": merged, "edges": edges, "count": len(merged)}


_SCHEMA_HISTORY_INVALID = {"key": "error.schemaHistoryInvalid",
                           "fallback": "Unknown schema backup"}


def _schema_history_invalid() -> HTTPException:
    """The one refusal of a restore (§7.5); it never says which rule failed."""
    return HTTPException(400, dict(_SCHEMA_HISTORY_INVALID))


def _read_restore_backup(project_id: int, name, project_created_at=None) -> dict:
    """Resolve ``restore_file`` through the project's listing; ``400`` when not.

    ``read_schema_backup`` does the whole check — bare name, same project, file
    actually present in ``BACKUP_DIR``, usable and stamped for this project row —
    so the route has no second copy of it.
    """
    from services.keypoint_schema_service import (
        SchemaBackupInvalidError, read_schema_backup)
    try:
        return read_schema_backup(project_id, name, project_created_at)
    except SchemaBackupInvalidError:
        raise _schema_history_invalid()


def _clean_canonical(value) -> str | None:
    """Trim a request ``canonical``; ``None`` means "drop the key".

    ``null`` in the request body counts as absent, not as a non-string error:
    it can only clear a mapping, never store one (ADR-0025 §4). A non-string or
    a value longer than :data:`MAX_CANONICAL_LENGTH` is a 400. The value is
    **not** checked against the vocabulary: a future vocabulary must not need a
    migration, and the resolver ignores an unknown value.
    """
    if value is None:
        return None
    from services.keypoint_schema_service import MAX_CANONICAL_LENGTH
    if not isinstance(value, str):
        raise HTTPException(400, {
            "key": "error.schemaCanonicalInvalid",
            "fallback": "canonical must be a string",
        })
    cleaned = value.strip()
    if len(cleaned) > MAX_CANONICAL_LENGTH:
        raise HTTPException(400, {
            "key": "error.schemaCanonicalInvalid",
            "fallback": "canonical must be a string",
        })
    return cleaned or None


def _validate_schema_edges(edges, names: set[str]) -> None:
    """400 for anything but a list of two known, distinct point names."""
    error = HTTPException(400, {
        "key": "error.schemaEdgeUnknownPoint",
        "fallback": "Edge refers to a point that is not in the schema",
    })
    if not isinstance(edges, list):
        raise error
    for pair in edges:
        if (not isinstance(pair, (list, tuple)) or len(pair) != 2
                or not isinstance(pair[0], str) or not isinstance(pair[1], str)):
            raise error
        a, b = pair[0].strip(), pair[1].strip()
        if not a or not b or a == b or a not in names or b not in names:
            raise error


@router.delete("/api/projects/{project_id}/keypoint_schema")
def reset_project_keypoint_schema(project_id: int,
                                  user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user)
    from models import ProjectKeypointSchema
    from services.keypoint_schema_service import invalidate_canonical_cache
    db.query(ProjectKeypointSchema).filter(
        ProjectKeypointSchema.project_id == project_id
    ).delete(synchronize_session=False)
    db.commit()
    invalidate_canonical_cache(project_id)
    return {"project_id": project_id, "source": "default"}


@router.get("/api/projects/{project_id}/keypoint_schema/orphans")
def get_project_keypoint_schema_orphans(
        project_id: int,
        user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    """How many keypoint rows the live schema hides (ADR-0022 D6, plan §7.4).

    Read-only: the settings panel shows this number before the owner confirms a
    cleanup. ``fingerprint`` is a stable digest of the orphan ``(name, count)``
    set; the panel sends it back with the confirmed ``DELETE`` so the guard is
    bound to the rows the dialog named, not only to their number. ``403``
    without ``project.manage`` comes from the route table, not from here. A
    stored schema row that cannot be read answers the same ``400
    error.schemaUnreadable`` the delete does, so the panel never offers a count
    the confirmed action will refuse.
    """
    check_project_access(db, project_id, user)
    from services.keypoint_schema_service import (
        SchemaUnreadableError, orphan_breakdown)
    try:
        summary = orphan_breakdown(db, project_id)
    except SchemaUnreadableError:
        raise HTTPException(400, {
            "key": "error.schemaUnreadable",
            "fallback": "The project's keypoint schema cannot be read; "
                        "nothing was deleted",
        })
    return {"project_id": project_id,
            "count": summary["count"],
            "names": summary["names"],
            "fingerprint": summary["fingerprint"]}


def _confirmed_orphan_count(payload: Optional[dict]) -> Optional[int]:
    """The count the owner confirmed in ``DELETE``'s optional body, or ``None``.

    ``payload`` is the parsed JSON body: ``None`` when absent or literal
    ``null``. ``{"expected_count": null}`` and a body without the key mean the
    same as no body — the pre-guard behaviour — so an older client that sends a
    body for another reason is not refused. Any other value must be a
    non-negative ``int``: ``true`` is excluded explicitly because ``bool`` is an
    ``int`` in Python and would otherwise pass as ``1``, which is exactly the
    value that could authorise a confirmed count of one. A malformed value is
    ``400 error.schemaCountInvalid`` with nothing read and nothing deleted.
    """
    if not isinstance(payload, dict):
        return None
    value = payload.get("expected_count")
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        raise HTTPException(400, {
            "key": "error.schemaCountInvalid",
            "fallback": "expected_count must be a whole number of zero or "
                        "more; nothing was deleted",
        })
    return int(value)


#: The wire shape of an orphan-set fingerprint: a SHA-256 hex digest. Hex is
#: case-insensitive, so upper case is accepted and lower-cased for comparison.
ORPHAN_FINGERPRINT_RE = re.compile(r"[0-9a-fA-F]{64}")


def _confirmed_orphan_fingerprint(payload: Optional[dict]) -> Optional[str]:
    """The orphan-set fingerprint the owner confirmed, or ``None``.

    The sharp half of the guard: ``GET …/keypoint_schema/orphans`` returns a
    ``fingerprint`` of the orphan rows' ``(name, count)`` set and the panel
    sends it back here, so a schema save that changes *which* groups are orphans
    without changing how many is refused like any other change. The digest is a
    lowercase SHA-256 hex string; any other shape — a number, a short or
    non-hex string, ``true`` — is a malformed request, answered ``400
    error.schemaFingerprintInvalid`` before the service is reached. That key is
    its own instead of reusing ``error.schemaCountInvalid``: the latter's
    sentence names "the number of points", which would be a false statement
    about a digest and is still the answer for a bad ``expected_count``.
    ``None`` (absent, ``null``) means the caller promises nothing.
    """
    if not isinstance(payload, dict):
        return None
    value = payload.get("expected_fingerprint")
    if value is None:
        return None
    if not isinstance(value, str) or not ORPHAN_FINGERPRINT_RE.fullmatch(value):
        raise HTTPException(400, {
            "key": "error.schemaFingerprintInvalid",
            "fallback": "expected_fingerprint must be a 64-character hex "
                        "digest; nothing was deleted",
        })
    return value.lower()


@router.delete("/api/projects/{project_id}/keypoint_schema/orphans")
def delete_project_keypoint_schema_orphans(
        project_id: int,
        payload: Optional[dict] = Body(None),
        user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    """Remove exactly the keypoint rows the live schema hides; explicit only.

    The owner's one confirmed action for the rows a schema ``replace`` left
    behind (plan §7.4). Nothing calls this from a save, an import or a
    background job. Trashed images keep their rows, and no file, annotation or
    schema is touched.

    The optional body carries the confirmation the panel showed:

    * ``{"expected_fingerprint": "<64 hex>"}`` — the orphan set
      (``(name, count)`` groups) the preview returned. A schema save committed
      between the preview and this request can swap the set while keeping the
      number (reproduced: ``old_tail`` -> ``tail_root``, 1 both times), so the
      delete is bound to the set, not its size: a mismatch is ``409
      error.schemaChanged`` with ``expected`` (the sent count, or ``null``) and
      ``count``, and no row is removed.
    * ``{"expected_count": <int>}`` — the number the panel printed, kept for one
      release for clients that do not send a fingerprint. **When both are sent
      the fingerprint decides**; a count-only request keeps the previous
      count comparison, which cannot see a set swap of equal size.
    * absent body, ``null``, or a ``null`` value for either key — that
      confirmation is absent. With both absent the delete is unguarded (the
      snapshot's orphans, as before the guard); with only one absent the other
      still guards.

    A value that is not a non-negative whole number (``expected_count``) or not a
    64-character hex digest (``expected_fingerprint``) is a malformed request —
    ``400 error.schemaCountInvalid`` / ``400 error.schemaFingerprintInvalid`` —
    and is refused before the service is reached, because neither can be a
    confirmed count or set.
    """
    check_project_access(db, project_id, user)
    expected_count = _confirmed_orphan_count(payload)
    expected_fingerprint = _confirmed_orphan_fingerprint(payload)
    from services.keypoint_schema_service import (
        SchemaChangedError, SchemaUnreadableError, delete_orphan_keypoints)
    try:
        result = delete_orphan_keypoints(
            db, project_id,
            expected_count=expected_count,
            expected_fingerprint=expected_fingerprint)
    except SchemaChangedError as exc:
        # Caught before the two ValueError handlers below, which it subclasses:
        # a confirmed count or set that no longer matches is a state conflict,
        # not a damaged document and not an empty schema. Nothing was deleted.
        # `expected` is null when the caller confirmed with a fingerprint only.
        raise HTTPException(409, {
            "key": "error.schemaChanged",
            "fallback": "The keypoint schema changed; nothing was deleted",
            "expected": exc.expected,
            "count": exc.count,
        })
    except SchemaUnreadableError:
        # A stored row that does not parse must never degrade to the default 17
        # here: for a delete that fallback would make every custom point an
        # orphan. Nothing was deleted.
        raise HTTPException(400, {
            "key": "error.schemaUnreadable",
            "fallback": "The project's keypoint schema cannot be read; "
                        "nothing was deleted",
        })
    except ValueError:
        raise HTTPException(400, {
            "key": "error.schemaEmpty",
            "fallback": "The project has no keypoint schema in effect",
        })
    return {"project_id": project_id, "deleted": result["deleted"],
            "names": result["names"], "remaining": result["remaining"]}


# ============================================================================
# Active Learning + RTSP streams + ML classifier.
# ============================================================================
@router.get("/api/projects/{project_id}/active_learning_queue")
def active_learning_queue(project_id: int, limit: int = 50,
                          user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    """Неразмеченные изображения, ранжированные по неуверенности YOLO."""
    check_project_access(db, project_id, user)
    from services.ml_service import get_uncertainty_queue
    proj = (db.query(Project)
              .filter(Project.id == project_id).first())
    if not proj:
        raise HTTPException(404, {"key": "error.projectNotFound",
                                 "fallback": "Project not found"})
    limit = max(1, min(500, int(limit)))
    items = get_uncertainty_queue(db, project_id, limit=limit)
    return {"project_id": project_id, "limit": limit,
            "count": len(items), "items": items}


@router.post("/api/projects/{project_id}/streams")
def create_stream(project_id: int, payload: dict = Body(...),
                  user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    """[FIX:v1341-backend] Создать RTSP-стрим с dedup + fps."""
    check_project_access(db, project_id, user)
    from models import Stream
    from services.stream_service import start_stream_worker
    proj = (db.query(Project)
              .filter(Project.id == project_id,
                      Project.is_deleted.is_(False)).first())
    if not proj:
        raise HTTPException(404, {"key": "error.projectNotFound",
                                 "fallback": "Project not found"})
    url = str((payload or {}).get("url", "")).strip()
    if not url:
        raise HTTPException(400, "Поле 'url' обязательно")
    # validate stream url (SSRF)
    from services.url_safety import validate_stream_url as _vsu_csrf
    _ok_url, _why_url = _vsu_csrf(url)
    if not _ok_url:
        raise HTTPException(400, f"Invalid stream URL: {_why_url}")
    name = str((payload or {}).get("name") or f"Stream {url[:40]}")
    try:
        fps = float((payload or {}).get("fps", 1.0))
    except (TypeError, ValueError):
        fps = 1.0
    fps = max(0.1, min(30.0, fps))
    # Проверка лимита активных стримов
    active_count = db.query(Stream).filter(Stream.project_id == project_id, Stream.is_active == True).count()
    if active_count >= 2:
        raise HTTPException(400, "Достигнут лимит одновременных RTSP-стримов (макс. 2). Остановите другой стрим.")

    existing = (db.query(Stream)
                  .filter(Stream.project_id == project_id,
                          Stream.url == url).first())
    if existing:
        existing.is_active = True
        if name:
            existing.name = name
        existing.capture_fps = fps
        db.commit()
        db.refresh(existing)
        try:
            start_stream_worker(url, project_id, fps=fps,
                                stream_id=existing.id)
        except Exception as e:
            log_status("warning", "system", f"stream restart failed: {e}")
        return {"id": existing.id, "url": existing.url,
                "name": existing.name, "is_active": True,
                "worker": "restarted", "fps": fps}
    st = Stream(project_id=project_id, url=url, name=name,
                is_active=True, capture_fps=fps)
    db.add(st)
    db.commit()
    db.refresh(st)
    worker_status = "skipped"
    try:
        worker_status = start_stream_worker(
            url, project_id, fps=fps, stream_id=st.id).get("status", "started")
    except Exception as e:
        log_status("warning", "system", f"stream worker failed: {e}")
    return {"id": st.id, "url": st.url, "name": st.name,
            "is_active": True, "worker": worker_status, "fps": fps}


@router.get("/api/projects/{project_id}/streams")
def list_streams(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user)
    from models import Stream
    rows = (db.query(Stream)
              .filter(Stream.project_id == project_id)
              .order_by(Stream.id.desc()).all())
    return [{"id": r.id, "url": r.url, "name": r.name,
             "is_active": bool(r.is_active),
             "fps": float(getattr(r, "capture_fps", 1.0) or 1.0)}
            for r in rows]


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


@router.post("/api/projects/{project_id}/streams/{stream_id}/stop")
def stop_stream(project_id: int, stream_id: int,
                user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    """[FRONTEND:stream-stop] Остановить RTSP-воркер и пометить is_active=False."""
    check_project_access(db, project_id, user)
    from models import Stream
    from services.stream_service import stop_stream_worker
    st = (db.query(Stream)
            .filter(Stream.id == stream_id,
                    Stream.project_id == project_id).first())
    if not st:
        raise HTTPException(404, {"key": "error.streamNotFound",
                                 "fallback": "Stream not found"})
    try:
        stop_stream_worker(st.url, project_id)
    except Exception as e:
        log_status("warning", "system",
                   f"stop_stream_worker failed: {e}")
    st.is_active = False
    db.commit()
    return {"id": st.id, "is_active": False}



@router.get("/api/projects/{project_id}/behavior/classifier_meta")
def behavior_classifier_meta(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    """[FIX:v1341-backend] Мета обученного классификатора."""
    check_project_access(db, project_id, user)
    from services.behavior_service import get_behavior_classifier_meta
    m = get_behavior_classifier_meta(project_id)
    if not m:
        return {"exists": False}
    return m


@router.get("/api/projects/{project_id}/next_animal_id")
def next_animal_id(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    """Возвращает следующий свободный animal_id для проекта."""
    check_project_access(db, project_id, user)
    max_aid = (
        db.query(func.max(Annotation.animal_id))
          .join(ImageModel, Annotation.image_id == ImageModel.id)
          .filter(ImageModel.project_id == project_id,
                  ImageModel.is_deleted.is_(False),
                  Annotation.animal_id.isnot(None))
          .scalar() or 0
    )
    return {"next": int(max_aid) + 1}

# --- Stage 3.11 (moved from app.py) ---

@router.get("/api/projects/{project_id}/versions/diff_extended")
def versions_diff_extended(project_id: int, hash1: str, hash2: str,
                           user: dict = Depends(get_current_user),
                           db: Session = Depends(get_db)):
    from models import DatasetVersion
    check_project_access(db, project_id, user)
    v1 = (db.query(DatasetVersion)
            .filter(DatasetVersion.project_id == project_id,
                    DatasetVersion.hash == hash1).first())
    if not v1:
        raise HTTPException(404, "Version 1 not found")
    img_count = db.query(func.count(ImageModel.id)).filter(
        ImageModel.project_id == project_id,
        ImageModel.is_deleted == False).scalar() or 0
    ann_count = db.query(func.count(Annotation.id)).join(
        ImageModel, Annotation.image_id == ImageModel.id).filter(
        ImageModel.project_id == project_id,
        ImageModel.is_deleted == False).scalar() or 0
    kp_count = db.query(func.count(Keypoint.id)).join(
        Annotation, Keypoint.annotation_id == Annotation.id).join(
        ImageModel, Annotation.image_id == ImageModel.id).filter(
        ImageModel.project_id == project_id,
        ImageModel.is_deleted == False).scalar() or 0
    beh_count = db.query(func.count(Annotation.id)).join(
        ImageModel, Annotation.image_id == ImageModel.id).filter(
        ImageModel.project_id == project_id,
        ImageModel.is_deleted == False,
        Annotation.behavior.isnot(None)).scalar() or 0
    v1_img = v1.image_count
    v1_ann = v1.annotation_count
    v1_kp = int(getattr(v1, 'keypoint_count', 0) or 0)
    v1_beh = int(getattr(v1, 'behavior_count', 0) or 0)
    return {
        "images_added": max(0, img_count - v1_img),
        "images_removed": max(0, v1_img - img_count),
        "annotations_added": max(0, ann_count - v1_ann),
        "annotations_removed": max(0, v1_ann - ann_count),
        "keypoints_added": max(0, kp_count - v1_kp),
        "keypoints_removed": max(0, v1_kp - kp_count),
        "behaviors_added": max(0, beh_count - v1_beh),
        "behaviors_removed": max(0, v1_beh - beh_count),
        "is_identical": False,
    }
