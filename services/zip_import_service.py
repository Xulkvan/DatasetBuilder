"""services/zip_import_service.py — [PATCH:STAGE6-PART2-4.6]"""
import ast
import math
import os, json, uuid, shutil, zipfile, tempfile, time, re
import posixpath
import threading
import zlib
from collections import defaultdict
import xml.etree.ElementTree as ET
from typing import Optional
from fastapi import HTTPException
from models import Project, ImageModel, Annotation, Keypoint, ProjectKeypointSchema
from services.file_service import _split_name_ext, _detect_image_format, _open_image_safe, letterbox, sanitize_display_name, _is_simple_filename, _unique_name_mem, original_norm_to_letterbox
from services.image_service import _remove_file_safe, _queue_thumb, phash_hex, _invalidate_phash_index, _hex_to_int, _hamming_int
from services.keypoint_schema_service import (
    MAX_POINTS_PER_CATEGORY,
    count_orphan_keypoints,
    current_schema_dicts,
    edges_from_coco_category,
    edges_from_yolo,
    ensure_project_schema,
    invalidate_canonical_cache,
    keypoint_counts_by_name,
    normalize_names,
    project_has_keypoints,
    remap_skeleton_indices,
    schema_diff,
    schema_from_coco_category,
    schema_from_yolo,
    split_placeholders,
)
from logger import log_status, utcnow
from config import (
    IMAGE_EXTS, IMPORT_DIR, UPLOAD_DIR, FIXED_SIZE, LETTERBOX_FILL,
    DEFAULT_OBJECT_CLASS, PHASH_DUPLICATE_THRESHOLD, BATCH_IMPORT_CHUNK,
    get_keypoint_schema_for_project,
)
import logging
log = logging.getLogger("db")

# Self-sufficiency: `_process_dataset_zip` was moved
# here from app.py (Stage 6-7), but its helpers were not. Restoring them
# verbatim from pre-refactor app.py so behaviour is unchanged.

IMPORT_PROGRESS: dict = {}

#: ``{project_id: threading.Event()}`` — cooperative cancel for a running import.
#: ``app.py`` imports this same object (``from app import IMPORT_CANCELS`` keeps
#: working) and ``POST /api/import/cancel`` iterates it. Interpreter-global, so a
#: worker thread and the request thread see one dict (doctrine §4).
IMPORT_CANCELS: dict[int, threading.Event] = {}


def _resolve_limits() -> dict:
    """[PATCH:RECOMMENDATIONS-LIMITS-FROM-CONFIG] Read MAX_* limits from
    config module at call time.

    Tests patch `config.MAX_*` via monkeypatch; accessing `_cfg.X` inside
    the function (not at module level) ensures patched values are picked up
    on each call (unlike module-level `from config import X`, which binds
    the value at import time).
    """
    import config as _cfg
    return {
        "MAX_UPLOAD_BYTES":          _cfg.MAX_UPLOAD_BYTES,
        "MAX_EXTRACTED_FILES":       _cfg.MAX_EXTRACTED_FILES,
        "MAX_EXTRACTED_BYTES":       _cfg.MAX_EXTRACTED_BYTES,
        "MAX_EXTRACTED_MB":          _cfg.MAX_EXTRACTED_MB,
        "MAX_IMPORT_BYTES":          _cfg.MAX_IMPORT_BYTES,
        "PHASH_DUPLICATE_THRESHOLD": _cfg.PHASH_DUPLICATE_THRESHOLD,
    }


def _update_import_progress(pid, stage, done=0, total=0, msg="", error=None):
    IMPORT_PROGRESS[pid] = {
        "stage": stage, "done": done, "total": total, "msg": msg,
        "error": error, "updated_at": time.time(),
    }


def _collect_image_files(root_dir: str):
    out = []
    for root, dirs, files in os.walk(root_dir):
        for f in files:
            if _is_image_ext(f):
                out.append(os.path.join(root, f))
    return out


def _safe_extract_zip(zf: zipfile.ZipFile, target_dir: str):
    _lim = _resolve_limits()
    _max_files = _lim["MAX_EXTRACTED_FILES"]
    _max_bytes = _lim["MAX_EXTRACTED_BYTES"]
    _max_mb    = _lim["MAX_EXTRACTED_MB"]
    target_root = os.path.realpath(target_dir)
    total_extracted = 0
    file_count = 0
    for member in zf.infolist():
        name = member.filename
        if not name or name in ('.', '..'):
            continue
        if name.startswith('/') or name.startswith('\\'):
            raise HTTPException(400, {"key": "error.zipAbsolutePath", "fallback": f"Абсолютный путь в архиве: {name}", "params": {"name": name}})
        if re.match(r'^[A-Za-z]:', name):
            raise HTTPException(400, {"key": "error.zipWindowsPath", "fallback": f"Windows-абсолютный путь в архиве: {name}", "params": {"name": name}})
        if '\x00' in name:
            raise HTTPException(400, {"key": "error.zipNulByte", "fallback": "NUL в имени файла"})
        target = os.path.realpath(os.path.join(target_dir, name))
        if not (target == target_root or target.startswith(target_root + os.sep)):
            raise HTTPException(400, {"key": "error.zipDangerousPath", "fallback": f"Опасный путь в архиве: {name}", "params": {"name": name}})
        mode = (member.external_attr >> 16) & 0xFFFF
        if mode and (mode & 0xF000) in (0xA000, 0x6000, 0x2000):
            log.warning("skip non-regular file in zip: %s", name)
            continue
        # Директории не считаем как файлы/байты. is_dir() даёт True только
        # для имён с завершающим "/", но некоторые архивы пишут директорию
        # без него. Дополнительно проверяем name-суффикс и S_IFDIR
        # в external_attr (0o170000 — маска типа, 0o040000 — directory).
        if (member.is_dir()
                or name.endswith("/")
                or name.endswith("\\")
                or ((member.external_attr >> 16) & 0o170000) == 0o040000):
            os.makedirs(target, exist_ok=True)
            continue
        file_count += 1
        if file_count > _max_files:
            raise HTTPException(413, {"key": "error.zipTooManyFiles", "fallback": f"Архив содержит более {_max_files} файлов", "params": {"max_files": _max_files}})
        total_extracted += member.file_size
        if total_extracted > _max_bytes:
            raise HTTPException(413, {"key": "error.zipTooLarge", "fallback": f"Распакованный архив превышает {_max_mb} МБ", "params": {"max_mb": _max_mb}})
        if member.compress_size > 0 and member.file_size > 1024 * 1024:
            ratio = member.file_size / member.compress_size
            if ratio > 1000:
                raise HTTPException(400, f"Подозрительная компрессия (ratio={ratio:.0f}): {name}")
        os.makedirs(os.path.dirname(target), exist_ok=True)
        with zf.open(member) as src, open(target, "wb") as dst:
            shutil.copyfileobj(src, dst, length=1024 * 1024)


def _chunks(seq, n=500):
    for i in range(0, len(seq), n):
        yield seq[i:i + n]

def _is_image_ext(name: str) -> bool:
    _, ext = _split_name_ext(name)
    return ext.lower() in IMAGE_EXTS

def _basename_no_ext(name: str) -> str:
    base = os.path.basename(name or "")
    stem, _ = _split_name_ext(base)
    return stem.lower()

def _px_xywh_to_norm(x, y, w, h, iw, ih):
    if iw <= 0 or ih <= 0: return None
    return {"x": x / iw, "y": y / ih, "w": w / iw, "h": h / ih}

def _append_annotation(out: dict, key: str, x: float, y: float, w: float, h: float,
                       label: str = DEFAULT_OBJECT_CLASS, confidence: Optional[float] = None):
    if not key: return
    out[key].append({"x": max(0.0, min(1.0, float(x))), "y": max(0.0, min(1.0, float(y))),
                     "w": max(0.0, min(1.0, float(w))), "h": max(0.0, min(1.0, float(h))),
                     "label": label, "confidence": confidence})


def _remap_box_to_letterbox(box: dict, src_w: int, src_h: int) -> dict:
    """Map a parser box from its source frame into the 640x640 letterbox.

    Parsers normalise to the frame they were given (1280x720 for Mendeley), but
    the app stores annotations in the 640 letterbox space (AGENTS.md section 2).
    Box and every keypoint move together, clipped to 0..1. A 640x640 source is
    already in the target space and returns unchanged, which is what makes a
    re-import of our own export a no-op.
    """
    if not src_w or not src_h or src_w <= 0 or src_h <= 0:
        return box
    size = FIXED_SIZE[0]
    if src_w == FIXED_SIZE[0] and src_h == FIXED_SIZE[1]:
        return box

    def _map_point(x_value, y_value) -> tuple[float, float]:
        mapped_x, mapped_y = original_norm_to_letterbox(
            float(x_value), float(y_value), src_w, src_h, size)
        return _clamp01(mapped_x), _clamp01(mapped_y)

    x1, y1 = _map_point(box["x"], box["y"])
    x2, y2 = _map_point(box["x"] + box["w"], box["y"] + box["h"])
    out = dict(box)
    out["x"], out["y"] = x1, y1
    out["w"], out["h"] = max(0.0, x2 - x1), max(0.0, y2 - y1)
    keypoints = []
    for kp in (box.get("keypoints") or []):
        kp_x, kp_y = _map_point(kp.get("x", 0.0), kp.get("y", 0.0))
        keypoints.append({**kp, "x": kp_x, "y": kp_y})
    out["keypoints"] = keypoints
    return out















def _clamp01(value) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError, OverflowError):
        return 0.0
    if not math.isfinite(number):
        return 0.0
    return max(0.0, min(1.0, number))


#: Sane upper bound for a frame dimension read from a dataset (px). A value
#: above it is treated as junk: ``int(1e400)`` raised ``OverflowError`` and the
#: import answered 500 after its images were already committed (S-3).
MAX_SOURCE_DIM = 1_000_000


def _read_coco_json(path: str):
    """A COCO payload (``images`` + ``annotations``) or ``None``.

    ``RecursionError`` and ``MemoryError`` are caught too: ``json.load`` raises
    the former on a deeply nested array, and the scan below runs for every
    import, so an uncaught one turned a photo zip with a pathological ``.json``
    into a 500 where the base answered 200 (security-2 F-4).
    """
    try:
        with open(path, "r", encoding="utf-8") as handle:
            data = json.load(handle)
    except (OSError, ValueError, RecursionError, MemoryError):
        return None
    if not isinstance(data, dict):
        return None
    if not isinstance(data.get("images"), list):
        return None
    if not isinstance(data.get("annotations"), list):
        return None
    return data


