# Desktop UI polish: settings button, feature rename, content zoom, sidebar toggle

**Date:** 2026-07-04
**Feature:** `desktop-ui-polish`
**Status:** Draft — pending SignOff approval

## Problem

Four UI gaps in the desktop app:

1. The Settings button's icon (Sidebar header) is drawn as a circle with rays
   — it reads as a sun/brightness control, not settings — and its sizing
   classes differ from the neighboring Pull-latest button, so the two can
   misalign.
2. A feature's name is fixed at publish time. Typos or renamed features can't
   be corrected; the sidebar and header show the wrong name forever.
3. Document content has fixed font sizes. Reviewers can't adjust text size
   for readability.
4. The sidebar toggle sits in the bottom status bar; it belongs at the top of
   the content area where panel toggles are conventionally found.

## Design

### 1. Settings button fix

In `Sidebar.tsx`, replace the sun-like SVG with a standard toothed-gear
outline (16-viewBox, `strokeWidth 1.3`, matching the app's icon set) and use
the exact button classes of the neighboring Pull-latest button
(`shrink-0 self-stretch w-9 grid place-items-center rounded-lg border …`) so
both render identically. `title`/`aria-label="Settings"` and the
`onOpenSettings` behavior are unchanged.

### 2. Feature rename (true rename)

New vault-core operation:

```typescript
renameFeature(vaultPath: string, from: string, to: string): Promise<void>
```

Semantics:
- `to` is validated with the existing `validateFeatureName`; throws if `from`
  is not in the manifest or `to` already is.
- Moves the manifest entry `features[from] → features[to]` with all metadata
  (doc paths, category, tags, tier, ticket).
- For each document type with an approval record: renames
  `approvals/<from>.<type>.json → approvals/<to>.<type>.json`, rewrites the
  record's `feature` field, and appends a history entry
  `{ action: "renamed", message: "from <from>" }` (additive action value;
  no existing consumer branches on it).
- Moves comments files (`commentsRelPath`) the same way when present.
- Updates the project's `active-feature.json` pointer if it names `from`.
- Doc files on disk are NOT renamed — the manifest maps feature → path, and
  filenames belong to the project repo. Audit-log entries keep the old name
  (they are a historical log).

Desktop integration:
- Bridge function wraps `renameFeature` in `transact` so the whole rename is
  one vault commit (`feature: rename <from> → <to>`) that syncs over git.
- IPC: `features.rename(vaultPath, from, to)` following the existing
  `features.*` channel pattern.
- UI: the feature title (`<h1>` in the DocumentPane header) becomes
  click-to-edit — pencil affordance on hover, input pre-filled with the raw
  slug, Enter saves, Esc cancels, inline error for invalid or duplicate
  names. After a successful rename the app refreshes and re-selects the
  feature under its new name.
- After a rename, `check_approval(<old-name>)` returns `not_found` — correct;
  the updated active-feature pointer keeps in-flight Claude Code sessions on
  the renamed feature.

```mermaid
flowchart TD
    UI["DocumentPane h1 (click-to-edit)"] --> IPC["features.rename(vaultPath, from, to)"]
    IPC --> BR["bridge: transact(one vault commit)"]
    BR --> RF["vault-core renameFeature"]
    RF --> M["index.json: features[from] → features[to]"]
    RF --> A["approvals/&lt;from&gt;.&lt;type&gt;.json → &lt;to&gt;.&lt;type&gt;.json
    + feature field + 'renamed' history entry"]
    RF --> C["comments files moved"]
    RF --> P["active-feature.json pointer updated"]
```

### 3. Content font size (zoom)

- Zoom factor 0.8–1.6 in 0.1 steps, default 1.0, applied via CSS `zoom` on
  the document content wrapper only — rendered markdown AND the markdown
  editing textarea scale; toolbar, headers, and status bar do not.
  (Electron/Chromium-only app, so `zoom` is safe.)
- Controls: A− / A+ buttons plus a reset-to-100% affordance in the
  DocumentPane toolbar, with `⌘=` (in), `⌘−` (out), `⌘0` (reset) keyboard
  shortcuts while a document is open.
- Persisted app-wide in `localStorage` key `signoff.contentZoom`; one zoom
  level for all documents.

### 4. Sidebar toggle on top

- The left-panel toggle moves to the top-left of the content area:
  - Document open: first element of the DocumentPane header row.
  - Empty state ("Pick a feature to review"): the same button rendered at
    the top-left of the content column.
- Same `PanelIcon` glyph, `title`, `aria-label`, and `aria-pressed`
  semantics as the current status-bar button.
- The status bar loses its left toggle; the right-inspector toggle stays in
  the status bar unchanged.

## Scope

| Area | Change |
|---|---|
| `packages/vault-core` | `renameFeature` + tests (only cross-package change) |
| `apps/desktop` main | bridge `renameFeatureBridge` (transact) + IPC handler |
| `apps/desktop` preload/shared | `features.rename` + types |
| `apps/desktop` renderer | Sidebar gear fix; DocumentPane title edit, zoom controls, toggle; App empty-state toggle; StatusBar left-toggle removal |

Not in scope: renaming doc files on disk; per-document zoom levels; moving
the right-inspector toggle; any change to audit-log history.

## Error handling

- Rename validation failures (bad name, duplicate, missing source) throw
  before any file is touched; the UI shows the message inline and keeps edit
  mode open.
- A mid-rename failure inside `transact` surfaces as an error and the vault
  repo is left to transact's existing conflict/rollback handling — identical
  to every other vault mutation in the app.
- Zoom clamps at bounds; corrupt/absent localStorage value falls back to 1.0.

## Testing

- vault-core (`renameFeature`, real temp vaults): happy path moves manifest +
  approvals + comments; history entry appended and approval status preserved;
  collision and missing-source throw untouched; active-feature pointer
  updated only when it named `from`.
- Renderer: title click-to-edit (save, cancel, inline error); zoom controls
  (step, clamp, persistence, ⌘ shortcuts, applies to content wrapper only);
  sidebar toggle present in header and empty state and absent from StatusBar
  (existing StatusBar tests updated).
- Root typecheck across workspaces.
