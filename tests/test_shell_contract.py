"""Shell contract: the Apple Pro shell may move a command, never lose or clone it.

Phase 0 guardrail for ``docs/design/apple-pro-shell/``. The baseline is
``action-manifest.json`` captured from ``index.html`` on 2026-11-25; a shell
phase that drops an ``id``/``data-action``, duplicates a node or rebuilds the
primary button fails here before anyone looks at a screenshot.

Not asserted yet (Phase 4): ``#attrBar``/``#tagChipsBar`` inside ``#inspector``.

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

# Nodes that must survive every shell phase exactly once (inventory В§7).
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
        "#attrBar must keep an .attr-actions container: main.js::_installAttrBar "
        "inserts the validate button into it"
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
# Phase 2 вЂ” toolbar composition: More is a container, the centre has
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