def _coco_ref(value):
    """A hashable COCO id, or ``None`` when the value is junk.

    ``images[entry["id"]]`` / ``categories[ann["category_id"]]`` used the raw
    value as a dict key, so a list id raised ``TypeError: unhashable type``
    after the image commit and left images without annotations (security-2
    F-5). A non-scalar id is not a reference at all: the entry is skipped.
    """
    if isinstance(value, (str, int, float)):
        return value
    return None


def _coco_text(value) -> str:
    """A COCO ``file_name`` as text; a non-string is not a file name."""
    return value if isinstance(value, str) else ""


def _coco_stems(data: dict) -> set:
    stems = set()
    for entry in data.get("images") or []:
        if not isinstance(entry, dict):
            continue
        stem = _basename_no_ext(_coco_text(entry.get("file_name")))
        if stem:
            stems.add(stem)
    return stems


def _coco_summary(data: dict) -> dict:
    """What selection and the pHash decision need, without the payload.

    ``stems`` and ``ann_count`` drive :func:`_select_coco_files`;
    ``has_keypoints`` drives the pose-dedupe decision. Retaining only this dict
    keeps the scan's peak at one decoded payload instead of the sum of every
    candidate (security-2 F-1).
    """
    categories = data.get("categories") or []
    return {
        "stems": _coco_stems(data),
        "ann_count": len(data.get("annotations") or []),
        "has_keypoints": any(isinstance(category, dict) and category.get("keypoints")
                             for category in categories),
    }


def parse_coco_detailed(json_path: str, default_label: str = DEFAULT_OBJECT_CLASS,
                        data: dict | None = None):
    """Parse one COCO file: ``(boxes_by_stem, meta)``.

    Every box carries normalised ``x/y/w/h`` for the *source* frame plus
    ``_src_w``/``_src_h`` and its ``keypoints`` (``{name, x, y, visibility}``
    normalised to the same frame). Keypoints with ``v <= 0`` are not written at
    all, so training fills them with ``v=0`` and the loss ignores them.

    ``data`` is an already-parsed payload for ``json_path``; ``None`` reads the
    file. The importer passes ``None``: the scan keeps only metadata and each
    selected file is decoded once here (security-2 F-1), so the peak is one
    payload.

    Non-finite or absurd ``width``/``height``/``bbox``/keypoint values are
    skipped, never converted to ``int`` (S-3).

    ``meta["categories"]`` holds one entry per category:
    ``{id, name, names, source_indices, skeleton, ann_count}`` where ``names``
    already dropped placeholders and ``skeleton`` is 0-based into ``names``.
    """
    boxes: dict = defaultdict(list)
    meta = {"format": "coco", "categories": [], "annotation_count": 0}
    if data is None:
        data = _read_coco_json(json_path)
    if data is None:
        return boxes, meta

    images = {}
    for entry in data.get("images") or []:
        if not isinstance(entry, dict):
            continue
        ref = _coco_ref(entry.get("id"))
        if ref is None:
            continue
        images[ref] = entry

    categories: dict = {}
    for entry in data.get("categories") or []:
        if not isinstance(entry, dict):
            continue
        ref = _coco_ref(entry.get("id"))
        if ref is None:
            continue
        raw_names = entry.get("keypoints")
        raw_names = raw_names if isinstance(raw_names, list) else []
        kept_names, source_indices = split_placeholders(raw_names)
        names = normalize_names(kept_names)
        categories[ref] = {
            "id": entry.get("id"),
            "name": str(entry.get("name") or "").strip(),
            "names": names,
            "source_indices": source_indices,
            "skeleton": remap_skeleton_indices(entry.get("skeleton") or [],
                                               source_indices, len(raw_names)),
            "ann_count": 0,
        }

    annotation_count = 0
    for ann in data.get("annotations") or []:
        if not isinstance(ann, dict):
            continue
        image = images.get(_coco_ref(ann.get("image_id")))
        if not image:
            continue
        stem = _basename_no_ext(_coco_text(image.get("file_name")))
        if not stem:
            continue
        try:
            src_w = float(image.get("width") or 0)
            src_h = float(image.get("height") or 0)
        except (TypeError, ValueError, OverflowError):
            continue
        if not (math.isfinite(src_w) and math.isfinite(src_h)):
            continue
        if not (0 < src_w <= MAX_SOURCE_DIM and 0 < src_h <= MAX_SOURCE_DIM):
            continue

        category = categories.get(_coco_ref(ann.get("category_id")))
        names = category["names"] if category else []
        source_indices = category["source_indices"] if category else []
        flat = ann.get("keypoints")
        flat = flat if isinstance(flat, list) else []
        keypoints = []
        for slot, source_index in enumerate(source_indices):
            if slot >= len(names):
                break
            base = source_index * 3
            try:
                x_px = float(flat[base])
                y_px = float(flat[base + 1])
                visibility = float(flat[base + 2])
            except (IndexError, TypeError, ValueError, OverflowError):
                continue
            if not (math.isfinite(x_px) and math.isfinite(y_px)):
                continue
            if visibility <= 0:
                continue
            keypoints.append({"name": names[slot],
                              "x": x_px / src_w, "y": y_px / src_h,
                              "visibility": 1.0})

        bbox = ann.get("bbox")
        bx = by = bw = bh = 0.0
        if isinstance(bbox, (list, tuple)) and len(bbox) == 4:
            try:
                bx, by, bw, bh = (float(v) for v in bbox)
            except (TypeError, ValueError, OverflowError):
                bx = by = bw = bh = 0.0
            if not all(math.isfinite(v) for v in (bx, by, bw, bh)):
                bx = by = bw = bh = 0.0
        if bw <= 0 or bh <= 0:
            # Cheap robustness: recover the box from the visible points.
            if not keypoints:
                continue
            xs = [kp["x"] * src_w for kp in keypoints]
            ys = [kp["y"] * src_h for kp in keypoints]
            bx, by = min(xs), min(ys)
            bw, bh = max(xs) - bx, max(ys) - by
            if bw <= 0 or bh <= 0:
                continue

        boxes[stem].append({
            "x": _clamp01(bx / src_w), "y": _clamp01(by / src_h),
            "w": _clamp01(bw / src_w), "h": _clamp01(bh / src_h),
            "label": default_label, "confidence": ann.get("score"),
            "keypoints": keypoints,
            "_src_w": int(src_w), "_src_h": int(src_h),
        })
        annotation_count += 1
        if category is not None:
            category["ann_count"] += 1

    meta["categories"] = list(categories.values())
    meta["annotation_count"] = annotation_count
    return boxes, meta


def parse_coco(json_path: str, default_label: str = DEFAULT_OBJECT_CLASS):
    """Backward-compatible wrapper: boxes only (``app.py`` re-exports it)."""
    boxes, _meta = parse_coco_detailed(json_path, default_label=default_label)
    return boxes


# ---------------------------------------------------------------------------
# Multiple COCO JSON files: pick the splits, drop variants of the same labels
# ---------------------------------------------------------------------------
#: A single annotation JSON larger than this is not read (zip limit is 2048 MB).
MAX_COCO_JSON_BYTES = 256 * 1024 * 1024
#: File-name tokens that mark a variant of another file's labels, not a split.
#: Matched as ``_``/``-``/``.``-separated tokens, so ``train_holdout.json`` and
#: ``gold_split.json`` are splits while ``train_old.json``,
#: ``train_occ-filtered.json`` and ``train-backup.json`` are variants.
#: ``occ-filtered`` needs no entry of its own: ``filtered`` is its own token.
COCO_VARIANT_MARKERS = frozenset({"filtered", "old", "backup", "copy"})
#: Two files belong to one split group when this share of the smaller stem set
#: is shared. A single shared frame is a leak, not a split variant.
COCO_SPLIT_OVERLAP = 0.5
#: Token separator for :data:`COCO_VARIANT_MARKERS`.
_COCO_VARIANT_SPLIT = re.compile(r"[_.\-]+")


def _scan_coco_files(zip_dir: str) -> tuple:
    """``(paths, summaries)``: every COCO payload under ``zip_dir``, decoded once.

    Each candidate is decoded, reduced to :func:`_coco_summary` and released, so
    the peak is one payload rather than the sum of all of them (security-2 F-1:
    the previous version kept every payload alive for the whole request, 68 MB
    of JSON retaining 308 MB). The selected files are decoded once more at
    insertion, when only they are needed.
    """
    found = []
    summaries: dict = {}
    for root, _dirs, files in os.walk(zip_dir):
        for name in files:
            if not name.lower().endswith(".json"):
                continue
            path = os.path.join(root, name)
            try:
                if os.path.getsize(path) > MAX_COCO_JSON_BYTES:
                    log.warning("coco scan: %s is over the per-file size cap", name)
                    continue
            except OSError:
                continue
            data = _read_coco_json(path)
            if data is None:
                continue
            summaries[path] = _coco_summary(data)
            found.append(path)
            # Drop the payload now: only the summary travels on (F-1).
            del data
    return sorted(found), summaries


def _find_coco_files(zip_dir: str) -> list:
    """Every ``*.json`` under ``zip_dir`` that is a COCO payload."""
    return _scan_coco_files(zip_dir)[0]


def _coco_file_within_cap(path) -> bool:
    """True when ``path`` may be decoded (``None``/a missing file -> ``False``)."""
    if not path:
        return False
    try:
        return os.path.getsize(path) <= MAX_COCO_JSON_BYTES
    except OSError:
        return False


def _coco_summary_for(path: str, summaries: dict | None):
    """The summary of ``path``, reading the file when the scan did not see it."""
    if summaries is not None and path in summaries:
        return summaries[path]
    data = _read_coco_json(path)
    return _coco_summary(data) if data is not None else None


def _is_variant_coco_file(path: str) -> bool:
    """``train_old.json``, ``train_occ-filtered.json``; ``val_side-only`` is not.

    Only the file name is inspected, and only whole tokens: a directory called
    ``..._folder`` must not knock a file out through the ``old`` substring, and
    a split called ``train_holdout`` must not be dropped as a variant.
    """
    stem = _basename_no_ext(path)
    tokens = {token for token in _COCO_VARIANT_SPLIT.split(stem) if token}
    return bool(tokens & COCO_VARIANT_MARKERS)


def _substantial_overlap(left: set, right: set) -> bool:
    if not left or not right:
        return False
    shared = len(left & right)
    if not shared:
        return False
    return (shared / min(len(left), len(right))) >= COCO_SPLIT_OVERLAP


