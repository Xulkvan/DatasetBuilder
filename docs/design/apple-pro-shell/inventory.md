# Control inventory — anti-loss contract

Baseline captured from `index.html` on **2026-11-25**. This file is the human
checklist; [`action-manifest.json`](action-manifest.json) is the machine
baseline for a future contract test.

The shell redesign moves controls, but it does **not** delete, rename or
duplicate commands. A command may move from the toolbar to `More`; it may move
from the attribute bar to the inspector. Its `id`, `data-action`, permissions
and i18n keys stay.

---

## 0. Counts

| Group | Count | Notes |
|---|---|---|
| Toolbar buttons | 19 | includes hidden/contextual and expert-only |
| Sidebar header actions | 9 | palette, shortcuts, guide, tour, users, profile, login, settings, version badge |
| Projects section | 2 static + dynamic rows | trash, create, per-project settings/delete |
| Upload section | 4 | video extract, add photo, import, source |
| Images section | 5 | select all, stats, quality, filter, sort |
| Attribute bar | 20 buttons + 2 fields + 2 displays | see §4 |
| Tags | 1 bar + list + add + bulk text | image-level |
| Dynamic row actions | project settings/delete, image actions, trash actions | rendered by `main.js` |

---

## 1. Toolbar — 19 buttons

| # | id | data-action | Label / key | Constraints | Destination |
|---|---|---|---|---|---|
| 1 | `autolabelBtn` | `autolabel` | `toolbar.autolabel` | — | center |
| 2 | `pipelineBtn` | `runFullPipeline` | `pipeline.btn` | `data-requires="pipeline.run"` | **trailing, primary** |
| 3 | — | `runAsyncAutolabel` | async auto-label | `data-expert-only` | More |
| 4 | — | `saveAnnotations` | save | — | center, with save dot |
| 5 | `skeletonModeBtn` | `toggleSkeletonMode` | skeleton mode | — | center |
| 6 | `samBtn` | `toggleSamMode` | SAM mode | `data-expert-only` | center |
| 7 | `freezeBtn` | `toggleFreezeSelected` | freeze | `data-expert-only`, disabled without selection | center |
| 8 | `hardBtn` | `toggleHardCurrent` | hard current | — | center |
| 9 | — | `clearBoxes` | `toolbar.clear` | — | More |
| 10 | `bulkTagBtn` | `toggleBulkTagMenu` | bulk tags | hidden until selection | trailing, contextual |
| 11 | `fileOpsBtn` | `toggleFileOpsMenu` | file operations | hidden until selection | trailing, contextual |
| 12 | `streamsBtn` | `openStreamMgmtModal` | RTSP | `data-expert-only` | More |
| 13 | `tracksBtn` | `openTracksModal` | tracks | — | More |
| 14 | `videoPlayerBtn` | `openVideoPlayerFromCurrent` | video | — | More |
| 15 | `trackMgmtBtn` | `openTrackMgmtModal` | track management | `data-expert-only` | More |
| 16 | `webhooksBtn` | `openWebhooksModal` | webhooks | `data-expert-only` | More |
| 17 | `exportBtn` | `toggleExportMenu` | `toolbar.export` | `data-requires="dataset.export"` | trailing |
| 18 | `focusModeBtn` | `toggleFocusMode` | focus mode | — | More |
| 19 | `cancelOpBtn` | `cancelActiveOperation` | cancel operation | hidden until running | trailing, contextual |

**Toolbar chrome is not a command.** `#sidebarToggleBtn`, `#inspectorToggleBtn`
and the status host `#statusBar` carry no `data-action`: they are layout
controls, so they are outside the manifest. Since W4.2 the inspector toggle is
the pane's **only** control — no header, no close button, no empty state and no
More row; Escape and the scrim close the overlay and return focus to the toggle.

**Do not lose the keyboard hints.** The visible `kbd` chips may be removed from
the dense toolbar, but the shortcut strings must remain in the tooltip, the
command palette and the shortcut sheet.

**Tour targets are permanent.** `autolabelBtn` and `saveAnnotations` (§1 rows 1
and 4) and `#exportBtn` (§1 row 17) are toolbar commands used by `TOUR_STEPS`;
none of them may move into `More`, and the sidebar command-palette button
(`[data-action="openCommandPalette"]`) stays in the header. The remaining tour
targets are structural chrome, not commands: the canvas host and `#inspector`
(or its toggle). See D19.

