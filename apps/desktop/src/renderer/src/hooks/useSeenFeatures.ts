import { useCallback, useEffect, useRef, useState } from 'react'

/** Seen-set paired with the vault it belongs to, so the "which vault am I
 *  seeded for" guard and the set itself always come from ONE state snapshot.
 *  A separate ref would update synchronously while the set updates on the next
 *  render, opening a window where baseline features briefly read as "New". */
interface SeenState {
  vault: string
  set: Set<string>
}

/**
 * Tracks which features the reviewer has already opened, so freshly-arrived
 * ones can be flagged "New" in the sidebar until opened.
 *
 * The first time a given vault is encountered we seed the seen-set with every
 * feature present at that moment — existing entries must NOT all light up as
 * new. After that baseline, any feature absent from the set (i.e. published or
 * pulled in later) reads as new until {@link markSeen} is called for it. The
 * set is persisted per vault path in localStorage so it survives reloads.
 */
export function useSeenFeatures(
  vaultPath: string | null,
  featureNames: string[]
): { isNew: (name: string) => boolean; markSeen: (name: string) => void } {
  // null until the current vault has been seeded. `seen.vault` records which
  // vault the set belongs to; both move together in one state value, so isNew
  // never observes a half-seeded state (a ref that flips synchronously while
  // the set lands a render later flashed baseline features as "New").
  const [seen, setSeen] = useState<SeenState | null>(null)
  // True when the current vault's seen-set was loaded from a persisted baseline
  // (a vault opened before), as opposed to a fresh seed this session. Only a
  // previously-persisted vault reconciles later-arriving features into its
  // baseline; a brand-new vault treats them as genuinely New. Read only inside
  // the reconcile effect (never in isNew), so its ref timing can't flash a
  // badge. (#53.2)
  const loadedFromStore = useRef(false)
  // Latest feature names, read inside the seed effect without making it a dep
  // (the baseline is the snapshot at first open, not every list change).
  const namesRef = useRef(featureNames)
  namesRef.current = featureNames

  useEffect(() => {
    if (!vaultPath) {
      setSeen(null)
      loadedFromStore.current = false
      return
    }
    const key = storageKey(vaultPath)
    const raw = window.localStorage.getItem(key)
    if (raw) {
      try {
        setSeen({ vault: vaultPath, set: new Set(JSON.parse(raw) as string[]) })
        loadedFromStore.current = true
        return
      } catch {
        /* corrupt entry → reseed below */
      }
    }
    const baseline = new Set(namesRef.current)
    window.localStorage.setItem(key, JSON.stringify([...baseline]))
    setSeen({ vault: vaultPath, set: baseline })
    loadedFromStore.current = false
  }, [vaultPath])

  // Reconcile a previously-persisted baseline against later-arriving features.
  // The feature index loads incrementally, so features the reviewer already saw
  // in an earlier session can surface AFTER this session's load. They were
  // absent from the persisted set only because that set predates them in the
  // list, not because they are new — folding them in stops the sticky "New"
  // flag. This runs ONLY for a vault whose baseline was loaded from the store (a
  // vault opened before): a brand-new vault keeps its fresh seed so genuinely
  // new features it has never listed still read as New. Because everything an
  // already-seen vault surfaces has been seen before, we absorb the whole
  // current list into the baseline. (#53.2)
  useEffect(() => {
    if (!vaultPath || !loadedFromStore.current) return
    setSeen((prev) => {
      if (!prev || prev.vault !== vaultPath) return prev
      const missing = featureNames.filter((n) => !prev.set.has(n))
      if (missing.length === 0) return prev
      const next = new Set(prev.set)
      for (const n of missing) next.add(n)
      window.localStorage.setItem(storageKey(vaultPath), JSON.stringify([...next]))
      return { vault: vaultPath, set: next }
    })
  }, [vaultPath, featureNames])

  const markSeen = useCallback(
    (name: string) => {
      if (!vaultPath) return
      setSeen((prev) => {
        if (!prev || prev.vault !== vaultPath || prev.set.has(name)) return prev
        const next = new Set(prev.set).add(name)
        window.localStorage.setItem(storageKey(vaultPath), JSON.stringify([...next]))
        return { vault: vaultPath, set: next }
      })
    },
    [vaultPath]
  )

  const isNew = useCallback(
    (name: string) => seen !== null && seen.vault === vaultPath && !seen.set.has(name),
    [seen, vaultPath]
  )

  return { isNew, markSeen }
}

function storageKey(vaultPath: string): string {
  return `signoff.seen.${vaultPath}`
}
