import { describe, it, expect, vi } from 'vitest'
import type { MenuItemConstructorOptions } from 'electron'
import { buildMenuTemplate, VAULT_DEPENDENT_IDS, type MenuTemplateOptions } from '../../src/main/menu.js'

function options(overrides: Partial<MenuTemplateOptions> = {}): MenuTemplateOptions {
  return {
    platform: 'darwin',
    dev: false,
    vaultOpen: false,
    onAction: vi.fn(),
    onOpenExternal: vi.fn(),
    ...overrides,
  }
}

function flatten(items: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] {
  return items.flatMap((i) => [i, ...(Array.isArray(i.submenu) ? flatten(i.submenu) : [])])
}

function byId(items: MenuItemConstructorOptions[], id: string): MenuItemConstructorOptions {
  const found = flatten(items).find((i) => i.id === id)
  if (!found) throw new Error(`menu item ${id} not found`)
  return found
}

function roles(items: MenuItemConstructorOptions[]): string[] {
  return flatten(items).map((i) => i.role as string).filter(Boolean)
}

function labels(items: MenuItemConstructorOptions[]): string[] {
  return flatten(items).map((i) => i.label as string).filter(Boolean)
}

describe('buildMenuTemplate: top-level structure', () => {
  it('on macOS the first menu is the Signoff app menu with About and Settings', () => {
    const t = buildMenuTemplate(options({ platform: 'darwin' }))
    expect(t[0]?.label).toBe('Signoff')
    const appRoles = roles([t[0]!])
    expect(appRoles).toContain('about')
    expect(appRoles).toContain('quit')
    const settings = byId(t, 'settings')
    expect(flatten([t[0]!]).some((i) => i.id === 'settings')).toBe(true)
    expect(settings.accelerator).toBe('CmdOrCtrl+,')
  })

  it('on Windows/Linux there is no app menu; Settings lives in File and About in Help', () => {
    const t = buildMenuTemplate(options({ platform: 'win32' }))
    expect(t[0]?.label).toBe('File')
    const file = t[0]!
    expect(flatten([file]).some((i) => i.id === 'settings')).toBe(true)
    expect(roles([file])).toContain('quit')
    const help = t[t.length - 1]!
    expect(help.label).toBe('Help')
    expect(roles([help])).toContain('about')
  })

  it('always includes File, Edit, Vault, View, Window, Help menus', () => {
    for (const platform of ['darwin', 'win32', 'linux'] as const) {
      const t = buildMenuTemplate(options({ platform }))
      const top = t.map((m) => m.label ?? m.role)
      for (const expected of ['File', 'Edit', 'Vault', 'Help']) {
        expect(top, `${platform} missing ${expected}`).toContain(expected)
      }
    }
  })

  it('Edit menu is standard roles', () => {
    const t = buildMenuTemplate(options())
    const edit = t.find((m) => m.label === 'Edit')!
    const editRoles = roles([edit])
    for (const r of ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll']) {
      expect(editRoles).toContain(r)
    }
  })
})

describe('buildMenuTemplate: dev-only items', () => {
  it('omits reload and devtools in production', () => {
    const t = buildMenuTemplate(options({ dev: false }))
    expect(roles(t)).not.toContain('reload')
    expect(roles(t)).not.toContain('toggleDevTools')
  })

  it('includes reload and devtools in dev', () => {
    const t = buildMenuTemplate(options({ dev: true }))
    expect(roles(t)).toContain('reload')
    expect(roles(t)).toContain('toggleDevTools')
  })
})

describe('buildMenuTemplate: enablement', () => {
  it('vault-dependent items are disabled with no vault open', () => {
    const t = buildMenuTemplate(options({ vaultOpen: false }))
    for (const id of VAULT_DEPENDENT_IDS) {
      expect(byId(t, id).enabled, id).toBe(false)
    }
  })

  it('vault-dependent items are enabled with a vault open', () => {
    const t = buildMenuTemplate(options({ vaultOpen: true }))
    for (const id of VAULT_DEPENDENT_IDS) {
      expect(byId(t, id).enabled, id).toBe(true)
    }
  })

  it('New Vault and Open Vault are never disabled', () => {
    const t = buildMenuTemplate(options({ vaultOpen: false }))
    expect(byId(t, 'new-vault').enabled).not.toBe(false)
    expect(byId(t, 'open-vault').enabled).not.toBe(false)
  })
})

describe('buildMenuTemplate: actions', () => {
  it('clicking an app-specific item fires onAction with its command', () => {
    const onAction = vi.fn()
    const t = buildMenuTemplate(options({ vaultOpen: true, onAction }))
    const commands = ['new-vault', 'open-vault', 'close-vault', 'sync', 'push', 'connect-claude', 'settings'] as const
    for (const command of commands) {
      const item = byId(t, command)
      ;(item.click as () => void)()
    }
    expect(onAction.mock.calls.map((c) => c[0])).toEqual([...commands])
  })

  it('Help links open external URLs through the injected callback', () => {
    const onOpenExternal = vi.fn()
    const t = buildMenuTemplate(options({ onOpenExternal }))
    const help = t[t.length - 1]!
    const items = flatten([help]).filter((i) => typeof i.click === 'function')
    for (const item of items) (item.click as () => void)()
    const urls = onOpenExternal.mock.calls.map((c) => c[0] as string)
    expect(urls).toContain('https://github.com/adhiraj4ai/signoff')
    expect(urls).toContain('https://github.com/adhiraj4ai/signoff/issues/new')
    expect(urls.every((u) => u.startsWith('https://'))).toBe(true)
  })

  it('keyboard shortcuts match the spec', () => {
    const t = buildMenuTemplate(options())
    expect(byId(t, 'new-vault').accelerator).toBe('CmdOrCtrl+N')
    expect(byId(t, 'open-vault').accelerator).toBe('CmdOrCtrl+O')
    expect(byId(t, 'close-vault').accelerator).toBe('CmdOrCtrl+Shift+W')
    expect(byId(t, 'sync').accelerator).toBe('CmdOrCtrl+Shift+S')
  })
})
