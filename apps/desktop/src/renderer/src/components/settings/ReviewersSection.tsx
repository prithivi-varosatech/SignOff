import React, { useEffect, useState } from 'react'
import type { VaultWorkflows, WorkflowConfig } from '@shared/ipc-types'
import { toSimple, applySimple, type SimpleReviewers } from '@renderer/lib/reviewers'

type Mode = 'unanimous' | 'threshold'

export interface ReviewersSectionProps {
  vaultPath: string
  isAdmin: boolean
  currentEmail: string
  onChanged?: () => void
}

const inputClass =
  'w-full rounded-lg border border-border bg-surface text-fg/80 px-3 py-2 text-[13px] focus:outline-none focus:ring-1 focus:ring-iris disabled:opacity-50'
const labelClass = 'text-[11px] font-semibold text-fg/50'

function parseEmails(raw: string): string[] {
  return raw.split(/[,\n]/).map((s) => s.trim()).filter(Boolean)
}

// Coerce any user/stored value to a valid minimum (>= 1).
function clampMin(v: number | string): number {
  return Math.max(1, Number(v) || 1)
}

interface PerTypeState {
  approvers: string
  min: number
  mode: Mode
  requireDiagram: boolean
}

function toPerTypeState(w: WorkflowConfig): PerTypeState {
  return {
    approvers: w.required_approvers.join(', '),
    min: clampMin(w.min_approvals),
    mode: w.approval_mode === 'threshold' ? 'threshold' : 'unanimous',
    requireDiagram: w.require_diagram === true,
  }
}

function fromPerTypeState(w: WorkflowConfig, s: PerTypeState): WorkflowConfig {
  return {
    ...w,
    required_approvers: parseEmails(s.approvers),
    min_approvals: clampMin(s.min),
    approval_mode: s.mode,
    require_diagram: s.requireDiagram,
  }
}

