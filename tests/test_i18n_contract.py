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


def _locale_keys() -> tuple[set[str], set[str]]:
    text = I18N.read_text(encoding="utf-8")
    en_idx = text.find("\n  en: {")
    assert en_idx > 0, "en: block missing in i18n.js"
    ru = set(KEY_VALUE_RE.findall(text[:en_idx]))
    en = set(KEY_VALUE_RE.findall(text[en_idx:]))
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


def test_locales_have_no_orphan_keys():
    """EN may not define keys RU does not know about."""
    ru, en = _locale_keys()
    assert not (en - ru), f"EN-only keys: {sorted(en - ru)[:20]}"
