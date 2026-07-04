import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { SetupWizard } from '@renderer/components/SetupWizard'

beforeEach(() => {
  vi.mocked(window.signoff.vault.create).mockResolvedValue({ path: '/v/.signoff', name: 'proj' } as never)
  vi.mocked(window.signoff.vault.updateConfig).mockResolvedValue({ name: 'proj', created_at: 'x' } as never)
  vi.mocked(window.signoff.vault.connectRemote).mockResolvedValue({ ok: true } as never)
  vi.mocked(window.signoff.vault.onSetupProgress).mockReturnValue(() => {})
})

describe('SetupWizard', () => {
  it('walks the steps and creates the vault with metadata', async () => {
    const onCreated = vi.fn()
    render(<SetupWizard dir="/path/proj" onCancel={() => {}} onCreated={onCreated} />)
    // Step 1: name defaults to basename
    expect(screen.getByDisplayValue('proj')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Alias'), { target: { value: 'Proj App' } })
    fireEvent.click(screen.getByRole('button', { name: /next/i }))       // → Reviewers
    fireEvent.click(screen.getByRole('button', { name: /next/i }))       // → Remote
    fireEvent.click(screen.getByRole('button', { name: /create/i }))     // finish
    await waitFor(() => expect(window.signoff.vault.create).toHaveBeenCalledWith('/path/proj', 'proj', expect.any(Array)))
    await waitFor(() => expect(window.signoff.vault.updateConfig).toHaveBeenCalledWith('/v/.signoff', expect.objectContaining({ alias: 'Proj App' })))
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('/v/.signoff', 'proj'))
  })

  it('requires a name to leave step 1', async () => {
    render(<SetupWizard dir="/path/proj" onCancel={() => {}} onCreated={() => {}} />)
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: /next/i }))
    // still on step 1 — approvers field (step 2) should not be present
    expect(screen.queryByLabelText(/approvers/i)).not.toBeInTheDocument()
  })

  it('supports going back and cancel', async () => {
    const onCancel = vi.fn()
    render(<SetupWizard dir="/path/proj" onCancel={onCancel} onCreated={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /next/i })) // → Reviewers
    expect(screen.getByLabelText(/approvers/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /back/i })) // → Project
    expect(screen.getByLabelText('Name')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /cancel/i }))
    expect(onCancel).toHaveBeenCalled()
  })

  it('parses approvers from comma/newline separated textarea', async () => {
    render(<SetupWizard dir="/path/proj" onCancel={() => {}} onCreated={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /next/i })) // → Reviewers
    fireEvent.change(screen.getByLabelText(/approvers/i), {
      target: { value: 'a@x.com, b@x.com\nc@x.com' },
    })
    fireEvent.click(screen.getByRole('button', { name: /next/i })) // → Remote
    fireEvent.click(screen.getByRole('button', { name: /create/i }))
    await waitFor(() =>
      expect(window.signoff.vault.create).toHaveBeenCalledWith('/path/proj', 'proj', ['a@x.com', 'b@x.com', 'c@x.com'])
    )
  })

  it('connects a remote when a URL is provided on step 3', async () => {
    render(<SetupWizard dir="/path/proj" onCancel={() => {}} onCreated={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /next/i })) // → Reviewers
    fireEvent.click(screen.getByRole('button', { name: /next/i })) // → Remote
    fireEvent.change(screen.getByLabelText(/git url/i), {
      target: { value: 'git@github.com:o/p.git' },
    })
    fireEvent.click(screen.getByRole('button', { name: /create/i }))
    await waitFor(() =>
      expect(window.signoff.vault.connectRemote).toHaveBeenCalledWith('/v/.signoff', 'git@github.com:o/p.git')
    )
  })

  it('surfaces a non-fatal warning when connectRemote fails but still finishes', async () => {
    vi.mocked(window.signoff.vault.connectRemote).mockResolvedValue({ ok: false, error: 'boom' } as never)
    const onCreated = vi.fn()
    render(<SetupWizard dir="/path/proj" onCancel={() => {}} onCreated={onCreated} />)
    fireEvent.click(screen.getByRole('button', { name: /next/i }))
    fireEvent.click(screen.getByRole('button', { name: /next/i }))
    fireEvent.change(screen.getByLabelText(/git url/i), {
      target: { value: 'git@github.com:o/p.git' },
    })
    fireEvent.click(screen.getByRole('button', { name: /create/i }))
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('/v/.signoff', 'proj'))
    expect(screen.getByText(/boom/i)).toBeInTheDocument()
  })

  it('shows e.message (never .code) when create throws', async () => {
    vi.mocked(window.signoff.vault.create).mockRejectedValue(
      Object.assign(new Error('disk full'), { code: 'ENOSPC' })
    )
    render(<SetupWizard dir="/path/proj" onCancel={() => {}} onCreated={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /next/i }))
    fireEvent.click(screen.getByRole('button', { name: /next/i }))
    fireEvent.click(screen.getByRole('button', { name: /create/i }))
    await waitFor(() => expect(screen.getByText(/disk full/i)).toBeInTheDocument())
    expect(screen.queryByText(/ENOSPC/)).not.toBeInTheDocument()
  })

  it('shows a step indicator', () => {
    render(<SetupWizard dir="/path/proj" onCancel={() => {}} onCreated={() => {}} />)
    expect(screen.getByText(/step 1\/3/i)).toBeInTheDocument()
  })
})
