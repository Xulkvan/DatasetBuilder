# AGENTS.md — DatasetBuilder engineering contract

**Applies to:** every agent and human contribution in this repository.
**Version:** V16 line (Apple Pro App redesign).
**Platform of record:** Windows 11, Python 3.13 target, Chrome, PyCharm.
**Read this file before your first edit. If a rule here conflicts with a habit,
this file wins until the owner changes it.**

**Current work:** V16.1.0 — COCO/YOLO-pose dataset import with skeletons; plan:
`docs/import-pose-datasets-plan.md`. 16.0 release evidence stays as history:
`docs/verification-16.0.0.md`, `docs/release-notes-16.0.0.md`. Design spec:
`docs/design/DESIGN.md`; motion: `docs/design/motion-spec.md`; i18n:
`docs/i18n-contract.md`; images: `docs/IMAGE-PIPELINE.md`.

---

## 1. What this product is

DatasetBuilder is a self-hosted dataset annotation tool for pig-farm imagery:
FastAPI + SQLAlchemy, YOLO/pose/SAM auto-labeling, video/RTSP ingestion,
YOLO/COCO/CVAT export, team mode with RBAC, API v2 and a desktop build.

It is a **professional tool people use for hours**, not a landing page.
The 16.0 design direction is **Apple Pro App**: Xcode/Final Cut density,
restrained materials, precise motion. Glass only in chrome (sidebar, toolbar,
sheets). No decorative animation on data.

---

## 2. Golden contracts — never break these

| Contract | Where | Rule |
|---|---|---|
| Model input is letterbox 640×640, fill `(114,114,114)` | `services/file_service.letterbox`, `config.FIXED_SIZE` | Do not change size, fill, or the function. The model, auto-blur and export depend on it. |
| Annotations are normalised in the 640×640 space | `models.py`, `services/export_service.py` | Keep `x/y/w/h` and keypoints in 0..1 of the **letterboxed** image. Display cropping must map to this space, never store cropped coordinates. |
| Original dimensions are metadata | `ImageModel.original_width/height` | They describe the pre-letterbox source. Never use them to rewrite annotation maths. |
| Export metadata (`scale`, `pad_x`, `pad_y`) | `_build_letterbox_meta` | Keep the keys and meaning. SDK/CI consumers rely on them. |
| DB migrations are additive | `app.py::_MIGRATIONS` | Add nullable columns/tables. Never drop or rewrite a column in place. |
| File deletion happens after a successful commit | `services/trash_service.py` | DB first, disk second, best-effort. |
| Security is fail-closed | `security.py`, `services/route_permissions.py` | CSP, CSRF double-submit, RBAC and SSRF guards may be tightened, never weakened. |
| Offline-first | UI, desktop build | No runtime CDN. Fonts, icons and JS are self-hosted. `font-src 'self' data:` is the CSP budget. |

If a task seems to require breaking one of these, stop and write an ADR instead.

---

## 3. Repository map — where code goes

```
app.py                 FastAPI assembly, legacy routes, migrations   (3.1k lines, do not grow)
routers/               HTTP endpoints, thin: validate → service → response
services/              business logic, testable without FastAPI
models.py              SQLAlchemy ORM
security.py            CSP / CSRF / audit middleware
config.py              single source of constants and paths
index.html             single-page shell (2.3k lines, did not grow in 16.0)
style.css              design system + components (3.7k lines)
i18n.js                ru/en dictionaries + t()/applyI18nToDOM()
js/main.js             legacy monolith (11 939 lines) — FROZEN for new features
js/components/         NEW: reusable UI primitives (strict typecheck)
js/features/           NEW: one module per feature (strict typecheck)
js/canvas.js           annotation canvas, coordinate maths
js/ui.js               modal stack, dialogs, tooltips
tests/                 pytest; browser/AX checks live in scripts/
docs/adr/              architecture decisions
docs/design/           PRODUCT, DESIGN, motion spec, icon spec
docs/agents/           delivery pipeline: roster, brief template, run evidence
.opencode/agents/      orchestrator (primary) + implementers/auditors/fixer
scripts/               ops + guardrail scripts
```

