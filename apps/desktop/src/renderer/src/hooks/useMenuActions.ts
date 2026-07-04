import { useEffect, useRef } from 'react'
import type { MenuCommand } from '@shared/ipc-types'

export type MenuHandlers = Partial<Record<MenuCommand, () => void>>

/**
 * Bridge native menu commands to renderer handlers. Subscribes once and reads
 * handlers through a ref so callers can pass fresh closures every render, and
 * reports vault-open state so main can enable/disable vault-dependent items.
 */
export function useMenuActions(handlers: MenuHandlers, vaultOpen: boolean): void {
  const handlersRef = useRef(handlers)
  handlersRef.current = handlers

  useEffect(
    () =>
      window.signoff.menu.onAction((command) => {
        handlersRef.current[command]?.()
      }),
    []
  )

  useEffect(() => {
    window.signoff.menu.setState({ vaultOpen })
  }, [vaultOpen])
}
