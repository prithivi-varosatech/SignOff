import React, { useEffect, useMemo, useState } from 'react'
import type { AuditLogEntry } from '@shared/ipc-types'

export interface AuditSectionProps {
  vaultPath: string
}

type DecisionFilter = 'all' | 'allow' | 'block'

const DECISION_FILTERS: { key: DecisionFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'allow', label: 'Allow' },
  { key: 'block', label: 'Block' },
]

function fmtTime(iso: string): string {
  const d = new Date(iso)
  return isNaN(d.getTime()) ? iso : d.toLocaleString()
}

/**
 * Project-wide audit log, filterable by actor and decision. Read-only —
 * calls `window.signoff.audit.read(vaultPath)` with no `feature` arg so it
 * spans every feature in the vault (unlike the feature-scoped `AuditPanel`).
 */
export function AuditSection({ vaultPath }: AuditSectionProps): React.ReactElement {
  const [entries, setEntries] = useState<AuditLogEntry[]>([])
  const [loaded, setLoaded] = useState(false)
  const [actor, setActor] = useState<string>('all')
  const [decision, setDecision] = useState<DecisionFilter>('all')

  useEffect(() => {
    let alive = true
    setLoaded(false)
    window.signoff.audit
      .read(vaultPath)
      .then((rows) => {
        if (alive) {
          setEntries(rows)
          setLoaded(true)
        }
      })
      .catch(() => {
        if (alive) {
          setEntries([])
          setLoaded(true)
        }
      })
    return () => {
      alive = false
    }
  }, [vaultPath])

  const actors = useMemo(() => Array.from(new Set(entries.map((e) => e.actor))).sort(), [entries])

  const filtered = useMemo(
    () =>
      entries.filter(
        (e) => (actor === 'all' || e.actor === actor) && (decision === 'all' || e.decision === decision),
      ),
    [entries, actor, decision],
  )

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <label className="flex items-center gap-2 text-[13px] text-fg/80">
          <span className="text-[11px] font-semibold text-fg/50">Actor</span>
          <select
            aria-label="Filter by actor"
            value={actor}
            onChange={(e) => setActor(e.target.value)}
            className="rounded-lg border border-border bg-surface text-fg/80 px-2 py-1.5 text-[13px] focus:outline-none focus:ring-1 focus:ring-iris"
          >
            <option value="all">All actors</option>
            {actors.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>

        <div className="flex items-center gap-1" role="group" aria-label="Filter by decision">
          {DECISION_FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => setDecision(f.key)}
              aria-pressed={decision === f.key}
              className={`px-2.5 py-1 rounded-md text-[12px] font-medium transition-colors ${
                decision === f.key ? 'bg-iris-soft text-iris-ink' : 'text-fg/60 hover:bg-app'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {loaded && filtered.length === 0 ? (
        <div className="audit-empty">No audit activity recorded yet.</div>
      ) : (
        <ul className="audit-list">
          {filtered.map((e, i) => (
            <li key={`${e.ts}-${i}`} className="audit-row">
              <span className="audit-time">{fmtTime(e.ts)}</span>
              <span className="audit-actor">{e.actor}</span>
              <span className="audit-tool">{e.source}</span>
              <span className="audit-tool">{e.tool}</span>
              <span
                aria-label={`decision: ${e.decision}`}
                className={`inline-block w-2 h-2 rounded-full shrink-0 ${e.decision === 'allow' ? 'bg-ok' : 'bg-stop'}`}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
