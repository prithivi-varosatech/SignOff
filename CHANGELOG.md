# Changelog

All notable changes to SignOff are documented here. The project uses a single
fixed version across all `@signoff/*` packages and the desktop app. Format based
on [Keep a Changelog](https://keepachangelog.com/); versioning is pre-1.0 semver
(minor = features, patch = fixes).

## [0.3.0] — 2026-07-04

Feature release focused on the reviewer app and project setup. All changes are
additive and backward-compatible with 0.2.x vaults.

### Added
- **Project Settings modal**: a single place to edit project details, reviewers,
  git remote, appearance, and sync — with admin permissions and a first-time setup
  wizard (Project → Reviewers → Remote). (#56)
- **Per-document-type approvers**: the setup wizard can now assign separate approver
  lists for spec, plan, and ADR documents, not just one shared list. Also fixes a
  latent bug where ADR approvers were never written on vault creation. (#58)
- **Native application menu**: a standard OS menu bar with vault-aware enablement
  (menu items enable and disable based on whether a vault is open). (#59)
- **Feature rename**: rename a feature from the reviewer app (click-to-edit title).
  The rename moves the manifest entry, approval records (with history and preserved
  status), comments, and the active-feature pointer as one crash-safe vault commit,
  using copy-then-delete ordering that never leaves the vault in a corrupt state. (#60)
- **Adjustable content font size**: A−/A+ controls in the document toolbar plus
  ⌘=/⌘−/⌘0 shortcuts, scaling only the document content and persisting across
  sessions. (#60)

### Changed
- **Reviewer app polish**: the Settings button uses a proper gear icon aligned with
  its neighbor, and the sidebar toggle moved from the bottom status bar to the top of
  the content area (document header and empty state). (#60)

### Fixed
- Resolved a batch of full-codebase review findings (#42–#53) via TDD. (#55)
- De-flaked the StatusBar source-control test. (#40)

## [0.2.1] — 2026-07-03

Governance, observability, and release-engineering release. All changes are
additive and backward-compatible with 0.2.0 vaults.

### Added
- **Session audit log**: an append-only, metadata-only trail of gate decisions and
  state-changing MCP calls (who, which feature and repo, allow or block, and when,
  never prompt text or file contents). Stored per writer per day in the vault
  (`audit/*.jsonl`), batch-committed on sync, and viewable in a read-only Audit tab
  in the desktop Inspector. Recorders are fail-open: an audit failure can never
  change a gate outcome or fail a tool call. (#32)
- **Org monitoring and unified report**: `@signoff/report` can now fuse local vault
  data (approvals and the audit log) with Anthropic org data (Claude Code Analytics
  and the Compliance Activity Feed) into one Markdown or CSV report, keyed on actor
  email and date. Adapters run over an injected fetch (no network in tests), gated on
  an `ANTHROPIC_ADMIN_KEY` env var and degrading gracefully to a local-only report
  when it is absent. (#33)
- **In-app installer**: one-click, self-contained Claude Code setup from the desktop
  app. It bundles the MCP server and gate hook as standalone ESM tools and wires
  `.claude/settings.json`, with no npm required. (#31)
- **End-user Operation Guide**: a 13-chapter guide under `docs/guide/`. (#27)
- **Continuous integration and releases**: a CI workflow (typecheck and full test
  suite on every PR and push to main) and a tag-triggered release workflow. The
  release runs a build matrix that produces installers for macOS (Apple Silicon and
  Intel), Windows, and Linux (AppImage and deb), and publishes them to the GitHub
  Release. The publish step is idempotent, so a release can be amended with more
  platforms after the fact, and a manual trigger can attach installers to an existing
  tag. (#34, #35, #39)

### Changed
- **Reviewer app redesign**: reworked Inspector, inline commenting, and sync fixes
  (#29), a wider left sidebar with a review-queue meter, recents switcher, and panel
  toggles (#36), a larger sidebar logo (#30), and folder grouping with per-type
  document icons.

### Fixed
- `bundle:tools` now runs before the desktop main-process tests, so the bundled-tool
  smoke tests pass on a clean checkout instead of only when stale artifacts linger.
- CI configures a git identity so the vault-fixture tests (which commit into real
  vault repos) succeed on fresh runners.
- De-flaked a desktop StatusBar test that raced on a fetched repo name under CI
  load. (#40)

## [0.2.0] — 2026-07-01

A large feature release: the approval model gained policy, risk-scaling, and new
document types, and the platform grew CI enforcement, reporting, and richer vault
metadata. All changes are additive and backward-compatible with 0.1.x vaults.

### Added
- **Claude Code integration** — a plugin + workflow skill and a one-click desktop
  "Connect Claude" flow, so a project can be wired to its vault from the app. (#17)
- **M-of-N approval policy** — `approval_mode` (`unanimous` | `threshold`) with
  `min_approvals`, so a workflow can require *N of M* listed approvers instead of
  everyone. Enforcement-honesty docs describe exactly what the gate guarantees. (#18)
- **GitHub enforcement** — `@signoff/ci` (`signoff-ci`), a required CI check that
  fails a PR unless its feature's gating document is approved in the vault, plus a
  reusable GitHub workflow that clones the vault and runs the check. (#19)
- **Approval-coverage reporting** — `@signoff/report` (`signoff-report`), a CLI that
  emits coverage + status breakdowns over a vault in Markdown or CSV. (#20)
- **Categories & tags** — organize features with a color-coded category and free-form
  tags; filter and group in the desktop sidebar. (#21)
- **Feature tiers** — `light` / `standard` / `heavy` scale the approval ceremony to
  risk: light gates code on the spec, standard/heavy on the plan, and heavy forces
  unanimous approval. (#22)
- **ADR document type** — architecture decision records as a first-class, *approvable
  but non-gating* document type (own workflow, status, and review UI); one per
  feature. The workflow skill records ADRs as decisions are made. (#23)
- **Diagram gating** — an optional per-workflow `require_diagram` setting; a spec/plan
  that needs a diagram (a `mermaid` block or an embedded image) cannot reach
  `approved` until it has one. New vaults require a diagram for the spec by default. (#24)
- **Ticket linking** — link a feature to one external tracker ticket (`id` + optional
  `url`); passed on publish (`ticket_id` / `ticket_url`) or edited in the desktop,
  where it renders as a clickable chip. Only `http(s)` URLs are opened. (#25)

### Changed
- Packaging hardened for publish: `@signoff/vault-core` and `@signoff/mcp-server`
  now ship only `dist/` via a `files` allowlist, with `types`, `prepublishOnly`
  builds, and `publishConfig.access: public`. Internal dependencies are pinned to
  `^0.2.0` (was `*`).
- The desktop app is marked `private` — it is distributed as an installer, not to npm.

### Notes
- Published `@signoff/*` libraries: `vault-core`, `mcp-server`, `superpowers-hook`,
  `ci`, `report`. `@signoff/claude-plugin` and the desktop app are not published to npm.
- The unreleased `0.1.2` working version is folded into this release.

## [0.1.1] — 2026-06-29

### Fixed
- Security & correctness fixes across the vault, gate, and desktop (code-review
  follow-ups from the initial cut).

## [0.1.0] — 2026-06-29

- Initial pre-release: vault-core (git + approval model), MCP server, superpowers
  gate hook, and the Electron desktop review app.

[0.2.0]: https://github.com/adhiraj4ai/signoff/releases/tag/v0.2.0
[0.1.1]: https://github.com/adhiraj4ai/signoff/releases/tag/v0.1.1
[0.1.0]: https://github.com/adhiraj4ai/signoff/releases/tag/v0.1.0
