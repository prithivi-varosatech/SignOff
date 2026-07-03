# SignOff + Superpowers integration

SignOff gates implementation behind human approval of spec/plan documents.
Integration is **opt-in**: with no `signoff` MCP server and no `signoff-gate`
hook in `.claude/settings.json`, your skills behave exactly as before.

## Setup

You have three ways to turn on the gate. All put the vault at `<project>/.signoff`.

### Option A: Desktop "Set up Claude Code" (recommended, no npm)

In the SignOff desktop app, open your project's vault and click **Set up Claude Code**
in the status bar, then **Install**. The app bundles the MCP server and gate hook as
standalone tools, copies them into your SignOff home directory, and writes their
entries into `<project>/.claude/settings.json`. Because the tools ship with the app,
this path needs no npm access. The panel also shows the current state and can remove
the setup again.

### Option B: Claude Code plugin

```bash
claude plugin marketplace add adhiraj4ai/signoff
claude plugin install signoff@signoff --scope project
```

This installs the MCP server, the `signoff-gate` PreToolUse hook, and the SignOff
workflow skill. There is no path configuration; the plugin resolves the vault from
`${CLAUDE_PROJECT_DIR}/.signoff`.

> **Note:** the plugin invokes `@signoff/mcp-server` and `@signoff/superpowers-hook`
> over `npx` at runtime, so for this path those packages must be published to npm.
> Option A avoids that by shipping the tools with the app.

### Option C: Manual

Add the MCP server and hook to `.claude/settings.json` yourself. See
`docs/signoff-settings-example.json`.

## How it works

- **The hook (`signoff-gate`)** is a *local, fail-closed* gate. On every `Write`/`Edit`/
  `MultiEdit`/`NotebookEdit` it checks the active feature's approval status:
  - writes under `docs/superpowers/specs/`, always allowed
  - writes under `docs/superpowers/plans/`, require the spec to be **approved**
  - any other file (code, tests, config), require the plan to be **approved**
  - no active feature published yet, blocked
- **The publish convention** is how Claude tells SignOff which feature is
  active. After brainstorming writes a spec, call
  `publish_document(source_path, feature_name, "spec")`. After writing-plans
  writes a plan, call `publish_document(source_path, feature_name, "plan")`.
  Publishing writes `.signoff/active-feature.json` in your project, which the
  hook reads.

If Claude forgets to publish, the hook still blocks code changes, publishing
smooths the workflow. The hook is a **cooperative** check: it runs on the developer's machine and can be
bypassed (a write through `Bash` such as `echo > foo.ts`, or simply not installing the
hook, is not caught). It is fail-closed where it *does* run, but the **un-bypassable**
gate is server-side, a required CI check that fails a pull
request when the feature's plan isn't approved. See
[GitHub enforcement](github-enforcement.md) to turn it on.

## Known limitation (v1)

The hook gates the structured edit tools. A write performed through `Bash`
(e.g. `echo > foo.ts`) is not gated in v1.
