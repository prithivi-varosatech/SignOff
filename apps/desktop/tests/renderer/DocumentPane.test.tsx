import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { DocumentPane } from '@renderer/components/DocumentPane'
import type { ApprovalRecord } from '@shared/ipc-types'

const mockRecord: ApprovalRecord = {
  document: 'spec.md',
  feature: 'user-auth',
  type: 'spec',
  workflow: 'spec',
  status: 'pending',
  history: [
    { action: 'submitted', by: 'dev@org.com', at: '2026-06-27T10:00:00Z', message: null },
  ],
}

const paneProps = { vaultPath: '/vault', feature: 'user-auth', type: 'spec' as const }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(window.signoff.document.read).mockResolvedValue('# User Auth Spec\n\nThis is the spec.')
  vi.mocked(window.signoff.document.getApproval).mockResolvedValue(mockRecord)
  vi.mocked(window.signoff.workflows.read).mockResolvedValue({
    spec: { required_approvers: ['arch@org.com'], min_approvals: 1 },
    plan: { required_approvers: ['lead@org.com'], min_approvals: 1 },
  })
})

describe('DocumentPane', () => {
  it('shows loading state initially', () => {
    render(<DocumentPane vaultPath="/vault" feature="user-auth" type="spec" />)
    expect(screen.getByText(/loading/i)).toBeInTheDocument()
  })

  it('renders document heading from markdown', async () => {
    render(<DocumentPane vaultPath="/vault" feature="user-auth" type="spec" />)
    await waitFor(() => screen.getByRole('heading', { name: /user auth spec/i }))
  })

  it('shows the human-readable feature name and a document-type tab in the header', async () => {
    render(<DocumentPane vaultPath="/vault" feature="user-auth" type="spec" />)
    await waitFor(() => screen.getByText('User Auth'))
    // the type tab "spec" (lowercase text, capitalized via CSS) sits beside the name
    expect(screen.getAllByText('spec').length).toBeGreaterThan(0)
  })

  it('ignores a stale document.read response that resolves after switching feature (#14)', async () => {
    // Defer each read so we control resolution order: the OLD feature's read
    // resolves AFTER the NEW one — the alive guard must drop the stale result.
    const deferreds: Record<string, (v: string) => void> = {}
    vi.mocked(window.signoff.document.read).mockImplementation(
      (_v: string, feature: string) =>
        new Promise<string>((resolve) => {
          deferreds[feature] = resolve
        }),
    )

    const { rerender } = render(<DocumentPane vaultPath="/vault" feature="old-feature" type="spec" />)
    // switch to a new feature before the old read resolves
    rerender(<DocumentPane vaultPath="/vault" feature="new-feature" type="spec" />)

    // newer selection resolves first, then the stale older one resolves late
    deferreds['new-feature']('# New Feature Spec')
    await waitFor(() => screen.getByRole('heading', { name: /new feature spec/i }))
    deferreds['old-feature']('# Old Feature Spec')

    // the stale response must never replace the current content
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: /old feature spec/i })).not.toBeInTheDocument(),
    )
    expect(screen.getByRole('heading', { name: /new feature spec/i })).toBeInTheDocument()
  })

  it('does not throw an unhandled rejection when clipboard write is rejected (#51)', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('NotAllowedError'))
    Object.assign(navigator, { clipboard: { writeText } })
    const onUnhandled = vi.fn()
    process.on('unhandledRejection', onUnhandled)
    try {
      render(<DocumentPane vaultPath="/vault" feature="user-auth" type="spec" />)
      await waitFor(() => screen.getByRole('heading', { name: /user auth spec/i }))
      fireEvent.click(screen.getByRole('button', { name: /copy markdown/i }))
      // let the rejected promise settle
      await waitFor(() => expect(writeText).toHaveBeenCalled())
      await new Promise((r) => setTimeout(r, 0))
      // component stays functional: still shows the heading, no unhandled rejection
      expect(screen.getByRole('heading', { name: /user auth spec/i })).toBeInTheDocument()
      expect(onUnhandled).not.toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })

  it('surfaces a save error and keeps the editor open when write fails', async () => {
    vi.mocked(window.signoff.document.write).mockRejectedValue(new Error('disk full'))
    render(<DocumentPane vaultPath="/vault" feature="user-auth" type="spec" />)
    await waitFor(() => screen.getByRole('heading', { name: /user auth spec/i }))
    // enter edit mode
    fireEvent.click(screen.getByRole('button', { name: /^edit$/i }))
    const textarea = await screen.findByRole('textbox')
    fireEvent.change(textarea, { target: { value: '# changed content' } })
    // Save appears once dirty
    fireEvent.click(await screen.findByRole('button', { name: /^save$/i }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/disk full/i))
    // editor still open (textarea still present, content not committed to read view)
    expect(screen.getByRole('textbox')).toBeInTheDocument()
  })

  it('renders the sidebar toggle first in the header and calls onToggleSidebar', async () => {
    const paneProps = { vaultPath: '/vault', feature: 'user-auth', type: 'spec' as const }
    const onToggle = vi.fn()
    render(<DocumentPane {...paneProps} sidebarOpen onToggleSidebar={onToggle} />)
    await waitFor(() => screen.getByRole('heading', { name: /user auth spec/i }))
    const btn = screen.getByRole('button', { name: 'Hide sidebar' })
    expect(btn).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(btn)
    expect(onToggle).toHaveBeenCalled()
  })

  it('zoom controls change the content wrapper zoom and persist', async () => {
    const paneProps = { vaultPath: '/vault', feature: 'user-auth', type: 'spec' as const }
    render(<DocumentPane {...paneProps} />)
    await waitFor(() => screen.getByRole('heading', { name: /user auth spec/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Increase font size' }))
    expect(localStorage.getItem('signoff.contentZoom')).toBe('1.1')
    fireEvent.click(screen.getByRole('button', { name: 'Reset font size' }))
    expect(localStorage.getItem('signoff.contentZoom')).toBe('1')
  })

  it('renders the floating Comment button outside the zoom-scaled wrapper (regression: fixed-position offset at zoom != 1)', async () => {
    // A `position: fixed` element nested inside a CSS `zoom`-ed ancestor gets its
    // coordinates scaled a second time by Chromium, so the Comment button must be a
    // sibling of the zoom wrapper, not a descendant of it. Drive a real text
    // selection so the button actually mounts, then assert on DOM containment.
    const onComment = vi.fn()
    render(<DocumentPane {...paneProps} onComment={onComment} />)
    await waitFor(() => screen.getByRole('heading', { name: /user auth spec/i }))

    const paragraph = screen.getByText('This is the spec.')
    const textNode = paragraph.firstChild as Text
    const range = document.createRange()
    range.setStart(textNode, 0)
    range.setEnd(textNode, 4) // "This"
    // jsdom implements no layout, so Range has no getBoundingClientRect — stub it
    // the way Element's own (jsdom-provided) getBoundingClientRect behaves: an
    // all-zero rect. handleTextSelection only needs the call to succeed here;
    // this test asserts DOM structure, not pixel coordinates.
    range.getBoundingClientRect = () =>
      ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) }) as DOMRect
    const sel = window.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)

    fireEvent.mouseUp(paragraph)

    // exact match — the per-heading "Comment on ..." affordance also matches /comment/i
    const button = await screen.findByRole('button', { name: 'Comment' })
    expect(button).toHaveStyle({ position: 'fixed' })

    // jsdom's CSSOM doesn't recognize `zoom` as a CSS property, so it never shows up
    // in the serialized `style` attribute (only as a live JS property) — select the
    // wrapper by its distinguishing class combo instead of `[style*="zoom"]`.
    const zoomWrapper = document.querySelector('.flex-1.flex.flex-col.min-h-0.overflow-hidden')
    expect(zoomWrapper).not.toBeNull()
    expect((zoomWrapper as HTMLElement).style.zoom).toBe('1')
    expect(zoomWrapper as Element).not.toContainElement(button)
  })

  describe('feature rename', () => {
    it('saves on Enter via onRename and exits edit mode', async () => {
      const onRename = vi.fn().mockResolvedValue(null)
      render(<DocumentPane {...paneProps} feature="old-name" onRename={onRename} />)
      await waitFor(() => screen.getByRole('button', { name: 'Rename feature' }))
      fireEvent.click(screen.getByRole('button', { name: 'Rename feature' }))
      const input = screen.getByRole('textbox', { name: 'Feature name' })
      expect(input).toHaveValue('old-name') // raw slug, not humanized
      fireEvent.change(input, { target: { value: 'new-name' } })
      fireEvent.keyDown(input, { key: 'Enter' })
      await waitFor(() => expect(onRename).toHaveBeenCalledWith('new-name'))
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Feature name' })).not.toBeInTheDocument())
    })

    it('shows the error inline and stays in edit mode on failure', async () => {
      const onRename = vi.fn().mockResolvedValue('feature "new-name" already exists')
      render(<DocumentPane {...paneProps} feature="old-name" onRename={onRename} />)
      await waitFor(() => screen.getByRole('button', { name: 'Rename feature' }))
      fireEvent.click(screen.getByRole('button', { name: 'Rename feature' }))
      const input = screen.getByRole('textbox', { name: 'Feature name' })
      fireEvent.change(input, { target: { value: 'new-name' } })
      fireEvent.keyDown(input, { key: 'Enter' })
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/already exists/))
      expect(screen.getByRole('textbox', { name: 'Feature name' })).toBeInTheDocument()
    })

    it('Escape cancels without calling onRename', async () => {
      const onRename = vi.fn()
      render(<DocumentPane {...paneProps} feature="old-name" onRename={onRename} />)
      await waitFor(() => screen.getByRole('button', { name: 'Rename feature' }))
      fireEvent.click(screen.getByRole('button', { name: 'Rename feature' }))
      fireEvent.keyDown(screen.getByRole('textbox', { name: 'Feature name' }), { key: 'Escape' })
      expect(onRename).not.toHaveBeenCalled()
      expect(screen.queryByRole('textbox', { name: 'Feature name' })).not.toBeInTheDocument()
    })
  })
})
