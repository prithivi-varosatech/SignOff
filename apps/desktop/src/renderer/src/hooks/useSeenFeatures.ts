import { useCallback, useEffect, useRef, useState } from 'react'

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
  const [seen, setSeen] = useState<Set<string>>(new Set())
  // The vault whose baseline `seen` reflects — guards isNew() from reporting
  // against a stale set during the render before the load effect runs.
  const seededFor = useRef<string | null>(null)
  // True when `seen` was loaded from a persisted baseline (a vault the reviewer
  // has opened before), as opposed to a fresh seed written this session. Only a
  // previously-persisted vault reconciles later-arriving features into its
  // baseline; a brand-new vault treats them as genuinely New. (#53.2)
  const loadedFromStore = useRef(false)
  // Latest feature names, read inside the load effect without making it a dep
  // (the baseline is the snapshot at first open, not every list change).
  const namesRef = useRef(featureNames)
  namesRef.current = featureNames

  useEffect(() => {
    if (!vaultPath) {
      setSeen(new Set())
      seededFor.current = null
      loadedFromStore.current = false
      return
    }
    reconciledFor.current = null
    const key = storageKey(vaultPath)
    const raw = window.localStorage.getItem(key)
    if (raw) {
      try {
        setSeen(new Set(JSON.parse(raw) as string[]))
        seededFor.current = vaultPath
        loadedFromStore.current = true
        return
      } catch {
        /* corrupt entry → reseed below */
      }
    }
    const baseline = new Set(namesRef.current)
    window.localStorage.setItem(key, JSON.stringify([...baseline]))
    setSeen(baseline)
    seededFor.current = vaultPath
    loadedFromStore.current = false
  }, [vaultPath])

  // Reconcile a previously-persisted baseline against later-arriving features.
  // The feature index loads incrementally, so features the reviewer already saw
  // in an earlier session can surface AFTER this session's load. They were
  // absent from the persisted set only because that set predates them in the
  // list, not because they are new — folding them in stops the sticky "New"
  // flag. This runs ONLY for a vault whose baseline was loaded from the store
  // (a vault opened before): a brand-new vault keeps its fresh seed so genuinely
  // new features it has never listed still read as New. Because everything an
  // already-seen vault surfaces has been seen before, we absorb the whole
  // current list into the baseline. (#53.2)
  const reconciledFor = useRef<string | null>(null)
  useEffect(() => {
    if (!vaultPath || seededFor.current !== vaultPath) return
    if (!loadedFromStore.current) return
    if (reconciledFor.current === vaultPath && featureNames.length === 0) return
    setSeen((prev) => {
      const missing = featureNames.filter((n) => !prev.has(n))
      if (missing.length === 0) return prev
      reconciledFor.current = vaultPath
      const next = new Set(prev)
      for (const n of missing) next.add(n)
      window.localStorage.setItem(storageKey(vaultPath), JSON.stringify([...next]))
      return next
    })
  }, [vaultPath, featureNames])

  const markSeen = useCallback(
    (name: string) => {
      if (!vaultPath) return
      setSeen((prev) => {
        if (prev.has(name)) return prev
        const next = new Set(prev).add(name)
        window.localStorage.setItem(storageKey(vaultPath), JSON.stringify([...next]))
        return next
      })
    },
    [vaultPath]
  )

  const isNew = useCallback(
    (name: string) => seededFor.current === vaultPath && vaultPath !== null && !seen.has(name),
    [seen, vaultPath]
  )

  return { isNew, markSeen }
}

function storageKey(vaultPath: string): string {
  return `signoff.seen.${vaultPath}`
}
