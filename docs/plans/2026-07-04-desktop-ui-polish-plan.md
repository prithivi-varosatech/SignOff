# Desktop UI Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the settings gear button, add true feature rename, add content zoom controls, and move the sidebar toggle from the status bar to the top of the content area.

**Architecture:** One new vault-core operation (`renameFeature`) exposed through the existing transact/IPC pattern; everything else is renderer-only. Rename returns the vault-relative paths it changed so the bridge can stage them as one commit.

**Tech Stack:** Electron + React + TypeScript (strict, ESM NodeNext), Vitest + Testing Library.

**Spec:** `docs/specs/2026-07-04-desktop-ui-polish-design.md` (approved in SignOff).

## Global Constraints

- ESM throughout — all relative imports end in `.js`.
- TypeScript strict; run root `npm run typecheck` before each commit — vitest misses type breaks in sibling consumers.
- Vitest everywhere; vault-core and main-process tests use real temp vaults (`SIGNOFF_HOME` for registry isolation); never mock vault-core internals. Renderer tests mock `window.signoff` only.
- Desktop resolves `@signoff/vault-core` from its gitignored `dist/` — after changing vault-core src, run `npm run build` in `packages/vault-core` before running desktop tests.
- Git commits use the human user's git identity — no Claude/Anthropic signatures, no Co-Authored-By.
- Never commit `dist/` or `docs/superpowers/`.
- Do not delegate to further subagents; implement directly.
- Known env issue: `npm test` / `bundle:tools` wrappers fail under Node 26 (pre-existing). Run suites directly: `npx vitest run --config vitest.node.config.ts …` / `--config vitest.config.ts …` from `apps/desktop/`, and `npx vitest run …` from `packages/vault-core/`.

---

### Task 1: vault-core `renameFeature`

**Files:**
- Create: `packages/vault-core/src/rename.ts`
- Modify: `packages/vault-core/src/index.ts` (add `export * from "./rename.js";` alongside the existing exports)
- Test: `packages/vault-core/tests/rename.test.ts`

**Interfaces:**
- Consumes: `readManifest`/`writeManifest`/`manifestRelPath` (`manifest.js`), `validateFeatureName` (`feature.js`), `readApproval`/`writeApproval`/`approvalFilePath` (`approval.js`), `commentsRelPath` (`comments.js`), `readActiveFeature`/`writeActiveFeature` (`activeFeature.js`), `projectRootOf` (`manifest.js`), `DocumentType`.
- Produces (Task 2 relies on this exact signature):
  ```typescript
  renameFeature(vaultPath: string, from: string, to: string, by: string): Promise<string[]>
  // returns vault-relative paths changed (index.json, old+new approval/comment
  // paths, active-feature.json when updated); returns [] when from === to.
  ```

- [ ] **Step 1: Write the failing tests**

Create `packages/vault-core/tests/rename.test.ts`. Follow the conventions of the existing `packages/vault-core/tests/approval.test.ts` for temp-vault setup (mkdtemp + `VaultManager.create`) — read that file first and reuse its helpers/style. Cover exactly these behaviors:

