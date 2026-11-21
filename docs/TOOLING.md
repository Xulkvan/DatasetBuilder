# Agent tooling — what is installed

Setup date: 2026-11-21. Re-run the commands after a machine change.

## Skills (global, `~/.agents/skills`)

| Skill | Use |
|---|---|
| `impeccable` | design vocabulary, critique/audit/polish, AI-slop detector (installed **in this project**: `.opencode/skills/impeccable`) |
| `web-design-guidelines` | review UI against Vercel's Web Interface Guidelines |
| `apple-design` | Apple interaction/motion foundations |
| `emil-design-eng` | polish, component behaviour, when to animate |
| `animate` | build a motion from decisions, not effects |
| `review-animations` | hard review of motion code |
| `improve-animations` | whole-codebase motion audit + plan |
| `find-animation-opportunities` | where motion is missing (and where it should stay still) |
| `choreograph` | stagger/sequence/multi-element motion |
| `animation-performance` | frame budget and jank diagnosis |
| `break-ui` | worst-case data stress test |
| `better-accessibility` | keyboard, focus, ARIA, WCAG 2.2 |
| `graphify` | query the code graph |

Install/update example:

```powershell
npx skills add emilkowalski/skills -g -y -a opencode --skill apple-design --skill animate
npx skills update
```

## MCP servers (`~/.config/opencode/opencode.jsonc`)

| Server | State | Role |
|---|---|---|
| `browse` | connected | real Chrome session, screenshots |
| `playwright` | connected | deterministic e2e / visual runs |
| `chrome-devtools` | connected | console, network, performance, Lighthouse |
| `iconify` | connected | find and fetch real SVG icons |
| `context7` | connected | current library docs |
| `github` | connected | issues/PRs |
| `jetbrains` | disabled | PyCharm run configs, inspections, editors |
| `dbhub` | disabled | DB inspection (point at a **copy** of the DB) |

Enable JetBrains:

1. PyCharm → Settings → Plugins → install/enable **MCP Server**.
2. Edit `opencode.jsonc`, set `"disabled": false` on `jetbrains`.
3. Run `opencode mcp list`; it should say `connected`.

Enable DBHub:

1. Copy the DB: `Copy-Item data\dataset.db data\dataset-copy.db`.
2. Edit the `dbhub` DSN if the path differs, set `"disabled": false`.
3. Never point it at the live `data/dataset.db` (WAL locks).

## Graphify

```powershell
graphify update .          # refresh after a large refactor
graphify query "how does trash deletion work?"
graphify path <a> <b>
```

Generated output: `graphify-out/` (git-ignored). Excludes data dirs via
`.graphifyignore`. The OpenCode plugin and skill are installed globally.

## Impeccable

```powershell
npx impeccable detect index.html style.css
npx impeccable detect http://127.0.0.1:8000      # rendered page (server must run)
npx impeccable update
```

Baseline report: `docs/design/impeccable-baseline-2026-11-21.txt`.
Context files: `docs/design/PRODUCT.md`, `docs/design/DESIGN.md`.

## Optional, not installed automatically

| Tool | Command | Why it is optional |
|---|---|---|
| Motion AI Kit | `npx motion-ai` (interactive) | chooses install scope and agents; free MCP + `/motion` skill |
| axe MCP | — | use Playwright + `axe-core` in a repo test instead |
| Semgrep MCP | — | semgrep already runs in CI |
| Figma MCP | — | only if design moves to Figma |

## Browser with debugging port

```powershell
powershell -ExecutionPolicy Bypass -File scripts/chrome-debug.ps1
```

Chrome refuses remote debugging on the default profile; this uses
`%LOCALAPPDATA%\pdb-chrome-debug`. To attach `chrome-devtools` to it, add
`"--browserUrl", "http://127.0.0.1:9222"` to that server's arguments.

## Safety

- Skills and MCP tools run with the agent's permissions. Review a skill before
  installing it globally; this set is pinned in the table above.
- Never put secrets in `opencode.jsonc`; use `{env:NAME}`.
- `browse` uses your real browser: assume anything visible there is visible to
  the agent.
