# Image pipeline — model assets vs display assets

The annotation pipeline and the UI need different images. 16.0 separates them
without touching the ML contract.

## 1. Today (15.8)

```
upload ──► PIL open ──► letterbox(640×640, fill 114) ──► uploads/<uuid>.jpg
                                                          │
         ImageModel.width/height = 640×640                 │
         ImageModel.original_width/height = source size    │
                                                          ▼
                         canvas <img 640×640> ◄── /api/images/{id}/file
                         thumb 64×64 letterbox ◄── /api/images/{id}/thumb
```

Consequences:

- The only stored file is the letterboxed 640×640 JPEG. The original pixels
  beyond 640 are already gone.
- The canvas is a fixed 640×640 square; padding is visible.
- Thumbnails add a **second** letterbox with a different fill
  (`235,235,240`) inside a 64×64 canvas, then are displayed with
  `object-fit: cover` in a 24–32px square.
- Annotations are normalised in the 640×640 space. `original_*` exists only to
  reconstruct export metadata and is nullable for legacy rows.

## 2. Target

Two asset classes, one contract:

| Asset | Purpose | Who may read it |
|---|---|---|
| **Model asset** | 640×640 letterbox JPEG | YOLO, SAM, auto-blur, export, API v2 |
| **Display asset** | cropped, aspect-preserving JPEG/WebP | canvas, thumbnails, preview modal |

The model asset is unchanged. The display asset is derived. The coordinate
space of annotations remains the 640×640 letterbox — **always**.

### 2.1 Crop maths

Given `org_w × org_h` and target `S = 640`:

```
scale = min(S / org_w, S / org_h)
new_w = round(org_w * scale)
new_h = round(org_h * scale)
pad_x = (S - new_w) / 2
pad_y = (S - new_h) / 2
```

Visible rectangle in the letterboxed file: `(pad_x, pad_y, new_w, new_h)`.

For legacy rows without `original_*`, show the full frame. The padding scan in
`scripts/backfill_original_dims.py` is **diagnostic only** and never writes
`original_*`: it sees the stored 640 letterbox, so it can measure the content
size, not the pre-letterbox source size. `--apply` is refused. A real backfill
must read the original files or an upload manifest. Never guess when grey
content could be a real subject.

### 2.2 Canvas mapping

Display a crop window of size `new_w × new_h` while keeping the 640-space:

```
stage: translate(-pad_x, -pad_y)
overlay: coordinates * 640, unchanged
pointer → normalized: ((x - panX)/zoom - pad_x) / new_w   // display only
```

All editing writes back into the 640-space. The overlay layer may keep its
640×640 dimensions and be clipped by the viewport; only the visible offset
changes. This keeps `js/canvas.js` maths stable and testable.

## 3. Files and cache

```
uploads/<uuid>.jpg                 model asset (unchanged)
uploads/orig/<uuid>.<ext>          optional, 16.1+: true original
thumbs/<id>.jpg                    legacy 64×64 letterbox thumb (kept)
thumbs/<id>_v2.jpg                 square crop thumb (list)
thumbs/<id>_v2b_<sig8>.jpg         the same, with the blur regions of <sig8>
thumbs/<id>_v2_display.jpg         aspect-preserving preview (≈480px)
thumbs/<id>_v2b_<sig8>_display.jpg the same, with the blur regions of <sig8>
```

Rules:

- New names are versioned. Never overwrite a legacy thumb: clients cache it for
  24h with `Cache-Control: public, max-age=86400`.
- Derived names also carry the blur signature (`sig8`, the first 8 hex of the
  sorted region list). Adding a blur region must never serve the clear asset
  that was rendered before it; the clear file stays for the no-region case.
- Generation is lazy (`ensure_display_thumb`) and runs in the existing thumb
  pool. No request blocks on a project-wide re-encode.
- A missing display asset falls back to the model asset. The UI must never show
  a broken image because a derived file is absent.
- Cleanup: `_remove_thumb` removes all versions for an id.

## 4. API

| Endpoint | Returns |
|---|---|
| `GET /api/images/{id}/thumb` | legacy 64×64 (kept for compatibility) |
| `GET /api/images/{id}/thumb?v=2&size=128` | square display crop |
| `GET /api/images/{id}/display?w=1200` | aspect-preserving crop, clamped |
| `GET /api/images/{id}/file` | model asset (ML/export only) |

- `w` is clamped (e.g. 64–2000) and rounded to a small set of widths to keep
  cache cardinality low.
- Response includes `ETag` and `Cache-Control: no-cache` for `/display` and
  `/thumb?v=2`. Their URLs do not change when the blur state changes, so a 24h
  `max-age` would keep an unblurred asset in the browser after a region is
  added (measured in M3: a stale `/display` survived a reload). Revalidation is
  a cheap 304 with the ETag; the raw model asset is `no-cache` too. Only paths
  whose name embeds the version may take a 24h `max-age`.
- Blur regions are applied **before** cropping, in 640-space, so the display
  asset never leaks a face/number that the model asset hides.

## 5. Migration and rollout

1. Legacy rows stay on the full frame. `scripts/backfill_original_dims.py` is a
   diagnostic: run it on a copy to see how many rows are measurable, but it
   never writes `original_*` and `--apply` exits 2. A real backfill has to read
   the original files or an upload manifest.
2. Ship the display endpoint + canvas crop behind the `UI_DISPLAY_CROP` flag
   (default on for new installs, off for one release on upgraded installs if
   needed).
3. Regenerate thumbs lazily; expose a maintenance action to pre-warm a project.
4. Remove the flag in 16.1 once telemetry/QA is clean.

## 6. Tests

- Unit: crop maths for 16:9, 9:16, 1:1, 4:3, panorama (4:1), extreme portrait.
- Round-trip: pointer → normalized 640 → overlay position, for a cropped canvas.
- Golden images: a synthetic 1920×1080 with a known box, crop and re-map.
- Legacy: row without `original_*` renders the full frame, no exception.
- Blur: a blurred region stays covered after cropping.
- API: `w` clamping, ETag stability, 404 fallback.

## 7. Non-goals for 16.0

- Replacing the stored 640×640 model asset.
- Re-encoding existing uploads.
- Storing true originals for old rows.
- Changing export metadata or SDK contracts.
