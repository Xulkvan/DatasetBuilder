"""Project keypoint schema derived from an imported dataset.

``project_keypoint_schemas.schema_json`` holds one of two shapes (ADR-0024):

* legacy: a bare list of
  ``{"name", "label_ru", "label_en", "parent"}`` dicts (ADR-0022), or
* current: ``{"schema_list": [...], "edges": [["a", "b"], ...]}``.

Both are read everywhere; only the object carries the dataset's exact skeleton
graph. This module is the single implementation of that document: the parser,
the serializer and the edges merge. ``parent`` stays the only tree training,
export and behavior read; ``edges`` is drawing metadata.

Phase 1 policy (owner invariant, tighter than the plan's ``auto`` branches): the
importer calls :func:`ensure_project_schema` with ``policy="auto"`` and it
**creates or replaces the schema only when the project has no ``Keypoint`` rows
at all**. A project that already holds keypoints keeps its schema; the diff is
logged for Phase 2's conflict dialog. ``keep`` never writes, ``replace`` writes
after backing the current custom schema up to ``BACKUP_DIR``.

A COCO ``skeleton`` is an arbitrary graph; the app still stores one ``parent``
per point, so the skeleton becomes a spanning forest (all points survive, one
edge per point that is not a component root). The extra, cycle-closing edges are
kept separately in ``edges`` so the canvas can draw the dataset 1:1.
"""
from __future__ import annotations

import hashlib
import heapq
import json
import logging
import os
import re
import stat
import threading
import time
from datetime import datetime, timezone
from typing import Any, Iterable

from sqlalchemy import func
from sqlalchemy.exc import IntegrityError

from config import (
    BACKUP_DIR,
    KEYPOINT_SCHEMA,
    get_keypoint_schema_for_project,
)
from logger import utcnow
from models import (
    Annotation,
    ImageModel,
    Keypoint,
    Project,
    ProjectKeypointSchema,
)
from services.keypoint_aliases import resolve_canonical_name

log = logging.getLogger("db")

#: ``Keypoint.name`` is ``String(32)``; a longer imported name would be cut by
#: the database, so cut it here and keep the result unique.
MAX_NAME_LENGTH = 32

#: A schema point's explicit canonical name (ADR-0025) is capped here; the
#: vocabulary's longest name is far shorter, but PUT accepts future names.
MAX_CANONICAL_LENGTH = 32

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


# ---------------------------------------------------------------------------
# Stored document: legacy list or {schema_list, edges} (ADR-0024)
# ---------------------------------------------------------------------------
def _clean_edge_pair(pair: Any) -> tuple[str, str] | None:
    """``(a, b)`` for a well-formed pair, ``None`` for anything else."""
    if not isinstance(pair, (list, tuple)) or len(pair) != 2:
        return None
    a, b = pair[0], pair[1]
    if not isinstance(a, str) or not isinstance(b, str):
        return None
    a, b = a.strip(), b.strip()
    if not a or not b or a == b:
        return None
    return a, b


def _clean_edges(edges: Iterable[Any], names: Iterable[str]) -> list[list[str]]:
    """Valid pairs with both endpoints known, deduped by unordered pair.

    The first orientation seen wins, so a pair the dataset declared as
    ``["tail", "hip"]`` is not reordered by a merge.
    """
    known = {str(name).strip() for name in names or []
             if str(name or "").strip()}
    out: list[list[str]] = []
    seen: set[frozenset[str]] = set()
    for pair in edges or []:
        cleaned = _clean_edge_pair(pair)
        if cleaned is None:
            continue
        a, b = cleaned
        if a not in known or b not in known:
            continue
        key = frozenset((a, b))
        if key in seen:
            continue
        seen.add(key)
        out.append([a, b])
    return out


def _clean_points(schema_list: Any) -> list[dict]:
    points: list[dict] = []
    if not isinstance(schema_list, list):
        return points
    for item in schema_list:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "").strip()
        if not name:
            continue
        point = dict(item)
        point["name"] = name
        points.append(point)
    return points


def parse_schema_doc(raw) -> dict:
    """Parse a stored schema document; never raises.

    Accepts the JSON string as stored, an already-parsed list or object, or
    ``None``. Returns ``{"schema_list": [...], "edges": [...]}``; the legacy
    bare list yields no edges. Junk points and edges are dropped, never
    reported as an error: this is the read path of a column the app wrote.
    """
    doc = raw
    if isinstance(doc, str):
        try:
            doc = json.loads(doc)
        except (TypeError, ValueError, RecursionError):
            doc = None
    schema_list: Any = []
    edges: Any = []
    if isinstance(doc, dict):
        schema_list = doc.get("schema_list")
        edges = doc.get("edges")
    elif isinstance(doc, list):
        schema_list = doc
    points = _clean_points(schema_list)
    if not isinstance(edges, list):
        edges = []
    return {
        "schema_list": points,
        "edges": _clean_edges(edges, [point["name"] for point in points]),
    }


def dump_schema_doc(schema_list: Iterable[dict], edges: Iterable[Any]) -> str:
    """Serialize the stored document; the ``edges`` key is omitted when empty."""
    points = _clean_points(list(schema_list or []))
    cleaned = _clean_edges(edges or [], [point["name"] for point in points])
    payload: dict[str, Any] = {"schema_list": points}
    if cleaned:
        payload["edges"] = cleaned
    return json.dumps(payload, ensure_ascii=False)


def merge_edges_by_name(old_edges: Iterable[Any],
                        schema_list: Iterable[dict]) -> list[list[str]]:
    """Keep the pairs whose **both** names survive in ``schema_list``."""
    names = [str(item.get("name") or "").strip()
             for item in schema_list or [] if isinstance(item, dict)]
    return _clean_edges(old_edges or [], [name for name in names if name])


def edges_from_parents(schema_list: Iterable[dict]) -> list[list[str]]:
    """``[[parent, name], ...]`` for points that have a parent (the fallback)."""
    out: list[list[str]] = []
    seen: set[frozenset[str]] = set()
    for item in schema_list or []:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "").strip()
        parent = item.get("parent")
        parent = parent.strip() if isinstance(parent, str) else ""
        if not name or not parent or parent == name:
            continue
        key = frozenset((parent, name))
        if key in seen:
            continue
        seen.add(key)
        out.append([parent, name])
    return out


def _edges_from_skeleton(names: Iterable[str], skeleton: Iterable[Any],
                         zero_based: bool | None = None) -> list[list[str]]:
    names = list(names or [])
    pairs = [[names[a], names[b]]
             for a, b in _skeleton_edges(skeleton or [], len(names), zero_based)]
    return _clean_edges(pairs, names)


