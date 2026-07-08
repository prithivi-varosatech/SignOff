import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { Sidebar } from '@renderer/components/Sidebar'
import type { FeatureEntry } from '@shared/ipc-types'

const features: FeatureEntry[] = [
  { name: 'user-auth', spec: 'pending', plan: 'approved', adr: 'not_found', category: null, tags: [], tier: 'standard', ticket: null, paths: {} },
  { name: 'payment-gw', spec: 'rejected', plan: 'not_found', adr: 'not_found', category: null, tags: [], tier: 'standard', ticket: null, paths: {} },
]

// Built from Sidebar's required Props: vaultName, features, selected, onSelect, onSync.
const requiredProps = {
  vaultName: 'vault',
  features: [] as FeatureEntry[],
  selected: null,
  onSelect: () => {},
  onSync: () => {},
}

describe('Sidebar', () => {
  it('renders vault name', () => {
    render(<Sidebar vaultName="project-alpha" features={[]} selected={null} onSelect={() => {}} onSync={() => {}} />)
    expect(screen.getByText('project-alpha')).toBeInTheDocument()
  })

  it('renders one row per feature with a human-readable name', () => {
    render(<Sidebar vaultName="vault" features={features} selected={null} onSelect={() => {}} onSync={() => {}} />)
    expect(screen.getByText('User Auth')).toBeInTheDocument()
    expect(screen.getByText('Payment Gw')).toBeInTheDocument()
  })

  it('uppercases known acronyms when humanizing', () => {
    render(<Sidebar vaultName="vault" features={[{ name: 'mcp-server', spec: 'pending', plan: 'not_found', adr: 'not_found', category: null, tags: [], tier: 'standard', ticket: null, paths: {} }]} selected={null} onSelect={() => {}} onSync={() => {}} />)
    expect(screen.getByText('MCP Server')).toBeInTheDocument()
  })

  it('calls onSelect with the feature slug when a feature is clicked', () => {
    const onSelect = vi.fn()
    render(<Sidebar vaultName="vault" features={features} selected={null} onSelect={onSelect} onSync={() => {}} />)
    fireEvent.click(screen.getByText('User Auth'))
    expect(onSelect).toHaveBeenCalledWith('user-auth')
  })

  it('filters features by the search box', () => {
    render(<Sidebar vaultName="vault" features={features} selected={null} onSelect={() => {}} onSync={() => {}} />)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'pay' } })
    expect(screen.getByText('Payment Gw')).toBeInTheDocument()
    expect(screen.queryByText('User Auth')).not.toBeInTheDocument()
  })

  it('filters features by status when a status chip is selected', () => {
    render(<Sidebar vaultName="vault" features={features} selected={null} onSelect={() => {}} onSync={() => {}} />)
    // payment-gw has no approved doc; user-auth's plan is approved
    fireEvent.click(screen.getByText('Approved'))
    expect(screen.getByText('User Auth')).toBeInTheDocument()
    expect(screen.queryByText('Payment Gw')).not.toBeInTheDocument()
  })

  it('surfaces in_review docs via the In review filter chip and tints them', () => {
    const fs: FeatureEntry[] = [
      { name: 'user-auth', spec: 'in_review', plan: 'not_found', adr: 'not_found', category: null, tags: [], tier: 'standard', ticket: null, paths: {} },
      { name: 'payment-gw', spec: 'approved', plan: 'not_found', adr: 'not_found', category: null, tags: [], tier: 'standard', ticket: null, paths: {} },
    ]
    render(<Sidebar vaultName="vault" features={fs} selected={null} onSelect={() => {}} onSync={() => {}} />)
    // The In review filter chip exists with a count of 1. Scope to the button
    // role: in the default Status arrangement "In review" also appears as a
    // group header, so a bare text query would be ambiguous.
    const chip = screen.getByRole('button', { name: /In review/ })
    expect(chip).toBeInTheDocument()
    // The S badge for the in_review doc is NOT the neutral fallback — carries the wait/amber tint
    const badge = screen.getByTitle('spec — In review')
    expect(badge.className).toContain('text-wait')
    expect(badge.className).not.toContain('text-railfg/40')
    // Filtering by In review surfaces only user-auth
    fireEvent.click(chip)
    expect(screen.getByText('User Auth')).toBeInTheDocument()
    expect(screen.queryByText('Payment Gw')).not.toBeInTheDocument()
  })

  it('shows an empty state with a clear-filters action when nothing matches', () => {
    render(<Sidebar vaultName="vault" features={features} selected={null} onSelect={() => {}} onSync={() => {}} />)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzz' } })
    expect(screen.getByText('No features match.')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Clear filters'))
    expect(screen.getByText('User Auth')).toBeInTheDocument()
  })

  it('renders a category group and an Uncategorized group when arranging by category', () => {
    const fs: FeatureEntry[] = [
      { name: 'user-auth', spec: 'pending', plan: 'not_found', adr: 'not_found', category: { id: 'backend', name: 'Backend', color: 'blue' }, tags: [], tier: 'standard', ticket: null, paths: {} },
      { name: 'payment-gw', spec: 'pending', plan: 'not_found', adr: 'not_found', category: null, tags: [], tier: 'standard', ticket: null, paths: {} },
    ]
    render(<Sidebar vaultName="vault" features={fs} selected={null} onSelect={() => {}} onSync={() => {}} />)
    fireEvent.click(screen.getByText('Category'))
    expect(screen.getByText('Backend')).toBeInTheDocument()
    expect(screen.getByText('Uncategorized')).toBeInTheDocument()
  })

  it('filters by a tag chip (AND with other filters)', () => {
    const fs: FeatureEntry[] = [
      { name: 'user-auth', spec: 'pending', plan: 'not_found', adr: 'not_found', category: null, tags: ['security'], tier: 'standard', ticket: null, paths: {} },
      { name: 'payment-gw', spec: 'pending', plan: 'not_found', adr: 'not_found', category: null, tags: [], tier: 'standard', ticket: null, paths: {} },
    ]
    render(<Sidebar vaultName="vault" features={fs} selected={null} onSelect={() => {}} onSync={() => {}} />)
    fireEvent.click(screen.getByText(/#security/))
    expect(screen.getByText('User Auth')).toBeInTheDocument()
    expect(screen.queryByText('Payment Gw')).not.toBeInTheDocument()
  })

  it('calls onSync when the pull-latest control is clicked', () => {
    const onSync = vi.fn()
    render(<Sidebar vaultName="vault" features={[]} selected={null} onSelect={() => {}} onSync={onSync} />)
    fireEvent.click(screen.getByLabelText('Pull latest'))
    expect(onSync).toHaveBeenCalled()
  })

  it('opens settings from the gear', () => {
    const onOpenSettings = vi.fn()
    render(
      <Sidebar
        vaultName="vault"
        features={[]}
        selected={null}
        onSelect={() => {}}
        onSync={() => {}}
        onOpenSettings={onOpenSettings}
      />
    )
    fireEvent.click(screen.getByLabelText('Settings'))
    expect(onOpenSettings).toHaveBeenCalled()
  })

  it('renders the settings gear button aligned like Pull latest and opens settings', () => {
    const onOpenSettings = vi.fn()
    render(<Sidebar {...requiredProps} onOpenSettings={onOpenSettings} />)
    const settings = screen.getByRole('button', { name: 'Settings' })
    const pull = screen.getByRole('button', { name: 'Pull latest' })
    // identical sizing classes as the neighboring button
    expect(settings.className).toContain('shrink-0 self-stretch w-9')
    expect(settings.className).not.toContain('h-full')
    expect(pull.className).toContain('shrink-0 self-stretch w-9')
    // gear glyph, not the old sun (the old icon had rays drawn as 8 line segments in one path)
    expect(settings.querySelector('svg path[d*="M8 1v2"]')).toBeNull()
    fireEvent.click(settings)
    expect(onOpenSettings).toHaveBeenCalled()
  })

  it('shows the vault alias in the project selector when set, falling back to vaultName', () => {
    const { rerender } = render(
      <Sidebar vaultName="vault" features={[]} selected={null} onSelect={() => {}} onSync={() => {}} />
    )
    expect(screen.getByText('vault')).toBeInTheDocument()
    rerender(
      <Sidebar
        vaultName="vault"
        vaultAlias="My Project"
        vaultDescription="A description"
        features={[]}
        selected={null}
        onSelect={() => {}}
        onSync={() => {}}
      />
    )
    const label = screen.getByText('My Project')
    expect(label).toBeInTheDocument()
    expect(label).toHaveAttribute('title', 'A description')
  })

  it('renders a tier badge for light/heavy features but not for standard', () => {
    const fs: FeatureEntry[] = [
      { name: 'light-feature', spec: 'pending', plan: 'not_found', adr: 'not_found', category: null, tags: [], tier: 'light', ticket: null, paths: {} },
      { name: 'heavy-feature', spec: 'pending', plan: 'not_found', adr: 'not_found', category: null, tags: [], tier: 'heavy', ticket: null, paths: {} },
      { name: 'standard-feature', spec: 'pending', plan: 'not_found', adr: 'not_found', category: null, tags: [], tier: 'standard', ticket: null, paths: {} },
    ]
    render(<Sidebar vaultName="vault" features={fs} selected={null} onSelect={() => {}} onSync={() => {}} />)
    const lightRow = screen.getByLabelText('light-feature')
    const heavyRow = screen.getByLabelText('heavy-feature')
    const standardRow = screen.getByLabelText('standard-feature')
    expect(within(lightRow).getByTitle('light tier')).toBeInTheDocument()
    expect(within(heavyRow).getByTitle('heavy tier')).toBeInTheDocument()
    expect(within(standardRow).queryByTitle('standard tier')).not.toBeInTheDocument()
  })

  it('shows an A pill for a feature with an ADR', () => {
    const fs: FeatureEntry[] = [
      { name: 'user-auth', spec: 'pending', plan: 'not_found', adr: 'approved', category: null, tags: [], tier: 'standard', ticket: null, paths: {} },
    ]
    render(<Sidebar vaultName="vault" features={fs} selected={null} onSelect={() => {}} onSync={() => {}} />)
    expect(screen.getByTitle('adr — Approved')).toBeInTheDocument()
  })

  it('renders collapsible folder groups and toggles rows in folder mode', () => {
    const fs: FeatureEntry[] = [
      { name: 'user-auth', spec: 'pending', plan: 'approved', adr: 'not_found', category: null, tags: [], tier: 'standard', ticket: null, paths: { spec: 'docs/specs/user-auth.md', plan: 'docs/plans/user-auth.md' } },
    ]
    render(<Sidebar vaultName="vault" features={fs} selected={null} onSelect={() => {}} onSync={() => {}} />)
    fireEvent.click(screen.getByText('Folder'))
    // both folder headers appear (names are display-capitalized: Specs / Plans)
    const specsHeader = screen.getByRole('button', { name: /specs/i })
    expect(screen.getByRole('button', { name: /plans/i })).toBeInTheDocument()
    // the spec doc row is visible (aria-label "user-auth spec")
    expect(screen.getByLabelText('user-auth spec')).toBeInTheDocument()
    // collapsing the specs header hides its row
    fireEvent.click(specsHeader)
    expect(screen.queryByLabelText('user-auth spec')).not.toBeInTheDocument()
    // the plans row is still visible
    expect(screen.getByLabelText('user-auth plan')).toBeInTheDocument()
    // re-expanding shows it again
    fireEvent.click(specsHeader)
    expect(screen.getByLabelText('user-auth spec')).toBeInTheDocument()
  })

  it('fires onSelect(feature, type) when a folder-mode doc row is clicked', () => {
    const onSelect = vi.fn()
    const fs: FeatureEntry[] = [
      { name: 'user-auth', spec: 'pending', plan: 'not_found', adr: 'not_found', category: null, tags: [], tier: 'standard', ticket: null, paths: { spec: 'docs/specs/user-auth.md' } },
    ]
    render(<Sidebar vaultName="vault" features={fs} selected={null} onSelect={onSelect} onSync={() => {}} />)
    fireEvent.click(screen.getByText('Folder'))
    fireEvent.click(screen.getByLabelText('user-auth spec'))
    expect(onSelect).toHaveBeenCalledWith('user-auth', 'spec')
  })

  it('calls onOpenQueue when the My Queue nav button is clicked', () => {
    const onOpenQueue = vi.fn()
    render(
      <Sidebar vaultName="vault" features={features} selected={null} onSelect={() => {}} onSync={() => {}} onOpenQueue={onOpenQueue} />
    )
    fireEvent.click(screen.getByRole('button', { name: /my queue/i }))
    expect(onOpenQueue).toHaveBeenCalled()
  })

  it('marks features reported as new with a "New" indicator and leaves others unmarked', () => {
    render(
      <Sidebar
        vaultName="vault"
        features={features}
        selected={null}
        onSelect={() => {}}
        onSync={() => {}}
        isNew={(name) => name === 'payment-gw'}
      />
    )
    const newRow = screen.getByLabelText('payment-gw')
    const seenRow = screen.getByLabelText('user-auth')
    expect(within(newRow).getByTitle('New — not opened yet')).toBeInTheDocument()
    expect(within(seenRow).queryByTitle('New — not opened yet')).not.toBeInTheDocument()
  })
})