def _select_coco_files(paths, summaries: dict | None = None) -> tuple:
    """``(selected, skipped)``: one file per split group, variants dropped.

    ``summaries`` carries the metadata already collected by
    :func:`_scan_coco_files`; a path missing from it is read here, so a direct
    call still works.
    """
    selected: list = []
    skipped: list = []
    infos: list = []
    for path in paths or []:
        summary = _coco_summary_for(path, summaries)
        if summary is None:
            skipped.append(path)
            continue
        if _is_variant_coco_file(path):
            skipped.append(path)
            continue
        infos.append((path, summary["stems"], summary["ann_count"]))

    groups: list = []
    for index, (_path, stems, _count) in enumerate(infos):
        joined = [group for group in groups
                  if _substantial_overlap(stems, group["stems"])]
        if not joined:
            groups.append({"members": [index], "stems": set(stems)})
            continue
        target = joined[0]
        for other in joined[1:]:
            target["members"].extend(other["members"])
            target["stems"] |= other["stems"]
            groups.remove(other)
        target["members"].append(index)
        target["stems"] |= stems

    for group in groups:
        best = min(group["members"],
                   key=lambda i: (-infos[i][2], len(infos[i][0]), infos[i][0]))
        selected.append(infos[best][0])
        for index in group["members"]:
            if index != best:
                skipped.append(infos[index][0])
    return sorted(selected), sorted(skipped)


def _coco_selection_invalid() -> HTTPException:
    """A requested COCO file is not one of this archive's candidate names.

    ``commit`` validates the manual selection on the router side before the
    import starts; this is the service-level backstop, so a direct caller cannot
    turn the parameter into an unvalidated path.
    """
    return HTTPException(400, {"key": "error.importCocoFileInvalid",
                               "fallback": "Выбранный файл не принадлежит загруженному архиву."})


def _coco_selection_empty() -> HTTPException:
    """A manual selection arrived with no file in it.

    Same refusal ``commit`` raises for ``coco_files: []``. The service has to
    fail closed on its own: an empty explicit list used to mean "no frames" in
    the image loop and then fall into the ``src`` branch of the COCO parse,
    which imports the archive's first payload — a file the caller never named.
    """
    return HTTPException(400, {"key": "error.importCocoFileEmpty",
                               "fallback": "Выберите хотя бы один COCO-файл."})


def _as_int(value, default: int = 0) -> int:
    try:
        return int(value)
    except (TypeError, ValueError, OverflowError):
        return default


def _merge_coco_categories(accumulator: dict, categories) -> None:
    """Merge per-file category metas; the file with more annotations wins."""
    for category in categories or []:
        if not isinstance(category, dict):
            continue
        key = (category.get("id"), str(category.get("name") or ""))
        existing = accumulator.get(key)
        if existing is None:
            accumulator[key] = dict(category)
            continue
        previous = _as_int(existing.get("ann_count"))
        incoming = _as_int(category.get("ann_count"))
        if incoming > previous:
            existing["names"] = category.get("names") or existing.get("names") or []
            existing["source_indices"] = (category.get("source_indices")
                                          or existing.get("source_indices") or [])
            existing["skeleton"] = (category.get("skeleton")
                                    or existing.get("skeleton") or [])
        existing["ann_count"] = previous + incoming


def _select_dominant_category(categories, object_class: str):
    """The one category whose keypoints become the project schema."""
    usable = [c for c in (categories or [])
              if isinstance(c, dict) and c.get("names")]
    if not usable:
        return None
    wanted = str(object_class or "").strip().lower()
    if wanted:
        for category in usable:
            if str(category.get("name") or "").strip().lower() == wanted:
                return category
    return max(usable, key=lambda c: (_as_int(c.get("ann_count")),
                                      -_as_int(c.get("id"))))


def _dedupe_boxes(parsed: dict) -> int:
    """Drop exact duplicates per image stem (splits may share a frame)."""
    removed = 0
    for stem, boxes in list(parsed.items()):
        seen = set()
        unique = []
        for box in boxes:
            key = (round(float(box.get("x", 0.0)), 6),
                   round(float(box.get("y", 0.0)), 6),
                   round(float(box.get("w", 0.0)), 6),
                   round(float(box.get("h", 0.0)), 6))
            if key in seen:
                removed += 1
                continue
            seen.add(key)
            unique.append(box)
        parsed[stem] = unique
    return removed


# moved parse_yolo

#: A ``data.yaml`` / ``keypoint_schema.json`` larger than this is not read at all
#: (S-2). The mini-parser is a convenience, not a dataset channel: ``readlines()``
#: on a 25 MB yaml allocated ~620 MB and pinned a worker for 14 s.
MAX_POSE_YAML_BYTES = 2 * 1024 * 1024
#: Line budget for the YAML parser, independent of the byte cap.
MAX_POSE_YAML_LINES = 20_000
#: Same cap for ``keypoint_schema.json`` (``json.load`` had no bound either).
MAX_KEYPOINT_SCHEMA_BYTES = 2 * 1024 * 1024


def _read_pose_yaml(path: str) -> dict:
    """Read the flat keys of a YOLO ``data.yaml`` without a YAML dependency.

    ``key: value`` lines only; ``#`` starts a comment; a value that starts with
    ``[``, ``{``, ``'`` or ``"`` goes through ``ast.literal_eval`` so lists and
    quoted names arrive as Python objects. Junk is tolerated: a line that does
    not parse is kept as a string and never fails the import.

    Bounded on purpose (S-2): a file above :data:`MAX_POSE_YAML_BYTES` is not
    read at all, and the reader stops after :data:`MAX_POSE_YAML_LINES` lines or
    that many bytes, whichever comes first.
    """
    out: dict = {}
    try:
        if os.path.getsize(path) > MAX_POSE_YAML_BYTES:
            log.warning("pose yaml %s is over the %d byte cap; ignored",
                        os.path.basename(path), MAX_POSE_YAML_BYTES)
            return out
        with open(path, "r", encoding="utf-8", errors="replace") as handle:
            consumed = 0
            for _line_number in range(MAX_POSE_YAML_LINES):
                line = handle.readline(MAX_POSE_YAML_BYTES)
                if not line:
                    break
                consumed += len(line)
                if consumed > MAX_POSE_YAML_BYTES:
                    log.warning("pose yaml %s is over the %d byte cap; ignored",
                                os.path.basename(path), MAX_POSE_YAML_BYTES)
                    return {}
                stripped = line.split("#", 1)[0].strip()
                if not stripped or ":" not in stripped:
                    continue
                key, _sep, raw_value = stripped.partition(":")
                key = key.strip()
                value = raw_value.strip()
                if not key:
                    continue
                if value[:1] in "[{'\"":
                    try:
                        out[key] = ast.literal_eval(value)
                        continue
                    except (ValueError, SyntaxError):
                        pass
                try:
                    out[key] = int(value)
                except ValueError:
                    out[key] = value
    except OSError:
        return out
    return out


def _find_pose_yaml(zip_dir: str):
    root_yaml = os.path.join(zip_dir, "data.yaml")
    if os.path.isfile(root_yaml):
        return root_yaml
    for root, _dirs, files in os.walk(zip_dir):
        for name in sorted(files):
            if name.lower() in ("data.yaml", "data.yml"):
                return os.path.join(root, name)
    return None


def _find_keypoint_schema_json(zip_dir: str) -> dict:
    """``keypoint_schema.json`` (``{"names": [...], "skeleton": [[i, j]]}``).

    Above :data:`MAX_KEYPOINT_SCHEMA_BYTES` the file is ignored with a log line
    instead of being decoded (S-2).
    """
    for root, _dirs, files in os.walk(zip_dir):
        for name in sorted(files):
            if name.lower() != "keypoint_schema.json":
                continue
            path = os.path.join(root, name)
            try:
                if os.path.getsize(path) > MAX_KEYPOINT_SCHEMA_BYTES:
                    log.warning("keypoint_schema.json is over the %d byte cap; "
                                "ignored", MAX_KEYPOINT_SCHEMA_BYTES)
                    continue
                with open(path, "r", encoding="utf-8",
                          errors="replace") as handle:
                    data = json.loads(handle.read(MAX_KEYPOINT_SCHEMA_BYTES))
            except (OSError, ValueError, RecursionError, MemoryError):
                continue
            if isinstance(data, dict) and isinstance(data.get("names"), list):
                return data
    return {}


def _kpt_shape_count(value) -> int:
    if isinstance(value, (list, tuple)) and value:
        return max(0, _as_int(value[0]))
    return 0


def _find_yolo_label_dirs(zip_dir: str) -> list:
    labels_dirs = []
    for root, _dirs, files in os.walk(zip_dir):
        if os.path.basename(root) == "labels":
            labels_dirs.append(root)
            continue
        has_txt = any(f.lower().endswith(".txt") for f in files)
        has_img = any(_is_image_ext(f) for f in files)
        if has_txt and has_img:
            labels_dirs.append(root)
    return labels_dirs


