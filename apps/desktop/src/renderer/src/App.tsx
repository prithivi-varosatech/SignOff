import React, { useCallback, useEffect, useRef, useState } from 'react'
import { VaultSwitcher } from './components/VaultSwitcher'
import { Sidebar } from './components/Sidebar'
import { DocumentPane } from './components/DocumentPane'
import { Inspector } from './components/Inspector'
import { StatusBar } from './components/StatusBar'
import { PanelIcon } from './components/PanelIcon'
import { GitPanel } from './components/GitPanel'
import { CategoryManager } from './components/CategoryManager'
import { SettingsModal } from './components/SettingsModal'
import { useVault } from './hooks/useVault'
import { useAutoSync } from './hooks/useAutoSync'
import { useSeenFeatures } from './hooks/useSeenFeatures'
import { useMenuActions } from './hooks/useMenuActions'
import type { ApprovalRecord, ApprovalStatus, Category, DocumentType, FeatureEntry, ReviewResult, WorkflowConfig } from '@shared/ipc-types'

const DOC_TYPES: DocumentType[] = ['spec', 'plan', 'adr']

type ActionDone = (result?: ReviewResult) => void

export function SelectedDocument({
  vaultPath,
  featureEntry,
  type,
  docTypes,
  categories,
  reloadKey,
  inspectorOpen,
  sidebarOpen,
  onToggleSidebar,
  onSelectType,
  onActionComplete,
  onChanged,
  onManageCategories,
  onRename,
}: {
  vaultPath: string
  featureEntry: FeatureEntry
  type: DocumentType
  docTypes: { type: DocumentType; status: ApprovalStatus | 'not_found' }[]
  categories: Category[]
  /** Bumped on every sync so the open document re-reads its content + record. */
  reloadKey: number
  /** When false, the right-hand Inspector is collapsed out of view. */
  inspectorOpen: boolean
  /** Whether the left sidebar is open (forwarded to DocumentPane's header toggle). */
  sidebarOpen: boolean
  onToggleSidebar: () => void
  onSelectType: (type: DocumentType) => void
  onActionComplete: ActionDone
  onChanged: () => void
  onManageCategories?: () => void
  /** Raised when the reader saves a feature rename from DocumentPane's header. */
  onRename?: (to: string) => Promise<string | null>
}): React.ReactElement {
  const feature = featureEntry.name
  const [record, setRecord] = useState<ApprovalRecord | null | undefined>(undefined)
  const [workflow, setWorkflow] = useState<WorkflowConfig | undefined>(undefined)
  const [missingDiagram, setMissingDiagram] = useState(false)
  const [reload, setReload] = useState(0)
  const [markdown, setMarkdown] = useState('')
  // A comment request from the document (heading button or text selection);
  // the nonce lets the same section be requested twice in a row.
  const [commentReq, setCommentReq] = useState<{ slug: string; text: string; quote?: string; nonce: number } | null>(null)
  // Bumped whenever a comment changes so the document's highlights re-read.
  const [commentsVersion, setCommentsVersion] = useState(0)

  useEffect(() => {
    // `alive` guards against a stale/late response overwriting newer state (or
    // setState after unmount) when vaultPath/feature/type change rapidly.
    let alive = true
    setRecord(undefined)
    Promise.all([
      window.signoff.document.getApproval(vaultPath, feature, type),
      window.signoff.workflows.read(vaultPath),
      window.signoff.document.getStatus(vaultPath, feature, type),
    ])
      .then(([r, w, statusRes]) => {
        if (!alive) return
        setRecord(r)
        setWorkflow(w?.[type])
        setMissingDiagram(statusRes?.missing_diagram === true)
      })
      .catch(() => {
        if (!alive) return
        setRecord(null)
        setWorkflow(undefined)
        setMissingDiagram(false)
      })
    return () => { alive = false }
    // reloadKey: a sync may have pulled a newer record for the open document.
  }, [vaultPath, feature, type, reload, reloadKey])

  useEffect(() => {
    // reloadKey: re-read the markdown after a sync so pulled edits appear in the
    // open pane (the pane no longer stays stale until you switch documents).
    let alive = true
    setMarkdown('')
    window.signoff.document
      .read(vaultPath, feature, type)
      .then((m) => { if (alive) setMarkdown(m) })
      .catch(() => { if (alive) setMarkdown('') })
    return () => { alive = false }
  }, [vaultPath, feature, type, reloadKey])

  // refetch this document's record after an action, then bubble up
  const onDone: ActionDone = (result) => {
    setReload((n) => n + 1)
    onActionComplete(result)
  }

  return (
    <div className="flex-1 flex overflow-hidden min-h-0">
      <DocumentPane
        vaultPath={vaultPath}
        feature={feature}
        type={type}
        docTypes={docTypes}
        onSelectType={onSelectType}
        onSaved={onDone}
        onComment={(r) => setCommentReq((prev) => ({ ...r, nonce: (prev?.nonce ?? 0) + 1 }))}
        commentsVersion={commentsVersion}
        onFocusSection={(slug) => setCommentReq((prev) => ({ slug, text: '', nonce: (prev?.nonce ?? 0) + 1 }))}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={onToggleSidebar}
        onRename={onRename}
      />
      {inspectorOpen && (
        <Inspector
          vaultPath={vaultPath}
          feature={featureEntry}
          type={type}
          docTypes={docTypes}
          categories={categories}
          record={record}
          workflow={workflow}
          missingDiagram={missingDiagram}
          markdown={markdown}
          reloadKey={reloadKey}
          commentRequest={commentReq}
          commentsVersion={commentsVersion}
          onActionComplete={onDone}
          onChanged={onChanged}
          onManageCategories={onManageCategories}
          onCommentsChanged={() => setCommentsVersion((v) => v + 1)}
        />
      )}
    </div>
  )
}

