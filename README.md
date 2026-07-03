# SignOff

**A markdown document review and approval platform for AI-assisted "vibe coding."**

SignOff puts a human approval gate in front of spec and plan documents, so an AI agent such as Claude Code cannot start implementing until a human reviewer has signed off. The agent publishes a spec, a person reviews and approves it, and only then is the agent cleared to write code. Everything syncs over plain git, so there is no backend to run.

> Repository: [`adhiraj4ai/signoff`](https://github.com/adhiraj4ai/signoff). The product is **SignOff**.

> **📖 New to SignOff? Read the [Operation Guide](docs/guide/README.md).** It is a task oriented, chapter by chapter guide for developers, reviewers, and admins.

---

## Why

AI coding agents are fast and eager, and they will happily implement a half baked spec. SignOff inserts a deliberate human checkpoint: specs and plans land in a **vault** (a git repo), a reviewer approves or requests changes in a desktop app, and the agent is gated on the result. Approvals are committed under the **human reviewer's git identity**, never a bot signature.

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
2. The reviewer pulls it into the **SignOff desktop app**, reads it, comments **inline** (on a heading or a selected passage), and **approves** or **requests changes**.
3. The agent calls **`check_approval`** before implementing, and only proceeds once the document is signed off.

Every gate decision is also recorded in an append only, metadata only **audit log** inside the vault, so anyone can see later which tool calls were allowed or blocked, for which feature, and when.

## Components

This is an npm workspaces monorepo. The published packages are:

| Package | What it does |
|---|---|
| [`packages/vault-core`](packages/vault-core) | Shared engine: git operations and the approval state machine. Create and open vaults, publish spec, plan, and **ADR** documents, read and write approval records with full history, reviewer quorum, **diagram gating**, the **session audit log**, and per feature metadata (category, weight, tags, ticket). Transactional and conflict safe. |
| [`packages/mcp-server`](packages/mcp-server) | MCP server exposing four tools to Claude Code: **`publish_document`**, **`submit_for_review`**, **`check_approval`**, and **`list_pending`**. |
| [`packages/superpowers-hook`](packages/superpowers-hook) | The `signoff-gate` PreToolUse hook that blocks code edits until the feature's gating document is approved. |
| [`packages/report`](packages/report) | The `signoff-report` CLI: an approval coverage report over a vault, plus an optional org monitoring view that fuses the local audit log with Anthropic org usage data. |
| [`packages/ci`](packages/ci) | The `signoff-ci` required check for GitHub Actions and the reusable enforcement workflow. |
| [`apps/desktop`](apps/desktop) | Electron and React review app for humans (see below). |

### In the reviewer app

- **Inspector**: a right hand panel with a **sign-off seal** (the review state at a glance), the document's details (category, weight, tags, linked ticket), and a **Review, Discussion, Audit** switch.
- **Inline comments**: add a comment from any heading or by selecting text. The anchored passage is highlighted in the document, and the Discussion tab shows only the sections that actually have comments.
- **Audit tab**: a read only view of the gate decisions recorded for the selected feature (who, which tool, allowed or blocked, and when).
- **Review workflow**: start review, approve or request changes with a note, reopen, per vault required approvers and a minimum approval quorum, and a full decision history.
- **Documents**: spec, plan, and **ADR** tabs, read, split, and edit modes (full width by default), and rich markdown with **Mermaid** diagrams, **KaTeX**, and syntax highlighting, in light and dark themes.
- **Diagram gating**: a spec or plan can be required to include a diagram before it can be approved.
- **Organize**: search, filter by status or tag, group by feature, status, or category, and manage colored categories.
- **Git sync**: pull and push, publish a branch, connect a remote or clone one, plus **auto sync** on a timer (every 5 minutes by default) that also picks up newly added documents and commits the audit log.
- **Multi vault**: switch between projects, open an existing vault, start a new one, or clone from GitHub.

### Turn on the gate in Claude Code

The simplest path is the desktop app itself. Open your project's vault and click **Set up Claude Code** in the status bar. This bundles the MCP server and gate hook as standalone tools, copies them into your SignOff home, and writes the entries into your project's `.claude/settings.json`. It needs no npm access.

If you prefer the marketplace plugin (which invokes the packages over `npx`, so they must be published to npm):

```bash
claude plugin marketplace add adhiraj4ai/signoff
claude plugin install signoff@signoff --scope project
```

See [`docs/superpowers-integration.md`](docs/superpowers-integration.md) for both paths.

For enforcement that an agent cannot bypass, add the required CI check. See [`docs/github-enforcement.md`](docs/github-enforcement.md).

## Install

Download the desktop app from the [**Releases**](https://github.com/adhiraj4ai/signoff/releases) page. Each tagged release builds and attaches installers for all three platforms automatically:

| Platform | File |
|---|---|
| **macOS** (Apple Silicon) | `SignOff-<version>-arm64.dmg` |
| **macOS** (Intel) | `SignOff-<version>-x64.dmg` |
| **Windows** (x64) | `SignOff-<version>-x64.exe` |
| **Linux** (x64) | `SignOff-<version>-x86_64.AppImage` or `SignOff-<version>-amd64.deb` |

> Builds are not code signed yet. On macOS, right click and choose **Open** the first time. On Windows, choose **More info** then **Run anyway** past SmartScreen.

## Develop

Requires **Node.js 20 or newer**.

```bash
git clone https://github.com/adhiraj4ai/signoff.git
cd signoff
npm install
npm run build          # build all workspaces

# run the desktop app in dev mode
npm run dev -w @signoff/desktop

# run the test suites
npm test
```

Continuous integration runs the typecheck and the full test suite on every pull request and on pushes to `main`. Pushing a `v*` tag triggers the release workflow, which builds the desktop dmg and creates a GitHub Release.

### Build installers

```bash
# from apps/desktop
npm run build                                   # bundle main + renderer
npx electron-builder@26 --mac dmg               # macOS (run on macOS)
npx electron-builder@26 --win nsis              # Windows (needs Wine on non-Windows)
npx electron-builder@26 --linux AppImage deb    # Linux
```

Windows and Linux installers can be cross built from macOS using the [`electronuserland/builder:wine`](https://hub.docker.com/r/electronuserland/builder) Docker image.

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
- Commits use the **human user's git identity** resolved from system git config, never a bot signature.

## Status

`0.2.1`: the full pipeline works end to end. Expect rough edges and breaking changes before `1.0`.
