# Apple HIG digest

What this file is: the Human Interface Guidelines, compressed into the rules a
frontend implementer in this repository actually applies, in our own words, with
a link per section. It exists because the HIG is ~120 pages and an agent prompt
is not.

What this file is not: a copy of Apple's text, and not the authority. When this
file and the live HIG disagree, the HIG wins and this file is wrong. When a rule
here conflicts with `AGENTS.md` or `docs/design/DESIGN.md`, those win: they
describe *this* product; the HIG describes an ideal.

Retrieved 2026-12-01 from
<https://developer.apple.com/design/human-interface-guidelines>.

## 1. The eight principles

Apple replaced the old three-word slogan with eight principles in 2026. Each one
is a question you ask about the screen in front of you.

| Principle | The test |
|---|---|
| **Purpose** | Does every element serve the one job this product exists to do? |
| **Agency** | Can the person act freely, see what is happening, and recover from a mistake without losing work? |
| **Responsibility** | Is it safe, is it private, and is it honest about what it does and why? |
| **Familiarity** | Does it reuse concepts the person already knows, and apply them consistently? |
| **Flexibility** | Does it adapt to the device, the input method, and the person's needs? |
| **Simplicity** | Is everything unnecessary gone, with the hierarchy still standing? |
| **Craft** | Is every detail deliberate — spacing, wording, timing? |
| **Delight** | Does the moment serve the task, or decorate it? |

Two of these are load-bearing for an annotation tool used for hours:

- **Agency** is what makes a destructive action survivable. "Help people recover
  from mistakes" is the principle behind undo, behind a confirmation that names
  the object, and behind never trapping someone in a flow.
- **Simplicity is not minimalism.** Apple says it plainly: keep the important
  things close and let the others fall away. Removing a control that a
  professional needs every ten minutes is not simplicity, it is a missing
  feature.

<https://developer.apple.com/design/human-interface-guidelines/design-principles>

## 2. Materials: the functional layer

Since 2025 the system material is **Liquid Glass**. The rule that matters most
is architectural, not cosmetic:

> **Liquid Glass belongs to the functional layer — controls and navigation that
> float above content. Never use it in the content layer.**

That is the HIG agreeing with `AGENTS.md` §4.3 and ADR-0021: glass in chrome,
never on data.

Rules worth carrying:

- Two variants. **Regular** blurs and adjusts luminosity to keep text legible —
  use it for anything text-heavy (sidebars, popovers, alerts, sheets). **Clear**
  is highly translucent and is for components floating over media only.
- If clear glass sits over bright content, add a **35 % dark dimming layer**.
- Foreground text and symbols on a material use **vibrancy**, not a flat colour;
  flat mid-greys go muddy and fail contrast.
- Thicker material = better contrast for fine text. Thinner = more of the
  background shows through, which helps orientation.
- Use glass sparingly. Overusing it pulls attention away from the content, which
  is the opposite of its purpose.

<https://developer.apple.com/design/human-interface-guidelines/materials>

## 3. Motion

- **Add motion purposefully.** Gratuitous animation distracts and can make
  people physically uncomfortable.
- **Make motion optional.** It must never be the only carrier of information.
- **Be brief and precise.** A short, accurate animation reads as lightweight; a
  long one reads as latency.
- **Do not animate frequent interactions.** Apple states it directly for apps:
  people interact with dense controls constantly, and paying attention to
  unnecessary motion every time is a cost.
- **Let people cancel motion.** Never make someone wait for an animation before
  they can act, especially one they will see repeatedly.
- **Direction must be realistic.** A view that entered by sliding down from the
  top does not leave by sliding sideways.
- **Under `prefers-reduced-motion`:** replace travel with a crossfade, tighten
  springs until bounce is gone, track gestures directly, do not animate depth or
  blur in and out. The end state must be complete — a half-applied state is a
  bug, not a graceful degradation.

<https://developer.apple.com/design/human-interface-guidelines/motion>

## 4. Accessibility

Non-negotiable numbers, because they are checkable:

