import os
import re
import uuid
import sys
import subprocess
from collections import defaultdict
from datetime import timedelta
from typing import Optional

from fastapi import APIRouter, HTTPException, UploadFile, File, Depends, Body, Form, Request
from fastapi.responses import FileResponse, Response
from sqlalchemy.orm import Session
from sqlalchemy import func, case, or_, text

from database import get_db
from services.auth_service import get_current_user, require_permission
from services.project_access import (
    check_project_access, check_image_access,
    ADMIN_MANAGER_ROLES,
)
from models import UserProjectAccess

from models import Project, ImageModel, Annotation, Keypoint, ImageTag
from schemas import AnnotationIn
from logger import utcnow, log_status
from config import UPLOAD_DIR, KEYPOINT_VALID, get_keypoint_schema_for_project, UI_DISPLAY_CROP
from services.settings_service import get_trash_ttl_days
from services.image_service import (

    _remove_file_safe, _remove_thumb, _queue_thumb, ensure_thumb,
    _invalidate_stats_cache, find_duplicate, phash_hex, _invalidate_phash_index,
    _get_duplicate_ids_cached,
)
from services.file_service import (
    sanitize_display_name, validate_user_filename, make_unique_filename,
    _unique_name_mem, _detect_image_format, _open_image_safe, _split_name_ext, letterbox,
)
from services.rate_limiter import _limiter_upload, _rate_limit
try:
    from services.metrics import images_uploaded_total as _images_uploaded_router
except Exception:
    class _NoopCounterR:
        def inc(self, *_a, **_kw):
            return None
    _images_uploaded_router = _NoopCounterR()

router = APIRouter()

FIXED_SIZE = (640, 640)
LETTERBOX_FILL = (114, 114, 114)
MAX_UPLOAD_BYTES = 50 * 1024 * 1024

@router.get("/api/projects/{project_id}/images")
# `request: Request` is a proper dependency; no default needed.
def list_images(project_id: int, request: Request, offset: int = 0, limit: int = 0, sort: str = "name_asc", filter: str = "none", search: str = "", tag_ids: str = "", my_tasks: bool = False,
    user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user)
    parsed_tags = []
    if tag_ids:
        for t in tag_ids.split(","):
            try: parsed_tags.append(int(t.strip()))
            except (ValueError, TypeError): continue
    project_total = int(db.query(func.count(ImageModel.id)).filter(ImageModel.project_id == project_id, ImageModel.is_deleted.is_(False)).scalar() or 0)
    annotated_total = int(db.query(func.count(func.distinct(Annotation.image_id))).join(ImageModel, Annotation.image_id == ImageModel.id).filter(ImageModel.project_id == project_id, ImageModel.is_deleted.is_(False)).scalar() or 0)

    q = db.query(ImageModel).filter(ImageModel.project_id == project_id, ImageModel.is_deleted.is_(False))
    # middleware already populated request.state.user
    # annotator sees only their + unassigned
    try:
        from services.project_access import (
            annotator_scoped_user as _asu_ann,
            effective_image_filter as _eif_ann,
        )
        if _asu_ann(user):
            q = _eif_ann(user, q)
    except Exception:
        pass
    if my_tasks:
        if user and not user.get("local") and user.get("id", 0) > 0:
            q = q.filter(ImageModel.assigned_to == user["id"])
    if search: q = q.filter(ImageModel.filename.ilike(f"%{search}%"))
    if parsed_tags:
        tag_subq = db.query(ImageTag.image_id).filter(ImageTag.tag_id.in_(parsed_tags)).subquery()
        q = q.filter(ImageModel.id.in_(db.query(tag_subq.c.image_id)))
    if filter == "hard": q = q.filter(ImageModel.is_hard.is_(True))
    elif filter in ("unannotated", "lowconf"):
        stat_subq = db.query(Annotation.image_id.label("iid"), func.count(Annotation.id).label("cnt"), func.min(Annotation.confidence).label("min_conf")).group_by(Annotation.image_id).subquery()
        q = q.outerjoin(stat_subq, stat_subq.c.iid == ImageModel.id)
        if filter == "unannotated": q = q.filter(or_(stat_subq.c.cnt.is_(None), stat_subq.c.cnt == 0))
        else: q = q.filter(stat_subq.c.min_conf < 0.5)
    elif filter == "duplicates":
        dup_ids = _get_duplicate_ids_cached(project_id, db)
        q = q.filter(ImageModel.id.in_(list(dup_ids))) if dup_ids else q.filter(ImageModel.id.in_([-1]))

    try:
        import sqlite3 as _sq
        _use_window = _sq.sqlite_version_info >= (3, 25, 0)
    except Exception:
        _use_window = False
    if _use_window:
        _q_with_count = q.add_columns(func.count().over().label("_total_win"))
        _page = _q_with_count.offset(max(0, offset)) if limit > 0 else _q_with_count
        if limit > 0:
            _page = _page.limit(min(limit, 2000))
        else:
            _page = _page.limit(2000)
        _rows_with_meta = _page.all()
        filtered_total = int(_rows_with_meta[0][-1]) if _rows_with_meta else 0
        rows = [r[0] for r in _rows_with_meta]
    else:
        filtered_total = int(q.count())
        rows = None  # fall through to existing code below
    if sort == "name_asc": q = q.order_by(ImageModel.filename.asc())
    elif sort == "name_desc": q = q.order_by(ImageModel.filename.desc())
    elif sort == "type_asc": q = q.order_by(ImageModel.filename.asc())
    elif sort == "type_desc": q = q.order_by(ImageModel.filename.desc())
    elif sort == "date_asc": q = q.order_by(ImageModel.created_at.asc())
    elif sort == "date_desc": q = q.order_by(ImageModel.created_at.desc())
    elif sort == "size_asc": q = q.order_by(ImageModel.file_size.asc())
    elif sort == "size_desc": q = q.order_by(ImageModel.file_size.desc())
    else: q = q.order_by(ImageModel.id.asc())

    if rows is None:  # window-count fallback path
        if limit > 0:
            rows = q.offset(max(0, offset)).limit(min(limit, 2000)).all()
        else:
            rows = q.limit(2000).all()

    ids = [r.id for r in rows] or [0]
    raw_stats = db.query(Annotation.image_id.label("iid"), func.count(Annotation.id).label("cnt"), func.min(Annotation.confidence).label("min_conf"), func.avg(Annotation.confidence).label("avg_conf"), func.sum(case((Annotation.confidence < 0.5, 1), else_=0)).label("low_cnt")).filter(Annotation.image_id.in_(ids)).group_by(Annotation.image_id).all()
    stats = {s.iid: {"cnt": int(s.cnt or 0), "min_conf": float(s.min_conf) if s.min_conf is not None else None, "avg_conf": float(s.avg_conf) if s.avg_conf is not None else None, "low_cnt": int(s.low_cnt or 0)} for s in raw_stats}

    beh_rows = db.query(Annotation.image_id, Annotation.behavior).filter(Annotation.image_id.in_(ids), Annotation.behavior.isnot(None)).distinct().all()
    behaviors_map = defaultdict(set)
    for iid, beh in beh_rows: behaviors_map[iid].add(beh)

    tag_map = defaultdict(list)
    for it in db.query(ImageTag.image_id, ImageTag.tag_id).filter(ImageTag.image_id.in_(ids)).all(): tag_map[it.image_id].append(it.tag_id)

    items = [{"id": r.id, "filename": r.filename, "width": r.width, "height": r.height, "original_width": r.original_width if UI_DISPLAY_CROP else None, "original_height": r.original_height if UI_DISPLAY_CROP else None, "annotation_count": stats.get(r.id, {}).get("cnt", 0), "is_deleted": False, "is_hard": bool(r.is_hard), "min_confidence": stats.get(r.id, {}).get("min_conf"), "avg_confidence": stats.get(r.id, {}).get("avg_conf"), "low_conf_count": stats.get(r.id, {}).get("low_cnt", 0), "tag_ids": tag_map.get(r.id, []), "video_id": r.video_id, "frame_index": r.frame_index, "created_at": r.created_at.isoformat() if r.created_at else None, "file_size": r.file_size, "timestamp_sec": r.timestamp_sec, "revision": int(getattr(r, "revision", 1) or 1), "behaviors": sorted(list(behaviors_map.get(r.id, [])))} for r in rows]

    if limit == 0: return items
    return {"items": items, "total": filtered_total, "offset": offset, "limit": limit, "project_total": project_total, "annotated_total": annotated_total}

