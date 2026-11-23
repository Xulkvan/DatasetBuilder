"""M4 motion + drag contracts (W3/W6).

These protect the rules that are invisible in a screenshot: the motion system
must read its durations from the token layer, the drag constants must stay the
ones in ``docs/design/motion-spec.md`` §3, the trash icon must be split so the
lid can move, and no component may bring back ``transition: all``.
"""
from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MOTION = ROOT / "js" / "motion.js"
GEOMETRY = ROOT / "js" / "features" / "drag-geometry.js"
DRAG = ROOT / "js" / "features" / "drag-trash.js"
M4 = ROOT / "js" / "features" / "m4.js"
VIEW = ROOT / "js" / "features" / "view-transition.js"
MAIN = ROOT / "js" / "main.js"
INDEX = ROOT / "index.html"
STYLE = ROOT / "style.css"
KIT = ROOT / "css" / "components.css"
I18N = ROOT / "i18n.js"


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def _without_comments(css: str) -> str:
    return re.sub(r"/\*.*?\*/", "", css, flags=re.S)


def _locale_block(text: str, name: str) -> str:
    match = re.search(rf"\n  {name}: \{{", text)
    assert match, f"{name}: block missing in i18n.js"
    start = match.end()
    depth = 1
    i = start
    while i < len(text):
        if text[i] == "{":
            depth += 1
        elif text[i] == "}":
            depth -= 1
            if depth == 0:
                return text[start:i]
        i += 1
    raise AssertionError(f"{name}: block has no closing brace")


def test_motion_module_exports_the_plan_contract():
    source = _read(MOTION)
    for name in ("duration", "ease", "animate", "flip", "prefersReducedMotion"):
        assert re.search(rf"export function {name}\b", source), (
            f"js/motion.js must export {name} (docs/16.0.0-plan.md §4 task 1)"
        )
    # One source of truth: the module reads tokens, it does not re-declare them.
    assert "--dur-" in source and "getPropertyValue" in source, (
        "js/motion.js must read duration tokens from the CSS custom properties"
    )
    assert "(prefers-reduced-motion: reduce)" in source, (
        "js/motion.js must own the exact reduced-motion media query"
    )


def test_reduced_motion_keeps_opacity_and_drops_travel():
    source = _read(MOTION)
    assert "opacity" in source, "reduced motion keeps opacity feedback"
    assert re.search(r"reduced", source), "animate() must accept a reduced-motion mode"


def test_drag_constants_are_pure_and_match_the_spec():
    source = _read(GEOMETRY)
    assert not re.search(r"^\s*import\s", source, re.M), (
        "drag-geometry.js must stay dependency-free so node --test can load it"
    )
    for constant, value in (
        ("DRAG_THRESHOLD", "6"),
        ("SNAP_DISTANCE", "24"),
        ("EDGE_ZONE", "12"),
        ("MAX_TILT", "1.5"),
    ):
        assert re.search(rf"export const {constant}\s*=\s*{value}\b", source), (
            f"{constant} must be {value} (motion-spec.md §3)"
        )


def test_drag_feature_is_wired_once_and_owns_no_globals():
    drag = _read(DRAG)
    assert "export function installDragTrash" in drag
    assert not re.search(r"\bwindow\.[A-Za-z_$][\w$]*\s*=(?!=)", drag), (
        "js/features/drag-trash.js must not create globals"
    )
    assert _read(VIEW).count("export function") >= 1, "view-transition.js ships a factory"
    main = _read(MAIN)
    assert main.count("import './features/m4.js';") == 1, (
        "js/main.js wires M4 with exactly one import"
    )
    wiring = _read(M4)
    assert "installDragTrash" in wiring and "installViewTransition" in wiring


def test_trash_icon_is_split_into_body_and_lid():
    html = _read(INDEX)
    for symbol in ("i-trash", "i-trash-body", "i-trash-lid"):
        assert f'<symbol id="{symbol}"' in html, f"sprite is missing #{symbol}"
    target = re.search(r'<button[^>]*id="trashToggleBtn".*?</button>', html, re.S)
    assert target, "#trashToggleBtn not found"
    body = target.group(0)
    assert 'href="#i-trash-body"' in body and 'href="#i-trash-lid"' in body, (
        "the bin target must reference body and lid separately so the lid can rotate"
    )
    assert 'href="#i-trash"' not in body, (
        "the bin target must not use the static composite icon"
    )


