"""Project keypoint schema derived from an imported dataset.

The stored schema format is unchanged (ADR-0022): a list of
``{"name", "label_ru", "label_en", "parent"}`` dicts in
``project_keypoint_schemas.schema_json``. This module only *builds* such a list
from a COCO category or a YOLO ``data.yaml`` and decides whether the project may
take it.

Phase 1 policy (owner invariant, tighter than the plan's ``auto`` branches): the
importer calls :func:`ensure_project_schema` with ``policy="auto"`` and it
**creates or replaces the schema only when the project has no ``Keypoint`` rows
at all**. A project that already holds keypoints keeps its schema; the diff is
logged for Phase 2's conflict dialog. ``keep`` never writes, ``replace`` writes
after backing the current custom schema up to ``BACKUP_DIR``.

A COCO ``skeleton`` is an arbitrary graph; the app stores one ``parent`` per
point, so the skeleton becomes a spanning forest (all points survive, one edge
per point that is not a component root). Edges are not used by training,
export or behavior, which is why losing the extra cycle edges is acceptable.
"""
from __future__ import annotations

import json
import logging
import os
import threading
from typing import Any, Iterable

from sqlalchemy import func
from sqlalchemy.exc import IntegrityError

from config import (
    BACKUP_DIR,
    KEYPOINT_SCHEMA,
    get_keypoint_schema_for_project,
)
from logger import utcnow
from models import Annotation, ImageModel, Keypoint, ProjectKeypointSchema

log = logging.getLogger("db")

#: ``Keypoint.name`` is ``String(32)``; a longer imported name would be cut by
#: the database, so cut it here and keep the result unique.
MAX_NAME_LENGTH = 32

#: Dataset placeholders that mean "this slot exists but is not a real point".
#: Dropping them keeps dead model outputs out of the schema (plan D8).
PLACEHOLDER_NAMES = frozenset({"", "none", "n/a", "na"})

#: Realistic ceiling for the points of one category. The app stores a single
#: ``parent`` chain, the schema editor renders every point and training writes
#: ``kpt_shape``; a few hundred is the practical maximum (Mendeley has 22). The
#: cap also bounds the work of :func:`normalize_names` on hostile input.
MAX_POINTS_PER_CATEGORY = 300

_DEFAULT_PARENT_BY_NAME = {row[0]: row[3] for row in KEYPOINT_SCHEMA}


# ---------------------------------------------------------------------------
# Names
# ---------------------------------------------------------------------------
def _clean_name(value: Any) -> str:
    return " ".join(str(value or "").split()).strip()


def is_placeholder_name(value: Any) -> bool:
    """``none`` / ``N/A`` / ``""`` — a COCO or YOLO slot with no real point."""
    return _clean_name(value).lower() in PLACEHOLDER_NAMES


def split_placeholders(raw_names: Iterable[Any]) -> tuple[list[str], list[int]]:
    """Drop placeholder slots, keeping the original positions.

    Returns ``(names, source_indices)`` where ``source_indices[i]`` is the index
    of ``names[i]`` in the input. The annotation and skeleton arrays are indexed
    by those positions, so both are remapped through this list.
    """
    names: list[str] = []
    source_indices: list[int] = []
    for index, raw in enumerate(raw_names or []):
        if is_placeholder_name(raw):
            continue
        cleaned = _clean_name(raw)
        if not cleaned:
            continue
        names.append(cleaned)
        source_indices.append(index)
    return names, source_indices


def _clip_with_suffix(name: str, suffix: str) -> str:
    room = MAX_NAME_LENGTH - len(suffix)
    if room <= 0:
        return suffix[:MAX_NAME_LENGTH]
    return name[:room].strip() + suffix


