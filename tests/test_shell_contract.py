"""Shell contract: the Apple Pro shell may move a command, never lose or clone it.

Phase 0 guardrail for ``docs/design/apple-pro-shell/``. The baseline is
``action-manifest.json`` captured from ``index.html`` on 2026-11-25; a shell
phase that drops an ``id``/``data-action``, duplicates a node or rebuilds the
primary button fails here before anyone looks at a screenshot.

Not asserted yet by Phase 3: ``#attrBar``/``#tagChipsBar`` inside ``#inspector``;
Phase 4 covers it below.

Deliberate scope: no DOM library. ``index.html`` is a single static file, so a
tag scan over ``pathlib``/``re`` is enough for the checks below.
"""
from __future__ import annotations

import json
import re
from collections import Counter
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
INDEX = ROOT / "index.html"
MANIFEST = ROOT / "docs" / "design" / "apple-pro-shell" / "action-manifest.json"

# Nodes that must survive every shell phase exactly once (inventory §7).
FROZEN_NODES = (
    "trashToggleBtn",
    "saveIndicator",
    "saveIndicatorText",
    "attrBar",
    "tagChipsBar",
)

# The toolbar inventory is fixed at 19 commands until the owner changes it.
TOOLBAR_COMMAND_COUNT = 19

_COMMENT_RE = re.compile(r"<!--.*?-->", re.S)
_TAG_RE = re.compile(r"<(/?)([a-zA-Z][\w:-]*)((?:[^>\"']|\"[^\"]*\"|'[^']*')*)>", re.S)
_ID_ATTR_RE = re.compile(r'\bid="([^"]*)"')
_ACTION_ATTR_RE = re.compile(r'\bdata-action="([^"]*)"')
_CLASS_ATTR_RE = re.compile(r'\bclass="([^"]*)"')

_VOID_TAGS = {
    "area", "base", "br", "col", "embed", "hr", "img", "input",
    "link", "meta", "param", "source", "track", "wbr",
}


def _html() -> str:
    return INDEX.read_text(encoding="utf-8")


def _markup() -> str:
    """``index.html`` without comments, so scoped scans see real nodes only."""
    return _COMMENT_RE.sub("", _html())


def _manifest() -> dict:
    return json.loads(MANIFEST.read_text(encoding="utf-8"))


def _entries(manifest: dict):
    """Yield ``(group, entry)`` for every dict entry; dynamic selectors are str."""
    for group, value in manifest.items():
        if not isinstance(value, list):
            continue
        for entry in value:
            if isinstance(entry, dict):
                yield group, entry


def _start_tag(html: str, element_id: str) -> re.Match[str]:
    for match in _TAG_RE.finditer(html):
        if match.group(1):  # closing tag
            continue
        if re.search(r'\bid="' + re.escape(element_id) + r'"', match.group(3)):
            return match
    raise AssertionError(f'index.html has no element with id="{element_id}"')


def _innards(html: str, element_id: str) -> str:
    """Inner HTML of the element carrying ``element_id`` (same-tag depth walk)."""
    return _inner_from_start(html, _start_tag(html, element_id))


def _inner_from_start(html: str, start: re.Match[str]) -> str:
    tag = start.group(2).lower()
    if tag in _VOID_TAGS or start.group(3).rstrip().endswith("/"):
        return ""

    depth = 1
    for match in _TAG_RE.finditer(html, start.end()):
        if match.group(2).lower() != tag:
            continue
        if tag in _VOID_TAGS or match.group(3).rstrip().endswith("/"):
            continue
        depth += -1 if match.group(1) else 1
        if depth == 0:
            return html[start.end():match.start()]
    raise AssertionError(f"<{tag}> is never closed")


def _start_tag_with_class(html: str, class_name: str) -> re.Match[str]:
    """First start tag whose class attribute contains ``class_name``."""
    for match in _TAG_RE.finditer(html):
        if match.group(1):
            continue
        classes = _CLASS_ATTR_RE.findall(match.group(3))
        if classes and class_name in classes[0].split():
            return match
    raise AssertionError(f'index.html has no element with class "{class_name}"')


def _attrs(html: str, element_id: str) -> str:
    return _start_tag(html, element_id).group(3)


def test_index_ids_are_unique():
    counts = Counter(_ID_ATTR_RE.findall(_html()))
    duplicates = {node_id: count for node_id, count in counts.items() if count > 1}
    assert not duplicates, f"duplicate ids in index.html: {duplicates}"
    assert "" not in counts, "index.html has an empty id attribute"


def test_manifest_ids_exist_exactly_once():
    counts = Counter(_ID_ATTR_RE.findall(_html()))
    manifest = _manifest()

    missing = [
        f"{group}/{entry['id']}"
        for group, entry in _entries(manifest)
        if entry.get("id") and entry["id"] not in counts
    ]
    duplicated = [
        f"{group}/{entry['id']}x{counts[entry['id']]}"
        for group, entry in _entries(manifest)
        if entry.get("id") and counts[entry["id"]] > 1
    ]

    assert not missing, f"manifest ids missing from index.html: {missing}"
    assert not duplicated, f"manifest ids duplicated in index.html: {duplicated}"


def test_manifest_actions_exist():
    counts = Counter(_ACTION_ATTR_RE.findall(_html()))
    manifest = _manifest()

    missing = [
        f"{group}/{entry['action']}"
        for group, entry in _entries(manifest)
        if entry.get("action") and entry["action"] not in counts
    ]
    assert not missing, f"manifest data-actions missing from index.html: {missing}"


@pytest.mark.parametrize("node_id", FROZEN_NODES)
def test_frozen_shell_node_exists_once(node_id: str):
    counts = Counter(_ID_ATTR_RE.findall(_html()))
    assert counts[node_id] == 1, f"#{node_id} appears {counts[node_id]} times"


def test_attr_bar_keeps_attr_actions_container():
    innards = _innards(_markup(), "attrBar")
    assert re.search(r'class="[^"]*\battr-actions\b', innards), (
        "#attrBar must keep an .attr-actions container: it is the action row "
        "that carries the validate button"
    )


def test_pipeline_button_is_the_primary():
    tokens = _CLASS_ATTR_RE.findall(_start_tag(_markup(), "pipelineBtn").group(3))
    classes = set(tokens[0].split()) if tokens else set()
    assert "c-button--primary" in classes, (
        f"#pipelineBtn must carry c-button--primary, found {sorted(classes)}"
    )


def test_toolbar_manifest_has_19_commands():
    toolbar = _manifest()["toolbar"]
    assert len(toolbar) == TOOLBAR_COMMAND_COUNT, (
        f"action-manifest.json lists {len(toolbar)} toolbar commands, "
        f"the inventory says {TOOLBAR_COMMAND_COUNT}"
    )


def test_every_toolbar_command_is_in_index_html():
    markup = _markup()
    ids = Counter(_ID_ATTR_RE.findall(markup))
    actions = Counter(_ACTION_ATTR_RE.findall(markup))

    missing: list[str] = []
    duplicated: list[str] = []
    detached: list[str] = []

    for entry in _manifest()["toolbar"]:
        node_id = entry.get("id")
        action = entry.get("action")

        if node_id:
            if node_id not in ids:
                missing.append(node_id)
                continue
            if ids[node_id] > 1:
                duplicated.append(node_id)
            if action:
                # The id and its action must stay on the same node: a moved
                # wrapper that swallows the click would still pass a bare
                # presence check.
                if f'data-action="{action}"' not in _start_tag(markup, node_id).group(0):
                    detached.append(f"{node_id} -> {action}")
        elif action and action not in actions:
            missing.append(f"data-action={action}")

    assert not missing, f"toolbar commands missing from index.html: {missing}"
    assert not duplicated, f"toolbar command ids duplicated: {duplicated}"
    assert not detached, f"toolbar id and data-action are on different nodes: {detached}"


# --------------------------------------------------------------------------
# Phase 2 — toolbar composition: More is a container, the centre has
# permanent and optional nodes, and no command is lost or duplicated.
# --------------------------------------------------------------------------

MORE_TRIGGER = "toolbarMoreBtn"
MORE_MENU = "toolbarMoreMenu"
MORE_GROUP = "toolbarMoreGroup"

# Tour targets (D19): they must never be optional.
PERMANENT_IDS = ("autolabelBtn", "skeletonModeBtn")
OPTIONAL_IDS = ("samBtn", "freezeBtn", "hardBtn")


def _toolbar_innards() -> str:
    """Inner HTML of ``header.c-toolbar`` (comments stripped)."""
    return _inner_from_start(_markup(), _start_tag_with_class(_markup(), "c-toolbar"))


def _zone_innards(class_name: str) -> str:
    markup = _markup()
    return _inner_from_start(markup, _start_tag_with_class(markup, class_name))


def test_more_trigger_and_menu_exist_once():
    counts = Counter(_ID_ATTR_RE.findall(_html()))
    assert counts[MORE_TRIGGER] == 1, f"#{MORE_TRIGGER} appears {counts[MORE_TRIGGER]} times"
    assert counts[MORE_MENU] == 1, f"#{MORE_MENU} appears {counts[MORE_MENU]} times"
    assert counts[MORE_GROUP] == 1, f"#{MORE_GROUP} appears {counts[MORE_GROUP]} times"


def test_more_trigger_is_not_a_command():
    attrs = _attrs(_markup(), MORE_TRIGGER)
    assert not re.search(r"\bdata-action\s*=", attrs), (
        "#toolbarMoreBtn is a container trigger, not a command: no data-action"
    )
    assert 'aria-haspopup="menu"' in attrs
    assert f'aria-controls="{MORE_MENU}"' in attrs
    assert 'aria-expanded="false"' in attrs, "#toolbarMoreBtn starts collapsed"


def test_more_menu_is_a_menu_inside_the_toolbar():
    attrs = _attrs(_markup(), MORE_MENU)
    assert 'role="menu"' in attrs, "#toolbarMoreMenu must be role=menu"
    assert re.search(r"(?<![\w-])hidden(?:[\s/>]|$)", attrs), (
        "#toolbarMoreMenu must be hidden by default, not inline-styled"
    )
    toolbar = _toolbar_innards()
    assert f'id="{MORE_MENU}"' in toolbar, (
        "#toolbarMoreMenu must live inside header.c-toolbar: the global box "
        "deselect in js/main.js ignores .toolbar"
    )
    assert f'id="{MORE_GROUP}"' in _innards(_markup(), MORE_MENU), (
        f"#{MORE_GROUP} must be inside #{MORE_MENU}"
    )


def test_more_group_holds_manifest_more_commands():
    group = _innards(_markup(), MORE_GROUP)
    entries = [e for e in _manifest()["toolbar"] if e.get("destination") == "more"]
    assert len(entries) == 8, f"manifest lists {len(entries)} More commands, expected 8"

    missing = [
        entry["action"]
        for entry in entries
        if f'data-action="{entry["action"]}"' not in group
    ]
    assert not missing, f"More destinations missing from #{MORE_GROUP}: {missing}"


def test_more_commands_left_the_center_and_trailing_zones():
    center = _zone_innards("c-toolbar__center")
    trailing = _zone_innards("c-toolbar__trailing")
    leaked = []
    for entry in _manifest()["toolbar"]:
        if entry.get("destination") != "more":
            continue
        needle = f'data-action="{entry["action"]}"'
        if needle in center or needle in trailing:
            leaked.append(entry["action"])
    assert not leaked, f"More-only commands still in center/trailing: {leaked}"


