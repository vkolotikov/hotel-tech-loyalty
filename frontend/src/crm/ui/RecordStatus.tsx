import { useEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, type LucideIcon } from 'lucide-react'
import { TONE_CHIP, type Tone } from './tones'

export interface RecordStep {
  key: string | number
  label: string
  actionLabel: string
  state: 'done' | 'current' | 'next'
  onPick: () => void
}

/** The record's own standing, above its navigation. Only an ordered workflow gets a progress track. */
export function RecordStatus({ label, value, icon: Icon, tone = 'progress', color, children, steps, busy }: {
  label: string; value: ReactNode; icon: LucideIcon; tone?: Tone; color?: string | null
  children?: ReactNode; steps?: RecordStep[]; busy?: boolean
}) {
  const { t } = useTranslation()
  const track = useRef<HTMLOListElement>(null)
  const at = steps?.findIndex(step => step.state === 'current') ?? -1
  const total = steps?.length ?? 0
  const current = steps?.[at]?.key
  useEffect(() => {
    const list = track.current
    const active = list?.querySelector<HTMLElement>('[aria-current="step"]')
    if (!list || !active) return
    const reveal = () => {
      const row = list.getBoundingClientRect()
      const item = active.getBoundingClientRect()
      if (item.left < row.left) list.scrollLeft += item.left - row.left
      else if (item.right > row.right) list.scrollLeft += item.right - row.right
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(list)
    return () => observer.disconnect()
  }, [current, total])
  return <section aria-label={label} className="@container min-w-0 rounded-xl border border-a-border bg-a-surface-2/50 px-3 py-2">
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${TONE_CHIP[tone]}`}><Icon size={16} aria-hidden /></span>
      <span className="text-xs font-medium text-a-text-2">{label}</span>
      {color && <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />}
      <div className="min-w-0 break-words text-sm font-semibold text-a-text [overflow-wrap:anywhere]">{value}</div>
      {at >= 0 && <span className="sr-only shrink-0 text-xs tabular-nums text-a-text-2 @lg:not-sr-only">{t('crm.leads.stage_of', 'step {{at}} of {{total}}', { at: at + 1, total })}</span>}
      {children && <div className="ml-auto flex flex-wrap items-center gap-1.5">{children}</div>}
    </div>
    {!!steps?.length && <div className="mt-1 flex items-center gap-2">
      <ol ref={track} aria-label={label} className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:thin]">
        {steps.map(step => <li key={step.key} className="min-w-7 flex-1 @lg:min-w-14">
          <button type="button" aria-label={step.actionLabel} title={step.label} aria-current={step.state === 'current' ? 'step' : undefined}
            disabled={busy || step.state === 'current'} onClick={step.onPick}
            className="group flex min-h-6 w-full flex-col justify-center gap-1 rounded px-0.5 text-left focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-a-accent disabled:cursor-default">
            <span aria-hidden className={`block h-1.5 w-full rounded-full ${step.state === 'current' ? 'bg-a-st-progress ring-1 ring-a-st-progress' : step.state === 'done' ? 'bg-a-st-progress/60' : 'bg-a-border group-hover:bg-a-accent/50'}`} />
            <span aria-hidden className={`hidden w-full items-center gap-1 text-xs @lg:flex ${step.state === 'current' ? 'font-semibold text-a-text' : 'text-a-text-2'}`}>
              {step.state === 'done' && <Check size={11} className="shrink-0" />}<span className="truncate">{step.label}</span>
            </span>
          </button>
        </li>)}
      </ol>
      {at >= 0 && <span aria-hidden className="shrink-0 text-xs tabular-nums text-a-text-2 @lg:hidden">{at + 1}/{total}</span>}
    </div>}
  </section>
}