**Placement rules**

- New UI feature → `js/features/<feature>.js`, imported from `js/main.js` with one
  wiring line. Do not paste implementation into `main.js`.
- New reusable control → `js/components/<control>.js` + `.c-<control>` CSS block.
- New endpoint → `routers/<domain>.py`; logic → `services/<domain>_service.py`.
- New constant → `config.py`. No magic numbers in routers.
- New test → `tests/test_<area>.py`, named after the behaviour it protects.

`js/main.js` has a hard ratchet: its line count may not increase
(`scripts/check_ui_rules.py`). Refactors that move code out are always welcome.

---

## 4. Frontend rules

### 4.1 Modules and state

- ES modules only. Explicit `import`/`export`; no new `window.*` globals.
- The existing 500+ globals are legacy. New modules must not add to them.
- One purpose per module. No module may import `main.js`.
- Prefer pure functions for geometry, formatting and state transitions.
- Event listeners are registered once; clean them up when a component unmounts.

### 4.2 DOM and safety

- Never put untrusted data into `innerHTML`. Use `textContent`, or the existing
  escape helpers, or build nodes.
- All interactive elements are real `<button>` / `<a>` / form controls.
  A `<div>` with a click handler needs `role`, `tabindex`, and key handling.
- Every icon-only button has `aria-label` and a tooltip.
- Do not add inline `style="…"` in `index.html`. Use a class.
- Do not add `onclick=` attributes. Use delegated `data-action` handlers.

### 4.3 CSS and the design system

Read `docs/design/DESIGN.md` before writing CSS. Summary:

- Tokens only: colour, spacing, radius, elevation, type, motion. No new raw hex
  outside the `:root` / `html[data-theme="dark"]` blocks.
- No `!important`. If you need it, your selector is wrong.
- Spacing on a 4px grid; control heights 28/32/36; pro density by default.
- One component = one clearly named block (`.c-button`, `.c-sheet__header`).
  State classes: `.is-active`, `.is-disabled`, `.is-dragging`.
- Dark theme is a first-class theme: every new token or surface must have a
  dark value and be checked in both themes.
- Focus is never removed. Use the standard ring: 2px accent, 2px offset.
- Hover is a tint change on dense controls. Only primary actions and cards may
  lift; never apply a global `button:hover { transform }`.

### 4.4 Motion

Read `docs/design/motion-spec.md`. Non-negotiables:

- Animate `transform`, `opacity`, `filter` only. Never animate `height`,
  `width`, `top`, `left`, `box-shadow` for interaction feedback.
- Use tokens: `--dur-fast`/`--dur-normal`/`--dur-slow` and the `--ease-*`
  curves. No hand-written `0.37s cubic-bezier(…)` in a component.
- Motion must explain a change (enter/exit, state change, spatial continuity).
  If it does not, do not animate it.
- Max one moving idea per interaction. No stagger on data tables, no bounce on
  destructive or high-frequency actions.
- `prefers-reduced-motion: reduce` must produce a complete, usable state change
  with no travel and no spring — not a half-broken UI.
- Drag interactions use pointer events with a threshold, a custom ghost, and a
  keyboard equivalent. HTML5 drag-and-drop is only for external file drops.

### 4.5 Icons

Read `docs/design/icons.md`.

- 24×24 viewBox, `currentColor`, `aria-hidden="true"`, stroke 1.75 (2 at ≤16px).
- Reuse the sprite (`#i-*`). Add a symbol rather than pasting a path inline.
- No emoji in UI, tooltips, i18n values, changelog entries, or status messages.
- Animated icons expose their moving parts as separate groups
  (the trash lid is `#i-trash-lid` so it can rotate −45°).

### 4.6 i18n

Read `docs/i18n-contract.md`.

- Zero hardcoded user-facing strings in `js/**` or `index.html`.
- Static text: `data-i18n`; tooltip: `data-i18n-tooltip`;
  accessible name: `data-i18n-aria-label`; placeholder: `data-i18n-placeholder`;
  `title`: `data-i18n-title`.
