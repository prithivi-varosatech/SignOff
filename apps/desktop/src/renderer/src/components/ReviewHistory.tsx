import React from 'react'
import type { ApprovalHistoryEntry } from '@shared/ipc-types'

interface Props {
  history: ApprovalHistoryEntry[]
}

const actionLabel: Record<ApprovalHistoryEntry['action'], string> = {
  submitted: 'Submitted',
  resubmitted: 'Resubmitted',
  started_review: 'Started review',
  approved: 'Approved',
  requested_changes: 'Changes requested',
  reopened: 'Reopened',
  renamed: 'Renamed',
}

function dotColor(action: ApprovalHistoryEntry['action']): string {
  if (action === 'approved') return 'bg-ok'
  if (action === 'requested_changes') return 'bg-stop'
  return 'bg-ink/30'
}

function formatDate(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

export function ReviewHistory({ history }: Props): React.ReactElement {
  if (history.length === 0) return <></>
  return (
    <section className="px-5 py-4">
      <h3 className="text-[11px] font-semibold text-fg/45 mb-3">Review history</h3>
      <ol className="relative space-y-3">
        {history.map((entry, i) => (
          // Stable key from the entry's own fields, not the array index: a
          // rebased/merged history can reorder entries, and an index key would
          // then mis-associate rendered content with the wrong entry. (#53.3)
          <li key={`${entry.at}|${entry.action}|${entry.by}`} className="relative pl-5">
            <span
              className={`absolute left-0 top-1.5 w-2 h-2 rounded-full ring-4 ring-white ${dotColor(entry.action)}`}
            />
            {i < history.length - 1 && (
              <span className="absolute left-[3.5px] top-3.5 bottom-[-12px] w-px bg-border" />
            )}
            <div className="text-[13px] leading-tight">
              <span className="font-medium text-fg">{actionLabel[entry.action]}</span>
              <span className="text-fg/45"> · {entry.by}</span>
              <span className="text-fg/35"> · {formatDate(entry.at)}</span>
            </div>
            {entry.message && (
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-fg/60 bg-app border border-border rounded-md px-2.5 py-1.5">
                {entry.message}
              </p>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}
