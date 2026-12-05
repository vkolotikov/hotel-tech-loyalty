import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

/**
 * Round 6 (owner 2026-12-05): a value a person typed is never lost silently. An editor inside Settings says while it
 * holds unsaved changes (`useUnsaved`); whoever is about to take the person away — another section, another part,
 * another brand, a link out — asks first (`useLeaveGuard`), and the browser asks before the tab is closed or reloaded.
 */
type Registry = { set: (id: string, dirty: boolean) => void; any: () => boolean }

const UnsavedContext = createContext<Registry | null>(null)

/** Whether anything in the registry is unsaved. */
// eslint-disable-next-line react-refresh/only-export-components
export function anyUnsaved(entries: ReadonlyMap<string, boolean>): boolean {
  return [...entries.values()].some(Boolean)
}

export function UnsavedProvider({ children }: { children: ReactNode }) {
  const entries = useRef(new Map<string, boolean>())
  const registry = useMemo<Registry>(() => ({
    set: (id, dirty) => { if (dirty) entries.current.set(id, true); else entries.current.delete(id) },
    any: () => anyUnsaved(entries.current),
  }), [])
  return <UnsavedContext.Provider value={registry}>{children}</UnsavedContext.Provider>
}

/** An editor reports its unsaved state under its own name; leaving the screen (unmounting) clears it. */
// eslint-disable-next-line react-refresh/only-export-components
export function useUnsaved(id: string, dirty: boolean): void {
  const registry = useContext(UnsavedContext)
  useEffect(() => {
    registry?.set(id, dirty)
    return () => registry?.set(id, false)
  }, [registry, id, dirty])
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
}

/** Asks before unsaved changes are left: true when there is nothing unsaved, or the person said to leave them. */
// eslint-disable-next-line react-refresh/only-export-components
export function useLeaveGuard(): () => boolean {
  const { t } = useTranslation()
  const registry = useContext(UnsavedContext)
  return useCallback(() => !registry?.any() || window.confirm(t('crm.settings.leave_unsaved')), [registry, t])
}
