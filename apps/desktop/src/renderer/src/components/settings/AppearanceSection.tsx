import React from 'react'

export interface AppearanceSectionProps {
  theme: 'light' | 'dark'
  onSetTheme: (t: 'light' | 'dark') => void
}

/** Theme toggle — moved out of the Sidebar settings popover into the Settings modal. */
export function AppearanceSection({ theme, onSetTheme }: AppearanceSectionProps): React.ReactElement {
  return (
    <div>
      <p className="text-[11px] font-semibold text-muted">Theme</p>
      <div className="mt-1.5 flex gap-1 rounded-lg border border-border bg-app p-1 max-w-xs">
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
      <p className="text-[11px] text-faint mt-2">This device</p>
    </div>
  )
}
