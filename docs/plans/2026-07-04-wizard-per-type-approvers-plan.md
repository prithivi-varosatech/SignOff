# Wizard Per-Type Approvers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the setup wizard collect separate approver lists for spec, plan, and ADR documents, and persist each to its own `workflows.json` entry (fixing the bug where ADR approvers were never written).

**Architecture:** The IPC contract `vault.create` changes from a flat `string[]` to a per-type record `{ spec, plan, adr }`. The wizard's shared/split UI is purely presentational — shared mode sends the same list in all three slots. No vault-core changes; `workflows.json` is already per-type.

**Tech Stack:** Electron + React + TypeScript (strict, ESM, NodeNext), Vitest + Testing Library.

**Spec:** `docs/specs/2026-07-04-wizard-per-type-approvers-design.md` (approved in SignOff).

## Global Constraints

- ESM throughout — all relative imports end in `.js`.
- TypeScript strict mode; run the **root** typecheck (`npm run typecheck` from repo root) — vitest alone misses type breaks in sibling consumers.
- Vitest for all tests; real vaults via temp dirs + `SIGNOFF_HOME`; **no mocks of vault-core internals** (renderer tests mock `window.signoff` — that is the IPC boundary, allowed).
- Git commits use the human user's git identity — no Claude/Anthropic signatures, no `Co-Authored-By`.
- Never commit `dist/` or `docs/superpowers/`.
- Do not delegate to further subagents; implement directly.

---

### Task 1: Per-type approvers through the IPC contract and `createVault`

**Files:**
- Modify: `apps/desktop/src/shared/ipc-types.ts:155` (create signature + new type)
- Modify: `apps/desktop/src/main/vault-bridge.ts:306-341` (`createVault`)
- Modify: `apps/desktop/src/renderer/src/components/SetupWizard.tsx:50-62` (call-site only — build the record from the existing shared field; no UI change in this task)
- Test: `apps/desktop/tests/vault-bridge.test.ts` (update `createVault with approvers` describe block)

**Interfaces:**
- Produces (Task 2 relies on these exact names):
  ```typescript
  // apps/desktop/src/shared/ipc-types.ts
  export interface PerTypeApprovers {
    spec: string[]
    plan: string[]
    adr: string[]
  }
  // in SignoffAPI.vault:
  create(projectRoot: string, name: string, approvers?: PerTypeApprovers): Promise<VaultOpenResult>
  ```
- Consumes: existing `createVault(projectRoot, name, approvers?, onProgress?)` in `vault-bridge.ts` and existing `readWorkflows`/`writeVaultWorkflows` imports already present in that file.

- [ ] **Step 1: Update the existing bridge test and add the ADR regression test (failing first)**

In `apps/desktop/tests/vault-bridge.test.ts`, replace the body of the `describe('createVault with approvers', ...)` block (currently asserting a flat array writes spec+plan):

```typescript
describe('createVault with approvers', () => {
  it('writes each per-type list to its own workflow — including ADR', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'signoff-apprv-'))
    process.env.SIGNOFF_HOME = path.join(dir, 'home')
    const projectRoot = path.join(dir, 'project')
    await fs.mkdir(projectRoot, { recursive: true })
    const result = await createVault(projectRoot, 'p', {
      spec: ['arch@o.c'],
      plan: ['lead@o.c'],
      adr: ['adr@o.c'],
    })
    const workflows = await readVaultWorkflows(result.path)
    expect(workflows.spec.required_approvers).toEqual(['arch@o.c'])
    expect(workflows.plan.required_approvers).toEqual(['lead@o.c'])
    expect(workflows.adr.required_approvers).toEqual(['adr@o.c'])
  })

  it('trims and dedupes each list independently', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'signoff-apprv2-'))
    process.env.SIGNOFF_HOME = path.join(dir, 'home')
    const projectRoot = path.join(dir, 'project')
    await fs.mkdir(projectRoot, { recursive: true })
    const result = await createVault(projectRoot, 'p', {
      spec: [' a@o.c ', 'a@o.c', ''],
      plan: ['b@o.c'],
      adr: [],
    })
    const workflows = await readVaultWorkflows(result.path)
    expect(workflows.spec.required_approvers).toEqual(['a@o.c'])
    expect(workflows.plan.required_approvers).toEqual(['b@o.c'])
    expect(workflows.adr.required_approvers).toEqual([])
  })
})
```

