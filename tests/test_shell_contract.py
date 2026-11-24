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
    start = _start_tag(html, element_id)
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
    raise AssertionError(f'<{tag} id="{element_id}"> is never closed')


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