- Dynamic text: `t('key', {n})`. Never concatenate translated fragments.
- RU and EN must both exist. Adding a key means adding both.
- Plurals use `Intl.PluralRules` with `_one`/`_few`/`_many` keys.
- Numbers, dates, file sizes and durations go through shared `Intl` formatters.
- `pytest tests/test_i18n_contract.py` must stay green. `scripts/check_i18n.py`
  is blocking at baseline 0 since 2026-11-24: any new Russian literal outside
  `t()` fails. UI text lives only in `i18n.js`, never in `js/**` or `index.html`.

---

## 5. Image pipeline (model vs display)

Full details in `docs/IMAGE-PIPELINE.md`.

- **Model asset:** the stored 640×640 letterbox JPEG. Only ML/export/auto-blur
  may read it.
- **Display asset:** a derived, cropped, aspect-preserving image for the UI and
  thumbnails. Never feed a display asset to a model.
- Display cropping is computed from `original_width/height` in **one** module
  (`services/display_image_service.py`). Do not duplicate the maths in JS.
- Cache keys are versioned (`{id}_v2.jpg`, `{id}_v2_thumb.jpg`). Never mutate an
  existing thumb in place — old clients cache it for 24h.
- Generation is lazy and backgrounded. No request may block on a full-project
  re-encode.
- Legacy rows without `original_*` fall back to the full frame. That is the safe
  default, not a defect: `scripts/backfill_original_dims.py` is **diagnostic
  only** and never writes `original_*` (`--apply` exits 2). The stored asset only
  reveals the letterboxed *content* size, so a real backfill needs the original
  files or an upload manifest.

---

## 6. Backend rules

- Routers: validate input, check permissions, call a service, return a schema.
  No business logic and no direct file juggling in a router.
- Every write endpoint: permission dependency + CSRF middleware + audit.
- Batch DB work in chunks (500) and commit before deleting files.
- No `print`. Use `logger` / `log_status`.
- No blocking model inference in the request path; use the existing job/thread
  infrastructure.
- New dependency? Ask first. Add to `requirements.txt` and `requirements.lock`.

---

## 7. Verification and Definition of Done

Run the narrowest set that proves your change; run the full set before a release.

```powershell
python run.py                                   # http://127.0.0.1:8000
pytest -q -m "not slow and not ml"              # fast suite
pytest -q tests/test_ui_rules.py tests/test_design_tokens.py tests/test_i18n_contract.py
ruff check .
mypy app.py services/ routers/ --ignore-missing-imports | mypy-baseline filter
python scripts/check_ui_rules.py                # ratchet: must not regress
python scripts/check_i18n.py                    # must be 0 (blocking)
python scripts/check_agent_roster.py            # agents, allow-list, roster in sync
npm run typecheck:features                      # strict: new modules only
```

Browser checks (use chrome-devtools MCP): console clean, no failed requests,
layout at 1280/1440/1920, light + dark, keyboard-only pass, reduced-motion pass.

A change is done only when **all** apply:

- [ ] Behaviour verified in a real browser, not just by reading code.
- [ ] Light and dark themes checked.
- [ ] Keyboard and screen-reader names work; focus visible.
- [ ] RU and EN both render; no clipped text at 1280px.
- [ ] `prefers-reduced-motion` produces a sane static UI.
- [ ] No new emoji, inline style, `!important`, raw hex, or `window` global.
- [ ] `js/main.js` did not grow.
- [ ] Regression test added for the behaviour (backend and/or UI contract).
- [ ] `python scripts/check_agent_roster.py` is green; a new subagent is
      allow-listed, rostered, and has a "Use when" description.
- [ ] No golden contract from §2 touched; if one had to change, an ADR exists.

---

## 8. Versioning and documentation