**`skeletonModeBtn` stays in the centre** even though W11.1 dropped it from
`TOUR_STEPS` (step 5 now spotlights `#canvasHost`): it is a permanent centre
item, so the overflow manager must not move it into `More` (D19).

---

## 2. Sidebar header — 9 actions

The whole header (`.brand`) becomes the rail "home" panel; it is the same DOM,
not a copy.

| # | id / class | data-action | Purpose | Visibility |
|---|---|---|---|---|
| 1 | — | `openCommandPalette` | command palette | always |
| 2 | — | `openShortcuts` | shortcuts | always |
| 3 | `guideBtn` | `openGuide` | user guide | `auth-allowed` |
| 4 | `tourBtn` | — (local handler) | onboarding tour | always |
| 5 | `usersBtn` | `openUsersModal` | users | `data-requires="user.manage"`, `data-hide-in-local`, hidden by default |
| 6 | `profileBtn` | `openProfile` | profile | `data-hide-in-local`, hidden by default |
| 7 | `loginBtn` | `openLogin` | login | `data-hide-in-local`, hidden by default |
| 8 | `settingsBtn` | `openSettings` | settings | always |
| 9 | `.version-badge` | `openVersions` | version history | `auth-allowed`, text is the visible version |

`accessible-names.js` depends on `.version-badge` and `#trashToggleBtn`.
Preserve both.

---

## 3. Sections

### 3.1. Projects

| Control | id / selector | Action | Destination |
|---|---|---|---|
| Trash | `#trashToggleBtn` + `#trashBadge` in `.sidebar-trash` | `toggleTrash` | expanded: Projects header; rail: visible rail item |
| Create project | `createProjectBtn` | `createProject` | projects panel |
| Project settings | `.proj-settings` (dynamic) | row handler | projects panel |
| Project delete | `.proj-del` (dynamic) | row handler | projects panel |