Match the surrounding file's setup/teardown conventions (see the existing block for how `SIGNOFF_HOME` is set and cleaned; reuse its helpers if the file has them rather than inlining mkdtemp — read the file first).

- [ ] **Step 2: Run the test to verify it fails**

Run (from `apps/desktop/`): `npx vitest run --config vitest.node.config.ts tests/vault-bridge.test.ts -t 'createVault with approvers'`
Expected: FAIL — TypeScript/shape error (object passed where `string[]` expected) or assertion failure on `adr.required_approvers`.

- [ ] **Step 3: Add `PerTypeApprovers` to the shared IPC types**

In `apps/desktop/src/shared/ipc-types.ts`, add the exported interface near the other vault types and change the `create` signature:

```typescript
export interface PerTypeApprovers {
  spec: string[]
  plan: string[]
  adr: string[]
}
```

```typescript
// before
create(projectRoot: string, name: string, approvers?: string[]): Promise<VaultOpenResult>
// after
create(projectRoot: string, name: string, approvers?: PerTypeApprovers): Promise<VaultOpenResult>
```

- [ ] **Step 4: Rewrite the approver write in `createVault`**

In `apps/desktop/src/main/vault-bridge.ts`, import the type and replace the flat-list block (lines 325-331):

```typescript
import type { PerTypeApprovers } from '../shared/ipc-types.js'

export async function createVault(
  projectRoot: string,
  name: string,
  approvers?: PerTypeApprovers,
  onProgress?: (done: number, total: number) => void
): Promise<VaultOpenResult> {
  // ... unchanged through the doc import ...

  // Write approvers to workflows before registering, so a registered vault always
  // reflects the requested approvers. A failed approver write rejects without
  // registering; the .signoff dir on disk can be opened/retried later.
  const cleanList = (xs: string[]): string[] => [...new Set(xs.map((a) => a.trim()).filter(Boolean))]
  const perType = {
    spec: cleanList(approvers?.spec ?? []),
    plan: cleanList(approvers?.plan ?? []),
    adr: cleanList(approvers?.adr ?? []),
  }
  if (perType.spec.length || perType.plan.length || perType.adr.length) {
    const workflows = await readWorkflows(vaultDir)
    workflows.spec.required_approvers = perType.spec
    workflows.plan.required_approvers = perType.plan
    workflows.adr.required_approvers = perType.adr
    await writeVaultWorkflows(vaultDir, workflows)
  }
  // ... rest unchanged ...
}
```

- [ ] **Step 5: Adapt the wizard call-site (no UI change yet)**

In `apps/desktop/src/renderer/src/components/SetupWizard.tsx` `handleCreate`, the parsed shared list now fills all three slots:

```typescript
const shared = approversText
  .split(/[,\n]/)
  .map((s) => s.trim())
  .filter(Boolean)
const approvers = { spec: shared, plan: shared, adr: shared }
// ...
const v = await window.signoff.vault.create(dir, trimmedName, approvers)
```

Also update the two renderer test assertions that expect a flat array (`apps/desktop/tests/renderer/SetupWizard.test.tsx:22` and `:55`):

```typescript
// line 22
await waitFor(() => expect(window.signoff.vault.create).toHaveBeenCalledWith('/path/proj', 'proj', expect.any(Object)))
// line 55 — the parse test
await waitFor(() =>
  expect(window.signoff.vault.create).toHaveBeenCalledWith('/path/proj', 'proj', {
    spec: ['a@x.com', 'b@x.com', 'c@x.com'],
    plan: ['a@x.com', 'b@x.com', 'c@x.com'],
    adr: ['a@x.com', 'b@x.com', 'c@x.com'],
  })
)
```

`apps/desktop/src/preload/index.ts` and the `vault:create` handler in `apps/desktop/src/main/index.ts` are untyped pass-throughs — verify they need no change (they forward `approvers` verbatim).

