import React, { useEffect, useRef, useState } from 'react'
import type { FeatureEntry, ApprovalStatus, VaultInfo } from '@shared/ipc-types'
import { Logo } from './Logo.js'
import { humanizeFeature } from '../lib/feature.js'
import { CategorySwatch } from './CategorySwatch.js'
import { DocTypeIcon } from './DocTypeIcon.js'
import { AUTO_SYNC_OPTIONS } from '../hooks/useAutoSync'
import {
  groupByCategory,
  groupByFolder,
  matchesTagFilter,
  allTags,
  statusLabel,
  type DocType,
  type Status,
} from '../lib/grouping.js'

type GroupBy = 'status' | 'category' | 'folder'
type StatusFilter = ApprovalStatus | 'all'

interface Props {
  vaultName: string
  /** Path of the current vault — marks the active entry in the switcher. */
  vaultPath?: string
  features: FeatureEntry[]
  selected: { feature: string } | null
  onSelect: (feature: string, type?: DocType) => void
  onSync: () => void
  /** Opens a recent project directly from the switcher dropdown. */
  onOpenVault?: (path: string, name: string) => void
  /** Routes to the full project home (Open / New / Clone). */
  onSwitchVault?: () => void
  /** True for features that arrived since the vault was last seen and haven't been opened. */
  isNew?: (feature: string) => boolean
  /** Appearance + auto-sync settings, shown in the header settings popover. */
  theme: 'light' | 'dark'
  onSetTheme: (t: 'light' | 'dark') => void
  autoSyncMs: number
  onSetAutoSync: (ms: number) => void
}

/** Solid dot color for a status (used in filter chips + group headers). */
function statusDot(status: Status): string {
  if (status === 'pending') return 'bg-wait/60'
  if (status === 'in_review') return 'bg-wait'
  if (status === 'approved') return 'bg-ok'
  if (status === 'rejected') return 'bg-stop'
  return 'bg-railfg/30'
}

const STATUS_ORDER: ApprovalStatus[] = ['rejected', 'in_review', 'pending', 'approved', 'not_found']

const FILTERS: { key: StatusFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'in_review', label: 'In review' },
  { key: 'rejected', label: 'Changes' },
  { key: 'approved', label: 'Approved' },
]

const DOC_TYPES: DocType[] = ['spec', 'plan', 'adr']

/** The statuses of a feature's existing documents (drops not_found). */
function featureStatuses(f: FeatureEntry): ApprovalStatus[] {
  return DOC_TYPES.map((t) => f[t]).filter((s): s is ApprovalStatus => s !== 'not_found')
}

/** Most urgent status across a feature's docs — used to group by status. */
function primaryStatus(f: FeatureEntry): ApprovalStatus {
  const s = featureStatuses(f)
  if (s.includes('rejected')) return 'rejected'
  if (s.includes('in_review')) return 'in_review'
  if (s.includes('pending')) return 'pending'
  if (s.includes('approved')) return 'approved'
  return 'not_found'
}

