"""Phase 7 release contract for the Apple Pro shell.

These tests protect the *machine* part of the final state, not the prose:

- the command manifest is frozen (a real command change needs an owner
  decision, so the file hash and the inventory counts are pinned);
- the dead animation hooks are gone from ``js/main.js`` / ``js/canvas.js``
  while ``row-leaving`` stays because live modules still read it;
- the legacy aliases are still on the shell nodes and still queried by
  ``js/main.js``;
- the shipped documents describe the shipped shell (no pre-shell layout claims,
  no 420 ms save pulse);
- the changelog names the shell work in RU and EN;
- version.py, package.json and the ADR index agree.

If a real command changes, update ``MANIFEST_SHA256`` and the counts *with* the
owner's approval — never to make this test pass.
"""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
MANIFEST = ROOT / "docs" / "design" / "apple-pro-shell" / "action-manifest.json"
INVENTORY = ROOT / "docs" / "design" / "apple-pro-shell" / "inventory.md"
INDEX = ROOT / "index.html"
MAIN_JS = ROOT / "js" / "main.js"
CANVAS_JS = ROOT / "js" / "canvas.js"
CHANGELOG = ROOT / "js" / "changelog.js"
STYLE_CSS = ROOT / "style.css"
DESIGN = ROOT / "docs" / "design" / "DESIGN.md"
MOTION = ROOT / "docs" / "design" / "motion-spec.md"
PACK = ROOT / "docs" / "design" / "apple-pro-shell"
ADR_README = ROOT / "docs" / "adr" / "README.md"
ADR_0021 = ROOT / "docs" / "adr" / "0021-apple-pro-shell.md"

# Captured 2026-11-25 and confirmed unchanged in Phase 7: no command changed.
MANIFEST_SHA256 = "84d2a517834947162a0edf352dc4df36f8941f306c1de58e5a827228c286024f"

MANIFEST_COUNTS = {
    "toolbar": 19,
    "sidebar_header": 9,
    "projects": 4,
    "upload": 4,
    "images": 5,
    "attr_bar": 24,
    "tags": 5,
    "dynamic_rows": 7,
}

# Removed in Phase 7: the CSS rules were already gone, only toggles remained.
DEAD_HOOKS = (
    "just-updated",
    "just-unflagged",
    "img-fade-in",
    "skeleton-pop",
    "batch-processed",
    "box-enter",
    "'settling'",
)


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def _squash(text: str) -> str:
    return re.sub(r"\s+", " ", text)


# ---------------------------------------------------------------------------
# Manifest / inventory
# ---------------------------------------------------------------------------


def test_manifest_is_unchanged_without_an_owner_decision():
    digest = hashlib.sha256(MANIFEST.read_bytes()).hexdigest()
    assert digest == MANIFEST_SHA256, (
        "action-manifest.json changed. A command change needs an owner decision; "
        "update MANIFEST_SHA256 only together with that approval."
    )


def test_manifest_counts_match_the_inventory():
    manifest = json.loads(_read(MANIFEST))
    assert manifest["version"] == 1
    counts = {key: len(value) for key, value in manifest.items()
              if isinstance(value, list)}
    assert counts == MANIFEST_COUNTS

    inventory = _squash(_read(INVENTORY))
    assert "| Toolbar buttons | 19 |" in inventory
    assert "| Sidebar header actions | 9 |" in inventory
    assert "| Attribute bar | 20 buttons + 2 fields + 2 displays |" in inventory


# ---------------------------------------------------------------------------
# Phase 7 cleanup
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("hook", DEAD_HOOKS)
def test_dead_animation_hooks_are_gone_from_the_shell_js(hook: str):
    for path in (MAIN_JS, CANVAS_JS):
        assert hook not in _read(path), (
            f"{path.name} still toggles the removed '{hook}' hook"
        )


def test_row_leaving_stays_because_live_consumers_read_it():
    """`row-leaving` is not a dead hook: drag, restore and main read it."""
    drag = _read(ROOT / "js" / "features" / "drag-trash.js")
    restore = _read(ROOT / "js" / "features" / "w2a" / "selection-restore.js")
    assert "not(.row-leaving)" in drag
    assert "not(.row-leaving)" in restore
    assert "row-leaving" in _read(MAIN_JS)


