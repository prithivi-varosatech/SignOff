# Per-type approvers in the setup wizard

**Date:** 2026-07-04
**Feature:** `wizard-per-type-approvers`
**Status:** Draft — pending SignOff approval

## Problem

Spec approvers and plan approvers can be different people (e.g. an architect
reviews specs, a tech lead reviews plans). The vault model already supports
this — `workflows.json` stores independent rules per document type (`spec`,
`plan`, `adr`), and Settings → Reviewers → Advanced can edit them separately.

But the first-time setup wizard offers only a single Approvers field and fans
it out to every type, so per-type teams must finish setup with wrong reviewer
rules and immediately correct them in Settings.

There is also a latent bug in the same code path: `createVault` writes the
wizard's approver list to `spec` and `plan` only, never `adr`
(`apps/desktop/src/main/vault-bridge.ts`), so ADR approvers are silently left
empty regardless of what the user typed.

## Design

### UI — Step 2 · Reviewers

- The single **Approvers** textarea stays, unchanged, as the default.
- Below it, a checkbox: **"Use different approvers per document type."**
- When checked, the shared textarea is replaced by three fields — **Spec
  approvers**, **Plan approvers**, **ADR approvers** — each seeded with the
  shared field's value at the moment of toggling, so nothing is retyped.
- Unchecking returns to the single shared field (its last value preserved).
- Empty field = anyone can approve. Same semantics and help text as today.

### Data flow

The shared/split distinction is purely presentational. The IPC contract
changes from a flat list to a per-type record:

```
vault.create(path, name, approvers: string[])
    →
vault.create(path, name, approvers: { spec: string[]; plan: string[]; adr: string[] })
```

- Wizard not split → the same list is sent in all three slots.
- Wizard split → each field maps to its slot.
- `createVault` writes each list to its own `workflows.json` entry — fixing
  the ADR gap in the same motion.
- Each list is trimmed and deduplicated independently, as today.

```mermaid
flowchart TD
    W[SetupWizard Step 2 · Reviewers] -->|shared| S1["same list × 3 slots"]
    W -->|split| S2["spec / plan / adr lists"]
    S1 --> IPC["vault.create(path, name, {spec, plan, adr})"]
    S2 --> IPC
    IPC --> H["ipcMain 'vault:create' handler"]
    H --> CV["createVault (vault-bridge)"]
    CV --> WF["workflows.json
    spec.required_approvers
    plan.required_approvers
    adr.required_approvers"]
```

### Decision: per-type record always, no union type

The IPC payload is always `{ spec, plan, adr }`, even when the wizard is in
shared mode. The alternative — `string[] | PerTypeApprovers` union — keeps
backward compatibility but pushes a branch into the main process and preload
typings. The wizard is the only caller of `vault:create`, so the union buys
nothing; the structured record keeps main-process logic branch-free.

## Scope

### Touched files

| File | Change |
|---|---|
| `apps/desktop/src/renderer/src/components/SetupWizard.tsx` | Toggle + per-type fields, per-type state, build the record on create |
| `apps/desktop/src/preload/index.ts` | New `create` signature |
| shared IPC types (`@shared/ipc-types`) | `PerTypeApprovers` type, updated `create` contract |
| `apps/desktop/src/main/index.ts` | Pass the record through the `vault:create` handler |
| `apps/desktop/src/main/vault-bridge.ts` | `createVault` accepts the record; writes all three types incl. ADR |

### Not in scope

- No vault-core changes — `workflows.json` is already per-type.
- No changes to Settings → Reviewers (already supports per-type editing).
- No per-type `min_approvals` / `approval_mode` / `require_diagram` in the
  wizard — those remain Settings-only. The wizard stays approvers-only.

## Error handling

Unchanged from today: a failed workflows write rejects vault creation before
the vault is registered, so a registered vault always reflects the requested
approvers. The partially created `.signoff` directory on disk can be opened
or retried later.

## Testing (Vitest, no mocks of vault-core internals)

1. **Renderer — SetupWizard:** toggling split seeds per-type fields from the
   shared value; creating with split on sends distinct `spec`/`plan`/`adr`
   lists; creating with split off sends the same list in all three slots.
2. **Main — createVault:** given a per-type record, a real temp vault's
   `workflows.json` ends with each list under its own type — including ADR
   (regression test for the current gap).
3. **Trim/dedup:** whitespace and duplicate emails are cleaned per list.