```typescript
import { describe, it, expect, beforeEach } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  VaultManager, renameFeature, readManifest, writeManifest,
  readApproval, writeApproval, readActiveFeature, writeActiveFeature,
  commentsRelPath,
} from "../src/index.js";

let vaultPath: string;
let projectRoot: string;

beforeEach(async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "signoff-rename-"));
  process.env.SIGNOFF_HOME = path.join(dir, "home");
  projectRoot = path.join(dir, "project");
  vaultPath = path.join(projectRoot, ".signoff");
  await fs.mkdir(projectRoot, { recursive: true });
  await VaultManager.create(vaultPath, "p");
  // seed a feature with a spec approval and a comments file
  const m = await readManifest(vaultPath);
  m.features["old-name"] = { spec: "docs/specs/old-name-design.md", tags: ["x"] };
  await writeManifest(vaultPath, m);
  await writeApproval(vaultPath, {
    document: "docs/specs/old-name-design.md", feature: "old-name", type: "spec",
    workflow: "spec", status: "approved",
    reviewers: { "r@o.c": { status: "approved", at: "2026-07-04T00:00:00Z", content_hash: "h1" } },
    history: [{ action: "approved", by: "r@o.c", at: "2026-07-04T00:00:00Z", message: null, content_hash: "h1" }],
  });
  await fs.mkdir(path.join(vaultPath, "comments"), { recursive: true });
  await fs.writeFile(path.join(vaultPath, commentsRelPath("old-name", "spec")),
    JSON.stringify({ version: 1, threads: [] }));
});

describe("renameFeature", () => {
  it("moves manifest entry with all metadata", async () => {
    await renameFeature(vaultPath, "old-name", "new-name", "me@o.c");
    const m = await readManifest(vaultPath);
    expect(m.features["old-name"]).toBeUndefined();
    expect(m.features["new-name"]).toEqual({ spec: "docs/specs/old-name-design.md", tags: ["x"] });
  });

  it("moves the approval record, preserving status and appending a renamed history entry", async () => {
    await renameFeature(vaultPath, "old-name", "new-name", "me@o.c");
    expect(await readApproval(vaultPath, "old-name", "spec")).toBeNull();
    const rec = await readApproval(vaultPath, "new-name", "spec");
    expect(rec?.feature).toBe("new-name");
    expect(rec?.status).toBe("approved");
    const last = rec!.history[rec!.history.length - 1];
    expect(last.action).toBe("renamed");
    expect(last.by).toBe("me@o.c");
    expect(last.message).toBe("from old-name");
  });

  it("moves comments files", async () => {
    await renameFeature(vaultPath, "old-name", "new-name", "me@o.c");
    await expect(fs.access(path.join(vaultPath, commentsRelPath("old-name", "spec")))).rejects.toThrow();
    await expect(fs.access(path.join(vaultPath, commentsRelPath("new-name", "spec")))).resolves.toBeUndefined();
  });

  it("updates the active-feature pointer only when it names `from`", async () => {
    await writeActiveFeature(projectRoot, { feature: "old-name", vaultPath });
    await renameFeature(vaultPath, "old-name", "new-name", "me@o.c");
    expect((await readActiveFeature(projectRoot))?.feature).toBe("new-name");
    // pointer naming another feature is untouched
    await writeActiveFeature(projectRoot, { feature: "unrelated", vaultPath });
    const m = await readManifest(vaultPath);
    m.features["a"] = {}; await writeManifest(vaultPath, m);
    await renameFeature(vaultPath, "a", "b", "me@o.c");
    expect((await readActiveFeature(projectRoot))?.feature).toBe("unrelated");
  });

  it("returns the vault-relative changed paths", async () => {
    const changed = await renameFeature(vaultPath, "old-name", "new-name", "me@o.c");
    expect(changed).toContain("index.json");
    expect(changed).toContain(path.posix.join("approvals", "old-name.spec.json"));
    expect(changed).toContain(path.posix.join("approvals", "new-name.spec.json"));
    expect(changed).toContain(commentsRelPath("old-name", "spec"));
    expect(changed).toContain(commentsRelPath("new-name", "spec"));
  });

  it("throws untouched on missing source, existing target, invalid name; no-ops on same name", async () => {
    await expect(renameFeature(vaultPath, "nope", "x", "me@o.c")).rejects.toThrow(/not found/);
    const m = await readManifest(vaultPath);
    m.features["taken"] = {}; await writeManifest(vaultPath, m);
    await expect(renameFeature(vaultPath, "old-name", "taken", "me@o.c")).rejects.toThrow(/already exists/);
    await expect(renameFeature(vaultPath, "old-name", "bad/name", "me@o.c")).rejects.toThrow(/path separators/);
    expect(await renameFeature(vaultPath, "old-name", "old-name", "me@o.c")).toEqual([]);
    // failed attempts left everything in place
    expect((await readManifest(vaultPath)).features["old-name"]).toBeDefined();
    expect(await readApproval(vaultPath, "old-name", "spec")).not.toBeNull();
  });
});
```

Adjust the seeded `ApprovalRecord`/history-entry literals to the actual exported types (read `packages/vault-core/src/types.ts`) — field names above match observed on-disk records; if a field like `content_hash` is non-nullable in the type, carry the previous entry's hash into the `renamed` entry instead of null.

- [ ] **Step 2: Run tests to verify they fail**

Run (from `packages/vault-core/`): `npx vitest run tests/rename.test.ts`
Expected: FAIL — `renameFeature` is not exported.

- [ ] **Step 3: Implement `rename.ts`**

