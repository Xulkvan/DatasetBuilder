# Apple Pro shell — documentation pack

**Status:** approved for implementation, 2026-11-25. No product code has been
changed by this pack; it is documentation only.

**Implementation status:** not started. The first executable step is
[`implementation-plan.md`](implementation-plan.md) Phase 0.

**Кратко:** тулбар — один ряд из трёх зон, по центру частые инструменты,
справа единственная синяя кнопка «Полная разметка» и `More`. Сайдбар
сворачивается в рейл: дом (это существующая шапка со всеми действиями),
проекты, загрузка, изображения, корзина и «развернуть». Инспектор справа
содержит весь attr bar и теги внизу. Плотность — macOS: 28px контролы,
32px текстовые поля, 13px база, 10px минимум. Корзина и индикатор сохранения
заморожены; ни одна команда не теряется и не добавляется. Тур сохраняется:
autolabel/save/skeleton не уходят в More, из рейла тур разворачивает сайдбар.
Анимации — по критериям Apple: без движения на данных, без bounce/blur/вечных
циклов, reduced motion — полноценный режим.

**Scope:** the application shell and the controls that move with it — toolbar,
sidebar/rail, inspector, tags, overflow, motion, focus and responsive
behaviour. It does not change the ML pipeline, export format, API, database or
the annotation coordinate model.

**Owner decisions:** [`decisions.md`](decisions.md). Read it first; it removes
the questions that would otherwise be re-asked during implementation.

---

## Read order

1. [`decisions.md`](decisions.md) — what was decided and why.
2. [`hig-basis.md`](hig-basis.md) — the Apple HIG pages this design is based on,
   with links and the exact rules used.
3. [`inventory.md`](inventory.md) — every existing control and where it goes.
   This is the anti-loss contract.
4. [`action-manifest.json`](action-manifest.json) — the machine-readable
   inventory for a future contract test.
5. [`shell-spec.md`](shell-spec.md) — DOM/layout/state, rail, toolbar,
   inspector, trash integration, responsive, a11y.
6. [`motion-spec.md`](motion-spec.md) — animation rules, tokens, reduced modes.
7. [`reference-animations.md`](reference-animations.md) — verdicts on the twelve
   DesignBookmark references; what is used, adapted or rejected.
8. [`implementation-plan.md`](implementation-plan.md) — phased execution plan
   with exit criteria.
9. [`verification.md`](verification.md) — commands, browser matrix, regression
   scenarios, performance gates.
10. [`agent-brief.md`](agent-brief.md) — the strict brief for the implementing
    agent: invariants, stop conditions, report format.

The architecture decision is recorded in
[`docs/adr/0021-apple-pro-shell.md`](../../adr/0021-apple-pro-shell.md).

---

## Precedence

For the **shell scope only**, this folder plus ADR-0021 is the contract.

- `docs/design/DESIGN.md` and `docs/design/motion-spec.md` remain the contract
  for everything else.
- ADR-0019 remains in force for the fixed chrome / scrolling canvas model. Its
  conclusions about the toolbar and the bottom attribute bar are superseded by
  ADR-0021.
- ADR-0015 remains in force for the motion token system. Its blanket reduced
  motion behaviour is refined by [`motion-spec.md`](motion-spec.md).
- Do not rewrite DESIGN.md or motion-spec.md as part of the implementation
  phases. Reconcile those documents in a separate documentation pass after the
  shell ships.

If a new fact contradicts a decision here, stop and write a short addendum in
`decisions.md`; do not silently improvise.

---

## What this pack is not

- It is not a visual mock. The final look is measured against
  `docs/screenshots` and the browser at 1280/1440/1920 in light and dark.
- It does not add product features or commands.
- It does not add a component framework, a build step, a runtime CDN, or a new
  dependency.
- It does not copy code from DesignBookmark/Motion Studies. Those files are
  inspiration only; several of their techniques conflict with the HIG
  (height springs, autoplay loops, blur transitions, width animation).

---

## Source snapshot

Apple HIG pages were read on **2026-11-25**. HIG is a living document; before
starting a phase, re-open the linked page if a rule is load-bearing. The links
are in [`hig-basis.md`](hig-basis.md).

---

## Non-negotiable outcomes

- No existing command is lost. `More` is an overflow container, not a new
  command.
- The onboarding tour keeps working: `autolabel`, save and skeleton never
  overflow; the tour expands the sidebar from rail.
- Legacy aliases (`.toolbar`, `.attr-bar`, `.tag-chips-bar`, `.sidebar`,
  `.sidebar-body`, `.attr-actions`) stay on the new nodes; `#inspector` is in the
  global deselect ignore list.
- The trash logic and its opening animation are frozen. See
  [`shell-spec.md`](shell-spec.md#trash-frozen).
- The save indicator (`#saveIndicator`, `#saveIndicatorText`, clean/dirty/saved)
  is frozen. Do not replace it with a text label.
- The 640×640 letterbox, normalised annotation coordinates and export metadata
  are untouched.
- `js/main.js` does not grow. New behaviour lives in `js/features/*`.
- No new `window.*`, `!important`, raw hex, inline `style="…"`, emoji, or
  runtime CDN.
- RU and EN both render; no clipped text at 1280.

---

## Pack contents

| File | Purpose |
|---|---|
| `README.md` | This index and precedence. |
| `decisions.md` | Owner decisions D1–D20, deferred items. |
| `hig-basis.md` | Apple HIG source map and the rules used. |
| `inventory.md` | Every control, destination, and preservation rule. |
| `action-manifest.json` | Machine-readable baseline for a no-loss test. |
| `shell-spec.md` | Shell anatomy, modes, rail, toolbar, inspector, responsive, a11y. |
| `motion-spec.md` | Motion table, tokens, reduced motion/transparency/contrast. |
| `reference-animations.md` | Verdicts on the twelve DesignBookmark references. |
| `implementation-plan.md` | Phases, file map, tests, risks, rollback. |
| `verification.md` | Test matrix, browser/perf/a11y checks, DoD. |
| `agent-brief.md` | Strict executor brief with stop conditions. |

---

## Change log

| Date | Change |
|---|---|
| 2026-11-25 | Pack created; owner decisions recorded; ADR-0021 written. |
