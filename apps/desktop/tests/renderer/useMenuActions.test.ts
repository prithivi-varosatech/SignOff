import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useMenuActions, type MenuHandlers } from '@renderer/hooks/useMenuActions'
import type { MenuCommand } from '@shared/ipc-types'

function lastRegisteredCallback(): (command: MenuCommand) => void {
  const calls = vi.mocked(window.signoff.menu.onAction).mock.calls
  const cb = calls[calls.length - 1]?.[0]
  if (!cb) throw new Error('onAction was never registered')
  return cb
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(window.signoff.menu.onAction).mockReturnValue(() => {})
})

describe('useMenuActions', () => {
  it('dispatches a received command to its handler', () => {
    const sync = vi.fn()
    renderHook(() => useMenuActions({ sync }, true))
    act(() => lastRegisteredCallback()('sync'))
    expect(sync).toHaveBeenCalledTimes(1)
  })

  it('ignores commands with no handler', () => {
    renderHook(() => useMenuActions({}, true))
    expect(() => act(() => lastRegisteredCallback()('push'))).not.toThrow()
  })

  it('uses the latest handlers without re-subscribing', () => {
    const first = vi.fn()
    const second = vi.fn()
    const { rerender } = renderHook(
      ({ handlers }: { handlers: MenuHandlers }) => useMenuActions(handlers, true),
      { initialProps: { handlers: { sync: first } as MenuHandlers } }
    )
    rerender({ handlers: { sync: second } })
    act(() => lastRegisteredCallback()('sync'))
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
    expect(window.signoff.menu.onAction).toHaveBeenCalledTimes(1)
  })

  it('reports vaultOpen on mount and whenever it changes', () => {
    const { rerender } = renderHook(({ open }: { open: boolean }) => useMenuActions({}, open), {
      initialProps: { open: false },
    })
    expect(window.signoff.menu.setState).toHaveBeenLastCalledWith({ vaultOpen: false })
    rerender({ open: true })
    expect(window.signoff.menu.setState).toHaveBeenLastCalledWith({ vaultOpen: true })
  })

  it('unsubscribes on unmount', () => {
    const unsubscribe = vi.fn()
    vi.mocked(window.signoff.menu.onAction).mockReturnValue(unsubscribe)
    const { unmount } = renderHook(() => useMenuActions({}, true))
    unmount()
    expect(unsubscribe).toHaveBeenCalledTimes(1)
  })
})