def parse_yolo_detailed(zip_dir: str, default_label: str = DEFAULT_OBJECT_CLASS):
    """Parse YOLO labels: ``(boxes_by_stem, meta)``.

    A pose line is ``cls xc yc w h`` followed by ``N`` triplets ``x y v``.
    ``v > 0`` points are kept, ``v == 0`` points are skipped. When the dataset
    names its points (``kpt_names`` or ``keypoint_schema.json``) those names are
    used; otherwise the points become ``kp_1 .. kp_N`` and
    ``meta["unnamed_keypoints"]`` is ``True``. No ``_src_*``: YOLO normalises to
    the image itself, so the importer uses ``ImageModel.original_*``.
    """
    boxes: dict = defaultdict(list)
    meta = {"format": "yolo", "names": [], "skeleton": [],
            "n_keypoints": 0, "unnamed_keypoints": False,
            "annotation_count": 0}
    labels_dirs = _find_yolo_label_dirs(zip_dir)
    if not labels_dirs:
        return boxes, meta

    yaml_path = _find_pose_yaml(zip_dir)
    pose_data = _read_pose_yaml(yaml_path) if yaml_path else {}
    schema_json = _find_keypoint_schema_json(zip_dir)

    n_kpt = _kpt_shape_count(pose_data.get("kpt_shape"))
    declared_names = []
    pose_names = pose_data.get("kpt_names")
    if isinstance(pose_names, list) and pose_names:
        declared_names = [str(name) for name in pose_names]
    elif isinstance(schema_json.get("names"), list) and schema_json.get("names"):
        # keypoint_schema.json fallback; data.yaml's own ``names`` are classes.
        declared_names = [str(name) for name in schema_json["names"]]
    if n_kpt <= 0 and declared_names:
        n_kpt = len(declared_names)
    skeleton = pose_data.get("skeleton") or schema_json.get("skeleton") or []
    skeleton = skeleton if isinstance(skeleton, list) else []

    resolved_names: list = []

    def _resolve_names(count: int) -> list:
        nonlocal resolved_names
        limit = min(count, MAX_POINTS_PER_CATEGORY)
        if resolved_names and len(resolved_names) >= limit:
            return resolved_names
        candidates = list(declared_names)[:limit]
        if len(candidates) < limit:
            candidates += [f"kp_{i + 1}" for i in range(len(candidates), limit)]
        resolved_names = normalize_names(candidates)
        return resolved_names

    seen = set()
    processed = 0
    annotation_count = 0
    for labels_dir in labels_dirs:
        for filename in sorted(os.listdir(labels_dir)):
            if not filename.lower().endswith(".txt"):
                continue
            stem = _basename_no_ext(filename)
            if not stem or stem in seen:
                continue
            seen.add(stem)
            processed += 1
            path = os.path.join(labels_dir, filename)
            try:
                handle = open(path, "r", encoding="utf-8")
            except OSError:
                log.warning("parse_yolo: cannot read %s", filename)
                continue
            with handle:
                for line in handle:
                    parts = line.split()
                    if len(parts) < 5:
                        continue
                    try:
                        int(parts[0])
                        xc, yc, w, h = (float(v) for v in parts[1:5])
                    except ValueError:
                        continue
                    if n_kpt <= 0 and len(parts) > 5 and (len(parts) - 5) % 3 == 0:
                        n_kpt = (len(parts) - 5) // 3
                    names = _resolve_names(n_kpt) if n_kpt else []
                    keypoints = []
                    for slot in range(n_kpt):
                        if slot >= len(names):
                            break
                        base = 5 + slot * 3
                        try:
                            px = float(parts[base])
                            py = float(parts[base + 1])
                            visibility = float(parts[base + 2])
                        except (IndexError, ValueError):
                            break
                        if visibility <= 0:
                            continue
                        keypoints.append({"name": names[slot], "x": px, "y": py,
                                          "visibility": 1.0})
                    _append_annotation(boxes, stem, xc - w / 2, yc - h / 2, w, h,
                                       default_label, None)
                    if keypoints:
                        boxes[stem][-1]["keypoints"] = keypoints
                    annotation_count += 1

    meta["n_keypoints"] = n_kpt
    meta["names"] = _resolve_names(n_kpt) if n_kpt else []
    meta["skeleton"] = skeleton
    meta["unnamed_keypoints"] = bool(n_kpt and not declared_names)
    meta["annotation_count"] = annotation_count
    log.info("parse_yolo: %d label dirs, %d .txt, %d objects, %d points",
             len(labels_dirs), processed, annotation_count, n_kpt)
    return boxes, meta


def parse_yolo(zip_dir: str, default_label: str = DEFAULT_OBJECT_CLASS):
    """Backward-compatible wrapper: boxes only."""
    boxes, _meta = parse_yolo_detailed(zip_dir, default_label=default_label)
    return boxes


# moved parse_cvat

def parse_cvat(xml_path: str, default_label: str = DEFAULT_OBJECT_CLASS):
    out = defaultdict(list)
    try:
        tree = ET.parse(xml_path)
        root = tree.getroot()
    except ET.ParseError:
        return out
    for img in root.findall("image"):
        iw = float(img.get("width") or 0)
        ih = float(img.get("height") or 0)
        key = _basename_no_ext(img.get("name", ""))
        if not key or iw <= 0 or ih <= 0:
            continue
        for box in img.findall("box"):
            try:
                xtl = float(str(box.get("xtl") or 0))
                ytl = float(str(box.get("ytl") or 0))
                xbr = float(str(box.get("xbr") or 0))
                ybr = float(str(box.get("ybr") or 0))
            except (TypeError, ValueError):
                continue
            x, y = xtl, ytl
            w, h = xbr - xtl, ybr - ytl
            if w <= 0 or h <= 0:
                continue
            norm = _px_xywh_to_norm(x, y, w, h, iw, ih)
            if not norm:
                continue
            _append_annotation(out, key, norm["x"], norm["y"], norm["w"], norm["h"],
                               default_label)
    return out

_UNSUPPORTED_LS_TYPES = set()
# moved parse_label_studio

def parse_label_studio(json_path: str, default_label: str = DEFAULT_OBJECT_CLASS):
    out = defaultdict(list)
    try:
        with open(json_path, "r", encoding="utf-8") as _f:
            data = json.load(_f)
    except (OSError, json.JSONDecodeError):
        return out
    if not isinstance(data, list):
        data = [data]
    for item in data:
        img_path = ((item.get("data") or {}).get("image") or "")
        key = _basename_no_ext(img_path)
        if not key:
            continue
        for ann_block in item.get("annotations", []) or []:
            for r in ann_block.get("result", []) or []:
                if r.get("type") != "rectanglelabels":
                    t = r.get("type", "unknown")
                    if t not in _UNSUPPORTED_LS_TYPES:
                        _UNSUPPORTED_LS_TYPES.add(t)
                        log.info("parse_label_studio: пропускаю тип %r", t)
                    continue
                val = r.get("value", {})
                _append_annotation(out, key,
                                   val.get("x", 0) / 100,
                                   val.get("y", 0) / 100,
                                   val.get("width", 0) / 100,
                                   val.get("height", 0) / 100,
                                   default_label)
    return out
# moved detect_format

def detect_format(zip_dir: str):
    files = []
    for root, dirs, fs in os.walk(zip_dir):
        for f in fs:
            files.append(os.path.join(root, f))
    for p in files:
        if p.lower().endswith(".json"):
            # A file above the per-file cap is never read, not even to sniff the
            # format: reading it here bypassed MAX_COCO_JSON_BYTES (security-2
            # F-3).
            if not _coco_file_within_cap(p):
                log.warning("detect_format: %s is over the per-file size cap; "
                            "not read", os.path.basename(p))
                continue
            try:
                with open(p, "r", encoding="utf-8") as _f:
                    data = json.load(_f)
                if isinstance(data, dict) and "annotations" in data and "images" in data:
                    return ("coco", p)
            except Exception:
                pass
    for p in files:
        if p.lower().endswith(".xml"):
            try:
                with open(p, "rb") as _f:
                    head = _f.read(1024)
                if b"<annotations" in head or b"<image" in head:
                    return ("cvat", p)
            except Exception:
                pass
    for p in files:
        if p.lower().endswith(".json"):
            # Same cap as the COCO sniff above: an over-cap JSON is never read.
            if not _coco_file_within_cap(p):
                log.warning("detect_format: %s is over the per-file size cap; "
                            "not read", os.path.basename(p))
                continue
            try:
                with open(p, "r", encoding="utf-8") as _f:
                    data = json.load(_f)
                if isinstance(data, list) and data and isinstance(data[0], dict) and "annotations" in data[0]:
                    return ("ls", p)
                if isinstance(data, dict) and "annotations" in data:
                    return ("ls", p)
            except Exception:
                pass
    for root, dirs, fs in os.walk(zip_dir):
        if os.path.basename(root) == "labels":
            return ("yolo", root)
    return (None, None)

# ---------------------------------------------------------------------------
# pHash dedupe is for photo archives; a pose dataset keeps every frame
# ---------------------------------------------------------------------------
def _coco_carries_keypoints(summaries: dict, selected) -> bool:
    """Any selected COCO file declares a category with non-empty ``keypoints``."""
    for path in selected or []:
        summary = (summaries or {}).get(path)
        if isinstance(summary, dict) and summary.get("has_keypoints"):
            return True
    return False


def _yolo_carries_keypoints(zip_dir: str) -> bool:
    """``kpt_shape`` / ``kpt_names`` / ``keypoint_schema.json`` / a ``5 + 3N`` line."""
    yaml_path = _find_pose_yaml(zip_dir)
    if yaml_path:
        pose = _read_pose_yaml(yaml_path)
        if _kpt_shape_count(pose.get("kpt_shape")) > 0:
            return True
        declared = pose.get("kpt_names")
        if isinstance(declared, list) and declared:
            return True
    if _find_keypoint_schema_json(zip_dir).get("names"):
        return True
    for labels_dir in _find_yolo_label_dirs(zip_dir):
        try:
            entries = sorted(os.listdir(labels_dir))
        except OSError:
            continue
        for filename in entries:
            if not filename.lower().endswith(".txt"):
                continue
            try:
                with open(os.path.join(labels_dir, filename), "r",
                          encoding="utf-8", errors="replace") as handle:
                    for _line_number in range(20):
                        line = handle.readline(4096)
                        if not line:
                            break
                        parts = line.split()
                        if len(parts) >= 8 and (len(parts) - 5) % 3 == 0:
                            return True
            except OSError:
                continue
    return False


def _cvat_carries_keypoints(xml_path: str) -> bool:
    """The CVAT XML contains ``<skeleton>`` or ``<points>`` elements."""
    if not xml_path:
        return False
    try:
        with open(xml_path, "rb") as handle:
            tail = b""
            while True:
                chunk = handle.read(1024 * 1024)
                if not chunk:
                    return False
                window = tail + chunk
                if b"<skeleton" in window or b"<points" in window:
                    return True
                tail = window[-16:]
    except OSError:
        return False


def _archive_carries_keypoints(fmt, src, zip_dir, coco_selected, coco_summaries) -> bool:
    """True when the archive's annotations carry keypoints.

    Measured on the Mendeley archive: the pHash of the letterboxed 640 frame is
    degenerate, so threshold 6 keeps 44 of 194 frames and even threshold 0 keeps
    138. Silently dropping pose frames is worse than keeping a duplicate, so a
    pose archive skips pHash dedupe entirely; photo zips, COCO without
    keypoints, Label Studio and plain image archives keep today's dedupe.
    """
    if fmt == "coco":
        return _coco_carries_keypoints(coco_summaries, coco_selected)
    if fmt == "yolo":
        return _yolo_carries_keypoints(zip_dir)
    if fmt == "cvat":
        return _cvat_carries_keypoints(src)
    return False


