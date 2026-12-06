import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { BarChart3, CalendarDays, PieChart } from 'lucide-react'
import { Skeleton } from '../../workspace/ui/Skeleton'
import { count, percent } from '../lib/format'
import { staggerDelay } from '../lib/motion'
import type { Home } from '../lib/types'
import { sourceLabel } from '../leads/leadWords'
import { Card } from '../ui/Card'
import { IconButton } from '../ui/IconButton'
import { CountUp } from '../ui/motion'
import { isoWeekdayName, isoWeekdayShort, sourceArcs, weekdayBars } from './homeLogic'
import { FIGURE, MODULE, ModuleState } from './parts'

/**
 * Two drawings of the period's new leads (2026-12-06, "more … graphs, minimal copy"): where they came from, as a ring
 * in parts, and on which weekdays, as seven columns. Every count is the server's (`crm/home` `sources`, `weekdays`);
 * the page works out only a share of the total and a column's height against the fullest.
 */
interface GraphProps { home: Home | undefined; loading: boolean; error: unknown; onRetry: () => void; lang: string }

const SIZE = 148
const STROKE = 18
const RADIUS = (SIZE - STROKE) / 2 - 3

/** Where the leads came from: the ring, the total in its middle, and each source with its count and share beside it. */
export function Sources({ home, loading, error, onRetry, lang }: GraphProps) {
  const { t } = useTranslation()
  const [at, setAt] = useState<string | null>(null)
  const arcs = sourceArcs(home?.sources)
  const total = home?.sources?.total ?? 0
  const gap = arcs.length > 1 ? 1.2 : 0
  const name = (source: string | null) => source === null ? t('crm.today.sources.other', 'Other') : sourceLabel(t, source)

  return (
    <Card title={t('crm.today.sources.title', 'Lead sources')} icon={PieChart} hue="pink" fill className={MODULE}
      description={t('crm.today.sources.line', 'Where the period’s new leads came from. “Other” holds the smaller sources and the leads that name none.')}
      hint={home ? t('crm.today.kpi.days', '{{days}} days', { days: home.days }) : undefined}
      action={<IconButton icon={BarChart3} size="sm" label={t('crm.today.week_more', 'Insights')} to={`/crm/insights?days=${home?.days ?? 30}`} />}>
      <ModuleState loading={loading} error={home ? null : error} onRetry={onRetry} skeleton={<Skeleton className="h-[9.25rem] w-full rounded-xl" />}>
        <div className="flex flex-1 flex-wrap items-center justify-center gap-x-6 gap-y-4">
          <span className="relative inline-grid shrink-0 place-items-center" style={{ width: SIZE, height: SIZE }}>
            <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} className="-rotate-90" aria-hidden>
              <circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none" strokeWidth={STROKE} className="crm-home-ring-track" />
              {arcs.map((arc, i) => {
                const length = Math.max(0.6, arc.length - gap)
                return (
                  <circle key={arc.key} data-hue={arc.hue} cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} pathLength={100} className="crm-home-arc"
                    strokeWidth={at === arc.key ? STROKE + 5 : STROKE} strokeDasharray={`${length} ${100 - length}`} strokeDashoffset={-arc.start}
                    style={{ animationDelay: `${staggerDelay(i, 110)}ms` }} />
                )
              })}
            </svg>
            <span className="absolute inset-0 grid place-content-center text-center">
              <span className={`${FIGURE} text-[28px] leading-none`}><CountUp value={total} format={n => count(n, lang)} /></span>
              <span className="mt-1 text-xs text-a-text-2">{t('crm.today.momentum.leads', 'Leads')}</span>
            </span>
          </span>
          {arcs.length === 0
            ? <p className="text-sm text-a-text-2">{t('crm.today.sources.empty', 'No new leads in the period')}</p>
            : (
              <ul className="min-w-[11rem] flex-1 space-y-1">
                {arcs.map(arc => (
                  <li key={arc.key} data-hue={arc.hue} data-source={arc.source ?? ''} onPointerEnter={() => setAt(arc.key)} onPointerLeave={() => setAt(null)}
                    className={`flex items-center gap-2.5 rounded-lg px-2 py-1 text-sm transition-colors ${at === arc.key ? 'bg-a-surface-2' : ''}`}>
                    <span aria-hidden className="crm-home-hue-dot h-2.5 w-2.5 shrink-0 rounded-full" />
                    <span className="min-w-0 flex-1 truncate text-a-text" title={name(arc.source)}>{name(arc.source)}</span>
                    <span className="shrink-0 font-semibold tabular-nums text-a-text">{count(arc.count, lang)}</span>
                    <span className="w-10 shrink-0 text-right text-xs tabular-nums text-a-text-2">{percent(arc.count, total)} %</span>
                  </li>
                ))}
              </ul>
            )}
        </div>
      </ModuleState>
    </Card>
  )
}

/** On which weekdays the leads come in: seven columns that rise, the fullest in its own colour, today named. */
export function Weekdays({ home, loading, error, onRetry, lang }: GraphProps) {
  const { t } = useTranslation()
  const bars = weekdayBars(home?.weekdays)
  const title = t('crm.today.weekdays.title', 'Busiest days')

  return (
    <Card title={title} icon={CalendarDays} hue="amber" fill className={MODULE}
      description={t('crm.today.weekdays.line', 'New leads by weekday, over the whole weeks of the period that end today.')}
      hint={home ? t('crm.today.kpi.days', '{{days}} days', { days: home.days }) : undefined}>
      <ModuleState loading={loading} error={home ? null : error} onRetry={onRetry} skeleton={<Skeleton className="h-[9.25rem] w-full rounded-xl" />}>
        <ol aria-label={title} className="grid min-h-[9.25rem] flex-1 grid-cols-7 items-stretch gap-1.5 @[30rem]:gap-2.5">
          {bars.map((bar, i) => (
            <li key={bar.weekday} data-weekday={bar.weekday} data-hue={bar.count === 0 ? 'none' : bar.best ? 'amber' : 'blue'}
              aria-label={`${isoWeekdayName(bar.weekday, lang)}: ${count(bar.count, lang)}`} className="flex min-w-0 flex-col items-center gap-1.5">
              <span aria-hidden className={`text-xs tabular-nums ${bar.best ? 'crm-home-hue-text font-semibold' : 'text-a-text-2'}`}>{count(bar.count, lang)}</span>
              <span aria-hidden className="flex w-full flex-1 items-end justify-center">
                <span className="crm-home-col block w-full max-w-10 rounded-t-lg rounded-b-sm" style={{ height: `${Math.max(4, bar.share)}%`, animationDelay: `${staggerDelay(i, 70)}ms` }} />
              </span>
              <span aria-hidden className={`max-w-full truncate rounded-full px-1.5 text-xs ${bar.today ? 'bg-a-accent font-semibold text-a-accent-ink' : 'text-a-text-2'}`}>{isoWeekdayShort(bar.weekday, lang)}</span>
            </li>
          ))}
        </ol>
      </ModuleState>
    </Card>
  )
}
