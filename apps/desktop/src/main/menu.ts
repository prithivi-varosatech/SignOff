import type { MenuItemConstructorOptions } from 'electron'
import type { MenuCommand } from '../shared/ipc-types.js'

export interface MenuTemplateOptions {
  platform: NodeJS.Platform
  dev: boolean
  vaultOpen: boolean
  onAction: (command: MenuCommand) => void
  onOpenExternal: (url: string) => void
}

/** Menu item ids whose enabled state follows whether a vault is open. */
export const VAULT_DEPENDENT_IDS: readonly MenuCommand[] = [
  'close-vault',
  'sync',
  'push',
  'connect-claude',
  'settings',
]

const GITHUB_URL = 'https://github.com/adhiraj4ai/signoff'
const ISSUES_URL = 'https://github.com/adhiraj4ai/signoff/issues/new'

/**
 * Pure template builder — no Electron side effects, so it is unit-testable in
 * a plain node environment (same approach as security.ts). The caller feeds
 * clicks back through onAction/onOpenExternal.
 */
export function buildMenuTemplate(opts: MenuTemplateOptions): MenuItemConstructorOptions[] {
  const { platform, dev, vaultOpen, onAction, onOpenExternal } = opts
  const mac = platform === 'darwin'

  const command = (
    id: MenuCommand,
    label: string,
    extra: Partial<MenuItemConstructorOptions> = {}
  ): MenuItemConstructorOptions => ({ id, label, click: () => onAction(id), ...extra })

  const vaultCommand = (
    id: MenuCommand,
    label: string,
    extra: Partial<MenuItemConstructorOptions> = {}
  ): MenuItemConstructorOptions => command(id, label, { enabled: vaultOpen, ...extra })

  const settingsItem = vaultCommand('settings', 'Settings…', { accelerator: 'CmdOrCtrl+,' })

  const appMenu: MenuItemConstructorOptions[] = mac
    ? [
        {
          label: 'Signoff',
          submenu: [
            { role: 'about', label: 'About Signoff' },
            { type: 'separator' },
            settingsItem,
            { type: 'separator' },
            { role: 'services' },
            { type: 'separator' },
            { role: 'hide' },
            { role: 'hideOthers' },
            { role: 'unhide' },
            { type: 'separator' },
            { role: 'quit' },
          ],
        },
      ]
    : []

  const fileMenu: MenuItemConstructorOptions = {
    label: 'File',
    submenu: [
      command('new-vault', 'New Vault…', { accelerator: 'CmdOrCtrl+N' }),
      command('open-vault', 'Open Vault…', { accelerator: 'CmdOrCtrl+O' }),
      { type: 'separator' },
      vaultCommand('close-vault', 'Close Vault', { accelerator: 'CmdOrCtrl+Shift+W' }),
      { type: 'separator' },
      ...(mac ? [] : [settingsItem, { type: 'separator' } as MenuItemConstructorOptions]),
      mac ? { role: 'close' } : { role: 'quit' },
    ],
  }

  const editMenu: MenuItemConstructorOptions = {
    label: 'Edit',
    submenu: [
      { role: 'undo' },
      { role: 'redo' },
      { type: 'separator' },
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { role: 'selectAll' },
    ],
  }

  const vaultMenu: MenuItemConstructorOptions = {
    label: 'Vault',
    submenu: [
      vaultCommand('sync', 'Sync Now', { accelerator: 'CmdOrCtrl+Shift+S' }),
      vaultCommand('push', 'Push'),
      { type: 'separator' },
      vaultCommand('connect-claude', 'Connect Claude Code…'),
    ],
  }

  const viewMenu: MenuItemConstructorOptions = {
    label: 'View',
    submenu: [
      ...(dev
        ? [{ role: 'reload' } as MenuItemConstructorOptions, { role: 'toggleDevTools' } as MenuItemConstructorOptions, { type: 'separator' } as MenuItemConstructorOptions]
        : []),
      { role: 'resetZoom' },
      { role: 'zoomIn' },
      { role: 'zoomOut' },
      { type: 'separator' },
      { role: 'togglefullscreen' },
    ],
  }

  const windowMenu: MenuItemConstructorOptions = { role: 'windowMenu' }

  const helpMenu: MenuItemConstructorOptions = {
    label: 'Help',
    submenu: [
      ...(mac
        ? []
        : [{ role: 'about', label: 'About Signoff' } as MenuItemConstructorOptions, { type: 'separator' } as MenuItemConstructorOptions]),
      { label: 'Signoff on GitHub', click: () => onOpenExternal(GITHUB_URL) },
      { label: 'Report an Issue', click: () => onOpenExternal(ISSUES_URL) },
    ],
  }

  return [...appMenu, fileMenu, editMenu, vaultMenu, viewMenu, windowMenu, helpMenu]
}