def normalize_names(raw_names: Iterable[Any]) -> list[str]:
    """Clean, shorten and de-duplicate names, preserving order and count.

    Names never exceed :data:`MAX_NAME_LENGTH`; a duplicate becomes ``_2``,
    ``_3``, ... The list length is preserved so positional data (YOLO columns)
    still lines up, and it stops at :data:`MAX_POINTS_PER_CATEGORY`.

    Each duplicate costs O(1): ``next_suffix`` remembers the next counter per
    lower-cased base name instead of rescanning the whole output, so a category
    with 200 000 repeated names no longer pins a worker for hours.
    """
    out: list[str] = []
    used: set[str] = set()
    next_suffix: dict[str, int] = {}
    for raw in raw_names or []:
        if len(out) >= MAX_POINTS_PER_CATEGORY:
            break
        base = _clean_name(raw)[:MAX_NAME_LENGTH].strip()
        if not base:
            continue
        key = base.lower()
        candidate = base
        if key in used:
            counter = next_suffix.get(key, 2)
            candidate = _clip_with_suffix(base, f"_{counter}")
            while candidate.lower() in used:
                counter += 1
                candidate = _clip_with_suffix(base, f"_{counter}")
            next_suffix[key] = counter + 1
        used.add(candidate.lower())
        out.append(candidate)
    return out


# ---------------------------------------------------------------------------
# Skeleton -> parent
# ---------------------------------------------------------------------------
def _skeleton_edges(skeleton: Iterable[Any], n_points: int,
                    zero_based: bool | None = None) -> list[tuple[int, int]]:
    """Edges as valid 0-based ``(a, b)`` pairs.

    ``zero_based=None`` infers the base: an index 0 anywhere means 0-based.
    Out-of-range indices and self-loops are dropped.
    """
    pairs: list[tuple[int, int]] = []
    for edge in skeleton or []:
        if not isinstance(edge, (list, tuple)) or len(edge) < 2:
            continue
        try:
            a, b = int(edge[0]), int(edge[1])
        except (TypeError, ValueError, OverflowError):
            continue
        pairs.append((a, b))
    if not pairs:
        return []
    if zero_based is None:
        zero_based = any(a == 0 or b == 0 for a, b in pairs)
    out: list[tuple[int, int]] = []
    for a, b in pairs:
        if not zero_based:
            a, b = a - 1, b - 1
        if a == b or not (0 <= a < n_points) or not (0 <= b < n_points):
            continue
        out.append((a, b))
    return out


def remap_skeleton_indices(skeleton: Iterable[Any], source_indices: list[int],
                           n_slots: int | None = None) -> list[list[int]]:
    """Edges of the *unfiltered* point array, as 0-based indices into ``names``.

    ``n_slots`` is the length of the unfiltered name array (the skeleton is
    indexed by it). Positions that were placeholders disappear from ``names``;
    an edge touching one is dropped. The result is 0-based, so pass
    ``zero_based=True`` on to :func:`coco_parents_from_skeleton`.
    """
    if n_slots is None:
        n_slots = (max(source_indices) + 1) if source_indices else 0
    edges = _skeleton_edges(skeleton, n_slots)
    position = {source: index for index, source in enumerate(source_indices)}
    out: list[list[int]] = []
    for a, b in edges:
        if a in position and b in position:
            out.append([position[a], position[b]])
    return out


def coco_parents_from_skeleton(names: Iterable[str], skeleton: Iterable[Any],
                               zero_based: bool | None = None
                               ) -> list[str | None]:
    """Spanning forest of ``skeleton``: one ``parent`` name per point.

    Traversal starts at the highest-degree point (ties -> lowest index), which
    keeps the body axis connected; every other component starts at its own
    highest-degree point and gets ``parent=None``. Cycles close on ``visited``,
    so the extra edges are dropped and exactly ``points - components`` remain.
    """
    names = list(names or [])
    n_points = len(names)
    parents: list[str | None] = [None] * n_points
    if n_points == 0:
        return parents

    adjacency: list[list[int]] = [[] for _ in range(n_points)]
    for a, b in _skeleton_edges(skeleton, n_points, zero_based):
        adjacency[a].append(b)
        adjacency[b].append(a)

    def _priority(index: int) -> tuple[int, int]:
        return (-len(adjacency[index]), index)

    roots = sorted(range(n_points), key=_priority)
    visited = [False] * n_points
    for root in roots:
        if visited[root]:
            continue
        visited[root] = True
        stack = [root]
        while stack:
            current = stack.pop()
            for neighbour in sorted(adjacency[current], key=_priority):
                if visited[neighbour]:
                    continue
                visited[neighbour] = True
                parents[neighbour] = names[current]
                stack.append(neighbour)
    return parents


