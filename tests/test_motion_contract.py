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
    # W6.1 (owner decision 2026-11-26, item 23): the palette is a solid dialog
    # surface, not glass. Glass stays on popovers, menus, tooltips and the ghost.
    assert "background: var(--surface-1)" in body, (
        "DESIGN §4: modals, sheets and the palette are solid --surface-1"
    )
    assert "1px solid var(--separator)" in body, (
        "DESIGN §4: a solid dialog keeps the hairline, not a glass border"
    )
    assert "var(--elev-3)" in body, "DESIGN §4: dialog elevation is --elev-3"
    assert "backdrop-filter" not in body, (
        "W6.1: no backdrop-filter on a dialog panel; only the scrim is blurred"
    )
    assert "var(--radius-lg)" in body, "DESIGN §4: sheets and modals are radius 14"


def test_dialog_panels_are_solid_and_only_the_scrim_is_blurred():
    """W6.1 (owner decision 2026-11-26, item 23).

    Settings, export, import, project, guide, versions, training, metrics,
    preview, confirmation and the palette read as one opaque material in both
    themes; the scrim is dim + 2px, the settings-modal treatment, so the app
    behind stays legible instead of being washed out by a 16–40px blur.
    """
    style = _without_comments(_read(STYLE))
    modal = re.search(r"^\.modal\s*\{(.*?)\}", style, re.M | re.S)
    assert modal, ".modal block missing"
    body = modal.group(1)
    assert "background: var(--surface-1)" in body
    assert "1px solid var(--separator)" in body
    assert "var(--elev-3)" in body
    assert "backdrop-filter" not in body, ".modal must not blur the app behind it"
    assert "glass-modal" not in body, "the glass tokens are gone from the modal"

    backdrop = re.search(r"^\.modal-backdrop\s*\{(.*?)\}", style, re.M | re.S)
    assert backdrop, ".modal-backdrop block missing"
    assert "background: var(--modal-backdrop)" in backdrop.group(1), (
        "the scrim keeps its dim tint"
    )
    assert "backdrop-filter: blur(2px)" in backdrop.group(1), (
        "the scrim is blurred 2px, not 16px"
    )
    assert "blur(16px)" not in style, "the old heavy scrim blur must be gone"

    kit = _without_comments(_read(KIT))
    for selector in (r"^\.c-modal\s*\{(.*?)\}", r"^\.c-sheet\s*\{(.*?)\}"):
        block = re.search(selector, kit, re.M | re.S)
        assert block, f"components.css has no {selector} block"
        panel = block.group(1)
        assert "background: var(--surface-1)" in panel
        assert "var(--separator)" in panel
        assert "var(--elev-3)" in panel
        assert "backdrop-filter" not in panel, "no glass on a kit dialog panel"

    sheet_backdrop = re.search(r"^\.c-sheet-backdrop\s*\{(.*?)\}", kit, re.M | re.S)
    assert sheet_backdrop, ".c-sheet-backdrop block missing"
    assert "backdrop-filter: blur(2px)" in sheet_backdrop.group(1), (
        "the sheet scrim matches the modal scrim (2px)"
    )


def test_legacy_modals_are_top_drop_sheets_and_alerts_pop():
    """W6.2 (owner decision 2026-11-26, item 24).

    A large dialog is a macOS-style top-drop (12px + 0.995 scale); a short
    decision (`#dialogModal`) keeps a subtle 0.98→1 pop with no travel and no
    bounce. Only transform/opacity animate, and the close mirrors the open.
    """
    style = _without_comments(_read(STYLE))
    assert re.search(r"@keyframes sheetDropIn\s*\{", style), "sheetDropIn keyframes missing"
    assert re.search(r"@keyframes sheetDropOut\s*\{", style), "sheetDropOut keyframes missing"
    assert "modalMaterialize" not in style, "the old scale-only enter is replaced"
    assert "modalDematerialize" not in style, "the old scale-only exit is replaced"

    drop_in = re.search(r"@keyframes sheetDropIn\s*\{(.*?)\}\s*\}", style, re.S)
    assert drop_in, "sheetDropIn body missing"
    body = drop_in.group(1)
    assert "translateY(-12px) scale(0.995)" in body
    assert "translateY(0) scale(1)" in body
    assert "opacity" in body

    assert re.search(
        r"\.modal-backdrop\.open \.modal\s*\{[^}]*animation:\s*sheetDropIn "
        r"var\(--dur-normal\) var\(--ease-emphasized\)", style), (
        "the sheet enter must read the motion tokens (180ms emphasized)"
    )
    assert re.search(
        r"\.modal-backdrop\.closing \.modal\s*\{[^}]*animation:\s*sheetDropOut "
        r"var\(--dur-normal\) var\(--ease-in\) forwards", style), (
        "the sheet exit mirrors the enter and holds opacity 0 until it is removed"
    )

    alert = re.search(r"@keyframes alertPop\s*\{(.*?)\}\s*\}", style, re.S)
    assert alert, "alertPop keyframes missing"
    assert "scale(0.98)" in alert.group(1) and "scale(1)" in alert.group(1), (
        "the alert scale stays subtle (0.98→1), never a bounce"
    )
    assert "translate" not in alert.group(1), (
        "the alert does not travel like a sheet"
    )
    assert re.search(r"#dialogModal \.modal\s*\{[^}]*animation:\s*alertPop", style), (
        "the confirmation dialog must override the sheet enter"
    )
    assert re.search(r"#dialogModal\.closing \.modal\s*\{[^}]*animation:\s*alertDismiss", style), (
        "the confirmation dialog must animate out, not freeze at opacity 0"
    )

    # Only transform/opacity: no layout property is animated by the dialogs.
    for block in (drop_in.group(0), alert.group(0)):
        for prop in ("height", "width", "top:", "left:", "box-shadow"):
            assert f"{prop}" not in block, f"dialog keyframes must not animate {prop}"