def test_no_animate_indices_option_survives_render_boxes():
    main = _read(MAIN_JS)
    assert "animateIndices" not in main
    assert "settlingIdx" not in main


def test_legacy_aliases_are_still_on_the_shell_nodes():
    index = _read(INDEX)
    for markup in (
        'class="c-toolbar toolbar"',
        'class="c-sidebar sidebar"',
        'class="sidebar-body"',
        'class="attr-bar c-inspector__content"',
        'class="attr-actions"',
        'class="tag-chips-bar"',
    ):
        assert markup in index, f"missing legacy alias: {markup}"


def test_legacy_aliases_still_have_runtime_consumers():
    """Deleting an alias is only safe when no handler queries it.

    `.attr-actions` left this list in the W4 audit fix: the only reader was the
    dead `_addValidateButton` insert factory in `_installAttrBar` (the static
    button always existed), so nothing queries the class from JS any more. It
    stays on the node for the stylesheet.

    2026-11-29: `drag-trash.js` no longer binds a keydown handler to `.sidebar`
    (the second Ctrl+Z owner that shadowed the list undo). The bare class keeps
    two readers — `main.js` (`closest('.sidebar, .modal-backdrop, …')`) and
    `style.css` — so the per-file assertion for the drag module is gone while
    the alias itself is still protected.
    """
    main = _read(MAIN_JS)
    for selector in (".toolbar", ".attr-bar", ".tag-chips-bar", ".sidebar-body",
                     ".sidebar"):
        assert selector in main, f"{selector} is gone but main.js still reads it"
    drag = _read(ROOT / "js" / "features" / "drag-trash.js")
    assert ".sidebar-body" in drag
    assert ".sidebar {" in _read(STYLE_CSS), (
        ".sidebar is still a stylesheet hook; drop the alias from index.html "
        "only when main.js and the stylesheet both stop using it"
    )


# ---------------------------------------------------------------------------
# Documentation reconciliation
# ---------------------------------------------------------------------------


def test_design_md_describes_the_shipped_shell():
    design = _read(DESIGN)
    flat = _squash(design)
    for fact in (
        "one row, 52px",
        "Expanded sidebar **272px**",
        "collapsed rail **52px**",
        "Trailing pane **300px**",
        "capped at **260px**",
        "Below **1100px** the inspector is a modal overlay",
        # W4.2 (owner decision 2026-11-26): the pane keeps no header and no X.
        "no title bar and no close button",
        "**No bottom status bar.**",
        "status host lives at the end of the toolbar leading zone",
        # W11.3: the shipped sidebar, the tiles and the bin location.
        "one row of three compact tiles",
        "The bin itself stays in the **Projects header**",
        "Behaviour is an icon, not a colour",
    ):
        assert fact in flat, f"DESIGN.md no longer states: {fact}"


def test_design_md_keeps_typography_colour_and_image_pipeline():
    design = _read(DESIGN)
    for anchor in ("## 2. Typography", "## 3. Colour", "Photo proportions (16.0 W5)"):
        assert anchor in design


def test_motion_spec_matches_the_shell_motion():
    motion = _read(MOTION)
    for fact in (
        "180ms `--ease-emphasized`",
        "Panels and menus **fade** (120ms)",
        "no overshoot",
        "per-component",
        "400ms",
        "prefers-reduced-transparency",
        "prefers-contrast",
        "frozen trash lid",
        "rows never travel",
        "272 ↔ 52",
        "Behaviour icon / box chrome (W3.3)",
    ):
        assert fact in motion, f"motion-spec.md no longer states: {fact}"