```typescript
import { promises as fs } from "node:fs";
import path from "node:path";
import type { DocumentType } from "./types.js";
import { readManifest, writeManifest, manifestRelPath, projectRootOf } from "./manifest.js";
import { validateFeatureName } from "./feature.js";
import { readApproval, writeApproval, approvalFilePath } from "./approval.js";
import { commentsRelPath } from "./comments.js";
import { readActiveFeature, writeActiveFeature } from "./activeFeature.js";

const DOC_TYPES: DocumentType[] = ["spec", "plan", "adr"];

/**
 * Rename a feature everywhere it is an identity key: manifest entry,
 * approval records (with a "renamed" history entry), comments files, and the
 * project's active-feature pointer. Doc files on disk are NOT renamed — the
 * manifest maps feature → path. Returns the vault-relative paths changed so
 * the caller can stage them as one commit. Validation failures throw before
 * any file is touched.
 */
export async function renameFeature(
  vaultPath: string,
  from: string,
  to: string,
  by: string
): Promise<string[]> {
  validateFeatureName(from);
  validateFeatureName(to);
  if (from === to) return [];
  const manifest = await readManifest(vaultPath);
  if (!manifest.features[from]) throw new Error(`feature "${from}" not found`);
  if (manifest.features[to]) throw new Error(`feature "${to}" already exists`);

  const changed: string[] = [];
  const at = new Date().toISOString();

  for (const type of DOC_TYPES) {
    const record = await readApproval(vaultPath, from, type);
    if (record) {
      const prevHash = record.history[record.history.length - 1]?.content_hash ?? null;
      const renamed = {
        ...record,
        feature: to,
        history: [...record.history, { action: "renamed", by, at, message: `from ${from}`, content_hash: prevHash }],
      };
      await writeApproval(vaultPath, renamed); // writes to the `to` path (path derives from record.feature)
      await fs.rm(approvalFilePath(vaultPath, from, type));
      changed.push(path.posix.join("approvals", `${from}.${type}.json`));
      changed.push(path.posix.join("approvals", `${to}.${type}.json`));
    }
    const oldComments = path.join(vaultPath, commentsRelPath(from, type));
    try {
      await fs.rename(oldComments, path.join(vaultPath, commentsRelPath(to, type)));
      changed.push(commentsRelPath(from, type), commentsRelPath(to, type));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
  }

  manifest.features[to] = manifest.features[from];
  delete manifest.features[from];
  await writeManifest(vaultPath, manifest);
  changed.push(manifestRelPath);

  const pointer = await readActiveFeature(projectRootOf(vaultPath)).catch(() => null);
  if (pointer?.feature === from) {
    await writeActiveFeature(projectRootOf(vaultPath), { ...pointer, feature: to });
    changed.push("active-feature.json");
  }
  return changed;
}
```

Match the `renamed` history-entry shape to the real `HistoryEntry`/`ApprovalRecord` types in `types.ts` (the `action` field is a string union in some codebases — if it is a closed union, widen it with `"renamed"` in `types.ts` as part of this task). If `writeApproval` does not derive its path from `record.feature`, write the new file explicitly with `approvalFilePath(vaultPath, to, type)`.

Add to `packages/vault-core/src/index.ts`: `export * from "./rename.js";`

- [ ] **Step 4: Run tests to verify they pass**

Run (from `packages/vault-core/`): `npx vitest run tests/rename.test.ts` → PASS, then the full suite `npx vitest run` → all green.

- [ ] **Step 5: Rebuild dist and commit**

```bash
cd packages/vault-core && npm run build
git add packages/vault-core/src/rename.ts packages/vault-core/src/index.ts packages/vault-core/tests/rename.test.ts
# plus types.ts if the action union was widened
git commit -m "feat(vault-core): renameFeature — manifest, approvals, comments, active pointer"
```

---

### Task 2: rename over IPC (bridge + preload + types)

**Files:**
- Modify: `apps/desktop/src/main/vault-bridge.ts` (new `renameFeatureBridge`, import `renameFeature`)
- Modify: `apps/desktop/src/main/index.ts` (register `feature:rename` handler next to `feature:set-category`)
- Modify: `apps/desktop/src/preload/index.ts` (`features.rename`)
- Modify: `apps/desktop/src/shared/ipc-types.ts` (channel union + `SignoffAPI.features.rename`)
- Test: `apps/desktop/tests/main/rename.test.ts`

**Interfaces:**
- Consumes from Task 1: `renameFeature(vaultPath, from, to, by): Promise<string[]>` from `@signoff/vault-core`.
- Produces (Task 6 relies on these):
  ```typescript
  // shared/ipc-types.ts — in SignoffAPI.features:
  rename(vaultPath: string, from: string, to: string): Promise<ReviewResult>
  // channel: 'feature:rename'
  ```

- [ ] **Step 1: Write the failing test**

Create `apps/desktop/tests/main/rename.test.ts`, following `apps/desktop/tests/main/create-admin.test.ts` conventions (mkdtemp, `SIGNOFF_HOME`, real vault via `createVault`):

