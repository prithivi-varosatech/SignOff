# SignOff

**A human approval gate for AI-assisted "vibe coding."**

SignOff stops an AI coding agent from implementing a half-baked spec. The agent publishes its spec and plan into a **vault**, a person reviews and approves them in a desktop app, and a hook keeps the agent from writing code until the document it depends on is signed off. Everything syncs over plain **git** — there is no backend to run, and every approval is committed under the **human reviewer's git identity**, never a bot signature.

> 📖 **New here? Start with the [Operation Guide](docs/guide/README.md)** — a task-oriented walkthrough for developers, reviewers, and admins.
> 📦 Repository: [`adhiraj4ai/signoff`](https://github.com/adhiraj4ai/signoff) · Download: [**Releases**](https://github.com/adhiraj4ai/signoff/releases)

---

## Quick start

**1. Install the reviewer app.** Grab the installer for your platform from the [Releases](https://github.com/adhiraj4ai/signoff/releases) page:

| Platform | File |
|---|---|
| **macOS** (Apple Silicon) | `SignOff-<version>-arm64.dmg` |
| **macOS** (Intel) | `SignOff-<version>-x64.dmg` |
| **Windows** (x64) | `SignOff-<version>-x64.exe` |
| **Linux** (x64) | `SignOff-<version>-x86_64.AppImage` or `SignOff-<version>-amd64.deb` |

> Builds aren't code-signed yet. On macOS, right-click → **Open** the first time; on Windows, **More info** → **Run anyway** past SmartScreen.

**2. Turn on the gate.** Open your project in the app and click **Set up Claude Code** in the status bar. This bundles the MCP server and gate hook as standalone tools, copies them into your SignOff home, and wires them into your project's `.claude/settings.json` — no npm required.

That's it. Your agent can now publish specs, and it stays gated until you approve them.

## How it works

```
   Claude Code                  SignOff vault (git)              Reviewer
  ┌───────────┐   publish_document   ┌─────────────┐   pull/review   ┌──────────────┐
  │  agent    │ ───────────────────▶ │   spec.md   │ ──────────────▶ │ desktop app  │
  │           │                      │  approval   │                 │ approve /    │
  │           │ ◀─────────────────── │   record    │ ◀────────────── │ request      │
  └───────────┘    check_approval    └─────────────┘     commit      └──────────────┘
        │
        └── gated: implementation proceeds only once approved
```

1. The agent calls **`publish_document`** to push a spec or plan into the vault.
2. The reviewer pulls it into the **desktop app**, reads it, comments **inline** (on a heading or a selected passage), and **approves** or **requests changes**.
3. The agent calls **`check_approval`** before implementing, and proceeds only once the document is signed off.

Every gate decision is also written to an append-only, metadata-only **audit log** in the vault, so anyone can see later which tool calls were allowed or blocked, for which feature, and when.

## What the reviewer app does

- **Review workflow** — start review, approve or request changes with a note, reopen; per-vault required approvers with a minimum-approval quorum; full decision history.
- **Inline comments** — comment from any heading or selected text; the anchored passage is highlighted, and the Discussion tab shows only sections that have comments.
- **Documents** — spec, plan, and **ADR** tabs in read / split / edit modes; rich markdown with **Mermaid**, **KaTeX**, and syntax highlighting; light and dark themes; adjustable content font size.
- **Diagram gating** — a spec or plan can be required to include a diagram before it can be approved.
- **Organize** — search, filter by status or tag, group by feature/status/category, and manage colored categories.
- **Git sync** — pull, push, publish a branch, connect or clone a remote, plus **auto-sync** on a timer that also picks up new documents and commits the audit log.
- **Multi-vault** — switch projects, open an existing vault, start a new one, or clone from GitHub.
- **Inspector** — a right-hand panel with a **sign-off seal** (review state at a glance), the document's details (category, tier, tags, linked ticket), and a Review / Discussion / Audit switch.

## Packages

An npm workspaces monorepo:

| Package | What it does |
|---|---|
| [`packages/vault-core`](packages/vault-core) | The engine: git operations and the approval state machine — create/open vaults, publish spec/plan/**ADR** documents, approval records with full history, reviewer quorum, diagram gating, the audit log, and per-feature metadata (category, tier, tags, ticket). Transactional and conflict-safe. |
| [`packages/mcp-server`](packages/mcp-server) | MCP server exposing four tools to Claude Code: **`publish_document`**, **`submit_for_review`**, **`check_approval`**, **`list_pending`**. |
| [`packages/superpowers-hook`](packages/superpowers-hook) | The `signoff-gate` PreToolUse hook that blocks code edits until the feature's gating document is approved. |
| [`packages/report`](packages/report) | The `signoff-report` CLI: approval-coverage reporting, plus an optional org-monitoring view that fuses the local audit log with Anthropic org usage data. |
| [`packages/ci`](packages/ci) | The `signoff-ci` required check for GitHub Actions and a reusable enforcement workflow. |
| [`apps/desktop`](apps/desktop) | The Electron + React reviewer app. |

### Other ways to install the gate

Prefer the marketplace plugin (invokes the packages over `npx`, so they must be published to npm):

```bash
claude plugin marketplace add adhiraj4ai/signoff
claude plugin install signoff@signoff --scope project
```

Both paths are documented in [`docs/superpowers-integration.md`](docs/superpowers-integration.md). For enforcement an agent cannot bypass, add the required CI check — see [`docs/github-enforcement.md`](docs/github-enforcement.md).

## Develop

Requires **Node.js 20+**.

```bash
git clone https://github.com/adhiraj4ai/signoff.git
cd signoff
npm install
npm run build                    # build all workspaces
npm run dev -w @signoff/desktop  # run the desktop app in dev mode
npm test                         # run the test suites
```

CI runs the typecheck and full test suite on every pull request and on pushes to `main`. Pushing a `v*` tag triggers the release workflow, which builds the desktop installers and creates a GitHub Release.

<details>
<summary><strong>Build installers locally</strong></summary>

```bash
# from apps/desktop
npm run build                                   # bundle main + renderer
npx electron-builder@26 --mac dmg               # macOS (run on macOS)
npx electron-builder@26 --win nsis              # Windows (needs Wine on non-Windows)
npx electron-builder@26 --linux AppImage deb    # Linux
```

Windows and Linux installers cross-build from macOS with the [`electronuserland/builder:wine`](https://hub.docker.com/r/electronuserland/builder) Docker image.
</details>

## Project structure

```
signoff/
├── packages/
│   ├── vault-core/       # git + approval logic + audit log (TypeScript)
│   ├── mcp-server/       # MCP server for Claude Code
│   ├── superpowers-hook/ # the signoff-gate PreToolUse hook
│   ├── report/           # signoff-report CLI (coverage + org monitoring)
│   └── ci/               # signoff-ci required check
├── apps/
│   └── desktop/          # Electron + React reviewer app
└── docs/                 # guide, design specs, and plans
```

## Conventions

- **ESM throughout**, TypeScript strict mode, `NodeNext` module resolution.
- **Vitest** for tests, with real vaults created in temp dirs and no mocking of vault-core internals.
- Commits use the **human user's git identity** from system git config, never a bot signature.

## Status

`0.2.1` — the full pipeline works end to end. Expect rough edges and breaking changes before `1.0`.