- [ ] **Step 6: Run tests and the root typecheck**

Run (from `apps/desktop/`): `npx vitest run --config vitest.node.config.ts tests/vault-bridge.test.ts` and `npx vitest run --config vitest.config.ts tests/renderer/SetupWizard.test.tsx`
Expected: PASS.
Run (from repo root): `npm run typecheck`
Expected: clean — this catches any `Record<DocumentType>` or call-site type breaks vitest misses.

- [ ] **Step 7: Commit**

```bash
git add apps/desktop/src/shared/ipc-types.ts apps/desktop/src/main/vault-bridge.ts apps/desktop/src/renderer/src/components/SetupWizard.tsx apps/desktop/tests/vault-bridge.test.ts apps/desktop/tests/renderer/SetupWizard.test.tsx
git commit -m "feat(desktop): per-type approvers through vault.create; fix ADR approvers never written"
```

---

### Task 2: Split toggle and per-type fields in the wizard's Reviewers step

**Files:**
- Modify: `apps/desktop/src/renderer/src/components/SetupWizard.tsx` (step-1 UI + state)
- Test: `apps/desktop/tests/renderer/SetupWizard.test.tsx`

**Interfaces:**
- Consumes from Task 1: `PerTypeApprovers` from `@shared/ipc-types` and the record-shaped `window.signoff.vault.create(dir, name, { spec, plan, adr })`.
- Produces: UI only — checkbox labeled `Use different approvers per document type`; textareas labeled `Approvers` (shared), `Spec approvers`, `Plan approvers`, `ADR approvers`.

- [ ] **Step 1: Write the failing tests**

Append to `apps/desktop/tests/renderer/SetupWizard.test.tsx`:

```typescript
describe('per-type approvers', () => {
  it('toggling split seeds per-type fields from the shared value', async () => {
    render(<SetupWizard dir="/path/proj" onCancel={() => {}} onCreated={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /next/i })) // → Reviewers
    fireEvent.change(screen.getByLabelText('Approvers'), { target: { value: 'a@x.com' } })
    fireEvent.click(screen.getByLabelText(/different approvers per document type/i))
    expect(screen.getByLabelText('Spec approvers')).toHaveValue('a@x.com')
    expect(screen.getByLabelText('Plan approvers')).toHaveValue('a@x.com')
    expect(screen.getByLabelText('ADR approvers')).toHaveValue('a@x.com')
    // shared field is replaced while split
    expect(screen.queryByLabelText('Approvers')).not.toBeInTheDocument()
  })

  it('creates with distinct per-type lists when split', async () => {
    render(<SetupWizard dir="/path/proj" onCancel={() => {}} onCreated={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /next/i })) // → Reviewers
    fireEvent.click(screen.getByLabelText(/different approvers per document type/i))
    fireEvent.change(screen.getByLabelText('Spec approvers'), { target: { value: 'arch@x.com' } })
    fireEvent.change(screen.getByLabelText('Plan approvers'), { target: { value: 'lead@x.com' } })
    fireEvent.change(screen.getByLabelText('ADR approvers'), { target: { value: 'adr@x.com' } })
    fireEvent.click(screen.getByRole('button', { name: /next/i })) // → Remote
    fireEvent.click(screen.getByRole('button', { name: /create/i }))
    await waitFor(() =>
      expect(window.signoff.vault.create).toHaveBeenCalledWith('/path/proj', 'proj', {
        spec: ['arch@x.com'],
        plan: ['lead@x.com'],
        adr: ['adr@x.com'],
      })
    )
  })

  it('unchecking split returns to the shared field with its last value', async () => {
    render(<SetupWizard dir="/path/proj" onCancel={() => {}} onCreated={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /next/i })) // → Reviewers
    fireEvent.change(screen.getByLabelText('Approvers'), { target: { value: 'a@x.com' } })
    const toggle = screen.getByLabelText(/different approvers per document type/i)
    fireEvent.click(toggle) // split on
    fireEvent.click(toggle) // split off
    expect(screen.getByLabelText('Approvers')).toHaveValue('a@x.com')
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run (from `apps/desktop/`): `npx vitest run --config vitest.config.ts tests/renderer/SetupWizard.test.tsx -t 'per-type approvers'`
Expected: FAIL — `Unable to find a label with the text of: /different approvers per document type/i`.

- [ ] **Step 3: Implement the split UI**

In `SetupWizard.tsx`, extract the existing parse into a helper and add split state:

```typescript
function parseEmails(raw: string): string[] {
  return raw.split(/[,\n]/).map((s) => s.trim()).filter(Boolean)
}
```

```typescript
const [splitByType, setSplitByType] = useState(false)
const [perTypeText, setPerTypeText] = useState({ spec: '', plan: '', adr: '' })

