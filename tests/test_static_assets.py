"""Every local asset referenced by ``index.html`` must exist on disk.

This is the exact failure mode that forced the ``app.mount("/css")`` and
``build.spec`` additions in W2a: a stylesheet or module referenced by the shell
but missing from the repository (or from the desktop bundle) only shows up as a
404 at runtime.
"""
from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INDEX = ROOT / "index.html"
BUILD_SPEC = ROOT / "build.spec"

TAG_RE = re.compile(r"<(?:link|script)\b[^>]*>", re.I | re.S)
ATTR_RE = re.compile(r"""\b(?:href|src)=["']([^"']+)["']""", re.I)


def _local_assets() -> set[str]:
    html = INDEX.read_text(encoding="utf-8")
    assets: set[str] = set()
    for tag in TAG_RE.findall(html):
        for value in ATTR_RE.findall(tag):
            if value.startswith("/") and not value.startswith("//"):
                assets.add(value)
    return assets


def test_local_links_and_scripts_exist():
    assets = _local_assets()
    assert assets, "index.html references no local assets"
    missing = sorted(a for a in assets if not (ROOT / a.lstrip("/")).is_file())
    assert not missing, f"index.html references missing files: {missing}"


def test_component_stylesheet_is_served_and_bundled():
    assert "/css/components.css" in _local_assets()
    spec = BUILD_SPEC.read_text(encoding="utf-8")
    assert '("css", "css")' in spec, (
        "build.spec must bundle css/ or the desktop build 404s on /css/components.css"
    )
