import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { ProjectSection } from '@renderer/components/settings/ProjectSection'

beforeEach(() => {
  vi.mocked(window.signoff.vault.readConfig).mockResolvedValue({
    name: 'demo', alias: '', description: '', admins: ['me@o.c'], created_at: '2026-01-01T00:00:00Z',
  } as never)
  vi.mocked(window.signoff.vault.updateConfig).mockResolvedValue({
    name: 'demo', alias: 'Demo App', description: 'notes', admins: ['me@o.c'], created_at: '2026-01-01T00:00:00Z',
  } as never)
})

describe('ProjectSection', () => {
  it('loads config and saves edits', async () => {
    const onSaved = vi.fn()
    render(<ProjectSection mode="edit" vaultPath="/v" onSaved={onSaved} />)
    await waitFor(() => expect(screen.getByDisplayValue('demo')).toBeInTheDocument())
    fireEvent.change(screen.getByLabelText('Alias'), { target: { value: 'Demo App' } })
    fireEvent.click(screen.getByRole('button', { name: /save/i }))
    await waitFor(() => expect(window.signoff.vault.updateConfig).toHaveBeenCalledWith('/v', expect.objectContaining({ alias: 'Demo App' })))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
  })
})
