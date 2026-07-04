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