@pytest.mark.parametrize(
    "relative, stale",
    [
        ("docs/design/apple-pro-shell/verification.md", "save-only"),
        ("docs/design/apple-pro-shell/verification.md", "save only in center"),
        ("docs/design/apple-pro-shell/shell-spec.md", "save only in center"),
        ("docs/design/apple-pro-shell/shell-spec.md", "title subtitle hidden"),
        ("docs/design/apple-pro-shell/implementation-plan.md",
         "Forced rail at ≤1100"),
        ("docs/design/apple-pro-shell/implementation-plan.md",
         "title subtitle hidden."),
        ("docs/design/apple-pro-shell/README.md", "Implementation status:** not started"),
        ("docs/design/DESIGN.md", "882×94"),
        ("docs/design/DESIGN.md", "status bar 28"),
        ("docs/design/DESIGN.md", "position: sticky; top: 0"),
        ("docs/design/motion-spec.md", "virtual scroller + FLIP"),
        ("docs/design/motion-spec.md", "one list reflow"),
        ("docs/design/apple-pro-shell/verification.md",
         "inspector, More, drag, resize) stays"),
    ],
)
def test_stale_pre_shell_wording_is_gone(relative: str, stale: str):
    assert stale not in _read(ROOT / relative), (
        f"{relative} still contains the stale shell wording: {stale}"
    )


def test_save_pulse_documents_say_400ms():
    css = _read(STYLE_CSS)
    assert "animation: indicatorSaved 400ms" in css
    verification = _read(PACK / "verification.md")
    assert "**400ms**" in verification
    shell_motion = _read(PACK / "motion-spec.md")
    assert "existing 400ms scale pulse" in shell_motion
    # 420 may survive only as a labelled historical note, never as the value.
    assert "420ms pulse" not in verification
    assert "420ms scale pulse" not in shell_motion


def test_shell_pack_reports_implementation_status():
    readme = _read(PACK / "README.md")
    assert "implemented in v16.0.0" in readme.lower()
    assert "not started" not in readme
    plan = _read(PACK / "implementation-plan.md")
    assert "**Status (2026-11-26): done.**" in plan


def test_adr_index_lists_0021_as_implemented():
    rows = [line for line in _read(ADR_README).splitlines()
            if "0021-apple-pro-shell.md" in line]
    assert rows, "docs/adr/README.md has no ADR-0021 row"
    assert "V16.0.0" in rows[0] and "implemented" in rows[0]
    adr = _read(ADR_0021)
    assert "Implemented in V16.0.0" in adr
    assert "post-16.0" not in adr
    assert "## Реализация" in adr


# ---------------------------------------------------------------------------
# Release surface
# ---------------------------------------------------------------------------


def test_version_py_and_package_json_are_in_sync():
    version_py = _read(ROOT / "version.py")
    app_version = re.search(r'^APP_VERSION\s*=\s*["\']([^"\']+)["\']',
                            version_py, re.M).group(1)
    package = json.loads(_read(ROOT / "package.json"))
    assert app_version == "V16.2.0"
    assert package["version"] == app_version[1:]


def test_changelog_names_the_shell_work_in_ru_and_en():
    source = _read(CHANGELOG)
    start = source.index("version: 'V16.0.0'")
    end = source.index("version: 'V15.8.0'")
    entry = source[start:end]
    ru, _, en = entry.partition("changesEn:")

    assert ru and en, "the V16.0.0 entry must carry changes and changesEn"

    for block, words in (
        (ru, ("единый тулбар", "«Ещё»", "свёрнутая боковая панель",
              "инспектор справа", "1024–1920", "reduced motion")),
        (en, ("single-row toolbar", "More", "collapsed sidebar",
              "trailing inspector", "1920", "reduced motion")),
    ):
        for word in words:
            assert word in block, f"V16.0.0 changelog is missing {word!r}"


def test_readme_mypy_baseline_matches_the_file():
    """README quotes the baseline; it must be the real file, not a stale ~127."""
    readme = _read(ROOT / "README.md")
    baseline = _read(ROOT / "mypy-baseline.txt")
    count = len([line for line in baseline.splitlines() if line.strip()])
    # V16.1.0 follow-up (2026-12-03): two resolved routers/images.py entries removed; keep README in sync.
    # 2026-12-14 sync: one more resolved routers/images.py entry removed.
    assert count == 88, "mypy-baseline.txt changed; update the README with it"
    assert f"{count} ошиб" in readme
    assert "~127" not in readme
