import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { CheckCircle2, AlertTriangle } from 'lucide-react'

type ToastTone = 'success' | 'danger'
/** One thing a toast offers to do (Undo): its word, and what a press does. The toast goes once it is pressed. */
export interface ToastAction { label: string; run: () => void }
interface Toast { id: number; text: string; tone: ToastTone; action?: ToastAction }
type Say = (text: string, tone?: ToastTone, action?: ToastAction) => void

/**
 * The lines shown once a new one is said: the last two stay with it, and a line with something to press replaces the
 * one before it of the same kind (the last change is the one to undo).
 */
// eslint-disable-next-line react-refresh/only-export-components
export function queued<T extends { action?: unknown }>(list: readonly T[], toast: T): T[] {
  return [...(toast.action ? list.filter(t => !t.action) : list).slice(-2), toast]
}

/** How long a line stays, in milliseconds: longer when it warns or offers something to press. */
// eslint-disable-next-line react-refresh/only-export-components
export function staysFor(toast: { tone: ToastTone; action?: unknown }): number {
  return toast.tone === 'danger' || toast.action ? 6000 : 3500
}

const ToastContext = createContext<Say>(() => {})

/**
 * Say that something happened ("Saved", "Sent"): a short line at the foot of the screen, read out politely. With an
 * `action` (2026-11-29: a task moved or resized by hand offers Undo) the line carries a button and stays a little longer.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useToast(): Say {
  return useContext(ToastContext)
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const next = useRef(1)
  const timers = useRef<number[]>([])
  useEffect(() => () => { timers.current.forEach(id => window.clearTimeout(id)) }, [])

  const say = useCallback<Say>((text, tone = 'success', action) => {
    const id = next.current++
    const toast = { id, text, tone, action }
    setToasts(list => queued(list, toast))
    timers.current.push(window.setTimeout(() => setToasts(list => list.filter(t => t.id !== id)), staysFor(toast)))
  }, [])
  const press = (toast: Toast) => { setToasts(list => list.filter(t => t.id !== toast.id)); toast.action?.run() }

  return (
    <ToastContext.Provider value={say}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4">
        {toasts.map(toast => (
          <div key={toast.id} role={toast.tone === 'danger' ? 'alert' : 'status'}
            className="pointer-events-auto flex max-w-md items-center gap-2 rounded-xl border border-a-border bg-a-surface px-4 py-2.5 text-sm text-a-text shadow-a-lg animate-a-pop">
            {toast.tone === 'danger'
              ? <AlertTriangle size={16} aria-hidden className="shrink-0 text-a-danger" />
              : <CheckCircle2 size={16} aria-hidden className="shrink-0 text-a-st-confirmed" />}
            <span className="min-w-0">{toast.text}</span>
            {toast.action && (
              <button type="button" data-toast-action="" onClick={() => press(toast)}
                className="-my-1 -mr-2 ml-1 shrink-0 rounded-lg px-2 py-1 text-sm font-semibold text-a-accent-text hover:bg-a-accent/10 focus-visible:outline-2 focus-visible:outline-a-accent">
                {toast.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}