```typescript
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import simpleGit from "simple-git";
import { readManifest, writeManifest } from "@signoff/vault-core";
import { createVault, renameFeatureBridge } from "../../src/main/vault-bridge.js";

describe("renameFeatureBridge", () => {
  let projectRoot: string;
  beforeEach(async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "signoff-renb-"));
    process.env.SIGNOFF_HOME = path.join(dir, "home");
    projectRoot = path.join(dir, "project");
    await fs.mkdir(projectRoot, { recursive: true });
  });
  afterEach(() => { delete process.env.SIGNOFF_HOME; });

  it("renames in the manifest and commits the change to the vault repo", async () => {
    const v = await createVault(projectRoot, "p");
    await simpleGit(v.path).addConfig("user.email", "me@o.c").addConfig("user.name", "Me");
    const m = await readManifest(v.path);
    m.features["old-name"] = {};
    await writeManifest(v.path, m);
    const res = await renameFeatureBridge(v.path, "old-name", "new-name");
    expect(res.conflict ?? false).toBe(false);
    const after = await readManifest(v.path);
    expect(after.features["new-name"]).toBeDefined();
    expect(after.features["old-name"]).toBeUndefined();
    const log = await simpleGit(v.path).log({ maxCount: 1 });
    expect(log.latest?.message).toContain("rename old-name");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run (from `apps/desktop/`): `npx vitest run --config vitest.node.config.ts tests/main/rename.test.ts`
Expected: FAIL — `renameFeatureBridge` is not exported.

- [ ] **Step 3: Implement bridge + handler + preload + type**

`vault-bridge.ts` (near `setFeatureCategoryBridge`; add `renameFeature` to the vault-core import list):

```typescript
export async function renameFeatureBridge(
  vaultPath: string,
  from: string,
  to: string
): Promise<ReviewResult> {
  const { email } = await resolveVaultAuthor(vaultPath)
  return transact(vaultPath, async () => ({
    files: await renameFeature(vaultPath, from, to, email),
    message: `feature: rename ${from} → ${to}`,
  }))
}
```

`main/index.ts` (next to the `feature:set-category` handler; import `renameFeatureBridge`):

```typescript
ipcMain.handle('feature:rename', (_e, { vaultPath, from, to }) =>
  renameFeatureBridge(vaultPath, from, to)
)
```

`preload/index.ts` in `features`:

```typescript
rename: (vaultPath, from, to) => ipcRenderer.invoke('feature:rename', { vaultPath, from, to }),
```

`shared/ipc-types.ts`: add `'feature:rename'` to the channel union (the line listing `'feature:set-category' | …`) and to `SignoffAPI.features`:

```typescript
rename(vaultPath: string, from: string, to: string): Promise<ReviewResult>
```

- [ ] **Step 4: Run tests + typecheck**

From `apps/desktop/`: `npx vitest run --config vitest.node.config.ts tests/main/rename.test.ts` → PASS.
From repo root: `npm run typecheck` → clean.
Note: if the renderer test setup file mocks `window.signoff` from a shared factory (check `apps/desktop/tests/` setup files for where `features.*` mocks are declared), add a `rename` mock there so later tasks' tests can use it.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/main/vault-bridge.ts apps/desktop/src/main/index.ts apps/desktop/src/preload/index.ts apps/desktop/src/shared/ipc-types.ts apps/desktop/tests/main/rename.test.ts
git commit -m "feat(desktop): feature:rename IPC — transact-wrapped vault-core renameFeature"
```

---

### Task 3: Settings gear icon + alignment

**Files:**
- Modify: `apps/desktop/src/renderer/src/components/Sidebar.tsx:394-405`
- Test: extend the existing Sidebar renderer test file under `apps/desktop/tests/renderer/` (find it with `ls apps/desktop/tests/renderer/`; if none exists, create `apps/desktop/tests/renderer/Sidebar.settings.test.tsx` using `SetupWizard.test.tsx` as the setup reference)

**Interfaces:** none — self-contained UI fix. `title`/`aria-label="Settings"` and `onOpenSettings` behavior unchanged.

- [ ] **Step 1: Write the failing test**

```tsx
it('renders the settings gear button aligned like Pull latest and opens settings', () => {
  const onOpenSettings = vi.fn()
  render(<Sidebar {...requiredProps} onOpenSettings={onOpenSettings} />)
  const settings = screen.getByRole('button', { name: 'Settings' })
  const pull = screen.getByRole('button', { name: 'Pull latest' })
  // identical sizing classes as the neighboring button
  expect(settings.className).toContain('shrink-0 self-stretch w-9')
  expect(settings.className).not.toContain('h-full')
  expect(pull.className).toContain('shrink-0 self-stretch w-9')
  // gear glyph, not the old sun (the old icon had rays drawn as 8 line segments in one path)
  expect(settings.querySelector('svg path[d*="M8 1v2"]')).toBeNull()
  fireEvent.click(settings)
  expect(onOpenSettings).toHaveBeenCalled()
})
```

Build `requiredProps` from Sidebar's actual `Props` interface (read the top of `Sidebar.tsx`); mock `window.signoff` calls the component makes on mount the way the existing renderer tests do.

- [ ] **Step 2: Run test to verify it fails**

From `apps/desktop/`: `npx vitest run --config vitest.config.ts tests/renderer/<sidebar test file>` — FAIL on the `h-full` / gear-glyph assertions.

- [ ] **Step 3: Replace the icon and normalize the button**

Replace the settings `<button>` block (Sidebar.tsx:395-405) with:

