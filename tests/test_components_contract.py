"""Component-kit contract for ``js/components`` and ``css/components.css``.

Protects the rules that are easy to break by accident when a new screen is
added: a factory must exist and be exported, the stylesheet must be loaded
after ``style.css``, every icon a screen references must exist in the sprite,
and neither the kit nor the feature modules may create globals or use
``title`` as a tooltip fallback.
"""
from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
COMPONENTS = ROOT / "js" / "components"
CSS = ROOT / "css" / "components.css"
INDEX = ROOT / "index.html"

FACTORIES = {
    "button.js": "createButton",
    "icon-button.js": "createIconButton",
    "field.js": "createField",
    "select.js": "createSelect",
    "segmented.js": "createSegmented",
    "switch.js": "createSwitch",
    "popover.js": "createPopover",
    "tooltip.js": "attachTooltip",
    "sheet.js": "createSheet",
    "modal.js": "createModal",
    "toast.js": "createToaster",
    "empty-state.js": "createEmptyState",
}

CSS_BLOCKS = (
    ".c-button",
    ".c-icon-button",
    ".c-field",
    ".c-select",
    ".c-segmented",
    ".c-switch",
    ".c-popover",
    ".c-modal",
    ".c-sheet",
    ".c-toast",
    ".c-empty-state",
    ".c-row",
)


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def test_every_component_module_exists_and_exports_its_factory():
    index = _read(COMPONENTS / "index.js")
    for filename, factory in FACTORIES.items():
        path = COMPONENTS / filename
        assert path.is_file(), f"missing component module: {filename}"
        assert f"export function {factory}" in _read(path), (
            f"{filename} must export {factory}"
        )
        assert factory in index, f"{factory} is not re-exported from index.js"


def test_kit_and_features_create_no_globals():
    pattern = re.compile(r"\bwindow\.([A-Za-z_$][\w$]*)\s*=(?!=)")
    # ADR-0018: the request de-duplicator wraps `fetch` on purpose and is the
    # only module allowed to do so.
    allowed = {("request-dedupe.js", "fetch")}
    for folder in (COMPONENTS, ROOT / "js" / "features"):
        for path in sorted(folder.glob("*.js")):
            found = set(pattern.findall(_read(path)))
            found -= {name for filename, name in allowed if filename == path.name}
            assert not found, f"{path.relative_to(ROOT)} assigns globals: {sorted(found)}"


def test_components_never_use_title_as_tooltip():
    for path in sorted(COMPONENTS.glob("*.js")):
        text = _read(path)
        assert "setAttribute('title'" not in text, (
            f"{path.name}: title is not a tooltip; use data-tooltip"
        )


def test_stylesheet_is_linked_after_style_css():
    html = _read(INDEX)
    style = html.find('href="/style.css"')
    kit = html.find('href="/css/components.css"')
    assert style > 0 and kit > style, (
        "css/components.css must be linked after style.css so the kit wins ties"
    )


def test_one_css_block_per_component():
    css = _read(CSS)
    for block in CSS_BLOCKS:
        assert re.search(rf"^{re.escape(block)}[\s{{,.:]", css, re.M), (
            f"css/components.css has no {block} block"
        )
    declarations = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    assert "!important" not in declarations, "the kit must never need !important"
    assert "transition: all" not in declarations, "explicit properties only"


LAYOUT_PROPS = (
    "width", "height", "top", "left", "right", "bottom",
    "margin", "padding", "box-shadow",
)


def test_kit_transitions_never_animate_layout():
    """AGENTS.md §4.4: interaction feedback animates transform/opacity/filter only.

    The segmented thumb is sized from the selected item's offset, so a
    `transition: width` turns every switch into a layout animation. Width is
    geometry: it lands in one frame while the thumb slides with `transform`.
    """
    # Blank comments while keeping their newlines so reported lines stay exact.
    declarations = re.sub(
        r"/\*.*?\*/",
        lambda match: "\n" * match.group(0).count("\n"),
        _read(CSS),
        flags=re.S,
    )
    offenders = []
    for match in re.finditer(r"transition(?:-property)?\s*:[^;]+;", declarations):
        value = match.group(0)
        for prop in LAYOUT_PROPS:
            if re.search(rf"(?<![\w-]){re.escape(prop)}(?![\w-])", value):
                line = declarations[: match.start()].count("\n") + 1
                offenders.append(f"line {line}: {value.strip()}")
                break
    assert not offenders, (
        "layout properties must not be transitioned (AGENTS §4.4): "
        + " | ".join(offenders)
    )


