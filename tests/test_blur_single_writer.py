"""V16 S2.1 — one blur writer, ordered.

``POST /api/images/{id}/blur_regions`` is replace-all (``routers/images.py``:
delete, then insert). While more than one module could write it, a queued
undo/redo write could land *after* a direct write from another path and leave
the server holding a privacy state the user had already left — ``Ctrl+Z`` then
"Blur selected" ended with the region back, ``draw`` then ``Ctrl+Z`` restored a
region the user had removed.

The owner decision (2026-11-28, variant A) makes the local list
(``window._currentBlurRegions``) the single source of truth: every blur write is
a replace-all through ``_blurQueue`` in ``js/features/blur-persist.js``, and no
blur path does a server read-modify-write. This test pins that: a
``blur_regions`` occurrence that carries ``method: 'POST'`` or
``method: 'DELETE'`` within 200 characters may exist in the writer only. Reads
(``GET``) stay allowed anywhere.
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
JS_DIR = ROOT / "js"
WRITER = "js/features/blur-persist.js"

# The plan's window: enough for the URL plus its options object, small enough
# that a neighbouring statement cannot lend its method to an unrelated URL.
WINDOW = 200
ENDPOINT = "blur_regions"
WRITE_METHOD = re.compile(r"method:\s*['\"](POST|DELETE)['\"]")


def _js_files():
    return sorted(path for path in JS_DIR.rglob("*.js") if path.is_file())


def _write_sites(path):
    """Return ``[(line, method)]`` for every blur write in ``path``.

    Only the *nearest* method inside the window counts: in one expression with
    two branches the neighbouring branch's ``method:`` must not lend itself to a
    URL that has its own.
    """
    text = path.read_text(encoding="utf-8")
    sites = []
    for match in re.finditer(ENDPOINT, text):
        start = max(0, match.start() - WINDOW)
        end = min(len(text), match.end() + WINDOW)
        window = text[start:end]
        endpoint_at = match.start() - start
        nearest = None
        for method in WRITE_METHOD.finditer(window):
            distance = abs(method.start() - endpoint_at)
            if nearest is None or distance < nearest[0]:
                nearest = (distance, method.group(1))
        if nearest:
            line = text.count("\n", 0, match.start()) + 1
            sites.append((line, nearest[1]))
    return sites


def test_only_the_blur_writer_posts_or_deletes_blur_regions():
    """No blur path outside ``js/features/blur-persist.js`` writes the list."""
    offenders = {}
    for path in _js_files():
        rel = path.relative_to(ROOT).as_posix()
        if rel == WRITER:
            continue
        sites = _write_sites(path)
        if sites:
            offenders[rel] = sites
    assert not offenders, (
        "every blur write must go through _blurQueue in "
        f"{WRITER}; these modules still write /{ENDPOINT} directly: {offenders}"
    )


def test_the_writer_covers_both_the_replace_and_the_clear():
    """The scan is non-vacuous: the writer itself is found, with both methods."""
    sites = _write_sites(ROOT / WRITER)
    methods = [method for _line, method in sites]
    assert "POST" in methods, (
        f"{WRITER} must replace the list with a POST; found {sites}"
    )
    assert "DELETE" in methods, (
        f"{WRITER} must clear the list with a DELETE; found {sites}"
    )


def test_reads_of_blur_regions_stay_allowed():
    """A GET is a read, not a writer: main.js may still load the list."""
    main = ROOT / "js" / "main.js"
    text = main.read_text(encoding="utf-8")
    assert ENDPOINT in text, "the open image still loads its blur list for the overlay"
    assert not _write_sites(main), "js/main.js must not write the blur list"