# ---------------------------------------------------------------------------
# Schema dicts
# ---------------------------------------------------------------------------
def schema_dicts(names: Iterable[str], parents: Iterable[str | None],
                 labels: dict[str, tuple[str, str]] | None = None) -> list[dict]:
    """The stored shape: ``{name, label_ru, label_en, parent}`` and nothing else."""
    names = list(names or [])
    parents = list(parents or [])
    known = set(names)
    out: list[dict] = []
    for index, name in enumerate(names):
        parent = parents[index] if index < len(parents) else None
        if parent is not None and (parent not in known or parent == name):
            parent = None
        label = (labels or {}).get(name)
        label_ru = label[0] if label else name
        label_en = label[1] if label else name
        out.append({"name": name, "label_ru": label_ru,
                    "label_en": label_en, "parent": parent})
    return out


def schema_from_coco_category(category: dict) -> list[dict]:
    """Schema from a parsed COCO category meta (``names`` + 0-based ``skeleton``)."""
    if not isinstance(category, dict):
        return []
    names = normalize_names(category.get("names") or [])
    parents = coco_parents_from_skeleton(names, category.get("skeleton") or [],
                                         zero_based=True)
    return schema_dicts(names, parents)


def schema_from_yolo(meta: dict) -> list[dict]:
    """Schema from a parsed YOLO ``data.yaml`` / ``keypoint_schema.json`` meta."""
    if not isinstance(meta, dict):
        return []
    names = normalize_names(meta.get("names") or [])
    parents = coco_parents_from_skeleton(names, meta.get("skeleton") or [])
    return schema_dicts(names, parents)


def current_schema_dicts(db, project_id: int) -> list[dict]:
    """The schema in effect now (custom row or the default 17)."""
    schema = get_keypoint_schema_for_project(db, project_id)
    return [{"name": row[0], "label_ru": row[1],
             "label_en": row[2], "parent": row[3]} for row in schema]


def _is_default_schema(schema: Iterable[dict]) -> bool:
    pairs = [(item.get("name"), item.get("parent")) for item in schema or []]
    return pairs == [(row[0], row[3]) for row in KEYPOINT_SCHEMA]


# ---------------------------------------------------------------------------
# Project state
# ---------------------------------------------------------------------------
def project_has_keypoints(db, project_id: int) -> bool:
    """True when the project owns at least one ``Keypoint`` row.

    Trashed images do not count: a user who cleared the project must be able to
    let the next import adopt the dataset schema (same filter as
    :func:`keypoint_counts_by_name`).
    """
    found = (db.query(Keypoint.id)
               .join(Annotation, Annotation.id == Keypoint.annotation_id)
               .join(ImageModel, ImageModel.id == Annotation.image_id)
               .filter(ImageModel.project_id == project_id,
                       ImageModel.is_deleted.is_(False))
               .limit(1).first())
    return found is not None


def keypoint_counts_by_name(db, project_id: int) -> dict[str, int]:
    """``{keypoint name: row count}`` for the project; bounded by schema size."""
    rows = (db.query(Keypoint.name, func.count(Keypoint.id))
              .join(Annotation, Annotation.id == Keypoint.annotation_id)
              .join(ImageModel, ImageModel.id == Annotation.image_id)
              .filter(ImageModel.project_id == project_id,
                      ImageModel.is_deleted.is_(False))
              .group_by(Keypoint.name).all())
    return {str(name): int(count or 0) for name, count in rows if name}


