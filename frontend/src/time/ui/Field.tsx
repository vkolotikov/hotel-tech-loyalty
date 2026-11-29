import { useId, type ReactNode } from 'react'
import { InfoTip } from './InfoTip'

/**
 * A labelled control whose explanation is an (i) beside the label, not a sentence under it (2026-11-29, "no need
 * unnecessary descriptions"). The label names the control by its id; the (i) sits outside the label, so a press on it
 * never lands on the control. `fact` is a short piece of data at the end of the label's row ("Ends at 10:30").
 */
export function TipField({ label, tip, fact, children }: { label: string; tip?: string; fact?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div className="min-w-0">
      {/* As tall as a plain field's label (16 px), so a field with an (i) lines up with one without beside it. */}
      <div className="mb-1 flex h-4 items-center gap-1">
        <label htmlFor={id} className="text-xs font-medium text-a-text-2">{label}</label>
        {tip && <InfoTip text={tip} />}
        {fact !== undefined && fact !== null && fact !== '' && <span className="ml-auto min-w-0 truncate text-xs text-a-text-2">{fact}</span>}
      </div>
      {children(id)}
    </div>
  )
}

/** A group of controls under one title, its explanation an (i) beside it. */
export function Group({ title, tip, action, children }: { title: string; tip?: string; action?: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <div role="group" aria-labelledby={id} className="space-y-2">
      <div className="flex min-h-6 items-center gap-1">
        <p id={id} className="text-sm font-semibold text-a-text">{title}</p>
        {tip && <InfoTip text={tip} />}
        {action && <div className="ml-auto flex shrink-0 items-center gap-2">{action}</div>}
      </div>
      {children}
    </div>
  )
}