function handleToggleSplit(checked: boolean): void {
  if (checked) setPerTypeText({ spec: approversText, plan: approversText, adr: approversText })
  setSplitByType(checked)
}
```

In `handleCreate`, build the record:

```typescript
const shared = parseEmails(approversText)
const approvers = splitByType
  ? { spec: parseEmails(perTypeText.spec), plan: parseEmails(perTypeText.plan), adr: parseEmails(perTypeText.adr) }
  : { spec: shared, plan: shared, adr: shared }
```

Replace the step-1 block: when `splitByType` is false render the existing shared textarea (unchanged label `Approvers`); when true render three textareas in its place, one per type, reusing the same styling classes as the shared textarea:

```tsx
{step === 1 && (
  <div className="flex flex-col gap-3">
    {!splitByType ? (
      /* existing shared Approvers textarea block, unchanged */
    ) : (
      (
        [
          { key: 'spec', label: 'Spec approvers' },
          { key: 'plan', label: 'Plan approvers' },
          { key: 'adr', label: 'ADR approvers' },
        ] as const
      ).map(({ key, label }) => (
        <div key={key} className="flex flex-col gap-1">
          <label htmlFor={`setup-approvers-${key}`} className="text-[11px] font-semibold text-fg/50">
            {label}
          </label>
          <textarea
            id={`setup-approvers-${key}`}
            aria-label={label}
            placeholder="lead@example.com, arch@example.com"
            value={perTypeText[key]}
            onChange={(e) => setPerTypeText({ ...perTypeText, [key]: e.target.value })}
            rows={2}
            className="w-full rounded-lg border border-border bg-surface text-fg/80 px-3 py-2 text-[13px] resize-none focus:outline-none focus:ring-1 focus:ring-iris"
          />
        </div>
      ))
    )}
    <label className="flex items-center gap-2 text-[13px] text-fg/80">
      <input
        type="checkbox"
        checked={splitByType}
        onChange={(e) => handleToggleSplit(e.target.checked)}
        aria-label="Use different approvers per document type"
      />
      Use different approvers per document type
    </label>
    <p className="text-[11.5px] text-fg/40 leading-snug">
      Approvers sign off using their git email — leave empty to let anyone approve.
    </p>
  </div>
)}
```

Keep the help-text paragraph once, below the checkbox (remove it from inside the shared block so it doesn't render twice).

- [ ] **Step 4: Run the full renderer suite and root typecheck**

Run (from `apps/desktop/`): `npx vitest run --config vitest.config.ts tests/renderer/SetupWizard.test.tsx`
Expected: PASS, including the pre-existing tests (the `/approvers/i` label queries in older tests must still resolve uniquely — default state shows only the shared field).
Run (from repo root): `npm run typecheck`
Expected: clean.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/renderer/src/components/SetupWizard.tsx apps/desktop/tests/renderer/SetupWizard.test.tsx
git commit -m "feat(desktop): wizard reviewers step — optional per-type approver split"
```

---

## Verification (after both tasks)

- [ ] Full desktop suite: from `apps/desktop/`, `npm test` — all pass.
- [ ] Root typecheck: `npm run typecheck` (repo root) — clean.
- [ ] Manual: launch with `env -u ELECTRON_RUN_AS_NODE npm run dev` from `apps/desktop/`, run Set up in a project on a scratch folder, toggle the split, create, and confirm the scratch vault's `workflows.json` has the three distinct lists.