def edges_from_coco_category(category: dict) -> list[list[str]]:
    """Exact skeleton graph of a parsed COCO category (0-based ``skeleton``).

    ``parse_coco_detailed`` already remapped the category's ``skeleton`` through
    the placeholder filter, so the indices match ``names`` exactly (acceptance
    bullet 7).
    """
    if not isinstance(category, dict):
        return []
    names = normalize_names(category.get("names") or [])
    return _edges_from_skeleton(names, category.get("skeleton") or [],
                                zero_based=True)


def edges_from_yolo(meta: dict) -> list[list[str]]:
    """Exact skeleton graph of a parsed YOLO ``data.yaml`` / schema JSON."""
    if not isinstance(meta, dict):
        return []
    names = normalize_names(meta.get("names") or [])
    return _edges_from_skeleton(names, meta.get("skeleton") or [])


def stored_schema_doc(db, project_id: int) -> dict | None:
    """The parsed custom row, or ``None`` when the project has no schema row."""
    row = (db.query(ProjectKeypointSchema)
             .filter(ProjectKeypointSchema.project_id == project_id).first())
    if row is None or not row.schema_json:
        return None
    return parse_schema_doc(row.schema_json)


# ---------------------------------------------------------------------------
# Explicit canonical names (ADR-0025)
# ---------------------------------------------------------------------------
def canonical_overrides(schema_list: Iterable[Any]) -> tuple[dict[str, str], int]:
    """``({point name: canonical}, dropped)`` from a schema point list.

    A point may carry ``"canonical": "<name>"`` (ADR-0025). Only a non-empty
    string that resolves into :data:`services.keypoint_aliases.CANONICAL_NAMES`
    becomes an override; any other present value is counted as dropped, because
    the behavior rules must never receive an arbitrary string. An empty string
    means "no override" and is not a drop.
    """
    overrides: dict[str, str] = {}
    dropped = 0
    for item in schema_list or []:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "").strip()
        if not name or "canonical" not in item:
            continue
        raw = item.get("canonical")
        if raw is None:
            continue
        if not isinstance(raw, str):
            dropped += 1
            continue
        if not raw.strip():
            continue
        resolved = resolve_canonical_name(raw)
        if resolved is None:
            dropped += 1
            continue
        overrides[name] = resolved
    return overrides, dropped


#: ``{project id: (monotonic timestamp, map)}`` — the same ``(timestamp, map)``
#: shape and the same 60 s horizon as ``behavior_service._get_thresholds_cached``.
_CANONICAL_CACHE: dict[int, tuple[float, dict[str, str]]] = {}
_CANONICAL_CACHE_LOCK = threading.Lock()

#: A schema row written by another worker process (``uvicorn --workers N``)
#: must become visible without a restart; invalidation alone cannot cross a
#: process boundary, so the entry expires. ``monotonic`` so a wall-clock jump
#: can neither pin a stale map nor expire a fresh one.
_CANONICAL_CACHE_TTL = 60.0


def canonical_overrides_cached(db, project_id) -> dict[str, str]:
    """The project's override map, memoised per project for :data:`_CANONICAL_CACHE_TTL`.

    ``db=None`` or ``project_id=None`` returns ``{}`` without a query and
    without opening a session: the behavior path may run without one and must
    never open it implicitly. The PUT/DELETE schema endpoints and
    :func:`ensure_project_schema` invalidate the entry after they write, so a
    saved mapping is visible immediately in this process. The TTL bounds the case
    invalidation cannot reach: another worker process keeps its own map, and an
    entry refilled between ``ensure_project_schema``'s ``flush`` and the
    import's later ``commit`` is cleared by that commit (``zip_import_service``)
    or expires within the TTL.
    """
    if db is None or project_id is None:
        return {}
    try:
        pid = int(project_id)
    except (TypeError, ValueError):
        return {}
    now = time.monotonic()
    with _CANONICAL_CACHE_LOCK:
        hit = _CANONICAL_CACHE.get(pid)
        if hit is not None and (now - hit[0]) < _CANONICAL_CACHE_TTL:
            return dict(hit[1])
    doc = stored_schema_doc(db, pid)
    overrides, dropped = canonical_overrides(doc["schema_list"] if doc else [])
    if dropped:
        log.warning("keypoint schema: project #%s has %d canonical value(s) "
                    "outside the vocabulary, ignored", pid, dropped)
    with _CANONICAL_CACHE_LOCK:
        _CANONICAL_CACHE[pid] = (now, overrides)
    return dict(overrides)


def invalidate_canonical_cache(project_id=None) -> None:
    """Drop one project's override map, or the whole cache when ``None``.

    Only the calling process is cleared; the :data:`_CANONICAL_CACHE_TTL`
    horizon covers the other workers.
    """
    with _CANONICAL_CACHE_LOCK:
        if project_id is None:
            _CANONICAL_CACHE.clear()
            return
        try:
            pid = int(project_id)
        except (TypeError, ValueError):
            return
        _CANONICAL_CACHE.pop(pid, None)


def current_schema_dicts(db, project_id: int) -> list[dict]:
    """The schema in effect now, **normalised**, for the decisions that compare it.

    The 4-tuple view of :func:`config.get_keypoint_schema_for_project`:
    ``label_ru``/``label_en`` fall back to the name and ``parent`` to ``None``.
    That is what the import path's "is this the same schema" check
    (:func:`_same_schema` inside :func:`ensure_project_schema`) and
    :func:`schema_diff` are defined against, and it must stay that way: the
    editor stores ``parent: ""`` for a root and ``label_ru: ""`` for a renamed
    point (``js/main.js``), while a dataset schema carries ``None`` and the name,
    so a raw comparison would call the same schema different and turn a silent
    no-op import into a rewrite.

    A caller that needs the point fields as stored — ``canonical`` since
    ADR-0025, and whatever comes next — must use :func:`schema_dicts_for_backup`
    instead; this view deliberately drops them.
    """
    schema = get_keypoint_schema_for_project(db, project_id)
    return [{"name": row[0], "label_ru": row[1],
             "label_en": row[2], "parent": row[3]} for row in schema]


def schema_dicts_for_backup(db, project_id: int) -> list[dict]:
    """The schema in effect as **stored**, for a backup payload.

    The stored document's point dicts verbatim (``stored_schema_doc``), so a
    safety copy written by :func:`backup_schema` keeps every field the row
    carries — ``canonical`` (ADR-0025) included — and the §7.5 restore can hand
    it back. Fields absent from the row stay absent: the caller sees the
    document, not a normalised copy.

    No row, an empty row, or a row that does not parse to a non-empty list gives
    the default 17 in the normalised shape: the default has no stored document
    to read, and :func:`backup_schema` never backs it up anyway.

    This is a *different* view from :func:`current_schema_dicts` on purpose; see
    its docstring for why the decision path must not use this one.
    """
    doc = stored_schema_doc(db, project_id)
    if doc is not None and doc["schema_list"]:
        return doc["schema_list"]
    return current_schema_dicts(db, project_id)


