import React, { useCallback, useEffect, useState } from 'react'
import type { GitErrorKind, SyncState } from '@shared/ipc-types'

export interface GitRemoteSectionProps {
  vaultPath: string
  isAdmin: boolean
}

function errorMsg(error: string | undefined, errorKind: GitErrorKind | undefined): string {
  if (errorKind === 'auth') {
    return "Couldn't authenticate — run `gh auth login` or add an SSH key, then retry."
  }
  return error ?? 'Unknown error'
}

export function GitRemoteSection({ vaultPath, isAdmin }: GitRemoteSectionProps): React.ReactElement {
  const [remote, setRemote] = useState<string | null>(null)
  const [syncState, setSyncState] = useState<SyncState | null>(null)
  const [connectUrl, setConnectUrl] = useState('')
  const [busy, setBusy] = useState<'connect' | 'push' | 'publish' | null>(null)
  const [connectError, setConnectError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    const [r, s] = await Promise.all([
      window.signoff.vault.getRemote(vaultPath),
      window.signoff.vault.syncState(vaultPath),
    ])
    setRemote(r)
    setSyncState(s)
  }, [vaultPath])

  useEffect(() => {
    let alive = true
    Promise.all([window.signoff.vault.getRemote(vaultPath), window.signoff.vault.syncState(vaultPath)])
      .then(([r, s]) => {
        if (!alive) return
        setRemote(r)
        setSyncState(s)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [vaultPath])

  async function handleConnect(): Promise<void> {
    setBusy('connect')
    setConnectError(null)
    try {
      const r = await window.signoff.vault.connectRemote(vaultPath, connectUrl)
      if (r.ok) {
        setConnectUrl('')
        await refresh()
      } else {
        setConnectError(errorMsg(r.error, r.errorKind))
      }
    } catch (e) {
      setConnectError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  async function handlePush(): Promise<void> {
    setBusy('push')
    setNote(null)
    try {
      const r = await window.signoff.vault.push(vaultPath)
      setNote(r.ok ? 'Pushed to remote.' : `Push failed: ${errorMsg(r.error, r.errorKind)}`)
    } catch (e) {
      setNote(`Push failed: ${e instanceof Error ? e.message : String(e)}`)
    }
    await refresh()
    setBusy(null)
  }

  async function handlePublish(): Promise<void> {
    setBusy('publish')
    setNote(null)
    try {
      const r = await window.signoff.vault.publishBranch(vaultPath)
      setNote(r.ok ? 'Published branch & set upstream.' : `Publish failed: ${errorMsg(r.error, r.errorKind)}`)
    } catch (e) {
      setNote(`Publish failed: ${e instanceof Error ? e.message : String(e)}`)
    }
    await refresh()
    setBusy(null)
  }

  const hasRemote = syncState?.hasRemote ?? false
  const hasUpstream = syncState?.hasUpstream ?? false
  const ahead = syncState?.ahead ?? 0
  const behind = syncState?.behind ?? 0

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <h3 className="text-[11px] font-semibold text-fg/45 tracking-wider">Remote</h3>
        <p className="text-[13px] text-fg/80 font-mono truncate">{remote ?? 'No remote'}</p>

        {!hasRemote && isAdmin && (
          <div className="flex items-center gap-2">
            <label className="flex-1 flex flex-col gap-1">
              <span className="text-[11px] font-semibold text-fg/50">Git URL</span>
              <input
                type="text"
                aria-label="Git URL"
                value={connectUrl}
                onChange={(e) => setConnectUrl(e.target.value)}
                placeholder="git@github.com:org/repo.git"
                className="w-full rounded-lg border border-border bg-surface text-fg/80 px-3 py-2 text-[13px] focus:outline-none focus:ring-1 focus:ring-iris"
              />
            </label>
            <button
              onClick={() => void handleConnect()}
              disabled={busy !== null || connectUrl.trim() === ''}
              className="mt-5 px-3 py-2 rounded-lg bg-iris text-white text-[13px] font-semibold hover:brightness-95 disabled:opacity-50 transition"
            >
              {busy === 'connect' ? 'Connecting…' : 'Connect'}
            </button>
          </div>
        )}

        {!hasRemote && !isAdmin && (
          <p className="text-[12.5px] text-fg/60 bg-app border border-border rounded-lg px-3 py-2">
            Only admins can connect a remote repository.
          </p>
        )}

        {connectError && (
          <p className="text-[12.5px] text-stop bg-stop-soft border border-stop/20 rounded-lg px-3 py-2">{connectError}</p>
        )}
      </section>

      {hasRemote && (
        <section className="flex flex-col gap-3">
          <h3 className="text-[11px] font-semibold text-fg/45 tracking-wider">Sync</h3>
          <div className="flex items-center gap-2 text-[12px] text-fg/60">
            <span className="font-mono text-fg/80">{syncState?.branch ?? '—'}</span>
            {hasUpstream ? (
              <span className="flex items-center gap-1.5 text-fg/45">
                <span title="commits to push">↑ {ahead}</span>
                <span title="commits to pull">↓ {behind}</span>
              </span>
            ) : (
              <span className="text-fg/35">no upstream</span>
            )}
          </div>
          <div className="flex items-center gap-3">
            {!hasUpstream ? (
              <button
                onClick={() => void handlePublish()}
                disabled={busy !== null}
                className="px-4 py-2 rounded-lg bg-iris text-white text-[13px] font-semibold hover:brightness-95 disabled:opacity-50 transition"
              >
                {busy === 'publish' ? 'Publishing…' : 'Publish branch'}
              </button>
            ) : (
              <button
                onClick={() => void handlePush()}
                disabled={busy !== null}
                className="px-4 py-2 rounded-lg bg-iris text-white text-[13px] font-semibold hover:brightness-95 disabled:opacity-50 transition"
              >
                {busy === 'push' ? 'Pushing…' : `Push${ahead ? ` (${ahead})` : ''}`}
              </button>
            )}
          </div>
        </section>
      )}

      {note && (
        <p className="text-[12.5px] text-fg/55 bg-app border border-border rounded-lg px-3 py-2">{note}</p>
      )}
    </div>
  )
}