The trash wrapper is **one node**. Move it; never duplicate it. See
[`shell-spec.md`](shell-spec.md#trash-frozen).

### 3.2. Upload

| Control | id / action | Destination |
|---|---|---|
| Extract video frames | button `data-action="triggerVideoExtract"` | upload panel |
| Add photo | `#fileInput` (`data-change-action="uploadImages"`) | upload panel |
| Import dataset | `#importInput` (`data-change-action="handleImport"`) | upload panel |
| Import source | button `data-action="openImportSourceModal"` | upload panel |

### 3.3. Images

| Control | id | Action | Destination |
|---|---|---|---|
| Select all | `selectAllCheck` | checkbox | images panel |
| Statistics | `statsBtn` | `openStats` | images panel |
| Data quality | `dataQualityBtn` | `openDataQualityModal` | images panel |
| Filters | `filterBtn` | local handler by id | images panel |
| Sort | `sortBtn` | local handler by id | images panel |

`filterBtn` and `sortBtn` have no `data-action`; their handlers are attached by
id. Do not rename the ids. The filter/sort menus keep their existing ids:
`filterMenu`, `sortMenu`.

---

## 4. Attribute bar — moved to inspector

Every control below moves into the trailing inspector. `#attrBar` stays a
single node; internal buttons keep their ids and handlers.

| Section | Control | id | Notes |
|---|---|---|---|
| Объект | Behaviour | `behaviorSelect` | select: none/eat/walk/lie/drink/stand/active |
| | Animal ID | `animalIdInput` | number input |
| | New ID | `animalIdNewBtn` | button |
| | Clear ID | `animalIdClearBtn` | button |
| | Tracking | `attrTrackBtn` | toggle |
| | Link previous | `attrLinkPrevBtn` | action |
| | Interpolation | `attrInterpolateBtn` | `data-action="openInterpolateDialog"` |
| | Smart copy | `attrSmartCopyBtn` | action |
| Быстрые действия | Auto / predict behaviour | `attrPredictBehBtn` | existing only |
| | Audit | `attrAuditBehBtn` | `data-action="auditBehaviorCurrent"` |
| | Skeleton pose | `attrSkeletonPoseBtn` | existing only |
| | Delete skeleton | `attrDeleteSkelBtn` | existing only |
| | Vector | `attrVectorBtn` | existing only |
| Отображение | Blur mode | `attrBlurBtn` | `data-action="toggleBlurMode"`; `w2a/attr-bar.js` owns its label |
| | Clear blur regions | `attrClearBlurBtn` | `data-action="clearBlurRegions"` |
| Действия | Snapshot | `attrSnapshotBtn` | `data-action="createVersionSnapshot"` |
| | Versions | `attrVersionsBtn` | `data-action="openDatasetVersionsModal"` |
| | Validation | `attrValidateBehBtn` | existing only |
| | Apply to all | `attrApplyAllBtn` | existing only |
| Проверка | Submit for review | `attrSubmitReviewBtn` | `data-action="_submitForReview"`, `data-requires="annotation.write"` |
| | Approve | `attrApproveBtn` | `data-action="_approveImage"`, `data-requires="annotation.review"` |
| | Reject | `attrRejectBtn` | `data-action="_rejectImage"`, `data-requires="annotation.review"` |
| Служебное | Counter | `attrCounter` | display only |
| | Timing | `attrTiming` | display only, hidden by default |

**Forbidden additions:** `Сброс`, a second `Заморозить`, a new "AI" button, or
any command that does not exist in the current `index.html`.

The review row is hidden unless the role can review; keep the existing
`#reviewActionsGroup` display logic.

Keep an `.attr-actions` container inside `#attrBar`: `_installAttrBar` inserts
the validate button into it if the button is missing.

---

## 5. Tags

| Control | id | Notes |
|---|---|---|
| Tag bar | `tagChipsBar` | `renderTagChips()` toggles `style.display` |
| Tag list | `tagChipsList` | buttons are built by `renderTagChips()` |
| Add tag | button `data-action="openTagCreate"` | inside the bar |
| Bulk count | `tagChipsBulk` | text, hidden when no multi-selection |
| New tag input | `newTagNameInline` | lives in a modal, not the bar |

Tags are image-level. In the inspector they go **last**, below the action
sections. The bar keeps its ids; only its container and CSS change. Since W4.1
`#attrBar` and `#tagChipsBar` share one scroll wrapper (`#inspectorScroll`), so
the tags scroll with the sections and never own a second scrollbar; the meta
strip reserves its height so the tag block does not move when a frame is
selected.

---

## 6. Dynamic controls rendered by `main.js`

These are not static in `index.html`; they must keep their class names because
the row decorators and keyboard handlers use them.

| Selector | Owner | Note |
|---|---|---|
| `.proj-settings`, `.proj-del` | projects renderer | `sidebar-rows.js` decorates them |
| `.img-row[data-image-id]` | image list | `list-keyboard.js`, `drag-trash.js` |
| `.img-action` | image row actions | tabindex managed by `list-keyboard.js` |
| `.trash-act`, `.trash-actions` | trash view | `sidebar-rows.js` decorates them |
| `.tag-chip` | `renderTagChips()` | `aria-pressed` state |

---

## 7. Preservation rules

1. **One node per command.** Moving a control is allowed; copying it is not.
2. **Ids stay unique.** `#trashToggleBtn`, `#saveIndicator`,
   `#saveIndicatorText`, `#attrBar`, `#tagChipsBar`, `#projects`,
   `#imageListInner`, `#imagesSection` appear exactly once.
3. **data-action stays.** Do not rename an action; do not add a wrapper that
   swallows the click.
4. **Permission attributes stay.** `data-requires`, `data-expert-only`,
   `data-hide-in-local`, `data-requires` must keep working after a node moves.
5. **i18n stays.** `data-i18n*` keys are reused; new labels need RU+EN keys.
6. **Icons stay.** The sprite symbol ids are part of the contract; the trash lid
   is `#i-trash-lid`.
7. **The `More` menu is a container.** It may hold existing nodes; it must not
   introduce a command.
8. **A command may be disabled, not hidden, when unavailable.** Existing
   permission logic decides; do not replace it with `display:none` in the new
   shell.

---

## 8. How to prove nothing was lost

Before phase 1, capture the manifest. After every phase:

1. Parse `index.html` for every `id` and `data-action`.
2. Compare with [`action-manifest.json`](action-manifest.json).
3. Fail on a missing id/action.
4. Fail on a duplicate id.
5. Fail if `#trashToggleBtn` is not present exactly once.
6. Fail if `#attrBar` or `#tagChipsBar` is outside `#inspector` after phase 4.

A future `tests/test_shell_contract.py` should implement this. The manifest is
the baseline; update it only when the owner approves a real command change.