def _is_default_schema(schema: Iterable[dict]) -> bool:
    """Is this the default 17, whichever way it was written down?

    ``parent`` is compared the way :func:`config.get_keypoint_schema_for_project`
    normalises it (``""`` and ``None`` are both "root"): a row saved from the
    editor carries ``parent: ""``, and backing that copy up would create a
    history entry for a schema the ``DELETE`` endpoint already restores.
    """
    pairs = [(item.get("name"), item.get("parent") or None)
             for item in schema or []]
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


#: The orphan list in the cleanup response is a summary: ``count`` is the truth
#: and 100 rows is far more than a settings panel can show.
ORPHAN_NAMES_LIMIT = 100

#: One ``DELETE`` statement per this many keypoint ids: under the 999-parameter
#: limit SQLite enforces, and short enough that no statement is long-held.
ORPHAN_DELETE_BATCH = 500


def _orphan_filter(query, project_id: int, valid_names: Iterable[str]):
    """Scope ``query`` to the project's live keypoints outside the schema.

    This is the single definition of "orphan" (ADR-0022 §4, D6): the joins of
    :func:`keypoint_counts_by_name` plus ``name NOT IN (live schema names)``.
    ``query`` must select from ``Keypoint`` (or from columns of it); the joins
    are added here so the count, the breakdown and the delete can never disagree.

    An empty ``valid_names`` means the project has no point in effect at all, so
    every row matches; a caller that deletes must refuse that case first. The
    ``IN`` list is the schema, bounded by :data:`MAX_POINTS_PER_CATEGORY`; it is
    never built from the table. Trashed images are excluded, same filter as
    :func:`keypoint_counts_by_name`.
    """
    query = (query.join(Annotation, Annotation.id == Keypoint.annotation_id)
                  .join(ImageModel, ImageModel.id == Annotation.image_id)
                  .filter(ImageModel.project_id == project_id,
                          ImageModel.is_deleted.is_(False)))
    names = {str(name) for name in (valid_names or []) if str(name or "").strip()}
    if names:
        query = query.filter(~Keypoint.name.in_(names))
    return query


def count_orphan_keypoints(db, project_id: int, valid_names: Iterable[str]) -> int:
    """How many ``Keypoint`` rows fall outside ``valid_names`` (the live schema).

    A row whose name is absent from the schema in effect is invisible to the
    UI, training and export, but its data is intact (ADR-0022 §4, D6). The
    import response reports this number so a ``replace`` that hides points says
    so instead of staying silent, and the cleanup endpoint of §7.4 reports and
    then deletes exactly what this function counts.

    An empty ``valid_names`` means the project has no point in effect at all, so
    every row counts. Trashed images are excluded, same filter as
    :func:`keypoint_counts_by_name`.
    """
    query = _orphan_filter(db.query(func.count(Keypoint.id)),
                           project_id, valid_names)
    return int(query.scalar() or 0)


def _orphan_name_totals(db, project_id: int, valid_names: Iterable[str],
                        limit: int | None = None) -> list[tuple[Any, int]]:
    """``[(name, count)]`` for the orphan groups: biggest first, then name.

    One aggregate statement over :func:`_orphan_filter`, and the single read
    every derived value is built from. :func:`orphan_breakdown` sums these rows
    for ``count``, slices them for ``names`` and hashes them for ``fingerprint``,
    so the three can never describe different result sets — a second statement
    can see a row committed in between (reproduced: the preview printed 30 001
    while its digest covered 30 002, and the delete that matched the digest
    removed the late row too).

    ``limit`` is applied in SQL for a summary list; a caller that needs the whole
    set (the digest, the total) passes none.
    """
    total = func.count(Keypoint.id)
    query = (_orphan_filter(db.query(Keypoint.name, total), project_id, valid_names)
             .group_by(Keypoint.name)
             .order_by(total.desc(), Keypoint.name))
    if limit is not None:
        query = query.limit(int(limit))
    return [(name, int(count or 0)) for name, count in query.all()]


def _fingerprint_of_totals(rows) -> str:
    """SHA-256 of a ``(name, count)`` set; the digest input, in one place.

    Each group is encoded as the JSON array ``[name, count]`` and the lines are
    sorted before hashing, so two equal sets always produce the same hex digest
    and any change of a name, a count or the set itself produces a different one.
    Both the preview and the delete hash the rows they were handed — neither
    re-derives the encoding — so the two digests can never drift.
    """
    pairs = sorted(
        json.dumps([None if name is None else str(name), int(count or 0)],
                   ensure_ascii=False, separators=(",", ":"))
        for name, count in rows)
    return hashlib.sha256("\n".join(pairs).encode("utf-8")).hexdigest()


def orphan_name_counts(db, project_id: int, valid_names: Iterable[str],
                       limit: int = ORPHAN_NAMES_LIMIT) -> list[dict]:
    """``[{"name", "count"}]`` for the orphans: biggest group first, then name.

    One aggregate statement; ``limit`` keeps the response a summary (a hostile
    or broken project cannot make it unbounded) and is applied to the groups
    before a nameless group is dropped, so the list stays the first ``limit``
    rows of the order. The response's ``count`` is the truth, and
    :func:`orphan_breakdown` sums exactly these rows for it.
    """
    return [{"name": str(name), "count": count}
            for name, count in _orphan_name_totals(db, project_id, valid_names,
                                                   limit=limit) if name]


def orphan_fingerprint(db, project_id: int, valid_names: Iterable[str]) -> str:
    """A stable SHA-256 fingerprint of the orphan rows' ``(name, count)`` set.

    The preview (``GET``) and the confirmed delete must agree on *which* rows
    the owner saw, not only on how many. A schema save that swaps the orphan set
    while keeping the cardinality (reproduced: ``old_tail`` -> ``tail_root``,
    both times 1) passes a count guard and deletes a group the dialog never
    named; this digest binds the confirmation to the set instead.

    One aggregate statement over the same :func:`_orphan_filter` predicate, then
    :func:`_fingerprint_of_totals`. Every group is hashed, not only the
    :data:`ORPHAN_NAMES_LIMIT` the response lists: the human summary may be
    capped, the contract behind a delete may not.

    The caller passes the keep-set snapshot it will delete against, so the hash
    describes exactly that call's orphans. Both the preview and the delete call
    this helper — neither re-derives the digest — so they can never drift.
    """
    return _fingerprint_of_totals(
        _orphan_name_totals(db, project_id, valid_names))


def current_schema_names(db, project_id: int) -> list[str]:
    """The point names in effect now, in schema order (custom row or default)."""
    return [point["name"] for point in current_schema_dicts(db, project_id)
            if point["name"]]