# ---------------------------------------------------------------------------
# Inspect: what would this archive import? (Phase 2, ADR-0023)
# ---------------------------------------------------------------------------
#: Extensions the inspect pass copies into its scratch dir. Images are never
#: unpacked; the annotation formats the importer reads are: COCO / Label Studio
#: JSON, YOLO ``data.yaml`` + ``labels/*.txt``, CVAT XML (owner decision 5).
INSPECTION_TEXT_EXTS = frozenset({".json", ".yaml", ".yml", ".txt", ".xml"})
#: Per-entry cap for an inspection copy. Equal to the COCO reader's cap: a
#: larger annotation file would never be parsed by the import either.
MAX_INSPECTION_ENTRY_BYTES = MAX_COCO_JSON_BYTES
#: Longest member name an inspection accepts. A real dataset path stays well
#: under 260 characters (Windows ``MAX_PATH``); 512 is generous and keeps every
#: per-name pass bounded, so a 60 000-character name cannot cost seconds of a
#: worker thread (security audit P1).
MAX_INSPECTION_NAME_CHARS = 512
#: Total archive members, directories included, admitted to an inspection. The
#: file cap below counts files only — exactly the way ``commit``'s extractor
#: counts them — so this second ceiling refuses a directory flood before the
#: walk instead of counting directories as files (security audit P2).
MAX_ARCHIVE_MEMBERS = 50_000


def _inspection_relative(paths, root: str) -> list:
    """Archive-relative POSIX paths; never an absolute path in a response."""
    out = []
    for path in paths or []:
        try:
            out.append(os.path.relpath(path, root).replace(os.sep, "/"))
        except ValueError:
            out.append(os.path.basename(path))
    return out


def _coco_paths_by_name(paths, root: str) -> dict:
    """``{archive-relative POSIX name: absolute path}`` for the scanned files.

    The manual COCO selection travels as archive-relative *names*, never as a
    path, and this map is the only place a name becomes a path again. It is
    built from the files this import's own scan just found under the archive's
    scratch tree, so a name from another archive has no entry and is refused.
    """
    return {name: path
            for path, name in zip(paths or [],
                                  _inspection_relative(paths, root))}


def _inspection_schema_edges(schema: list) -> list:
    """``[[parent_index, child_index], ...]`` from the stored ``parent`` field."""
    index = {str(item.get("name")): position
             for position, item in enumerate(schema or [])
             if isinstance(item, dict) and item.get("name")}
    edges: list = []
    for position, item in enumerate(schema or []):
        if not isinstance(item, dict):
            continue
        parent = item.get("parent")
        if parent and str(parent) in index:
            edges.append([index[str(parent)], position])
    return edges


def _inspection_too_large(max_mb: int) -> HTTPException:
    return HTTPException(413, {"key": "error.zipTooLarge",
                               "fallback": f"Распакованный архив превышает {max_mb} МБ",
                               "params": {"max_mb": max_mb}})


def _inspection_invalid_zip(name: str) -> HTTPException:
    """A zip whose entry names cannot be materialised in one tree.

    ``photos/a.jpg`` and ``photos/a.jpg/ann.json`` in one archive make
    ``makedirs``/``open`` raise (a file where a directory is needed, or the
    reverse), and a corrupt deflate payload makes the read raise. The archive is
    malformed, not the server, so the answer is the structural 400 the other
    refusals in this function use — never a 500.
    """
    return HTTPException(400, {"key": "error.invalidZip",
                               "fallback": f"Некорректный архив: {name}",
                               "params": {"name": name}})


def _inspection_dangerous_path(name: str) -> HTTPException:
    """A member path that would leave the scratch tree (zip-slip)."""
    return HTTPException(400, {"key": "error.zipDangerousPath",
                               "fallback": f"Опасный путь в архиве: {name}",
                               "params": {"name": name}})


def _inspection_escapes(name: str) -> bool:
    """True when a member name carries a ``..`` path segment.

    Checked on every member *before* the extension filter and before any
    filesystem call: an ignored ``../evil.bin`` used to be counted and skipped,
    so ``inspect`` blessed an archive that ``commit`` then refused
    (security audit P3). A segment compare, not a ``str`` search: ``a..b/x.jpg``
    is a legal name.
    """
    return ".." in name.replace("\\", "/").split("/")


def _inspection_is_dir(member: zipfile.ZipInfo) -> bool:
    """A member that describes a directory, however the archive spells it."""
    name = member.filename
    return (member.is_dir()
            or name.endswith("/")
            or name.endswith("\\")
            or ((member.external_attr >> 16) & 0o170000) == 0o040000)


def _error_kind(exc: BaseException) -> str:
    """``FileExistsError`` / ``zlib.error`` — the class, never the message."""
    name = type(exc).__name__
    module = type(exc).__module__
    return name if module in ("builtins", "__builtin__") else f"{module}.{name}"


def _copy_inspection_entry(archive: zipfile.ZipFile, member: zipfile.ZipInfo,
                           target: str, entry_cap: int, total_left: int,
                           max_mb: int) -> int:
    """Copy one annotation entry, counting the bytes that reach the disk.

    The central directory is attacker-controlled: ``member.file_size`` may
    understate the payload, so the per-entry and total caps are enforced on the
    bytes actually written. The declared size is only the cheap early-out in
    the caller. Returns the number of bytes copied.
    """
    written = 0
    with archive.open(member) as src, open(target, "wb") as dst:
        while True:
            chunk = src.read(1024 * 1024)
            if not chunk:
                break
            written += len(chunk)
            if written > entry_cap or written > total_left:
                raise _inspection_too_large(max_mb)
            dst.write(chunk)
    return written


def _extract_inspection_files(archive: zipfile.ZipFile, target_dir: str) -> int:
    """Copy annotation entries, stub image entries; return the image count.

    Two passes, and the *first* one makes no filesystem call at all:

    1. The total member list against :data:`MAX_ARCHIVE_MEMBERS` (directories
       included, so a flood is refused before the walk), then name checks for
       **every** member — absolute path, drive letter, NUL, the
       :data:`MAX_INSPECTION_NAME_CHARS` length cap, and a ``..`` path segment
       (refused before the extension filter, so an ignored ``../evil.bin`` is no
       longer blessed here and refused by ``commit`` later) — then the file cap.
       Only non-directory members count against :data:`MAX_EXTRACTED_FILES`,
       exactly as ``commit``'s extractor counts them, so an archive at the cap
       that also carries directory entries is not refused here and accepted
       there (security audit P2). Junk entries still count as files: a
       100 000 × ``.bin`` archive used to cost ~43 s.
    2. Extraction. A directory member is skipped outright: the files that land
       in it create the parents, and an empty directory carries nothing to
       inspect. A regular entry that never reaches the disk needs no ``realpath``.

    Images are written as 0-byte placeholders with the same relative name only
    in a directory that itself ships a ``.txt`` member, and only for the first
    image found there: that is all ``_find_yolo_label_dirs`` needs to recognise
    a YOLO layout, and the ``images/`` + ``labels/`` layout needs none (the
    ``labels`` directory is found by name). No image byte is ever written. A
    crafted archive with one 0-byte ``.txt`` and 9 999 images used to re-enable
    one placeholder per image and cost 13 s of a worker thread; a pure image
    archive needs no placeholder at all and answers ``images_only`` with the
    count from the member list (security audit P2).

    The byte caps are counted on the copied stream, not on the declared
    ``file_size`` (audit P2-2). A single *declared* oversize annotation entry is
    skipped with a log line; an entry that in fact exceeds the cap aborts the
    inspection with 413. A name that cannot be materialised next to its
    neighbours, or a payload that does not decompress (``zlib.error``,
    ``BadZipFile``, or an encrypted member's ``RuntimeError``), raises 400
    ``error.invalidZip`` instead of a 500, with one warning line naming the
    entry and the error class (audit P2-3, audit-2 P2).
    """
    limits = _resolve_limits()
    max_files = limits["MAX_EXTRACTED_FILES"]
    max_bytes = limits["MAX_EXTRACTED_BYTES"]
    max_mb = limits["MAX_EXTRACTED_MB"]
    target_root = os.path.realpath(target_dir)

    def _too_many_files() -> HTTPException:
        return HTTPException(413, {"key": "error.zipTooManyFiles",
                                   "fallback": f"Архив содержит более {max_files} файлов",
                                   "params": {"max_files": max_files}})

    def _too_many_members() -> HTTPException:
        return HTTPException(413, {"key": "error.zipTooManyFiles",
                                   "fallback": f"Архив содержит более {MAX_ARCHIVE_MEMBERS} записей",
                                   "params": {"max_files": MAX_ARCHIVE_MEMBERS}})

    def _cannot_materialise(name: str, exc: BaseException) -> HTTPException:
        # One line, no absolute path, no payload: the operator learns that the
        # archive could not be unpacked and why (security audit P3).
        log.warning("inspect: cannot extract %s: %s", name, _error_kind(exc))
        return _inspection_invalid_zip(name)

    members = archive.infolist()
    # Pass 1 — no ``realpath``, no ``makedirs``, no write. The whole member list
    # is refuted up front, directories included: the per-file cap below cannot
    # see a directory flood, and a 50 001-member central directory is not a
    # dataset upload of this size.
    if len(members) > MAX_ARCHIVE_MEMBERS:
        raise _too_many_members()
    file_count = 0
    regular_names: set = set()
    for member in members:
        name = member.filename
        if not name:
            continue
        if name.startswith("/") or name.startswith("\\"):
            raise HTTPException(400, {"key": "error.zipAbsolutePath", "fallback": f"Абсолютный путь в архиве: {name}", "params": {"name": name}})
        if re.match(r'^[A-Za-z]:', name):
            raise HTTPException(400, {"key": "error.zipWindowsPath", "fallback": f"Windows-абсолютный путь в архиве: {name}", "params": {"name": name}})
        if '\x00' in name:
            raise HTTPException(400, {"key": "error.zipNulByte", "fallback": "NUL в имени файла"})
        if len(name) > MAX_INSPECTION_NAME_CHARS:
            # Before the ``..`` split and the prefix walk: both are per-name
            # passes, and a 60 000-character name made the old per-depth
            # ``"/".join`` loop cost 3.7 s for one 120 KB archive (security
            # audit P1). Only the last segment goes in the answer.
            raise _inspection_dangerous_path(
                os.path.basename(name)[:MAX_INSPECTION_NAME_CHARS])
        if _inspection_escapes(name):
            raise _inspection_dangerous_path(name)
        if _inspection_is_dir(member):
            # A directory carries nothing to inspect and is counted against
            # :data:`MAX_ARCHIVE_MEMBERS` only: ``commit`` counts files, so
            # ``inspect`` must too (security audit P2).
            continue
        file_count += 1
        if file_count > max_files:
            raise _too_many_files()
        regular_names.add(name.replace("\\", "/"))

    # A file member that is also a directory prefix of another member cannot be
    # materialised as one tree (``a.jpg`` next to ``a.jpg/ann.json``). Checked on
    # the names, not on the filesystem: an image entry whose bytes are never
    # written would otherwise create no collision to report, and the archive has
    # to be refused here (400) rather than during ``commit`` (audit P2-3).
    # Each name walks its own parents up to the root, so the whole check is one
    # pass over the names plus a bounded per-name walk — never a
    # ``"/".join(parts[:depth])`` per depth (security audit P1).
    for key in regular_names:
        parent = posixpath.dirname(key)
        while parent:
            if parent in regular_names:
                raise _inspection_invalid_zip(key)
            parent = posixpath.dirname(parent)

    # Pass 2 — extraction. A placeholder is only needed where a label already
    # lives: one per directory that carries a ``.txt`` member, for its first
    # image (see the docstring).
    text_dirs = {posixpath.dirname(member.filename.replace("\\", "/"))
                 for member in members
                 if member.filename.lower().endswith(".txt")}
    placeholder_dirs: set = set()
    image_count = 0
    total_bytes = 0
    for member in members:
        name = member.filename
        if not name or name == ".":
            continue
        mode = (member.external_attr >> 16) & 0xFFFF
        if mode and (mode & 0xF000) in (0xA000, 0x6000, 0x2000):
            log.warning("inspect: skip non-regular file in zip: %s", name)
            continue
        if _inspection_is_dir(member):
            # No syscall: the parent of every written file is created on demand.
            continue
        _stem, ext = _split_name_ext(name)
        ext = ext.lower()
        if ext in IMAGE_EXTS:
            image_count += 1
            parent = posixpath.dirname(name.replace("\\", "/"))
            if parent not in text_dirs or parent in placeholder_dirs:
                continue
            placeholder_dirs.add(parent)
        elif ext not in INSPECTION_TEXT_EXTS:
            continue
        # Entries that never reach the disk need no containment check; every
        # entry that does is checked here, exactly as before.
        target = os.path.realpath(os.path.join(target_dir, name))
        if not (target == target_root or target.startswith(target_root + os.sep)):
            raise _inspection_dangerous_path(name)
        if ext in IMAGE_EXTS:
            try:
                os.makedirs(os.path.dirname(target), exist_ok=True)
                with open(target, "wb"):
                    pass
            except OSError as exc:
                raise _cannot_materialise(name, exc) from None
            continue
        if member.file_size > MAX_INSPECTION_ENTRY_BYTES:
            log.warning("inspect: %s is over the per-entry size cap; skipped",
                        os.path.basename(name))
            continue
        if member.compress_size > 0 and member.file_size > 1024 * 1024:
            ratio = member.file_size / member.compress_size
            if ratio > 1000:
                raise HTTPException(400, f"Подозрительная компрессия (ratio={ratio:.0f}): {name}")
        try:
            os.makedirs(os.path.dirname(target), exist_ok=True)
            written = _copy_inspection_entry(
                archive, member, target, MAX_INSPECTION_ENTRY_BYTES,
                max_bytes - total_bytes, max_mb)
        except (OSError, zipfile.BadZipFile, zlib.error, RuntimeError) as exc:
            raise _cannot_materialise(name, exc) from None
        total_bytes += written
    return image_count


