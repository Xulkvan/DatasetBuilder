# Reference animations — verdicts

The owner supplied twelve files from DesignBookmark/Motion Studies in
`docs/references animations/`. They are **inspiration, not dependencies**.
None of their code may be pasted: the files use CDN fonts/images, `!important`,
`innerHTML`, `window.Motion` globals, autoplay loops, and animate width/height
or box-shadow.

The verdicts below are final for the shell work. Do not re-open them without a
new owner decision.

| Reference | What it does | Verdict | Where / why |
|---|---|---|---|
| **Toggle Switch** | Thumb stretches, bounces, track fills green | **Adapt, then reduce** | Keep track tint + thumb translate. Remove the stretch and bounce; HIG does not ask a switch to play, and Accessibility says tighten springs. |
| **Spring Dropdown** | Menu height springs open, rows stagger, highlight stretches | **Origin only** | Reuse the origin-aware placement and fast open. Reject height spring and row stagger; menus must appear immediately and lists must not animate. |
| **Sidebar Collapse** | Width spring, labels cascade | **Idea accepted** | The rail/panel continuity is the one reference that solves a real gap. Implement with the shell panel, not a per-frame width spring; no label cascade. |
| **Stat Card** | Count-up, 12 point springs, staggered chart | **Count-up only** | Count the number once on first view; crossfade the chart. No per-point springs, no stagger. |
| **stack-panel** | iOS push/pop stack with drag-back | **Defer** | Useful for a multi-step export/import wizard, not for desktop settings. Settings use the inspector/sheet. |
| **Morph Island** | Autoplaying pill that morphs width/height | **Reject for v1** | Autoplay, width/height springs and blur crossfades conflict with the HIG and the performance rules. A static status item can be considered later. |
| **Swipe Deck** | Throw cards left/right | **Reject** | A destructive dataset decision by flick is wrong for keyboard-first reviewers; it also needs an explicit alternative. |
| **Magnetic Button** | Button leans toward the cursor | **Reject** | No HIG pattern; it fights pointer precision and adds motion on hover. |
| **Jelly Slider** | Goo, stretch, value drop | **Reject the goo** | If a slider is added later, use a standard thumb and a value label while dragging. |
| **OTP Code** | Digits bounce, boxes merge into a pill | **Reject** | No OTP surface in the product. |
| **Password Strength** | Bars fill sequentially, colour ramp, eye toggle | **Adapt** | Four segments, a text status, `scaleX` instead of width, no stagger, no colour-only state. Only if the login/setup surface is touched. |
| **ai-text-loading** | Cycling "Thinking/Analyzing" words, per-letter blur | **Reject the words** | Fake progress; HIG Progress asks for accurate status. Keep a stable status label and an elapsed timer for long ML jobs. |

---

## What is actually used in v1

- **Rail/panel continuity** as an idea (Sidebar Collapse), implemented by the
  shell, not by the reference code.
- **Origin-aware popover placement** as an idea (Spring Dropdown), without the
  height spring.
- Nothing else.

Tags, rows, annotation boxes and the toolbar do not animate. The trash lid and
save pulse are pre-existing and frozen; they are not from these references.

---

## Rules for a future agent

1. Do not import a reference file or its runtime.
2. Do not copy a `height`/`width` spring, autoplay loop, blur transition or
   stagger because “it looked good in the demo”.
3. Every proposed motion must answer: what change does it explain? If the answer
   is “none”, it does not ship.
4. Any new motion still has to pass `motion-spec.md`, reduced motion, 4× CPU
   and the 1280 RU layout.
