import React, { useEffect, useRef, useState } from 'react'
import type { VaultInfo } from '@shared/ipc-types'
import { Logo } from './Logo'
import { SetupWizard } from './SetupWizard'

interface Props {
  onVaultSelected: (vaultPath: string, vaultName: string) => void
  /** Increment to auto-start the "Set up in a project" flow (File > New Vault…). */
  createRequest?: number
}

export function VaultSwitcher({ onVaultSelected, createRequest = 0 }: Props): React.ReactElement {
  const [vaults, setVaults] = useState<VaultInfo[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [setupDir, setSetupDir] = useState<string | null>(null)
  const [cloneOpen, setCloneOpen] = useState(false)
  const [cloneUrl, setCloneUrl] = useState('')
  const busyRef = useRef(false)

  useEffect(() => {
    window.signoff.vault
      .list()
      .then(setVaults)
      .catch((e) => {
        // Escape the "Loading…" state on failure: show an empty list + error
        // rather than spinning forever.
        setVaults([])
        setError(`Couldn't load your projects: ${e instanceof Error ? e.message : String(e)}`)
      })
  }, [])

  // File > New Vault… lands here (possibly right after the vault was closed):
  // each increment starts the setup flow exactly once.
  useEffect(() => {
    if (createRequest > 0) void handleSetupClick()
    // handleSetupClick is stable in behavior; re-running only on the counter is intended.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createRequest])

  async function handleOpenVault(): Promise<void> {
    setError(null)
    try {
      const dir = await window.signoff.vault.selectDirectory()
      if (!dir) return
      const vault = await window.signoff.vault.openExisting(dir)
      onVaultSelected(vault.path, vault.name)
    } catch (e) {
      setError(`Couldn't open that folder: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  async function handleRemove(vaultPath: string): Promise<void> {
    await window.signoff.vault.remove(vaultPath)
    setVaults((prev) => (prev ? prev.filter((v) => v.path !== vaultPath) : prev))
  }

  async function handleSetupClick(): Promise<void> {
    setError(null)
    const dir = await window.signoff.vault.selectDirectory()
    if (!dir) return
    setSetupDir(dir)
  }

  function handleCancelSetup(): void {
    setSetupDir(null)
    setError(null)
  }

  function handleCloneClick(): void {
    setCloneOpen(true)
    setCloneUrl('')
    setError(null)
  }

  function handleCancelClone(): void {
    setCloneOpen(false)
    setCloneUrl('')
    setError(null)
  }

  async function handleConfirmClone(): Promise<void> {
    if (busyRef.current) return
    const url = cloneUrl.trim()
    if (!url) return
    setError(null)
    busyRef.current = true
    setBusy(true)
    try {
      const dir = await window.signoff.vault.selectDirectory()
      if (!dir) return
      const vault = await window.signoff.vault.clone(url, dir)
      setCloneOpen(false)
      onVaultSelected(vault.path, vault.name)
    } catch (e) {
      setError(`Clone failed: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  if (vaults === null) {
    return <div className="min-h-screen grid place-items-center text-sm text-fg/40">Loading…</div>
  }

  return (
    <div className="min-h-screen bg-app flex flex-col items-center justify-center p-8">
      <div className="w-full max-w-md">
        <div className="flex items-center gap-3.5 mb-1">
          <Logo size={56} />
          <h1
            className="text-[42px] leading-none text-fg pr-1"
            style={{ fontFamily: "'SignPainter', 'SignPainter-HouseScript', 'Brush Script MT', cursive", fontWeight: 700 }}
          >
            SignOff
          </h1>
        </div>
        <p className="text-fg/50 text-[14px] mb-8 pl-0.5">
          Review and approve specs &amp; plans before the code gets written.
        </p>

        {vaults.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-surface/60 px-5 py-8 text-center mb-5">
            <p className="text-[13.5px] text-fg/55">
              No projects yet. Set SignOff up in a project, or open an existing vault.
            </p>
          </div>
        ) : (
          <div className="mb-5">
            <h2 className="text-[11px] font-semibold text-fg/45 mb-2">Recent projects</h2>
            <ul className="bg-surface border border-border rounded-xl shadow-panel overflow-hidden">
              {vaults.map((v) => (
                <li key={v.path} className="group/row relative border-b border-border last:border-b-0">
                  <button
                    onClick={() => onVaultSelected(v.path, v.name)}
                    className="w-full text-left pl-4 pr-10 py-3 hover:bg-app transition-colors flex items-center gap-3"
                  >
                    <span className="grid place-items-center w-8 h-8 rounded-lg bg-iris-soft text-iris text-[13px] font-semibold shrink-0">
                      {v.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="min-w-0">
                      <span className="block font-medium text-[14px] text-fg truncate">{v.name}</span>
                      <span className="block text-[11.5px] text-fg/40 font-mono truncate">{v.path}</span>
                    </span>
                  </button>
                  <button
                    onClick={() => handleRemove(v.path)}
                    aria-label={`Remove ${v.name} from recent projects`}
                    title="Remove from recent projects"
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 grid place-items-center rounded-md text-fg/30 hover:text-fg hover:bg-border opacity-0 group-hover/row:opacity-100 focus:opacity-100 transition"
                  >
                    <svg viewBox="0 0 12 12" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="1.5">
                      <path d="M2 2l8 8M10 2l-8 8" strokeLinecap="round" />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {setupDir !== null ? (
          <SetupWizard dir={setupDir} onCancel={handleCancelSetup} onCreated={(p, n) => onVaultSelected(p, n)} />
        ) : busy ? (
          <div className="rounded-xl border border-border bg-surface/60 px-5 py-6">
            <p className="text-[13px] text-fg/50 text-center">Setting up…</p>
          </div>
        ) : cloneOpen ? (
          <div className="rounded-xl border border-border bg-surface px-5 py-5 flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <label htmlFor="clone-url" className="text-[11px] font-semibold text-fg/50">
                Git URL
              </label>
              <input
                id="clone-url"
                aria-label="Git URL"
                type="text"
                placeholder="Git URL (e.g. git@github.com:org/repo.git)"
                value={cloneUrl}
                onChange={(e) => setCloneUrl(e.target.value)}
                className="w-full rounded-lg border border-border bg-surface text-fg/80 px-3 py-2 text-[13px] focus:outline-none focus:ring-1 focus:ring-iris"
                autoFocus
              />
              <p className="text-[11.5px] text-fg/40 leading-snug">
                Paste a git URL to clone an existing Signoff vault, then choose a destination folder.
              </p>
            </div>
            <div className="flex gap-2.5">
              <button
                onClick={handleConfirmClone}
                disabled={busy || !cloneUrl.trim()}
                className="flex-1 px-4 py-2.5 rounded-lg bg-iris text-white text-[13px] font-semibold hover:bg-iris-ink active:brightness-95 disabled:opacity-50 transition"
              >
                Clone
              </button>
              <button
                onClick={handleCancelClone}
                className="flex-1 px-4 py-2.5 rounded-lg border border-border bg-surface text-fg/80 text-[13px] font-medium hover:bg-app transition"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex gap-2.5">
              <button
                onClick={handleSetupClick}
                disabled={busy}
                className="flex-1 px-4 py-2.5 rounded-lg bg-iris text-white text-[13px] font-semibold hover:bg-iris-ink active:brightness-95 disabled:opacity-50 transition"
              >
                Set up in a project
              </button>
              <button
                onClick={handleOpenVault}
                disabled={busy}
                className="flex-1 px-4 py-2.5 rounded-lg border border-border bg-surface text-fg/80 text-[13px] font-medium hover:bg-app disabled:opacity-50 transition"
              >
                Open
              </button>
            </div>
            <div className="mt-2.5">
              <button
                onClick={handleCloneClick}
                disabled={busy}
                className="w-full px-4 py-2.5 rounded-lg border border-border bg-surface text-fg/80 text-[13px] font-medium hover:bg-app disabled:opacity-50 transition"
              >
                Clone a vault
              </button>
            </div>
            <p className="mt-3 text-[12px] text-fg/40 leading-relaxed">
              Setup picks your project folder and creates a{' '}
              <span className="font-mono text-fg/60">.signoff/</span> vault inside it — its own git repo,
              kept out of the project&apos;s own git.
            </p>
          </>
        )}

        {error && (
          <p className="mt-3 text-[12.5px] text-stop bg-stop-soft border border-stop/20 rounded-lg px-3 py-2">
            {error}
          </p>
        )}
      </div>
    </div>
  )
}