def test_kit_modal_mirrors_the_legacy_sheet():
    """W6.2 step 3: `.c-modal` (settings) uses the same 12px/0.995 top-drop for
    both open paths, so the stack the dialog is mounted on cannot change the
    motion."""
    kit = _without_comments(_read(KIT))
    panel = re.search(r"^\.c-modal\s*\{(.*?)\}", kit, re.M | re.S)
    assert panel, ".c-modal block missing"
    body = panel.group(1)
    assert "transform: translateY(-12px) scale(0.995);" in body, (
        "the closed kit modal sits 12px up at 0.995"
    )
    assert "opacity: 0;" in body
    assert "transform var(--dur-normal) var(--ease-emphasized)" in body
    assert "scale(0.98)" not in body, "the kit modal is a sheet, not an alert"

    for open_selector in (
        ".c-modal-backdrop.is-open .c-modal { transform: translateY(0) scale(1); opacity: 1; }",
        ".c-modal-backdrop.is-legacy-stack.open .c-modal "
        "{ transform: translateY(0) scale(1); opacity: 1; }",
    ):
        assert open_selector in kit, f"open state missing: {open_selector}"
    assert (
        ".c-modal-backdrop.is-legacy-stack.closing .c-modal "
        "{ transform: translateY(-12px) scale(0.995); opacity: 0; }"
    ) in kit, "the closing state must mirror the enter"


def test_kit_modal_renders_its_closed_frame_before_the_enter():
    """P1 regression (W6.2): a transition alone never produced an entrance.

    `js/ui.js::openModal` flips the backdrop from `display: none` to visible and
    adds the open class in the same task, so the browser only ever sees the
    final style: the four kit dialogs (settings, export and both imports)
    snapped open while the legacy sheets dropped in. `@starting-style` is what
    renders the closed frame once; if it is removed the dialogs silently lose
    their entrance again, so assert the rule and its values, not just the
    transition.
    """
    kit = _without_comments(_read(KIT))
    block = re.search(r"@starting-style\s*\{(.*?)\n\}", kit, re.S)
    assert block, "the kit dialogs declare no start frame"
    body = block.group(1)
    for selector in (
        ".c-modal-backdrop.is-open .c-modal",
        ".c-modal-backdrop.is-legacy-stack.open .c-modal",
    ):
        assert selector in body, f"the start frame must cover {selector}"
    assert "transform: translateY(-12px) scale(0.995);" in body, (
        "the first rendered frame is the closed top-drop state"
    )
    assert "opacity: 0;" in body
    assert ".c-modal-backdrop.is-open { opacity: 0; }" in body, (
        "the scrim fades in with the panel"
    )
    assert ".c-modal-backdrop.is-legacy-stack.open { opacity: 0; }" in body

    backdrop = re.search(r"^\.c-modal-backdrop\s*\{(.*?)\}", kit, re.M | re.S)
    assert backdrop, ".c-modal-backdrop block missing"
    assert "transition: opacity" in backdrop.group(1), (
        "the scrim needs a transition for its own start frame to fade"
    )
    assert ".c-modal-backdrop.is-legacy-stack.open { display: flex; opacity: 1; }" in kit, (
        "the open legacy-stack backdrop must resolve to opaque"
    )


def test_reduced_motion_keeps_fades_and_drops_dialog_travel():
    """motion-spec §4: modals and alerts fade only; no scale, no top-drop."""
    def reduced_blocks(css: str) -> str:
        blocks = re.findall(
            r"@media \(prefers-reduced-motion: reduce\)\s*\{(.*?)\n\}", css, re.S)
        assert blocks, "no reduced-motion block found"
        return "\n".join(blocks)

    body = reduced_blocks(_without_comments(_read(STYLE)))
    assert ".modal-backdrop.open .modal { animation: modalFadeIn" in body, (
        "the reduced legacy modal keeps the 80ms fade"
    )
    assert ".modal-backdrop.closing .modal { animation: modalFadeOut" in body
    assert "#dialogModal .modal { animation: modalFadeIn" in body, (
        "the id-specific alert rule must not keep its scale under reduced motion"
    )
    assert "#dialogModal.closing .modal { animation: modalFadeOut" in body

    kit_body = reduced_blocks(_without_comments(_read(KIT)))
    assert ".c-modal { transform: none; transition: opacity" in kit_body, (
        "the reduced kit modal is opacity-only"
    )
    for selector in (
        ".c-modal-backdrop.is-open .c-modal",
        ".c-modal-backdrop.is-legacy-stack.open .c-modal",
        ".c-modal-backdrop.is-legacy-stack.closing .c-modal",
    ):
        assert selector in kit_body, f"{selector} must drop its transform under reduced motion"
    assert re.search(r"@starting-style\s*\{[^}]*transform: none", kit_body), (
        "the start frame must not carry the top-drop under reduced motion"
    )
    assert ".c-modal-backdrop { transition: opacity var(--dur-instant) linear; }" in kit_body, (
        "the scrim fades 80ms with the panel, not 120ms"
    )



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