def test_toolbar_center_marks_permanent_and_optional_nodes():
    markup = _markup()
    for node_id in PERMANENT_IDS:
        assert 'data-toolbar="permanent"' in _attrs(markup, node_id), (
            f"#{node_id} is a tour target and must be data-toolbar=permanent"
        )
    save_wrap = _start_tag_with_class(markup, "save-wrap").group(3)
    assert 'data-toolbar="permanent"' in save_wrap, (
        "the save group is a tour target and must be data-toolbar=permanent"
    )

    for node_id in OPTIONAL_IDS:
        attrs = _attrs(markup, node_id)
        assert 'data-toolbar="optional"' in attrs, (
            f"#{node_id} may overflow and must be data-toolbar=optional"
        )
        assert "optional" in _CLASS_ATTR_RE.findall(attrs)[0].split()
        assert 'data-toolbar="permanent"' not in attrs, (
            f"#{node_id} cannot be both permanent and optional"
        )


def test_more_trigger_follows_the_primary():
    markup = _markup()
    assert markup.find(f'id="pipelineBtn"') < markup.find(f'id="{MORE_TRIGGER}"'), (
        "#pipelineBtn must come before #toolbarMoreBtn in the trailing group"
    )


def test_primary_is_the_only_accent_fill_in_the_toolbar():
    toolbar = _toolbar_innards()
    primaries = re.findall(r'class="[^"]*\bc-button--primary\b[^"]*"', toolbar)
    assert len(primaries) == 1, f"toolbar has {len(primaries)} primary buttons"
    assert 'id="pipelineBtn"' in toolbar


def test_dense_toolbar_has_no_keyboard_chips():
    assert "c-button__kbd" not in _toolbar_innards(), (
        "shortcut chips belong in tooltips, the More menu and the shortcut "
        "sheet, not in the dense toolbar"
    )


def test_more_items_carry_no_inline_styles():
    group = _innards(_markup(), MORE_GROUP)
    styled = [
        match.group(0)[:80]
        for match in _TAG_RE.finditer(group)
        if re.search(r'\bstyle="', match.group(3))
    ]
    assert not styled, f"inline styles inside #{MORE_GROUP}: {styled}"


def test_more_rows_use_menu_item_roles():
    """A role="menu" popup must own menuitem children, not bare buttons."""
    group = _innards(_markup(), MORE_GROUP)
    rows = [
        match for match in _TAG_RE.finditer(group)
        if not match.group(1)
        and _CLASS_ATTR_RE.findall(match.group(3))
        and "c-toolbar__more-item" in _CLASS_ATTR_RE.findall(match.group(3))[0].split()
    ]
    assert len(rows) == 8, f"#{MORE_GROUP} holds {len(rows)} static rows, expected 8"
    without_role = [
        match.group(0)[:70]
        for match in rows
        if not re.search(r'role="menuitem(?:checkbox)?"', match.group(3))
    ]
    assert not without_role, f"More rows without a menuitem role: {without_role}"

    focus = _attrs(_markup(), "focusModeBtn")
    assert 'role="menuitemcheckbox"' in focus
    assert 'aria-checked="false"' in focus, (
        "a menuitemcheckbox exposes state with aria-checked, not aria-pressed"
    )


def test_every_toolbar_action_is_unique():
    counts = Counter(_ACTION_ATTR_RE.findall(_markup()))
    duplicated = [
        entry["action"]
        for entry in _manifest()["toolbar"]
        if entry.get("action") and counts[entry["action"]] > 1
    ]
    assert not duplicated, f"toolbar data-actions duplicated in index.html: {duplicated}"


# --------------------------------------------------------------------------
# Phase 2 audit fixes (P1-01, P1-02): the More menu mirrors state and never
# owns it, and the migrated popovers are closed through their owner.
# --------------------------------------------------------------------------

TOOLBAR_OVERFLOW_JS = ROOT / "js" / "features" / "toolbar-overflow.js"
MENUS_JS = ROOT / "js" / "features" / "w2b" / "menus.js"