def test_lid_hinges_on_the_back_edge():
    css = _without_comments(_read(KIT))
    block = re.search(r"\.c-trash-target__lid\s*\{(.*?)\}", css, re.S)
    assert block, "components.css has no .c-trash-target__lid block"
    body = block.group(1)
    assert "transform-box: fill-box" in body, "the lid rotates around its own box"
    assert "transform-origin" in body, "the hinge needs an explicit origin"
    assert re.search(r"\.c-trash-target\.is-lid-open\s+\.c-trash-target__lid", css), (
        "the open state must rotate the lid"
    )


def test_no_transition_all_comes_back():
    for path in (STYLE, KIT):
        css = _without_comments(_read(path))
        assert "transition: all" not in css, f"{path.name} re-introduced `transition: all`"
        assert "transition:all" not in css, f"{path.name} re-introduced `transition:all`"


def test_motion_tokens_are_used_instead_of_literals():
    css = _without_comments(_read(KIT))
    popover = re.search(r"\.c-popover\s*\{(.*?)\}", css, re.S)
    assert popover, ".c-popover block missing"
    assert "var(--dur-normal)" in popover.group(1), (
        "motion-spec: a popover enters in --dur-normal (180ms)"
    )
    style = _without_comments(_read(STYLE))
    palette = re.search(r"\.command-palette-backdrop \.command-palette\s*\{(.*?)\}", style, re.S)
    assert palette, "command palette block missing"
    body = palette.group(1)
    assert "animation" not in body, (
        "motion-spec: the palette opens on a 100+/day keyboard action; M5 removed "
        "its entrance animation instead of shortening it"
    )
    assert "commandPaletteIn" not in style, "the palette keyframes must be deleted"
    assert "blur(20px) saturate(180%)" in body, (
        "DESIGN §4: glass is blur(20px) saturate(180%), not a heavier one-off"
    )
    assert "var(--radius-lg)" in body, "DESIGN §4: sheets and modals are radius 14"


def test_tour_spotlight_does_not_animate_layout():
    """AGENTS §4.4: no `top/left/width/height/box-shadow` transitions.

    The spotlight is a full-viewport shadow cutout; animating its box repaints
    the screen on every frame. The tour is a step change: snap the hole, let the
    tooltip explain the move with opacity/transform only.
    """
    css = _without_comments(_read(STYLE))
    block = re.search(r"\.tour-spotlight\s*\{(.*?)\}", css, re.S)
    assert block, ".tour-spotlight block missing"
    body = block.group(1)
    assert "transition:" not in body, (
        ".tour-spotlight must not transition its geometry or shadow (motion-spec §1)"
    )
    assert "_tourSpotlight.style.transition" not in _read(MAIN), (
        "the inline spotlight transition re-introduced the layout animation"
    )


def test_drag_reduced_motion_is_a_complete_mode():
    css = _without_comments(_read(KIT))
    block = re.search(
        r"@media \(prefers-reduced-motion: reduce\)\s*\{(.*?)\n\}", css, re.S)
    assert block, "components.css has no reduced-motion block"
    body = block.group(1)
    assert ".c-drag-ghost" in body, "the ghost must drop its tilt and scale"
    assert ".c-trash-target__lid" in body, "the lid must not rotate"
    assert "transform: none" in body
    assert ".c-trash-target.is-lid-open .c-trash-target__lid" in body, (
        "reduced motion still shows an open lid (a step, not a swing)"
    )
    assert "rotate(" not in body, "no rotation under reduced motion"


def test_new_i18n_keys_exist_in_both_locales_with_plurals():
    text = _read(I18N)
    ru = _locale_block(text, "ru")
    en = _locale_block(text, "en")
    for key in ("common.undo", "drag.trash.hint", "drag.move.hint"):
        assert f"'{key}'" in ru, f"{key} missing from RU"
        assert f"'{key}'" in en, f"{key} missing from EN"
    for suffix in ("one", "few", "many", "other"):
        key = f"drag.trash.count_{suffix}"
        assert f"'{key}'" in ru, f"{key} missing from RU"
        assert f"'{key}'" in en, f"{key} missing from EN"
