import React, { useEffect, useState } from 'react'

export interface ProjectFieldsValue {
  name: string
  alias: string
  description: string
}

interface ProjectFieldsProps {
  value: ProjectFieldsValue
  onChange: (value: ProjectFieldsValue) => void
}

const inputClass =
  'w-full rounded-lg border border-border bg-surface text-fg/80 px-3 py-2 text-[13px] focus:outline-none focus:ring-1 focus:ring-iris'
const labelClass = 'text-[11px] font-semibold text-fg/50'

/** The name/alias/description inputs, shared by the edit-mode settings panel and the create wizard (Task 13). */
export function ProjectFields({ value, onChange }: ProjectFieldsProps): React.ReactElement {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor="project-name" className={labelClass}>
          Name
        </label>
        <input
          id="project-name"
          aria-label="Name"
          type="text"
          value={value.name}
          onChange={(e) => onChange({ ...value, name: e.target.value })}
          className={inputClass}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="project-alias" className={labelClass}>
          Alias
        </label>
        <input
          id="project-alias"
          aria-label="Alias"
          type="text"
          value={value.alias}
          onChange={(e) => onChange({ ...value, alias: e.target.value })}
          className={inputClass}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="project-description" className={labelClass}>
          Description
        </label>
        <textarea
          id="project-description"
          aria-label="Description"
          value={value.description}
          onChange={(e) => onChange({ ...value, description: e.target.value })}
          rows={3}
          className={`${inputClass} resize-none`}
        />
      </div>
    </div>
  )
}

export interface ProjectSectionProps {
  mode: 'edit'
  vaultPath: string
  onSaved?: () => void
}

export function ProjectSection({ vaultPath, onSaved }: ProjectSectionProps): React.ReactElement {
  const [cfg, setCfg] = useState<ProjectFieldsValue | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    window.signoff.vault
      .readConfig(vaultPath)
      .then((c) => {
        if (alive) setCfg({ name: c.name, alias: c.alias ?? '', description: c.description ?? '' })
      })
      .catch(() => {
        if (alive) setError('Could not load project settings.')
      })
    return () => {
      alive = false
    }
  }, [vaultPath])

  async function save(): Promise<void> {
    if (!cfg) return
    setSaving(true)
    setError(null)
    try {
      await window.signoff.vault.updateConfig(vaultPath, {
        name: cfg.name.trim(),
        alias: cfg.alias.trim(),
        description: cfg.description.trim(),
      })
      onSaved?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  if (!cfg) {
    return <div className="text-[13px] text-fg/50">{error ?? 'Loading…'}</div>
  }

  return (
    <div className="flex flex-col gap-4">
      <ProjectFields value={cfg} onChange={setCfg} />
      <div className="flex items-center gap-3">
        <button
          onClick={save}
          disabled={saving}
          className="px-4 py-2 rounded-lg bg-iris text-white text-[13px] font-semibold hover:bg-iris-ink active:brightness-95 disabled:opacity-50 transition"
        >
          Save
        </button>
        {error && <p className="text-[12.5px] text-stop">{error}</p>}
      </div>
    </div>
  )
}
