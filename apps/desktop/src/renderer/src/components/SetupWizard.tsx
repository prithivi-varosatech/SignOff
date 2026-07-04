import React, { useRef, useState } from 'react'
import { ProjectFields, type ProjectFieldsValue } from './settings/ProjectSection'

interface SetupWizardProps {
  dir: string
  onCancel: () => void
  onCreated: (vaultPath: string, vaultName: string) => void
}

const STEP_LABELS = ['Project', 'Reviewers', 'Remote']

/** The last path segment of a folder, used as the default project name. */
function basename(dir: string): string {
  return dir.split(/[\\/]/).filter(Boolean).pop() || 'project'
}

/** Splits a comma/newline separated textarea value into trimmed, non-empty emails. */
function parseEmails(raw: string): string[] {
  return raw.split(/[,\n]/).map((s) => s.trim()).filter(Boolean)
}

/** First-time vault setup, split into Project → Reviewers → Remote steps (Task 13). */
export function SetupWizard({ dir, onCancel, onCreated }: SetupWizardProps): React.ReactElement {
  const [step, setStep] = useState<0 | 1 | 2>(0)
  const [project, setProject] = useState<ProjectFieldsValue>({
    name: basename(dir),
    alias: '',
    description: '',
  })
  const [approversText, setApproversText] = useState('')
  const [splitByType, setSplitByType] = useState(false)
  const [perTypeText, setPerTypeText] = useState({ spec: '', plan: '', adr: '' })
  const [remoteUrl, setRemoteUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [warning, setWarning] = useState<string | null>(null)
  const busyRef = useRef(false)

  const nameValid = project.name.trim().length > 0

  function handleNext(): void {
    if (step === 0 && !nameValid) return
    setError(null)
    setStep((s) => (s < 2 ? ((s + 1) as 0 | 1 | 2) : s))
  }

  function handleBack(): void {
    setError(null)
    setStep((s) => (s > 0 ? ((s - 1) as 0 | 1 | 2) : s))
  }

  function handleToggleSplit(checked: boolean): void {
    if (checked) setPerTypeText({ spec: approversText, plan: approversText, adr: approversText })
    setSplitByType(checked)
  }

  async function handleCreate(): Promise<void> {
    if (busyRef.current) return
    const trimmedName = project.name.trim()
    if (!trimmedName) return
    const shared = parseEmails(approversText)
    const approvers = splitByType
      ? {
          spec: parseEmails(perTypeText.spec),
          plan: parseEmails(perTypeText.plan),
          adr: parseEmails(perTypeText.adr),
        }
      : { spec: shared, plan: shared, adr: shared }

    busyRef.current = true
    setBusy(true)
    setProgress(null)
    setError(null)
    setWarning(null)
    const unsub = window.signoff.vault.onSetupProgress((p) => setProgress(p)) ?? (() => {})
    try {
      const v = await window.signoff.vault.create(dir, trimmedName, approvers)
      await window.signoff.vault.updateConfig(v.path, {
        alias: project.alias.trim(),
        description: project.description.trim(),
      })
      const trimmedRemote = remoteUrl.trim()
      if (trimmedRemote) {
        const r = await window.signoff.vault.connectRemote(v.path, trimmedRemote)
        if (!r.ok) {
          setWarning(`Couldn't connect remote: ${r.error ?? 'Unknown error'}`)
        }
      }
      onCreated(v.path, v.name)
    } catch (e) {
      setError(`Setup failed: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      busyRef.current = false
      unsub()
      setBusy(false)
      setProgress(null)
    }
  }

  return (
    <div className="rounded-xl border border-border bg-surface px-5 py-5 flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h2 className="text-[11px] font-semibold text-fg/45 tracking-wider">
          Step {step + 1}/3 · {STEP_LABELS[step]}
        </h2>
      </div>

      {busy ? (
        <div className="px-1 py-2">
          {progress && progress.total > 0 ? (
            <>
              <div
                role="progressbar"
                aria-valuenow={progress.done}
                aria-valuemin={0}
                aria-valuemax={progress.total}
                className="h-1.5 rounded-full bg-border overflow-hidden"
              >
                <div
                  className="h-full bg-iris transition-all"
                  style={{ width: `${(progress.done / progress.total) * 100}%` }}
                />
              </div>
              <p className="text-[12px] text-fg/50 mt-1">
                {progress.done < progress.total
                  ? `Configuring ${progress.done} of ${progress.total}…`
                  : 'Finalizing…'}
              </p>
            </>
          ) : (
            <p className="text-[13px] text-fg/50 text-center">Setting up…</p>
          )}
        </div>
      ) : (
        <>
          {step === 0 && <ProjectFields value={project} onChange={setProject} />}

          {step === 1 && (
            <div className="flex flex-col gap-3">
              {!splitByType ? (
                <div className="flex flex-col gap-1">
                  <label htmlFor="setup-approvers" className="text-[11px] font-semibold text-fg/50">
                    Approvers
                  </label>
                  <textarea
                    id="setup-approvers"
                    aria-label="Approvers"
                    placeholder="lead@example.com, arch@example.com"
                    value={approversText}
                    onChange={(e) => setApproversText(e.target.value)}
                    rows={3}
                    className="w-full rounded-lg border border-border bg-surface text-fg/80 px-3 py-2 text-[13px] resize-none focus:outline-none focus:ring-1 focus:ring-iris"
                  />
                </div>
              ) : (
                (
                  [
                    { key: 'spec', label: 'Spec approvers' },
                    { key: 'plan', label: 'Plan approvers' },
                    { key: 'adr', label: 'ADR approvers' },
                  ] as const
                ).map(({ key, label }) => (
                  <div key={key} className="flex flex-col gap-1">
                    <label htmlFor={`setup-approvers-${key}`} className="text-[11px] font-semibold text-fg/50">
                      {label}
                    </label>
                    <textarea
                      id={`setup-approvers-${key}`}
                      aria-label={label}
                      placeholder="lead@example.com, arch@example.com"
                      value={perTypeText[key]}
                      onChange={(e) => setPerTypeText({ ...perTypeText, [key]: e.target.value })}
                      rows={2}
                      className="w-full rounded-lg border border-border bg-surface text-fg/80 px-3 py-2 text-[13px] resize-none focus:outline-none focus:ring-1 focus:ring-iris"
                    />
                  </div>
                ))
              )}
              <label className="flex items-center gap-2 text-[13px] text-fg/80">
                <input
                  type="checkbox"
                  checked={splitByType}
                  onChange={(e) => handleToggleSplit(e.target.checked)}
                  aria-label="Use different approvers per document type"
                />
                Use different approvers per document type
              </label>
              <p className="text-[11.5px] text-fg/40 leading-snug">
                Approvers sign off using their git email — leave empty to let anyone approve.
              </p>
            </div>
          )}

          {step === 2 && (
            <div className="flex flex-col gap-1">
              <label htmlFor="setup-remote-url" className="text-[11px] font-semibold text-fg/50">
                Git URL
              </label>
              <input
                id="setup-remote-url"
                aria-label="Git URL"
                type="text"
                placeholder="git@github.com:org/repo.git"
                value={remoteUrl}
                onChange={(e) => setRemoteUrl(e.target.value)}
                className="w-full rounded-lg border border-border bg-surface text-fg/80 px-3 py-2 text-[13px] focus:outline-none focus:ring-1 focus:ring-iris"
              />
              <p className="text-[11.5px] text-fg/40 leading-snug">
                Optional — connect a remote now, or add one later from project settings.
              </p>
            </div>
          )}
        </>
      )}

      {error && (
        <p className="text-[12.5px] text-stop bg-stop-soft border border-stop/20 rounded-lg px-3 py-2">{error}</p>
      )}
      {warning && (
        <p className="text-[12.5px] text-fg/60 bg-app border border-border rounded-lg px-3 py-2">{warning}</p>
      )}

      <div className="flex gap-2.5">
        {step > 0 && !busy && (
          <button
            onClick={handleBack}
            className="flex-1 px-4 py-2.5 rounded-lg border border-border bg-surface text-fg/80 text-[13px] font-medium hover:bg-app transition"
          >
            Back
          </button>
        )}
        {step < 2 ? (
          <button
            onClick={handleNext}
            disabled={busy || (step === 0 && !nameValid)}
            className="flex-1 px-4 py-2.5 rounded-lg bg-iris text-white text-[13px] font-semibold hover:bg-iris-ink active:brightness-95 disabled:opacity-50 transition"
          >
            Next
          </button>
        ) : (
          <button
            onClick={handleCreate}
            disabled={busy}
            className="flex-1 px-4 py-2.5 rounded-lg bg-iris text-white text-[13px] font-semibold hover:bg-iris-ink active:brightness-95 disabled:opacity-50 transition"
          >
            Create
          </button>
        )}
        {!busy && (
          <button
            onClick={onCancel}
            className="flex-1 px-4 py-2.5 rounded-lg border border-border bg-surface text-fg/80 text-[13px] font-medium hover:bg-app transition"
          >
            Cancel
          </button>
        )}
      </div>
    </div>
  )
}