def _is_full_backup_archive(archive: zipfile.ZipFile) -> bool:
    """A DatasetBuilder full project backup (``manifest.json`` marker).

    The legacy ``POST /api/projects/{id}/import`` detects it the same way and
    hands the archive to ``services.backup_service.import_full_project``, which
    restores a project instead of importing a dataset into one. ``inspect`` must
    not extract anything else for it (the archive carries every image) and
    ``commit`` must delegate, or the file picker would silently turn a restore
    into a dataset import.
    """
    try:
        names = archive.namelist()
        if "manifest.json" not in names:
            return False
        with archive.open("manifest.json") as handle:
            raw = handle.read(1024 * 1024)
        data = json.loads(raw.decode("utf-8"))
    except (KeyError, OSError, ValueError, UnicodeDecodeError,
            RuntimeError, zipfile.BadZipFile, zlib.error):
        # A corrupt member payload (zlib.error / BadZipFile) or an encrypted
        # one (RuntimeError) is not a backup. It is not silently fine either:
        # the archive is then treated as a dataset and the extractor answers
        # 400 error.invalidZip when it hits the same member.
        return False
    return isinstance(data, dict) and data.get("format") == "datasetbuilder_full_backup"


def _current_schema_block(db, project_id: int) -> tuple:
    """``(current, block)``: the schema dicts and their inspect response block."""
    current = current_schema_dicts(db, project_id)
    row = (db.query(ProjectKeypointSchema)
             .filter(ProjectKeypointSchema.project_id == project_id).first())
    block = {
        "source": "custom" if row is not None and row.schema_json else "default",
        "names": [item.get("name") for item in current],
        "points": len(current),
    }
    return current, block


