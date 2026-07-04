import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { ReviewersSection } from '@renderer/components/settings/ReviewersSection'

beforeEach(() => {
  vi.mocked(window.signoff.vault.readConfig).mockResolvedValue({ name: 'd', admins: ['me@o.c'], created_at: 'x' } as never)
  vi.mocked(window.signoff.workflows.read).mockResolvedValue({
    spec: { required_approvers: ['me@o.c'], min_approvals: 0, approval_mode: 'unanimous' },
    plan: { required_approvers: ['me@o.c'], min_approvals: 0, approval_mode: 'unanimous' },
    adr:  { required_approvers: ['me@o.c'], min_approvals: 0, approval_mode: 'unanimous' },
  } as never)
  vi.mocked(window.signoff.workflows.write).mockResolvedValue(undefined as never)
  vi.mocked(window.signoff.vault.updateConfig).mockResolvedValue({ name: 'd', admins: ['me@o.c'], created_at: 'x' } as never)
})

describe('ReviewersSection', () => {
  it('non-admin sees a read-only notice', async () => {
    render(<ReviewersSection vaultPath="/v" isAdmin={false} currentEmail="x@o.c" />)
    await waitFor(() => expect(screen.getByText(/only admins can change this/i)).toBeInTheDocument())
  })
  it('admin can save the simple approver list', async () => {
    render(<ReviewersSection vaultPath="/v" isAdmin currentEmail="me@o.c" />)
    await waitFor(() => expect(screen.getByRole('button', { name: /save reviewers/i })).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /save reviewers/i }))
    await waitFor(() => expect(window.signoff.workflows.write).toHaveBeenCalled())
  })
})
