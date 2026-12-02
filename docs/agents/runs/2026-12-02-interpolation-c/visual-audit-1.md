# Visual audit 1 — 2026-12-02-interpolation-c (Task 1: interpolation dialog)

## Vision
`ok` — probe `scripts/fixtures/vision/probe-1.png` reads **DELTA-7**. The
orchestrator did not name a probe file, so the first fixture in the vision set
was used; vision capability is confirmed and every screenshot below was read
back and described from the image, not from the DOM.

## Verdict
**PASS WITH NOTES** — 0 × P0, 0 × P1. One P3 environment finding (pre-existing
missing demo thumbnails). The dialog, both direction states, the toast state,
apply, counters, keyboard path, light/dark, 1280/1440/1920 and RU/EN all behave
as the brief and plan §7 require.

## States captured

| # | State | Screenshot | What is visible |
|---|---|---|---|
| 1 | Both directions, RU, 1440, light | `docs/agents/runs/2026-12-02-interpolation-c/screens/1-ru-both-1440-light.png` | White dialog titled «Интерполяция» over the editor; note «animal_id #5, кадр f15»; legend «НАПРАВЛЕНИЕ»; two real radio rows — «Предыдущий кадр / Назад: f10 → f15 · промежуточных: 4 · занято: 0» (checked, blue) and «Следующий кадр / Вперёд: f15 → f20 · промежуточных: 4 · занято: 0»; buttons «Отмена» / «Интерполировать». No text input, no prompt, no overwrite checkbox. |
| 2 | Both directions, RU, 1440, dark | `…/screens/2-ru-both-1440-dark.png` | Same dialog on the dark theme: dark `--surface-1` panel, white text, blue radio dot and primary button; every label and count readable, unselected radio circle visible. |
| 3 | Both directions, EN, 1440, light | `…/screens/3-en-both-1440-light.png` | Fully English dialog: «Interpolation», «animal_id #5, frame f15», «DIRECTION», «Previous frame / Backward: f10 → f15 · in between: 4 · occupied: 0», «Next frame / Forward: f15 → f20 · in between: 4 · occupied: 0», «Cancel» / «Interpolate». No untranslated key. |
| 4 | Both directions, EN, 1280, light | `…/screens/4-en-both-1280-light.png` | The same dialog fully inside a 1280×800 viewport; all text and both option rows visible, nothing clipped, no horizontal scrollbar. |
| 5 | Both directions, EN, 1920, light | `…/screens/5-en-both-1920-light.png` | The same dialog centred in 1920×1080 with unchanged content and proportions. |
| 6 | One direction, RU, 1440, light | `…/screens/6-ru-single-1440-light.png` | Dialog on frame f10: note «animal_id #5, кадр f10», then a single plain line «Вперёд: f10 → f15 · промежуточных: 4 · занято: 0» — **no radios, no legend**, buttons «Отмена» / «Интерполировать». The layout without the overwrite checkbox is correct: options end and the buttons follow directly, no empty fieldset or gap. |
| 7 | No direction (reason toast), RU, 1440 | `…/screens/7-ru-no-counterpart-toast-1440.png` | No dialog; the top status line reads «Нет соседнего кадра с animal_id #99» as plain status text (not a red error), editor still usable. |
| 8 | Apply result, RU, 1440 | `…/screens/8-ru-applied-result-1440.png` | Top status line «Создано: 4, обновлено: 0, пропущено: 0»; sidebar counter «Размечено 176 / 506»; dialog closed; focus ring visible on the «интерполяция» inspector button. |

Screenshots were read back with vision; the descriptions above are what the
images show.

## Acceptance

1. **Dialog content, no prompt / no id typing — PASS.** The inspector
   «интерполяция» button opens the dialog with the track note, the direction
   option(s) and the apply button (`1-ru-both-1440-light.png`,
   `6-ru-single-1440-light.png`). The dialog body contains only radio inputs (or
   no inputs at all in the one-direction state); there is no text/number field
   and no JS prompt appeared at any point.
2. **Both → radios, one → plain line, none → toast, no dialog — PASS.**
   Both directions: two real `<input type="radio" name="interp-direction">`
   inside `<fieldset class="radio-group">` with the exact §7.4 option text
   (`1-…`, `3-…`). One direction: a single `.radio-sub` line with no input and
   no legend (`6-…`). No direction (`animal_id=99`, no neighbour): only the
   status «Нет соседнего кадра с animal_id #99», `#dialogModal` stays closed
   (`7-…`). Backend previews cross-checked: `prev/next` with `count:4,
   existing:0`; `reason:"no_counterpart"` for the 99 box.
3. **Apply writes the range, shows the counters, list refreshes — PASS.**
   `8-…` shows «Создано: 4, обновлено: 0, пропущено: 0» and the counter
   «176 / 506»; the list counter moved 169 → 173 after the first apply (frames
   11–14) and → 176 after the second (frames 16–19, frame 17 was already
   annotated so only 3 new images). SQLite confirms exactly frames 11–14 got
   `animal_id=5` with lerped boxes `x=0.21/0.22/0.23/0.24`, `y=0.205/0.21/
   0.215/0.22`, `behavior='eat'` copied from the source; nothing outside
   11–14 was touched by that apply.
