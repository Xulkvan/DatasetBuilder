"""Design-token contract for ``style.css``.

Catches the silent failures a stylesheet accumulates over years: a ``var()``
pointing at a token nobody defines, a dark-theme override that has no light
counterpart, or a motion token disappearing from the system.
"""
from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CSS = ROOT / "style.css"

# Set at runtime (JS/inline style), never declared in the stylesheet.
RUNTIME_VARS = {"--box-color", "--thumb-size-project"}

REQUIRED_TOKENS = {
    "--text-primary", "--text-secondary", "--accent", "--bg-app",
    "--bg-surface", "--bg-hover", "--hairline", "--radius-sm",
    "--radius-card", "--dur-instant", "--dur-fast", "--dur-normal",
    "--dur-lift", "--dur-slow", "--ease-out", "--ease-in",
    "--ease-standard", "--ease-emphasized", "--ease-spring",
}


def _css() -> str:
    return CSS.read_text(encoding="utf-8")


def _block(css: str, selector: str) -> str:
    start = css.find(selector)
    assert start >= 0, f"selector {selector!r} missing from style.css"
    open_brace = css.find("{", start)
    depth = 0
    for idx in range(open_brace, len(css)):
        if css[idx] == "{":
            depth += 1
        elif css[idx] == "}":
            depth -= 1
            if depth == 0:
                return css[open_brace:idx]
    raise AssertionError(f"unterminated block for {selector!r}")


def test_every_used_var_is_defined():
    css = _css()
    defined = set(re.findall(r"(--[a-z0-9-]+)\s*:", css))
    used = set(re.findall(r"var\((--[a-z0-9-]+)", css))
    missing = used - defined - RUNTIME_VARS
    assert not missing, f"var() without a definition: {sorted(missing)}"


def test_dark_theme_only_overrides_known_tokens():
    css = _css()
    root = set(re.findall(r"(--[a-z0-9-]+)\s*:", _block(css, ":root")))
    dark = set(re.findall(r"(--[a-z0-9-]+)\s*:", _block(css, 'html[data-theme="dark"]')))
    assert not (dark - root), f"dark-only tokens: {sorted(dark - root)}"


def test_motion_and_surface_tokens_exist():
    defined = set(re.findall(r"(--[a-z0-9-]+)\s*:", _css()))
    assert not (REQUIRED_TOKENS - defined), (
        f"required tokens missing: {sorted(REQUIRED_TOKENS - defined)}"
    )


def test_reduced_motion_is_honoured():
    assert "prefers-reduced-motion" in _css(), (
        "style.css must keep a prefers-reduced-motion section"
    )
