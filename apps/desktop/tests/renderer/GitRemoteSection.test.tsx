import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { GitRemoteSection } from '@renderer/components/settings/GitRemoteSection'

beforeEach(() => {
  vi.mocked(window.signoff.vault.getRemote).mockResolvedValue(null as never)
  vi.mocked(window.signoff.vault.syncState).mockResolvedValue({ branch: 'main', hasRemote: false, hasUpstream: false, ahead: 0, behind: 0 } as never)
  vi.mocked(window.signoff.vault.connectRemote).mockResolvedValue({ ok: true } as never)
})

describe('GitRemoteSection', () => {
  it('non-admin cannot connect a remote', async () => {
    render(<GitRemoteSection vaultPath="/v" isAdmin={false} />)
    await waitFor(() => expect(screen.getByText(/no remote/i)).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: /connect/i })).not.toBeInTheDocument()
  })
  it('admin can connect a remote', async () => {
    render(<GitRemoteSection vaultPath="/v" isAdmin />)
    await waitFor(() => expect(screen.getByRole('button', { name: /connect/i })).toBeInTheDocument())
    fireEvent.change(screen.getByLabelText(/git url/i), { target: { value: 'https://x/y.git' } })
    fireEvent.click(screen.getByRole('button', { name: /connect/i }))
    await waitFor(() => expect(window.signoff.vault.connectRemote).toHaveBeenCalledWith('/v', 'https://x/y.git'))
  })
})
