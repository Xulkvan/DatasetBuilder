"""i18n contract: every key the UI asks for exists in RU and EN.

Unlike the legacy baseline check, this test is exact and covers the whole
surface: static ``data-i18n*`` attributes in ``index.html`` and literal
``t('key')`` calls in ``js/**``.

Dynamic keys built by concatenation (a literal ending with ``.``) are
skipped here; they are checked by the runtime fallback and the 16.0 audit.
"""
from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
I18N = ROOT / "i18n.js"
KEY_VALUE_RE = re.compile(r"""['"]([A-Za-z][\w.]*)['"]\s*:""")
DATA_I18N_RE = re.compile(r"""data-i18n(?:-[a-z-]+)?=["']([^"']+)["']""")
T_CALL_RE = re.compile(r"""\bt\(\s*['"]([A-Za-z][\w.]*)['"]""")
MESSAGE_KEY_RE = re.compile(r"""\bmessageKey\s*:\s*['"]([A-Za-z][\w.]*)['"]""")


def _locale_block(text: str, name: str) -> str:
    """Return the body of ``name: { ... }`` using brace matching.

    Slicing at ``en: {`` is not enough: a key inserted after the RU closing
    brace but before the EN block would be counted as RU and pass a contract
    test while being invisible to ``t()`` at runtime.
    """
    match = re.search(rf"\n  {name}: \{{", text)
    assert match, f"{name}: block missing in i18n.js"
    start = match.end()
    depth = 1
    i = start
    while i < len(text):
        if text[i] == "{":
            depth += 1
        elif text[i] == "}":
            depth -= 1
            if depth == 0:
                return text[start:i]
        i += 1
    raise AssertionError(f"{name}: block has no closing brace")


def _locale_keys() -> tuple[set[str], set[str]]:
    text = I18N.read_text(encoding="utf-8")
    ru = set(KEY_VALUE_RE.findall(_locale_block(text, "ru")))
    en = set(KEY_VALUE_RE.findall(_locale_block(text, "en")))
    return ru, en


def _html_keys() -> set[str]:
    text = (ROOT / "index.html").read_text(encoding="utf-8")
    return {k for k in DATA_I18N_RE.findall(text) if not k.startswith("__")}


def _js_keys() -> set[str]:
    keys: set[str] = set()
    for path in sorted((ROOT / "js").rglob("*.js")):
        if path.name == "i18n-fallback.js" or "vendor" in path.parts:
            continue
        text = path.read_text(encoding="utf-8")
        keys.update(T_CALL_RE.findall(text))
    return keys


def _js_message_keys() -> set[str]:
    """Keys passed as data (`messageKey`) are translated by the component layer.

    They never appear as a literal ``t('key')``, so the t-call scan above cannot
    see them. Comment lines are skipped: examples in JSDoc are not rendered.
    """
    keys: set[str] = set()
    for path in sorted((ROOT / "js").rglob("*.js")):
        if path.name == "i18n-fallback.js" or "vendor" in path.parts:
            continue
        for line in path.read_text(encoding="utf-8").splitlines():
            stripped = line.strip()
            if stripped.startswith("*") or stripped.startswith("//"):
                continue
            keys.update(MESSAGE_KEY_RE.findall(line))
    return keys


def test_data_i18n_keys_exist_in_both_locales():
    ru, en = _locale_keys()
    used = _html_keys()
    assert used, "no data-i18n keys found in index.html"
    assert not (used - ru), f"missing in RU: {sorted(used - ru)[:20]}"
    assert not (used - en), f"missing in EN: {sorted(used - en)[:20]}"


def test_literal_t_keys_exist_in_both_locales():
    ru, en = _locale_keys()
    used = {key for key in _js_keys() if not key.endswith(".")}
    assert used, "no literal t('key') calls found in js/"
    assert not (used - ru), f"missing in RU: {sorted(used - ru)[:20]}"
    assert not (used - en), f"missing in EN: {sorted(used - en)[:20]}"


def test_message_keys_exist_in_both_locales():
    """`messageKey` data must resolve: the toast falls back to the raw key."""
    ru, en = _locale_keys()
    used = _js_message_keys()
    assert used, "no messageKey literals found in js/"
    assert not (used - ru), f"missing in RU: {sorted(used - ru)[:20]}"
    assert not (used - en), f"missing in EN: {sorted(used - en)[:20]}"


def test_locales_have_no_orphan_keys():
    """EN may not define keys RU does not know about."""
    ru, en = _locale_keys()
    assert not (en - ru), f"EN-only keys: {sorted(en - ru)[:20]}"
