"""Dialog accessible names and sprite icon references (M5 / W7).

Two contracts that regressed in the legacy markup and are cheap to protect:

* every ``role="dialog"`` in ``index.html`` names itself (Lighthouse
  ``aria-dialog-name``; the video player failed it before M5);
* every ``<use href="#i-…">`` points at a symbol that exists, and the shared
  close path lives in the sprite instead of being pasted 26 times.
"""
from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INDEX = ROOT / "index.html"
SPRITE_SYMBOL = re.compile(r'<symbol id="([^"]+)"')
USE_REF = re.compile(r'<use href="#([^"]+)"')


def _index() -> str:
    return INDEX.read_text(encoding="utf-8")


def _dialogs(html: str):
    return re.findall(r'<div class="modal-backdrop" id="([^"]+)">(.*?)(?=<div class="modal-backdrop"|</body>)',
                      html, re.S)


def test_every_dialog_has_an_accessible_name():
    html = _index()
    ids = set(re.findall(r'id="([^"]+)"', html))
    unnamed = []
    for modal_id, body in _dialogs(html):
        tag = re.search(r'role="dialog"[^>]*', body)
        if not tag:
            unnamed.append(f"{modal_id}: no role=dialog")
            continue
        labelledby = re.search(r'aria-labelledby="([^"]+)"', tag.group(0))
        if labelledby and labelledby.group(1) in ids:
            continue
        if re.search(r'aria-label="[^"]+"', tag.group(0)):
            continue
        unnamed.append(modal_id)
    assert not unnamed, f"dialogs without an accessible name: {unnamed}"


def test_every_sprite_reference_resolves():
    html = _index()
    symbols = set(SPRITE_SYMBOL.findall(html))
    refs = set(USE_REF.findall(html))
    missing = sorted(refs - symbols)
    assert not missing, f"<use> points at missing symbols: {missing}"


def test_close_icon_is_one_sprite_symbol():
    html = _index()
    close_path = 'M18 6L6 18M6 6l12 12'
    # The path belongs to the sprite definition only; every control uses <use>.
    assert html.count(close_path) == 1, (
        "the close path must live in #i-close only; paste <use href=\"#i-close\"> instead"
    )
    assert 'id="i-close"' in html


def test_video_controls_are_named_icon_buttons():
    html = _index()
    controls = re.search(r'id="videoPlayerCustomControls"(.*?)</div>\s*<canvas', html, re.S)
    assert controls, "video player controls block missing"
    body = controls.group(1)
    for action, key in (
        ("vpTogglePlay", "video.play"),
        ('vpStep" data-args="-1', "video.prevFrame"),
        ('vpStep" data-args="1', "video.nextFrame"),
    ):
        block = re.search(re.escape(action) + r'[^>]*>(.*?)</button>', body, re.S)
        assert block, f"{action} button missing"
        button = body[block.start():block.end()]
        assert f'data-i18n-aria-label="{key}"' in button, f"{action} lost its i18n aria-label"
        assert 'aria-label=' in button, f"{action} has no literal fallback name"
        assert '#i-' in button, f"{action} still uses a text glyph"


IMPORT_SOURCE_ICON = re.compile(
    r'<span class="import-source-icon"(?P<attrs>[^>]*)>(?P<body>.*?)</span>', re.S)
USE_REF_NAME = re.compile(r'<use href="#(i-[\w-]+)"')


def test_import_source_rows_use_sprite_icons():
    """Item 27 / W10: monochrome sprite icons instead of coloured letter tiles.

    Each row in ``#importSourceModal`` must carry exactly one decorative tile
    whose only content is a resolvable ``<use>``; no inline style may creep back
    into a row (that was how the old brand colours were painted).
    """
    html = _index()
    symbols = set(SPRITE_SYMBOL.findall(html))
    block = re.search(
        r'<div class="modal-backdrop" id="importSourceModal">(.*?)'
        r'(?=<div class="modal-backdrop"|</body>)', html, re.S)
    assert block, "importSourceModal missing"
    modal = block.group(1)
    rows = re.findall(r'<button class="import-source-item"[^>]*>(.*?)</button>',
                      modal, re.S)
    assert rows, "import-source rows missing"
    tiles = IMPORT_SOURCE_ICON.findall(modal)
    assert len(tiles) == len(rows), f"{len(rows)} rows but {len(tiles)} icon tiles"
    for row in rows:
        assert 'style="' not in row, "import-source rows must not carry inline styles"
    for attrs, body in tiles:
        assert 'aria-hidden="true"' in attrs, "the icon tile must be aria-hidden"
        refs = USE_REF_NAME.findall(body)
        assert refs, "the icon tile has no sprite <use>"
        missing = [ref for ref in refs if ref not in symbols]
        assert not missing, f"<use> points at missing symbols: {missing}"
        leftover = re.sub(r"<[^>]+>", "", body).strip()
        assert not leftover, f"letter tile left in the import-source icon: {leftover!r}"
