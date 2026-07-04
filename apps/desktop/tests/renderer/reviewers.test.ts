import { describe, it, expect } from 'vitest'
import { toSimple, applySimple } from '@renderer/lib/reviewers.js'
import type { VaultWorkflows } from '@shared/ipc-types'

const wf = (approvers: string[], min = 0, mode: 'unanimous'|'threshold' = 'unanimous'): VaultWorkflows => ({
  spec: { required_approvers: approvers, min_approvals: min, approval_mode: mode },
  plan: { required_approvers: approvers, min_approvals: min, approval_mode: mode },
  adr:  { required_approvers: approvers, min_approvals: min, approval_mode: mode },
})

describe('reviewers adapter', () => {
  it('reports not-diverged for identical types', () => {
    const { simple, diverged } = toSimple(wf(['a@o.c']))
    expect(diverged).toBe(false)
    expect(simple.approvers).toEqual(['a@o.c'])
  })
  it('detects divergence', () => {
    const w = wf(['a@o.c']); w.plan.required_approvers = ['b@o.c']
    expect(toSimple(w).diverged).toBe(true)
  })
  it('applies to all three types and preserves require_diagram', () => {
    const w = wf(['a@o.c']); w.spec.require_diagram = true
    const out = applySimple(w, { approvers: ['x@o.c'], mode: 'threshold', minApprovals: 2 })
    expect(out.spec.required_approvers).toEqual(['x@o.c'])
    expect(out.plan.required_approvers).toEqual(['x@o.c'])
    expect(out.adr.min_approvals).toBe(2)
    expect(out.spec.require_diagram).toBe(true)
  })
})
