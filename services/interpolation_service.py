"""V16.1.0 interpolation: server-resolved range, preview and apply.

The client sends one trusted ``annotation_id`` (the box it has selected); this
module resolves the neighbouring frame by ``animal_id``, computes the range and
writes only the strict intermediate frames of the requested project.

Fail-closed rules that shape the code:

- the annotation must resolve to a non-deleted image of ``project_id``; a
  missing annotation, a foreign project and a deleted image are the same 404
  (never a hint that the id exists elsewhere);
- annotator visibility is a read *and* write rule: a hidden counterpart frame
  or a hidden intermediate frame makes the whole range unavailable
  (``out_of_scope``) instead of writing a partial one;
- nothing here touches the letterbox space, the export metadata or the schema:
  ``x/y/w/h`` and keypoints stay normalised in the stored 640x640 space.

Every unusable range is a 200 with a ``reason`` and zero counters; only
``check_image_access`` / ``check_project_access`` and the not-found guard raise
``HTTPException``.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Optional, cast

from sqlalchemy import func
from sqlalchemy.orm import Session

from config import INTERPOLATE_CHUNK
from logger import log_status
from models import Annotation, ImageModel, Keypoint
from services.errors import api_error
from services.image_service import _invalidate_stats_cache, _iou_xywh
from services.project_access import (
    annotator_scoped_user,
    check_image_access,
    effective_image_filter,
)

DIRECTIONS = ("prev", "next")

REASON_NO_VIDEO = "no_video"
REASON_NO_ANIMAL_ID = "no_animal_id"
REASON_OUT_OF_SCOPE = "out_of_scope"
REASON_NO_INTERMEDIATE = "no_intermediate_frames"
REASON_NO_COUNTERPART = "no_counterpart"

# Precedence from plan §6.6 ("first applicable"). A caller reports at most one.
_REASON_ORDER = (
    REASON_NO_VIDEO,
    REASON_NO_ANIMAL_ID,
    REASON_OUT_OF_SCOPE,
    REASON_NO_INTERMEDIATE,
    REASON_NO_COUNTERPART,
)


# ---------------------------------------------------------------------------
# Resolution
# ---------------------------------------------------------------------------

@dataclass
class _Range:
    """One resolved direction (``prev`` or ``next``) for a given annotation."""

    direction: str
    counterpart_frame: Optional[ImageModel] = None
    counterpart_ann: Optional[Annotation] = None
    mids: list[ImageModel] = field(default_factory=list)
    out_of_scope: bool = False

    @property
    def available(self) -> bool:
        return (
            not self.out_of_scope
            and self.counterpart_frame is not None
            and bool(self.mids)
        )

    @property
    def reason(self) -> str:
        if self.out_of_scope:
            return REASON_OUT_OF_SCOPE
        if self.counterpart_frame is not None:
            return REASON_NO_INTERMEDIATE
        return REASON_NO_COUNTERPART


@dataclass
class _Neighbour:
    frame: Optional[ImageModel] = None
    annotation: Optional[Annotation] = None
    out_of_scope: bool = False


def _resolve_annotation(db: Session, project_id: int, annotation_id: int,
                        user: dict) -> tuple[Annotation, ImageModel]:
    """Fetch the annotation and its image, or 404.

    ``check_image_access`` also enforces project access and annotator scoping of
    the *current* image. The project/deleted checks come after it on purpose: a
    foreign id must look identical to a missing one.
    """
    annotation = db.get(Annotation, annotation_id)
    if annotation is None:
        raise api_error(404, "error.annotationNotFound", "Annotation not found")
    image = check_image_access(db, cast(int, annotation.image_id), user)
    if image.project_id != project_id or image.is_deleted:
        raise api_error(404, "error.annotationNotFound", "Annotation not found")
    return annotation, image


def _endpoint_reason(image: ImageModel, annotation: Annotation) -> Optional[str]:
    """Why this annotation cannot start a range at all, if it cannot."""
    if image.video_id is None or image.frame_index is None:
        return REASON_NO_VIDEO
    if annotation.animal_id is None:
        return REASON_NO_ANIMAL_ID
    return None


def _frame_order(direction: str):
    """Ordering that puts the nearest frame of the direction first."""
    if direction == "prev":
        return ImageModel.frame_index.desc()
    return ImageModel.frame_index.asc()


def _direction_filter(direction: str, frame_index: Any):
    """The ``frame_index`` predicate of one direction; the current frame is out."""
    if direction == "prev":
        return ImageModel.frame_index < frame_index
    return ImageModel.frame_index > frame_index


def _neighbour(db: Session, image: ImageModel, animal_id: int, direction: str,
               reference: Annotation, user: dict) -> _Neighbour:
    """Nearest frame of ``direction`` carrying ``animal_id``.

    Both the counterpart query and the hidden-frame probe are built from one
    ``base`` query, so the direction predicate cannot drift between them. The
    counterpart is the nearest frame of the requested direction that
    ``effective_image_filter`` admits; for annotator-scoped users the same query
    without the filter names the nearest frame of that direction, and a
    difference means that frame is hidden: ``out_of_scope`` (fail-closed), never
    a silently shorter range. The unfiltered probe selects ``ImageModel.id``
    only, so no row of a foreign-assigned frame is read.
    """
    base = (
        db.query(ImageModel)
        .join(Annotation, Annotation.image_id == ImageModel.id)
        .filter(
            ImageModel.video_id == image.video_id,
            ImageModel.is_deleted.is_(False),
            Annotation.animal_id == animal_id,
            _direction_filter(direction, image.frame_index),
        )
    )
    order = _frame_order(direction)
    frame = effective_image_filter(user, base.order_by(order)).first()

    if _nearest_is_hidden(base, frame, order, user):
        return _Neighbour(out_of_scope=True)

    if frame is None:
        return _Neighbour()

    rows = (
        db.query(Annotation)
        .filter(Annotation.image_id == frame.id,
                Annotation.animal_id == animal_id)
        .order_by(Annotation.id)
        .all()
    )
    if not rows:
        return _Neighbour()
    return _Neighbour(frame=frame, annotation=_pick_by_iou(rows, reference))


def _nearest_is_hidden(base, visible: Optional[ImageModel], order,
                       user: dict) -> bool:
    """True when the nearest frame of the direction is hidden from ``user``.

    ``effective_image_filter`` is the single definition of visibility: the
    unfiltered query names the nearest frame of the direction (id only), the
    filtered query above already returned the visible one, and a mismatch means
    a nearer frame is hidden.
    """
    if not annotator_scoped_user(user):
        return False
    nearest = base.with_entities(ImageModel.id).order_by(order).first()
    if nearest is None:
        return False
    return visible is None or visible.id != nearest[0]


def _box(annotation: Annotation) -> dict:
    return {"x": annotation.x, "y": annotation.y,
            "w": annotation.w, "h": annotation.h}


def _pick_by_iou(annotations: list[Annotation],
                 reference: Annotation) -> Annotation:
    """Greatest IoU with ``reference``; tie goes to the smaller annotation id."""
    ref = _box(reference)
    return min(annotations, key=lambda a: (-_iou_xywh(_box(a), ref), a.id))


def _mid_frames(db: Session, image: ImageModel, f1: Any, f2: Any,
                user: dict) -> tuple[list[ImageModel], bool]:
    """Visible frames strictly between ``f1`` and ``f2`` of the same video.

    Visibility is ``effective_image_filter``, the canonical rule — there is no
    Python mirror. ``out_of_scope`` is True when the interval holds a frame the
    filter hides, so the caller can refuse the whole range (never a partial
    write). The hidden frames are detected by comparing the unfiltered count of
    the interval with the visible rows, so no hidden row is loaded.
    """
    base = (
        db.query(ImageModel)
        .filter(ImageModel.video_id == image.video_id,
                ImageModel.is_deleted.is_(False),
                ImageModel.frame_index > f1,
                ImageModel.frame_index < f2)
    )
    visible = (effective_image_filter(user, base)
               .order_by(ImageModel.frame_index)
               .all())
    total = base.with_entities(func.count(ImageModel.id)).scalar() or 0
    return visible, len(visible) != int(total)


def _resolve_range(db: Session, image: ImageModel, annotation: Annotation,
                   direction: str, user: dict) -> _Range:
    animal_id = int(annotation.animal_id)
    result = _Range(direction=direction)
    neighbour = _neighbour(db, image, animal_id, direction, annotation, user)
    if neighbour.out_of_scope:
        result.out_of_scope = True
        return result
    if neighbour.frame is None or neighbour.annotation is None:
        return result

    result.counterpart_frame = neighbour.frame
    result.counterpart_ann = neighbour.annotation
    f1, f2 = sorted((cast(int, image.frame_index),
                     cast(int, neighbour.frame.frame_index)))
    mids, out_of_scope = _mid_frames(db, image, f1, f2, user)
    if out_of_scope:
        result.out_of_scope = True
        return result
    result.mids = mids
    return result


def _existing_by_image(db: Session, image_ids: list[int],
                       animal_id: int) -> dict[int, Annotation]:
    """Per intermediate image: the annotation with the smallest id.

    Duplicates beyond the first are left untouched: ``annotations`` has no
    unique ``(image_id, animal_id)`` index on legacy data and the plan forbids a
    migration. The ``IN`` list is bounded by ``MAX_VIDEO_FRAMES``.
    """
    if not image_ids:
        return {}
    rows = (
        db.query(Annotation)
        .filter(Annotation.image_id.in_(image_ids),
                Annotation.animal_id == animal_id)
        .order_by(Annotation.image_id, Annotation.id)
        .all()
    )
    first: dict[int, Annotation] = {}
    for row in rows:
        first.setdefault(row.image_id, row)
    return first


def _reason_for_ranges(endpoint_reason: Optional[str],
                       ranges: list[_Range]) -> Optional[str]:
    """Reason only when every direction is unavailable, first applicable wins."""
    if endpoint_reason:
        return endpoint_reason
    if any(r.available for r in ranges):
        return None
    reasons = {r.reason for r in ranges if not r.available}
    for reason in _REASON_ORDER:
        if reason in reasons:
            return reason
    return None


# ---------------------------------------------------------------------------
# Arithmetic
# ---------------------------------------------------------------------------

def _lerp(a: Any, b: Any, t: Any) -> float:
    return a + (b - a) * t


def _endpoint_keypoints(db: Session, annotation_ids: list[int]) -> dict[int, dict[str, Keypoint]]:
    grouped: dict[int, dict[str, Keypoint]] = {i: {} for i in annotation_ids}
    if not annotation_ids:
        return grouped
    rows = (db.query(Keypoint)
            .filter(Keypoint.annotation_id.in_(annotation_ids))
            .all())
    for row in rows:
        grouped.setdefault(row.annotation_id, {})[row.name] = row
    return grouped


def _keypoint_plan(source_kps: dict[str, Keypoint],
                   target_kps: dict[str, Keypoint],
                   t: Any) -> list[tuple[str, float, float, float]]:
    """Common keypoints only: ``x/y`` lerp, visibility = AND of the endpoints."""
    points: list[tuple[str, float, float, float]] = []
    for name in sorted(set(source_kps) & set(target_kps)):
        source, target = source_kps[name], target_kps[name]
        x = _lerp(source.x, target.x, t)
        y = _lerp(source.y, target.y, t)
        visible = ((source.visibility or 0.0) >= 0.5
                   and (target.visibility or 0.0) >= 0.5)
        points.append((name, x, y, 1.0 if visible else 0.0))
    return points


def _upsert_keypoints(db: Session,
                      pending: list[tuple[Annotation, list[tuple[str, float, float, float]]]]) -> None:
    """Write the common keypoints of a chunk, never deleting an existing one."""
    if not pending:
        return
    ids = [annotation.id for annotation, _ in pending]
    rows = db.query(Keypoint).filter(Keypoint.annotation_id.in_(ids)).all()
    by_annotation: dict[int, dict[str, Keypoint]] = {}
    for row in rows:
        by_annotation.setdefault(row.annotation_id, {})[row.name] = row
    for annotation, points in pending:
        existing = by_annotation.get(annotation.id, {})
        for name, x, y, visibility in points:
            keypoint = existing.get(name)
            if keypoint is None:
                db.add(Keypoint(annotation_id=annotation.id, name=name,
                                x=x, y=y, visibility=visibility))
            else:
                keypoint.x, keypoint.y = x, y
                keypoint.visibility = visibility


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------

def build_candidates(db: Session, *, project_id: int, annotation_id: int,
                     user: dict) -> dict:
    """Preview both directions without writing anything (plan §5.1)."""
    annotation, image = _resolve_annotation(db, project_id, annotation_id, user)
    response: dict[str, Any] = {
        "annotation_id": annotation.id,
        "animal_id": annotation.animal_id,
        "image_id": image.id,
        "frame_index": image.frame_index,
        "prev": None,
        "next": None,
        "reason": None,
    }

    endpoint_reason = _endpoint_reason(image, annotation)
    if endpoint_reason:
        response["reason"] = endpoint_reason
        return response

    animal_id = int(annotation.animal_id)
    ranges = [_resolve_range(db, image, annotation, direction, user)
              for direction in DIRECTIONS]

    for resolved in ranges:
        if not resolved.available:
            continue
        mids = resolved.mids
        existing = _existing_by_image(db, [m.id for m in mids], animal_id)
        f1, f2 = sorted((image.frame_index, resolved.counterpart_frame.frame_index))
        response[resolved.direction] = {
            "from_frame": f1,
            "to_frame": f2,
            "count": len(mids),
            "existing": sum(1 for m in mids if m.id in existing),
        }

    response["reason"] = _reason_for_ranges(endpoint_reason, ranges)
    return response


def apply_interpolation(db: Session, *, project_id: int, annotation_id: int,
                        direction: str, overwrite: bool, user: dict) -> dict:
    """Write the resolved range (plan §5.2).

    The pair is re-resolved here; the preview is advisory only. Chunks of
    ``INTERPOLATE_CHUNK`` are flushed so created annotations get ids before
    their keypoints are queried; any failure rolls the whole range back.
    """
    if direction not in DIRECTIONS:
        raise api_error(422, "error.invalidDirection",
                        "direction must be 'prev' or 'next'")

    annotation, image = _resolve_annotation(db, project_id, annotation_id, user)
    response: dict[str, Any] = {
        "direction": direction,
        "from_frame": None,
        "to_frame": None,
        "created": 0,
        "updated": 0,
        "skipped": 0,
        "interpolated_frames": 0,
        "reason": None,
    }

    endpoint_reason = _endpoint_reason(image, annotation)
    if endpoint_reason:
        response["reason"] = endpoint_reason
        return response

    resolved = _resolve_range(db, image, annotation, direction, user)
    if resolved.counterpart_frame is not None:
        f1, f2 = sorted((cast(int, image.frame_index),
                         cast(int, resolved.counterpart_frame.frame_index)))
        response["from_frame"] = f1
        response["to_frame"] = f2
    if not resolved.available:
        response["reason"] = resolved.reason
        return response

    animal_id = int(annotation.animal_id)
    counterpart = resolved.counterpart_ann
    assert counterpart is not None  # guaranteed by ``available``
    current_frame = cast(int, image.frame_index)
    neighbour_frame = cast(int, resolved.counterpart_frame.frame_index)
    if current_frame < neighbour_frame:
        source, target = annotation, counterpart
    else:
        source, target = counterpart, annotation
    source_frame = min(current_frame, neighbour_frame)
    target_frame = max(current_frame, neighbour_frame)

    endpoints = _endpoint_keypoints(db, [source.id, target.id])
    source_kps, target_kps = endpoints[source.id], endpoints[target.id]

    created = updated = skipped = 0
    mids = resolved.mids
    try:
        for start in range(0, len(mids), INTERPOLATE_CHUNK):
            chunk = mids[start:start + INTERPOLATE_CHUNK]
            existing = _existing_by_image(db, [m.id for m in chunk], animal_id)
            pending: list[tuple[Annotation, list[tuple[str, float, float, float]]]] = []
            for mid in chunk:
                t = (mid.frame_index - source_frame) / (target_frame - source_frame)
                x = _lerp(source.x, target.x, t)
                y = _lerp(source.y, target.y, t)
                w = _lerp(source.w, target.w, t)
                h = _lerp(source.h, target.h, t)
                keypoints = _keypoint_plan(source_kps, target_kps, t)

                row = existing.get(mid.id)
                if row is not None:
                    if not overwrite:
                        skipped += 1
                        continue
                    row.x, row.y, row.w, row.h = x, y, w, h
                    row.behavior = source.behavior
                    pending.append((row, keypoints))
                    updated += 1
                    continue

                row = Annotation(
                    image_id=mid.id,
                    x=x, y=y, w=w, h=h,
                    label=source.label,
                    confidence=None,
                    is_frozen=False,
                    behavior=source.behavior,
                    animal_id=animal_id,
                )
                db.add(row)
                pending.append((row, keypoints))
                created += 1

            db.flush()  # created annotations need ids before the keypoint query
            _upsert_keypoints(db, pending)
    except Exception:
        db.rollback()
        raise

    db.commit()
    _invalidate_stats_cache(project_id)
    log_status(
        "info", "annotation",
        f"interpolate project={project_id} animal={animal_id} "
        f"frames={source_frame}..{target_frame} direction={direction} "
        f"created={created} updated={updated} skipped={skipped}",
    )

    response["created"] = created
    response["updated"] = updated
    response["skipped"] = skipped
    response["interpolated_frames"] = created + updated
    return response
