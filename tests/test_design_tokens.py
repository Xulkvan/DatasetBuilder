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
KIT = ROOT / "css" / "components.css"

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


def _luminance(hexcolor: str) -> float:
    channels = [int(hexcolor[i : i + 2], 16) / 255 for i in (1, 3, 5)]

    def linear(c: float) -> float:
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4

    r, g, b = (linear(c) for c in channels)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def _contrast(a: str, b: str) -> float:
    la, lb = _luminance(a), _luminance(b)
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)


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
    css = _css()
    for selector in (":root", 'html[data-theme="dark"]'):
        block = _block(css, selector)
        match = re.search(r"--danger-fill:\s*(#[0-9a-fA-F]{6})", block)
        assert match, f"{selector} must define --danger-fill"
        ratio = _contrast(match.group(1), "#ffffff")
        assert ratio >= 4.5, (
            f"{selector} --danger-fill {match.group(1)} gives {ratio:.2f}:1 with white"
        )
    assert "var(--danger-fill)" in _block(css, ".btn-danger {"), (
        ".btn-danger must paint --danger-fill, not the ink token"
    )


def test_primary_action_paints_the_primary_fill_not_a_gradient():
    """M5: ``#pipelineBtn`` painted accent→success behind white 13px text.

    White on ``--success`` measures 2.02:1 in dark and the accent end 3.65:1,
    so the label failed AA on part of its own background and the gradient broke
    DESIGN §3 (status colours are semantic only). The primary tier is the
    single fill every primary action uses, and this test pins its contrast.
    """
    css = _css()
    overrides = re.findall(r"#pipelineBtn[^{]*\{[^}]*\}", css)
    assert not [b for b in overrides if "background" in b], (
        "#pipelineBtn must not declare its own background; use .c-button--primary"
    )
    kit = KIT.read_text(encoding="utf-8")
    assert "background: var(--accent-fill)" in _block(kit, ".c-button--primary {")
    for selector in (":root", 'html[data-theme="dark"]'):
        match = re.search(r"--accent-fill:\s*(#[0-9a-fA-F]{6})", _block(css, selector))
        assert match, f"{selector} must define --accent-fill"
        ratio = _contrast(match.group(1), "#ffffff")
        assert ratio >= 4.5, (
            f"{selector} --accent-fill {match.group(1)} gives {ratio:.2f}:1 with white"
        )


def test_kit_text_respects_the_11px_floor():
    """DESIGN §2: no UI text below 11px, badges use 11 rather than 9-10.

    M5 measured a 10px badge and 10px kbd hints in the browser. The kit is new
    code, so the floor is enforced here instead of being documentation only;
    W2a's legacy-sheet badge follows the same token.
    """
    kit = KIT.read_text(encoding="utf-8")
    declarations = re.findall(r"font-size:\s*([^;]+);", kit)
    assert declarations, "components.css must declare font sizes"
    literals = [
        float(match.group(1))
        for value in declarations
        if (match := re.fullmatch(r"\s*(\d+(?:\.\d+)?)px\s*", value))
    ]
    below = sorted({value for value in literals if value < 11})
    assert not below, f"kit text below the 11px floor: {below}"
    badge = _block(_css(), ".c-icon-button .badge {")
    assert "font-size: var(--font-11)" in badge, (
        "the sidebar badge must use the 11px token, not a 9-10px literal"
    )


def _hex_token(block: str, name: str) -> str:
    """The literal colour a token is set to inside one theme block."""
    match = re.search(rf"{re.escape(name)}\s*:\s*(#[0-9a-fA-F]{{6}})", block)
    assert match, f"{name} must be a hex token in this block"
    return match.group(1)