4. **Keyboard-only — PASS.** Tab order reaches `#attrInterpolateBtn` (52 Tabs
   from the top of the document, after the inspector resizer and the object
   controls); Enter on it opens the dialog (observed with the animal 77 pair:
   note «animal_id #77, кадр f10»). ArrowDown switched the checked radio
   `prev → next` and moved focus with it. Tab order inside the dialog:
   radio → «Отмена» → «Интерполировать». Enter on «Интерполировать» applied
   (status «Создано: 4…»). Escape closed the dialog and returned focus to
   `#attrInterpolateBtn`; a scrim click did the same. Space on the overwrite
   checkbox was **not testable**: the checkbox is structurally absent
   (owner decision 8), so there was nothing to toggle.
5. **Themes, widths, locales, clipping — PASS.** Light and dark at 1440
   (`1-…`, `2-…`); 1280, 1440 and 1920 (`4-…`, `3-…`, `5-…`); RU and EN
   (`1-…`, `3-…`). `document.documentElement.scrollWidth - clientWidth = 0` at
   1280, 1440 and 1920; no element in the dialog reports `scrollWidth >
   clientWidth`. No clipped RU or EN label at 1280.
6. **Console / network / existing modal — PASS (with environment note).**
   The flow's own calls are all 200: `GET …/interpolate/candidates` (5 calls
   across the states, incl. the `reason` case) and `POST …/interpolate`
   (1 apply, response used for the counters). The dialog is the existing
   `#dialogModal` (class toggles `modal-backdrop` ↔ `modal-backdrop open`), no
   new modal and no new shell id. The page still logs **57 console errors / 13
   failed requests**, all `GET /api/images/{16,17,19..29}/thumb?... 404` from
   the image list; those demo image files are absent on disk and the 404s
   appear on the very first list render before any interpolation action, so
   they are pre-existing demo-data noise, not this change (see Findings).

## Findings

| id | severity | state | what | why it matters |
|---|---|---|---|---|
| F1 | P3 | all states (image list render) | 13 unique demo thumbnails (`/api/images/{16,17,19,20,21,22,23,24,25,26,27,28,29}/thumb?v=2&size=96`) return 404, producing 57 console error entries during the run; the files are absent under `%TEMP%\pdb-baseline\uploads\baseline_00xx.jpg`. Not caused by this change. | Console noise hides real regressions and the list shows broken thumbnails. Fix the demo fixture (restore the files or delete those rows in `%TEMP%\pdb-baseline`) before using this root as a baseline. |

No P0/P1/P2 findings against the interpolation change.

## Notes

- **Seeding deviation (deliberate).** The brief's seed (annotations only on
  frames 10 and 20) cannot produce the "both directions" state — with
  annotations only at 10 and 20 no frame carries `animal_id=5` between them, so
  only a single direction ever resolves. I added a third `animal_id=5`
  annotation on frame 15 and opened frame 15 for the both-directions state.
  A separate `animal_id=77` pair on frames 10 and 20 was added after the first
  applies saturated frames 11–19, to verify the keyboard-open path on a fresh
  range. All seeding is in the disposable demo root only.
- **Overwrite checkbox.** Absent in every captured state, as owner decision 8
  predicts (`existing` is structurally 0). I did not force it; the layout
  without it was checked and is correct: the dialog ends after the option(s)
  and the button row follows immediately, with no leftover fieldset or
  checkbox-sized gap. Not reported as a defect.
- **Reduced motion (checked, no screenshot — the 8-image cap was reached).**
  With `prefers-reduced-motion: reduce` the dialog panel computes
  `animation: modalFadeIn 0.08s`, `transform: none`, `opacity: 1`, and the full
  option text («Вперёд: f15 → f20 · промежуточных: 4 · занято: 0») is present:
  a complete, usable state change with no travel and no spring. With motion
  enabled the panel computes `animation: alertPop 0.18s` (`--dur-normal`) and
  no non-zero transition; the dialog buttons transition only
  `background-color`/`color`/`border-color`/`opacity` at `0.12s`
  (`--dur-fast`) — the spec's hover tint, no `transition: all` with duration,
  no animation on the data.
- **Result status lifetime.** `setStatus` clears after 3.5 s, so the result line
  is transient; `8-…` was captured within ~0.7 s of the apply. Not a defect, but
  worth knowing when re-running: take the screenshot immediately.
- The RU/EN switch was done through the existing Settings → «Язык интерфейса» /
  «Interface language» radio control. Switching the locale clears the canvas
  selection (the app re-renders the workspace), so the box has to be re-selected
  before reopening the dialog — existing app behaviour, not this dialog.
- The top status area is used for both the reason case and the apply result;
  the reason case is plain status text, not a red error, matching owner
  decision 5.

## Server

Used only `http://127.0.0.1:8010`. I did not start, restart or stop it, and
`:8000` was never touched. `/api/health` returned 200 on first contact; the
orchestrator's restart (journal entry, 2026-12-02) is the instance audited.
