import React from 'react'
import { AUTO_SYNC_OPTIONS } from '../../hooks/useAutoSync'

export interface SyncSectionProps {
  autoSyncMs: number
  onSetAutoSync: (ms: number) => void
}

/** Auto-sync interval picker — moved out of the Sidebar settings popover into the Settings modal. */
export function SyncSection({ autoSyncMs, onSetAutoSync }: SyncSectionProps): React.ReactElement {
  return (
    <div>
      <p className="text-[11px] font-semibold text-muted">Auto-sync with git</p>
      <div className="mt-1.5 flex flex-col gap-0.5 max-w-xs">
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
      <p className="text-[11px] text-faint mt-2">This device</p>
    </div>
  )
}
