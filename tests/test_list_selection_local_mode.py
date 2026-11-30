"""W7 — list selection and local mode (owner items 25 and 26).

Item 25: the virtual list repaints only when the visible window of rows moves.
While it does not, ``renderImageList`` synced the rows it had already painted and
used to carry the ``.active`` class only, so "select all" checked the header and
left every rendered row unchecked. The sync now lives in
``js/features/list-selection.js`` and is covered behaviourally by
``tests/js/list-selection.test.mjs`` and by the select-all scenario of
``tests/e2e/v16-fixes.mjs``; here we only pin the wiring and the static markup.

Item 26: assigning images to a user is a team-mode operation. The bulk button
carries ``data-hide-in-local`` so ``js/permissions.js::applyPermissionsToDOM``
and ``js/main.js::_applyAuthVisibility`` hide it in local mode, where the bulk
bar keeps Reset and Trash. The "More" menu builds its own assign item in
``js/main.js`` 900 ms after DOM ready — after both visibility passes ran — so
that path marks it like the bulk twin (``data-hide-in-local`` plus
``data-requires``) and re-runs both passes. Because that late pass runs after
the permission pass, ``_applyAuthVisibility`` must never clear ``display`` on a
``data-requires`` node: the permission pass owns it.
"""
from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INDEX = ROOT / "index.html"
MAIN = ROOT / "js" / "main.js"
LIST_SELECTION = ROOT / "js" / "features" / "list-selection.js"

_COMMENT_RE = re.compile(r"<!--.*?-->", re.S)
_BUTTON_RE = re.compile(r"<button\b(?:[^>\"']|\"[^\"]*\"|'[^']*')*>", re.S)


def _bulk_bar() -> str:
    """The ``#bulkBar`` block, from its opening tag to the neighbouring bar."""
    markup = _COMMENT_RE.sub("", INDEX.read_text(encoding="utf-8"))
    start = markup.index('id="bulkBar"')
    end = markup.index('id="trashBar"', start)
    return markup[start:end]


def _buttons(block: str) -> list[str]:
    return [match.group(0) for match in _BUTTON_RE.finditer(block)]


def _function_body(source: str, name: str) -> str:
    start = source.index(f"function {name}(")
    end = source.index("\n}\n", start)
    return source[start:end]


def test_bulk_assign_button_is_hidden_in_local_mode():
    bar = _bulk_bar()
    assign = [tag for tag in _buttons(bar) if 'data-action="openAssignModal"' in tag]

    assert len(assign) == 1, f"the bulk bar must hold one assign button, found {len(assign)}"
    button = assign[0]
    assert 'data-hide-in-local="1"' in button, (
        "local mode has no users to assign to: the bulk assign button must be "
        "hidden by data-hide-in-local"
    )
    assert 'data-requires="project.manage"' in button, (
        "team mode still gates assign on project.manage"
    )


def test_bulk_bar_keeps_reset_and_trash_in_local_mode():
    bar = _bulk_bar()
    available = {action: tag for tag in _buttons(bar)
                 for action in re.findall(r'data-action="([^"]+)"', tag)}
    for action in ("clearListSelection", "confirmBatchDelete"):
        assert action in available, f"{action} left the bulk bar"
        assert "data-hide-in-local" not in available[action], (
            f"{action} is a local-mode action and must stay visible"
        )


def test_file_ops_menu_assign_item_is_hidden_in_local_mode():
    """The More menu builds its assign item in JS, after the visibility passes.

    So the creation path must mark the node, carry the same RBAC requirement as
    the bulk bar and re-run both passes, otherwise it keeps whatever display the
    element was born with.
    """
    main = MAIN.read_text(encoding="utf-8")
    start = main.index("const fileOpsBtn = document.getElementById('fileOpsBtn')")
    end = main.index("}, 900);", start)
    block = main[start:end]

    assert "setAttribute('data-hide-in-local', '1')" in block, (
        "the created More-menu item must carry data-hide-in-local"
    )
    assert "setAttribute('data-requires', 'project.manage')" in block, (
        "the More-menu item is the bulk Assign twin: team mode gates it on "
        "project.manage too"
    )
    appended = block.index("menu.appendChild(btn)")
    applied = block.index("_applyAuthVisibility()")
    assert applied > appended, (
        "_applyAuthVisibility() must run after the item is inserted: it scans "
        "[data-hide-in-local] and is the local-mode gate for this node"
    )
    permissions = block.find("applyPermissionsToDOM")
    assert permissions > appended, (
        "applyPermissionsToDOM must run after the item is inserted: the "
        "permission pass happened at ~400 ms, before this item existed, and it "
        "owns every data-requires display"
    )


def test_auth_visibility_never_resurrects_an_rbac_owned_node():
    """`_applyAuthVisibility` runs after `applyPermissionsToDOM` at boot.

    Both the 400 ms pass and the 900 ms More-menu build call it, so in team mode
    it must leave `data-requires` elements to the permission pass: clearing
    `display` there brought a control hidden for lack of project.manage back
    until the next auth reload.
    """
    body = _function_body(MAIN.read_text(encoding="utf-8"), "_applyAuthVisibility")

    assert "if (isLocal) el.style.display = 'none';" in body, (
        "local mode still hides every data-hide-in-local node"
    )
    assert "if (!el.hasAttribute('data-requires')) el.style.display = '';" in body, (
        "team mode may only clear display on nodes no permission pass owns"
    )
    assert "else el.style.display = '';" not in body, (
        "the unconditional clear resurrects RBAC-hidden controls"
    )


def test_render_image_list_syncs_selection_when_the_window_is_unchanged():
    main = MAIN.read_text(encoding="utf-8")
    start = main.index("if (!force && startIdx === _lastRenderStart")
    end = main.index("_lastRenderStart = startIdx;", start)
    branch = main[start:end]

    assert "syncVisibleRows(inner, selectedForDelete, currentImageId)" in branch, (
        "the early return must sync the rendered rows' checkboxes, not just .active"
    )
    assert "from './features/list-selection.js'" in main, (
        "the list-selection helper is imported from a feature module"
    )


def test_select_all_and_clear_go_through_the_render():
    """Both entry points rely on the render sync; they must not write checks."""
    main = MAIN.read_text(encoding="utf-8")
    for name in ("toggleSelectAll", "clearListSelection"):
        body = _function_body(main, name)
        assert "renderImageList()" in body, f"{name} must repaint through renderImageList()"
        assert ".img-check" not in body, (
            f"{name} must not touch checkboxes directly: renderImageList owns the sync"
        )


def test_list_selection_module_writes_the_checkbox_property():
    source = LIST_SELECTION.read_text(encoding="utf-8")
    assert "cb.checked = next" in source, (
        "the helper sets the input's checked property; the attribute would not move it"
    )
    assert "setAttribute('checked'" not in source
    assert "window." not in source, "feature modules add no globals"
