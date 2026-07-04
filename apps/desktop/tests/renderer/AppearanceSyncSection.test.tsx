import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { AppearanceSection } from '@renderer/components/settings/AppearanceSection'
import { SyncSection } from '@renderer/components/settings/SyncSection'

describe('Appearance & Sync sections', () => {
  it('changes theme', () => {
    const onSetTheme = vi.fn()
    render(<AppearanceSection theme="light" onSetTheme={onSetTheme} />)
    fireEvent.click(screen.getByRole('button', { name: /dark/i }))
    expect(onSetTheme).toHaveBeenCalledWith('dark')
  })

  it('shows a "This device" caption', () => {
    render(<AppearanceSection theme="light" onSetTheme={() => {}} />)
    expect(screen.getByText('This device')).toBeInTheDocument()
  })

  it('changes auto-sync interval', () => {
    const onSetAutoSync = vi.fn()
    render(<SyncSection autoSyncMs={300000} onSetAutoSync={onSetAutoSync} />)
    // Off is always an option (ms === 0)
    fireEvent.click(screen.getByRole('button', { name: /off/i }))
    expect(onSetAutoSync).toHaveBeenCalledWith(0)
  })

  it('shows a "This device" caption for sync', () => {
    render(<SyncSection autoSyncMs={300000} onSetAutoSync={() => {}} />)
    expect(screen.getByText('This device')).toBeInTheDocument()
  })
})