- Version source of truth: `version.py` (`APP_VERSION = "V16.1.0"`).
- Keep `package.json` version in sync (without the `V`).
- Add a `js/changelog.js` entry with `current: true` and unset the previous one.
- User-visible behaviour change → changelog line in RU and EN, no emoji.
- Architectural change → `docs/adr/NNNN-*.md` + table row in `docs/adr/README.md`.
- Design system change → update `docs/design/DESIGN.md` in the same PR.

---

## 9. Legacy debt: ratchet, never expand

Known debt, measured by `scripts/check_ui_rules.py`:

| Debt | Current | Target |
|---|---|---|
| Emoji in UI sources | 0 | 0 |
| Inline styles in `index.html` | 300 | 0 |
| `!important` in CSS | 64 | 0 |
| Patch/STAGE anchors | 267 | 0 in new code |
| Raw hex outside tokens | 79 | 0 |
| Cyrillic HTML lines without i18n | 0 | 0 |
| `window.*` assigns in `main.js` | 516 | no growth |
| `main.js` lines | 12 306 | no growth |

Rules:

- Never add to a counter. The ratchet test fails the build.
- When you remove debt, lower the baseline deliberately:
  `python scripts/check_ui_rules.py --write-baseline`.
- Do not mass-delete `[PATCH:]` anchors by regex; follow
  `scripts/delete_patch_tags.md` (some anchors are referenced in docstrings).
- Do not “fix” the 3 000 legacy TypeScript errors. New modules are strict;
  legacy is excluded.

---

## 10. Tools: MCP, skills, graph

Use the right tool, not the most familiar one:

| Need | Tool |
|---|---|
| Real user session, screenshots, manual flow | `browse` |
| Deterministic e2e, visual baselines, drag simulation | `playwright` |
| Console, network, performance trace, Lighthouse, a11y tree | `chrome-devtools` |
| Library/API docs | `context7` |
| Motion-specific docs, examples, Motion UI insert | `motion` MCP + `motion` skill |
| Button/field/sheet/popover design decisions | `impeccable`, `apple-design`, `emil-design-eng` |
| Motion design or critique | `animate`, `review-animations`, `improve-animations`, `choreograph`, `animation-performance` |
| Edge-case data (long names, huge counts) | `break-ui` |
| UI review against Web Interface Guidelines | `web-design-guidelines` |
| Accessibility | `better-accessibility` |
| Architecture/relationship questions | `graphify query "…"` before grepping |
| Real SVG icons | `iconify` MCP (then commit the SVG) |

Graph: `graphify-out/` is generated. Refresh with `graphify update .` after a
large refactor; query it for architecture questions. Never edit generated files.

Full tooling inventory and enable/disable steps: `docs/TOOLING.md`.

Chrome with debugging:
`powershell -ExecutionPolicy Bypass -File scripts/chrome-debug.ps1`
(profile at `%LOCALAPPDATA%\pdb-chrome-debug`, DevTools on `127.0.0.1:9222`).

---

## 11. Forbidden patterns

| Never | Use instead |
|---|---|
| `print(...)` | `logger` / `log_status` |
| `style="…"` in HTML | a class + tokens |
| `!important` | correct specificity |
| `transition: all` | explicit properties |
| `button:hover { transform }` globally | per-component interaction states |
| Emoji as an icon | sprite symbol |
| Hardcoded Russian in JS/HTML | `t()` / `data-i18n*` |
| New `window.foo =` | exported module |
| `innerHTML` with user data | `textContent` / `escapeHtml` |
| New code in `js/main.js` | `js/features/` module |
| `[PATCH:…]` / `[STAGE…]` anchors | git history + clear comment |
| Synchronous thumbnail re-encode in a request | background queue + versioned cache |
| Weakening CSP/CSRF/RBAC to make a feature work | fix the feature |
| Deleting files before `commit()` | commit, then best-effort delete |
| `git reset --hard` / bulk deletes | targeted, reviewed changes |

---

## 12. When information is missing

1. Read the ADR and the relevant module before asking.
2. Ask one concrete question with a recommended default.
3. If the answer changes an architectural contract, write an ADR proposal.
4. Do not guess on destructive operations, schema changes, dependencies or
   security settings — stop and ask.
