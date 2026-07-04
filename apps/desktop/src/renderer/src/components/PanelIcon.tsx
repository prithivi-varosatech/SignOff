import React from 'react'

export function PanelIcon({ side, filled }: { side: 'left' | 'right'; filled: boolean }): React.ReactElement {
  // A window frame with one rail highlighted; the rail fills when that panel is open.
  return (
    <svg viewBox="0 0 16 16" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.3">
      <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.75" />
      <line x1={side === 'left' ? '6' : '10'} y1="2.75" x2={side === 'left' ? '6' : '10'} y2="13.25" />
      {filled && (
        <rect
          x={side === 'left' ? '1.75' : '10'}
          y="2.75"
          width="4.25"
          height="10.5"
          rx="1.75"
          fill="currentColor"
          stroke="none"
        />
      )}
    </svg>
  )
}
