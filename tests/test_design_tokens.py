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
    # V16 W1 — design foundation
    "--surface-1", "--surface-2", "--surface-3",
    "--text-tertiary", "--separator", "--fill-1", "--fill-2",
    "--space-1", "--space-4", "--space-10",
    "--control-sm", "--control-md", "--control-lg",
    "--toolbar", "--statusbar",
    "--radius-xs", "--radius-md", "--radius-lg", "--radius-xl",
    "--elev-1", "--elev-2", "--elev-3",
    "--font-11", "--font-13", "--font-17", "--font-28",
    # V16 M2 — danger fill (white text on --danger was 3.54:1)
    "--danger-fill",
}

# Legacy names stay as aliases during the migration (AGENTS.md §4.3).
LEGACY_ALIASES = {
    "--bg-surface": "--surface-1",
    "--bg-hover": "--fill-1",
    "--hairline": "--separator",
    "--hairline-strong": "--separator-strong",
    "--radius-card": "--radius-lg",
    "--shadow-soft": "--elev-1",
    "--shadow-modal": "--elev-3",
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


def test_legacy_tokens_alias_the_system():
    """Old names must resolve to the canonical tokens during the migration."""
    root = _block(_css(), ":root")
    for legacy, canonical in LEGACY_ALIASES.items():
        pattern = rf"{re.escape(legacy)}\s*:\s*var\(\s*{re.escape(canonical)}\s*\)"
        assert re.search(pattern, root), (
            f"{legacy} must alias {canonical} so legacy CSS keeps working"
        )


def test_w1_surface_controls_use_compact_radius():
    """W1 radius pass: 8px -> 6px for rows and inputs on touched surfaces."""
    css = _css()
    selectors = (".attr-input", ".attr-btn", ".beh-btn", ".sort-menu button")
    for selector in selectors:
        body = _block(css, selector + " {")
        assert "border-radius: var(--radius-sm)" in body, (
            f"{selector} must use --radius-sm (6px) after the W1 radius pass"
        )


def test_w1_attribute_bar_card_uses_sheet_radius():
    """W1 radius pass: the attribute-bar card goes from 16px to --radius-lg."""
    body = _block(_css(), ".attr-bar {")
    assert "border-radius: var(--radius-lg)" in body, (
        ".attr-bar must use --radius-lg (14px) after the W1 radius pass"
    )


def test_danger_fill_keeps_white_text_readable():
    """M2: the confirm dialog's danger button was white on ``--danger``.

    ``--danger`` is the *ink* colour (delete icons, error text). Behind white
    text it measured 3.54:1 in light and 3.30:1 in dark, so the fill has its own
    token that must stay at or above 4.5:1 in both themes.
    """

    def luminance(hexcolor: str) -> float:
        channels = [int(hexcolor[i : i + 2], 16) / 255 for i in (1, 3, 5)]

        def linear(c: float) -> float:
            return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4

        r, g, b = (linear(c) for c in channels)
        return 0.2126 * r + 0.7152 * g + 0.0722 * b

    def contrast(a: str, b: str) -> float:
        la, lb = luminance(a), luminance(b)
        hi, lo = max(la, lb), min(la, lb)
        return (hi + 0.05) / (lo + 0.05)

    css = _css()
    for selector in (":root", 'html[data-theme="dark"]'):
        block = _block(css, selector)
        match = re.search(r"--danger-fill:\s*(#[0-9a-fA-F]{6})", block)
        assert match, f"{selector} must define --danger-fill"
        ratio = contrast(match.group(1), "#ffffff")
        assert ratio >= 4.5, (
            f"{selector} --danger-fill {match.group(1)} gives {ratio:.2f}:1 with white"
        )
    assert "var(--danger-fill)" in _block(css, ".btn-danger {"), (
        ".btn-danger must paint --danger-fill, not the ink token"
    )


def test_inter_is_self_hosted_and_preloaded():
    """No CDN: the variable face ships with the app and is preloaded."""
    css = _css()
    assert "@font-face" in css
    assert "fonts/InterVariable.woff2" in css
    assert "font-display: swap" in css
    assert (ROOT / "fonts" / "InterVariable.woff2").is_file()
    index = (ROOT / "index.html").read_text(encoding="utf-8")
    assert 'rel="preload"' in index and "InterVariable.woff2" in index
