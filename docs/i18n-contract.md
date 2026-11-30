# i18n contract — 16.x

Two locales: **ru** (source) and **en**. Both are first-class. A key exists in
both or it does not exist.

## 1. Sources

| Surface | Mechanism |
|---|---|
| Static text in `index.html` | `data-i18n="key"` |
| Tooltip | `data-i18n-tooltip="key"` |
| Accessible name | `data-i18n-aria-label="key"` |
| Accessible role description | `data-i18n-aria-roledescription="key"` |
| Placeholder | `data-i18n-placeholder="key"` |
| Native `title` | `data-i18n-title="key"` |
| Generated DOM / JS strings | `t('key', params)` |
| Server messages | `{"key": "...", "fallback": "..."}` — client renders `t(key)` |

`applyI18nToDOM()` supports exactly the six attributes above. Do not invent
new ones without updating `i18n.js` and the contract test.

## 2. Keys

- Shape: `area.thing`, `area.thing.state` — lowercase, dot-separated:
  `sidebar.images.filter.hard`.
- One meaning per key. Do not reuse a key because the text happens to match.
- Never build a key by concatenating translated fragments. Dynamic families use
  a literal prefix plus an enumerated suffix:
  `t('behavior.' + cls)` is allowed only when `cls` is in a closed set; the
  suffix values must exist as full keys.
- Legacy `msg_<hash>` keys are generated; keep them working, but new strings
  use semantic keys.

## 3. Plurals and formatting

Never interpolate a raw number into a sentence. Use plural keys:

```js
// i18n.js
'images.count_one':  '{n} изображение',
'images.count_few':  '{n} изображения',
'images.count_many': '{n} изображений',
'images.count_other':'{n} изображения',
```

```js
// js/i18n-format.js (new in 16.0)
plural('images.count', n);      // Intl.PluralRules(lang).select(n) → suffix
formatNumber(n);                // Intl.NumberFormat
formatDate(iso, 'short');       // Intl.DateTimeFormat
formatBytes(n);                 // 1.2 ГБ / 1.2 GB
formatDuration(sec);            // 1:42 / 1 ч 42 мин
```

Rules:

- RU needs `_one/_few/_many`; EN needs `_one/_other`. Missing forms fall back to
  `_other`.
- Dates and times use the user's locale, not hardcoded `DD.MM.YYYY`.
- File sizes and durations use non-breaking spaces between value and unit.
- Percentages and confidence values use `Intl.NumberFormat` with
  `maximumFractionDigits: 1`.

## 4. No emoji

Emoji are removed from all translations, changelog entries, status messages and
tooltips. Icons are SVG (`docs/design/icons.md`).

## 5. EN style

- Sentence case. "Save changes", not "Save Changes".
- Imperative verbs for actions; no "Please".
- Short: "Delete 3 images?" not "Are you sure you want to delete…".
- No gerunds in labels ("Exporting…" is a status, "Export" is an action).
- EN strings are shorter than RU; verify RU does not clip at 1280px.

## 6. Migration order (16.0)

1. Cover all `data-i18n*` attributes in `index.html` (310 lines of Cyrillic
   without them today). Start with `aria-label` and `data-tooltip`.
2. Move the 275 legacy Russian lines from `js/main.js` into `t()`.
3. Remove emoji from `i18n.js` values and `js/changelog.js` entries.
4. Replace string concatenation with plural/format helpers.
5. Lower the baseline to zero and make `check_i18n.py` blocking.

## 7. Tooling

```powershell
python scripts/check_i18n.py        # legacy baseline (currently 275 lines)
python scripts/i18n_audit.py        # full report: RU/EN diffs, JS/HTML/Python
pytest -q tests/test_i18n_contract.py
```

`tests/test_i18n_contract.py` is exact: every `data-i18n*` key and every literal
`t('key')` must exist in both locales, and EN may not define orphan keys.

## 8. Definition of done for an i18n change

- [ ] Key added to `ru` and `en` in the same edit.
- [ ] No Cyrillic outside `i18n.js` in `js/**` or `index.html`.
- [ ] No emoji.
- [ ] Plurals and numbers go through the helpers.
- [ ] UI checked in RU and EN at 1280px and 1920px.
- [ ] Contract test passes.
