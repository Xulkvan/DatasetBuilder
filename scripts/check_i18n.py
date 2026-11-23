#!/usr/bin/env python3
"""Check for Russian text outside t() in the shipped JavaScript.

The legacy part of the UI grew up before i18n was mandatory. Since 16.0 the
baseline is empty, so any Cyrillic literal outside `t()` fails the check.

Scope: every `js/**/*.js` file, not only `main.js`. Two files are excluded by
design:

* `js/changelog.js` — release-note **content**; it carries the RU arrays on
  purpose and the EN arrays next to them (`tests/js/changelog.test.mjs` guards
  parity);
* `js/i18n-format.js` — the localisation engine itself; its unit tables
  (Б/КБ/ГБ, ч/мин) are locale data, not UI strings.

`index.html` is covered by the `cyrillic_html` counter in
`scripts/check_ui_rules.py`; the two checks together are the gate.

Known legacy lines are tolerated only through `scripts/i18n_baseline.json`.
Regenerate the baseline deliberately with `--write-baseline` after translating.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
JS_DIR = ROOT / "js"
BASELINE = ROOT / "scripts" / "i18n_baseline.json"
EXCLUDED_NAMES = {"changelog.js", "i18n-format.js"}
CYR = re.compile(r"[\u0400-\u04FF]")
T_CALL = re.compile(r"\bt\s*\(\s*['\"]")
LINE_COMMENT = re.compile(r"^\s*//")
BLOCK_START = re.compile(r"^\s*/\*")
BLOCK_END = re.compile(r"\*/\s*$")


def _files() -> list[Path]:
    return [
        path for path in sorted(JS_DIR.rglob("*.js"))
        if path.name not in EXCLUDED_NAMES and "vendor" not in path.parts
    ]


def _strip_comments(line: str) -> str:
    """Remove `//` and `/* ... */` comments outside string literals."""
    out: list[str] = []
    in_s = in_d = in_t = False
    esc = False
    i = 0
    while i < len(line):
        ch = line[i]
        if esc:
            out.append(ch)
            esc = False
            i += 1
            continue
        if ch == "\\" and (in_s or in_d or in_t):
            out.append(ch)
            esc = True
            i += 1
            continue
        if ch == "'" and not in_d and not in_t:
            in_s = not in_s
        elif ch == '"' and not in_s and not in_t:
            in_d = not in_d
        elif ch == "`" and not in_s and not in_d:
            in_t = not in_t
        elif not in_s and not in_d and not in_t:
            if ch == "/" and i + 1 < len(line) and line[i + 1] == "/":
                break
            if ch == "/" and i + 1 < len(line) and line[i + 1] == "*":
                end = line.find("*/", i + 2)
                if end == -1:
                    break
                i = end + 2
                continue
        out.append(ch)
        i += 1
    return "".join(out)


def _scan() -> Counter:
    bad: Counter = Counter()
    for path in _files():
        text = path.read_text(encoding="utf-8")
        in_block = False
        for line in text.splitlines():
            stripped = line.strip()
            if in_block:
                if BLOCK_END.search(stripped):
                    in_block = False
                continue
            if BLOCK_START.search(stripped):
                if not BLOCK_END.search(stripped):
                    in_block = True
                continue
            if LINE_COMMENT.search(stripped):
                continue
            code = _strip_comments(line)
            if CYR.search(code) and not T_CALL.search(code):
                bad[code.strip()] += 1
    return bad


def _load_baseline() -> Counter:
    try:
        data = json.loads(BASELINE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return Counter()
    return Counter({k: int(v) for k, v in (data.get("entries") or {}).items()})


def _write_baseline(entries: Counter) -> None:
    payload = {"version": 1, "entries": dict(sorted(entries.items()))}
    BASELINE.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def _out(message: str = "") -> None:
    """CLI output without `print` (project invariant: no print anywhere)."""
    sys.stdout.write(message + "\n")


def main(argv: list[str] | None = None) -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[attr-defined]
    except (AttributeError, ValueError):
        pass

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write-baseline", action="store_true",
                        help="Rewrite scripts/i18n_baseline.json from the current state.")
    parser.add_argument("--all", action="store_true",
                        help="Ignore the baseline and report every legacy line.")
    args = parser.parse_args(argv)

    files = _files()
    if not files:
        _out(f"skip: no JavaScript under {JS_DIR}")
        return 0

    bad = _scan()
    if args.write_baseline:
        _write_baseline(bad)
        _out(f"baseline written: {sum(bad.values())} line(s) -> {BASELINE}")
        return 0

    baseline = Counter() if args.all else _load_baseline()
    new: list[tuple[str, int]] = []
    for text, count in bad.items():
        extra = count - baseline.get(text, 0)
        if extra > 0:
            new.append((text, extra))
    total_legacy = sum(baseline.values())
    if new:
        total_new = sum(n for _, n in new)
        _out(f"Found {total_new} untranslated Russian line(s) outside the baseline:")
        for text, count in sorted(new):
            suffix = f" (x{count})" if count > 1 else ""
            _out(f"  {text[:120]}{suffix}")
        _out(f"\nLegacy baseline: {total_legacy} line(s). "
             f"Translate the new ones or run --write-baseline deliberately.")
        return 1

    _out(f"OK: no new untranslated strings (legacy baseline: {total_legacy}).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