export function Sidebar({
  vaultName,
  vaultPath,
  features,
  selected,
  onSelect,
  onSync,
  onOpenVault,
  onSwitchVault,
  isNew,
  theme,
  onSetTheme,
  autoSyncMs,
  onSetAutoSync,
}: Props): React.ReactElement {
  const [groupBy, setGroupBy] = useState<GroupBy>('status')
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [activeTags, setActiveTags] = useState<string[]>([])

  // Project switcher dropdown: recent projects + a route to the New/Open/Clone home.
  const [switcherOpen, setSwitcherOpen] = useState(false)
  const [recents, setRecents] = useState<VaultInfo[] | null>(null)
  const switcherRef = useRef<HTMLDivElement>(null)

  // Settings popover (theme + auto-sync), anchored beside the project selector.
  const [settingsOpen, setSettingsOpen] = useState(false)
  const settingsRef = useRef<HTMLDivElement>(null)
  const autoLabel = AUTO_SYNC_OPTIONS.find((o) => o.ms === autoSyncMs)?.label ?? 'Off'

  // Load the recent-projects list the first time the switcher is opened.
  useEffect(() => {
    if (!switcherOpen || recents !== null) return
    window.signoff.vault
      .list()
      .then(setRecents)
      .catch(() => setRecents([]))
  }, [switcherOpen, recents])

  // Close the switcher dropdown on outside click or Escape.
  useEffect(() => {
    if (!switcherOpen) return
    const onDown = (e: MouseEvent): void => {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) setSwitcherOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setSwitcherOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [switcherOpen])

  // Close the settings popover on outside click or Escape.
  useEffect(() => {
    if (!settingsOpen) return
    const onDown = (e: MouseEvent): void => {
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) setSettingsOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setSettingsOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [settingsOpen])

  // Up to five most-recent projects, current one first if present.
  const recentProjects = (recents ?? []).slice(0, 5)

  // Per-vault collapsed folder set; folders default to expanded. Persisted so a
  // reviewer's collapsed sections survive reloads and vault switches.
  const collapsedKey = `signoff.folders.collapsed.${vaultName}`
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(collapsedKey)
      return new Set<string>(raw ? (JSON.parse(raw) as string[]) : [])
    } catch {
      return new Set<string>()
    }
  })
  const toggleFolder = (folder: string): void => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev)
      if (next.has(folder)) next.delete(folder)
      else next.add(folder)
      try {
        localStorage.setItem(collapsedKey, JSON.stringify([...next]))
      } catch {
        /* localStorage unavailable — keep in-memory state */
      }
      return next
    })
  }

  const counts: Record<StatusFilter, number> = {
    all: features.length,
    pending: features.filter((f) => featureStatuses(f).includes('pending')).length,
    in_review: features.filter((f) => featureStatuses(f).includes('in_review')).length,
    rejected: features.filter((f) => featureStatuses(f).includes('rejected')).length,
    approved: features.filter((f) => featureStatuses(f).includes('approved')).length,
    not_found: 0,
  }

  // Features whose most-urgent doc still awaits the reviewer — the queue headline.
  // Uses primaryStatus so a feature is counted once, not once per actionable doc.
  const needsReview = features.filter((f) => {
    const p = primaryStatus(f)
    return p === 'rejected' || p === 'in_review' || p === 'pending'
  }).length

  const q = query.trim().toLowerCase()
  const filtered = features.filter(
    (f) =>
      (statusFilter === 'all' || featureStatuses(f).includes(statusFilter)) &&
      matchesTagFilter(f, activeTags) &&
      (q === '' || f.name.toLowerCase().includes(q) || humanizeFeature(f.name).toLowerCase().includes(q))
  )
  const filtering = q !== '' || statusFilter !== 'all' || activeTags.length > 0

  function featureRow(f: FeatureEntry): React.ReactElement {
    const isSelected = selected?.feature === f.name
    const types = DOC_TYPES.filter((t) => f[t] !== 'not_found')
    const fresh = isNew?.(f.name) ?? false
    return (
      <button
        key={f.name}
        onClick={() => onSelect(f.name)}
        aria-label={f.name}
        title={humanizeFeature(f.name)}
        className={`group relative w-full flex items-center gap-2.5 pl-3 pr-2 py-2 rounded-md text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris/40 ${
          isSelected
            ? 'bg-iris/[0.14] text-railfg'
            : 'text-railfg/65 hover:bg-railfg/[0.06] hover:text-railfg/90'
        }`}
      >
        {isSelected && <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-full bg-iris" />}
        <span className={`truncate flex-1 text-left ${fresh && !isSelected ? 'font-semibold text-railfg/95' : ''}`}>
          {humanizeFeature(f.name)}
        </span>
        {fresh && (
          <span
            title="New — not opened yet"
            aria-label="New"
            className="shrink-0 w-1.5 h-1.5 rounded-full bg-iris"
          />
        )}
        {f.tier !== 'standard' && (
          <span
            title={`${f.tier} tier`}
            aria-label={`${f.tier} tier`}
            className="shrink-0 text-[8.5px] font-semibold tracking-wide px-1 py-0.5 rounded bg-railfg/[0.07] text-railfg/45"
          >
            {f.tier}
          </span>
        )}
        {f.category && (
          <span title={f.category.name} className="shrink-0">
            <CategorySwatch color={f.category.color} />
          </span>
        )}
        {f.tags.slice(0, 2).map((t) => (
          <span
            key={t}
            className="shrink-0 text-[9px] leading-none px-1 py-0.5 rounded bg-railfg/[0.08] text-railfg/50"
          >
            {t}
          </span>
        ))}
        {f.tags.length > 2 && (
          <span className="shrink-0 text-[9px] text-railfg/35">+{f.tags.length - 2}</span>
        )}
        <span className="flex items-center gap-1 shrink-0">
          {types.map((t) => (
            <DocTypeIcon key={t} type={t} status={f[t]} />
          ))}
        </span>
      </button>
    )
  }

  /** A single document row in folder mode — selects the exact (feature, type). */
  function docRow(f: FeatureEntry, type: DocType, status: Status): React.ReactElement {
    const isSelected = selected?.feature === f.name
    return (
      <button
        key={`${f.name}:${type}`}
        onClick={() => onSelect(f.name, type)}
        aria-label={`${f.name} ${type}`}
        title={`${humanizeFeature(f.name)} — ${type}`}
        className={`group relative w-full flex items-center gap-2.5 pl-3 pr-2 py-2 rounded-md text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris/40 ${
          isSelected
            ? 'bg-iris/[0.14] text-railfg'
            : 'text-railfg/65 hover:bg-railfg/[0.06] hover:text-railfg/90'
        }`}
      >
        {isSelected && <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-full bg-iris" />}
        <span className="truncate flex-1 text-left">{humanizeFeature(f.name)}</span>
        <span className="shrink-0">
          <DocTypeIcon type={type} status={status} />
        </span>
      </button>
    )
  }

  const tabClass = (active: boolean): string =>
    `flex-1 text-[12px] font-medium px-2 py-1 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris/40 ${
      active
        ? 'bg-rail text-iris shadow-sm font-semibold'
        : 'text-railfg/45 hover:text-railfg/80'
    }`

  return (
    <aside className="w-[336px] min-w-[336px] bg-rail text-railfg flex flex-col h-full select-none">
      {/* Brand — logo + wordmark */}
      <div className="px-4 pt-4 pb-3 border-b border-railfg/[0.08]">
        <div className="flex items-center gap-2.5">
          <Logo size={34} className="shrink-0" />
          <span
            className="text-railfg/90 leading-none"
            style={{ fontFamily: "'SignPainter', 'SignPainter-HouseScript', 'Brush Script MT', cursive", fontWeight: 700, fontSize: '26px' }}
          >
            SignOff
          </span>
        </div>

        {/* Project row — switcher with pull-latest + settings to its right */}
        <div className="mt-3 flex items-stretch gap-1.5">
          <div ref={switcherRef} className="relative flex-1 min-w-0">
            <button
              onClick={() => setSwitcherOpen((o) => !o)}
              title="Switch project"
              aria-haspopup="menu"
              aria-expanded={switcherOpen}
              className="group w-full h-full flex items-center gap-2 rounded-lg border border-railfg/[0.08] bg-railfg/[0.04] px-2.5 py-2 text-left transition-colors hover:bg-railfg/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris/40"
            >
            <span className="min-w-0 flex-1">
              <span className="block text-[10.5px] font-medium text-railfg/40 leading-none mb-1">
                Project
              </span>
              <span className="block font-semibold text-[13.5px] text-railfg/95 truncate leading-none" title={vaultName}>
                {vaultName}
              </span>
            </span>
            <svg
              viewBox="0 0 12 12"
              className={`w-3.5 h-3.5 text-railfg/30 group-hover:text-railfg/60 shrink-0 transition-transform ${switcherOpen ? 'rotate-180' : ''}`}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            >
              <path d="M3.5 4.5L6 2l2.5 2.5M3.5 7.5L6 10l2.5-2.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>

          {switcherOpen && (
            <div
              role="menu"
              className="absolute z-30 left-0 right-0 mt-1.5 rounded-xl border border-border bg-surface shadow-panel overflow-hidden py-1"
            >
              <p className="px-3 pt-1.5 pb-1 text-[10.5px] font-semibold text-muted">Recent projects</p>
              {recents === null ? (
                <p className="px-3 py-2 text-[12px] text-muted">Loading…</p>
              ) : recentProjects.length === 0 ? (
                <p className="px-3 py-2 text-[12px] text-muted">No recent projects.</p>
              ) : (
                recentProjects.map((v) => {
                  const isCurrent = v.path === vaultPath
                  return (
                    <button
                      key={v.path}
                      role="menuitem"
                      onClick={() => {
                        setSwitcherOpen(false)
                        if (!isCurrent) onOpenVault?.(v.path, v.name)
                      }}
                      className="w-full flex items-center gap-2.5 px-2.5 py-1.5 text-left hover:bg-app transition-colors focus-visible:outline-none focus-visible:bg-app"
                    >
                      <span className="grid place-items-center w-7 h-7 rounded-lg bg-iris-soft text-iris text-[12px] font-semibold shrink-0">
                        {v.name.slice(0, 1).toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-medium text-fg truncate">{v.name}</span>
                        <span className="block text-[11px] text-fg/40 truncate">{v.path}</span>
                      </span>
                      {isCurrent && (
                        <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 text-iris shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M3.5 8.5l3 3 6-7" />
                        </svg>
                      )}
                    </button>
                  )
                })
              )}
              <div className="my-1 h-px bg-border" />
              <button
                role="menuitem"
                onClick={() => {
                  setSwitcherOpen(false)
                  onSwitchVault?.()
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-1.5 text-left hover:bg-app transition-colors focus-visible:outline-none focus-visible:bg-app"
              >
                <span className="grid place-items-center w-7 h-7 rounded-lg bg-iris/15 text-iris shrink-0">
                  <svg viewBox="0 0 16 16" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M8 3.5v9M3.5 8h9" />
                  </svg>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium text-fg">New project</span>
                  <span className="block text-[11px] text-fg/40">Open, set up, or clone a vault</span>
                </span>
              </button>
            </div>
          )}
          </div>

          {/* Pull latest */}
          <button
            onClick={onSync}
            title="Pull the latest documents from the vault"
            aria-label="Pull latest"
            className="shrink-0 self-stretch w-9 grid place-items-center rounded-lg border border-railfg/[0.08] bg-railfg/[0.04] text-railfg/45 hover:text-railfg hover:bg-railfg/[0.07] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris/40"
          >
            <svg viewBox="0 0 16 16" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9" strokeLinecap="round" />
              <path d="M12.5 1.8v2.7H9.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>

          {/* Settings — appearance + auto-sync */}
          <div ref={settingsRef} className="relative shrink-0">
            <button
              onClick={() => setSettingsOpen((o) => !o)}
              title="Settings"
              aria-label="Settings"
              aria-haspopup="menu"
              aria-expanded={settingsOpen}
              className="w-9 h-full self-stretch grid place-items-center rounded-lg border border-railfg/[0.08] bg-railfg/[0.04] text-railfg/45 hover:text-railfg hover:bg-railfg/[0.07] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris/40"
            >
              <svg viewBox="0 0 16 16" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.3">
                <circle cx="8" cy="8" r="2" />
                <path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.4 1.4M11.6 11.6L13 13M13 3l-1.4 1.4M4.4 11.6L3 13" strokeLinecap="round" />
              </svg>
            </button>

            {settingsOpen && (
              <div
                role="menu"
                className="absolute z-30 right-0 mt-1.5 w-56 rounded-xl border border-border bg-surface shadow-panel p-3 text-fg"
              >
                <p className="text-[11px] font-semibold text-muted">Theme</p>
                <div className="mt-1.5 mb-3 flex gap-1 rounded-lg border border-border bg-app p-1">
                  {(['light', 'dark'] as const).map((t) => (
                    <button
                      key={t}
                      onClick={() => onSetTheme(t)}
                      className={`flex-1 capitalize rounded-md px-2 py-1 text-[12px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris/40 ${
                        theme === t ? 'bg-surface text-iris-ink font-semibold shadow-sm' : 'text-muted hover:text-fg'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] font-semibold text-muted">Auto-sync with git</p>
                <div className="mt-1.5 flex flex-col gap-0.5">
                  {AUTO_SYNC_OPTIONS.map((o) => (
                    <button
                      key={o.ms}
                      onClick={() => onSetAutoSync(o.ms)}
                      className={`flex items-center gap-2 px-2 py-1 rounded-md text-[12px] text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris/40 ${
                        o.ms === autoSyncMs ? 'bg-iris-soft text-iris-ink font-semibold' : 'text-fg/70 hover:bg-app'
                      }`}
                    >
                      <span className="w-3 text-iris">{o.ms === autoSyncMs ? '✓' : ''}</span>
                      {o.label}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-faint mt-2">Currently: {autoLabel}</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {features.length > 0 && (
        <div className="px-4 pt-3 pb-3 border-b border-railfg/[0.06] space-y-3">
          {/* Search — the primary finder when there are hundreds of features */}
          <div className="relative">
            <svg
              viewBox="0 0 16 16"
              className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-railfg/35 pointer-events-none"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
            >
              <circle cx="7" cy="7" r="4.5" />
              <path d="M10.5 10.5L14 14" strokeLinecap="round" />
            </svg>
            <input
              type="text"
              role="searchbox"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find a feature…"
              className="w-full rounded-lg bg-railfg/[0.06] text-railfg placeholder:text-railfg/35 text-[13px] pl-9 pr-8 py-2 focus:outline-none focus:bg-railfg/[0.09] focus-visible:ring-2 focus-visible:ring-iris/40 transition-colors"
            />
            {query && (
              <button
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 grid place-items-center rounded text-railfg/40 hover:text-railfg hover:bg-railfg/10 transition-colors"
              >
                <svg viewBox="0 0 12 12" className="w-2.5 h-2.5" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path d="M2 2l8 8M10 2l-8 8" strokeLinecap="round" />
                </svg>
              </button>
            )}
          </div>

          {/* Group control — arrange the list; label sits inline with the switch */}
          <div className="flex items-center gap-2.5">
            <span className="text-[11px] font-semibold text-railfg/45 shrink-0">
              Group
            </span>
            <div className="flex-1 flex items-center gap-1 bg-railfg/[0.06] p-1 rounded-lg">
              <button onClick={() => setGroupBy('status')} className={tabClass(groupBy === 'status')}>
                Status
              </button>
              <button onClick={() => setGroupBy('category')} className={tabClass(groupBy === 'category')}>
                Category
              </button>
              <button onClick={() => setGroupBy('folder')} className={tabClass(groupBy === 'folder')}>
                Folder
              </button>
            </div>
          </div>

          {/* Tag filter — narrow the list to features carrying every selected tag */}
          {allTags(features).length > 0 && (
            <div className="space-y-1.5">
              <span className="block text-[11px] font-semibold text-railfg/45">
                Tags
              </span>
              <div className="flex flex-wrap gap-1">
                {allTags(features).map(({ tag, count }) => {
                  const active = activeTags.includes(tag)
                  return (
                    <button
                      key={tag}
                      onClick={() =>
                        setActiveTags((prev) => (active ? prev.filter((t) => t !== tag) : [...prev, tag]))
                      }
                      className={`text-[10.5px] font-medium px-2 py-0.5 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris/40 ${
                        active
                          ? 'bg-iris text-white'
                          : 'bg-railfg/[0.06] text-railfg/55 hover:bg-railfg/[0.1] hover:text-railfg/85'
                      }`}
                    >
                      #{tag} <span className="opacity-60">{count}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      )}

      <nav className="flex-1 overflow-y-auto px-2.5 pb-3 pt-3">
        {features.length === 0 && (
          <p className="text-[12px] leading-relaxed text-railfg/35 px-3 py-2">
            No features yet. They appear here once Claude publishes a spec or plan.
          </p>
        )}

        {features.length > 0 && filtered.length === 0 && (
          <div className="px-3 py-6 text-center">
            <p className="text-[12.5px] text-railfg/40">No features match.</p>
            <button
              onClick={() => {
                setQuery('')
                setStatusFilter('all')
              }}
              className="mt-2 text-[11.5px] font-medium text-iris hover:underline"
            >
              Clear filters
            </button>
          </div>
        )}

        {filtering && filtered.length > 0 && (
          <p className="text-[11px] text-railfg/40 px-3 pb-1.5">
            {filtered.length} {filtered.length === 1 ? 'result' : 'results'}
          </p>
        )}

        {groupBy === 'status' &&
          STATUS_ORDER.map((s) => {
            const group = filtered.filter((f) => primaryStatus(f) === s)
            if (group.length === 0) return null
            return (
              <div key={s} className="mb-4">
                <div className="flex items-center gap-2 px-3 mb-1.5">
                  <span className={`w-1.5 h-1.5 rounded-full ${statusDot(s)}`} />
                  <span className="text-[11.5px] font-semibold text-railfg/55">
                    {statusLabel(s)}
                  </span>
                  <span className="flex-1 h-px bg-railfg/[0.08]" />
                  <span className="text-[11px] text-railfg/35 tabular-nums">{group.length}</span>
                </div>
                {group.map((f) => featureRow(f))}
              </div>
            )
          })}

        {groupBy === 'category' &&
          groupByCategory(filtered).map((g) => (
            <div key={g.category?.id ?? '__uncategorized'} className="mb-4">
              <div className="flex items-center gap-2 px-3 mb-1.5">
                {g.category ? (
                  <CategorySwatch color={g.category.color} />
                ) : (
                  <span className="w-2 h-2 rounded-full bg-railfg/20" />
                )}
                <span className="text-[11.5px] font-semibold text-railfg/55 truncate">
                  {g.category?.name ?? 'Uncategorized'}
                </span>
                <span className="flex-1 h-px bg-railfg/[0.08]" />
                <span className="text-[11px] text-railfg/35 tabular-nums">{g.features.length}</span>
              </div>
              {g.features.map((f) => featureRow(f))}
            </div>
          ))}

        {groupBy === 'folder' &&
          groupByFolder(filtered).map((g) => {
            const collapsed = collapsedFolders.has(g.folder)
            return (
              <div key={g.folder} className="mb-4">
                <button
                  onClick={() => toggleFolder(g.folder)}
                  aria-expanded={!collapsed}
                  className="group w-full flex items-center gap-2 px-3 mb-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris/40 rounded"
                >
                  <svg
                    viewBox="0 0 12 12"
                    className={`w-2.5 h-2.5 shrink-0 text-railfg/35 group-hover:text-railfg/60 transition-transform ${collapsed ? '-rotate-90' : ''}`}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  >
                    <path d="M3 4.5l3 3 3-3" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <span className="text-[11.5px] font-semibold text-railfg/55 group-hover:text-railfg/75 truncate">
                    {g.folder.charAt(0).toUpperCase() + g.folder.slice(1)}
                  </span>
                  <span className="flex-1 h-px bg-railfg/[0.08]" />
                  <span className="text-[11px] text-railfg/35 tabular-nums">{g.docs.length}</span>
                </button>
                {!collapsed && g.docs.map((d) => docRow(d.feature, d.type, d.status))}
              </div>
            )
          })}
      </nav>

      {/* Review queue — pinned to the foot of the rail. The status chips double
          as filters; the headline sums the work still awaiting the reviewer. */}
      {features.length > 0 && (
        <footer className="border-t border-railfg/[0.08] px-4 py-3 space-y-2">
          <div className="flex items-baseline justify-between">
            <span className="text-[11px] font-semibold text-railfg/45">Review queue</span>
            <span className="text-[11px] font-medium text-railfg/45">
              {needsReview > 0 ? (
                <>
                  <span className="font-semibold text-iris tabular-nums">{needsReview}</span> need you
                </>
              ) : (
                <span className="text-ok">All clear</span>
              )}
            </span>
          </div>
          <div className="flex flex-wrap gap-1">
            {FILTERS.map((f) => {
              const active = statusFilter === f.key
              return (
                <button
                  key={f.key}
                  onClick={() => setStatusFilter(f.key)}
                  className={`flex items-center gap-1.5 text-[11px] font-medium pl-2 pr-2.5 py-1 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris/40 ${
                    active
                      ? 'bg-iris text-white'
                      : 'text-railfg/50 hover:bg-railfg/[0.06] hover:text-railfg/85'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      active ? 'bg-white/80' : f.key === 'all' ? 'bg-railfg/40' : statusDot(f.key)
                    }`}
                  />
                  {f.label}
                  <span className={active ? 'text-white/70' : 'text-railfg/30'}>{counts[f.key]}</span>
                </button>
              )
            })}
          </div>
        </footer>
      )}
    </aside>
  )
}