```tsx
<button
  onClick={() => onOpenSettings?.()}
  title="Settings"
  aria-label="Settings"
  className="shrink-0 self-stretch w-9 grid place-items-center rounded-lg border border-railfg/[0.08] bg-railfg/[0.04] text-railfg/45 hover:text-railfg hover:bg-railfg/[0.07] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris/40"
>
  {/* Toothed gear: outer cog path + hub circle, consistent with the 1.3-stroke icon set */}
  <svg viewBox="0 0 16 16" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.3">
    <path
      d="M6.6 1.9a1.4 1.4 0 0 1 2.8 0l.1.6a5.6 5.6 0 0 1 1.2.7l.6-.2a1.4 1.4 0 0 1 1.4 2.4l-.5.4a5.6 5.6 0 0 1 0 1.4l.5.4a1.4 1.4 0 0 1-1.4 2.4l-.6-.2a5.6 5.6 0 0 1-1.2.7l-.1.6a1.4 1.4 0 0 1-2.8 0l-.1-.6a5.6 5.6 0 0 1-1.2-.7l-.6.2a1.4 1.4 0 0 1-1.4-2.4l.5-.4a5.6 5.6 0 0 1 0-1.4l-.5-.4a1.4 1.4 0 0 1 1.4-2.4l.6.2a5.6 5.6 0 0 1 1.2-.7z"
      transform="translate(1 1) scale(0.875)"
      strokeLinejoin="round"
    />
    <circle cx="8" cy="8" r="2" />
  </svg>
</button>
```

- [ ] **Step 4: Run tests to verify pass**