def count_orphan_keypoints(db, project_id: int, valid_names: Iterable[str]) -> int:
    """How many ``Keypoint`` rows fall outside ``valid_names`` (the live schema).

    A row whose name is absent from the schema in effect is invisible to the
    UI, training and export, but its data is intact (ADR-0022 §4, D6). The
    import response reports this number so a ``replace`` that hides points says
    so instead of staying silent.

    An empty ``valid_names`` means the project has no point in effect at all, so
    every row counts. The ``IN`` list is the schema, bounded by
    :data:`MAX_POINTS_PER_CATEGORY`; it is never built from the table. Trashed
    images are excluded, same filter as :func:`keypoint_counts_by_name`.
    """
    names = {str(name) for name in (valid_names or []) if str(name or "").strip()}
    query = (db.query(func.count(Keypoint.id))
               .join(Annotation, Annotation.id == Keypoint.annotation_id)
               .join(ImageModel, ImageModel.id == Annotation.image_id)
               .filter(ImageModel.project_id == project_id,
                       ImageModel.is_deleted.is_(False)))
    if names:
        query = query.filter(~Keypoint.name.in_(names))
    return int(query.scalar() or 0)


# ---------------------------------------------------------------------------
# Diff
# ---------------------------------------------------------------------------
def schema_diff(current: Iterable[dict], incoming: Iterable[dict],
                existing_counts: dict[str, int] | None = None) -> dict:
    """Structured comparison of the current and the dataset schema."""
    current = [item for item in (current or []) if isinstance(item, dict)]
    incoming = [item for item in (incoming or []) if isinstance(item, dict)]
    counts = existing_counts or {}
    current_names = [str(item.get("name")) for item in current]
    incoming_names = [str(item.get("name")) for item in incoming]
    current_set = set(current_names)
    incoming_set = set(incoming_names)
    added = [name for name in incoming_names if name not in current_set]
    removed = [name for name in current_names if name not in incoming_set]
    orphan_names = [name for name in removed if counts.get(name, 0) > 0]
    current_edges = {(item.get("name"), item.get("parent"))
                     for item in current if item.get("parent")}
    incoming_edges = {(item.get("name"), item.get("parent"))
                      for item in incoming if item.get("parent")}
    return {
        "current_names": current_names,
        "incoming_names": incoming_names,
        "names_equal": current_set == incoming_set,
        "order_changed": current_names != incoming_names,
        "incoming_superset": current_set <= incoming_set,
        "added": added,
        "removed": removed,
        "matching_names": len(current_set & incoming_set),
        "edges_changed": current_edges != incoming_edges,
        "existing_keypoints": int(sum(counts.values())),
        "orphan_names": orphan_names,
        "orphan_keypoint_count": int(sum(counts.get(n, 0) for n in orphan_names)),
    }


# ---------------------------------------------------------------------------
# Write paths
# ---------------------------------------------------------------------------
def backup_schema(project_id: int, schema_dicts: list[dict],
                  reason: str = "replace") -> str | None:
    """Write the current custom schema to ``BACKUP_DIR``; ``None`` when pointless.

    A schema equal to the default 17 is not backed up: nothing custom is lost
    and ``DELETE /api/projects/{id}/keypoint_schema`` restores it.
    """
    schema = [dict(item) for item in (schema_dicts or [])
              if isinstance(item, dict) and item.get("name")]
    if not schema or _is_default_schema(schema):
        return None
    try:
        pid = int(project_id)
    except (TypeError, ValueError):
        return None
    stamp = utcnow().strftime("%Y%m%dT%H%M%SZ")
    path = os.path.join(BACKUP_DIR, f"keypoint_schema_project_{pid}_{stamp}.json")
    payload = {"schema": schema, "replaced_at": utcnow().isoformat(),
               "reason": str(reason or "replace")[:64]}
    try:
        os.makedirs(BACKUP_DIR, exist_ok=True)
        with open(path, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, ensure_ascii=False, indent=2)
    except OSError:
        log.warning("keypoint schema backup for project #%s failed", pid)
        return None
    return path


def _same_schema(current: Iterable[dict], incoming: Iterable[dict]) -> bool:
    def _key(items):
        return [(item.get("name"), item.get("label_ru"),
                 item.get("label_en"), item.get("parent")) for item in items or []]

    return _key(current) == _key(incoming)


