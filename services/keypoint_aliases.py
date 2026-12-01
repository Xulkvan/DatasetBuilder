"""Canonical keypoint names for the behavior heuristics.

Every dataset spells the same anatomical point differently: ``nose`` / ``Snout``,
``withers`` / ``Left shoulder``, ``hoof_FL`` / ``l_paw`` / ``L_Front_Paw``. The
behavior rules in :mod:`services.behavior_service` are written against one
17-name vocabulary (``config.KEYPOINT_SCHEMA``); this module is the only place
that translates a dataset's names into it.

Pure functions: no database, no FastAPI, no configuration. A name that does not
match the table returns ``None`` - an unknown name must never be guessed into a
canonical point, because the heuristics would then fire on the wrong anatomy.

``kp_1`` / ``kp_2`` (a YOLO dataset without ``kpt_names``) deliberately return
``None``: the behavior stays ``no_visible_keypoints`` until the user renames the
points in the project schema editor. That is documented, not a defect.

ADR-0025 adds an explicit escape hatch: a schema point may carry
``"canonical": "<vocabulary name>"``. :func:`canonical_keypoints` consults that
map first, so a dataset whose names no heuristic recognises (``p1``, ``kp_3``)
can still feed the behavior rules without renaming a point. The map is built by
:mod:`services.keypoint_schema_service`; this module stays pure.
"""
from __future__ import annotations

import re
from typing import Any, Iterable

# The canonical vocabulary. A name that is already canonical maps to itself,
# which keeps the matcher identity for the default 17-point schema.
CANONICAL_NAMES = (
    "nose", "head_top", "ear_L", "ear_R", "neck", "withers", "mid_spine",
    "hip", "tail_base",
    "knee_FL", "hoof_FL", "knee_FR", "hoof_FR",
    "hock_RL", "hoof_RL", "hock_RR", "hoof_RR",
)

_CANONICAL_BY_LOWER = {name.lower(): name for name in CANONICAL_NAMES}

_LEFT_TOKENS = frozenset({"left", "l"})
_RIGHT_TOKENS = frozenset({"right", "r"})

_SEPARATORS = re.compile(r"[^a-z0-9]+")


def _tokens(name: str) -> list[str]:
    """Lower-case word tokens; ``_``/``-``/punctuation become separators."""
    return [t for t in _SEPARATORS.split(str(name or "").lower()) if t]


def _side(tokens: set[str]) -> str | None:
    if tokens & _LEFT_TOKENS:
        return "L"
    if tokens & _RIGHT_TOKENS:
        return "R"
    return None


def canonical_keypoint_name(name: str) -> str | None:
    """Map one dataset keypoint name to the canonical vocabulary, or ``None``.

    Priority follows the alias table in the import plan: a limb part
    (elbow/hand/foot/knee) wins over a body part, so ``Left knee`` becomes
    ``hock_RL`` and not the body point ``hip``.
    """
    raw = str(name or "").strip()
    if not raw:
        return None
    exact = _CANONICAL_BY_LOWER.get(raw.lower())
    if exact is not None:
        return exact

    tokens = _tokens(raw)
    if not tokens:
        return None
    token_set = set(tokens)
    side = _side(token_set)
    hind = bool(token_set & {"hind", "back", "rear"})

    if "snout" in token_set or "nose" in token_set:
        return "nose"
    if "head" in token_set:
        # "head", "head top", "top of head"
        return "head_top"
    if "ear" in token_set:
        return f"ear_{side}" if side else None
    if "neck" in token_set:
        return "neck"
    if token_set & {"withers", "shoulder"}:
        return "withers"

    # Limbs before the body, because "back" also qualifies a hind paw.
    if "elbow" in token_set:
        return f"knee_F{side}" if side else None
    if token_set & {"hand", "paw"}:
        if hind:
            return f"hoof_R{side}" if side else None
        return f"hoof_F{side}" if side else None
    if "foot" in token_set:
        # A bare "foot" on a pig dataset is a hind hoof (Mendeley, Bama).
        return f"hoof_R{side}" if side else None
    if token_set & {"knee", "stifle", "hock", "ankle"}:
        return f"hock_R{side}" if side else None

    if token_set & {"spine", "flank", "center", "centre", "back"}:
        return "mid_spine"
    if token_set & {"hip", "pelvis"}:
        return "hip"
    if "tail" in token_set:
        return "tail_base"
    return None


def resolve_canonical_name(value: Any) -> str | None:
    """A vocabulary name in its canonical spelling, or ``None``.

    Case-insensitive and whitespace-tolerant, so ``"Nose"`` and ``" nose "``
    both become ``"nose"``. Anything outside ``CANONICAL_NAMES`` returns
    ``None``: the behavior rules only know those 17 names, so an arbitrary
    string must never reach them (ADR-0025).
    """
    if not isinstance(value, str):
        return None
    return _CANONICAL_BY_LOWER.get(value.strip().lower())


def _field(point: Any, key: str, default: Any = None) -> Any:
    """Read one attribute from a dict payload or from an ORM ``Keypoint`` row."""
    if isinstance(point, dict):
        return point.get(key, default)
    return getattr(point, key, default)


def canonical_keypoints(keypoints: Iterable[Any], *,
                        aggregate: bool = True,
                        canonical_by_name: dict[str, str] | None = None
                        ) -> dict[str, tuple[float, float]]:
    """Group visible points by canonical name.

    Accepts dicts (``{"name", "x", "y", "visibility"}``) and ORM ``Keypoint``
    rows, so the import path and the databased behavior path share one matcher.

    ``canonical_by_name`` (ADR-0025) is the project's explicit override map from
    a schema point name to a vocabulary name. It wins over the name matcher;
    an unknown value in the map is ignored and the matcher runs instead.

    ``aggregate=True`` averages every visible point of one canonical name
    (``Left shoulder`` + ``Right shoulder`` -> ``withers``). ``aggregate=False``
    keeps the first visible point instead. Points below ``visibility`` 0.5 and
    names that are not canonical are dropped: an invisible or unknown point is
    not evidence.
    """
    grouped: dict[str, list[tuple[float, float]]] = {}
    for point in (keypoints or []):
        try:
            name = str(_field(point, "name", "") or "").strip()
            raw_visibility = _field(point, "visibility", 1.0)
            visibility = 1.0 if raw_visibility is None else float(raw_visibility)
            x = float(_field(point, "x", 0.0))
            y = float(_field(point, "y", 0.0))
        except (TypeError, ValueError):
            continue
        if not name or visibility < 0.5:
            continue
        canonical = None
        if canonical_by_name:
            canonical = resolve_canonical_name(canonical_by_name.get(name))
        if canonical is None:
            canonical = canonical_keypoint_name(name)
        if canonical is None:
            continue
        grouped.setdefault(canonical, []).append((x, y))

    out: dict[str, tuple[float, float]] = {}
    for canonical, values in grouped.items():
        if aggregate and len(values) > 1:
            count = len(values)
            out[canonical] = (sum(v[0] for v in values) / count,
                              sum(v[1] for v in values) / count)
        else:
            out[canonical] = values[0]
    return out
