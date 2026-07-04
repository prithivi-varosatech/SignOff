import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { SettingsModal } from '@renderer/components/SettingsModal'

const props = {
  vaultPath: '/v', vaultName: 'demo', open: true, onClose: vi.fn(),
  theme: 'light' as const, onSetTheme: vi.fn(), autoSyncMs: 300000, onSetAutoSync: vi.fn(),
}

beforeEach(() => {
  vi.mocked(window.signoff.vault.readConfig).mockResolvedValue({
    name: 'demo', alias: '', description: '', admins: [], created_at: '2026-01-01T00:00:00Z',
  } as never)
  vi.mocked(window.signoff.vault.author).mockResolvedValue({ name: 'Dev', email: 'dev@org.com' })
  vi.mocked(window.signoff.workflows.read).mockResolvedValue({
    spec: { required_approvers: [], min_approvals: 1, approval_mode: 'unanimous' },
    plan: { required_approvers: [], min_approvals: 1, approval_mode: 'unanimous' },
    adr: { required_approvers: [], min_approvals: 1, approval_mode: 'unanimous' },
  } as never)
})

describe('SettingsModal', () => {
  it('renders the tab rail and switches tabs', () => {
    render(<SettingsModal {...props} />)
    expect(screen.getByRole('button', { name: 'Project' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Audit' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Appearance' }))
    expect(screen.getByTestId('settings-panel-appearance')).toBeInTheDocument()
  })

  it('closes on the close button and Escape', () => {
    const onClose = vi.fn()
    render(<SettingsModal {...props} onClose={onClose} />)
    fireEvent.click(screen.getByLabelText('Close settings'))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })

  it('renders nothing when closed', () => {
    render(<SettingsModal {...props} open={false} />)
    expect(screen.queryByRole('button', { name: 'Project' })).not.toBeInTheDocument()
  })
})
