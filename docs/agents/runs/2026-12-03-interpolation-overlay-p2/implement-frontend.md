# Implement (frontend) — 2026-12-03-interpolation-overlay-p2

Owner: `ui` half. Base commit `2240274`, working tree left dirty.

## Status

done

## Files changed

- `js/main.js` — `openVideoPlayer().draw()` (line 3941): `canvas.width/height` are assigned only when the computed surface differs from the current backing store. One line replaced, no new line.
- `js/keyboard.js` — Escape modal chain gains `else if (top === 'videoPlayerModal') window.closeVideoPlayer();` immediately before the generic fallback. One line added; no other branch moved.

Not changed, with the reason:

- `tests/js/video-overlay.test.mjs` — the canvas-size rule has no DOM-free home. The only natural extraction point for a pure helper is `js/features/video-overlay.js`, which this brief puts out of bounds ("Do not touch … `js/features/video-overlay.js`"), and the Escape chain lives inside a `document` keydown listener that needs `window.MODAL_STACK`, a real modal element and a `<video>` element. The rule is also a single comparison; the observable behaviour was verified in the live app instead (see Verification).
- `js/features/interpolation.js`, `js/features/video-overlay.js`, `i18n.js`, `index.html`, `style.css`, the Python service/tests — not mine.

## What changed

- Acceptance bullet 5 (canvas sizing) → `draw()` now reads `if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }` instead of assigning unconditionally. The subsequent `getContext`/`clearRect`/geometry path is byte-identical, so the overlay still repaints every animation frame but only reallocates the backing store on a real surface change. No other line of `openVideoPlayer` was touched.
- Acceptance bullet 6 (Escape) → the Escape chain resolves `videoPlayerModal` to `window.closeVideoPlayer()`, the same function the X button (`data-action="closeVideoPlayer"`) and the backdrop `mousedown` map in `js/main.js` already use. Every existing branch and its order are unchanged, `closeModal` is untouched, and `trackMgmtModal` was left alone.
- `closeVideoPlayer()` was read first and needed no change: it calls `_stopVpLoop()`, nulls `_vpDraw`, then `el.pause()`, `el.removeAttribute('src')`, `el.load()`, and `closeModal('videoPlayerModal')`; `closeModal` in `js/ui.js` owns the focus return to `el.__returnFocus` (fallback `#mainContent`). No new global was added.

## Skills used

- none — both changes are a one-line predicate and a one-line branch inside existing code; no new component, layout, motion, or i18n surface. The HIG rules that apply (focus return, keyboard parity for a pointer gesture) are already implemented by the functions reused, so loading a design skill would not have changed either edit.

## HIG check

- *Every gesture has an on-screen and a keyboard equivalent* → Escape now routes through the same closer as the X button and the backdrop click; all three verified.
- *Explicit close, focus returns to the opener* → unchanged and verified: `closeModal` returns focus to the captured trigger, `#mainContent` when the trigger is gone; after Escape `document.activeElement` was `#mainContent` (the player was opened programmatically, so the opener was `body`).
- *Nothing auto-dismisses on a timer* → the close path is user-initiated only.
- *Motion explains a change or it does not happen* → no motion added or removed; the player fades out through the existing `closing` class.
- *Loading finishes before it is noticed* → untouched; the player's markup and spinner path are unchanged.
- *Contrast, glass, dark theme* → no colour, surface or token touched.

## Verification

Python interpreter used: `C:\Users\shsak\PycharmProjects\PythonProject\.venv\Scripts\python.exe`.

- `python scripts/check_ui_rules.py` → `OK: no UI debt regression.` with
  `emoji 0 | inline_css 286 | important_css 64 | patch_tags 265 | raw_hex_css 48 | cyrillic_html 0 | window_globals 513 | main_js_lines 11811`.
  Every counter is at or below preflight; `main_js_lines` is exactly the hard maximum 11811.