| Check | Value |
|---|---|
| Text contrast, up to 17 pt | **4.5:1** |
| Text contrast, 18 pt and up, or bold | **3:1** |
| Contrast in dark theme | checked separately, same thresholds |
| Text enlargement | support at least **200 %** |
| Minimum control, macOS | **28×28 pt** default, **20×20 pt** minimum |
| Minimum control, iOS/iPadOS | **44×44 pt** default, **28×28 pt** minimum |
| Padding around a control with a bezel | ~**12 pt** |
| Padding around a bezel-less element | ~**24 pt** |

Behavioural rules:

- **Never encode information in colour alone.** Pair it with a shape, an icon, a
  label or a pattern. Red/green and blue/orange pairs are the classic failures.
- **Do not auto-dismiss on a timer.** Toasts that vanish are hostile to slow
  readers and to assistive technology. Dismiss on an explicit action.
- **Every gesture needs a non-gesture equivalent.** A swipe that deletes has a
  button that deletes.
- **Keyboard alone must work.** Full Keyboard Access is a real setting and a real
  user.
- **No autoplaying media, no flashing.** If something moves fast or blinks,
  assume it can hurt someone.
- **Focus is never removed** and always returns to the control that opened a
  surface.

<https://developer.apple.com/design/human-interface-guidelines/accessibility>

## 5. Layout and density

- A large display means **more content in fewer nested levels and less
  modality** — not bigger whitespace.
- Density must stay comfortable: the goal is "does not make people strain", not
  "fits more".
- Windows are resizable; layouts adapt across sizes and orientations instead of
  assuming one.
- Keep content and controls in **predictable positions** across sizes, so the
  person does not re-learn the screen at 1280.
- Personalisation (which panels are visible, which columns) is expected on
  desktop.

<https://developer.apple.com/design/human-interface-guidelines/layout>
<https://developer.apple.com/design/human-interface-guidelines/designing-for-macos>

## 6. Typography

- Platform defaults exist for a reason: macOS body **13 pt**, minimum **10 pt**.
- Thin weights are harder to read; if you use one, go larger than the default.
- Support text scaling. A layout that breaks at 200 % is a layout bug.
- Hierarchy comes from size, weight and spacing — not from colour alone.

<https://developer.apple.com/design/human-interface-guidelines/typography>

## 7. Colour and appearance

- Prefer **semantic** colours over raw values. A token means "secondary text";
  `#8a8a8e` means nothing and cannot adapt.
- System colours ship accessible variants that respond to Increase Contrast and
  to the appearance setting. Hand-picked hex does not.
- **Dark Mode is a first-class appearance**, not an inversion. Every surface and
  every token gets a dark value and is checked in both.

<https://developer.apple.com/design/human-interface-guidelines/color>
<https://developer.apple.com/design/human-interface-guidelines/dark-mode>

## 8. Writing

- Be concise. The simplest phrasing is usually the most universal.
- Use exactly the words needed to label a control or explain a state.
- An error says **what happened** and **what to do next**. It does not blame the
  person and does not expose internals.
- One concept, one word, everywhere. Synonyms in UI read as different features.
- Sentence case for labels; no shouting, no exclamation marks.

<https://developer.apple.com/design/human-interface-guidelines/writing>

## 9. Privacy

- Be transparent about what the product does and why.
- Ask for permission at the moment of need, with a reason, not at launch.
- **Collect only what the product needs to function.** (The backend half of this
  rule is in `docs/backend-doctrine.md`.)
- Privacy is a feature you can point at, not a paragraph in a footer.

<https://developer.apple.com/design/human-interface-guidelines/privacy>

## 10. Patterns

**Feedback.** Immediate, visible, tied to the action. State changes are shown,
not implied. A control that is unavailable looks unavailable.

**Loading.** The best loading experience finishes before the person notices.
Prefer a skeleton of the real layout over a spinner; prefer a determinate
progress bar over an indeterminate one whenever the work has a knowable size.
Never let a spinner imply progress it cannot measure.

**Modality.** Reserve it for a decision that genuinely blocks everything else.
One modal at a time, never nested. It closes on an explicit action, and focus
returns to whatever opened it.

**Drag and drop.** A movement threshold before the drag starts, a ghost that
follows the pointer, real drop targets that show they will accept, and a
keyboard path that performs the same move.

**Entering data.** Prevent the mistake instead of reporting it. Validate next to
the field, keep what the person typed when validation fails, and default to the
common case.