def test_command_palette_secondary_text_meets_aa_in_both_themes():
    """P2-30: the palette kind labels and the empty hint were ``--text-tertiary``.

    ``#8e8e93`` on ``#ffffff`` measures 3.26:1, below WCAG AA for their 11px
    text. Both rules now paint a secondary text token; this test resolves the
    token they name in ``:root`` and in the dark block, measures it against
    ``--surface-1`` (the palette is a solid surface in both themes) and holds
    it at 4.5:1, so swapping the token back to a faint one fails here.
    """
    css = _css()
    for selector in (".command-item__kind {", ".command-empty__hint {"):
        body = _block(css, selector)
        match = re.search(r"color:\s*var\((--[a-z0-9-]+)\)", body)
        assert match, f"{selector[:-2]} must paint a text token"
        token = match.group(1)
        for theme in (":root", 'html[data-theme="dark"]'):
            block = _block(css, theme)
            text = _hex_token(block, token)
            surface = _hex_token(block, "--surface-1")
            ratio = _contrast(text, surface)
            assert ratio >= 4.5, (
                f"{selector[:-2]} {token} {text} on {theme} --surface-1 {surface} "
                f"is {ratio:.2f}:1, below AA"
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


# --------------------------------------------------------------------------
# P2-029 — the focus ring must clear 3:1 against the surface it sits on.
# --------------------------------------------------------------------------


def _rgba(token_body: str) -> tuple[tuple[float, float, float], float]:
    """`rgba(r,g,b,a)` as ``((r,g,b), alpha)``."""
    match = re.fullmatch(
        r"\s*rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([0-9.]+)\s*\)\s*",
        token_body,
    )
    assert match, f"focus ring must be an rgba() colour, found {token_body!r}"
    r, g, b, a = match.groups()
    return (float(r), float(g), float(b)), float(a)


def _composite_over(color: tuple[float, float, float], alpha: float,
                    background: str) -> str:
    """The colour the ring shows when painted on `background` (sRGB blending).

    The browser blends a translucent outline with what is under it, so the ring
    has to be measured as the solid colour the user sees, not by its alpha.
    """
    bg = tuple(int(background[i:i + 2], 16) for i in (1, 3, 5))
    mixed = [round(alpha * fg + (1 - alpha) * under) for fg, under in zip(color, bg)]
    return "#" + "".join(f"{channel:02x}" for channel in mixed)


def test_focus_ring_meets_three_to_one_in_both_themes():
    """P2-029: ``rgba(10,132,255,.5)`` measured 2.09:1 on ``--surface-1``.

    WCAG 2.2 2.4.11 wants 3:1 for a focus indicator. The ring is a token now
    (``--focus-ring``) with a dark counterpart; this test resolves it per
    theme, composites it over that theme's ``--surface-1`` and holds the result
    at 3:1, the way ``test_danger_fill_keeps_white_text_readable`` pins the
    danger fill. Restoring the old 0.5 alpha fails here.
    """
    css = _css()
    for selector in (":root", 'html[data-theme="dark"]'):
        block = _block(css, selector)
        match = re.search(r"--focus-ring:\s*([^;]+);", block)
        assert match, f"{selector} must define --focus-ring"
        color, alpha = _rgba(match.group(1))
        surface = _hex_token(block, "--surface-1")
        ring = _composite_over(color, alpha, surface)
        ratio = _contrast(ring, surface)
        assert alpha >= 0.72, f"{selector} --focus-ring alpha {alpha} is too faint"
        assert ratio >= 3.0, (
            f"{selector} focus ring {ring} on --surface-1 {surface} is "
            f"{ratio:.2f}:1, below the 3:1 focus indicator floor"
        )


def test_focus_ring_rules_use_the_token_and_keep_two_px():
    css = _css()
    ring_rule = _block(css, '[tabindex]:not([tabindex="-1"]):focus-visible {')
    assert "outline: 2px solid var(--focus-ring)" in ring_rule, (
        "the shared focus ring must paint --focus-ring at 2px"
    )
    assert "outline-offset: 2px" in ring_rule, "the ring keeps its 2px offset"
    radio_rule = _block(css, '.radio-option input[type="radio"]:focus-visible {')
    assert "var(--focus-ring)" in radio_rule, (
        "the radio-option ring must use the same token: it had its own 0.5 alpha"
    )
    assert "rgba(10,132,255,0.5)" not in ring_rule + radio_rule, (
        "a literal 0.5 ring is below 3:1 in the light theme"
    )
