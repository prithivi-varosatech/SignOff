import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { AuditSection } from '@renderer/components/settings/AuditSection'

const entries = [
  { v: 1, session_id: null, ts: '2026-07-01T10:00:00Z', actor: 'me@o.c', feature: 'f1', repo: 'r', source: 'gate', tool: 'publish', decision: 'allow' },
  { v: 1, session_id: null, ts: '2026-07-01T10:01:00Z', actor: 'lead@o.c', feature: 'f2', repo: 'r', source: 'mcp', tool: 'check', decision: 'block' },
]
beforeEach(() => { vi.mocked(window.signoff.audit.read).mockResolvedValue(entries as never) })

describe('AuditSection', () => {
  it('lists all entries and filters by decision', async () => {
    render(<AuditSection vaultPath="/v" />)
    await waitFor(() => expect(screen.getByText('publish')).toBeInTheDocument())
    expect(screen.getByText('check')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^block$/i }))
    expect(screen.queryByText('publish')).not.toBeInTheDocument()
    expect(screen.getByText('check')).toBeInTheDocument()
  })
  it('reads project-wide (no feature arg)', async () => {
    render(<AuditSection vaultPath="/v" />)
    await waitFor(() => expect(window.signoff.audit.read).toHaveBeenCalledWith('/v'))
  })
})