export function App(): React.ReactElement {
  const { state, openVault, closeVault, selectFeature, selectType, refresh } = useVault()
  const [showGit, setShowGit] = useState(false)
  const [managerOpen, setManagerOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [projMeta, setProjMeta] = useState<{ alias?: string; description?: string }>({})
  const [syncing, setSyncing] = useState(false)
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null)
  const [syncKey, setSyncKey] = useState(0)
  const [toast, setToast] = useState<{ text: string; ok: boolean; conflict?: boolean } | null>(null)
  const [autoSyncMs, setAutoSyncMs] = useState<number>(() => {
    // Default to a 5-minute auto-sync on first run so newly published documents
    // appear without a manual pull. An explicit "Off" (stored "0") is respected.
    const stored = localStorage.getItem('signoff.autoSyncMs')
    return stored === null ? 300_000 : Number(stored) || 0
  })
  const [theme, setTheme] = useState<'light' | 'dark'>(
    () => (localStorage.getItem('signoff.theme') === 'dark' ? 'dark' : 'light')
  )
  // Panel visibility — both rails default open, and each choice is remembered.
  const [leftOpen, setLeftOpen] = useState<boolean>(() => localStorage.getItem('signoff.leftOpen') !== '0')
  const [rightOpen, setRightOpen] = useState<boolean>(() => localStorage.getItem('signoff.rightOpen') !== '0')

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    localStorage.setItem('signoff.theme', theme)
  }, [theme])

  // Project alias/description for the sidebar selector — reloaded whenever the
  // vault changes or a sync/config-save bumps syncKey.
  useEffect(() => {
    if (!state?.vaultPath) return
    let alive = true
    window.signoff.vault
      .readConfig(state.vaultPath)
      .then((c) => {
        if (alive) setProjMeta({ alias: c.alias, description: c.description })
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [state?.vaultPath, syncKey])

  useEffect(() => {
    localStorage.setItem('signoff.leftOpen', leftOpen ? '1' : '0')
  }, [leftOpen])
  useEffect(() => {
    localStorage.setItem('signoff.rightOpen', rightOpen ? '1' : '0')
  }, [rightOpen])

  const vaultPath = state?.vaultPath ?? null
  const bump = useCallback(() => setSyncKey((k) => k + 1), [])

  // "New until opened" tracking for sidebar features.
  const { isNew, markSeen } = useSeenFeatures(vaultPath, state?.features.map((f) => f.name) ?? [])
  const onSelectFeature = useCallback(
    (feature: string, type?: DocumentType) => {
      markSeen(feature)
      selectFeature(feature)
      if (type) selectType(type)
    },
    [markSeen, selectFeature, selectType]
  )

  // Single in-flight guard: syncNow, the auto-sync tick, and any other sync
  // trigger all funnel through this. Only one pull+push runs at a time; a
  // concurrent request is skipped (returns false) rather than racing.
  const syncInFlight = useRef(false)
  const runSync = useCallback(async (): Promise<boolean> => {
    if (!vaultPath || syncInFlight.current) return false
    syncInFlight.current = true
    setSyncing(true)
    try {
      try {
        await window.signoff.vault.sync(vaultPath)
      } catch {
        /* surfaced by indicator */
      }
      try {
        await window.signoff.vault.push(vaultPath)
      } catch {
        /* best-effort */
      }
      // Re-list features regardless of pull/push outcome: a new spec may already
      // be in the local manifest (published by the MCP server) even when the
      // remote pull fails, and the in-memory list would otherwise stay stale.
      try {
        await refresh()
      } catch {
        /* keep the last-known list rather than throwing */
      }
      setLastSyncedAt(Date.now())
      bump()
      return true
    } finally {
      setSyncing(false)
      syncInFlight.current = false
    }
  }, [vaultPath, bump, refresh])

  // Auto-sync ticks go through runSync so they skip while a manual/other sync
  // is already running; runSync itself updates lastSyncedAt + bumps.
  useAutoSync(vaultPath, autoSyncMs, runSync)

  const syncNow = useCallback(async () => {
    await runSync()
  }, [runSync])

  const setAutoSync = useCallback((ms: number) => {
    setAutoSyncMs(ms)
    localStorage.setItem('signoff.autoSyncMs', String(ms))
  }, [])

  // --- Native menu commands ---------------------------------------------
  const [newVaultRequest, setNewVaultRequest] = useState(0)
  const vaultIsOpen = state !== null

  // VaultSwitcher unmounts when a vault opens and remounts (fresh mount-effect)
  // when it closes, so a `newVaultRequest` counter left non-zero from an earlier
  // File > New Vault… would spuriously reopen the picker on every later plain
  // Close Vault. Reset it once a vault is open, so it's back at 0 by the time
  // the switcher remounts. Symmetrically, clear a stale Settings-modal flag
  // when the vault closes so it doesn't reappear when the next vault opens.
  useEffect(() => {
    if (vaultIsOpen) {
      setNewVaultRequest(0)
    } else {
      setSettingsOpen(false)
    }
  }, [vaultIsOpen])

  const pushNow = useCallback(async () => {
    if (!vaultPath) return
    const r = await window.signoff.vault.push(vaultPath)
    if (r.ok) {
      setLastSyncedAt(Date.now())
      bump()
      setToast({ text: 'Pushed to GitHub', ok: true })
    } else {
      setToast({ text: r.error ?? 'Push failed', ok: false })
    }
  }, [vaultPath, bump])

  const connectClaudeNow = useCallback(async () => {
    if (!vaultPath) return
    try {
      const r = await window.signoff.vault.connectClaude(vaultPath)
      setToast({ text: `Claude Code connected — ${r.settingsPath}`, ok: true })
    } catch (e) {
      setToast({ text: `Couldn't connect Claude Code: ${e instanceof Error ? e.message : String(e)}`, ok: false })
    }
  }, [vaultPath])

  const openVaultViaDialog = useCallback(async () => {
    try {
      const dir = await window.signoff.vault.selectDirectory()
      if (!dir) return
      const vault = await window.signoff.vault.openExisting(dir)
      openVault(vault.path, vault.name)
    } catch (e) {
      setToast({ text: `Couldn't open that folder: ${e instanceof Error ? e.message : String(e)}`, ok: false })
    }
  }, [openVault])

  useMenuActions(
    {
      'new-vault': () => {
        closeVault()
        setNewVaultRequest((n) => n + 1)
      },
      'open-vault': () => void openVaultViaDialog(),
      'close-vault': closeVault,
      sync: () => void syncNow(),
      push: () => void pushNow(),
      'connect-claude': () => void connectClaudeNow(),
      settings: () => setSettingsOpen(true),
    },
    state !== null
  )

  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(null), 3500)
    return () => clearTimeout(id)
  }, [toast])

  const onActionComplete = useCallback<ActionDone>(
    (result) => {
      refresh()
      bump()
      if (result) {
        if (result.pushed) {
          setLastSyncedAt(Date.now())
          setToast({ text: 'Synced to GitHub', ok: true })
        } else if (result.conflict === true) {
          setToast({ text: "A teammate's changes overlap yours — Resync and redo your action.", ok: false, conflict: true })
        } else {
          setToast({ text: 'Saved — not synced yet', ok: false })
        }
      }
    },
    [refresh, bump]
  )

  if (!state) {
    return <VaultSwitcher onVaultSelected={openVault} createRequest={newVaultRequest} />
  }

  const active = state.active
  const activeEntry = active ? state.features.find((f) => f.name === active.feature) : undefined
  const activeTypes = activeEntry
    ? DOC_TYPES.filter((t) => activeEntry[t] !== 'not_found').map((t) => ({ type: t, status: activeEntry[t] }))
    : []

  return (
    <div className="relative flex flex-col h-screen overflow-hidden bg-app text-fg">
      <div className="flex flex-1 min-h-0">
        {leftOpen && (
          <Sidebar
            vaultName={state.vaultName}
            vaultPath={state.vaultPath}
            features={state.features}
            selected={active}
            onSelect={onSelectFeature}
            onSync={syncNow}
            onOpenVault={openVault}
            onSwitchVault={closeVault}
            isNew={isNew}
            onOpenSettings={() => setSettingsOpen(true)}
            vaultAlias={projMeta.alias}
            vaultDescription={projMeta.description}
          />
        )}
        <div className="flex-1 flex flex-col overflow-hidden min-w-0">
          {!active ? (
            <div className="relative flex-1 grid place-items-center px-8">
              <button
                onClick={() => setLeftOpen((o) => !o)}
                title={leftOpen ? 'Hide sidebar' : 'Show sidebar'}
                aria-label={leftOpen ? 'Hide sidebar' : 'Show sidebar'}
                aria-pressed={leftOpen}
                className="absolute top-2 left-2 grid place-items-center w-7 h-7 rounded-md text-muted hover:text-iris-ink hover:bg-iris-soft transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris/40"
              >
                <PanelIcon side="left" filled={leftOpen} />
              </button>
              <div className="text-center max-w-sm">
                <div className="mx-auto w-11 h-11 grid place-items-center rounded-xl bg-surface border border-border shadow-panel text-xl">
                  📄
                </div>
                <h2 className="mt-4 text-[15px] font-semibold text-fg">Pick a feature to review</h2>
                <p className="mt-1.5 text-[13px] leading-relaxed text-fg/50">
                  Choose a feature from the sidebar to open its spec and plan, then approve or request changes.
                </p>
              </div>
            </div>
          ) : activeEntry ? (
            <SelectedDocument
              key={`${active.feature}:${active.type}`}
              vaultPath={state.vaultPath}
              featureEntry={activeEntry}
              type={active.type}
              docTypes={activeTypes}
              categories={state.categories}
              reloadKey={syncKey}
              inspectorOpen={rightOpen}
              sidebarOpen={leftOpen}
              onToggleSidebar={() => setLeftOpen((o) => !o)}
              onSelectType={selectType}
              onActionComplete={onActionComplete}
              onChanged={refresh}
              onManageCategories={() => setManagerOpen(true)}
              onRename={async (to) => {
                try {
                  const res = await window.signoff.features.rename(state.vaultPath, active.feature, to)
                  if (res.conflict) return res.reason ?? 'sync conflict — resync and retry'
                  // Refresh before re-selecting: `onSelectFeature` looks the new name up
                  // in the current feature list, which still has the old name until the
                  // list is re-fetched.
                  await refresh()
                  onSelectFeature(to, active.type)
                  return null
                } catch (e) {
                  return e instanceof Error ? e.message : String(e)
                }
              }}
            />
          ) : null}
        </div>
      </div>

      {toast && (
        <div
          className={`absolute left-1/2 -translate-x-1/2 bottom-9 z-40 flex items-center gap-2 px-3.5 py-2 rounded-lg shadow-panel text-[12.5px] ${
            toast.ok ? 'bg-ok text-white' : 'bg-ink text-white'
          }`}
        >
          <span>{toast.text}</span>
          {toast.conflict && (
            <button
              onClick={async () => {
                setToast(null)
                await window.signoff.vault.sync(state.vaultPath)
                refresh()
                bump()
              }}
              className="underline underline-offset-2 font-medium"
            >
              Resync
            </button>
          )}
          {!toast.ok && !toast.conflict && (
            <button onClick={() => setShowGit(true)} className="underline underline-offset-2 font-medium">
              Open source control
            </button>
          )}
        </div>
      )}

      <StatusBar
        vaultPath={state.vaultPath}
        vaultName={state.vaultName}
        syncKey={syncKey}
        lastSyncedAt={lastSyncedAt}
        syncing={syncing}
        autoSyncMs={autoSyncMs}
        onSetAutoSync={setAutoSync}
        onSyncNow={syncNow}
        onOpenSourceControl={() => setShowGit(true)}
        onSwitchVault={closeVault}
        rightOpen={rightOpen}
        onToggleRight={() => setRightOpen((o) => !o)}
      />
      {showGit && <GitPanel vaultPath={state.vaultPath} onClose={() => setShowGit(false)} />}
      <CategoryManager
        vaultPath={state.vaultPath}
        features={state.features}
        open={managerOpen}
        onClose={() => setManagerOpen(false)}
        onChanged={refresh}
      />
      <SettingsModal
        vaultPath={state.vaultPath}
        vaultName={state.vaultName}
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onConfigChanged={() => {
          refresh()
          window.signoff.vault
            .readConfig(state.vaultPath)
            .then((c) => setProjMeta({ alias: c.alias, description: c.description }))
            .catch(() => {})
        }}
        theme={theme}
        onSetTheme={setTheme}
        autoSyncMs={autoSyncMs}
        onSetAutoSync={setAutoSync}
      />
    </div>
  )
}
