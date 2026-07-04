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