#: One lock per project. Two pose imports into the same keypoint-free project
#: both read "no row" and both INSERT (R-3): the lock serialises the threads of
#: this process, the unique constraint on ``ProjectKeypointSchema.project_id``
#: plus the IntegrityError re-read serialises processes on SQLite, PostgreSQL
#: and MySQL. Either way the project ends up with exactly one schema row and a
#: 2xx response instead of a 500 after the images were already committed.
_SCHEMA_LOCKS: dict[int, threading.Lock] = {}
_SCHEMA_LOCKS_GUARD = threading.Lock()


def _schema_lock(project_id: int) -> threading.Lock:
    with _SCHEMA_LOCKS_GUARD:
        lock = _SCHEMA_LOCKS.get(project_id)
        if lock is None:
            lock = _SCHEMA_LOCKS[project_id] = threading.Lock()
        return lock


def _insert_schema_row(db, project_id: int, payload: str) -> bool:
    """INSERT the row inside a savepoint; ``False`` when another writer won."""
    try:
        with db.begin_nested():
            db.add(ProjectKeypointSchema(project_id=project_id,
                                         schema_json=payload))
        return True
    except IntegrityError:
        return False


def ensure_project_schema(db, project_id: int, incoming: list[dict],
                          policy: str = "auto") -> dict:
    """Decide whether the project takes the dataset schema and write it.

    Returns ``{"created", "replaced", "backup_path", "points", "diff"}``.
    ``points`` is the number of points in effect after the call, so a caller can
    report it for every policy.
    """
    incoming = [dict(item) for item in (incoming or [])
                if isinstance(item, dict) and item.get("name")]
    current = current_schema_dicts(db, project_id)
    diff = schema_diff(current, incoming, keypoint_counts_by_name(db, project_id))
    result: dict[str, Any] = {"created": False, "replaced": False,
                              "backup_path": None,
                              "points": len(current), "diff": diff}
    if not incoming:
        return result
    if policy not in ("auto", "keep", "replace"):
        log.warning("keypoint schema: unknown policy %r for project #%s, "
                    "nothing written", policy, project_id)
        return result
    if policy == "keep":
        return result
    if policy == "auto" and project_has_keypoints(db, project_id):
        log.info("keypoint schema: project #%s already has keypoints, keeping "
                 "the current schema (%d incoming points, %d matching, %d orphan)",
                 project_id, len(incoming), diff["matching_names"],
                 diff["orphan_keypoint_count"])
        return result
    if _same_schema(current, incoming):
        return result

    payload = json.dumps(incoming, ensure_ascii=False)
    with _schema_lock(int(project_id)):
        # Re-read under the lock: a concurrent import of the same project may
        # have created or replaced the row while we were parsing the archive.
        for _attempt in range(2):
            current = current_schema_dicts(db, project_id)
            result["points"] = len(current)
            result["diff"] = schema_diff(
                current, incoming, keypoint_counts_by_name(db, project_id))
            if policy == "auto" and project_has_keypoints(db, project_id):
                log.info("keypoint schema: project #%s already has keypoints, "
                         "keeping the current schema (%d incoming points)",
                         project_id, len(incoming))
                return result
            if _same_schema(current, incoming):
                return result
            row = (db.query(ProjectKeypointSchema)
                     .filter(ProjectKeypointSchema.project_id == project_id)
                     .first())
            if row is not None:
                result["backup_path"] = backup_schema(project_id, current)
                row.schema_json = payload
                result["replaced"] = True
                db.flush()
                result["points"] = len(incoming)
                log.info("keypoint schema: project #%s replaced with %d points "
                         "(policy %s, backup %s)", project_id, result["points"],
                         policy, os.path.basename(result["backup_path"])
                         if result["backup_path"] else "none")
                return result
            if _insert_schema_row(db, project_id, payload):
                result["created"] = True
                result["points"] = len(incoming)
                log.info("keypoint schema: project #%s created with %d points "
                         "(policy %s, backup none)", project_id,
                         result["points"], policy)
                return result
            # Lost the race: the row appeared between the SELECT and the INSERT.
    return result
