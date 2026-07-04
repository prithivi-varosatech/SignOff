import { describe, it, expect, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useSeenFeatures } from '@renderer/hooks/useSeenFeatures'

beforeEach(() => {
  window.localStorage.clear()
})

describe('useSeenFeatures', () => {
  it('does not flag features that already existed when the vault was first opened', () => {
    const { result } = renderHook(() => useSeenFeatures('/vault', ['user-auth', 'payments']))
    expect(result.current.isNew('user-auth')).toBe(false)
    expect(result.current.isNew('payments')).toBe(false)
  })

  it('flags a feature that arrives after the baseline as new', () => {
    const { result, rerender } = renderHook(
      ({ names }) => useSeenFeatures('/vault', names),
      { initialProps: { names: ['user-auth'] } }
    )
    rerender({ names: ['user-auth', 'audit-log'] })
    expect(result.current.isNew('audit-log')).toBe(true)
    expect(result.current.isNew('user-auth')).toBe(false)
  })

  it('clears the new flag once a feature is marked seen, and persists it', () => {
    const { result, rerender } = renderHook(
      ({ names }) => useSeenFeatures('/vault', names),
      { initialProps: { names: ['user-auth'] } }
    )
    rerender({ names: ['user-auth', 'audit-log'] })
    expect(result.current.isNew('audit-log')).toBe(true)

    act(() => result.current.markSeen('audit-log'))
    expect(result.current.isNew('audit-log')).toBe(false)

    // a fresh mount for the same vault remembers it was seen
    const second = renderHook(() => useSeenFeatures('/vault', ['user-auth', 'audit-log']))
    expect(second.result.current.isNew('audit-log')).toBe(false)
  })

  it('tracks seen-state per vault path independently', () => {
    // vault-a seeds 'shared' into its own baseline and persists it under its key.
    renderHook(() => useSeenFeatures('/vault-a', ['shared']))
    // vault-b is a brand-new, never-seen vault (its own key is empty). It seeds
    // from its empty snapshot, so vault-a's 'shared' baseline must not leak in:
    // 'shared' arriving later reads as New for vault-b.
    const { result: r2, rerender } = renderHook(
      ({ names }) => useSeenFeatures('/vault-b', names),
      { initialProps: { names: [] as string[] } }
    )
    rerender({ names: ['shared'] })
    expect(r2.current.isNew('shared')).toBe(true)
    // vault-a still owns 'shared' as part of its baseline (not New there).
    const { result: rA } = renderHook(() => useSeenFeatures('/vault-a', ['shared']))
    expect(rA.current.isNew('shared')).toBe(false)
  })

  it('does not stickily flag pre-existing features that arrive after the seed for an already-seen vault (#53.2)', () => {
    // Already-seen vault: a baseline persisted from a prior session lists the
    // features the reviewer knows. This session's index loads incrementally, so
    // it seeds from a narrower persisted set and the rest of the (pre-existing)
    // features surface via refresh(). They must be reconciled into the baseline,
    // not flagged New. Persist a baseline that omits a feature which then arrives.
    window.localStorage.setItem('signoff.seen./vault', JSON.stringify(['user-auth']))
    const { result, rerender } = renderHook(
      ({ names }) => useSeenFeatures('/vault', names),
      { initialProps: { names: ['user-auth'] as string[] } }
    )
    // 'payments' existed all along but only now surfaces in the list.
    rerender({ names: ['user-auth', 'payments'] })
    expect(result.current.isNew('user-auth')).toBe(false)
    expect(result.current.isNew('payments')).toBe(false)
  })

  it('flags nothing when there is no open vault', () => {
    const { result } = renderHook(() => useSeenFeatures(null, ['user-auth']))
    expect(result.current.isNew('user-auth')).toBe(false)
  })
})
