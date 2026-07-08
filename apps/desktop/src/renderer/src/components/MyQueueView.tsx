import React, { useEffect, useState } from 'react'
import type { AggregatedQueueItem, DocumentType, QueueAggregate } from '@shared/ipc-types'

interface Props {
  onOpenDocument: (vaultPath: string, vaultName: string, feature: string, type: DocumentType) => void
}

function formatWaiting(fromIso: string): string {
  const ms = Date.now() - new Date(fromIso).getTime()
  const days = Math.floor(ms / 86_400_000)
  const hours = Math.floor((ms % 86_400_000) / 3_600_000)
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h`
  return '<1h'
}

function rowStatusLabel(item: AggregatedQueueItem): string {
  if (item.status === 'rejected') return 'rejected'
  if (item.first_reviewed_at) return 'in review'
  return item.created_at ? `waiting ${formatWaiting(item.created_at)}` : ''
}

function QueueRow({ item, onOpen }: { item: AggregatedQueueItem; onOpen: () => void }): React.ReactElement {
  return (
    <li>
      <button
        onClick={onOpen}
        className="w-full flex items-center justify-between gap-3 px-3 py-2 text-left hover:bg-app rounded-md"
      >
        <span className="truncate text-[13px] text-fg/90">
          {item.vaultName} / {item.feature} / {item.type}
          {item.stale && <span className="ml-1 text-[11px] text-wait">(stale)</span>}
        </span>
        <span className="shrink-0 text-[11px] text-faint">{rowStatusLabel(item)}</span>
      </button>
    </li>
  )
}

function QueueSection({
  title,
  items,
  emptyMessage,
  onOpen,
}: {
  title: string
  items: AggregatedQueueItem[]
  emptyMessage: string
  onOpen: (item: AggregatedQueueItem) => void
}): React.ReactElement {
  return (
    <section>
      <h3 className="text-[13px] font-semibold text-fg/80 mb-2">
        {title} ({items.length})
      </h3>
      {items.length === 0 ? (
        <p className="text-[13px] text-faint">{emptyMessage}</p>
      ) : (
        <ul className="space-y-1">
          {items.map((item) => (
            <QueueRow key={`${item.vaultPath}:${item.feature}:${item.type}`} item={item} onOpen={() => onOpen(item)} />
          ))}
        </ul>
      )}
    </section>
  )
}

export function MyQueueView({ onOpenDocument }: Props): React.ReactElement {
  const [data, setData] = useState<QueueAggregate | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    window.signoff.queue
      .getAggregate()
      .then((result) => {
        if (!cancelled) setData(result)
      })
      .catch(() => {
        if (!cancelled) setError('Could not load your queue.')
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (error) return <div className="p-6 text-[13px] text-stop">{error}</div>
  if (!data) return <div className="p-6 text-[13px] text-faint">Loading your queue…</div>

  const open = (item: AggregatedQueueItem) => onOpenDocument(item.vaultPath, item.vaultName, item.feature, item.type)

  return (
    <div className="flex-1 overflow-y-auto p-6 space-y-6">
      <h2 className="text-[15px] font-semibold text-fg">My Queue</h2>

      {data.unreachableVaults.length > 0 && (
        <p className="text-[12px] text-wait bg-wait-soft border border-wait/20 rounded-lg px-3 py-2">
          Couldn't reach: {data.unreachableVaults.join(', ')}
        </p>
      )}

      <QueueSection title="Needs your review" items={data.reviewQueue} emptyMessage="Nothing waiting on you." onOpen={open} />
      <QueueSection title="Your submissions" items={data.mySubmissions} emptyMessage="You have nothing pending." onOpen={open} />

      <section>
        <h3 className="text-[13px] font-semibold text-fg/80 mb-2">Team activity (all services)</h3>
        {data.activity.length === 0 ? (
          <p className="text-[13px] text-faint">No review activity yet.</p>
        ) : (
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-faint">
                <th className="font-medium py-1">Person</th>
                <th className="font-medium py-1">Approved</th>
                <th className="font-medium py-1">Changes requested</th>
                <th className="font-medium py-1">Submitted</th>
              </tr>
            </thead>
            <tbody>
              {data.activity.map((row) => (
                <tr key={row.email} className="border-t border-border/60">
                  <td className="py-1 text-fg/90">{row.email}</td>
                  <td className="py-1">{row.approved}</td>
                  <td className="py-1">{row.changes_requested}</td>
                  <td className="py-1">{row.submitted}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}
