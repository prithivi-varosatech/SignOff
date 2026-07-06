# Fix: useSeenFeatures ref/state race flashes baseline features as "New"

**Date:** 2026-07-04
**Feature:** `seen-features-race`
**Tier:** light (bug fix, one hook file + re-enabled test)
**Fixes:** #64

## Bug

The quarantined test `App.sync` → *"flags a synced-in feature as New and clears
the flag once it is opened"* fails **deterministically on Linux/CI** and passes
on macOS. Reproduced in a Linux/Node-20 container: 8/8 fail before the fix.

The assertion that actually fails is the **baseline** one — a feature present
when the vault first opens must NOT be flagged "New" — not the clear-on-open
assertion (which was the misread that led to two wrong fix attempts earlier).

## Root cause

`useSeenFeatures` stores two things that must agree, in two different
mechanisms with different update timing:

- `seededFor` — a **ref**, mutated **synchronously** inside the seed effect.
- `seen` — a **state** Set, updated via `setSeen` which is **deferred** to the
  next render.

The seed effect does `setSeen(baseline)` then `seededFor.current = vaultPath`.
The ref flips immediately; the state lands a render later. In that window a
render exists where `seededFor.current === vaultPath` is already true but `seen`
is still the initial empty Set, so:

`isNew(name) = seededFor.current === vaultPath && vaultPath !== null && !seen.has(name)`

returns **true** for baseline features. They flash "New". macOS never commits
that intermediate render before the assertion runs; Linux does.

Verified by instrumentation:

```
[ISNEW] name=user-auth seededFor=null    vaultPath=/vault seen=[] => false
[ISNEW] name=user-auth seededFor=/vault  vaultPath=/vault seen=[] => true   ← half-seeded window
```

```mermaid
sequenceDiagram
    participant Seed as seed effect
    participant Ref as seededFor (ref)
    participant State as seen (state)
    participant isNew
    Seed->>State: setSeen(baseline)  (deferred)
    Seed->>Ref: seededFor = vaultPath (immediate)
    Note over Ref,State: render commits here: ref=vaultPath, seen=[] still
    isNew->>isNew: seededFor===vaultPath && !seen.has(x) => TRUE (bug)
    Note over State: next render: seen=baseline, isNew => false (too late)
```

## Fix

Collapse the ref + state into **one atomic state value** so the "which vault am
I seeded for" flag and the set always come from the same snapshot:

```ts
interface SeenState { vault: string; set: Set<string> }
const [seen, setSeen] = useState<SeenState | null>(null)
// ...
const isNew = (name) => seen !== null && seen.vault === vaultPath && !seen.set.has(name)
```

`seed`, `markSeen`, and the reconcile effect all write `{ vault, set }` together.
Until the seed's `setSeen` flushes, `seen` is `null` and `isNew` returns `false`
— so baseline features can never flash "New". `loadedFromStore` stays a ref (it
gates only the reconcile effect, never `isNew`, and reconcile guards on
`prev.vault === vaultPath`).

Documented `#53.2` behavior is preserved: a brand-new vault seeds fresh
(later-arriving features read as New); a previously-persisted vault reconciles
later-arriving features into its baseline.

## Scope

- Rewrite `apps/desktop/src/renderer/src/hooks/useSeenFeatures.ts` (atomic state).
- Un-skip the test in `apps/desktop/tests/renderer/App.sync.test.tsx` and remove
  the quarantine comment; closes #64.
- No API/behavior change for consumers (`isNew`, `markSeen` signatures unchanged).

## Verification

- Linux/Node-20 container (the failing environment): the re-enabled test passes
  6/6; full renderer suite 181/181, no regressions.
- macOS local + CI must stay green.
