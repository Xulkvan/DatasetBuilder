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
``blur_regions`` occurrence that carries a write method within 600 characters
may exist in the writer only. Reads (``GET``) stay allowed anywhere.
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
JS_DIR = ROOT / "js"
WRITER = "js/features/blur-persist.js"

# The window: enough for the URL plus a long options object (a `method` written
# ~300 characters after the URL still belongs to it), small enough that a
# neighbouring statement cannot lend its method to an unrelated URL.
WINDOW = 600
ENDPOINT = "blur_regions"
# The endpoint as a whole token. `include_blur_regions` (a full-backup settings
# key in js/main.js) is not a blur URL; without the word boundary, widening the
# window attributes that key's neighbouring `method: 'POST'` to it.
ENDPOINT_SITE = re.compile(r"(?<![\w])" + ENDPOINT + r"\b")
# Fetch normalises a standard method, so `method:'post'` is a working direct
# write: match any case, with or without quotes, with or without spaces.
WRITE_METHOD = re.compile(r"method\s*:\s*['\"]?(POST|DELETE)['\"]?", re.I)


def _js_files():
    return sorted(path for path in JS_DIR.rglob("*.js") if path.is_file())


def _write_sites(path):
    """Return ``[(line, method)]`` for every blur write in ``path``.

    Only the *nearest* method inside the window counts: in one expression with
    two branches the neighbouring branch's ``method:`` must not lend itself to a
    URL that has its own. The window is ``WINDOW`` characters either side of the
    endpoint, so a method written more than 600 characters away is not seen.
    """
    text = path.read_text(encoding="utf-8")
    sites = []
    for match in ENDPOINT_SITE.finditer(text):
        start = max(0, match.start() - WINDOW)
        end = min(len(text), match.end() + WINDOW)
        window = text[start:end]
        endpoint_at = match.start() - start
        nearest = None
        for method in WRITE_METHOD.finditer(window):
            distance = abs(method.start() - endpoint_at)
            if nearest is None or distance < nearest[0]:
                nearest = (distance, method.group(1).upper())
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
    assert ENDPOINT_SITE.search(text), (
        "the open image still loads its blur list for the overlay"
    )
    assert not _write_sites(main), "js/main.js must not write the blur list"


# The guard above is only as good as its scanner. These tests feed the module's
# own ``_write_sites`` synthetic sources, so a future regression written in a
# form the regex misses cannot make the guard pass vacuously.


def _scan(tmp_path, name, source):
    path = tmp_path / name
    path.write_text(source, encoding="utf-8")
    return _write_sites(path)


def test_scanner_sees_a_lowercase_post_direct_write(tmp_path):
    """Fetch normalises the method, so ``method:'post'`` is a real write."""
    assert _scan(
        tmp_path,
        "lower-post.js",
        "await api('/api/images/' + id + '/blur_regions', {method:'post',"
        " headers: {'Content-Type': 'application/json'}, body: JSON.stringify(list)});\n",
    ) == [(1, "POST")]


def test_scanner_sees_a_lowercase_delete_direct_write(tmp_path):
    """An unquoted lowercase ``delete`` clears the list just as well."""
    assert _scan(
        tmp_path,
        "lower-delete.js",
        "await api('/api/images/' + id + '/blur_regions', {method:'delete'});\n",
    ) == [(1, "DELETE")]


def test_scanner_attributes_a_method_written_far_after_the_url(tmp_path):
    """The window is 600 characters: a long options object still counts."""
    filler = "x" * 320
    assert _scan(
        tmp_path,
        "far.js",
        "api('/api/images/' + id + '/blur_regions', { headers: { 'X-Note': '"
        + filler + "' }, method: 'DELETE' });\n",
    ) == [(1, "DELETE")]


def test_scanner_does_not_report_a_read(tmp_path):
    """A GET names no method, so it is not a write site."""
    assert _scan(
        tmp_path,
        "read.js",
        "const list = await api('/api/images/' + id + '/blur_regions');\n",
    ) == []