@router.get("/api/projects/{project_id}/trash")
def list_trash(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user)
    rows = db.query(ImageModel).filter(ImageModel.project_id == project_id, ImageModel.is_deleted.is_(True)).order_by(ImageModel.deleted_at.desc(), ImageModel.id.desc()).all()
    ttl = get_trash_ttl_days(db)
    proj = db.query(Project).filter(Project.id == project_id).first()
    if proj and proj.trash_ttl_days_override is not None: ttl = proj.trash_ttl_days_override
    now = utcnow()
    return [{"id": r.id, "filename": r.filename, "width": r.width, "height": r.height, "is_deleted": True, "deleted_at": r.deleted_at.isoformat() if r.deleted_at else None, "days_left": max(0, (r.deleted_at + timedelta(days=ttl) - now).days) if r.deleted_at and ttl > 0 else None} for r in rows]

@router.post("/api/projects/{project_id}/images")
def upload_image(project_id: int, file: UploadFile = File(...), user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user)
    _rate_limit(_limiter_upload, "local", {"key": "error.rateLimited", "fallback": "Слишком много запросов."})
    proj = db.query(Project).filter(Project.id == project_id, Project.is_deleted.is_(False)).first()
    if not proj: raise HTTPException(404, {"key": "error.projectNotFound", "fallback": "Project not found"})

    content_length = file.headers.get("content-length")
    if content_length:
        try:
            if int(content_length) > MAX_UPLOAD_BYTES: raise HTTPException(413, {"key": "error.fileTooLarge", "fallback": f"Файл больше {MAX_UPLOAD_BYTES // (1024*1024)} МБ", "params": {"max_mb": MAX_UPLOAD_BYTES // (1024*1024)}})
        except (ValueError, TypeError): pass

    data = file.file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES: raise HTTPException(413, {"key": "error.fileTooLarge", "fallback": "Файл слишком большой", "params": {"max_mb": MAX_UPLOAD_BYTES // (1024*1024)}})
    fmt = _detect_image_format(data)
    if not fmt: raise HTTPException(400, {"key": "error.unsupportedFormat", "fallback": "Unsupported image format"})

    img = _open_image_safe(data).convert("RGB")
    org_w, org_h = img.size
    img = letterbox(img, FIXED_SIZE, LETTERBOX_FILL)
    fname = f"{uuid.uuid4().hex}.jpg"
    path = os.path.join(UPLOAD_DIR, fname)
    img.save(path, "JPEG", quality=95)

    try: ph = phash_hex(path)
    except Exception: ph = ""

    dup = find_duplicate(db, project_id, ph)
    if dup:
        _remove_file_safe(path)
        raise HTTPException(409, {"key": "error.duplicate", "fallback": f"Дубликат: похоже на «{dup.filename}»", "params": {"name": dup.filename}})

    original_name = sanitize_display_name(file.filename or fname, fallback=fname)
    unique_name = make_unique_filename(db, project_id, original_name)
    try: fsize = os.path.getsize(path)
    except OSError: fsize = len(data)

    im = ImageModel(project_id=project_id, filename=unique_name, path=path, width=FIXED_SIZE[0], height=FIXED_SIZE[1], original_width=org_w, original_height=org_h, is_deleted=False, phash=ph or None, is_hard=False, created_at=utcnow(), file_size=fsize)
    db.add(im); db.commit(); db.refresh(im)
    try:
        _images_uploaded_router.inc()
    except Exception:
        pass
    _queue_thumb(im.id, im.path); _invalidate_stats_cache(project_id); _invalidate_phash_index(project_id)
    try:
        from services.auto_blur_service import schedule_auto_blur
        schedule_auto_blur(im.id, project_id)
    except Exception:
        pass

    return {"id": im.id, "filename": im.filename, "width": im.width, "height": im.height, "original_width": org_w, "original_height": org_h, "annotation_count": 0, "is_deleted": False, "is_hard": False, "renamed_from": original_name if unique_name != original_name else None}

@router.post("/api/images/{image_id}/rename")
def rename_image(image_id: int, filename: str = Form(...), user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_image_access(db, image_id, user)
    img = db.query(ImageModel).filter(ImageModel.id == image_id).first()
    if not img: raise HTTPException(404, {"key": "error.imageNotFound", "fallback": "Image not found"})
    raw = (filename or "").strip()
    validate_user_filename(raw)
    _, old_ext = _split_name_ext(img.filename)
    new_base, _ = _split_name_ext(raw)
    new_base = new_base.strip().rstrip('.')
    if not new_base: raise HTTPException(400, {"key": "error.emptyStem", "fallback": "Пустое имя файла"})
    new_name = new_base + (old_ext or '')
    if len(new_name) > 255: raise HTTPException(400, "Слишком длинное имя (макс. 255)")
    conflict = db.query(ImageModel).filter(ImageModel.project_id == img.project_id, ImageModel.is_deleted.is_(False), ImageModel.id != img.id, ImageModel.filename == new_name).first()
    if conflict: raise HTTPException(409, {"key": "error.nameTaken", "fallback": f"Имя «{new_name}» уже занято", "params": {"name": new_name}})
    img.filename = new_name; db.commit()
    return {"id": img.id, "filename": img.filename}

@router.post("/api/images/{image_id}/toggle_hard")
def toggle_hard(image_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_image_access(db, image_id, user)
    img = db.query(ImageModel).filter(ImageModel.id == image_id).first()
    if not img: raise HTTPException(404, {"key": "error.imageNotFound", "fallback": "Image not found"})
    img.is_hard = not bool(img.is_hard); db.commit()
    return {"id": img.id, "is_hard": bool(img.is_hard)}

@router.post("/api/images/{image_id}/reveal")
def reveal_image(image_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_image_access(db, image_id, user)
    img = db.query(ImageModel).filter(ImageModel.id == image_id).first()
    if not img: raise HTTPException(404, {"key": "error.imageNotFound", "fallback": "Image not found"})
    if not os.path.exists(img.path): raise HTTPException(404, {"key": "error.fileMissing", "fallback": "Файл отсутствует"})
    if os.name == "nt": subprocess.Popen(["explorer", "/select,", os.path.normpath(img.path)])
    elif sys.platform == "darwin": subprocess.Popen(["open", "-R", img.path])
    else: subprocess.Popen(["xdg-open", os.path.dirname(img.path)])
    return {"status": "ok"}

@router.get("/api/images/{image_id}/thumb",
            dependencies=[Depends(require_permission("annotation.write"))])
def get_image_thumb(image_id: int, request: Request, v: int = 1, size: int = 64,
                    user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_image_access(db, image_id, user)
    row = db.query(ImageModel).filter(ImageModel.id == image_id).first()
    if not row: raise HTTPException(404, {"key": "error.imageNotFound", "fallback": "Image not found"})
    if v == 2 and UI_DISPLAY_CROP:
        return _serve_square_thumb(image_id, row, size, request, db)
    # Privacy is fail-closed (V16 release fix): the unblurred thumbnail may only
    # be served when the blur-region query succeeded and found nothing.
    from services.display_image_service import BlurRegionError, _blur_regions
    try:
        regions = _blur_regions(db, int(row.id))
    except BlurRegionError:
        raise _privacy_render_error()
    if regions:
        try:
            from typing import cast as _cast_blur
            from services.image_service import ensure_blurred_thumb as _ebt
            _bp = _ebt(_cast_blur(int, row.id),
                       _cast_blur(str, row.path), db)
        except Exception:
            _bp = ""
        if _bp and os.path.exists(_bp):
            return FileResponse(_bp, media_type="image/jpeg",
                                headers={"Cache-Control": "public, max-age=86400"})
        raise _privacy_render_error()
    p = ensure_thumb(row.id, row.path)
    if not p or not os.path.exists(p): raise HTTPException(500, "Cannot generate thumbnail")
    return FileResponse(p, media_type="image/jpeg", headers={"Cache-Control": "public, max-age=86400"})


def _privacy_render_error() -> HTTPException:
    """503: we know privacy regions may exist but could not render them."""
    return HTTPException(503, {"key": "error.privacyRenderFailed",
                               "fallback": "Could not render the privacy-blurred image"})


def _serve_square_thumb(image_id: int, row, size: int, request: Request, db: Session):
    """v2 square thumb: content crop, no letterbox fill (W5)."""
    import io as _io
    from config import DISPLAY_THUMB_SIZES
    from services.display_image_service import (
        BlurRegionError, _blur_regions, ensure_square_thumb,
    )
    from PIL import Image as _PILImage

    requested = min(DISPLAY_THUMB_SIZES,
                    key=lambda s: (abs(s - max(1, int(size))), -s))
    if not row.path or not os.path.exists(row.path):
        raise HTTPException(404, {"key": "error.fileMissing", "fallback": "Файл отсутствует"})
    try:
        path = ensure_square_thumb(
            int(row.id), str(row.path), db,
            original=(row.original_width, row.original_height),
        )
    except BlurRegionError:
        raise _privacy_render_error()
    if not path or not os.path.exists(path):
        # Fail-closed: the model asset may only be served when a successful
        # query confirmed there are no privacy regions to blur.
        try:
            regions = _blur_regions(db, int(row.id))
        except BlurRegionError:
            raise _privacy_render_error()
        if regions:
            raise _privacy_render_error()
        return FileResponse(row.path, media_type="image/jpeg",
                            headers={"Cache-Control": "no-cache"})
    try:
        mtime = os.path.getmtime(path)
    except OSError:
        mtime = 0
    etag = f'"v2s-{row.id}-{requested}-{int(mtime)}"'
    # The URL does not change when blur regions do; revalidate so the client
    # never keeps an unblurred thumb for 24h. A repeat view is a cheap 304.
    headers = {"ETag": etag, "Cache-Control": "no-cache"}
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers=headers)
    if requested == 128:
        with open(path, "rb") as fh:
            data = fh.read()
    else:
        with _PILImage.open(path) as src:
            im = src.convert("RGB").resize(
                (requested, requested), _PILImage.Resampling.LANCZOS)
            buf = _io.BytesIO()
            im.save(buf, "JPEG", quality=82)
            data = buf.getvalue()
    return Response(content=data, media_type="image/jpeg", headers=headers)


@router.get("/api/images/{image_id}/display",
            dependencies=[Depends(require_permission("annotation.write"))])
def get_image_display(image_id: int, request: Request,
                      w: int = 1200,
                      user: dict = Depends(get_current_user),
                      db: Session = Depends(get_db)):
    """Cropped, aspect-preserving display asset (W5).

    Clamped and rounded to the cache steps; the model asset and annotation
    coordinates are untouched.
    """
    from services.display_image_service import BlurRegionError, render_display
    check_image_access(db, image_id, user)
    row = db.query(ImageModel).filter(ImageModel.id == image_id).first()
    if not row: raise HTTPException(404, {"key": "error.imageNotFound", "fallback": "Image not found"})
    if not row.path or not os.path.exists(row.path):
        raise HTTPException(404, {"key": "error.fileMissing", "fallback": "Файл отсутствует"})
    try:
        data, etag = render_display(
            int(row.id), str(row.path), db,
            original=((row.original_width, row.original_height)
                      if UI_DISPLAY_CROP else (None, None)),
            width=w,
        )
    except BlurRegionError:
        raise _privacy_render_error()
    # Any render failure is privacy-ambiguous: regions may exist and we could not
    # blur them, so answer 503 instead of falling back to the raw model asset.
    except Exception:
        raise _privacy_render_error()
    # Not a versioned URL: the crop and blur state can change behind it.
    headers = {"ETag": etag, "Cache-Control": "no-cache"}
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers=headers)
    return Response(content=data, media_type="image/jpeg", headers=headers)

_BLUR_CACHE: dict = {}
_BLUR_CACHE_LOCK = __import__('threading').Lock()
_BLUR_CACHE_MAX = 32


def _blur_cache_get(image_id, path, regions):
    import hashlib, os
    try:
        mtime = os.path.getmtime(path)
    except OSError:
        mtime = 0
    rs = ",".join(
        f"{r.x:.4f}:{r.y:.4f}:{r.w:.4f}:{r.h:.4f}"
        for r in sorted(regions, key=lambda x: (x.x, x.y, x.w, x.h))
    )
    key = hashlib.md5(f"{image_id}|{mtime}|{rs}".encode()).hexdigest()
    with _BLUR_CACHE_LOCK:
        return _BLUR_CACHE.get(key)


def _blur_cache_put(image_id, path, regions, data: bytes) -> None:
    import hashlib, os
    try:
        mtime = os.path.getmtime(path)
    except OSError:
        mtime = 0
    rs = ",".join(
        f"{r.x:.4f}:{r.y:.4f}:{r.w:.4f}:{r.h:.4f}"
        for r in sorted(regions, key=lambda x: (x.x, x.y, x.w, x.h))
    )
    key = hashlib.md5(f"{image_id}|{mtime}|{rs}".encode()).hexdigest()
    with _BLUR_CACHE_LOCK:
        if len(_BLUR_CACHE) >= _BLUR_CACHE_MAX:
            _BLUR_CACHE.pop(next(iter(_BLUR_CACHE)))
        _BLUR_CACHE[key] = data


@router.get("/api/images/{image_id}/file",
            dependencies=[Depends(require_permission("annotation.write"))])
def get_image_file(image_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_image_access(db, image_id, user)
    row = db.query(ImageModel).filter(ImageModel.id == image_id).first()
    if not row: raise HTTPException(404, {"key": "error.imageNotFound", "fallback": "Image not found"})
    if not row.path or not os.path.exists(row.path):
        fname = os.path.basename(row.path) if row.path else ""
        alt_path = os.path.join(UPLOAD_DIR, fname) if fname else ""
        if alt_path and os.path.exists(alt_path):
            row.path = alt_path; db.commit(); return FileResponse(alt_path)
        raise HTTPException(404, {"key": "error.fileMissing", "fallback": "Файл отсутствует"})
    try:
        from models import BlurRegion
        blur = db.query(BlurRegion).filter(
            BlurRegion.image_id == image_id).all()
        if blur:
            from fastapi.responses import Response as _Resp
            _cached = _blur_cache_get(image_id, row.path, blur)
            if _cached is not None:
                return _Resp(content=_cached, media_type="image/jpeg")
            from PIL import Image as _PILImage, ImageFilter as _PILFilter
            from io import BytesIO as _BytesIO
            im = _PILImage.open(row.path)
            W, H = im.size
            for r in blur:
                x1 = max(0, int(r.x * W)); y1 = max(0, int(r.y * H))
                x2 = min(W, int((r.x + r.w) * W))
                y2 = min(H, int((r.y + r.h) * H))
                if x2 <= x1 or y2 <= y1:
                    continue
                region = im.crop((x1, y1, x2, y2)).filter(
                    _PILFilter.GaussianBlur(radius=14))
                im.paste(region, (x1, y1))
            buf = _BytesIO()
            fmt = "JPEG" if row.path.lower().endswith((".jpg", ".jpeg")) else "PNG"
            im.save(buf, format=fmt, quality=92)
            _data = buf.getvalue()
            _blur_cache_put(image_id, row.path, blur, _data)
            return _Resp(content=_data,
                         media_type="image/jpeg" if fmt == "JPEG" else "image/png")
    except Exception:
        pass
    return FileResponse(row.path)

@router.delete("/api/images/{image_id}", dependencies=[Depends(require_permission("image.delete"))])
def soft_delete_image(image_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_image_access(db, image_id, user)
    img = db.query(ImageModel).filter(ImageModel.id == image_id).first()
    if not img: raise HTTPException(404, {"key": "error.imageNotFound", "fallback": "Image not found"})
    if img.is_deleted: return {"status": "ok", "deleted_id": image_id, "soft": True, "already_deleted": True}
    img.is_deleted = True; img.deleted_at = utcnow(); db.commit()
    _invalidate_stats_cache(img.project_id)
    _invalidate_phash_index(img.project_id)
    return {"status": "ok", "deleted_id": image_id, "soft": True}

@router.delete("/api/images/{image_id}/permanent")
def permanent_delete_image(image_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_image_access(db, image_id, user)
    img = db.query(ImageModel).filter(ImageModel.id == image_id).first()
    if not img: raise HTTPException(404, {"key": "error.imageNotFound", "fallback": "Image not found"})
    file_path = img.path; pid = img.project_id
    db.delete(img); db.commit()
    _remove_file_safe(file_path); _remove_thumb(image_id)
    _invalidate_phash_index(pid)
    _invalidate_stats_cache(pid)
    return {"status": "ok", "deleted_id": image_id, "permanent": True}

@router.post("/api/images/batch_delete", dependencies=[Depends(require_permission("image.delete"))])
def batch_delete_images(ids: list = Body(...), user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    for _iid in ids:
        check_image_access(db, _iid, user)
    if not ids: return {"deleted": 0}
    now = utcnow(); rows = db.query(ImageModel).filter(ImageModel.id.in_(ids)).all()
    changed = 0
    for r in rows:
        if r.is_deleted: continue
        r.is_deleted = True; r.deleted_at = now; changed += 1
    db.commit()
    if rows:
        pids = {r.project_id for r in rows}
        for pid in pids:
            _invalidate_phash_index(pid)
            _invalidate_stats_cache(pid)
    return {"deleted": changed, "ids": [r.id for r in rows]}

@router.post("/api/images/batch_restore")
def batch_restore_images(ids: list = Body(...), user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    for _iid in ids:
        check_image_access(db, _iid, user)
    if not ids: return {"restored": 0, "renamed": 0}
    rows = db.query(ImageModel).filter(ImageModel.id.in_(ids)).all()
    by_project = defaultdict(set); pending = defaultdict(set); total_renamed = 0; restored_count = 0; restored_ids = []
    for r in rows:
        if not r.is_deleted: continue
        restored_count += 1; restored_ids.append(r.id); pid = r.project_id
        if pid not in by_project:
            used = {n for (n,) in db.query(ImageModel.filename).filter(ImageModel.project_id == pid, ImageModel.is_deleted.is_(False)).all()}
            by_project[pid] = used
        used = by_project[pid] | pending[pid]; new_name = r.filename
        if new_name in used:
            base, ext = _split_name_ext(new_name)
            m = re.match(r'^(.*) \(\d+\)$', base)
            base_root = m.group(1) if m else base
            max_n = 0
            for ex in used:
                e_base, e_ext = _split_name_ext(ex)
                if e_ext.lower() != ext.lower(): continue
                m2 = re.match(r'^' + re.escape(base_root) + r' \(\d+\)$', e_base)
                if m2: max_n = max(max_n, int(m2.group(1)))
            new_name = f"{base_root} ({max_n + 1}){ext}"
            total_renamed += 1
        pending[pid].add(new_name); r.filename = new_name; r.is_deleted = False; r.deleted_at = None
    db.commit()
    pids = {r.project_id for r in rows}
    for pid in pids:
        _invalidate_phash_index(pid)
        _invalidate_stats_cache(pid)
    return {"restored": restored_count, "renamed": total_renamed, "ids": restored_ids}

@router.post("/api/images/batch_permanent_delete", dependencies=[Depends(require_permission("image.delete"))])
def batch_permanent_delete_images(ids: list = Body(...), user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    for _iid in ids:
        check_image_access(db, _iid, user)
    if not ids: return {"deleted": 0}
    rows = db.query(ImageModel).filter(ImageModel.id.in_(ids)).all()
    paths = [r.path for r in rows]
    for r in rows: db.delete(r)
    pids = {r.project_id for r in rows}
    db.commit()
    for p in paths: _remove_file_safe(p)
    for iid in ids: _remove_thumb(iid)
    for pid in pids:
        _invalidate_phash_index(pid)
        _invalidate_stats_cache(pid)
    return {"deleted": len(rows), "ids": ids}

@router.post("/api/projects/{project_id}/trash/empty")
def empty_trash(project_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user)
    rows = db.query(ImageModel).filter(ImageModel.project_id == project_id, ImageModel.is_deleted.is_(True)).all()
    paths = [r.path for r in rows]; ids = [r.id for r in rows]
    for r in rows: db.delete(r)
    db.commit()
    for p in paths: _remove_file_safe(p)
    for iid in ids: _remove_thumb(iid)
    _invalidate_phash_index(project_id)
    _invalidate_stats_cache(project_id)
    log_status("warning", "trash", f"Корзина проекта #{project_id} очищена: {len(rows)}")
    return {"status": "ok", "deleted": len(rows)}

@router.post("/api/images/{image_id}/restore")
def restore_image(image_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_image_access(db, image_id, user)
    img = db.query(ImageModel).filter(ImageModel.id == image_id).first()
    if not img: raise HTTPException(404, {"key": "error.imageNotFound", "fallback": "Image not found"})
    if not img.is_deleted: return {"status": "ok", "restored_id": image_id, "filename": img.filename, "already_active": True}
    img.filename = make_unique_filename(db, img.project_id, img.filename, exclude_id=img.id)
    img.is_deleted = False; img.deleted_at = None; db.commit()
    return {"status": "ok", "restored_id": image_id, "filename": img.filename}

@router.get("/api/images/{image_id}/annotations",
            dependencies=[Depends(require_permission("annotation.write"))])
def get_annotations(image_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_image_access(db, image_id, user)
    img = db.query(ImageModel).filter(ImageModel.id == image_id).first()
    if not img: raise HTTPException(404, {"key": "error.imageNotFound", "fallback": "Image not found"})
    rows = db.query(Annotation).filter(Annotation.image_id == image_id).order_by(Annotation.id).all()
    ann_ids = [a.id for a in rows]
    kps_by_ann = defaultdict(list)
    if ann_ids:
        for kp in db.query(Keypoint).filter(Keypoint.annotation_id.in_(ann_ids)).all():
            kps_by_ann[kp.annotation_id].append({"name": kp.name, "x": kp.x, "y": kp.y, "visibility": kp.visibility})
    return [{"id": a.id, "x": a.x, "y": a.y, "w": a.w, "h": a.h, "label": a.label, "confidence": a.confidence, "frozen": bool(a.is_frozen), "behavior": a.behavior, "animal_id": a.animal_id, "keypoints": kps_by_ann.get(a.id, [])} for a in rows]

@router.post("/api/images/{image_id}/annotations", dependencies=[Depends(require_permission("annotation.write"))])
def save_annotations(image_id: int, annotations: list[AnnotationIn],
                     revision: Optional[int] = None,
                     user: dict = Depends(get_current_user),
                     db: Session = Depends(get_db)):
    """[PATCH:STAGE5-ANN-UPSERT] Upsert вместо delete+create.

    Стабильность Annotation.id: если в payload есть `id` и такая аннотация
    принадлежит текущему изображению — обновляем её in-place; иначе создаём
    новую. Аннотации, которых нет в payload — удаляем вместе с их keypoints.

    Это сохраняет Annotation.id между сохранениями, что критично для
    интерполяции (from_ann_id/to_ann_id), video_frame_annotations
    (возвращает ann_id) и внешних интеграций (API v2 / SDK).
    """
    check_image_access(db, image_id, user)
    img = db.query(ImageModel).filter(ImageModel.id == image_id).first()
    if not img:
        raise HTTPException(404, {"key": "error.imageNotFound", "fallback": "Image not found"})
    # block concurrent edits
    try:
        db.execute(text("SELECT id FROM images WHERE id=:iid FOR UPDATE"), {"iid": image_id})
    except Exception:
        pass  # MySQL only; SQLite ignores FOR UPDATE, its write lock serialises

    # When REQUIRE_ANNOTATION_REVISION=1 (typical for team mode), clients
    # MUST send `revision` to avoid silent overwrites of concurrent edits.
    # Default (0) preserves backward compat with older clients/SDKs.
    try:
        from config import REQUIRE_ANNOTATION_REVISION as _RAR
    except ImportError:
        _RAR = False
    if _RAR and revision is None:
        raise HTTPException(400, {
            "key": "error.revisionRequired",
            "fallback": "Field 'revision' is required (REQUIRE_ANNOTATION_REVISION=1)",
        })

    # Optimistic locking via revision (W3.5). The check and the bump are one
    # conditional UPDATE: reading `img.revision` first and comparing it later
    # raced, so under MySQL REPEATABLE READ two saves of the same revision both
    # passed and each created a row for every box that had lost its id. With the
    # UPDATE the loser matches 0 rows and gets a 409 on MySQL and SQLite alike;
    # on MySQL the row lock is held until commit, which serialises the writers.
    if revision is not None:
        _bump = db.execute(
            text("UPDATE images SET revision = revision + 1 WHERE id = :iid AND revision = :rev"),
            {"iid": image_id, "rev": int(revision)},
        )
        # A raw text() statement is typed as Result, which does not declare
        # rowcount; the runtime object is a cursor result that does. The 0
        # default keeps a missing count fail-closed: no match means 409.
        if getattr(_bump, "rowcount", 0) != 1:
            db.rollback()
            raise HTTPException(409, {
                "key": "error.staleRevision",
                "fallback": "Конфликт: кадр изменён другим клиентом",
            })
    else:
        db.execute(text("UPDATE images SET revision = revision + 1 WHERE id = :iid"),
                   {"iid": image_id})
    new_revision = int(db.execute(
        text("SELECT revision FROM images WHERE id = :iid"), {"iid": image_id}
    ).scalar() or 1)

    schema = get_keypoint_schema_for_project(db, img.project_id)
    valid_names = frozenset(k[0] for k in schema)

    existing_anns = db.query(Annotation).filter(Annotation.image_id == image_id).all()
    existing_map = {a.id: a for a in existing_anns}

    # Подгружаем существующие keypoints одним запросом
    existing_kps = defaultdict(list)
    if existing_map:
        for kp in db.query(Keypoint).filter(
                Keypoint.annotation_id.in_(list(existing_map.keys()))).all():
            existing_kps[kp.annotation_id].append(kp)

    def _validate_kps(kps_data):
        out = []
        seen = set()
        for kp in (kps_data or []):
            try:
                nm = str(kp.get("name", "")).strip()
                if not nm or nm not in valid_names or nm in seen:
                    continue
                x = max(0.0, min(1.0, float(kp.get("x", 0))))
                y = max(0.0, min(1.0, float(kp.get("y", 0))))
                vis = max(0.0, min(1.0, float(kp.get("visibility", 1.0))))
                out.append((nm, x, y, vis))
                seen.add(nm)
            except (TypeError, ValueError):
                continue
        return out

    incoming_ids = set()
    created = 0
    updated = 0
    saved_ids = []

    for a in annotations:
        new_kps = _validate_kps(getattr(a, "keypoints", []))
        if a.id is not None and a.id in existing_map:
            ann = existing_map[a.id]
            ann.x = a.x
            ann.y = a.y
            ann.w = a.w
            ann.h = a.h
            ann.label = a.label
            ann.confidence = a.confidence
            ann.is_frozen = bool(a.frozen)
            ann.behavior = a.behavior
            ann.animal_id = a.animal_id
            ann.behavior_source = getattr(a, "behavior_source", None)
            incoming_ids.add(a.id)
            updated += 1
            saved_ids.append(int(a.id))

            # Delete all + re-add to avoid SQLAlchemy identity
            # map collision when SQLite reuses autoincrement IDs within
            # a single transaction. Keypoint.id is internal, not exposed
            # to frontend (frontend uses name), so this is safe.
            db.query(Keypoint).filter(
                Keypoint.annotation_id == a.id
            ).delete(synchronize_session="fetch")
            for nm, x, y, vis in new_kps:
                db.add(Keypoint(annotation_id=a.id, name=nm,
                                x=x, y=y, visibility=vis))
        else:
            ann = Annotation(
                image_id=image_id,
                x=a.x, y=a.y, w=a.w, h=a.h,
                label=a.label, confidence=a.confidence,
                is_frozen=bool(a.frozen),
                behavior=a.behavior, animal_id=a.animal_id,
                behavior_source=getattr(a, "behavior_source", None),
            )
            db.add(ann)
            db.flush()
            saved_ids.append(int(ann.id))
            for nm, x, y, vis in new_kps:
                db.add(Keypoint(annotation_id=ann.id, name=nm,
                                x=x, y=y, visibility=vis))
            created += 1

    removed = 0
    for old_id, old_ann in existing_map.items():
        if old_id not in incoming_ids:
            db.query(Keypoint).filter(
                Keypoint.annotation_id == old_id
            ).delete(synchronize_session="fetch")
            db.delete(old_ann)
            removed += 1

    # revision was reserved by the conditional UPDATE above; commit the rows.
    db.commit()
    _invalidate_stats_cache(img.project_id)
    # fire-and-forget webhook (не блокирует save_annotations)
    # Раньше dispatch_event дёргался синхронно -> при 3-х webhook'ах с retry
    # (1+2+4s) сохранение разметки стопорилось на 20+ секунд. Теперь — daemon
    # поток; веб-запрос не ждёт внешние сервисы.
    try:
        import threading as _th_c1
        def _fire_c1(_pid=img.project_id, _iid=image_id, _cnt=len(annotations)):
            try:
                from services.webhook_service import dispatch_event
                dispatch_event(None, _pid, "annotation.saved",
                               {"image_id": _iid, "count": _cnt})
            except Exception:
                pass
        _th_c1.Thread(target=_fire_c1, daemon=True,
                      name=f"wh-ann-{image_id}").start()
    except Exception:
        pass
    return {"status": "ok", "count": len(annotations),
            "created": created, "updated": updated, "removed": removed,
            "ids": saved_ids, "revision": new_revision}


@router.post("/api/projects/{project_id}/tracks/merge")
def merge_tracks(project_id: int, payload: dict = Body(...), user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user)
    src_ids = payload.get("source_animal_ids") or []
    target = payload.get("target_animal_id")
    if not src_ids or target is None:
        raise HTTPException(400, "source_animal_ids и target_animal_id обязательны")
    ids_subq = db.query(ImageModel.id).filter(ImageModel.project_id == project_id,
                                              ImageModel.is_deleted.is_(False)).subquery()
    n = (db.query(Annotation)
           .filter(Annotation.image_id.in_(db.query(ids_subq.c.id)),
                   Annotation.animal_id.in_(src_ids))
           .update({Annotation.animal_id: int(target)}, synchronize_session=False))
    db.commit()
    log_status("info", "video", f"tracks merge: {src_ids} → {target}, обновлено {n}")
    return {"updated": int(n), "target": int(target)}


@router.post("/api/projects/{project_id}/tracks/reassign")
def reassign_track(project_id: int, payload: dict = Body(...), user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user)
    old = payload.get("old_animal_id")
    new = payload.get("new_animal_id")
    if old is None or new is None:
        raise HTTPException(400, "old_animal_id и new_animal_id обязательны")
    ids_subq = db.query(ImageModel.id).filter(ImageModel.project_id == project_id,
                                              ImageModel.is_deleted.is_(False)).subquery()
    n = (db.query(Annotation)
           .filter(Annotation.image_id.in_(db.query(ids_subq.c.id)),
                   Annotation.animal_id == int(old))
           .update({Annotation.animal_id: int(new)}, synchronize_session=False))
    db.commit()
    return {"updated": int(n), "old": int(old), "new": int(new)}


@router.delete("/api/projects/{project_id}/tracks/{animal_id}")
def delete_track(project_id: int, animal_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_project_access(db, project_id, user)
    ids_subq = db.query(ImageModel.id).filter(ImageModel.project_id == project_id,
                                              ImageModel.is_deleted.is_(False)).subquery()
    n = (db.query(Annotation)
           .filter(Annotation.image_id.in_(db.query(ids_subq.c.id)),
                   Annotation.animal_id == int(animal_id))
           .update({Annotation.animal_id: None}, synchronize_session=False))
    db.commit()
    return {"cleared": int(n), "animal_id": int(animal_id)}


@router.get("/api/videos/{video_id}/stream")
def stream_video(video_id: int, request: Request, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    """Range-aware отдача видеофайла для <video>."""
    from models import Video
    from fastapi.responses import StreamingResponse
    import os as _os
    v = db.query(Video).filter(Video.id == video_id, Video.is_deleted.is_(False)).first()
    if not v or not _os.path.exists(v.path):
        raise HTTPException(404, {"key": "error.videoNotFound", "fallback": "Video not found"})
    check_project_access(db, v.project_id, user)
    fsize = _os.path.getsize(v.path)
    range_header = request.headers.get("range", "")
    start, end = 0, fsize - 1
    if range_header.startswith("bytes="):
        try:
            rng = range_header[6:].split("-")
            start = int(rng[0]) if rng[0] else 0
            end = int(rng[1]) if len(rng) > 1 and rng[1] else fsize - 1
        except ValueError:
            pass
    end = min(end, fsize - 1)
    length = end - start + 1
    def iterfile():
        with open(v.path, "rb") as f:
            f.seek(start)
            remaining = length
            while remaining > 0:
                chunk = f.read(min(1024 * 1024, remaining))
                if not chunk: break
                remaining -= len(chunk)
                yield chunk
    headers = {
        "Content-Range": f"bytes {start}-{end}/{fsize}",
        "Accept-Ranges": "bytes",
        "Content-Length": str(length),
    }
    status_code = 206 if range_header else 200
    return StreamingResponse(iterfile(), status_code=status_code, headers=headers,
                             media_type="video/mp4")


@router.get("/api/videos/{video_id}/frame_annotations")
def video_frame_annotations(video_id: int, from_frame: int = 0, to_frame: int = 999999,
                             user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    """Батч: {frame_index: [{ann...}]} для всех кадров видео."""
    from models import Video
    v = db.query(Video).filter(Video.id == video_id).first()
    if not v:
        raise HTTPException(404, {"key": "error.videoNotFound", "fallback": "Video not found"})
    check_project_access(db, v.project_id, user)
    rows = (db.query(ImageModel.frame_index, Annotation, ImageModel.id)
              .join(Annotation, Annotation.image_id == ImageModel.id)
              .filter(ImageModel.video_id == video_id, ImageModel.is_deleted.is_(False),
                      ImageModel.frame_index >= from_frame, ImageModel.frame_index <= to_frame)
              .order_by(ImageModel.frame_index, Annotation.id)
              .all())
    out = {}
    for fidx, a, iid in rows:
        key = str(fidx or 0)
        out.setdefault(key, []).append({
            "ann_id": a.id, "image_id": iid,
            "x": a.x, "y": a.y, "w": a.w, "h": a.h,
            "label": a.label, "behavior": a.behavior, "animal_id": a.animal_id,
            "confidence": a.confidence,
        })
    return {"video_id": video_id, "frames": out}


@router.post("/api/projects/{project_id}/interpolate")
def interpolate_track(project_id: int, payload: dict = Body(...), user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    """Интерполирует bbox и keypoints между двумя ключевыми кадрами."""
    check_project_access(db, project_id, user)
    from models import Keypoint
    aid = payload.get("animal_id")
    if aid is None:
        raise HTTPException(400, "animal_id обязателен")
    a = db.query(Annotation).filter(Annotation.id == payload.get("from_ann_id")).first() if payload.get("from_ann_id") else None
    b = db.query(Annotation).filter(Annotation.id == payload.get("to_ann_id")).first() if payload.get("to_ann_id") else None
    if a is None or b is None:
        raise HTTPException(400, "Нужны from_ann_id и to_ann_id существующих рамок")
    a_img = db.query(ImageModel).filter(ImageModel.id == a.image_id).first()
    b_img = db.query(ImageModel).filter(ImageModel.id == b.image_id).first()
    if not a_img or not b_img or a_img.video_id != b_img.video_id:
        raise HTTPException(400, "Кадры должны быть из одного видео")
    f1, f2 = a_img.frame_index or 0, b_img.frame_index or 0
    if f2 <= f1:
        raise HTTPException(400, "from_frame должен быть < to_frame")
    mids = (db.query(ImageModel)
              .filter(ImageModel.video_id == a_img.video_id,
                      ImageModel.frame_index > f1, ImageModel.frame_index < f2,
                      ImageModel.is_deleted.is_(False))
              .order_by(ImageModel.frame_index).all())
    a_kps = {k.name: k for k in db.query(Keypoint).filter(Keypoint.annotation_id == a.id).all()}
    b_kps = {k.name: k for k in db.query(Keypoint).filter(Keypoint.annotation_id == b.id).all()}
    common_names = set(a_kps.keys()) & set(b_kps.keys())
    created = 0
    for mid in mids:
        t = (mid.frame_index - f1) / (f2 - f1)
        existing = (db.query(Annotation)
                      .filter(Annotation.image_id == mid.id, Annotation.animal_id == int(aid))
                      .first())
        nx = a.x + (b.x - a.x) * t
        ny = a.y + (b.y - a.y) * t
        nw = a.w + (b.w - a.w) * t
        nh = a.h + (b.h - a.h) * t
        if existing:
            existing.x, existing.y, existing.w, existing.h = nx, ny, nw, nh
            new_ann = existing
        else:
            new_ann = Annotation(image_id=mid.id, x=nx, y=ny, w=nw, h=nh,
                                 label=a.label, confidence=None, is_frozen=False,
                                 behavior=a.behavior, animal_id=int(aid))
            db.add(new_ann); db.flush()
        if common_names:
            existing_kps = {k.name: k for k in db.query(Keypoint).filter(Keypoint.annotation_id == new_ann.id).all()}
            for nm in common_names:
                ka, kb = a_kps[nm], b_kps[nm]
                kx = ka.x + (kb.x - ka.x) * t
                ky = ka.y + (kb.y - ka.y) * t
                kv = 1.0 if (ka.visibility or 0) >= 0.5 and (kb.visibility or 0) >= 0.5 else 0.0
                if nm in existing_kps:
                    ek = existing_kps[nm]
                    ek.x, ek.y, ek.visibility = kx, ky, kv
                else:
                    db.add(Keypoint(annotation_id=new_ann.id, name=nm, x=kx, y=ky, visibility=kv))
        created += 1
    db.commit()
    return {"interpolated_frames": created, "animal_id": int(aid),
            "from_frame": f1, "to_frame": f2}



from pydantic import BaseModel as _PydB


class BlurRegionIn(_PydB):
    x: float
    y: float
    w: float
    h: float


@router.post("/api/images/{image_id}/blur_regions")
def set_blur_regions(image_id: int, payload: list[BlurRegionIn] = Body(...),
                     user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_image_access(db, image_id, user)
    from models import BlurRegion
    img = db.query(ImageModel).filter(ImageModel.id == image_id).first()
    if not img:
        raise HTTPException(404, {"key": "error.imageNotFound",
                                 "fallback": "Image not found"})
    db.query(BlurRegion).filter(BlurRegion.image_id == image_id).delete()
    for r in payload:
        x = max(0.0, min(1.0, float(r.x)))
        y = max(0.0, min(1.0, float(r.y)))
        w = max(0.001, min(1.0, float(r.w)))
        h = max(0.001, min(1.0, float(r.h)))
        db.add(BlurRegion(image_id=image_id, x=x, y=y, w=w, h=h))
    db.commit()
    # invalidate cached thumbs
    try:
        from services.image_service import _remove_thumb as _rt_set
        _rt_set(image_id)
    except Exception:
        pass
    return {"status": "ok", "count": len(payload)}


@router.get("/api/images/{image_id}/blur_regions")
def get_blur_regions(image_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_image_access(db, image_id, user)
    from models import BlurRegion
    rows = (db.query(BlurRegion)
              .filter(BlurRegion.image_id == image_id).all())
    return [{"x": r.x, "y": r.y, "w": r.w, "h": r.h} for r in rows]


@router.delete("/api/images/{image_id}/blur_regions")
def clear_blur_regions(image_id: int, user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    check_image_access(db, image_id, user)
    from models import BlurRegion
    db.query(BlurRegion).filter(BlurRegion.image_id == image_id).delete()
    db.commit()
    # invalidate cached thumbs
    try:
        from services.image_service import _remove_thumb as _rt_clear
        _rt_clear(image_id)
    except Exception:
        pass
    return {"status": "ok"}


# --- Stage 3.11 (moved from app.py) ---

from pydantic import BaseModel as _PydB_sc


class _SmartCopyIn(_PydB_sc):
    mode: str = "clone_all"


def _copy_kps_transformed_sc(db, t_ann, s_kps, s_box):
    sw = s_box.w or 1e-6
    sh = s_box.h or 1e-6
    for kp in s_kps:
        rel_x = (kp.x - s_box.x) / sw
        rel_y = (kp.y - s_box.y) / sh
        nx = max(0.0, min(1.0, t_ann.x + rel_x * t_ann.w))
        ny = max(0.0, min(1.0, t_ann.y + rel_y * t_ann.h))
        db.add(Keypoint(annotation_id=t_ann.id, name=kp.name,
                        x=nx, y=ny, visibility=kp.visibility))


@router.post("/api/images/{target_id}/smart_copy_from/{source_id}")
def smart_copy_from(target_id: int, source_id: int,
                    payload: _SmartCopyIn,
                    user: dict = Depends(get_current_user),
                    db: Session = Depends(get_db)):
    check_image_access(db, target_id, user)
    check_image_access(db, source_id, user)
    target = db.query(ImageModel).filter(ImageModel.id == target_id).first()
    source = db.query(ImageModel).filter(ImageModel.id == source_id).first()
    if not target or not source:
        raise HTTPException(404, "Image not found")
    if target.project_id != source.project_id:
        raise HTTPException(400, "Изображения из разных проектов")
    from services.image_service import _iou_xywh as _iou
    s_anns = (db.query(Annotation).filter(Annotation.image_id == source_id)
              .order_by(Annotation.id).all())
    if not s_anns:
        return {"status": "ok", "copied_boxes": 0, "copied_kps": 0, "matched": 0}
    s_ann_ids = [a.id for a in s_anns]
    s_kps = defaultdict(list)
    for kp in db.query(Keypoint).filter(Keypoint.annotation_id.in_(s_ann_ids)).all():
        s_kps[kp.annotation_id].append(kp)
    t_anns = (db.query(Annotation).filter(Annotation.image_id == target_id)
              .order_by(Annotation.id).all())
    copied_boxes = copied_kps = matched = 0
    if payload.mode == "clone_all" or not t_anns:
        for s in s_anns:
            new_ann = Annotation(image_id=target_id, x=s.x, y=s.y,
                                  w=s.w, h=s.h, label=s.label,
                                  confidence=s.confidence,
                                  is_frozen=s.is_frozen,
                                  behavior=s.behavior, animal_id=s.animal_id)
            db.add(new_ann)
            db.flush()
            copied_boxes += 1
            for kp in s_kps.get(s.id, []):
                db.add(Keypoint(annotation_id=new_ann.id, name=kp.name,
                                x=kp.x, y=kp.y, visibility=kp.visibility))
                copied_kps += 1
    else:
        t_ann_ids = [a.id for a in t_anns]
        t_has_kp = set(r.annotation_id for r in
                       db.query(Keypoint.annotation_id)
                         .filter(Keypoint.annotation_id.in_(t_ann_ids))
                         .distinct().all())
        for t_ann in t_anns:
            best, best_iou, best_dist = None, 0.0, 999.0
            from typing import cast as _cast_xy
            tcx = _cast_xy(float, t_ann.x) + _cast_xy(float, t_ann.w) / 2
            tcy = _cast_xy(float, t_ann.y) + _cast_xy(float, t_ann.h) / 2
            for s in s_anns:
                iou = _iou({"x": t_ann.x, "y": t_ann.y,
                            "w": t_ann.w, "h": t_ann.h},
                           {"x": s.x, "y": s.y, "w": s.w, "h": s.h})
                scx = _cast_xy(float, s.x) + _cast_xy(float, s.w) / 2
                scy = _cast_xy(float, s.y) + _cast_xy(float, s.h) / 2
                dist = float(((tcx - scx) ** 2 + (tcy - scy) ** 2) ** 0.5)
                if iou > best_iou or (best is None and dist < best_dist):
                    best_iou, best_dist, best = iou, dist, s
            if best and (best_iou >= 0.10 or best_dist < 0.15):
                matched += 1
                kps = s_kps.get(best.id, [])
                if payload.mode == "fill_empty" and t_ann.id in t_has_kp:
                    continue
                if payload.mode == "replace_all":
                    t_ann.x, t_ann.y = best.x, best.y
                    t_ann.w, t_ann.h = best.w, best.h
                    t_ann.animal_id = best.animal_id
                    t_ann.behavior = best.behavior
                    copied_boxes += 1
                if payload.mode in ("replace_skeleton", "replace_all"):
                    db.query(Keypoint).filter(
                        Keypoint.annotation_id == t_ann.id
                    ).delete(synchronize_session=False)
                _copy_kps_transformed_sc(db, t_ann, kps, best)
                copied_kps += len(kps)
    db.commit()
    return {"status": "ok", "copied_boxes": copied_boxes,
            "copied_kps": copied_kps, "matched": matched}