def _js(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def test_focus_mode_keeps_its_owner_state_attribute():
    """js/theme.js writes aria-pressed on focusModeBtn; markup must keep it."""
    attrs = _attrs(_markup(), "focusModeBtn")
    assert 'aria-pressed="false"' in attrs, (
        "#focusModeBtn must keep aria-pressed: js/theme.js owns that state"
    )


def test_more_menu_mirrors_state_instead_of_owning_it():
    """aria-checked is a mirror: never read it back, never drop aria-pressed."""
    source = _js(TOOLBAR_OVERFLOW_JS)
    assert "node.removeAttribute('aria-pressed')" not in source, (
        "the More menu must not remove the owner's aria-pressed"
    )
    assert "getAttribute('aria-checked') === 'true'" not in source, (
        "a stale aria-checked must not be read as the pressed state"
    )


def test_more_closes_the_migrated_popovers():
    """Export/bulk/file are c-popovers: More must close them through their owner."""
    overflow = _js(TOOLBAR_OVERFLOW_JS)
    assert "export function closeMenuPopovers()" in _js(MENUS_JS), (
        "js/features/w2b/menus.js must expose the shared close path"
    )
    assert "import { closeMenuPopovers }" in overflow
    assert "closeMenuPopovers();" in overflow, (
        "opening More must close the migrated menus (no pointerdown on keyboard)"
    )


# --------------------------------------------------------------------------
# Phase 3 — rail and floating panels. Rail buttons are chrome (no data-action);
# the panel nodes are the live .brand / .sidebar-body, and the single trash
# wrapper moves between the Projects header and the rail slot.
# --------------------------------------------------------------------------

SHELL_RAIL = "shellRail"
RAIL_PANEL_TARGETS = ("home", "projects", "upload", "images")
# Nodes the rail/panel split must not duplicate or rebuild.
PHASE3_UNIQUE_IDS = (
    "shellRail",
    "projectSidebar",
    "brandPanel",
    "brandTitle",
    "sidebarBodyPanel",
    "projectsSection",
)
FROZEN_MODULES = (
    "js/features/view-transition.js",
    # js/features/drag-trash.js was unfrozen by W3.1 (item 9): the list Delete
    # handler now yields to a selected annotation box, so keyboard.js removes
    # the box and the image stays in the list. W5.2 (owner decision 2026-11-26,
    # item 12) keeps it unfrozen: the park now flips above the bin and is
    # clamped to the viewport. drag-geometry.js stays frozen.
    "js/features/drag-geometry.js",
    "js/features/w2a/save-indicator.js",
    "js/features/w2a/attr-bar.js",
    "js/features/w2a/sidebar-rows.js",
    "js/features/w2a/list-keyboard.js",
    "js/features/w2b/trash-view.js",
)
FROZEN_BASELINE = "3c76a31"
SHELL_CSS = ROOT / "css" / "shell.css"


def test_rail_holds_four_panels_and_the_trash_slot():
    markup = _markup()
    rail = _innards(markup, SHELL_RAIL)

    targets = re.findall(r'data-rail-target="([^"]+)"', rail)
    assert targets == list(RAIL_PANEL_TARGETS), (
        f"rail targets are {targets}, expected {list(RAIL_PANEL_TARGETS)} top to bottom"
    )
    assert 'data-rail-slot="trash"' in rail, (
        "the rail needs a slot for the existing .sidebar-trash wrapper"
    )
    assert "railExpandBtn" not in rail, (
        "the toolbar toggle is the only expand control: the rail has no expand button"
    )

    counts = Counter(_ID_ATTR_RE.findall(markup))
    assert counts["trashToggleBtn"] == 1, (
        "the trash button is moved into the rail slot at runtime, never copied: "
        "the static document keeps it in the Projects header for the expanded default"
    )


def test_rail_buttons_are_chrome_not_commands():
    rail = _innards(_markup(), SHELL_RAIL)
    buttons = [
        match for match in _TAG_RE.finditer(rail)
        if not match.group(1) and "data-rail-target=" in match.group(3)
    ]
    assert len(buttons) == 4, f"rail has {len(buttons)} panel buttons, expected 4"

    for match in buttons:
        attrs = match.group(3)
        label = re.search(r'data-rail-target="([^"]+)"', attrs)
        name = label.group(1) if label else "?"
        assert not re.search(r"\bdata-action\s*=", attrs), (
            f"rail button {name} is chrome: it must not introduce a new data-action"
        )
        assert "aria-label=" in attrs or "data-i18n-aria-label=" in attrs, (
            f"rail button {name} needs an accessible name"
        )
        assert "data-tooltip=" in attrs or "data-i18n-tooltip=" in attrs, (
            f"rail button {name} needs a tooltip"
        )
        assert "aria-controls=" in attrs, f"rail button {name} needs aria-controls"
        assert 'aria-expanded="false"' in attrs, (
            f"rail button {name} starts collapsed"
        )
        assert "c-rail__button" in attrs


def test_phase3_ids_exist_exactly_once():
    counts = Counter(_ID_ATTR_RE.findall(_html()))
    for node_id in PHASE3_UNIQUE_IDS:
        assert counts[node_id] == 1, f"#{node_id} appears {counts[node_id]} times"


def test_panel_nodes_are_the_live_sidebar_children():
    markup = _markup()
    aside = _innards(markup, "projectSidebar")
    assert 'id="brandPanel"' in aside
    assert 'id="sidebarBodyPanel"' in aside
    brand = _innards(markup, "brandPanel")
    assert 'id="brandTitle"' in brand, "the home panel is labelled by #brandTitle"
    body = _innards(markup, "sidebarBodyPanel")
    assert 'id="projectsSection"' in body, (
        "the Projects section keeps its live id inside .sidebar-body"
    )
    assert 'id="uploadSection"' in body
    assert 'id="imagesSection"' in body


def test_trash_wrapper_is_a_single_node():
    markup = _markup()
    counts = Counter(_ID_ATTR_RE.findall(markup))
    assert counts["trashToggleBtn"] == 1
    assert counts["trashBadge"] == 1
    assert len(re.findall(r'class="[^"]*\bsidebar-trash\b', markup)) == 1, (
        "the .sidebar-trash wrapper must exist once: JS moves it, never clones it"
    )


def test_sidebar_toggle_is_wired_not_disabled():
    attrs = _attrs(_markup(), "sidebarToggleBtn")
    assert not re.search(r"(?<![\w-])disabled(?:[\s/>]|$)", attrs), (
        "#sidebarToggleBtn must not be a dead control"
    )
    assert 'aria-controls="projectSidebar"' in attrs
    assert 'aria-expanded="true"' in attrs
    assert "data-tooltip=" in attrs or "data-i18n-tooltip=" in attrs


def test_attr_bar_and_tags_moved_into_the_inspector():
    """Phase 4: the live nodes live in #inspector, never copied into it.

    W4.1 (item 5): both sit inside the single scroll wrapper, in that order.
    """
    markup = _markup()
    main = _innards(markup, "mainContent")
    assert 'id="attrBar"' not in main, "#attrBar moved out of .main in Phase 4"
    assert 'id="tagChipsBar"' not in main, "#tagChipsBar moved out of .main in Phase 4"

    inspector = _innards(markup, "inspector")
    scroll = _innards(markup, "inspectorScroll")
    assert 'id="attrBar"' in inspector, "#attrBar must live inside #inspector"
    assert 'id="tagChipsBar"' in inspector, "#tagChipsBar must live inside #inspector"
    for node_id in ("attrBar", "tagChipsBar"):
        assert f'id="{node_id}"' in scroll, (
            f"#{node_id} must live inside #inspectorScroll: the wrapper is the "
            "pane's only scroller"
        )
    assert scroll.find('id="attrBar"') < scroll.find('id="tagChipsBar"'), (
        "tags are the last block: #tagChipsBar comes after #attrBar"
    )
    attrs = _attrs(markup, "inspectorScroll")
    assert "c-inspector__scroll" in attrs



def test_rail_icons_exist():
    html = _html()
    assert 'id="i-home"' in html, "the rail home button needs a real sprite symbol"
    assert 'id="i-upload"' in html, "the rail upload button needs a real sprite symbol"


def test_shell_css_has_rail_panel_states_and_no_new_debt():
    raw = SHELL_CSS.read_text(encoding="utf-8")
    css = re.sub(r"/\*.*?\*/", "", raw, flags=re.S)
    assert ".c-rail" in css
    assert 'html[data-shell-mode="rail"]' in css
    assert 'data-rail-panel="home"' in css
    assert 'data-tour-expanded="1"' in css
    assert 'data-instant="1"' in css
    assert "!important" not in css
    assert "transition: all" not in css
    assert not re.search(r"#[0-9a-fA-F]{3,8}\b", css), "shell.css must use tokens, not raw hex"


WORKSPACE_SHELL_JS = ROOT / "js" / "features" / "workspace-shell.js"


def test_workspace_shell_is_imported_and_installs():
    """The rail must not become a dead control if the side-effect import is lost."""
    main = _js(ROOT / "js" / "main.js")
    assert "import './features/workspace-shell.js'" in main, (
        "js/main.js must import the one side-effect module that owns the shell state"
    )
    source = _js(WORKSPACE_SHELL_JS)
    assert "export function installWorkspaceShell" in source
    assert "installWorkspaceShell();" in source, (
        "the module must install itself at import time (or on DOMContentLoaded)"
    )
    assert "html.dataset.shellReady = '1'" in source, "install must be idempotent"


def test_instant_open_disables_the_panel_animation():
    """The trash pre-hook must not race the panel enter animation.

    The panel rule sets the `animation` shorthand at a higher specificity than a
    bare `html[data-instant="1"] .c-sidebar …` selector, so the instant rule
    needs at least the same weight and must declare `animation: none`.
    """
    css = re.sub(r"/\*.*?\*/", "", SHELL_CSS.read_text(encoding="utf-8"), flags=re.S)
    block = re.search(
        r'html\[data-instant="1"\]\[data-shell-mode="rail"\][^{]*\{[^}]*animation:\s*none',
        css,
        re.S,
    )
    assert block, (
        "the data-instant rule must outrank the rail-panel animation and set "
        "animation: none"
    )


def test_escape_guard_does_not_stick_on_a_closed_class_menu():
    """A hidden `.class-search-menu` node survives project modals; it must be gated."""
    source = _js(WORKSPACE_SHELL_JS)
    assert "'.class-search-menu:not([hidden])'" in source
    assert "'.class-search-menu'," not in source, (
        "a bare .class-search-menu guard matches a hidden survivor forever and "
        "stops Escape from closing rail panels"
    )


def test_focus_first_skips_controls_hidden_by_the_panel_section():
    """Projects comes first in DOM order but is hidden in the Images/Upload panel."""
    source = _js(WORKSPACE_SHELL_JS)
    assert "querySelectorAll(selector)" in source, (
        "focusFirst must walk candidates, not trust the first DOM match"
    )
    assert "offsetParent !== null" in source


def test_tour_expansion_moves_trash_and_updates_toggle_state():
    source = _js(WORKSPACE_SHELL_JS)
    assert "moveTrash('expanded')" in source, (
        "the tour shows the expanded sidebar; the trash must be visible there"
    )
    assert "data-tour-expanded" in source
    assert "syncAria();" in source


def test_rail_panel_hides_the_other_sections_at_id_specificity():
    """#imagesSection has a legacy ID rule (`display:flex`); a class hide loses."""
    css = re.sub(r"/\*.*?\*/", "", SHELL_CSS.read_text(encoding="utf-8"), flags=re.S)
    for node_id in ("#projectsSection", "#uploadSection", "#imagesSection"):
        assert re.search(
            rf'html\[data-shell-mode="rail"\][^{{}}]*{re.escape(node_id)}[^{{}}]*\{{\s*display:\s*none',
            css,
        ), f"the rail panel must hide {node_id} with an id-specific selector"


DIALOG_SHELL_JS = ROOT / "js" / "features" / "w2b" / "dialog-shell.js"


def test_overlay_selector_closes_panels_for_kit_legacy_dialogs():
    """Kit dialogs are mounted as `.c-modal-backdrop.is-legacy-stack` and opened
    with the legacy `.open` class. If the overlay list misses them, the rail
    panel stays open under the dialog and the first Escape closes the panel
    instead of the dialog (Phase 3 audit P1-01)."""
    assert "is-legacy-stack" in _js(DIALOG_SHELL_JS), (
        "dialog-shell.js is expected to mark kit dialogs as is-legacy-stack"
    )
    shell = _js(WORKSPACE_SHELL_JS)
    overlay = re.search(r"const OVERLAY_SELECTOR = \[(.*?)\]\.join", shell, re.S)
    assert overlay, "workspace-shell.js must keep OVERLAY_SELECTOR as a joined list"
    assert "'.c-modal-backdrop.is-legacy-stack.open'" in overlay.group(1), (
        "the kit dialog open state (.c-modal-backdrop.is-legacy-stack.open) must "
        "close the rail panel: otherwise it stays open and steals the first Escape"
    )


@pytest.mark.parametrize("relative_path", FROZEN_MODULES)
def test_frozen_modules_are_unchanged(relative_path: str):
    """Frozen trash/save/attr/list modules must match the Phase 2 baseline."""
    path = ROOT / relative_path
    assert path.is_file(), f"{relative_path} is missing"
    if not (ROOT / ".git").exists():
        pytest.skip("not a git checkout: report the frozen-file check instead")

    import subprocess

    try:
        result = subprocess.run(
            ["git", "show", f"{FROZEN_BASELINE}:{relative_path}"],
            cwd=ROOT,
            capture_output=True,
            text=True,
            encoding="utf-8",
        )
    except OSError:
        pytest.skip("git is not available in this environment")
    if result.returncode != 0:
        pytest.skip(f"baseline {FROZEN_BASELINE} is not available")
    assert (
        path.read_text(encoding="utf-8").replace("\r\n", "\n")
        == result.stdout.replace("\r\n", "\n")
    ), f"{relative_path} is frozen and must not change in Phase 3"

# --------------------------------------------------------------------------
# Phase 4 — trailing inspector and tags. The pane moves the live #attrBar and
# #tagChipsBar into the trailing column, splits the bar into sections and adds a
# resize divider and a chrome toggle. No command is added.
# W4 (2026-11-26 owner decision, items 14b/30/19): the title bar, the close
# button, the empty state and the More-menu chrome row are removed; the toolbar
# toggle is the only control. W4.1 adds the one scroll wrapper.
# --------------------------------------------------------------------------

INSPECTOR_JS = ROOT / "js" / "features" / "inspector-shell.js"
INSPECTOR_GUARDS_JS = ROOT / "js" / "features" / "inspector-guards.js"
INSPECTOR_UID = (
    "inspector",
    "inspectorScrim",
    "inspectorResizer",
    "inspectorScroll",
    "inspectorToggleBtn",
)
ATTR_SECTION_IDS = (
    "attrSectionObject",
    "attrSectionQuick",
    "attrSectionDisplay",
    "attrSectionActions",
    "reviewSection",
)


def _class_occurrences(html: str, class_name: str) -> list[str]:
    """Start tags inside ``html`` whose class list contains ``class_name``.

    A plain regex boundary would count ``c-inspector__section-title`` as a
    ``c-inspector__section``; token comparison does not.
    """
    found = []
    for match in _TAG_RE.finditer(html):
        if match.group(1):
            continue
        tokens = _CLASS_ATTR_RE.findall(match.group(3))
        if tokens and class_name in tokens[0].split():
            found.append(match.group(0))
    return found


def test_inspector_pane_ids_exist_exactly_once():
    counts = Counter(_ID_ATTR_RE.findall(_html()))
    for node_id in INSPECTOR_UID:
        assert counts[node_id] == 1, f"#{node_id} appears {counts[node_id]} times"


def test_inspector_is_labelled_and_open_by_default():
    html = _markup()
    attrs = _attrs(html, "inspector")
    assert 'aria-label="' in attrs and 'data-i18n-aria-label="inspector.title"' in attrs, (
        "W4.2 removed the header title: the region keeps its accessible name "
        "through aria-label and the translator re-renders it in RU and EN"
    )
    assert "aria-labelledby=" not in attrs, (
        "#inspectorTitle is gone; a dangling aria-labelledby has no name at all"
    )
    source = _js(I18N_JS)
    assert source.count("'inspector.title'") >= 2, (
        "inspector.title must exist in RU and EN: it is the region's name now"
    )
    assert not re.search(r'aria-hidden="true"', attrs), (
        "the static aria-hidden is gone: the module owns the closed state"
    )
    root = _TAG_RE.search(_COMMENT_RE.sub("", _html()))
    assert root is not None
    assert 'data-inspector-open="1"' in root.group(3), (
        "<html> starts with the inspector open so the wide layout has no flash"
    )
    assert 'data-inspector-overlay="0"' in root.group(3), (
        "the overlay state is separate and starts closed below 1100"
    )


def test_every_attr_id_from_the_manifest_is_inside_the_inspector():
    markup = _markup()
    inspector = _innards(markup, "inspector")
    attr_bar = _innards(markup, "attrBar")

    missing = [
        entry["id"]
        for entry in _manifest()["attr_bar"]
        if f'id="{entry["id"]}"' not in inspector
    ]
    assert not missing, f"attribute controls missing from #inspector: {missing}"

    outside = [
        entry["id"]
        for entry in _manifest()["attr_bar"]
        if f'id="{entry["id"]}"' not in attr_bar
    ]
    assert not outside, f"attribute controls left outside #attrBar: {outside}"


def test_attr_bar_is_split_into_sections():
    markup = _markup()
    attr_bar = _innards(markup, "attrBar")
    for node_id in ATTR_SECTION_IDS:
        assert f'id="{node_id}"' in attr_bar, f"#{node_id} must live inside #attrBar"

    sections = _class_occurrences(attr_bar, "c-inspector__section")
    titles = _class_occurrences(attr_bar, "c-inspector__section-title")
    assert len(sections) == len(ATTR_SECTION_IDS), (
        f"#attrBar has {len(sections)} sections, expected {len(ATTR_SECTION_IDS)}"
    )
    assert len(titles) == len(ATTR_SECTION_IDS), (
        "every section needs its own .c-inspector__section-title"
    )

    assert 'class="attr-actions"' in attr_bar, (
        ".attr-actions must stay inside #attrBar: it is the action row that "
        "carries the validate button"
    )
    assert attr_bar.count('class="attr-actions"') == 1, (
        "one action container only: a second one would split the action row"
    )


def test_review_section_wraps_the_review_group():
    markup = _markup()
    section = _innards(markup, "reviewSection")
    assert 'id="reviewActionsGroup"' in section, (
        "#reviewSection must wrap the existing group so one hide rule covers both"
    )
    group = _attrs(markup, "reviewActionsGroup")
    assert 'style="display:none;"' in group, (
        "the group keeps its own inline display logic (main.js/permissions own it)"
    )
    for node_id in ("attrSubmitReviewBtn", "attrApproveBtn", "attrRejectBtn"):
        assert f'id="{node_id}"' in section


def test_tag_bar_is_last_and_keeps_its_children():
    markup = _markup()
    scroll = _innards(markup, "inspectorScroll")
    bar = _innards(markup, "tagChipsBar")

    assert scroll.find('id="tagChipsBar"') > scroll.find('id="attrBar"'), (
        "#tagChipsBar is the last block, after #attrBar"
    )
    inspector = _innards(markup, "inspector")
    for gone in ('id="inspectorEmpty"', "c-inspector__empty"):
        assert gone not in inspector, (
            "W4.2 removed the empty state: the attribute sections are always visible"
        )

    first_child = _TAG_RE.search(bar)
    assert first_child is not None
    assert "tag-chips-title" in first_child.group(3), (
        "the tag title is the first child of #tagChipsBar so it hides with the bar"
    )
    assert 'data-i18n="inspector.tags"' in bar
    for node_id in ("tagChipsList", "tagChipsBulk"):
        assert f'id="{node_id}"' in bar
    assert 'data-action="openTagCreate"' in bar


def test_inspector_toggle_is_chrome_not_a_command():
    markup = _markup()
    attrs = _attrs(markup, "inspectorToggleBtn")
    assert not re.search(r"\bdata-action\s*=", attrs), (
        "#inspectorToggleBtn is chrome: it must not introduce a data-action"
    )
    assert 'data-inspector-toggle="1"' in attrs
    assert 'aria-controls="inspector"' in attrs
    assert 'aria-expanded="true"' in attrs, "the toggle starts expanded (wide default)"
    assert 'aria-keyshortcuts=' in attrs
    assert 'aria-label=' in attrs
    assert "data-tooltip=" in attrs or "data-i18n-tooltip=" in attrs

    # W4.3 (item 14a, owner decision 2026-11-26): the toggle is the rightmost
    # trailing control — the pane opens on the side where its toggle sits.
    trailing = _zone_innards("c-toolbar__trailing")
    controls = re.findall(r'id="([^"]+)"', trailing)
    assert controls[-1] == "inspectorToggleBtn", (
        f"the inspector toggle must be the last trailing control, found {controls}"
    )
    assert trailing.find('id="toolbarMoreBtn"') < trailing.find(
        'id="inspectorToggleBtn"'
    ), "the toggle sits after More"
    assert trailing.find('id="exportBtn"') < trailing.find(
        'id="inspectorToggleBtn"'
    ), "the toggle sits after Export"


def test_more_menu_has_no_inspector_toggle():
    """W4.3 (item 19): the inspector is toolbar chrome only."""
    markup = _markup()
    menu = _innards(markup, MORE_MENU)
    assert "inspectorToggleBtn" not in menu, (
        "the inspector toggle is a single trailing control, not a More row"
    )
    assert "inspectorMoreBtn" not in menu and "inspectorMoreBtn" not in markup, (
        "W4.3 removed the More-menu inspector row completely"
    )
    assert "c-toolbar__more-chrome" not in markup, (
        "the removed chrome row must not leave a class behind"
    )
    menu_rows = [
        match
        for match in _TAG_RE.finditer(menu)
        if not match.group(1)
        and _CLASS_ATTR_RE.findall(match.group(3))
        and "c-toolbar__more-item" in _CLASS_ATTR_RE.findall(match.group(3))[0].split()
    ]
    assert all('role="menuitem' in row.group(3) for row in menu_rows), (
        "every remaining More row is a command"
    )


def test_toolbar_still_has_exactly_the_manifest_commands():
    toolbar = _toolbar_innards()
    found = set(_ACTION_ATTR_RE.findall(toolbar))
    expected = {
        entry["action"]
        for entry in _manifest()["toolbar"]
        if entry.get("action")
    }
    assert found == expected, (
        f"toolbar actions differ from the manifest: "
        f"extra={sorted(found - expected)} missing={sorted(expected - found)}"
    )


def test_resizer_exposes_the_keyboard_contract():
    attrs = _attrs(_markup(), "inspectorResizer")
    assert 'role="separator"' in attrs
    assert 'aria-orientation="vertical"' in attrs
    assert 'aria-valuemin="240"' in attrs
    assert 'aria-valuemax="380"' in attrs
    assert 'aria-valuenow="300"' in attrs
    assert 'tabindex="0"' in attrs, "the divider must be reachable from the keyboard"


def test_inspector_has_no_title_bar_close_button_or_empty_state():
    """W4.2 (items 14b, 30): the toolbar toggle is the only pane control."""
    markup = _markup()
    inspector = _innards(markup, "inspector")
    for gone in (
        'id="inspectorTitle"',
        'id="inspectorCloseBtn"',
        'id="inspectorEmpty"',
        "c-inspector__header",
        "c-inspector__title",
        "c-inspector__empty",
    ):
        assert gone not in inspector, f"{gone} must be removed from #inspector"

    css = _css_source(SHELL_CSS)
    for selector in (".c-inspector__header", ".c-inspector__title", ".c-inspector__empty"):
        assert selector not in css, f"{selector} has no owner left: delete the rule"

    source = _inspector_source()
    assert "inspectorCloseBtn" not in source, "the close listener has no node"
    assert "syncEmpty" not in source, "the empty state never existed without #inspectorEmpty"


def test_open_overlay_focuses_the_pane_itself():
    """No close button: the overlay takes focus so the dialog is announced."""
    overlay = re.search(
        r"function openOverlay\(trigger\) \{(.*?)\n  \}", _inspector_source(), re.S
    )
    assert overlay, "openOverlay moved; update this guard"
    body = overlay.group(1)
    assert "inspectorEl.tabIndex = -1" in body
    assert "inspectorEl.focus({ preventScroll: true })" in body, (
        "W4.2 removed #inspectorCloseBtn: the pane must take focus itself"
    )


def test_inspector_shell_module_is_imported_and_installs():
    main = _js(ROOT / "js" / "main.js")
    import_lines = [line for line in main.splitlines() if "inspector-shell.js" in line]
    assert len(import_lines) == 1, "exactly one side-effect import of the module"
    assert "workspace-shell.js" in import_lines[0], (
        "the import rides on the existing side-effect import line: main.js does "
        "not grow a new line for Phase 4"
    )

    source = _js(INSPECTOR_JS)
    assert "export function installInspectorShell" in source
    assert "installInspectorShell();" in source
    assert "html.dataset.inspectorReady = '1'" in source, "install must be idempotent"
    assert not re.search(r"\bwindow\.[A-Za-z_$][\w$]*\s*=(?!=)", source), (
        "the module must not add window globals"
    )
    for needle in ("pdb_inspector_width", "pdb_inspector_open", "data-inspector-overlay"):
        assert needle in source


def test_inspector_and_scrim_are_in_the_global_deselect_ignore_list():
    main = _js(ROOT / "js" / "main.js")
    line = next(
        (row for row in main.splitlines() if "closest('.tag-chips-bar')" in row),
        None,
    )
    assert line is not None, "the global deselect line moved; update this guard"
    assert "closest('#inspector')" in line, (
        "clicking the inspector header, a section title or the divider must not "
        "clear the box selection (decisions D20)"
    )
    assert "closest('#inspectorScrim')" in line, (
        "the scrim is clicked to dismiss the overlay below 1100: without the "
        "guard the pointerdown clears the box selection on the way out"
    )


def test_shell_css_has_the_inspector_states_and_no_new_debt():
    css = re.sub(r"/\*.*?\*/", "", SHELL_CSS.read_text(encoding="utf-8"), flags=re.S)
    for needle in (
        "--inspector-w",
        'html[data-inspector-open="0"]',
        'html[data-inspector-overlay="1"]',
        'html[data-resizing="1"]',
        ".c-inspector__resizer",
        ".c-inspector__scroll",
        ".c-inspector__scrim",
        "var(--modal-backdrop)",
    ):
        assert needle in css, f"shell.css is missing {needle}"

    assert "position: fixed" in css, "the overlay is a fixed pane"
    assert "!important" not in css
    assert "transition: all" not in css
    assert not re.search(r"#[0-9a-fA-F]{3,8}\b", css), "shell.css must use tokens, not raw hex"
    assert "backdrop-filter: none" in css, "the pane must neutralise the legacy glass"

# --------------------------------------------------------------------------
# Phase 4 audit fixes: the overlay must not steal selection, Escape or focus
# from the layers it sits above, and it must not turn the column into a trap.
# --------------------------------------------------------------------------


def _inspector_source() -> str:
    return _js(INSPECTOR_JS)


def test_escape_yields_to_an_open_menu_or_popover():
    """The behaviour select is portaled to <body>; the pane must not eat its Escape."""
    source = _inspector_source()
    menu = re.search(r"const MENU_SELECTOR = \[(.*?)\]\.join", source, re.S)
    assert menu, "inspector-shell.js must keep MENU_SELECTOR as a joined list"
    for selector in (".custom-select.open", ".sort-menu.open", ".c-popover--menu"):
        assert selector in menu.group(1), f"{selector} must own Escape before the pane"
    escape = re.search(r"if \(event\.key !== 'Escape'.*?\n  }, true\);", source, re.S)
    assert escape, "the overlay Escape handler moved; update this guard"
    assert "querySelector(MENU_SELECTOR)" in escape.group(0), (
        "an open dropdown inside the overlay must consume Escape first, otherwise "
        "the pane closes and leaves the portaled listbox floating"
    )
    assert "stopPropagation" in escape.group(0)


def test_open_overlay_refuses_while_a_modal_owns_the_screen():
    source = _inspector_source()
    guard = re.search(r"function layerOwnsScreen\(\) \{(.*?)\n  \}", source, re.S)
    assert guard, "layerOwnsScreen moved; update this guard"
    assert "querySelector(OVERLAY_SELECTOR)" in guard.group(1), (
        "opening an aria-modal pane behind an open dialog steals focus out of it "
        "and stays until the dialog closes"
    )
    assert ".tour-overlay.active" in guard.group(1), (
        "the tour owns focus; the overlay must not open over it"
    )
    toggle = re.search(r"function toggleInspector\(trigger\) \{(.*?)\n  \}", source, re.S)
    assert toggle, "toggleInspector moved; update this guard"
    assert "layerOwnsScreen()" in toggle.group(1), (
        "the wide path has no overlay to guard: the shortcut must also refuse to "
        "collapse the column while a dialog is open"
    )
    overlay = re.search(r"function openOverlay\(trigger\) \{(.*?)\n  \}", source, re.S)
    assert "layerOwnsScreen()" in overlay.group(1)


def test_focus_trap_is_released_when_the_pane_is_a_column():
    """trapFocus() has no teardown: a column must not keep the modal trap."""
    source = _inspector_source()
    guard = re.search(
        r"inspectorEl\.addEventListener\('keydown', \(event\) => \{(.*?)\n  \}\);",
        source,
        re.S,
    )
    assert guard, "the column Trap guard moved; update this guard"
    assert "event.key !== 'Tab'" in guard.group(1)
    assert "data-inspector-overlay') === '1'" in guard.group(1), (
        "the guard must keep the shared trap active while the overlay is open"
    )
    assert "stopImmediatePropagation" in guard.group(1), (
        "stopPropagation would not stop ui.js's listener on the same node"
    )
    # Registered during install (not on the first overlay open), so it is always
    # attached before ensureTrap() can add the shared handler.
    assert source.index("inspectorEl.addEventListener('keydown'") < source.index(
        "html.dataset.inspectorReady = '1'"
    )
    assert "openOverlay" not in guard.group(0)


def test_tag_block_never_wraps_into_a_second_column():
    """W4.1 (item 5): the tag block is not a scroller any more.

    A wrapping column would put the chips in a second column and push the add
    button out of the pane; the block still never wraps, but it also never owns a
    scrollbar — #inspectorScroll is the pane's only scroll owner.
    """
    css = _css_source(SHELL_CSS)
    block = re.search(r"\.c-inspector \.tag-chips-bar \{(.*?)\}", css, re.S)
    assert block, "the inspector tag block rule moved"
    body = block.group(1)
    assert "flex-wrap: nowrap" in body, (
        "a wrapping column puts the chips in a second column and pushes the "
        "add button out of the 300px pane"
    )
    assert "max-height: none" in body, (
        "the tag block no longer caps its height: the wrapper scrolls instead"
    )
    assert "overflow: visible" in body and "overflow-y: auto" not in body, (
        "a second scrollbar inside the pane is exactly what W4.1 removed"
    )

    wrapper = re.search(r"\.c-inspector__scroll \{(.*?)\}", css, re.S)
    assert wrapper, "the single scroll wrapper rule moved"
    assert "overflow-y: auto" in wrapper.group(1)
    assert "scrollbar-gutter: stable" in wrapper.group(1)

    # Only one inspector rule may scroll: the wrapper.
    owners = [
        match.group(1).strip()
        for match in re.finditer(r"([^{}]+)\{([^{}]*)\}", css, re.S)
        if "overflow-y: auto" in match.group(2) and "c-inspector" in match.group(1)
    ]
    assert owners == [".c-inspector__scroll"], (
        f"the inspector has more than one scroll owner: {owners}"
    )


UI_JS = ROOT / "js" / "ui.js"


def test_focus_trap_counts_only_html_controls():
    """`[href]` also matches SVG <use>; for SVG ``offsetParent`` is undefined
    (not null), so a hidden icon became ``last`` and Tab escaped the empty-state
    inspector overlay (Phase 4 audit P1-01). Only real HTML controls may count."""
    source = _js(UI_JS)
    trap = re.search(r"export function trapFocus\(modalEl\) \{(.*?)\n\}", source, re.S)
    assert trap, "trapFocus moved; update this guard"
    assert "el instanceof HTMLElement" in trap.group(1), (
        "SVG icons must not enter the focus trap: they are not focusable and "
        "their offsetParent is undefined, which breaks the first/last wrap"
    )
    assert "el.offsetParent !== null" in trap.group(1), (
        "hidden descendants must stay excluded"
    )
    assert "el === document.activeElement" in trap.group(1), (
        "the element that already owns focus must never be filtered out"
    )

# --------------------------------------------------------------------------
# Phase 5 — motion and accessibility. Apple criteria: no decorative motion on
# data, per-component reduced modes, solid chrome under reduced transparency,
# stronger separators under increased contrast, labelled toolbar zones.
# --------------------------------------------------------------------------

STYLE_CSS = ROOT / "style.css"
COMPONENTS_CSS = ROOT / "css" / "components.css"
CANVAS_JS = ROOT / "js" / "canvas.js"
I18N_JS = ROOT / "i18n.js"


def _css_source(path: Path) -> str:
    return re.sub(r"/\*.*?\*/", "", path.read_text(encoding="utf-8"), flags=re.S)


def _rule(css: str, selector: str) -> list[str]:
    """Bodies of every rule whose selector list contains ``selector`` verbatim."""
    return re.findall(re.escape(selector) + r"[^{}]*\{([^}]*)\}", css, re.S)


def test_reduced_motion_is_per_component_not_a_global_override():
    css = _css_source(STYLE_CSS)
    assert "0.001ms" not in css, (
        "the global 0.001ms override is gone: reduced motion is per-component"
    )
    assert not re.search(r"\*\s*,\s*\*::before\s*,\s*\*::after\s*\{", css), (
        "no universal reduced-motion override: it killed the 80ms opacity fades"
    )
    assert "prefers-reduced-motion: reduce" in css, (
        "style.css must keep its per-component reduced-motion section"
    )
    assert "prefers-reduced-motion: reduce" in _css_source(SHELL_CSS)
    assert "prefers-reduced-motion: reduce" in _css_source(COMPONENTS_CSS)


def test_reduced_transparency_and_contrast_media_queries_exist():
    style = _css_source(STYLE_CSS)
    shell = _css_source(SHELL_CSS)
    components = _css_source(COMPONENTS_CSS)

    assert "@media (prefers-reduced-transparency: reduce)" in style
    assert "@media (prefers-reduced-transparency: reduce)" in shell
    assert "@media (prefers-reduced-transparency: reduce)" in components
    assert "@media (prefers-contrast: more)" in style, (
        "increased contrast is a token override in style.css"
    )


def test_reduced_transparency_makes_shell_surfaces_solid():
    shell = _css_source(SHELL_CSS)
    start = shell.find("@media (prefers-reduced-transparency: reduce)")
    assert start != -1
    block = shell[start:]
    for selector in (".c-toolbar", ".c-sidebar", ".c-rail", ".c-inspector"):
        assert selector in block, f"{selector} must go solid under reduced transparency"
    assert "backdrop-filter: none" in block
    assert "-webkit-backdrop-filter: none" in block


def test_reduced_transparency_keeps_the_tooltip_legible():
    """The tooltip inverts its colours per theme; only its blur may be removed."""
    style = _css_source(STYLE_CSS)
    start = style.find("@media (prefers-reduced-transparency: reduce)")
    assert start != -1
    block = style[start:]
    rule = re.search(r"#global-tooltip\s*\{([^}]*)\}", block)
    assert rule, "the tooltip needs an explicit reduced-transparency rule"
    body = rule.group(1)
    assert "backdrop-filter: none" in body
    assert "background" not in body, (
        "replacing the inverted tooltip background with --surface-1 makes its "
        "text unreadable in both themes"
    )


def test_increased_contrast_strengthens_separator_tokens_in_both_themes():
    style = _css_source(STYLE_CSS)
    start = style.find("@media (prefers-contrast: more)")
    assert start != -1
    block = style[start:]
    assert re.search(r":root\s*\{[^}]*--separator\s*:", block, re.S), (
        "light theme separators must get a stronger token under contrast: more"
    )
    assert "--separator-strong" in block
    assert re.search(r'html\[data-theme="dark"\]\s*\{[^}]*--separator\s*:', block, re.S), (
        "dark theme needs its own stronger separator"
    )
    assert not re.search(r"#[0-9a-fA-F]{3,8}\b", block), (
        "contrast overrides use tokens, not raw hex"
    )


def test_switch_thumb_uses_emphasized_curve_not_a_spring():
    components = _css_source(COMPONENTS_CSS)
    bodies = _rule(components, ".c-switch__thumb")
    assert bodies, ".c-switch__thumb rule moved"
    body = bodies[0]
    assert "--ease-emphasized" in body
    assert "--ease-spring" not in body, (
        "the switch communicates state; it must not overshoot or bounce"
    )


def test_spring_curve_is_only_the_frozen_trash_lid():
    components = _css_source(COMPONENTS_CSS)
    style = _css_source(STYLE_CSS)
    assert components.count("--ease-spring") == 1, (
        "only the frozen trash lid may use --ease-spring"
    )
    assert ".c-trash-target.is-lid-open" in components
    # style.css keeps the token definition and no consumer.
    consumers = [
        line for line in style.splitlines()
        if "--ease-spring" in line and not line.strip().startswith("--ease-spring:")
    ]
    assert not consumers, f"unexpected --ease-spring consumers: {consumers}"


def test_data_motion_classes_have_no_animation_left():
    css = _css_source(STYLE_CSS)
    for selector in (
        ".box.settling",
        ".box.box-enter",
        ".draw-dot",
        ".img-row.row-entering",
        ".img-row.row-leaving",
        ".img-row.just-highlighted",
        ".img-row.just-updated",
        ".img-row.just-unflagged",
        ".img-row.batch-processed",
        ".skeleton",
        ".skeleton-point.next",
        ".skeleton-point.skeleton-pop",
        ".img-fade-in",
        ".save-indicator.dirty",
    ):
        for body in _rule(css, selector):
            assert "animation" not in body, (
                f"{selector} must not animate: rows, boxes, tags and dots are data"
            )
            assert "transition" not in body, (
                f"{selector} must not transition: data motion is removed"
            )

    for keyframes in (
        "rowEnter", "rowLeave", "rowHighlight", "rowUpdated", "rowUnflagged",
        "batchFlash", "boxEnter", "boxSettle", "drawDot", "debugBoxIn",
        "samPreviewIn", "alIn", "shimmer", "skeletonPulse", "skeletonPop",
        "indicatorPulse",
    ):
        assert f"@keyframes {keyframes}" not in css, (
            f"@{keyframes} is decorative data motion and must be deleted"
        )


def test_draw_dot_is_removed_from_canvas_and_css():
    canvas = _js(CANVAS_JS)
    assert "flashDrawDot" not in canvas, (
        "the draw preview must not leave a visible dot after the pointer down"
    )
    assert "_drawDotEl" not in canvas
    css = _css_source(STYLE_CSS)
    assert ".draw-dot" not in css, "the draw-dot rule is deleted, not hidden"


def test_rows_do_not_flip_or_slide():
    main = _js(ROOT / "js" / "main.js")
    assert "renderImageList({ flip: true })" not in main, (
        "row FLIP is off: rows appear, leave and reorder without travel"
    )
    assert "flipRows" not in main, (
        "the list no longer imports or calls the FLIP helper"
    )
    assert "row-entering" not in main, "no row enter stagger"
    assert "row.classList.add('row-leaving')" not in main, (
        "a removed row is removed immediately, not after a 200ms ghost"
    )
    assert "renderImageList({ force: true })" in main, (
        "filter/sort still forces a full rebuild instead of the early-return path"
    )
    assert "_lastDomIds" not in main, (
        "the FLIP id-set state must not survive as an undeclared assignment"
    )


def test_menu_materialize_is_a_two_pixel_fade_not_a_scale():
    css = _css_source(STYLE_CSS)
    block = re.search(r"@keyframes menuMaterialize\s*\{([^}]*)\}", css, re.S)
    assert block, "legacy menus still use the shared enter keyframe"
    body = block.group(1)
    assert "translateY(-2px)" in body, "legacy menus enter with a 2px fade"
    assert "scale(" not in body, "no scale on menus"


def test_panes_and_menus_use_the_spec_durations():
    shell = _css_source(SHELL_CSS)
    workspace = _rule(shell, ".c-workspace")
    assert workspace and "grid-template-columns var(--dur-normal)" in workspace[0]
    assert "--ease-emphasized" in workspace[0]

    more = _rule(shell, ".c-toolbar__more-menu")
    assert more and "opacity var(--dur-fast)" in more[0]
    assert "transform var(--dur-fast)" in more[0]
    assert "scale(" not in more[0]

    rail = re.search(r"@keyframes rail-panel-in\s*\{([^}]*)\}", shell, re.S)
    assert rail and "translateX(-2px)" in rail.group(1)
    assert "scale(" not in rail.group(1)


def test_reduced_motion_keeps_fades_and_drops_travel():
    style = _css_source(STYLE_CSS)
    # The first media query in the file is the training-pulse tweak; the
    # Phase-5 block is the last one. Slicing from the first made this test pass
    # even if the Phase-5 block disappeared.
    start = style.rfind("@media (prefers-reduced-motion: reduce)")
    assert start != -1
    block = style[start:]
    assert ".save-indicator.saved" in block, (
        "the Phase-5 reduced block must be the one under test"
    )
    assert "modalFadeIn" in block and "modalFadeOut" in block, (
        "modals and alerts keep an opacity fade, not a scale"
    )
    assert "menuFadeIn" in block, "legacy menus fade without translate"
    assert "#global-tooltip" in block and "#status" in block
    assert "@keyframes menuFadeIn" in style
    assert "view-transition-old(root)" in block, "the trash crossfade stays instant"
    assert ".temp-pw" in block, "the password blur reveal must snap under reduce"
    assert ".section-arrow" in block, "chevrons must not rotate under reduce"


def test_toolbar_zones_are_labelled_groups():
    markup = _markup()
    for class_name in ("c-toolbar__leading", "c-toolbar__center", "c-toolbar__trailing"):
        match = _start_tag_with_class(markup, class_name)
        attrs = match.group(3)
        assert 'role="group"' in attrs, f".{class_name} must be a labelled group"
        assert 'aria-label="' in attrs, f".{class_name} needs an aria-label"
        assert 'data-i18n-aria-label="' in attrs, (
            f".{class_name} needs data-i18n-aria-label so RU/EN re-render"
        )


def test_toolbar_zone_i18n_keys_exist_in_both_locales():
    markup = _markup()
    keys = re.findall(
        r'data-i18n-aria-label="(toolbar\.(?:leading|center|trailing)\.aria)"', markup
    )
    assert len(keys) == 3, f"expected three zone labels, found {keys}"
    source = _js(I18N_JS)
    for key in set(keys):
        assert source.count(f"'{key}'") >= 2, (
            f"{key} must exist in RU and EN"
        )


# --------------------------------------------------------------------------
# Phase 5 audit follow-up — the two P1 findings of
# evidence/2026-11-26-phase5-audit/AUDIT.md must not come back.
# --------------------------------------------------------------------------

# Visible chip text of the inspector action grid; the tooltip was translated,
# the label was not, so an EN session showed Russian chips.
# W4.5 (item 6): the two quick actions no longer share the "авто"/"Auto" label.
INSPECTOR_ACTION_LABELS = {
    "attrTrackBtn": "attr.track.label",
    "attrLinkPrevBtn": "attr.linkPrev.label",
    "attrInterpolateBtn": "attr.interpolate.label",
    "attrSmartCopyBtn": "attr.smartCopy.label",
    "attrPredictBehBtn": "attr.predictBehavior.label",
    "attrAuditBehBtn": "attr.audit.label",
    "attrSkeletonPoseBtn": "attr.skeletonPose.label",
    "attrDeleteSkelBtn": "attr.deleteSkeleton.label",
    "attrVectorBtn": "attr.vector.label",
    "attrClearBlurBtn": "attr.clearBlur.label",
    "attrVersionsBtn": "attr.versions.label",
    "attrValidateBehBtn": "attr.validate.label",
    "attrApplyAllBtn": "attr.applyAll.label",
}


def _button_markup(markup: str, button_id: str) -> str:
    """Opening tag + body of ``#button_id`` (buttons never nest)."""
    match = re.search(
        r'<button\b[^>]*\bid="' + re.escape(button_id) + r'"[^>]*>.*?</button>',
        markup, re.S,
    )
    assert match, f"#{button_id} not found in index.html"
    return match.group(0)


def test_inspector_action_labels_are_translated():
    """Every visible inspector chip carries data-i18n; both locales define it."""
    markup = _markup()
    source = _js(I18N_JS)
    for button_id, key in INSPECTOR_ACTION_LABELS.items():
        block = _button_markup(markup, button_id)
        assert f'data-i18n="{key}"' in block, (
            f"#{button_id} must carry data-i18n=\"{key}\": its chip text is "
            "user-facing and used to stay Russian in the EN locale"
        )
        assert source.count(f"'{key}'") >= 2, f"{key} must exist in RU and EN"


def test_more_menu_roving_covers_the_whole_menu():
    """Roving focus must enumerate the whole menu, not only #toolbarMoreGroup.

    W4.3 removed the inspector chrome row; the handler stays on the menu so a
    row added outside the group is still reachable.
    """
    source = _js(TOOLBAR_OVERFLOW_JS)
    assert "group.addEventListener('keydown'" not in source, (
        "binding the roving handler to #toolbarMoreGroup leaves any row outside "
        "the group unreachable by the keyboard"
    )
    assert "menu.addEventListener('keydown'" in source, (
        "Arrow/Home/End must be handled on the whole menu"
    )
    assert "menu.querySelectorAll(MENU_ITEM_SELECTOR)" in source, (
        "menuItems() must enumerate the whole menu, every row outside the group "
        "included"
    )

# --------------------------------------------------------------------------
# Phase 6 — responsive width table, the 1100–1280 inspector band, the strict
# overlay boundary below 1100 and a resize that never animates the grid.
# --------------------------------------------------------------------------

WORKSPACE_SHELL_JS = ROOT / "js" / "features" / "workspace-shell.js"
INSPECTOR_SHELL_JS = ROOT / "js" / "features" / "inspector-shell.js"
MAIN_JS = ROOT / "js" / "main.js"

# Ratchets captured before Phase 6. A new id, a new data-action or a longer
# js/main.js fails here; the phase is allowed to change CSS and breakpoint sync
# only. The 2026-11-26 owner decision removed #railExpandBtn (the toolbar
# toggle is the only expand control), so the id count drops by one.
# W3.3 adds six behaviour sprite symbols (#i-behavior-*) to the W3 box chrome.
# W4 (same owner decision) removes #inspectorTitle, #inspectorCloseBtn,
# #inspectorEmpty and #inspectorMoreBtn, and adds the #inspectorScroll wrapper:
# 532 - 4 + 1 = 529.
# W4 audit follow-up: #attrValidateBehBtn (already in the markup, already in the
# id list) gains data-action="_validateBehavior" so its existing handler and its
# requireBox() guard run on click. No id, no command is added: 152 -> 153 is the
# attribute that was missing, not a new control.
# W8 (item 1, owner decision 2026-11-26) adds the project confidence slider:
# #projectMinConfInput, #projectMinConfValue, #projectMinConfResetBtn and the
# #projectMinConfHint described-by target: 529 + 4 = 533. No data-action and no
# toolbar command is added, so PHASE6_UNIQUE_ACTION_COUNT stays 153.
# W10 (item 27) adds the import-source sprite symbols #i-cloud, #i-archive and
# #i-server (the old coloured letter tiles were inline text, not ids):
# 533 + 3 = 536. Still no new control and no new data-action.
# Phase 2 (import-pose-datasets §6.4.1) adds the third #dialogModal button
# #dialogExtra: 536 + 1 = 537. No new control and no new data-action.
# Owner decision 2026-12-01 (import-pose Phase 2 brief, widened file list):
# the three-answer dialog needs exactly this one new button, so the id pin
# grows by one; no other control is added.
PHASE6_ID_COUNT = 537
PHASE6_UNIQUE_ACTION_COUNT = 153
PHASE6_MAIN_JS_MAX_LINES = 12306


def _media_block(css: str, header: str) -> str:
    """Body of the first ``@media`` block whose prelude contains ``header``."""
    start = css.find(header)
    assert start != -1, f"missing media block: {header}"
    open_brace = css.find("{", start)
    depth = 0
    for index in range(open_brace, len(css)):
        if css[index] == "{":
            depth += 1
        elif css[index] == "}":
            depth -= 1
            if depth == 0:
                return css[open_brace + 1:index]
    raise AssertionError(f"unbalanced media block: {header}")


def test_inspector_has_the_1100_1280_band_capped_to_260():
    """1100 ≤ width < 1280 shows the inspector at min(stored, 260), no resizer."""
    shell = _css_source(SHELL_CSS)
    block = _media_block(shell, "@media (width >= 1100px) and (width < 1280px)")
    assert "min(var(--inspector-w), 260px)" in block, (
        "the band must cap the column at 260px without rewriting the stored width"
    )
    assert "--inspector-col" in block
    assert ".c-inspector__resizer" in block and "display: none" in block, (
        "the column is fixed in the band: the resizer must be hidden"
    )


def test_inspector_overlay_boundary_stays_below_1100():
    """D13 and the Phase 3/4 code use a strict '< 1100', not '<= 1100'."""
    shell = _css_source(SHELL_CSS)
    assert "@media (width < 1100px)" in shell, (
        "the overlay media query must stay strict: exactly 1100 keeps the column"
    )
    assert not re.search(r"@media\s*\(width\s*<=\s*1100px\)", shell), (
        "changing the boundary to <= 1100 needs an owner decision"
    )
    assert not re.search(r"@media\s*\(max-width:\s*1100px\)", shell), (
        "a max-width: 1100 query would include exactly 1100"
    )


def test_breakpoint_constants_are_unchanged():
    workspace = _js(WORKSPACE_SHELL_JS)
    inspector = _js(INSPECTOR_SHELL_JS)
    overflow = _js(TOOLBAR_OVERFLOW_JS)
    assert "const NARROW_QUERY = '(width < 1100px)'" in workspace
    assert "const NARROW_QUERY = '(width < 1100px)'" in inspector
    assert "const NARROW_WIDTH = 1180" in overflow, (
        "1180 is the documented overflow breakpoint (shell-spec §3.4)"
    )


def test_permanent_toolbar_items_are_never_optional():
    """Tour targets (D19) stay permanent at every width."""
    markup = _markup()
    for element_id in ("autolabelBtn", "skeletonModeBtn"):
        attrs = _attrs(markup, element_id)
        assert 'data-toolbar="permanent"' in attrs, (
            f"#{element_id} targets a tour step and must stay permanent"
        )
        assert 'data-toolbar="optional"' not in attrs
        classes = _CLASS_ATTR_RE.findall(attrs)[0].split()
        assert "optional" not in classes, f"#{element_id} must not carry .optional"

    save = _start_tag_with_class(markup, "save-wrap").group(3)
    assert 'data-toolbar="permanent"' in save, "the save group is a tour target"
    assert 'data-toolbar="optional"' not in save


def test_no_new_ids_or_toolbar_actions_in_phase_6():
    """Phase 6 is responsive-only: ids and data-actions are frozen."""
    markup = _markup()
    ids = re.findall(r'\bid="', markup)
    assert len(ids) == PHASE6_ID_COUNT, (
        f"index.html now has {len(ids)} ids, expected {PHASE6_ID_COUNT}"
    )
    actions = set(re.findall(r'\bdata-action="([^"]*)"', markup))
    assert len(actions) == PHASE6_UNIQUE_ACTION_COUNT, (
        f"index.html now has {len(actions)} unique data-actions, "
        f"expected {PHASE6_UNIQUE_ACTION_COUNT}"
    )


def test_main_js_line_count_did_not_grow():
    assert len(MAIN_JS.read_text(encoding="utf-8").splitlines()) <= PHASE6_MAIN_JS_MAX_LINES


def test_window_resize_crossing_a_breakpoint_does_not_animate_panes():
    """A user toggle may animate; a resize must land instantly (task 2.6)."""
    shell = _css_source(SHELL_CSS)
    block = _media_block(shell, "html[data-pane-instant=\"1\"] .c-workspace")
    assert "transition: none" in block, (
        "the resize path needs a transition-off state on .c-workspace"
    )
    workspace = _js(WORKSPACE_SHELL_JS)
    assert "data-pane-instant" in workspace, (
        "workspace-shell.js must set the transition-off state on a breakpoint change"
    )


def test_escape_during_a_drag_is_left_to_the_drag_module():
    """A rail drag owns Escape: closing the panel here would swallow the cancel."""
    workspace = _js(WORKSPACE_SHELL_JS)
    start = workspace.index("document.addEventListener('keydown', (event) => {")
    end = workspace.index("}, true);", start)
    block = workspace[start:end]
    guard = "document.body.classList.contains('is-dragging')"
    assert guard in block, (
        "Escape during a drag must not close the rail panel: drag-trash.js owns "
        "the cancel, otherwise the drop can still delete after Escape"
    )
    assert block.index(guard) < block.index("stopPropagation"), (
        "the drag guard must return before the panel stops propagation"
    )
    assert block.index(guard) < block.index("closePanel"), (
        "the drag guard must return before closePanel"
    )


def test_tour_render_guards_an_exhausted_step():
    """After the tour ends, a resize must not read TOUR_STEPS[length].el."""
    source = _js(MAIN_JS)
    start = source.index("function _tourRender(")
    block = source[start:source.index("\n}", start)]
    assert "if (!step) return;" in block, (
        "_tourRender must guard an exhausted index: _tourEnd leaves _tourIdx "
        "past the end and the resize listener stays attached (F-05)"
    )
    assert block.index("if (!step) return;") < block.index("step.el")


def test_close_modal_falls_back_to_main_content():
    """A hidden trigger must not dump keyboard focus on <body>."""
    source = _js(UI_JS)
    start = source.index("export function closeModal(")
    block = source[start:source.index("export function isModalOpen(", start)]
    assert "returnFocus !== document.body" in block
    assert "document.getElementById('mainContent')" in block
    assert "offsetParent !== null" in block


def test_apply_i18n_syncs_the_document_language():
    """A stored EN locale must set <html lang> on boot, not only on setLang."""
    source = _js(I18N_JS)
    start = source.index("function applyI18nToDOM(")
    block = source[start:start + 500]
    assert "document.documentElement.setAttribute('lang', getLang())" in block


def test_more_state_tint_beats_the_group_rule():
    """The 0,3,0 group rule must not erase the active state inside More."""
    css = SHELL_CSS.read_text(encoding="utf-8")
    group = css.index(".c-toolbar .c-toolbar__more-group .c-toolbar__more-item {")
    state = css.index(
        '.c-toolbar .c-toolbar__more-group .c-toolbar__more-item[aria-checked="true"]'
    )
    assert state > group, "the state rule must come after the group rule"
    assert "color: var(--accent)" in css[state:state + 400]


def test_menu_position_uses_css_custom_properties():
    """Runtime positioning must not write left/top; the fix sketch asks for vars."""
    js = _js(TOOLBAR_OVERFLOW_JS)
    assert "--menu-x" in js and "--menu-y" in js
    assert "style.left" not in js and "style.top" not in js
    css = SHELL_CSS.read_text(encoding="utf-8")
    assert "top: var(--menu-y, 0)" in css
    assert "left: var(--menu-x, 0)" in css


def test_prepaint_rail_fallback_uses_shell_ready():
    """The first frame below 1100 must already be the rail (Phase 6 P2-01)."""
    css = SHELL_CSS.read_text(encoding="utf-8")
    selector = 'html[data-shell-mode="expanded"]:not([data-shell-ready])'
    assert selector in css
    block = css[css.index(selector):css.index(selector) + 1800]
    assert "grid-template-columns: 0 52px minmax(0, 1fr) var(--inspector-col)" in block
    assert "display: flex" in block, "the rail must be visible before boot"
    assert ':not([data-tour-expanded="1"])' in block, "the tour must still expand"


def test_inspector_resizer_hit_area_is_inside_the_pane():
    """The pane clips overflow, so the hole must not start at a negative offset."""
    css = SHELL_CSS.read_text(encoding="utf-8")
    start = css.index(".c-inspector__resizer {")
    block = css[start:start + 300]
    assert "left: 0;" in block
    assert "width: 9px;" in block
    assert "left: -4px" not in block


def test_no_mojibake_in_test_sources():
    """UTF-8 read as CP1251 has broken this file twice (Phase 2 P2-02)."""
    # Escapes keep the needles out of this file's own text.
    needles = ("\u0432\u0402", "\u0412\u00a7")
    for path in (ROOT / "tests").rglob("*.py"):
        text = path.read_text(encoding="utf-8")
        assert not any(needle in text for needle in needles), f"mojibake in {path}"

# --------------------------------------------------------------------------
# W4 — inspector (items 5, 6, 14a, 14b, 19, 29, 30). The pane keeps one
# scroller, loses its header/close/empty state and its More row, moves its
# toggle to the trailing edge, and stays visible without an image or a box:
# guarded actions explain themselves in the toolbar status instead.
# --------------------------------------------------------------------------


def _function_block(source: str, header: str) -> str:
    """Body of a top-level ``function``/``async function`` up to its own ``}``."""
    start = source.index(header)
    return source[start:source.index("\n}", start)]


def test_attr_bar_is_always_visible_and_the_counter_names_the_state():
    """W4.4 (item 29): no image no longer hides the bar."""
    block = _function_block(_js(MAIN_JS), "function _refreshAttrBar()")
    assert "bar.style.display = 'none'" not in block, (
        "#attrBar must not be hidden without an image: the sections stay put"
    )
    assert "bar.style.display = ''" in block
    for key in ("inspector.selectImage", "attr.counter.selected", "attr.counter.hint"):
        assert key in block, f"the counter must render {key}"
    assert "!currentImageId" in block, "the no-image state is the first branch"


def test_tag_block_is_visible_without_an_image_but_not_in_trash():
    block = _function_block(_js(MAIN_JS), "async function renderTagChips()")
    assert "viewMode === 'trash'" in block, "the trash view still hides the tags"
    assert "hasContext" not in block, (
        "W4.4 removed the context hide: project tags and + Тег stay reachable"
    )
    assert "bar.style.display = 'flex'" in block
    toggle = _function_block(_js(MAIN_JS), "async function toggleTagChip(tagId)")
    assert "requireImage()" in toggle, (
        "a chip click without an image reports the image guard"
    )


# S1 guard policy: handler -> the one inspector guard it must call. A frame-level
# action needs an open image, an action the server performs for the whole frame
# needs a frame that has at least one box, and only the actions that edit the
# selected box may demand a selection.
GUARD_POLICY = {
    "_applyBehaviorToTargets": "requireBox()",
    "_applyAnimalIdToTargets": "requireBox()",
    "_assignNextAnimalId": "requireBox()",
    "_applyAllToPhoto": "requireBox()",
    "_deleteSkeleton": "requireBox()",
    "_autoDetectBehavior": "requireBoxesOnImage()",
    "_autoSkeletonPose": "requireBoxesOnImage()",
    "_linkFromPrev": "requireImage()",
    "_handleSmartCopy": "requireImage()",
    "auditBehaviorCurrent": "requireImage()",
    "toggleMotionVector": "requireImage()",
    "_autoDetectBehaviorQuiet": "requireImage()",
    "_startTracking": "requireImage()",
    "_validateBehavior": "requireImage()",
}

# Guards an image-level handler may use. `requireBoxesOnImage()` contains the name
# `requireBox`, so the negative check below matches the call literal
# `requireBox()` and never a prefix.
IMAGE_LEVEL_GUARDS = frozenset({"requireImage()", "requireBoxesOnImage()"})


def _handler_block(main: str, name: str) -> str:
    """Body of a handler: a declaration, or the legacy ``window.x =`` assignment."""
    for header in (
        f"async function {name}(",
        f"function {name}(",
        f"window.{name} = async function (",
        f"window.{name} = function (",
    ):
        if header in main:
            return _function_block(main, header)
    return ""


def test_inspector_guards_module_is_the_single_gate():
    source = _js(INSPECTOR_GUARDS_JS)
    for name in (
        "hasImage",
        "hasBox",
        "requireImage",
        "requireBox",
        "hasBoxesOnImage",
        "requireBoxesOnImage",
    ):
        assert f"export function {name}(" in source, f"{name} must be exported"
    assert "'inspector.selectImage'" in source, "the image guard uses its own key"
    assert "'msg_dec384'" in source, "the box guard reuses the existing message"
    assert "'inspector.noBoxes'" in source, "a frame without boxes has its own message"
    assert "'warning'" in source, "a failed guard warns through the haptic"
    box_guard = _function_block(source, "export function requireBox()")
    assert box_guard.index("hasImage()") < box_guard.index("hasBox()"), (
        "no image must be answered with the image guard, not with 'select a box'"
    )
    boxes_guard = _function_block(source, "export function requireBoxesOnImage()")
    assert boxes_guard.index("hasImage()") < boxes_guard.index("hasBoxesOnImage()"), (
        "no image must be answered with the image guard, not with 'no boxes'"
    )
    assert not re.search(r"\bwindow\.[A-Za-z_$][\w$]*\s*=(?!=)", source), (
        "the guards module must not add window globals"
    )

    main = _js(MAIN_JS)
    assert "from './features/inspector-guards.js'" in main, (
        "main.js must import the guards, not inline them"
    )
    blocks = {}
    for handler, guard in GUARD_POLICY.items():
        block = _handler_block(main, handler)
        assert block, f"{handler} must exist in js/main.js: the policy names it"
        blocks[handler] = block
    missing = [h for h, guard in GUARD_POLICY.items() if guard not in blocks[h]]
    assert not missing, f"handlers without their inspector guard: {missing}"

    # The defect S1 closes: an action the server performs for the whole frame
    # must not ask for a selected box. Both halves of the policy are checked —
    # the guard that is required, and the one guard that is forbidden.
    asks_for_box = [
        handler
        for handler, guard in GUARD_POLICY.items()
        if guard in IMAGE_LEVEL_GUARDS and "requireBox()" in blocks[handler]
    ]
    assert not asks_for_box, (
        f"image-level handlers still demand a selected box: {asks_for_box}"
    )

    # Owner decision: tracking takes video_id only, so it needs an image, never a box.
    tracking = blocks["_startTracking"]
    assert "requireImage()" in tracking, "tracking still requires an open image"
    assert "requireBox()" not in tracking, (
        "_startTracking must not require a box: POST /api/videos/{id}/track "
        "carries no annotation selection"
    )

    # `_validateBehavior` is a `window.x =` assignment, not a declaration, so the
    # block is located by that header. The image check answers first and the
    # project check stays behind it.
    assert "window._validateBehavior = async function (" in main, (
        "the validation handler is an assignment; the policy must locate it there"
    )
    validate = blocks["_validateBehavior"]
    assert "requireImage()" in validate, "validation needs an open image, not a box"
    assert "requireBox()" not in validate, "validation works on the whole frame"
    assert "window.currentProjectId" in validate, "the project check stays"
    assert validate.index("requireImage()") < validate.index("window.currentProjectId"), (
        "no image is answered before the project check"
    )


def test_quick_actions_have_distinct_labels_and_keep_their_tooltips():
    """W4.5 (item 6): two different actions, two different words."""
    markup = _markup()
    source = _js(I18N_JS)
    pairs = {
        "attrPredictBehBtn": ("attr.predictBehavior.label", "attr.predictBehavior"),
        "attrSkeletonPoseBtn": ("attr.skeletonPose.label", "attr.skeletonPose"),
    }
    for button_id, (label, tooltip) in pairs.items():
        block = _button_markup(markup, button_id)
        assert f'data-i18n="{label}"' in block, (
            f"#{button_id} must carry its own label key, not a shared 'авто'"
        )
        assert f'data-i18n-tooltip="{tooltip}"' in block, (
            f"#{button_id} keeps its tooltip: the label is now a short word"
        )
        assert source.count(f"'{label}'") >= 2, f"{label} must exist in RU and EN"
    assert "'attr.auto.label'" not in source, (
        "the shared 'авто' label has no consumer left; delete it from both locales"
    )


def _i18n_values(key: str) -> list[str]:
    """Every locale value for ``key`` (RU first, then EN, in file order)."""
    return re.findall(r"'" + re.escape(key) + r"':\s*'([^']*)'", _js(I18N_JS))


def test_delete_skeleton_label_does_not_duplicate_the_auto_skeleton_label():
    """W4 owner decision (2026-11-27): the quick grid had two "скелет" chips.

    The delete action keeps its id, action, icon and the full `attr.deleteSkeleton`
    tooltip; only the visible short label changed, in RU and EN.
    """
    delete = _i18n_values("attr.deleteSkeleton.label")
    skeleton = _i18n_values("attr.skeletonPose.label")
    assert len(delete) == 2 and len(skeleton) == 2, "both labels live in RU and EN"
    for index, locale in enumerate(("RU", "EN")):
        assert delete[index] != skeleton[index], (
            f"{locale}: the delete action must not read like the auto-skeleton action"
        )
        assert delete[index], f"{locale}: the delete label may not be empty"

    block = _button_markup(_markup(), "attrDeleteSkelBtn")
    assert 'id="attrDeleteSkelBtn"' in block
    assert 'data-i18n="attr.deleteSkeleton.label"' in block
    assert 'data-i18n-tooltip="attr.deleteSkeleton"' in block, (
        "the tooltip keeps the full meaning of the short label"
    )
    assert "#i-trash" in block, "the icon is unchanged"


def test_timing_row_is_reserved_and_never_toggles_the_layout():
    """W4 owner decision (2026-11-27): the meta strip keeps a stable height.

    Selecting a video frame used to add the timing row and push the tag block
    down by 27px. The row is reserved through a token height; `_refreshAttrBar`
    writes a placeholder instead of toggling `display`.
    """
    attrs = _attrs(_markup(), "attrTiming")
    assert "style=" not in attrs, (
        "the reserved row is always in the flow: no inline display switch"
    )

    block = _function_block(_js(MAIN_JS), "function _refreshAttrBar()")
    assert "document.getElementById('attrTimingValue')" in block
    assert "document.getElementById('attrTiming')" not in block, (
        "code must not reach for the wrapper to hide it"
    )
    assert "tmVal.textContent = '—'" in block, (
        "without a frame the value is the placeholder, not a hidden row"
    )

    css = _css_source(SHELL_CSS)
    rule = re.search(r"\.c-inspector \.attr-timing \{(.*?)\}", css, re.S)
    assert rule, "the reserved timing row needs its own inspector rule"
    assert "min-height: var(--control-sm)" in rule.group(1), (
        "the height comes from a token, never from a measured pixel"
    )
    value = re.search(r"\.c-inspector \.attr-timing \.attr-timing-value \{(.*?)\}", css, re.S)
    assert value and "white-space: nowrap" in value.group(1), (
        "a long frame stamp must not wrap the row and move the tags"
    )


# --------------------------------------------------------------------------
# W5 — trash and drag (items 12, 13 + the Trash-view request; owner decisions
# 2026-11-26, placement review 2026-11-27). The bin stays in the Projects header,
# the drag park is clamped to the viewport, the open lid is not clipped, the
# Trash view hides the project rows but keeps the bin reachable, and the tour
# refuses to start in Trash.
# --------------------------------------------------------------------------

DRAG_TRASH_JS = ROOT / "js" / "features" / "drag-trash.js"
TOUR_GUARD_JS = ROOT / "js" / "features" / "tour-guard.js"


def test_drag_park_flips_above_the_bin_and_is_clamped():
    """W5.2 (item 12): no room below the bin must not push the ghost off-screen."""
    source = _js(DRAG_TRASH_JS)
    assert "const belowY = binRect.top + binRect.height + 16;" in source
    assert "const aboveY = binRect.top - 16 - ghostBox.height;" in source
    assert "window.innerHeight - 8" in source, "the below test needs the viewport height"
    assert "window.innerWidth - ghostBox.width - 8" in source, (
        "the park x is clamped into the viewport"
    )
    assert "const parkY = clamp(" in source and "ghostBox.height - 8" in source, (
        "the park y is clamped too: with no room below and the bin near the top "
        "(expanded shell, extremely short viewport) the flipped park is negative "
        "and the ghost is cut off by the window edge (2026-11-27 audit P2)"
    )
    assert "ghostBox.getBoundingClientRect()" not in source.split("const frame")[1], (
        "the ghost box is measured once in startDrag: a per-frame read would "
        "re-run layout on the element the frame just transformed"
    )
    assert "isSnapTarget" in source, "the magnet zone stays the drop zone"


def test_open_lid_is_not_clipped_by_the_svg_viewport():
    """W5.3 (item 13): the rotated lid must paint outside the 16px icon box."""
    css = _css_source(COMPONENTS_CSS)
    block = re.search(
        r"\.c-trash-target \.c-icon,\s*\.c-trash-target svg \{(.*?)\}", css, re.S
    )
    assert block and "overflow: visible" in block.group(1), (
        "an SVG root clips its own viewport by default and cuts the open lid"
    )

    lid = re.search(r"\.c-trash-target__lid \{(.*?)\}", css, re.S)
    assert lid, "the lid group rule moved"
    assert "transform-box: fill-box" in lid.group(1), (
        "the hinge geometry is unchanged: no clip fix may move the origin"
    )
    assert "transform-origin: 11% 100%" in lid.group(1)


def test_trash_view_hides_the_rows_not_the_trash_toggle():
    """W5.4 (reviewed 2026-11-27): hiding the whole section is a dead end.

    The bin lives in the Projects header, so the header — title and bin — must
    stay rendered and clickable; only the row list goes away.
    """
    block = _function_block(_js(MAIN_JS), "function updateSectionUI()")
    assert "document.getElementById('projects')" in block, (
        "updateSectionUI must hide the row list itself, not the section"
    )
    assert "projectsList.style.display = isTrash ? 'none' : ''" in block, (
        "the rows are hidden in Trash and restored on exit"
    )
    assert "projectsSection.style.display" not in block, (
        "hiding #projectsSection would hide the only in-sidebar bin, i.e. the "
        "way out of the Trash view"
    )
    assert "projectsTitle.textContent" in block, (
        "the header title keeps its own swap: the tour still targets it"
    )

    markup = _markup()
    header = _innards(markup, "projectsSection")
    assert 'id="trashToggleBtn"' in header, (
        "the static bin lives inside the Projects header the Trash view keeps"
    )


def test_tour_refuses_to_start_in_the_trash_view():
    """W5.4 follow-up (owner decision 2026-11-27): no zero-size tour target."""
    source = _js(TOUR_GUARD_JS)
    assert "export function installTourGuard" in source
    assert "installTourGuard();" in source, "the module installs itself at import time"
    assert "document.body.dataset.tourGuard = '1'" in source, "install must be idempotent"
    assert "'#tourBtn'" in source, "the guard owns the single user entry point"
    assert "trash-mode" in source, (
        "the refusal reads the rendered Trash state that updateSectionUI owns"
    )
    assert "'toast.leaveTrash'" in source, (
        "the message is the existing RU/EN key, not a new duplicate string"
    )
    assert "stopImmediatePropagation" in source, (
        "capture alone is not enough: the element listener in main.js must not run"
    )
    assert re.search(r"addEventListener\('click', refuseTourInTrash, true\)", source), (
        "the listener must be a document capture listener"
    )
    assert not re.search(r"\bwindow\.[A-Za-z_$][\w$]*\s*=(?!=)", source), (
        "the guard must not add window globals"
    )

    main = _js(MAIN_JS)
    import_lines = [line for line in main.splitlines() if "tour-guard.js" in line]
    assert len(import_lines) == 1, "exactly one side-effect import of the guard"
    assert "workspace-shell.js" in import_lines[0], (
        "the import rides the existing side-effect line: main.js does not grow"
    )
    assert import_lines[0].index("tour-guard.js") < import_lines[0].index("workspace-shell.js"), (
        "the guard must be imported before the shell: the shell's rail-mode tour "
        "pre-hook is a document capture listener and runs first otherwise, "
        "expanding the sidebar for a tour that never starts and leaving "
        "html[data-tour-expanded] behind (2026-11-27 audit P2)"
    )

    i18n = _js(I18N_JS)
    assert i18n.count("'toast.leaveTrash'") >= 2, "the message exists in RU and EN"


# --------------------------------------------------------------------------
# P2-118 — the shell ships one static meta description (Lighthouse SEO).
# --------------------------------------------------------------------------


def test_head_has_one_static_meta_description():
    """The last Lighthouse SEO failure was a missing `meta[name=description]`.

    The owner lifted ADR-0020 for exactly this line (decision 2026-11-29): one
    static English sentence, no i18n mechanism, because the head is not
    re-rendered by `applyI18nToDOM()` and a localised description would only
    ever show the boot locale to a crawler.
    """
    html = _html()
    head = re.search(r"<head>(.*?)</head>", html, re.S)
    assert head, "index.html has no <head>"
    body = head.group(1)

    metas = re.findall(
        r'<meta\b[^>]*\bname="description"[^>]*>',
        body,
    )
    assert len(metas) == 1, f"index.html declares {len(metas)} meta descriptions"

    content = re.search(r'\bcontent="([^"]*)"', metas[0])
    assert content and content.group(1).strip(), (
        "meta[name=description] must carry a non-empty description"
    )
    assert "DatasetBuilder" in content.group(1), (
        "the description must name the product"
    )
    assert "data-i18n" not in metas[0], (
        "the description is static by decision: no i18n attribute on the head"
    )
