import React, { useEffect, useState } from 'react'
import { ProjectSection } from './settings/ProjectSection'
import { ReviewersSection } from './settings/ReviewersSection'
import { GitRemoteSection } from './settings/GitRemoteSection'
import { AppearanceSection } from './settings/AppearanceSection'
import { SyncSection } from './settings/SyncSection'
import { AuditSection } from './settings/AuditSection'

type TabKey = 'project' | 'reviewers' | 'git' | 'appearance' | 'sync' | 'audit'
const TABS: { key: TabKey; label: string }[] = [
  { key: 'project', label: 'Project' },
  { key: 'reviewers', label: 'Reviewers' },
  { key: 'git', label: 'Git & Remote' },
  { key: 'appearance', label: 'Appearance' },
  { key: 'sync', label: 'Sync' },
  { key: 'audit', label: 'Audit' },
]

export interface SettingsModalProps {
  vaultPath: string
  vaultName: string
  open: boolean
  onClose: () => void
  onConfigChanged?: () => void
  theme: 'light' | 'dark'
  onSetTheme: (t: 'light' | 'dark') => void
  autoSyncMs: number
  onSetAutoSync: (ms: number) => void
}

export function SettingsModal(props: SettingsModalProps): React.ReactElement | null {
  const { open, onClose } = props
  const [tab, setTab] = useState<TabKey>('project')
  // Admin status + resolved author email, computed on open. Shared by the
  // Reviewers tab and (Task 11) the Git & Remote tab.
  const [me, setMe] = useState<{ email: string; isAdmin: boolean }>({ email: '', isAdmin: true })

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  useEffect(() => {
    if (!open) return
    let alive = true
    Promise.all([window.signoff.vault.author(props.vaultPath), window.signoff.vault.readConfig(props.vaultPath)])
      .then(([a, c]) => {
        if (!alive) return
        const admins = c.admins ?? []
        setMe({ email: a.email, isAdmin: admins.length === 0 || admins.includes(a.email) })
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [open, props.vaultPath])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-fg/40 p-6" onClick={onClose}>
      <div
        role="dialog" aria-modal="true" aria-label="Settings"
        className="w-[720px] max-w-full h-[560px] max-h-full flex flex-col rounded-2xl border border-border bg-surface shadow-panel overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-center justify-between px-4 h-12 border-b border-border">
          <span className="text-[14px] font-semibold text-fg">Settings — {props.vaultName}</span>
          <button aria-label="Close settings" onClick={onClose}
            className="w-7 h-7 grid place-items-center rounded-md text-muted hover:text-fg hover:bg-app">
            <svg viewBox="0 0 12 12" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M2 2l8 8M10 2l-8 8" strokeLinecap="round" /></svg>
          </button>
        </header>
        <div className="flex flex-1 min-h-0">
          <nav className="w-40 shrink-0 border-r border-border p-2 space-y-0.5">
            {TABS.map((t) => (
              <button key={t.key} onClick={() => setTab(t.key)}
                className={`w-full text-left text-[13px] px-2.5 py-1.5 rounded-md transition-colors ${
                  tab === t.key ? 'bg-iris-soft text-iris-ink font-semibold' : 'text-fg/70 hover:bg-app'
                }`}>
                {t.label}
              </button>
            ))}
          </nav>
          <div className="flex-1 min-w-0 overflow-y-auto p-5" data-testid={`settings-panel-${tab}`}>
            {/* Placeholder bodies for tabs not yet implemented — replaced in later tasks. */}
            {tab === 'project' && (
              <ProjectSection mode="edit" vaultPath={props.vaultPath} onSaved={props.onConfigChanged} />
            )}
            {tab === 'reviewers' && (
              <ReviewersSection
                vaultPath={props.vaultPath}
                isAdmin={me.isAdmin}
                currentEmail={me.email}
                onChanged={props.onConfigChanged}
              />
            )}
            {tab === 'git' && <GitRemoteSection vaultPath={props.vaultPath} isAdmin={me.isAdmin} />}
            {tab === 'appearance' && (
              <AppearanceSection theme={props.theme} onSetTheme={props.onSetTheme} />
            )}
            {tab === 'sync' && (
              <SyncSection autoSyncMs={props.autoSyncMs} onSetAutoSync={props.onSetAutoSync} />
            )}
            {tab === 'audit' && <AuditSection vaultPath={props.vaultPath} />}
          </div>
        </div>
      </div>
    </div>
  )
}