**Settings.** Anything changed often belongs in the main interface; only the
rarely-changed belongs in settings.

**Searching.** Results update as the person types, scope is visible, recent
queries are reachable.

**Undo and redo.** Forgiveness is a design property. Anything destructive that
can be reversible should be.

**Onboarding.** Short, skippable, and about the product's one job. Not a tour of
the toolbar.

**Offering help.** Contextual and on demand. A wall of instructions at first
launch is not help.

<https://developer.apple.com/design/human-interface-guidelines/patterns>

## 11. Components

- **Presentation**: sheets, popovers and alerts are the functional layer. Use the
  regular material, one at a time, explicit dismissal, focus restored.
- **Status**: progress tells the truth. Determinate when you know the total,
  indeterminate when you do not, and neither when the work is instant.
- **Content**: tables and lists carry density. Selection is a first-class state;
  hover is a tint, not a lift.
- **Menus and actions**: destructive items are separated and named concretely
  ("Delete project «Pens 3»", not "Delete").
- **Selection and input**: toggles, sliders and segmented controls have a
  keyboard equivalent and a visible focus state.

<https://developer.apple.com/design/human-interface-guidelines/components>

## 12. Platforms

This is a desktop-first web application. Only two platform pages carry weight:

**macOS (primary).** Large displays, keyboard and pointing device, sessions of
several hours, several windows. Apple's own summary of what to prioritise:
more content with less nesting and less modality, resizable layouts, keyboard
shortcuts for acceleration, personalisation, and **high-precision input for
pixel-perfect selection and editing**.

**iOS and iPadOS (secondary).** A touch screen changes the numbers, not the
principles: 44 pt targets, no hover, gestures need on-screen equivalents, and
the layout must survive an on-screen keyboard.

**Not applicable here:** tvOS, watchOS, visionOS, and the whole Technologies
section (Apple Pay, HealthKit, HomeKit, SharePlay, …). Do not cite them.

<https://developer.apple.com/design/human-interface-guidelines/designing-for-macos>
<https://developer.apple.com/design/human-interface-guidelines/designing-for-ios>

## 13. Applied to DatasetBuilder

| Surface | What the HIG says it is | What that means here |
|---|---|---|
| Toolbar, rail, inspector | functional layer | glass allowed; never over data |
| Annotation canvas | content + precision input | no glass, no decorative motion, pixel-precise hit targets, keyboard nudging, undo |
| Thumbnail grid, tables | content | no glass, no stagger, density and selection matter |
| Sheets, dialogs | functional layer | regular material, one at a time, explicit close, focus returns |
| Import / autolabel / export | long-running work | determinate progress, cancellable, never a lying spinner |
| Delete / purge | destructive | named confirmation, recoverable where the model allows |
| RU and EN at 1280 px | the flexibility test | no clipped labels, no truncated toolbar |

If a change cannot be justified against one of these rows, it is probably a
`P2` polish idea, not a feature.

## 14. Sources

- Design principles — <https://developer.apple.com/design/human-interface-guidelines/design-principles>
- Materials — <https://developer.apple.com/design/human-interface-guidelines/materials>
- Motion — <https://developer.apple.com/design/human-interface-guidelines/motion>
- Accessibility — <https://developer.apple.com/design/human-interface-guidelines/accessibility>
- Layout — <https://developer.apple.com/design/human-interface-guidelines/layout>
- Typography — <https://developer.apple.com/design/human-interface-guidelines/typography>
- Color — <https://developer.apple.com/design/human-interface-guidelines/color>
- Dark Mode — <https://developer.apple.com/design/human-interface-guidelines/dark-mode>
- Writing — <https://developer.apple.com/design/human-interface-guidelines/writing>
- Privacy — <https://developer.apple.com/design/human-interface-guidelines/privacy>
- Patterns — <https://developer.apple.com/design/human-interface-guidelines/patterns>
- Components — <https://developer.apple.com/design/human-interface-guidelines/components>
- Designing for macOS — <https://developer.apple.com/design/human-interface-guidelines/designing-for-macos>

Every HIG page is also served as plain Markdown by appending `.md` to its URL,
which is the cheapest way to re-check a rule without a browser.