def test_every_icon_reference_exists_in_the_sprite():
    html = _read(INDEX)
    used = set(re.findall(r'<use href="#(i-[a-z0-9-]+)"', html))
    defined = set(re.findall(r'<symbol id="(i-[a-z0-9-]+)"', html))
    missing = used - defined
    assert not missing, f"icons referenced but not defined: {sorted(missing)}"
    assert len(defined) >= 50, "sprite should carry the W2 icon set"


def test_w2a_is_wired_once_from_main():
    main = _read(ROOT / "js" / "main.js")
    assert main.count("import './features/w2a.js';") == 1, (
        "js/main.js must wire the W2a feature with exactly one import"
    )


def test_w2a_modules_stay_one_purpose():
    """The split exists so W2b cannot grow w2a.js into a second monolith."""
    folder = ROOT / "js" / "features" / "w2a"
    expected = {
        "legacy.js",
        "save-indicator.js",
        "accessible-names.js",
        "sidebar-rows.js",
        "list-keyboard.js",
        "selection-restore.js",
        "keyboard-guard.js",
        "attr-bar.js",
    }
    assert expected <= {p.name for p in folder.glob("*.js")}, "a W2a module is missing"
    wiring = _read(ROOT / "js" / "features" / "w2a.js")
    assert len(wiring.splitlines()) <= 45, (
        "js/features/w2a.js is wiring only; put behaviour in ./w2a/*.js"
    )


def test_command_palette_list_stays_bounded_inside_the_dialog():
    """W2b gave the palette list `.c-popover--inline`, which resets the popover
    `max-height`/`overflow`. The command list is longer than the viewport, so the
    screen block must restore the scroll container or the palette clips."""
    block = re.search(
        r"\.command-palette \.command-list\s*\{(.*?)\}", _read(ROOT / "style.css"), re.S
    )
    assert block, ".command-palette .command-list is missing from style.css"
    body = block.group(1)
    assert "max-height" in body and "60vh" in body, (
        "the command list must keep a viewport-relative max-height"
    )
    assert re.search(r"overflow-y:\s*auto", body), (
        "the command list must scroll its own content"
    )


def test_password_forms_declare_a_username_field():
    """Chrome's password-manager audit (baseline defect #5).

    A form with a password input must also carry a username field, optionally
    hidden, or the browser cannot pair the credential with a login and reports
    an issue on every page load. ``changePasswordForm`` shipped without one
    after W2b; this test keeps the group at zero.
    """
    html = _read(INDEX)
    forms = re.findall(
        r'<form[^>]*\bid="([^"]+)"[^>]*>(.*?)</form>', html, flags=re.S
    )
    assert forms, "no forms found in index.html"
    offenders = []
    for form_id, body in forms:
        has_username = 'name="username"' in body or 'autocomplete="username"' in body
        if 'type="password"' in body and not has_username:
            offenders.append(form_id)
    assert not offenders, (
        "password forms need a username field for autofill: " + ", ".join(offenders)
    )
    # The login fields are generated at runtime, so the static scan cannot see them.
    auth = _read(ROOT / "js" / "features" / "w2b" / "auth-forms.js")
    assert "autocomplete: 'username'" in auth, (
        "the generated login form must declare a username field for autofill"
    )


def test_dynamic_i18n_keys_exist_with_their_plural_forms():
    """Plural keys are composed at runtime, so the contract test cannot see them."""
    i18n = _read(ROOT / "i18n.js")
    en_at = i18n.find("\n  en: {")
    ru, en = i18n[:en_at], i18n[en_at:]
    for key in (
        "trash.aria_one",
        "trash.aria_few",
        "trash.aria_many",
        "save.clean",
        "save.dirty",
    ):
        assert f"'{key}'" in ru, f"{key} missing from the RU dictionary"
        assert f"'{key}'" in en, f"{key} missing from the EN dictionary"
