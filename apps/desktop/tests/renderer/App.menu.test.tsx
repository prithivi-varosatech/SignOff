import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, act, fireEvent, waitFor } from '@testing-library/react'
import { App } from '@renderer/App'
import type { FeatureEntry, MenuCommand } from '@shared/ipc-types'

const userAuth: FeatureEntry = { name: 'user-auth', spec: 'pending', plan: 'not_found', adr: 'not_found', category: null, tags: [], tier: 'standard', ticket: null, paths: {} }

function menuDispatch(): (command: MenuCommand) => void {
  const calls = vi.mocked(window.signoff.menu.onAction).mock.calls
  const cb = calls[0]?.[0]
  if (!cb) throw new Error('App never subscribed to menu actions')
  return cb
}

beforeEach(() => {
  vi.clearAllMocks()
  window.localStorage.clear()
  vi.mocked(window.signoff.menu.onAction).mockReturnValue(() => {})
  vi.mocked(window.signoff.vault.list).mockResolvedValue([
    { name: 'project-alpha', path: '/vault', last_opened: '2026-06-30T00:00:00Z' },
  ])
  vi.mocked(window.signoff.vault.sync).mockResolvedValue(undefined)
  vi.mocked(window.signoff.vault.push).mockResolvedValue({ ok: true } as never)
  vi.mocked(window.signoff.vault.getRemote).mockResolvedValue(null)
  vi.mocked(window.signoff.vault.status).mockResolvedValue({ branch: 'main', tracking: null, ahead: 0, behind: 0 })
  vi.mocked(window.signoff.vault.author).mockResolvedValue({ name: 'Dev', email: 'dev@org.com' })
  vi.mocked(window.signoff.vault.readConfig).mockResolvedValue({
    name: 'project-alpha', alias: '', description: '', admins: [], created_at: '2026-01-01T00:00:00Z',
  } as never)
  vi.mocked(window.signoff.vault.selectDirectory).mockResolvedValue(null)
  vi.mocked(window.signoff.features.list).mockResolvedValue([userAuth])
  vi.mocked(window.signoff.project.readClaudeMd).mockResolvedValue(null)
  vi.mocked(window.signoff.workflows.read).mockResolvedValue({} as never)
})

async function openProject(): Promise<void> {
  render(<App />)
  fireEvent.click(await screen.findByText('project-alpha'))
  await screen.findByText('User Auth')
}

describe('App: native menu commands', () => {
  it('reports vaultOpen=false before a vault is open and true after', async () => {
    await openProject()
    const states = vi.mocked(window.signoff.menu.setState).mock.calls.map((c) => c[0])
    expect(states[0]).toEqual({ vaultOpen: false })
    expect(states[states.length - 1]).toEqual({ vaultOpen: true })
  })

  it('menu sync triggers a vault sync', async () => {
    await openProject()
    act(() => menuDispatch()('sync'))
    await waitFor(() => expect(window.signoff.vault.sync).toHaveBeenCalledWith('/vault'))
  })

  it('menu push pushes the vault and toasts on success', async () => {
    await openProject()
    act(() => menuDispatch()('push'))
    await waitFor(() => expect(window.signoff.vault.push).toHaveBeenCalledWith('/vault'))
    await screen.findByText('Pushed to GitHub')
  })

  it('menu connect-claude connects and toasts the settings path', async () => {
    await openProject()
    act(() => menuDispatch()('connect-claude'))
    await waitFor(() => expect(window.signoff.vault.connectClaude).toHaveBeenCalledWith('/vault'))
    await screen.findByText(/\.claude\/settings\.json/)
  })

  it('menu open-vault opens the directory picker', async () => {
    await openProject()
    act(() => menuDispatch()('open-vault'))
    await waitFor(() => expect(window.signoff.vault.selectDirectory).toHaveBeenCalledTimes(1))
  })

  it('menu close-vault returns to the vault switcher', async () => {
    await openProject()
    act(() => menuDispatch()('close-vault'))
    await screen.findByText('Set up in a project')
  })

  it('menu new-vault closes the vault and auto-starts setup', async () => {
    await openProject()
    act(() => menuDispatch()('new-vault'))
    await waitFor(() => expect(window.signoff.vault.selectDirectory).toHaveBeenCalledTimes(1))
  })

  it('a later plain Close Vault does not spuriously reopen the picker after a prior New Vault', async () => {
    await openProject()

    // File > New Vault… closes the vault and auto-starts the setup flow once.
    act(() => menuDispatch()('new-vault'))
    await waitFor(() => expect(window.signoff.vault.selectDirectory).toHaveBeenCalledTimes(1))

    // The picker was cancelled (mocked to resolve null); reopen the same project.
    fireEvent.click(await screen.findByText('project-alpha'))
    await screen.findByText('User Auth')

    // A plain Close Vault should NOT re-trigger the setup flow: the switcher's
    // mount-effect must see a reset counter, not the stale one from New Vault.
    act(() => menuDispatch()('close-vault'))
    await screen.findByText('Set up in a project')
    expect(window.signoff.vault.selectDirectory).toHaveBeenCalledTimes(1)
  })

  it('menu settings opens the Settings modal', async () => {
    await openProject()
    act(() => menuDispatch()('settings'))
    await screen.findByRole('dialog', { name: 'Settings' })
  })
})
