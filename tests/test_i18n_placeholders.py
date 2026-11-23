"""i18n parameter contract: a key with {placeholders} must be called with params.

`t()` leaves unknown placeholders literal, so `t('msg_5eb74f')` renders
"Pipeline: {error}" on screen. The migration in 16.0 produced two such calls
(one pre-existing, one carried over); this test keeps the class from returning.

Dynamic keys built by concatenation and keys passed as data (`messageKey`) are
out of scope here: they are covered by tests/test_i18n_contract.py.
"""
from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
I18N = ROOT / "i18n.js"
ENTRY_RE = re.compile(r"^\s*'([^']+)':\s*(.*?),?$", re.M)
BARE_CALL_RE = re.compile(r"\bt\(\s*'([^']+)'\s*\)")
PLACEHOLDER_RE = re.compile(r"\{([A-Za-z0-9_]+)\}")

# This value is a format description shown to the user, not a parameter:
# "file_001.jpg. Enter {n} or {n:04d}." renders as written.
LITERAL_EXAMPLES = {"prompt.bulkRename.text"}


def _locale_block(name: str) -> str:
    text = I18N.read_text(encoding="utf-8")
    match = re.search(rf"\n  {name}: \{{", text)
    assert match, f"{name}: block missing in i18n.js"
    start = match.end()
    depth = 1
    index = start
    while index < len(text):
        char = text[index]
        if char == "{":
            depth += 1
        elif char == "}":
            depth -= 1
            if depth == 0:
                return text[start:index]
        index += 1
    raise AssertionError(f"{name}: block has no closing brace")


def _ru_values() -> dict[str, str]:
    values: dict[str, str] = {}
    for key, raw in ENTRY_RE.findall(_locale_block("ru")):
        literal = re.match(r"^'(.*)'$", raw.strip())
        if literal:
            values[key] = literal.group(1)
    return values


def test_parameterised_keys_are_called_with_parameters():
    values = _ru_values()
    offenders: list[str] = []
    for path in list((ROOT / "js").rglob("*.js")) + [ROOT / "index.html"]:
        if "vendor" in path.parts:
            continue
        for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            for key in BARE_CALL_RE.findall(line):
                value = values.get(key)
                if key in LITERAL_EXAMPLES or not value:
                    continue
                if PLACEHOLDER_RE.search(value):
                    offenders.append(
                        f"{path.relative_to(ROOT)}:{number} t('{key}') -> {value[:70]}")
    assert not offenders, (
        "t() called without parameters for a key that expects them "
        "(the placeholder would render literally):\n" + "\n".join(offenders))


def test_the_scanner_covers_every_shipped_module():
    """The gate must not silently narrow back to `main.js`.

    `js/changelog.js` (bilingual content) and `js/i18n-format.js` (the locale
    engine's unit tables) are excluded on purpose; everything else that ships is
    scanned.
    """
    import importlib.util

    spec = importlib.util.spec_from_file_location(
        "check_i18n", ROOT / "scripts" / "check_i18n.py")
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)

    scanned = {path.relative_to(ROOT).as_posix() for path in module._files()}
    assert "js/main.js" in scanned
    assert any(name.startswith("js/features/") for name in scanned)
    assert any(name.startswith("js/components/") for name in scanned)
    assert "js/changelog.js" not in scanned
    assert "js/i18n-format.js" not in scanned
    assert not any(name.startswith("js/vendor/") for name in scanned)