def inspect_dataset_zip(zip_path: str, project_id: int, db) -> dict:
    """Read a dataset archive and report what an import would do. No writes.

    Returns the format, the selected/skipped annotation files, image and box
    counts, the dataset schema, the project schema, their diff and the policy
    the dialog should recommend. Everything the Phase 1 importer decides about
    the schema comes from the same functions, so the dialog cannot disagree
    with the import that follows it.

    ``files.selected`` plus ``files.skipped`` is the **candidate set** the
    dialog offers and ``commit`` accepts as ``coco_files``: the archive-relative
    names of every COCO payload the scan admitted, whether the heuristic chose
    it or not. A JSON the scan refused (over :data:`MAX_COCO_JSON_BYTES`, or not
    a COCO payload) is in neither list and can never be selected.

    A full project backup (``format: "full_backup"``) is reported as such and
    nothing is extracted: its restore path is the backup importer, not the
    dataset importer.

    The archive is unpacked into a scratch dir under ``IMPORT_DIR`` and only
    annotation entries are copied; the dir is removed in ``finally``. The
    database is only read: no image, annotation, schema or token is touched.
    """
    proj = db.query(Project).filter(Project.id == project_id,
                                    Project.is_deleted.is_(False)).first()
    if not proj:
        raise HTTPException(404, {"key": "error.projectNotFound", "fallback": "Project not found"})
    project_class = proj.object_class or DEFAULT_OBJECT_CLASS

    tmp_dir = tempfile.mkdtemp(prefix="pdb_inspect_", dir=IMPORT_DIR)
    try:
        try:
            with zipfile.ZipFile(zip_path) as archive:
                full_backup = _is_full_backup_archive(archive)
                image_count = (0 if full_backup
                               else _extract_inspection_files(archive, tmp_dir))
        except (zipfile.BadZipFile, zlib.error) as exc:
            # A corrupt container or a corrupt deflate payload: the archive is
            # malformed, so 400, never a 500 (audit-2 P2).
            log.warning("inspect: unreadable zip: %s", _error_kind(exc))
            raise HTTPException(400, {"key": "error.invalidZip", "fallback": "Файл не является zip-архивом"}) from None

        current, current_block = _current_schema_block(db, project_id)
        if full_backup:
            # A restore creates its own project and never touches this schema;
            # the dialog has nothing to ask and ``commit`` delegates.
            return {
                "format": "full_backup",
                "files": {"selected": [], "skipped": []},
                "images": 0,
                "annotations": 0,
                "incoming_schema": {"source": None, "names": [],
                                    "edges": [], "points": 0},
                "current_schema": current_block,
                "diff": schema_diff(current, [],
                                    keypoint_counts_by_name(db, project_id)),
                "needs_confirmation": False,
                "recommended_policy": "auto",
                "unnamed_keypoints": False,
                "warnings": [],
            }

        coco_paths, coco_summaries = _scan_coco_files(tmp_dir)
        if coco_paths:
            fmt, src = "coco", coco_paths[0]
        else:
            fmt, src = detect_format(tmp_dir)
        if not fmt:
            fmt = "images_only"

        images = 0
        annotations = 0
        incoming_schema: list = []
        unnamed_keypoints = False
        selected: list = []
        skipped: list = []
        if fmt == "coco":
            selected_paths, skipped_paths = _select_coco_files(
                coco_paths, summaries=coco_summaries)
            selected = _inspection_relative(selected_paths, tmp_dir)
            skipped = _inspection_relative(skipped_paths, tmp_dir)
            category_meta: dict = {}
            for path in selected_paths:
                data = _read_coco_json(path)
                if data is None:
                    continue
                images += len(data.get("images") or [])
                file_boxes, file_meta = parse_coco_detailed(
                    path, default_label=project_class, data=data)
                annotations += _as_int(file_meta.get("annotation_count"))
                _merge_coco_categories(category_meta,
                                       file_meta.get("categories") or [])
                del data, file_boxes
            dominant = _select_dominant_category(list(category_meta.values()),
                                                 project_class)
            if dominant:
                incoming_schema = schema_from_coco_category(dominant)
        elif fmt == "yolo":
            images = image_count
            file_boxes, yolo_meta = parse_yolo_detailed(
                tmp_dir, default_label=project_class)
            annotations = _as_int(yolo_meta.get("annotation_count"))
            incoming_schema = schema_from_yolo(yolo_meta)
            unnamed_keypoints = bool(yolo_meta.get("unnamed_keypoints"))
            del file_boxes
        elif fmt in ("cvat", "ls"):
            # CVAT / Label Studio counts are not derived before the import.
            if src:
                selected = _inspection_relative([src], tmp_dir)
        else:
            images = image_count

        diff = schema_diff(current, incoming_schema,
                           keypoint_counts_by_name(db, project_id))
        # No incoming schema means the dataset only brings boxes: there is
        # nothing to choose, so the dialog must not open even in a project that
        # already has keypoints (plan §6.1.1, owner answer 2026-12-01).
        needs_confirmation = (bool(incoming_schema)
                              and project_has_keypoints(db, project_id)
                              and bool(diff["added"] or diff["removed"]))
        if not needs_confirmation:
            recommended_policy = "auto"
        elif int(diff["orphan_keypoint_count"]) == 0:
            recommended_policy = "replace"
        else:
            recommended_policy = "keep"

        warnings: list = []
        if not incoming_schema:
            warnings.append("import.warn.noSchema")
        if unnamed_keypoints:
            warnings.append("import.warn.unnamedKeypoints")
        if incoming_schema and int(diff["matching_names"]) == 0:
            warnings.append("import.warn.noMatchingKeypoints")
        if int(diff["orphan_keypoint_count"]) > 0:
            warnings.append("import.warn.orphans")
        if fmt == "coco" and skipped:
            warnings.append("import.warn.cocoSkipped")

        return {
            "format": fmt,
            "files": {"selected": selected, "skipped": skipped},
            "images": int(images),
            "annotations": int(annotations),
            "incoming_schema": {
                "source": fmt if incoming_schema else None,
                "names": [item.get("name") for item in incoming_schema],
                "edges": _inspection_schema_edges(incoming_schema),
                "points": len(incoming_schema),
            },
            "current_schema": current_block,
            "diff": diff,
            "needs_confirmation": needs_confirmation,
            "recommended_policy": recommended_policy,
            "unnamed_keypoints": unnamed_keypoints,
            "warnings": warnings,
        }
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def _process_dataset_zip(zip_path: str, project_id: int, db, cancel_event=None,
                         source: str = "upload",
                         can_manage_schema: bool = False,
                         schema_policy: Optional[str] = None,
                         coco_files: Optional[list] = None) -> dict:
    """Import one archive into ``project_id``.

    ``coco_files`` is the manual COCO selection (plan §7.3): archive-relative
    POSIX names of the ``*.json`` payloads to parse, validated against the
    inspection token's candidate set before the call. ``None`` keeps the
    heuristic (:func:`_select_coco_files`) exactly as before. With an explicit
    selection the image set is narrowed to the frames those files reference, so
    a split the user did not pick contributes neither images nor annotations.
    """
    # resolve test-monkeypatchable limits
    _lim = _resolve_limits()
    _max_upload_bytes = _lim["MAX_UPLOAD_BYTES"]
    proj = db.query(Project).filter(Project.id == project_id,
                                     Project.is_deleted.is_(False)).first()
    if not proj:
        raise HTTPException(404, {"key": "error.projectNotFound", "fallback": "Project not found"})
    project_class = proj.object_class or DEFAULT_OBJECT_CLASS

    tmp_dir = tempfile.mkdtemp(prefix="pdb_import_", dir=IMPORT_DIR)
    try:
        try:
            with zipfile.ZipFile(zip_path) as z:
                _safe_extract_zip(z, tmp_dir)
        except (zipfile.BadZipFile, zlib.error):
            # A member payload that does not decompress is a malformed archive,
            # not a server error: a corrupt image in an inspected upload used to
            # answer 500 here, after the token was claimed (security audit P3).
            # The zip-bomb behaviour is untouched: the ratio check and the byte
            # caps still raise their own 400/413 before the copy.
            raise HTTPException(400, {"key": "error.invalidZip", "fallback": "Файл не является zip-архивом"})

        # Scan every candidate COCO file once and keep only its metadata:
        # format detection, split selection and the pose-dedupe decision share
        # it, and the payload itself is released per file (security-2 F-1).
        coco_paths, coco_summaries = _scan_coco_files(tmp_dir)
        if coco_paths:
            fmt, src = "coco", coco_paths[0]
        else:
            fmt, src = detect_format(tmp_dir)
        image_files_peek = _collect_image_files(tmp_dir)
        if not fmt and not image_files_peek:
            raise HTTPException(400, {"key": "error.emptyArchive", "fallback": "Архив пуст или не содержит данных"})
        if not fmt:
            fmt = "images_only"

        coco_selected_paths: list = []
        coco_skipped_paths: list = []
        if coco_files is not None:
            # Manual selection (plan §7.3). The names are matched against the
            # map this import's own scan just produced, so the request never
            # contributes a path: a name that is not in the map is refused, and
            # no join, normalise or stat ever runs on a request value.
            #
            # An empty explicit list is a refusal, not "no preference": with
            # ``coco_files=[]`` the image narrowing below keeps no frame and the
            # COCO parse then fell through to the ``src`` fallback, importing
            # the archive's first payload nobody named (security audit P2).
            #
            # Materialise once, before the empty check: a one-shot iterable
            # (generator, ``filter``, ``iter``) would otherwise be consumed by
            # the membership loop below and leave an empty selection that takes
            # the same ``src`` fallback (security audit 2, P2). After this line
            # the argument behaves exactly like the list it yields.
            coco_files = list(coco_files)
            if not coco_files:
                raise _coco_selection_empty()
            if fmt != "coco":
                raise _coco_selection_invalid()
            coco_by_name = _coco_paths_by_name(coco_paths, tmp_dir)
            for name in coco_files:
                if name not in coco_by_name:
                    raise _coco_selection_invalid()
            coco_selected_paths = [coco_by_name[name] for name in coco_files]
            chosen = set(coco_selected_paths)
            coco_skipped_paths = [path for path in coco_paths
                                  if path not in chosen]
            # Only the frames the chosen files reference: a user who picks two
            # splits did not ask for the third split's unannotated photos to
            # land in the project as bare images.
            chosen_stems: set = set()
            for path in coco_selected_paths:
                summary = coco_summaries.get(path) or {}
                chosen_stems |= set(summary.get("stems") or ())
            image_files_peek = [
                path for path in image_files_peek
                if _basename_no_ext(os.path.basename(path)) in chosen_stems]
        elif fmt == "coco":
            coco_selected_paths, coco_skipped_paths = _select_coco_files(
                coco_paths, summaries=coco_summaries)
        # A pose archive keeps every frame: its pHash is degenerate on the
        # letterboxed 640 image (owner decision, Round 2 delta).
        keep_pose_frames = _archive_carries_keypoints(
            fmt, src, tmp_dir, coco_selected_paths, coco_summaries)
        existing = (db.query(ImageModel)
                      .filter(ImageModel.project_id == project_id,
                              ImageModel.is_deleted.is_(False)).all())
        by_stem = {}
        for im in existing:
            stem, _ = _split_name_ext(im.filename)
            by_stem[stem.lower()] = im
        used_names = {fn for (fn,) in db.query(ImageModel.filename)
                                        .filter(ImageModel.project_id == project_id,
                                                ImageModel.is_deleted.is_(False))
                                        .all()}
        def _lsh_chunks(h_int):
            return [
                h_int & 0x3FF,
                (h_int >> 10) & 0x3FF,
                (h_int >> 20) & 0x3FF,
                (h_int >> 30) & 0x3FF,
                (h_int >> 40) & 0x3FF,
                (h_int >> 50) & 0x3FF,
                (h_int >> 60) & 0xF,
            ]

        _lsh_index = [dict() for _ in range(7)]
        _lsh_all = []
        for r in db.query(ImageModel.id, ImageModel.filename, ImageModel.phash).filter(
                ImageModel.project_id == project_id,
                ImageModel.is_deleted.is_(False),
                ImageModel.phash.isnot(None)).all():
            if r.phash and len(r.phash) >= 4:
                _h = _hex_to_int(r.phash)
                if _h < 0:
                    continue
                _entry = (r.id, r.filename, r.phash, _h)
                _lsh_all.append(_entry)
                for _i, _c in enumerate(_lsh_chunks(_h)):
                    _lsh_index[_i].setdefault(_c, []).append(_entry)

        def _find_dup_mem(ph):
            if not ph or len(ph) < 4:
                return None
            target_int = _hex_to_int(ph)
            if target_int < 0:
                return None
            _cands = set()
            for _i, _c in enumerate(_lsh_chunks(target_int)):
                for _entry in _lsh_index[_i].get(_c, ()):
                    _cands.add(id(_entry))
            for _entry in _lsh_all:
                if id(_entry) not in _cands:
                    continue
                if _hamming_int(target_int, _entry[3]) <= PHASH_DUPLICATE_THRESHOLD:
                    return (_entry[0], _entry[1], _entry[2])
            return None

        imported_images = 0
        skipped_duplicates = 0
        failed_images = 0
        pending = []

        def _flush_pending():
            nonlocal pending
            if not pending:
                return
            db.flush()
            for (im_x, path_x, stem_x) in pending:
                _queue_thumb(im_x.id, path_x)
                try:
                    from services.auto_blur_service import schedule_auto_blur
                    schedule_auto_blur(im_x.id, project_id)
                except Exception:
                    pass
                by_stem[stem_x] = im_x
            pending = []

        total_files = len(image_files_peek)
        for img_idx, img_path in enumerate(image_files_peek):
            if img_idx % 10 == 0:
                _update_import_progress(project_id, "process", img_idx, total_files, "Обработка изображений")

            # V10.4.1: проверка отмены до обработки каждого файла.
            if cancel_event and cancel_event.is_set():
                db.rollback()
                raise HTTPException(409, {"key": "error.importCancelled", "fallback": "Импорт отменён"})
            original_name = os.path.basename(img_path)
            # Проверяем имя до использования:
            # '..' как подстрока, NUL-байты, control-chars. Zip-slip уже
            # защищён, но имя с '..' проходило бы дальше как display_name.
            if not _is_simple_filename(original_name):
                failed_images += 1
                continue
            stem_l = _basename_no_ext(original_name)
            if stem_l in by_stem:
                # Уникализируем стем,
                # чтобы не терять файлы a.jpg / a.png с одинаковым стемом.
                _coll_n = 2
                _stem_new = f"{stem_l}__{_coll_n}"
                while _stem_new in by_stem:
                    _coll_n += 1
                    _stem_new = f"{stem_l}__{_coll_n}"
                log.warning("import: коллизия стема %r -> %r", stem_l, _stem_new)
                stem_l = _stem_new
            # одна картинка 500MB
            # съест память при Image.open → OOM. Проверяем размер до чтения.
            try:
                if os.path.getsize(img_path) > _max_upload_bytes:
                    failed_images += 1
                    continue
            except OSError:
                failed_images += 1
                continue
            try:
                with open(img_path, "rb") as f:
                    head = f.read(16)
                if not _detect_image_format(head):
                    failed_images += 1
                    continue
            except OSError:
                failed_images += 1
                continue
            # _open_image_safe
            # защищает от decompression bomb (DecompressionBombError
            # → HTTPException(413)), единообразно с загрузкой.
            try:
                with open(img_path, "rb") as _zf:
                    _zdata = _zf.read()
                pil = _open_image_safe(_zdata).convert("RGB")
            except HTTPException:
                failed_images += 1
                continue
            except Exception:
                failed_images += 1
                continue
            _orig_w, _orig_h = pil.size
            pil = letterbox(pil, FIXED_SIZE, LETTERBOX_FILL)
            new_fname = f"{uuid.uuid4().hex}.jpg"
            new_path = os.path.join(UPLOAD_DIR, new_fname)
            try:
                pil.save(new_path, "JPEG", quality=95)
            except Exception:
                failed_images += 1
                continue
            try:
                ph = phash_hex(new_path)
            except Exception:
                ph = ""
            if ph and not keep_pose_frames:
                dup = _find_dup_mem(ph)
                if dup:
                    _remove_file_safe(new_path)
                    skipped_duplicates += 1
                    continue
            display_name = sanitize_display_name(original_name, fallback=new_fname)
            unique_name = _unique_name_mem(display_name, used_names)
            try:
                fsize = os.path.getsize(new_path)
            except OSError:
                fsize = 0
            im = ImageModel(
                project_id=project_id, filename=unique_name, path=new_path,
                width=FIXED_SIZE[0], height=FIXED_SIZE[1],
                original_width=_orig_w, original_height=_orig_h,
                is_deleted=False, phash=ph or None, is_hard=False,
                created_at=utcnow(), file_size=fsize,
            )
            db.add(im)
            if ph and len(ph) >= 4:
                _h_new = _hex_to_int(ph)
                if _h_new >= 0:
                    _entry_new = (None, unique_name, ph, _h_new)
                    _lsh_all.append(_entry_new)
                    for _i, _c in enumerate(_lsh_chunks(_h_new)):
                        _lsh_index[_i].setdefault(_c, []).append(_entry_new)
            pending.append((im, new_path, stem_l))
            imported_images += 1
            if len(pending) >= BATCH_IMPORT_CHUNK:
                _flush_pending()
        _flush_pending()
        db.commit()
        _invalidate_phash_index(project_id)

        parsed = {}
        coco_selected: list = []
        coco_skipped: list = []
        coco_used: list = []
        incoming_schema: list = []
        incoming_edges: list = []
        unnamed_keypoints = False
        if fmt == "coco":
            selected, skipped = coco_selected_paths, coco_skipped_paths
            if not selected and src:
                # The size cap or a parse error dropped everything. The single
                # file detect_format accepted is only usable when it is within
                # the same cap: re-reading it here bypassed it (security-2 F-3).
                if _coco_file_within_cap(src):
                    selected = [src]
                else:
                    log.warning("import: %s is over the per-file size cap; "
                                "not parsed", os.path.basename(str(src)))
            def _rel(path: str) -> str:
                try:
                    return os.path.relpath(path, tmp_dir).replace(os.sep, "/")
                except ValueError:
                    return os.path.basename(path)
            coco_selected = [_rel(p) for p in selected]
            coco_skipped = [_rel(p) for p in skipped]
            category_meta: dict = {}
            for path in selected:
                # Re-read the selected files here: the scan kept only metadata,
                # so the peak stays one payload (security-2 F-1).
                data = _read_coco_json(path)
                if data is None:
                    continue
                file_boxes, file_meta = parse_coco_detailed(
                    path, default_label=project_class, data=data)
                coco_used.append(_rel(path))
                for stem, boxes in file_boxes.items():
                    parsed.setdefault(stem, []).extend(boxes)
                _merge_coco_categories(category_meta,
                                       file_meta.get("categories") or [])
                del data, file_boxes
            _dedupe_boxes(parsed)
            dominant = _select_dominant_category(list(category_meta.values()),
                                                 project_class)
            if dominant:
                incoming_schema = schema_from_coco_category(dominant)
                incoming_edges = edges_from_coco_category(dominant)
        elif fmt == "yolo":
            parsed, _yolo_meta = parse_yolo_detailed(
                tmp_dir, default_label=project_class)
            incoming_schema = schema_from_yolo(_yolo_meta)
            incoming_edges = edges_from_yolo(_yolo_meta)
            unnamed_keypoints = bool(_yolo_meta.get("unnamed_keypoints"))
        elif fmt == "cvat":
            from services.cvat_service import parse_cvat_xml
            parsed = parse_cvat_xml(src)
        elif fmt == "ls":
            parsed = parse_label_studio(src, default_label=project_class)

        # Schema first: the keypoint filter below reads the schema in effect.
        # Only a dataset whose annotations reach a project image may change the
        # project schema: an import that matches nothing must not mutate it.
        # The schema is project configuration guarded by ``project.manage``
        # (``PUT /api/projects/{id}/keypoint_schema``); ``annotation.write`` may
        # import but never rewrite it (S-1). ``schema_policy`` is the explicit
        # Phase 2 choice (ADR-0023); without it, or without the permission, the
        # Phase 1 behaviour is unchanged.
        policy = schema_policy if schema_policy in ("auto", "keep", "replace") else "auto"
        if not can_manage_schema:
            policy = "keep"
        matched_stems = [stem for stem in parsed if stem in by_stem]
        schema_state = ensure_project_schema(
            db, project_id, incoming_schema if matched_stems else [],
            policy=policy,
            edges=incoming_edges if matched_stems else None)
        valid_names = {row[0] for row in
                       get_keypoint_schema_for_project(db, project_id)}

        matched = 0
        added_anns = 0
        unmatched = []
        image_ids_to_clear = []
        anns_to_add = []
        for stem, boxes in parsed.items():
            im = by_stem.get(stem)
            if not im:
                unmatched.append(stem)
                continue
            image_ids_to_clear.append(im.id)
            for b in boxes:
                # Never use im.original_* for COCO/CVAT: their parser reports the
                # frame it normalised to, and a re-imported 640 export must stay
                # a no-op instead of being remapped twice.
                src_w = int(b.get("_src_w") or im.original_width or im.width or 0)
                src_h = int(b.get("_src_h") or im.original_height or im.height or 0)
                b = _remap_box_to_letterbox(b, src_w, src_h)
                new_ann = Annotation(
                    image_id=im.id,
                    x=max(0.0, min(1.0, b["x"])),
                    y=max(0.0, min(1.0, b["y"])),
                    w=max(0.0, min(1.0, b["w"])),
                    h=max(0.0, min(1.0, b["h"])),
                    label=b.get("label", project_class),
                    confidence=b.get("confidence"),
                    is_frozen=False,
                    animal_id=b.get("animal_id"),
                    behavior=b.get("behavior"),
                )
                anns_to_add.append((new_ann, b.get("keypoints", [])))
                added_anns += 1
            matched += 1

        # Replace the annotations of every image this import touched. Chunked so
        # the IN list stays bounded on a whole-project import.
        if image_ids_to_clear:
            for _id_chunk in _chunks(image_ids_to_clear, 500):
                _clear_ann_ids = [row.id for row in db.query(Annotation.id).filter(
                    Annotation.image_id.in_(_id_chunk)).all()]
                for _ann_chunk in _chunks(_clear_ann_ids, 500):
                    db.query(Keypoint).filter(
                        Keypoint.annotation_id.in_(_ann_chunk)
                    ).delete(synchronize_session=False)
                db.query(Annotation).filter(
                    Annotation.image_id.in_(_id_chunk)
                ).delete(synchronize_session=False)

        # One commit at the end (a partial import is worse than none); flush
        # every 500 annotations to keep the identity map small on 10k+ objects.
        keypoints_imported = 0
        keypoints_skipped_schema = 0
        for ann_chunk in _chunks(anns_to_add, 500):
            for new_ann, _kps in ann_chunk:
                db.add(new_ann)
            db.flush()
            for new_ann, kps in ann_chunk:
                seen: set = set()
                for kp in kps:
                    nm = str(kp.get("name", "")).strip()
                    if nm and nm in valid_names and nm not in seen:
                        seen.add(nm)
                        db.add(Keypoint(
                            annotation_id=new_ann.id,
                            name=nm,
                            x=max(0.0, min(1.0, float(kp.get("x", 0)))),
                            y=max(0.0, min(1.0, float(kp.get("y", 0)))),
                            visibility=max(0.0, min(1.0, float(kp.get("visibility", 1.0))))
                        ))
                        keypoints_imported += 1
                    else:
                        keypoints_skipped_schema += 1
            db.flush()
        db.commit()

        # The schema row decided above was only committed here. A concurrent
        # prediction that refilled the canonical override cache between that
        # write and this commit must not keep the pre-commit map (ADR-0025 §3).
        invalidate_canonical_cache(project_id)

        # Rows outside the schema in effect after the import. ``replace`` can
        # hide old points (they are never deleted or renamed, ADR-0022 §4), so
        # the response states how many instead of leaving it to the log.
        orphan_keypoints = count_orphan_keypoints(db, project_id, valid_names)

        try:
            from services.metrics import (
                imports_completed_total as _imp_metric,
                images_uploaded_total as _up_metric,
            )
            _imp_metric.labels(source=(source or "unknown")).inc()
            _up_metric.inc(int(imported_images or 0))
        except Exception:
            pass
        schema_backup = schema_state.get("backup_path")
        schema_backup_name = os.path.basename(schema_backup) if schema_backup else None
        log_status("success", "import",
                   f"Импорт проекта #{project_id}: формат {fmt}, класс «{project_class}», "
                   f"+{imported_images} фото, дубл. {skipped_duplicates}, "
                   f"рамок {added_anns}, точек {keypoints_imported} "
                   f"(вне схемы {keypoints_skipped_schema}), "
                   f"схема {schema_state.get('points', 0)} "
                   f"(создана {bool(schema_state.get('created'))}, "
                   f"заменена {bool(schema_state.get('replaced'))}, "
                   f"policy {policy}, "
                   f"backup {schema_backup_name or 'none'}), "
                   f"вне схемы после импорта {orphan_keypoints}, "
                   f"coco-файлов {len(coco_selected)}/{len(coco_skipped)}, "
                   f"не найдено {len(unmatched)}")
        return {"status": "ok", "format": fmt,
                "imported_images": imported_images,
                "skipped_duplicates": skipped_duplicates,
                "failed_images": failed_images,
                "matched_images": matched,
                "added_annotations": added_anns,
                "unmatched": unmatched[:50],
                "unmatched_count": len(unmatched),
                "keypoints_imported": keypoints_imported,
                "keypoints_skipped_schema": keypoints_skipped_schema,
                "schema_created": bool(schema_state.get("created")),
                "schema_replaced": bool(schema_state.get("replaced")),
                "schema_points": int(schema_state.get("points") or 0),
                "schema_backup": schema_backup_name,
                "orphan_keypoints": orphan_keypoints,
                "coco_files_selected": coco_selected,
                "coco_files_skipped": coco_skipped,
                "coco_files_used": coco_used,
                "unnamed_keypoints": unnamed_keypoints}

    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


IMPORT_PROGRESS = {}
