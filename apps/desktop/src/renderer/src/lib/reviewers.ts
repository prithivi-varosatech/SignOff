import type { VaultWorkflows, WorkflowConfig } from '@shared/ipc-types'

export interface SimpleReviewers { approvers: string[]; mode: 'unanimous' | 'threshold'; minApprovals: number }

const TYPES = ['spec', 'plan', 'adr'] as const

function sig(w: WorkflowConfig): string {
  return JSON.stringify([[...w.required_approvers].sort(), w.approval_mode ?? 'unanimous', w.min_approvals])
}

export function toSimple(wf: VaultWorkflows): { simple: SimpleReviewers; diverged: boolean } {
  const diverged = new Set(TYPES.map((t) => sig(wf[t]))).size > 1
  const s = wf.spec
  return { simple: { approvers: s.required_approvers, mode: s.approval_mode ?? 'unanimous', minApprovals: s.min_approvals }, diverged }
}

export function applySimple(wf: VaultWorkflows, s: SimpleReviewers): VaultWorkflows {
  const next = { ...wf }
  for (const t of TYPES) {
    next[t] = { ...wf[t], required_approvers: s.approvers, approval_mode: s.mode, min_approvals: s.minApprovals }
  }
  return next
}