class SchemaUnreadableError(ValueError):
    """A stored schema row exists but does not describe a usable schema.

    Deliberately distinct from "no row": a project without a row is a normal
    state and the default 17 applies, but a row the parser cannot read must
    never silently become the default for a destructive caller — that would
    turn "the row is damaged" into "every custom point is an orphan".
    """


class SchemaChangedError(ValueError):
    """The orphan set no longer matches what the owner confirmed.

    The preview (``GET``) and the confirmed delete are two requests; a schema
    save committed between them changes which rows are orphans. The owner
    confirmed a set, so deleting a different set is not what was agreed to
    (reproduced: confirmed 1, deleted 5 — and confirmed ``old_tail``, deleted
    ``tail_root`` with the count unchanged). Raised **before** the first
    ``DELETE`` statement, so nothing is removed; ``count`` is the count of the
    snapshot this call would delete, and ``expected`` is the count the caller
    sent, or ``None`` when it confirmed with a fingerprint only. Both directions
    are refused: more orphans (a reset or a removed name) and fewer (a re-admitted
    name) than the confirmed set.

    A :class:`ValueError` like :class:`SchemaUnreadableError`, so a caller that
    only knows "this delete refuses" still fails closed — nothing is deleted on
    any of these paths.
    """

    def __init__(self, expected: int | None, count: int):
        super().__init__("schema_changed")
        self.expected = None if expected is None else int(expected)
        self.count = int(count)


def schema_names_for_delete(db, project_id: int) -> list[str]:
    """The live point names for a delete, read from the stored document itself.

    :func:`config.get_keypoint_schema_for_project` catches every error and
    answers with the default 17. That is right for a read (the app must stay
    usable with a damaged row) and wrong for a delete, so this reader walks the
    column directly:

    * no row, or an empty value -> the default 17 (no choice was ever made, so
      the fallback is the schema in effect);
    * a row that exists but does not parse to a non-empty ``schema_list`` ->
      :class:`SchemaUnreadableError`, and nothing is deleted.
    """
    row = (db.query(ProjectKeypointSchema)
             .filter(ProjectKeypointSchema.project_id == project_id).first())
    if row is None or not str(row.schema_json or "").strip():
        return [str(point[0]) for point in KEYPOINT_SCHEMA if point[0]]
    doc = parse_schema_doc(row.schema_json)
    names = [str(point["name"]) for point in doc["schema_list"] if point["name"]]
    if not names:
        raise SchemaUnreadableError("schema_unreadable")
    return names


def orphan_breakdown(db, project_id: int) -> dict:
    """``{"count", "names", "fingerprint"}`` for the project.

    The read half of the explicit cleanup (§7.4): it changes nothing, so the
    settings panel can show the number before the owner confirms a delete.

    It uses the same reader as the delete (:func:`schema_names_for_delete`), not
    the default-17 fallback of :func:`current_schema_names`. A damaged row then
    makes the preview refuse exactly like the delete does, instead of showing a
    count the delete will answer with a 400. Raises
    :class:`SchemaUnreadableError` for such a row.

    ``fingerprint`` is :func:`orphan_fingerprint` of this snapshot: the panel
    sends it back with the confirmed ``DELETE`` so the guard is bound to the set
    of rows it named, not only to their number.

    ``count``, ``names`` and ``fingerprint`` all come from **one** aggregate
    read of the ``(name, count)`` groups. They used to be three statements, so a
    keypoint committed in between made the dialog print one number while its
    digest covered a larger set, and the ``DELETE`` that matched the digest
    removed the late rows too (reproduced: 30 001 vs 30 002). One read makes the
    three describe the same rows by construction.
    """
    valid_names = schema_names_for_delete(db, project_id)
    totals = _orphan_name_totals(db, project_id, valid_names)
    return {"count": sum(count for _name, count in totals),
            "names": [{"name": str(name), "count": count}
                      for name, count in totals[:ORPHAN_NAMES_LIMIT] if name],
            "fingerprint": _fingerprint_of_totals(totals)}


def delete_orphan_keypoints(db, project_id: int,
                            expected_count: int | None = None,
                            expected_fingerprint: str | None = None) -> dict:
    """Delete exactly the rows :func:`count_orphan_keypoints` counts; commit once.

    ``Keypoint`` rows only: no annotation, image, file or schema is touched, and
    a trashed image keeps its rows (they are recoverable data). Ids are read 500
    at a time by keyset (``id > last_id``) and deleted per batch, so neither the
    ``IN`` list nor the memory grows with the project; one :meth:`commit` closes
    the whole delete. The predicate is :func:`_orphan_filter`, never a second
    transcription of "orphan". ``deleted`` is the sum of the statements' own row
    counts, so two racing cleanups cannot over-report.

    The keep-set is **one snapshot** of the live schema, taken once at the start
    of the request (after the unreadable-row guard). It is never refreshed and
    never narrowed: every batch filters against that same snapshot. The
    invariant this buys is that a concurrent schema change can only make the
    run *under*-delete, never *over*-delete — a schema reset or a name removal
    that lands mid-request cannot widen the set of rows the owner confirmed, so
    rows that were inside the schema at confirmation time survive. The price is
    the mirror case: a name a concurrent ``PUT`` re-admits after this snapshot
    is still removed by this run (the schema save succeeds, the rows above it
    are already gone). That residual is the owner's accepted trade-off; a later
    cleanup run after a re-admission would delete nothing extra, and the next
    import/re-label restores the points. The per-process ``_schema_lock`` is
    deliberately not held here: the ``PUT`` route does not take it, and holding
    it across this write transaction would invert the import path's lock order.

    ``expected_fingerprint`` is the :func:`orphan_fingerprint` the preview showed
    and the owner confirmed; ``expected_count`` is the number that dialog printed
    and is kept for one release so an older client is not refused. **The
    fingerprint decides when both are sent**: it covers every ``(name, count)``
    group, so a schema save that swaps the orphan set while keeping the count
    ("old_tail" -> "tail_root", 1 both times) still changes the digest and is
    refused. A count-only request behaves as it did before this release (count
    comparison, no set binding); the router documents that. Whichever value is
    sent, the guard is evaluated against **this** snapshot once, before the first
    statement, and costs one aggregate query: a mismatch — including one a
    concurrent schema save produced — raises :class:`SchemaChangedError` and
    deletes nothing, never a second schema read. No lock is taken between that
    check and the statements (the snapshot's names already fix the set), so a
    concurrent writer inserting a *new* keypoint whose name this snapshot already
    treats as an orphan is still removed without having been counted; that window
    predates the guard and the guard does not widen it.

    Returns ``{"deleted", "names", "remaining"}``; ``names`` is the breakdown
    taken before the delete, so a caller can show what went. Raises
    :class:`ValueError` when the project has no point in effect: an empty schema
    must never turn "every row is an orphan" into a table wipe. Raises
    :class:`SchemaUnreadableError` when the stored row cannot be parsed: a
    damaged document must never be read as the default 17, because that would
    delete every custom point. This function never runs on its own — only the
    explicit, confirmed ``DELETE`` route reaches it.
    """
    valid_names = schema_names_for_delete(db, project_id)
    if not valid_names:
        raise ValueError("schema_empty")
    keep = frozenset(valid_names)
    if expected_fingerprint is not None:
        # The set the preview named, against this snapshot, before any row is
        # touched. It decides even when a count came along: the digest covers
        # every (name, count) group, so it is the stricter of the two promises.
        fingerprint = orphan_fingerprint(db, project_id, keep)
        if expected_fingerprint != fingerprint:
            total = count_orphan_keypoints(db, project_id, keep)
            log.warning("keypoint schema: project #%s confirmed orphan set %s "
                        "but the snapshot is %s (%d row(s)); nothing deleted",
                        project_id, expected_fingerprint, fingerprint, total)
            raise SchemaChangedError(expected_count, total)
    elif expected_count is not None:
        # Count-only compatibility path (one release): the promise is the
        # number, so a set swap with the same cardinality is not detected here.
        total = count_orphan_keypoints(db, project_id, keep)
        if int(expected_count) != total:
            log.warning("keypoint schema: project #%s confirmed %d orphan(s) "
                        "but the snapshot holds %d; nothing deleted",
                        project_id, int(expected_count), total)
            raise SchemaChangedError(int(expected_count), total)
    names = orphan_name_counts(db, project_id, keep)
    deleted = 0
    last_id = 0
    while True:
        rows = (_orphan_filter(db.query(Keypoint.id), project_id, keep)
                .filter(Keypoint.id > last_id)
                .order_by(Keypoint.id)
                .limit(ORPHAN_DELETE_BATCH).all())
        batch = [int(row[0]) for row in rows]
        if not batch:
            break
        removed = (db.query(Keypoint)
                     .filter(Keypoint.id.in_(batch))
                     .delete(synchronize_session=False))
        deleted += int(removed or 0)
        last_id = batch[-1]
    remaining = count_orphan_keypoints(db, project_id, keep)
    db.commit()
    log.info("keypoint schema: project #%s deleted %d orphan keypoint(s), "
             "%d remaining", project_id, deleted, remaining)
    return {"deleted": deleted, "names": names, "remaining": remaining}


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
#: Names ``backup_schema`` tries inside one second before it gives up: the plain
#: ``..._<stamp>.json`` and then ``..._<stamp>_001.json`` ... ``_999``. A second
#: write in the same second must not destroy the first (§7.5 makes the backups a
#: list users restore from); a save never fails because a backup could not be
#: named, so the last resort is a warning and no file.
SCHEMA_BACKUP_NAME_ATTEMPTS = 1000


