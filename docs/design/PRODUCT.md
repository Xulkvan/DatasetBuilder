# PRODUCT.md — DatasetBuilder

Context file for design commands (`/impeccable …`). Keep it short and current.

## What it is

A self-hosted dataset annotation studio for pig-farm imagery. Teams upload
photos and video, auto-label with YOLO/pose/SAM, correct boxes and skeletons,
track animals across frames, review each other's work, and export YOLO/COCO/
CVAT datasets for training.

## Who uses it

- **Annotators** — 4–8 hours a day, keyboard-heavy, high frame throughput.
  They care about speed, clarity and not losing work.
- **Reviewers / team leads** — check quality, resolve disagreements, track
  progress and dataset versions.
- **ML engineers** — run auto-labeling and training, compare models, export.
- **Self-hosters** — one person running it on a workstation or a small server.

## What success looks like

An annotator can go from an empty project to a reviewed, exported dataset
without thinking about the tool. The interface feels like a professional Apple
app: dense, quiet, predictable, physically responsive — never toy-like.

## Platform

Web app, self-hosted (`localhost` or LAN), Chrome/Edge. Desktop build via
pywebview. Windows-first development. Offline: no CDN, no external fonts.

## Design direction

**Apple Pro App.** Xcode/Final Cut density, restrained materials, precise
motion. Glass only in floating chrome. Data is the interface.

## Non-goals

- Marketing-style landing pages inside the app.
- Playful bounce, decorative gradients, emoji as iconography.
- Mobile-first layout (usable at 1024+, optimised for 1280–1920).
- A component framework or build step. Vanilla ES modules + CSS tokens.

## Constraints

- Must not break the ML contract: 640×640 letterbox, normalised coordinates.
- CSP is strict (`style-src 'self'`, `font-src 'self' data:`).
- Existing 2.3k-line HTML, 3.7k-line CSS and 12.5k-line JS must be migrated
  incrementally, not rewritten.
- Russian and English are equal citizens; RU is the source locale.