export function ReviewersSection({ vaultPath, isAdmin, currentEmail, onChanged }: ReviewersSectionProps): React.ReactElement {
  const [admins, setAdmins] = useState<string[] | null>(null)
  const [newAdmin, setNewAdmin] = useState('')
  const [workflows, setWorkflows] = useState<VaultWorkflows | null>(null)
  const [simple, setSimple] = useState<SimpleReviewers | null>(null)
  const [diverged, setDiverged] = useState(false)
  const [approversText, setApproversText] = useState('')
  const [spec, setSpec] = useState<PerTypeState | null>(null)
  const [plan, setPlan] = useState<PerTypeState | null>(null)
  const [adr, setAdr] = useState<PerTypeState | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let alive = true
    Promise.all([window.signoff.vault.readConfig(vaultPath), window.signoff.workflows.read(vaultPath)])
      .then(([cfg, wf]) => {
        if (!alive) return
        setAdmins(cfg.admins ?? [])
        setWorkflows(wf)
        const { simple: s, diverged: d } = toSimple(wf)
        setSimple(s)
        setDiverged(d)
        setApproversText(s.approvers.join(', '))
        setSpec(toPerTypeState(wf.spec))
        setPlan(toPerTypeState(wf.plan))
        setAdr(toPerTypeState(wf.adr))
      })
      .catch((e) => {
        if (!alive) return
        setError(e instanceof Error ? e.message : String(e))
      })
    return () => {
      alive = false
    }
  }, [vaultPath, reloadKey])

  function reload(): void {
    setReloadKey((k) => k + 1)
  }

  async function handleAddAdmin(): Promise<void> {
    const email = newAdmin.trim()
    if (!email || !admins) return
    setError(null)
    try {
      const updated = await window.signoff.vault.updateConfig(vaultPath, { admins: [...admins, email] })
      setAdmins(updated.admins ?? [])
      setNewAdmin('')
      onChanged?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      reload()
    }
  }

  async function handleRemoveAdmin(email: string): Promise<void> {
    if (!admins || admins.length === 1) return
    setError(null)
    try {
      const updated = await window.signoff.vault.updateConfig(vaultPath, { admins: admins.filter((a) => a !== email) })
      setAdmins(updated.admins ?? [])
      onChanged?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      reload()
    }
  }

  async function handleClaimAdmin(): Promise<void> {
    setError(null)
    try {
      const updated = await window.signoff.vault.updateConfig(vaultPath, { admins: [currentEmail] })
      setAdmins(updated.admins ?? [])
      onChanged?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      reload()
    }
  }

  async function handleSave(): Promise<void> {
    if (!workflows || !simple) return
    if (diverged) {
      const ok = window.confirm(
        'Per-document-type reviewer rules differ from each other. Saving will overwrite spec, plan, and ADR rules with this single approver list. Continue?',
      )
      if (!ok) return
    }
    setSaving(true)
    setError(null)
    try {
      const nextSimple: SimpleReviewers = {
        approvers: parseEmails(approversText),
        mode: simple.mode,
        minApprovals: clampMin(simple.minApprovals),
      }
      const next = applySimple(workflows, nextSimple)
      await window.signoff.workflows.write(vaultPath, next)
      onChanged?.()
      reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      reload()
    } finally {
      setSaving(false)
    }
  }

  async function handleSaveAdvanced(): Promise<void> {
    if (!workflows || !spec || !plan || !adr) return
    setSaving(true)
    setError(null)
    try {
      const next: VaultWorkflows = {
        spec: fromPerTypeState(workflows.spec, spec),
        plan: fromPerTypeState(workflows.plan, plan),
        adr: fromPerTypeState(workflows.adr, adr),
      }
      await window.signoff.workflows.write(vaultPath, next)
      onChanged?.()
      reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      reload()
    } finally {
      setSaving(false)
    }
  }

  if (!admins || !workflows || !simple || !spec || !plan || !adr) {
    return <div className="text-[13px] text-fg/50">{error ?? 'Loading…'}</div>
  }

  const disabled = !isAdmin

  return (
    <div className="flex flex-col gap-6">
      {!isAdmin && (
        <p className="text-[12.5px] text-fg/60 bg-app border border-border rounded-lg px-3 py-2">
          Only admins can change this — ask {admins.join(', ') || 'a project admin'}
        </p>
      )}

      <section className="flex flex-col gap-3">
        <h3 className="text-[11px] font-semibold text-fg/45 tracking-wider">Admins</h3>
        <ul className="flex flex-col gap-1.5">
          {admins.map((email) => (
            <li key={email} className="flex items-center justify-between gap-2 text-[13px] text-fg/80">
              <span>{email}</span>
              {isAdmin && (
                <button
                  onClick={() => handleRemoveAdmin(email)}
                  disabled={admins.length === 1}
                  aria-label={`Remove admin ${email}`}
                  className="px-2 py-1 rounded-md border border-border text-[12px] text-fg/60 hover:bg-app disabled:opacity-40 disabled:cursor-not-allowed transition"
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>

        {isAdmin && admins.length === 0 && (
          <button
            onClick={handleClaimAdmin}
            className="self-start px-4 py-2 rounded-lg bg-iris text-white text-[13px] font-semibold hover:brightness-95 transition"
          >
            Claim admin
          </button>
        )}

        {isAdmin && (
          <div className="flex items-center gap-2">
            <label className="flex-1 flex flex-col gap-1">
              <span className={labelClass}>Add admin</span>
              <input
                type="email"
                aria-label="Add admin email"
                value={newAdmin}
                onChange={(e) => setNewAdmin(e.target.value)}
                placeholder="teammate@org.com"
                disabled={disabled}
                className={inputClass}
              />
            </label>
            <button
              onClick={handleAddAdmin}
              disabled={disabled || !newAdmin.trim()}
              className="mt-5 px-3 py-2 rounded-lg border border-border text-[13px] font-medium text-fg/80 hover:bg-app disabled:opacity-50 transition"
            >
              Add
            </button>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="text-[11px] font-semibold text-fg/45 tracking-wider">Reviewers</h3>

        {diverged && (
          <p className="text-[12.5px] text-fg/70 bg-app border border-border rounded-lg px-3 py-2">
            Spec, plan, and ADR currently have different reviewer rules. Use Advanced below to edit them separately, or
            save here to make them all match this list.
          </p>
        )}

        <label className="flex flex-col gap-1">
          <span className={labelClass}>Approvers</span>
          <textarea
            aria-label="Approvers"
            value={approversText}
            onChange={(e) => setApproversText(e.target.value)}
            placeholder="email1@org.com, email2@org.com"
            rows={2}
            disabled={disabled}
            className={`${inputClass} resize-none`}
          />
          <span className="text-[11px] text-fg/40">Comma or newline separated emails. Empty = anyone can approve.</span>
        </label>

        <fieldset className="flex flex-col gap-1">
          <legend className={labelClass}>Approval rule</legend>
          <label className="flex items-center gap-2 text-[13px] text-fg/80">
            <input
              type="radio"
              name="simple-mode"
              checked={simple.mode === 'unanimous'}
              disabled={disabled}
              onChange={() => setSimple({ ...simple, mode: 'unanimous' })}
            />
            All listed approvers
          </label>
          <label className="flex items-center gap-2 text-[13px] text-fg/80">
            <input
              type="radio"
              name="simple-mode"
              checked={simple.mode === 'threshold'}
              disabled={disabled}
              onChange={() => setSimple({ ...simple, mode: 'threshold' })}
            />
            At least N
          </label>
          {simple.mode === 'threshold' && (
            <label className="flex flex-col gap-1 mt-1">
              <span className={labelClass}>Minimum approvals</span>
              <input
                type="number"
                min={1}
                aria-label="Minimum approvals"
                value={simple.minApprovals}
                disabled={disabled}
                onChange={(e) => setSimple({ ...simple, minApprovals: clampMin(e.target.value) })}
                className="w-20 rounded-lg border border-border bg-surface px-3 py-1.5 text-[13px] focus:outline-none focus:ring-1 focus:ring-iris disabled:opacity-50"
              />
            </label>
          )}
        </fieldset>

        {isAdmin && (
          <div className="flex items-center gap-3">
            <button
              onClick={handleSave}
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-iris text-white text-[13px] font-semibold hover:brightness-95 disabled:opacity-50 transition"
            >
              Save reviewers
            </button>
          </div>
        )}

        <details className="mt-2">
          <summary className="text-[12px] font-semibold text-fg/60 cursor-pointer select-none">Advanced</summary>
          <div className="flex flex-col gap-5 mt-3">
            {(
              [
                { key: 'spec', label: 'Spec', state: spec, set: setSpec },
                { key: 'plan', label: 'Plan', state: plan, set: setPlan },
                { key: 'adr', label: 'ADR', state: adr, set: setAdr },
              ] as const
            ).map(({ key, label, state, set }) => (
              <section key={key} className="flex flex-col gap-2">
                <h4 className="text-[11px] font-semibold text-fg/45 tracking-wider">{label}</h4>
                <label className="flex flex-col gap-1">
                  <span className={labelClass}>{label} approvers</span>
                  <input
                    type="text"
                    aria-label={`${label} approvers`}
                    value={state.approvers}
                    disabled={disabled}
                    onChange={(e) => set({ ...state, approvers: e.target.value })}
                    placeholder="email1@org.com, email2@org.com"
                    className={inputClass}
                  />
                </label>
                <fieldset className="flex flex-col gap-1">
                  <legend className={labelClass}>Approval rule</legend>
                  <label className="flex items-center gap-2 text-[13px] text-fg/80">
                    <input
                      type="radio"
                      name={`${key}-mode`}
                      checked={state.mode === 'unanimous'}
                      disabled={disabled}
                      onChange={() => set({ ...state, mode: 'unanimous' })}
                    />
                    All listed approvers
                  </label>
                  <label className="flex items-center gap-2 text-[13px] text-fg/80">
                    <input
                      type="radio"
                      name={`${key}-mode`}
                      checked={state.mode === 'threshold'}
                      disabled={disabled}
                      onChange={() => set({ ...state, mode: 'threshold' })}
                    />
                    At least N
                  </label>
                  {state.mode === 'threshold' && (
                    <label className="flex flex-col gap-1 mt-1">
                      <span className={labelClass}>Minimum approvals</span>
                      <input
                        type="number"
                        min={1}
                        aria-label={`${label} minimum approvals`}
                        value={state.min}
                        disabled={disabled}
                        onChange={(e) => set({ ...state, min: clampMin(e.target.value) })}
                        className="w-20 rounded-lg border border-border bg-surface px-3 py-1.5 text-[13px] focus:outline-none focus:ring-1 focus:ring-iris disabled:opacity-50"
                      />
                    </label>
                  )}
                </fieldset>
                <label className="flex items-center gap-2 text-[13px] text-fg/80">
                  <input
                    type="checkbox"
                    checked={state.requireDiagram}
                    disabled={disabled}
                    onChange={(e) => set({ ...state, requireDiagram: e.target.checked })}
                    aria-label={`${label} require a diagram`}
                  />
                  Require a diagram
                </label>
              </section>
            ))}

            {isAdmin && (
              <div className="flex items-center gap-3">
                <button
                  onClick={handleSaveAdvanced}
                  disabled={saving}
                  className="px-4 py-2 rounded-lg border border-border text-fg/80 text-[13px] font-semibold hover:bg-app disabled:opacity-50 transition"
                >
                  Save per-type rules
                </button>
              </div>
            )}
          </div>
        </details>
      </section>

      {error && (
        <p className="text-[12.5px] text-stop bg-stop-soft border border-stop/20 rounded-lg px-3 py-2">{error}</p>
      )}
    </div>
  )
}
