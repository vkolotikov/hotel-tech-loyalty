import { useTranslation } from 'react-i18next'
import { ChevronDown } from 'lucide-react'
import { signalText, signalTone, splitSignals } from '../lib/signals'
import type { Signal, Task } from '../lib/types'

/**
 * What the server found worth a look (My day's heads-up, the Planner's and Insights' "Worth a look"), the most serious
 * first as it ranked them: each with a dot in its tone. Since 2026-11-29 ("minimize copy") the first four show and the
 * rest open at a press, so a long list of the same sentence for each person does not push the page down.
 */
export function SignalList({ signals, names, units }: {
  signals: readonly Signal[]
  names: { person: (key: string) => string | undefined; task: (id: number) => Pick<Task, 'title'> | undefined }
  units: { h: string; min: string }
}) {
  const { t } = useTranslation()
  const { shown, more } = splitSignals(signals)
  const row = (s: Signal, i: number) => (
    <li key={i} className="flex gap-2 text-sm">
      <span aria-hidden className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${signalTone(s.code) === 'danger' ? 'bg-a-danger' : signalTone(s.code) === 'info' ? 'bg-a-st-progress' : 'bg-a-st-pending'}`} />
      <span className="text-a-text">{signalText(t, s, names, units)}</span>
    </li>
  )
  return (
    <div data-signals={signals.length}>
      <ul className="space-y-2">{shown.map(row)}</ul>
      {more.length > 0 && (
        <details className="group/more mt-2">
          <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-full text-xs font-semibold text-a-accent-text [&::-webkit-details-marker]:hidden">
            {t('time.common.more_n', '+{{count}} more', { count: more.length })}
            <ChevronDown size={13} aria-hidden className="transition-transform group-open/more:rotate-180" />
          </summary>
          <ul className="mt-2 space-y-2">{more.map((s, i) => row(s, shown.length + i))}</ul>
        </details>
      )}
    </div>
  )
}
