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
    await waitFor(() => expect(window.signoff.vault.create).toHaveBeenCalledWith('/path/proj', 'proj', expect.any(Object)))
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
    expect(screen.getByLabelText('Approvers')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /back/i })) // → Project
    expect(screen.getByLabelText('Name')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /cancel/i }))
    expect(onCancel).toHaveBeenCalled()
  })

  it('parses approvers from comma/newline separated textarea', async () => {
    render(<SetupWizard dir="/path/proj" onCancel={() => {}} onCreated={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /next/i })) // → Reviewers
    fireEvent.change(screen.getByLabelText('Approvers'), {
      target: { value: 'a@x.com, b@x.com\nc@x.com' },
    })
    fireEvent.click(screen.getByRole('button', { name: /next/i })) // → Remote
    fireEvent.click(screen.getByRole('button', { name: /create/i }))
    await waitFor(() =>
      expect(window.signoff.vault.create).toHaveBeenCalledWith('/path/proj', 'proj', {
        spec: ['a@x.com', 'b@x.com', 'c@x.com'],
        plan: ['a@x.com', 'b@x.com', 'c@x.com'],
        adr: ['a@x.com', 'b@x.com', 'c@x.com'],
      })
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

describe('per-type approvers', () => {
  it('toggling split seeds per-type fields from the shared value', async () => {
    render(<SetupWizard dir="/path/proj" onCancel={() => {}} onCreated={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /next/i })) // → Reviewers
    fireEvent.change(screen.getByLabelText('Approvers'), { target: { value: 'a@x.com' } })
    fireEvent.click(screen.getByLabelText(/different approvers per document type/i))
    expect(screen.getByLabelText('Spec approvers')).toHaveValue('a@x.com')
    expect(screen.getByLabelText('Plan approvers')).toHaveValue('a@x.com')
    expect(screen.getByLabelText('ADR approvers')).toHaveValue('a@x.com')
    // shared field is replaced while split
    expect(screen.queryByLabelText('Approvers')).not.toBeInTheDocument()
  })

  it('creates with distinct per-type lists when split', async () => {
    render(<SetupWizard dir="/path/proj" onCancel={() => {}} onCreated={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /next/i })) // → Reviewers
    fireEvent.click(screen.getByLabelText(/different approvers per document type/i))
    fireEvent.change(screen.getByLabelText('Spec approvers'), { target: { value: 'arch@x.com' } })
    fireEvent.change(screen.getByLabelText('Plan approvers'), { target: { value: 'lead@x.com' } })
    fireEvent.change(screen.getByLabelText('ADR approvers'), { target: { value: 'adr@x.com' } })
    fireEvent.click(screen.getByRole('button', { name: /next/i })) // → Remote
    fireEvent.click(screen.getByRole('button', { name: /create/i }))
    await waitFor(() =>
      expect(window.signoff.vault.create).toHaveBeenCalledWith('/path/proj', 'proj', {
        spec: ['arch@x.com'],
        plan: ['lead@x.com'],
        adr: ['adr@x.com'],
      })
    )
  })

  it('unchecking split returns to the shared field with its last value', async () => {
    render(<SetupWizard dir="/path/proj" onCancel={() => {}} onCreated={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /next/i })) // → Reviewers
    fireEvent.change(screen.getByLabelText('Approvers'), { target: { value: 'a@x.com' } })
    const toggle = screen.getByLabelText(/different approvers per document type/i)
    fireEvent.click(toggle) // split on
    fireEvent.click(toggle) // split off
    expect(screen.getByLabelText('Approvers')).toHaveValue('a@x.com')
  })
})