- `python scripts/check_i18n.py` → `OK: no new untranslated strings (legacy baseline: 0).` exit 0.
- `pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py tests/test_shell_contract.py` → `135 passed in 8.83s`.
- `npm run test:js` → `tests 261, pass 261, fail 0, skipped 0, duration_ms 918.11`.
- `pytest -q -m "not slow and not ml"` and `pytest -q tests/test_interpolation.py` were not run from this half on purpose: the only Python diff in the tree at the time belongs to the parallel `server` half (`services/interpolation_service.py`, `tests/test_interpolation.py`), so a failure there would be someone else's in-flight work, not evidence about this change. The UI-related Python set above is green.
- `npm run typecheck:features` → clean (no output after the command echo).
- Live check on the isolated instance `http://127.0.0.1:8010` (static files are served from this working tree, so the edited modules are live), driven through chrome-devtools:
  - Canvas guard: player open on `videos.id=2`, `canvas 1304×549` = `client 1304×549`; with the `width` setter instrumented on the canvas instance, **0** backing-store assignments during 1.21 s of playback, video advanced 1.21 s.
  - Escape: player closed, `isModalOpen('videoPlayerModal') === false`, `videoPlayerEl.paused === true`, `src` attribute `null`, `MODAL_STACK` empty, `activeElement === mainContent`; with `requestAnimationFrame` instrumented, **0** further frames requested in the 500 ms after the close, and with `CanvasRenderingContext2D.prototype.strokeRect` instrumented, **0** overlay strokes in the following 1500 ms (2 strokes during 400 ms of playback before the close).
  - X button and backdrop: `#videoPlayerModal [data-action="closeVideoPlayer"]` click and a `mousedown` on the backdrop each closed the player and left it `paused === true`.
  - Other modal unaffected: `shortcutsModal` still opens and closes on Escape with `MODAL_STACK` empty afterwards.
  - `git status --porcelain` shows only `js/keyboard.js` and `js/main.js` from this half (the service/test changes are the server half; no tracked file outside my list was touched).

## Acceptance

- Bullet 5 — **pass.** Assignment is conditional on an actual change; measured 0 width writes across 1.21 s of playback and the overlay kept repainting (2 strokes/400 ms in the throttled devtools tab). Canvas size still equals the element's client box, so no visual change. The one-line diff is in `js/main.js` at the `draw()` head.
- Bullet 6 — **pass.** Escape on the open player calls `closeVideoPlayer()`: paused, `src` removed and `load()` called, the rAF loop stopped (0 frames/0 strokes after close), focus returned to the modal fallback `#mainContent` after the 60 ms hand-off. X button and backdrop behave as before; `shortcutsModal` Escape is unchanged; no other branch edited.
- Bullet 7 — **pass.** `main_js_lines 11811` (no growth, exactly the hard maximum), all `check_ui_rules.py` counters ≤ preflight, `check_i18n.py` 0, no new `window.*` (513), no emoji, no inline style, no `!important`, no raw hex. No new id, i18n key or CSS; `tests/test_shell_contract.py` stays green.

## Deviations from the brief

- No regression test added for either UI finding. The brief offered only `tests/js/video-overlay.test.mjs` and only for a DOM-free helper; the natural helper module (`js/features/video-overlay.js`) is excluded by the brief and the Escape chain is DOM-bound. Behaviour evidence is the live instrumented check above. If the orchestrator wants a guard, the cheapest durable one is a Python source-contract test for the `keyboard.js` branch plus a pure `needsResize` helper in `js/features/video-overlay.js` — both need a path outside my list, so it is a follow-up decision, not something I did.
- One comment line was considered for the canvas guard and dropped: `main_js_lines` may not grow by even one line, so the guard stays a single self-explanatory line.

## Blocked on the other half

none — the HTTP shape, the `reason` set and the UI copy are untouched by this half; the player consumes the same endpoints as before.

## Open questions

- Should the "every modal resolves to its own closer on Escape" invariant be pinned by a test (source-contract or an e2e Escape pass), so the next modal that lands cannot silently fall through to `closeModal`? Not needed for this run, but it is the class of defect P2 #4 was.

## Next-step risk

Browser evidence was gathered in a tab where rAF is visibly throttled (2 strokes/400 ms), so frame-rate claims are relative rather than 60 Hz; the canvas-write count of 0 and the post-close count of 0 are exact regardless.