From `apps/desktop/`: `npx vitest run --config vitest.config.ts tests/renderer/<sidebar test file>` → PASS (whole file, not just the new test).

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/renderer/src/components/Sidebar.tsx apps/desktop/tests/renderer/<sidebar test file>
git commit -m "fix(desktop): settings button — proper gear glyph, align with pull-latest"
```

---

### Task 4: Sidebar toggle to top of content area

**Files:**
- Create: `apps/desktop/src/renderer/src/components/PanelIcon.tsx` (extracted from StatusBar)
- Modify: `apps/desktop/src/renderer/src/components/StatusBar.tsx` (remove left toggle + its props; import PanelIcon for the right toggle)
- Modify: `apps/desktop/src/renderer/src/components/DocumentPane.tsx:444-448` (toggle as first header element)
- Modify: `apps/desktop/src/renderer/src/App.tsx:288-381` (thread `leftOpen`/`onToggleLeft` to the content area; empty-state toggle; drop StatusBar left props)
- Test: `apps/desktop/tests/StatusBar.test.tsx` or wherever the existing StatusBar tests live (find with `grep -rl StatusBar apps/desktop/tests`), plus the DocumentPane renderer test file

**Interfaces:**
- Produces: `PanelIcon({ side, filled })` exported from `components/PanelIcon.tsx` (code identical to the current `PanelIcon` in StatusBar.tsx:284-303).
- DocumentPane gains optional props `sidebarOpen?: boolean; onToggleSidebar?: () => void` (optional so existing tests/usages compile unchanged).
- StatusBar props LOSE `leftOpen` and `onToggleLeft` (breaking — update App and StatusBar tests in this task).

- [ ] **Step 1: Write the failing tests**

StatusBar test file — update: any existing assertions on the left toggle (`Hide sidebar`/`Show sidebar`) are removed and replaced by:

```tsx
it('has no sidebar toggle; inspector toggle remains', () => {
  render(<StatusBar {...props} rightOpen onToggleRight={vi.fn()} />)
  expect(screen.queryByRole('button', { name: /sidebar/i })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: /inspector/i })).toBeInTheDocument()
})
```

DocumentPane test file — add:

```tsx
it('renders the sidebar toggle first in the header and calls onToggleSidebar', () => {
  const onToggle = vi.fn()
  render(<DocumentPane {...paneProps} sidebarOpen onToggleSidebar={onToggle} />)
  const btn = screen.getByRole('button', { name: 'Hide sidebar' })
  expect(btn).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(btn)
  expect(onToggle).toHaveBeenCalled()
})
```

Build `paneProps` from DocumentPane's actual props (read its interface; mock `window.signoff` as the existing DocumentPane tests do — reuse their setup).

- [ ] **Step 2: Run to verify failures**

From `apps/desktop/`: `npx vitest run --config vitest.config.ts <both test files>` — StatusBar type/assertion failures + DocumentPane "Unable to find … Hide sidebar".

- [ ] **Step 3: Implement**

1. Create `components/PanelIcon.tsx`: move the `PanelIcon` function verbatim from StatusBar.tsx:284-303, `export function PanelIcon…`.
2. StatusBar.tsx: delete the left-toggle button block (lines 129-139) and its `<Sep />`, delete `leftOpen`/`onToggleLeft` from Props and destructuring, delete the local `PanelIcon` and `import { PanelIcon } from './PanelIcon'` for the right toggle.
3. DocumentPane.tsx: add to props `sidebarOpen?: boolean; onToggleSidebar?: () => void`; render before the `<h1>` (inside the `flex items-center gap-3.5 min-w-0` div):

```tsx
{onToggleSidebar && (
  <button
    onClick={onToggleSidebar}
    title={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
    aria-label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
    aria-pressed={sidebarOpen}
    className="shrink-0 grid place-items-center w-7 h-7 rounded-md text-muted hover:text-iris-ink hover:bg-iris-soft transition motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris/40"
  >
    <PanelIcon side="left" filled={!!sidebarOpen} />
  </button>
)}
```

4. App.tsx: pass `sidebarOpen={leftOpen}` and `onToggleSidebar={() => setLeftOpen((o) => !o)}` through `SelectedDocument` to DocumentPane (read how `SelectedDocument` forwards props — add the two props along the same path). In the empty state (App.tsx:307-318), wrap the placeholder in a relative container and add the same button at top-left:

```tsx
<div className="relative flex-1 grid place-items-center px-8">
  <button
    onClick={() => setLeftOpen((o) => !o)}
    title={leftOpen ? 'Hide sidebar' : 'Show sidebar'}
    aria-label={leftOpen ? 'Hide sidebar' : 'Show sidebar'}
    aria-pressed={leftOpen}
    className="absolute top-2 left-2 grid place-items-center w-7 h-7 rounded-md text-muted hover:text-iris-ink hover:bg-iris-soft transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris/40"
  >
    <PanelIcon side="left" filled={leftOpen} />
  </button>
  {/* existing centered placeholder unchanged */}
</div>
```

Remove `leftOpen`/`onToggleLeft` from the `<StatusBar …>` call (App.tsx:377-379).

- [ ] **Step 4: Run tests + typecheck**

From `apps/desktop/`: `npx vitest run --config vitest.config.ts` (full renderer suite — StatusBar, DocumentPane, and anything else touching these props) → PASS.
From repo root: `npm run typecheck` → clean.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/renderer/src/components/PanelIcon.tsx apps/desktop/src/renderer/src/components/StatusBar.tsx apps/desktop/src/renderer/src/components/DocumentPane.tsx apps/desktop/src/renderer/src/App.tsx apps/desktop/tests/renderer/
git commit -m "feat(desktop): move sidebar toggle to top of content area"
```

---

### Task 5: Content zoom

**Files:**
- Create: `apps/desktop/src/renderer/src/hooks/useContentZoom.ts`
- Modify: `apps/desktop/src/renderer/src/components/DocumentPane.tsx` (toolbar controls + zoom wrapper)
- Test: `apps/desktop/tests/renderer/useContentZoom.test.ts` + DocumentPane test additions

**Interfaces:**
- Produces:
  ```typescript
  useContentZoom(): { zoom: number; zoomIn(): void; zoomOut(): void; reset(): void }
  // zoom ∈ [0.8, 1.6], step 0.1, default 1.0, persisted in localStorage 'signoff.contentZoom';
  // installs ⌘/Ctrl+= (in), ⌘/Ctrl+− (out), ⌘/Ctrl+0 (reset) while mounted.
  ```

- [ ] **Step 1: Write the failing hook tests**

```typescript
import { describe, it, expect, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useContentZoom } from '@renderer/hooks/useContentZoom'

beforeEach(() => localStorage.clear())

describe('useContentZoom', () => {
  it('defaults to 1.0 and steps by 0.1 within [0.8, 1.6]', () => {
    const { result } = renderHook(() => useContentZoom())
    expect(result.current.zoom).toBe(1)
    act(() => result.current.zoomIn())
    expect(result.current.zoom).toBeCloseTo(1.1)
    for (let i = 0; i < 10; i++) act(() => result.current.zoomIn())
    expect(result.current.zoom).toBeCloseTo(1.6) // clamped
    for (let i = 0; i < 20; i++) act(() => result.current.zoomOut())
    expect(result.current.zoom).toBeCloseTo(0.8) // clamped
    act(() => result.current.reset())
    expect(result.current.zoom).toBe(1)
  })

  it('persists to localStorage and survives remount; corrupt value falls back to 1.0', () => {
    const { result, unmount } = renderHook(() => useContentZoom())
    act(() => result.current.zoomIn())
    unmount()
    expect(renderHook(() => useContentZoom()).result.current.zoom).toBeCloseTo(1.1)
    localStorage.setItem('signoff.contentZoom', 'garbage')
    expect(renderHook(() => useContentZoom()).result.current.zoom).toBe(1)
  })

  it('responds to ⌘= / ⌘− / ⌘0', () => {
    const { result } = renderHook(() => useContentZoom())
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: '=', metaKey: true })) })
    expect(result.current.zoom).toBeCloseTo(1.1)
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: '-', metaKey: true })) })
    expect(result.current.zoom).toBe(1)
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: '=', metaKey: true })) })
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: '0', metaKey: true })) })
    expect(result.current.zoom).toBe(1)
  })
})
```

- [ ] **Step 2: Run to verify failure**

From `apps/desktop/`: `npx vitest run --config vitest.config.ts tests/renderer/useContentZoom.test.ts` — FAIL (module not found).

- [ ] **Step 3: Implement the hook**

```typescript
import { useCallback, useEffect, useState } from 'react'

const KEY = 'signoff.contentZoom'
const MIN = 0.8
const MAX = 1.6
const STEP = 0.1

function readStored(): number {
  const v = Number(localStorage.getItem(KEY))
  return Number.isFinite(v) && v >= MIN && v <= MAX ? v : 1
}

const clamp = (v: number): number => Math.min(MAX, Math.max(MIN, Math.round(v * 10) / 10))

/** Document-content zoom: [0.8, 1.6] in 0.1 steps, persisted app-wide.
 *  Installs ⌘/Ctrl += / − / 0 shortcuts while mounted. */
export function useContentZoom(): { zoom: number; zoomIn: () => void; zoomOut: () => void; reset: () => void } {
  const [zoom, setZoom] = useState(readStored)

  const update = useCallback((next: (z: number) => number) => {
    setZoom((z) => {
      const v = clamp(next(z))
      localStorage.setItem(KEY, String(v))
      return v
    })
  }, [])

  const zoomIn = useCallback(() => update((z) => z + STEP), [update])
  const zoomOut = useCallback(() => update((z) => z - STEP), [update])
  const reset = useCallback(() => update(() => 1), [update])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.metaKey || e.ctrlKey)) return
      if (e.key === '=' || e.key === '+') { e.preventDefault(); zoomIn() }
      else if (e.key === '-') { e.preventDefault(); zoomOut() }
      else if (e.key === '0') { e.preventDefault(); reset() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [zoomIn, zoomOut, reset])

  return { zoom, zoomIn, zoomOut, reset }
}
```

- [ ] **Step 4: Wire into DocumentPane**

In `DocumentPane.tsx`: `const { zoom, zoomIn, zoomOut, reset } = useContentZoom()`.

Toolbar (next to the Copy-markdown button, before the view-mode segmented control):

```tsx
{formatBtn('Decrease font size', <span className="text-[11px] font-semibold">A−</span>, zoomOut)}
{formatBtn('Increase font size', <span className="text-[13px] font-semibold">A+</span>, zoomIn)}
{zoom !== 1 && formatBtn('Reset font size', <span className="text-[11px]">{Math.round(zoom * 100)}%</span>, reset)}
```

Content: wrap ALL the view containers (the `{view === 'read' && …}`, split, and edit blocks — they are siblings after `</header>`) in one wrapper so both rendered markdown and the editing textarea scale:

```tsx
<div className="flex-1 flex flex-col min-h-0 overflow-hidden" style={{ zoom }}>
  {/* existing view === 'read' / 'split' / 'edit' blocks, unchanged */}
</div>
```

DocumentPane test additions:

```tsx
it('zoom controls change the content wrapper zoom and persist', () => {
  render(<DocumentPane {...paneProps} />)
  fireEvent.click(screen.getByRole('button', { name: 'Increase font size' }))
  expect(localStorage.getItem('signoff.contentZoom')).toBe('1.1')
  fireEvent.click(screen.getByRole('button', { name: 'Reset font size' }))
  expect(localStorage.getItem('signoff.contentZoom')).toBe('1')
})
```

- [ ] **Step 5: Run tests + typecheck, commit**

From `apps/desktop/`: `npx vitest run --config vitest.config.ts tests/renderer/useContentZoom.test.ts <DocumentPane test file>` → PASS. Root `npm run typecheck` → clean.

```bash
git add apps/desktop/src/renderer/src/hooks/useContentZoom.ts apps/desktop/src/renderer/src/components/DocumentPane.tsx apps/desktop/tests/renderer/
git commit -m "feat(desktop): content font-size zoom — toolbar A−/A+ + ⌘ shortcuts, persisted"
```

---

### Task 6: Feature rename UI

**Files:**
- Modify: `apps/desktop/src/renderer/src/components/DocumentPane.tsx:444-448` (h1 → click-to-edit)
- Modify: `apps/desktop/src/renderer/src/App.tsx` (implement and thread `onRename`)
- Test: DocumentPane renderer test file

**Interfaces:**
- Consumes from Task 2: `window.signoff.features.rename(vaultPath, from, to): Promise<ReviewResult>`.
- DocumentPane gains optional prop:
  ```typescript
  onRename?: (to: string) => Promise<string | null>  // resolves null on success, error message on failure
  ```

- [ ] **Step 1: Write the failing tests**

```tsx
describe('feature rename', () => {
  it('saves on Enter via onRename and exits edit mode', async () => {
    const onRename = vi.fn().mockResolvedValue(null)
    render(<DocumentPane {...paneProps} feature="old-name" onRename={onRename} />)
    fireEvent.click(screen.getByRole('button', { name: 'Rename feature' }))
    const input = screen.getByRole('textbox', { name: 'Feature name' })
    expect(input).toHaveValue('old-name') // raw slug, not humanized
    fireEvent.change(input, { target: { value: 'new-name' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(onRename).toHaveBeenCalledWith('new-name'))
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Feature name' })).not.toBeInTheDocument())
  })

  it('shows the error inline and stays in edit mode on failure', async () => {
    const onRename = vi.fn().mockResolvedValue('feature "new-name" already exists')
    render(<DocumentPane {...paneProps} feature="old-name" onRename={onRename} />)
    fireEvent.click(screen.getByRole('button', { name: 'Rename feature' }))
    const input = screen.getByRole('textbox', { name: 'Feature name' })
    fireEvent.change(input, { target: { value: 'new-name' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/already exists/))
    expect(screen.getByRole('textbox', { name: 'Feature name' })).toBeInTheDocument()
  })

  it('Escape cancels without calling onRename', () => {
    const onRename = vi.fn()
    render(<DocumentPane {...paneProps} feature="old-name" onRename={onRename} />)
    fireEvent.click(screen.getByRole('button', { name: 'Rename feature' }))
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Feature name' }), { key: 'Escape' })
    expect(onRename).not.toHaveBeenCalled()
    expect(screen.queryByRole('textbox', { name: 'Feature name' })).not.toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run to verify failure**

From `apps/desktop/`: FAIL — no 'Rename feature' button.

- [ ] **Step 3: Implement the click-to-edit title**

In DocumentPane, add state and replace the `<h1>` block (444-448):

```tsx
const [editingName, setEditingName] = useState(false)
const [nameDraft, setNameDraft] = useState(feature)
const [nameError, setNameError] = useState<string | null>(null)
const [renaming, setRenaming] = useState(false)

async function submitRename(): Promise<void> {
  const to = nameDraft.trim()
  if (!to || to === feature) { setEditingName(false); setNameError(null); return }
  setRenaming(true)
  const err = await onRename?.(to) ?? null
  setRenaming(false)
  if (err) { setNameError(err) } else { setEditingName(false); setNameError(null) }
}
```

```tsx
{editingName ? (
  <span className="flex items-center gap-2 min-w-0">
    <input
      aria-label="Feature name"
      value={nameDraft}
      autoFocus
      disabled={renaming}
      onChange={(e) => setNameDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') void submitRename()
        if (e.key === 'Escape') { setEditingName(false); setNameError(null) }
      }}
      className="text-[13.5px] font-semibold text-fg bg-app border border-border rounded-md px-2 py-0.5 w-56 focus:outline-none focus:ring-1 focus:ring-iris"
    />
    {nameError && <span role="alert" className="text-[11.5px] text-stop truncate max-w-[220px]" title={nameError}>{nameError}</span>}
  </span>
) : (
  <span className="group flex items-center gap-1.5 min-w-0">
    <h1 className="text-[13.5px] font-semibold text-fg truncate" title={humanizeFeature(feature)}>
      {humanizeFeature(feature)}
    </h1>
    {onRename && (
      <button
        onClick={() => { setNameDraft(feature); setNameError(null); setEditingName(true) }}
        title="Rename feature"
        aria-label="Rename feature"
        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 grid place-items-center w-6 h-6 rounded-md text-muted hover:text-iris-ink hover:bg-iris-soft transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris/40"
      >
        <svg viewBox="0 0 16 16" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.3">
          <path d="M9.5 3.5l3 3L5 14l-3.5.5L2 11l7.5-7.5z" strokeLinejoin="round" />
          <path d="M8.5 4.5l3 3" />
        </svg>
      </button>
    )}
  </span>
)}
```

App.tsx — implement `onRename` where `SelectedDocument`/DocumentPane props originate (same threading path as Task 4's toggle props). Read how `active` selection state is set (App.tsx ~281 and the `onSelectFeature` handler) and reuse that setter:

```tsx
onRename={async (to) => {
  try {
    const res = await window.signoff.features.rename(state.vaultPath, active.feature, to)
    if (res.conflict) return res.reason ?? 'sync conflict — resync and retry'
    onSelectFeature(/* same shape onSelectFeature already receives, with feature: to, keeping active.type */)
    refresh()
    return null
  } catch (e) {
    return e instanceof Error ? e.message : String(e)
  }
}}
```

(The `onSelectFeature` call above must match its real signature — read it in App.tsx; the requirement is: after success the app re-selects the feature under its new name and refreshes the feature list.)

- [ ] **Step 4: Run tests + typecheck**

From `apps/desktop/`: full renderer suite `npx vitest run --config vitest.config.ts` → PASS. Root `npm run typecheck` → clean.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/renderer/src/components/DocumentPane.tsx apps/desktop/src/renderer/src/App.tsx apps/desktop/tests/renderer/
git commit -m "feat(desktop): click-to-edit feature rename in document header"
```

---

## Verification (after all tasks)

- [ ] vault-core: `npx vitest run` (from `packages/vault-core/`) — all green; `npm run build` rebuilds dist cleanly.
- [ ] Desktop: `npx vitest run --config vitest.node.config.ts` and `npx vitest run --config vitest.config.ts` (from `apps/desktop/`) — all green.
- [ ] Root `npm run typecheck` — clean.
- [ ] Manual (dev app): gear icon reads as a gear and aligns with Pull-latest; sidebar toggle at top-left works in doc + empty states and is gone from the status bar; A−/A+/⌘ shortcuts zoom only the content; renaming a feature updates sidebar + header, preserves approval status, and `.signoff` gets one `feature: rename …` commit.
