import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { MyQueueView } from '@renderer/components/MyQueueView'
import type { QueueAggregate } from '@shared/ipc-types'

const aggregate: QueueAggregate = {
  reviewQueue: [
    {
      feature: 'user-auth', type: 'spec', status: 'pending', stale: false,
      created_at: '2026-07-01T00:00:00.000Z', first_reviewed_at: null, last_activity_at: '2026-07-01T00:00:00.000Z',
      vaultPath: '/vaults/alpha/.signoff', vaultName: 'alpha',
    },
  ],
  mySubmissions: [
    {
      feature: 'billing', type: 'plan', status: 'rejected', stale: false,
      created_at: '2026-06-28T00:00:00.000Z', first_reviewed_at: '2026-06-29T00:00:00.000Z', last_activity_at: '2026-06-30T00:00:00.000Z',
      vaultPath: '/vaults/beta/.signoff', vaultName: 'beta',
    },
  ],
  activity: [{ email: 'dev@org.com', approved: 3, changes_requested: 1, submitted: 5 }],
  unreachableVaults: [],
}

beforeEach(() => {
  vi.resetAllMocks()
})

describe('MyQueueView', () => {
  it('shows a loading state before data arrives', () => {
    vi.mocked(window.signoff.queue.getAggregate).mockReturnValue(new Promise(() => {}))
    render(<MyQueueView onOpenDocument={() => {}} />)
    expect(screen.getByText(/loading/i)).toBeInTheDocument()
  })

  it('renders both queue sections and the team activity table', async () => {
    vi.mocked(window.signoff.queue.getAggregate).mockResolvedValue(aggregate)
    render(<MyQueueView onOpenDocument={() => {}} />)

    await waitFor(() => screen.getByText(/needs your review/i))
    expect(screen.getByText(/alpha \/ user-auth \/ spec/)).toBeInTheDocument()
    expect(screen.getByText(/beta \/ billing \/ plan/)).toBeInTheDocument()
    expect(screen.getByText('dev@org.com')).toBeInTheDocument()
  })

  it("calls onOpenDocument with the row's vault info when clicked", async () => {
    vi.mocked(window.signoff.queue.getAggregate).mockResolvedValue(aggregate)
    const onOpenDocument = vi.fn()
    render(<MyQueueView onOpenDocument={onOpenDocument} />)

    await waitFor(() => screen.getByText(/alpha \/ user-auth \/ spec/))
    fireEvent.click(screen.getByText(/alpha \/ user-auth \/ spec/))
    expect(onOpenDocument).toHaveBeenCalledWith('/vaults/alpha/.signoff', 'alpha', 'user-auth', 'spec')
  })

  it('shows an empty-state message when a section has no items', async () => {
    vi.mocked(window.signoff.queue.getAggregate).mockResolvedValue({ ...aggregate, reviewQueue: [] })
    render(<MyQueueView onOpenDocument={() => {}} />)
    await waitFor(() => screen.getByText(/nothing waiting on you/i))
  })

  it('shows unreachable vaults as an inline notice', async () => {
    vi.mocked(window.signoff.queue.getAggregate).mockResolvedValue({ ...aggregate, unreachableVaults: ['gamma'] })
    render(<MyQueueView onOpenDocument={() => {}} />)
    await waitFor(() => screen.getByText(/gamma/))
  })

  it('shows an error message when getAggregate rejects', async () => {
    vi.mocked(window.signoff.queue.getAggregate).mockRejectedValue(new Error('network error'))
    render(<MyQueueView onOpenDocument={() => {}} />)
    await waitFor(() => screen.getByText('Could not load your queue.'))
  })
})
