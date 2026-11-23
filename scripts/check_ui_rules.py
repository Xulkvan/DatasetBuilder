#!/usr/bin/env python3
"""Ratchet checks for UI quality rules.

The 16.0 redesign must not add new debt. This script measures the debt that
already exists and fails only when a number grows. Fixing debt lowers the
number; run ``--write-baseline`` deliberately after a cleanup to lock the win.

Rules
-----
emoji            emoji characters in UI sources (index.html, js/, i18n.js,
                 style.css, changelog.js). Target: 0 after 16.0.
inline_css       ``style="..."`` attributes in index.html. Target: 0.
important_css    ``!important`` declarations in style.css. Target: 0.
patch_tags       ``[PATCH:...]`` / ``[STAGE:...]`` anchors in code.
raw_hex_css      hex colours outside the token blocks in style.css.
cyrillic_html    Cyrillic text in index.html without ``data-i18n*`` on the line.
window_globals   ``window.X = ...`` assignments in js/main.js.
main_js_lines    line count of js/main.js. Must not grow.

Usage
-----
    python scripts/check_ui_rules.py              # fail on regression
    python scripts/check_ui_rules.py --write-baseline
    python scripts/check_ui_rules.py --report     # never fail, show table
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASELINE = ROOT / "scripts" / "ui_rules_baseline.json"
INDEX = ROOT / "index.html"
CSS = ROOT / "style.css"
I18N = ROOT / "i18n.js"
MAIN_JS = ROOT / "js" / "main.js"

EMOJI_RE = re.compile(
    "[\U0001F000-\U0001FAFF\u2600-\u27BF\u2B00-\u2BFF\uFE0F"
    "\u2705\u274C\u2714\u2716\u2713\u2717"
    # Emoji-presentation glyphs in the media-control block (U+231A, U+23E9-EC,
    # U+23F0-F3, U+23F8-FA). U+2318 command and U+21E7 shift are text, excluded.
    "\u231A-\u231B\u23E9-\u23EC\u23F0-\u23F3\u23F8-\u23FA]"
)
PATCH_RE = re.compile(r"\[/?\s*(PATCH|STAGE|FIX|RECOMMENDATIONS)[^\]]*\]")
HEX_RE = re.compile(r"#[0-9a-fA-F]{3,8}\b")
CYR_RE = re.compile(r"[\u0400-\u04FF]")
WINDOW_ASSIGN_RE = re.compile(r"\bwindow\.[A-Za-z_$][\w$]*\s*=(?!=)")
INLINE_STYLE_RE = re.compile(r'\bstyle="')
I18N_ATTR_RE = re.compile(r"\bdata-i18n[\w-]*=")

SCAN_SYMBOLS = (".py", ".js", ".html", ".css")
SKIP_DIRS = {
    ".git", ".venv", ".venv-mcp", "node_modules", "__pycache__", "data",
    "uploads", "thumbs", "runs", "models", "dist", "build", "htmlcov",
    ".mypy_cache", ".pytest_cache", ".ruff_cache", "graphify-out",
    "backups", ".backups", ".apply_backups", "exports", "imports", "videos",
    # Agent tooling and vendored skill assets are not shipped UI sources; they
    # are installed and replaced outside this repo, so they cannot be governed
    # by the UI ratchet (W7).
    ".opencode",
}
UI_TARGETS = ["index.html", "i18n.js", "style.css", "js"]


def _read(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8")
    except OSError:
        return ""


def _iter_source_files():
    for path in ROOT.rglob("*"):
        if not path.is_file() or path.suffix not in SCAN_SYMBOLS:
            continue
        if any(part in SKIP_DIRS for part in path.relative_to(ROOT).parts):
            continue
        if path.name.endswith(".min.js"):
            continue
        yield path


def _strip_css_token_blocks(text: str) -> str:
    """Return CSS with :root / html[data-theme] blocks blanked out."""
    out: list[str] = []
    depth = 0
    in_tokens = False
    for line in text.splitlines():
        stripped = line.strip()
        if depth == 0:
            in_tokens = stripped.startswith(":root") or stripped.startswith('html[data-theme')
        out.append("" if in_tokens else line)
        depth += line.count("{") - line.count("}")
        if depth <= 0:
            depth = 0
            in_tokens = False
    return "\n".join(out)


def scan() -> dict[str, int]:
    counts = {
        "emoji": 0,
        "inline_css": 0,
        "important_css": 0,
        "patch_tags": 0,
        "raw_hex_css": 0,
        "cyrillic_html": 0,
        "window_globals": 0,
        "main_js_lines": 0,
    }

    for path in _iter_source_files():
        text = _read(path)
        counts["emoji"] += len(EMOJI_RE.findall(text))
        counts["patch_tags"] += len(PATCH_RE.findall(text))

    index = _read(INDEX)
    counts["inline_css"] = len(INLINE_STYLE_RE.findall(index))
    for line in index.splitlines():
        if CYR_RE.search(line) and not I18N_ATTR_RE.search(line) \
                and "<!--" not in line and "<svg" not in line:
            counts["cyrillic_html"] += 1

    css = _read(CSS)
    counts["important_css"] = css.count("!important")
    counts["raw_hex_css"] = len(HEX_RE.findall(_strip_css_token_blocks(css)))

    main_js = _read(MAIN_JS)
    counts["main_js_lines"] = len(main_js.splitlines())
    counts["window_globals"] = len(WINDOW_ASSIGN_RE.findall(main_js))

    return counts


def load_baseline() -> dict[str, int]:
    try:
        data = json.loads(BASELINE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return {k: int(v) for k, v in (data.get("rules") or {}).items()}


def write_baseline(counts: dict[str, int]) -> None:
    payload = {"version": 1, "rules": dict(sorted(counts.items()))}
    BASELINE.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
                        encoding="utf-8")


def _out(message: str = "") -> None:
    sys.stdout.write(message + "\n")


def main(argv: list[str] | None = None) -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[attr-defined]
    except (AttributeError, ValueError):
        pass

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write-baseline", action="store_true",
                        help="Record current counts as the accepted baseline.")
    parser.add_argument("--report", action="store_true",
                        help="Print the table and never fail.")
    args = parser.parse_args(argv)

    counts = scan()
    baseline = load_baseline()

    if args.write_baseline:
        write_baseline(counts)
        _out(f"baseline written -> {BASELINE.relative_to(ROOT)}")
        return 0

    regressions: list[str] = []
    _out(f"{'rule':<18}{'now':>8}{'baseline':>10}{'delta':>8}")
    _out("-" * 44)
    for rule, value in counts.items():
        base = baseline.get(rule)
        if base is None:
            delta = "new"
            regressions.append(f"{rule}: new rule without baseline")
        else:
            diff = value - base
            delta = f"{diff:+d}" if diff else "0"
            if diff > 0:
                regressions.append(f"{rule}: {value} > {base} (+{diff})")
        _out(f"{rule:<18}{value:>8}{'' if base is None else base:>10}{delta:>8}")

    if args.report:
        return 0
    if regressions:
        _out("")
        _out("UI debt increased:")
        for item in regressions:
            _out(f"  - {item}")
        _out("")
        _out("Remove the new debt, or update the baseline deliberately with")
        _out("  python scripts/check_ui_rules.py --write-baseline")
        return 1
    _out("")
    _out("OK: no UI debt regression.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