def _project_identity(project_created_at) -> str | None:
    """The project row's creation instant as the backup payload stores it.

    ``Project.created_at`` is the identity that survives an id reuse: SQLite (and
    an unpinned MySQL) hands ``max(id) + 1`` to the next project, so the id alone
    cannot tell the new holder of an id from the deleted one, while a new row
    always gets a new ``created_at``. ``None`` (a row without the column) means
    "no identity", and then nothing is stamped and nothing is compared.
    """
    if project_created_at is None:
        return None
    if isinstance(project_created_at, str):
        return project_created_at.strip() or None
    isoformat = getattr(project_created_at, "isoformat", None)
    if not callable(isoformat):
        return None
    try:
        return isoformat() or None
    except (TypeError, ValueError):  # pragma: no cover - a broken row value
        return None


def project_row_created_at(db, project_id) -> Any:
    """The project row's ``created_at``: the identity a backup is stamped with.

    Read from the row (never from the request) so the write side and the read
    side see the same value; ``None`` for a missing row or a row without the
    column, which means "no identity" and leaves the stamp out.
    """
    row = (db.query(Project.created_at)
             .filter(Project.id == project_id).first())
    return row[0] if row is not None else None


def backup_schema(project_id: int, schema_dicts: list[dict],
                  reason: str = "replace",
                  edges: Iterable[Any] | None = None,
                  project_created_at=None) -> str | None:
    """Write the current custom schema to ``BACKUP_DIR``; ``None`` when pointless.

    A schema equal to the default 17 is not backed up: nothing custom is lost
    and ``DELETE /api/projects/{id}/keypoint_schema`` restores it. The dataset
    graph travels with the points so a ``replace`` does not silently drop it, and
    every point field the caller holds (``canonical`` since ADR-0025) travels
    with them unchanged — pass :func:`schema_dicts_for_backup` for that, not the
    normalised :func:`current_schema_dicts`.

    ``project_created_at`` is the project row's ``created_at``. When it is given
    the payload carries it as ``project_created_at``, and the history only
    accepts the file for a row with the same instant (see
    :func:`_read_backup_entry`): a backup of a hard-deleted project must not
    become the history of the next project that receives its id. Omitted, the
    payload is what earlier phases wrote — a file with no identity, which the
    history does not list and a restore refuses (fail-closed; every caller in
    this app passes the row's ``created_at``).

    The name is ``keypoint_schema_project_<pid>_<UTC stamp to the second>.json``.
    A second write inside that second must not overwrite the first, so it takes
    the first free ``_001``, ``_002``, ... suffix, created exclusively
    (``"x"``) so two threads cannot choose the same name. The suffix sorts after
    the plain name and is zero-padded, so "newest first" by file name still
    holds; the listing's pattern accepts it. After
    :data:`SCHEMA_BACKUP_NAME_ATTEMPTS` the write is abandoned and logged; the
    caller's save proceeds.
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
    payload = {"schema": schema, "replaced_at": utcnow().isoformat(),
               "reason": str(reason or "replace")[:64]}
    identity = _project_identity(project_created_at)
    if identity is not None:
        payload["project_created_at"] = identity
    backed_up_edges = merge_edges_by_name(edges or [], schema)
    if backed_up_edges:
        payload["edges"] = backed_up_edges
    try:
        os.makedirs(BACKUP_DIR, exist_ok=True)
    except OSError:
        log.warning("keypoint schema backup for project #%s failed", pid)
        return None
    text = json.dumps(payload, ensure_ascii=False, indent=2)
    for attempt in range(SCHEMA_BACKUP_NAME_ATTEMPTS):
        suffix = "" if attempt == 0 else f"_{attempt:03d}"
        path = os.path.join(
            BACKUP_DIR, f"keypoint_schema_project_{pid}_{stamp}{suffix}.json")
        try:
            with open(path, "x", encoding="utf-8") as handle:
                handle.write(text)
        except FileExistsError:
            continue
        except OSError:
            log.warning("keypoint schema backup for project #%s failed", pid)
            return None
        return path
    log.warning("keypoint schema backup for project #%s: every name in the "
                "second is taken", pid)
    return None


# ---------------------------------------------------------------------------
# The schema history: the backups ``backup_schema`` wrote (plan §7.5)
# ---------------------------------------------------------------------------
#: ``GET .../keypoint_schema/history`` carries at most this many entries: a
#: settings panel cannot show more, and the cap bounds the files one request
#: opens and parses.
SCHEMA_BACKUP_LIST_LIMIT = 50

#: Files parsed per request while collecting the newest
#: :data:`SCHEMA_BACKUP_LIST_LIMIT` readable entries. A cluster of damaged files
#: must not hide every older backup behind it, and a directory full of them must
#: not turn one ``GET`` into unbounded work.
SCHEMA_BACKUP_SCAN_LIMIT = 200

#: Largest file the listing parses. ``backup_schema`` writes at most
#: :data:`MAX_POINTS_PER_CATEGORY` points; a file far bigger than that was not
#: written by this app, and reading it would make the request's work depend on
#: an arbitrary file on disk.
SCHEMA_BACKUP_MAX_BYTES = 4 * 1024 * 1024

#: Total bytes of payload one request reads. The per-file cap alone would let a
#: project with 50 near-4 MiB backups make one ``GET`` read ~200 MiB (and
#: :data:`SCHEMA_BACKUP_SCAN_LIMIT` 200 files ~800 MiB), so the scan stops once
#: the next file would pass this budget. A file that fails to parse is counted
#: like a readable one — the budget bounds the reading, not the output — and a
#: file that would cross the budget is read and dropped, so the real ceiling is
#: this plus one :data:`SCHEMA_BACKUP_MAX_BYTES` file.
SCHEMA_BACKUP_TOTAL_BYTES = 16 * 1024 * 1024


class SchemaBackupInvalidError(ValueError):
    """A ``restore_file`` that names no usable backup of this project.

    The route answers ``400 error.schemaHistoryInvalid`` and nothing is written.
    It covers every refusal the same way on purpose: an unknown name, another
    project's name, a traversing name, a damaged file. A caller cannot learn
    from the answer which of those it sent.
    """


def _backup_name_pattern(project_id: int) -> "re.Pattern[str]":
    r"""The names :func:`backup_schema` writes for ``project_id``.

    Either ``keypoint_schema_project_<pid>_<stamp>.json`` or, when an earlier
    write took that name inside the same second,
    ``keypoint_schema_project_<pid>_<stamp>_<001..999>.json``. The project id is
    part of the pattern, so ``project 3`` never matches
    ``keypoint_schema_project_30_...json``: the digit that follows ``3_`` is not
    ``_`` and the whole-name match fails. The timestamp is captured for
    ``saved_at``; the counter is only a disambiguator and does not affect it.
    """
    return re.compile(
        r"^keypoint_schema_project_%d_(\d{8}T\d{6}Z)(?:_\d{3})?\.json$"
        % int(project_id))


def _saved_at_from_stamp(stamp: str) -> str | None:
    """``20261202T101010Z`` -> ``2026-12-02T10:10:10+00:00``; ``None`` if invalid.

    The name carries the write time at one-second resolution and is what the
    listing sorts by, so it is the one source of ``saved_at``; the payload's
    ``replaced_at`` is a courtesy copy the app's own reader does not need.
    """
    try:
        moment = datetime.strptime(stamp, "%Y%m%dT%H%M%SZ")
    except ValueError:
        return None
    return moment.replace(tzinfo=timezone.utc).isoformat()


def _inside_backup_dir(path: str) -> bool:
    """Is ``path`` a regular file inside ``BACKUP_DIR``, with no link followed?

    ``BACKUP_DIR`` is a shared store and its contents are not trusted: a link
    planted there (symbolic, or a Windows junction — ``realpath`` resolves both)
    would turn the listing and the restore into a reader of any JSON file on the
    host. Anything that is a link, or whose ``realpath`` leaves the directory, is
    not a backup; this mirrors the sibling check in ``routers/backup.py:76``. A
    hard link cannot be told apart from a regular file and is not detected — an
    actor who can write ``BACKUP_DIR`` already owns this store.
    """
    if os.path.islink(path):
        return False
    root = os.path.normcase(os.path.realpath(BACKUP_DIR))
    real = os.path.normcase(os.path.realpath(path))
    return real != root and real.startswith(root + os.sep)


def _read_backup_entry(path: str, name: str, pattern: "re.Pattern[str]",
                       project_identity: str | None = None,
                       ) -> tuple[dict | None, int]:
    """One history entry from a file, plus the bytes it took to read it.

    Only names :func:`_backup_name_pattern` accepted reach this function, so the
    project id in the name has already proved the file belongs to the project.
    Every failure (a link, a path outside ``BACKUP_DIR``, not a regular file,
    oversized, OS error, invalid UTF-8, invalid JSON, a document with no point,
    a document stamped for another project) is ``(None, size)``: a damaged or
    foreign file is skipped, never a 500, and the listing only advertises
    documents the restore would accept. ``size`` is what the file cost, so
    :func:`_scan_schema_backups` can stop at
    :data:`SCHEMA_BACKUP_TOTAL_BYTES`; it is ``0`` when nothing was read.

    ``project_identity`` is the current row's ``created_at`` (see
    :func:`_project_identity`). A payload that carries ``project_created_at``
    and a different value belongs to a deleted project whose id was reused and
    is hidden here, which is also what makes the restore refuse it. A payload
    *without* the key is a file written before the identity existed (a legacy
    file from a build that predates §7.5): it cannot prove which project it
    belongs to, so it is hidden here too and the restore refuses it. It is
    never deleted — it stays in ``BACKUP_DIR``, unread by this app.
    """
    match = pattern.match(name)
    if match is None:  # pragma: no cover - the caller filters first
        return None, 0
    saved_at = _saved_at_from_stamp(match.group(1))
    if saved_at is None:
        return None, 0
    if not _inside_backup_dir(path):
        log.warning("keypoint schema history: %s is a link or outside "
                    "BACKUP_DIR, ignored", name)
        return None, 0
    size = 0
    try:
        info = os.stat(path)
        size = int(info.st_size)
        if not stat.S_ISREG(info.st_mode) or size > SCHEMA_BACKUP_MAX_BYTES:
            return None, size
        with open(path, "r", encoding="utf-8") as handle:
            payload = json.load(handle)
    except (OSError, ValueError, RecursionError):
        return None, size
    if not isinstance(payload, dict):
        return None, size
    if "project_created_at" not in payload:
        # A legacy file (or one written for a row without ``created_at``): no
        # identity, so no project can claim it. It is not this project's history
        # and naming it in a restore must not reach it either. Kept on disk.
        log.info("keypoint schema history: %s carries no project identity, "
                 "ignored", name)
        return None, size
    if (project_identity is not None
            and payload.get("project_created_at") != project_identity):
        log.info("keypoint schema history: %s was written by another project "
                 "row, ignored", name)
        return None, size
    doc = parse_schema_doc({"schema_list": payload.get("schema"),
                            "edges": payload.get("edges")})
    if not doc["schema_list"]:
        return None, size
    reason = payload.get("reason")
    return {"file": name, "saved_at": saved_at,
            "reason": reason.strip()[:64] if isinstance(reason, str) else "",
            "points": len(doc["schema_list"]),
            "edges": doc["edges"],
            "schema": doc["schema_list"]}, size


def _scan_schema_backups(project_id, project_created_at=None) -> list[dict]:
    """The project's usable backups, newest first; the shared scan of §7.5.

    ``BACKUP_DIR`` is the store, so this never looks anywhere else and never
    joins a request value to a directory: the names come from the directory
    itself and are filtered by the project's own pattern before anything is
    opened or stat'ed. The stamp is lexicographic, so the newest file is the
    largest name; :func:`heapq.nlargest` takes the newest
    :data:`SCHEMA_BACKUP_SCAN_LIMIT` without sorting the whole directory.

    ``project_created_at`` is the current row's ``created_at``: only a file
    stamped with exactly that value is this project's history. A file stamped
    for another project row is skipped (see :func:`_read_backup_entry`), so a
    hard-deleted project's history cannot be read by the next holder of its id,
    and a file with no stamp at all — a legacy file written before the identity
    existed — is skipped as well: it cannot prove which project it belongs to.
    Such files are left in ``BACKUP_DIR`` untouched; this function only reads.

    Work is bounded twice: at most :data:`SCHEMA_BACKUP_SCAN_LIMIT` candidate
    names, and at most :data:`SCHEMA_BACKUP_TOTAL_BYTES` of payloads read — the
    scan stops before it would pass that budget, and a file that fails to parse
    costs its size like any other (the file that would cross the budget is read
    and dropped, so the ceiling is the budget plus one
    :data:`SCHEMA_BACKUP_MAX_BYTES` file).

    Entries carry ``schema`` (the cleaned point list) as well as the response
    fields, because :func:`read_schema_backup` returns the same dict the listing
    built — one scan, one definition of "a usable backup of this project".
    """
    try:
        pid = int(project_id)
    except (TypeError, ValueError):
        return []
    pattern = _backup_name_pattern(pid)
    identity = _project_identity(project_created_at)
    candidates: list[tuple[str, str]] = []
    try:
        with os.scandir(BACKUP_DIR) as scan:
            for entry in scan:
                if pattern.match(entry.name):
                    candidates.append((entry.name, entry.path))
    except OSError:
        return []
    backups: list[dict] = []
    parsed_bytes = 0
    for name, path in heapq.nlargest(SCHEMA_BACKUP_SCAN_LIMIT, candidates):
        item, size = _read_backup_entry(path, name, pattern, identity)
        # Every file that was opened counts toward the budget, including one that
        # failed to parse: otherwise a directory of damaged files is unbounded
        # work, which is exactly what the budget exists to prevent.
        if parsed_bytes + size > SCHEMA_BACKUP_TOTAL_BYTES:
            log.info("keypoint schema history: project #%s reached the %d-byte "
                     "scan budget, older backups are not listed", pid,
                     SCHEMA_BACKUP_TOTAL_BYTES)
            break
        parsed_bytes += size
        if item is None:
            continue
        backups.append(item)
        if len(backups) >= SCHEMA_BACKUP_LIST_LIMIT:
            break
    return backups


def list_schema_backups(project_id, project_created_at=None) -> list[dict]:
    """``[{"file", "saved_at", "reason", "points", "edges"}]``, newest first.

    The read half of the history (§7.5): a project lists the schemas it replaced,
    so a settings panel can offer them back. Only backups **stamped for this
    project row** are listed — see :func:`_scan_schema_backups`; a legacy file
    without ``project_created_at`` is retained on disk but never exposed, because
    it cannot prove which project it belongs to. At most
    :data:`SCHEMA_BACKUP_LIST_LIMIT` entries, at most
    :data:`SCHEMA_BACKUP_TOTAL_BYTES` of payload read per call; a damaged,
    linked or foreign file is skipped. ``project_created_at`` is the current
    project row's ``created_at`` — a backup written for another row is not this
    project's history. ``edges`` are the pairs the backup held once filtered to
    the points it also held, i.e. exactly what the restore would apply.
    """
    fields = ("file", "saved_at", "reason", "points", "edges")
    return [{key: item[key] for key in fields}
            for item in _scan_schema_backups(project_id, project_created_at)]


def read_schema_backup(project_id, name, project_created_at=None) -> dict:
    """The backup whose listing entry is exactly ``name``.

    The name must be a bare file name (no ``/``, no ``\\`` and no ``..``), and it
    is then matched against the project's own listing: the path that is opened
    is the one :func:`_scan_schema_backups` read from ``BACKUP_DIR``, never a
    path built from the request. A foreign project's file, a traversing name, a
    name that does not exist, a linked file, a damaged file, a file stamped for
    another project row and a legacy file without the identity stamp all raise
    :class:`SchemaBackupInvalidError`, so a request value can select a file only
    by naming one the listing already accepted for this project.

    Returns the listing entry plus ``schema``: the cleaned point list and the
    edges, i.e. exactly what a ``{"schema", "edges"}`` PUT body would carry.
    Note the ``..`` rule also rejects an honest file name that contains two dots
    in a row; no name :func:`backup_schema` writes does.
    """
    if not isinstance(name, str):
        raise SchemaBackupInvalidError("schema_backup_name")
    candidate = name.strip()
    if (not candidate or "/" in candidate or "\\" in candidate
            or ".." in candidate):
        raise SchemaBackupInvalidError("schema_backup_name")
    for item in _scan_schema_backups(project_id, project_created_at):
        if item["file"] == candidate:
            return item
    raise SchemaBackupInvalidError("schema_backup_unknown")


def _backup_payload_identity(path: str) -> str | None:
    """The ``project_created_at`` a file carries; ``None`` when it carries none.

    The purge's counterpart of :func:`_read_backup_entry`: the name proves only
    which id a file was written under, and the id is reusable, so the purge asks
    the payload too. An unreadable, oversized, non-object or unstamped file
    answers ``None`` — it cannot prove whose it is, and a file with no identity
    is part of no project's history anyway (see :func:`_read_backup_entry`).
    """
    try:
        info = os.stat(path)
        if not stat.S_ISREG(info.st_mode) or info.st_size > SCHEMA_BACKUP_MAX_BYTES:
            return None
        with open(path, "r", encoding="utf-8") as handle:
            payload = json.load(handle)
    except (OSError, ValueError, RecursionError):
        return None
    if not isinstance(payload, dict):
        return None
    return _project_identity(payload.get("project_created_at"))


def remove_schema_backups(project_ids: Iterable[Any],
                          identities: dict | None = None) -> int:
    """Delete the backups of projects that no longer exist; best effort.

    Called by ``_purge_projects`` **after** its commit — DB first, disk second,
    the ``services/trash_service.py`` discipline — so a hard-deleted project
    leaves no history behind for the next project that receives its id.

    A name is not enough. The id is reusable, and a project created in the
    instant between the purge's commit and this scan writes its own
    ``keypoint_schema_project_<the same id>_*.json``; deleting by name would take
    those files with it. ``identities`` is the purged rows' ``created_at``,
    captured before the delete, and a file is removed only when it carries no
    identity (a legacy file, which no project's history exposes) or the purged
    row's own one. A file stamped for another row is kept — it belongs to that
    row and to nobody else. The residue is the stamp's resolution: on a column
    that truncates to the second, a successor row created in the same second
    shares the purged row's identity and its files would match; the payload
    stamp cannot separate two rows that look identical.
    Without ``identities`` only unstamped files are removed — a purge that cannot
    prove a file is the deleted row's leaves it behind, and the reader hides it
    anyway; the caller that holds the rows must pass their ``created_at``.

    A failure is logged and swallowed: the rows are already gone and a leftover
    file must never turn a delete into an error. Links are left in place (the
    reader refuses them) and a missing ``BACKUP_DIR`` is not an error.
    """
    known: dict[int, str | None] = {}
    for key, value in (identities or {}).items():
        try:
            known[int(key)] = _project_identity(value)
        except (TypeError, ValueError):
            continue
    wanted = []
    for project_id in project_ids or []:
        try:
            pid = int(project_id)
        except (TypeError, ValueError):
            continue
        wanted.append((_backup_name_pattern(pid), known.get(pid)))
    if not wanted:
        return 0
    removed = 0
    try:
        with os.scandir(BACKUP_DIR) as scan:
            for entry in scan:
                # At most one pattern matches a name; every branch below decides
                # the entry and breaks out of the inner loop.
                for pattern, identity in wanted:
                    if not pattern.match(entry.name):
                        continue
                    if not entry.is_file(follow_symlinks=False):
                        break
                    stamp = _backup_payload_identity(entry.path)
                    if stamp is not None and stamp != identity:
                        log.info("keypoint schema: %s belongs to another "
                                 "project row, kept", entry.name)
                        break
                    try:
                        os.remove(entry.path)
                    except OSError:
                        log.warning(
                            "keypoint schema backup %s could not be removed",
                            entry.name)
                        break
                    removed += 1
                    break
    except OSError:
        return removed
    if removed:
        log.info("keypoint schema: removed %d backup(s) of %d purged project(s)",
                 removed, len(wanted))
    return removed


def _same_schema(current: Iterable[dict], incoming: Iterable[dict],
                 current_edges: Iterable[Any] | None = None,
                 incoming_edges: Iterable[Any] | None = None) -> bool:
    def _key(items):
        return [(item.get("name"), item.get("label_ru"),
                 item.get("label_en"), item.get("parent")) for item in items or []]

    if _key(current) != _key(incoming):
        return False
    current_names = [str(item.get("name") or "") for item in current or []]
    incoming_names = [str(item.get("name") or "") for item in incoming or []]
    current_pairs = {frozenset(pair)
                     for pair in _clean_edges(current_edges or [], current_names)}
    incoming_pairs = {frozenset(pair)
                      for pair in _clean_edges(incoming_edges or [], incoming_names)}
    return current_pairs == incoming_pairs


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
                          policy: str = "auto",
                          edges: Iterable[Any] | None = None) -> dict:
    """Decide whether the project takes the dataset schema and write it.

    Returns ``{"created", "replaced", "backup_path", "points", "diff"}``.
    ``points`` is the number of points in effect after the call, so a caller can
    report it for every policy. ``edges`` is the dataset graph; ``None`` means
    "no graph known" and stores an empty list. It is always filtered to the
    incoming point names.

    The function never commits; the import path calls it, flushes and commits
    much later (``zip_import_service``), which invalidates once more after its
    own commit. The canonical override cache is invalidated right after the
    write so a saved mapping is visible at once in this process; the 60 s TTL of
    :func:`canonical_overrides_cached` covers the other worker processes
    (ADR-0025 §3) instead of leaving a stale map until restart.
    """
    incoming = [dict(item) for item in (incoming or [])
                if isinstance(item, dict) and item.get("name")]
    incoming_edges = merge_edges_by_name(edges or [], incoming)
    current = current_schema_dicts(db, project_id)
    stored_doc = stored_schema_doc(db, project_id)
    current_edges = stored_doc["edges"] if stored_doc else []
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
    if _same_schema(current, incoming, current_edges, incoming_edges):
        return result

    payload = dump_schema_doc(incoming, incoming_edges)
    with _schema_lock(int(project_id)):
        # Re-read under the lock: a concurrent import of the same project may
        # have created or replaced the row while we were parsing the archive.
        for _attempt in range(2):
            current = current_schema_dicts(db, project_id)
            stored_doc = stored_schema_doc(db, project_id)
            current_edges = stored_doc["edges"] if stored_doc else []
            result["points"] = len(current)
            result["diff"] = schema_diff(
                current, incoming, keypoint_counts_by_name(db, project_id))
            if policy == "auto" and project_has_keypoints(db, project_id):
                log.info("keypoint schema: project #%s already has keypoints, "
                         "keeping the current schema (%d incoming points)",
                         project_id, len(incoming))
                return result
            if _same_schema(current, incoming, current_edges, incoming_edges):
                return result
            row = (db.query(ProjectKeypointSchema)
                     .filter(ProjectKeypointSchema.project_id == project_id)
                     .first())
            if row is not None:
                # The payload is the stored document, not the normalised view
                # ``current`` above: an import-written backup must keep
                # ``canonical`` (ADR-0025) and every future point field.
                result["backup_path"] = backup_schema(
                    project_id, schema_dicts_for_backup(db, project_id),
                    edges=current_edges,
                    project_created_at=project_row_created_at(db, project_id))
                row.schema_json = payload
                result["replaced"] = True
                db.flush()
                invalidate_canonical_cache(project_id)
                result["points"] = len(incoming)
                log.info("keypoint schema: project #%s replaced with %d points "
                         "(policy %s, backup %s)", project_id, result["points"],
                         policy, os.path.basename(result["backup_path"])
                         if result["backup_path"] else "none")
                return result
            if _insert_schema_row(db, project_id, payload):
                result["created"] = True
                invalidate_canonical_cache(project_id)
                result["points"] = len(incoming)
                log.info("keypoint schema: project #%s created with %d points "
                         "(policy %s, backup none)", project_id,
                         result["points"], policy)
                return result
            # Lost the race: the row appeared between the SELECT and the INSERT.
    return result
