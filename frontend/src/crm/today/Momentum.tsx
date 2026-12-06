import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { TrendingUp } from 'lucide-react'
import { Skeleton } from '../../workspace/ui/Skeleton'
import { count, dayLabel } from '../lib/format'
import type { Home } from '../lib/types'
import { shortDay } from '../insights/insightsMath'
import { Card } from '../ui/Card'
import { sectionAfter } from '../ui/SectionNav'
import { CountUp } from '../ui/motion'
import {
  areaPath, axisDays, curvePath, keyIndex, MOMENTUM_PARAM, MOMENTUM_TABS, momentumLines, momentumTabOf, nearestIndex, plot, scaleOf,
  type MomentumLine, type MomentumTab, type SeriesKey,
} from './homeLogic'
import { FIGURE, MODULE, ModuleState } from './parts'

const HEIGHT = 248
const LEFT = 36
const RIGHT = 14
const TOP = 12
const BOTTOM = 28

/**
 * Momentum (round 6): the period day by day as one chart drawn by hand — the new leads, what was won and lost, or the
 * website chats. Soft lines under a few gridlines, an area under each line, drawn in from the left; a pointer, or the
 * arrow keys once the chart has the focus, puts a crosshair on a day and names its values. The same figures are a
 * table for a screen reader. The tab is kept in the address.
 */
export function Momentum({ home, loading, error, onRetry, lang }: { home: Home | undefined; loading: boolean; error: unknown; onRetry: () => void; lang: string }) {
  const { t } = useTranslation()
  const [search, setSearch] = useSearchParams()
  const tab = momentumTabOf(search.get(MOMENTUM_PARAM))
  const choose = (next: MomentumTab) => setSearch(prev => {
    const out = new URLSearchParams(prev)
    out.set(MOMENTUM_PARAM, next)
    return out
  }, { replace: true })
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const next = sectionAfter(MOMENTUM_TABS, tab, e.key)
    if (!next) return
    e.preventDefault()
    choose(next)
    document.getElementById(`crm-momentum-${next}`)?.focus()
  }
  const tabs: Record<MomentumTab, string> = {
    leads: t('crm.today.momentum.leads', 'Leads'),
    closed: t('crm.today.momentum.closed', 'Won and lost'),
    chats: t('crm.today.momentum.chats', 'Chats'),
  }
  const names: Record<SeriesKey, string> = {
    leads: t('crm.today.kpi.leads', 'New leads'),
    won: t('crm.today.kpi.won', 'Won'),
    lost: t('crm.today.momentum.lost', 'Lost'),
    chats: t('crm.today.kpi.chats', 'Website chats'),
  }
  const title = t('crm.today.momentum.title', 'Momentum')
  const lines = home ? momentumLines(home.series, tab) : []
  const failed = !home && !loading && !!error

  return (
    <Card title={title} icon={TrendingUp} tone="accent" fill className={MODULE}
      description={t('crm.today.momentum.line', 'The period day by day. Point at the chart, or use the arrow keys, to read a day.')}
      hint={home ? t('crm.today.kpi.days', '{{days}} days', { days: home.days }) : undefined}>
      {/* The views are offered while there is something to view: a read that failed leaves only its own word. */}
      <div className={`flex flex-wrap items-center gap-x-4 gap-y-3 ${failed ? 'hidden' : ''}`}>
        <div role="tablist" aria-label={title} className="inline-flex max-w-full overflow-x-auto rounded-full border border-a-border bg-a-surface-2 p-0.5">
          {MOMENTUM_TABS.map(key => (
            <button key={key} type="button" role="tab" id={`crm-momentum-${key}`} aria-selected={key === tab} aria-controls="crm-momentum-panel" tabIndex={key === tab ? 0 : -1}
              onClick={() => choose(key)} onKeyDown={onKey}
              className={`min-h-8 whitespace-nowrap rounded-full px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-a-accent ${key === tab ? 'bg-a-surface text-a-text shadow-a-sm' : 'text-a-text-2 hover:text-a-text'}`}>
              {tabs[key]}
            </button>
          ))}
        </div>
        {home && (
          <dl className="ml-auto flex flex-wrap items-center gap-x-5 gap-y-1">
            {lines.map(line => (
              <div key={line.key} data-series={line.key} className="flex items-baseline gap-2">
                <dt className="flex items-center gap-1.5 text-xs text-a-text-2"><span aria-hidden className="crm-home-swatch inline-block h-2 w-2 rounded-full" />{names[line.key]}</dt>
                <dd className={`${FIGURE} text-[24px] leading-none`}><CountUp value={line.total} format={n => count(n, lang)} /></dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <div id="crm-momentum-panel" role="tabpanel" aria-labelledby={`crm-momentum-${tab}`} className={`flex flex-1 flex-col ${failed ? '' : 'mt-3'}`}>
        <ModuleState loading={loading} error={home ? null : error} onRetry={onRetry} skeleton={<Skeleton className="h-[248px] w-full rounded-xl" />}>
          {home && <Chart key={`${tab}-${home.days}`} lines={lines} dates={home.series.dates} names={names} lang={lang} label={`${title}: ${tabs[tab]}`} />}
        </ModuleState>
      </div>
    </Card>
  )
}

function Chart({ lines, dates, names, lang, label }: { lines: MomentumLine[]; dates: string[]; names: Record<SeriesKey, string>; lang: string; label: string }) {
  const { t } = useTranslation()
  const box = useRef<HTMLDivElement>(null)
  const gradient = useId()
  const [width, setWidth] = useState(720)
  const [at, setAt] = useState<number | null>(null)
  // The chart is drawn at its own width, so its strokes and its words are never stretched.
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const read = () => setWidth(Math.max(240, Math.round(el.clientWidth)))
    read()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(read)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const n = dates.length
  const innerW = width - LEFT - RIGHT
  const innerH = HEIGHT - TOP - BOTTOM
  const { top, ticks } = scaleOf(Math.max(0, ...lines.flatMap(l => l.values)))
  const drawn = lines.map(line => ({ ...line, points: plot(line.values, innerW, innerH, top) }))
  const xs = drawn[0]?.points ?? []
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    setAt(nearestIndex(e.clientX - rect.left - LEFT, innerW, n))
  }
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = keyIndex(at, e.key, n)
    if (next === null) return
    e.preventDefault()
    setAt(next < 0 ? null : next)
  }
  const x = at === null ? null : xs[at]?.x ?? null
  const said = at === null ? '' : `${dayLabel(dates[at], lang)}: ${lines.map(l => `${names[l.key]} ${count(l.values[at] ?? 0, lang)}`).join(', ')}`

  return (
    <div ref={box} data-chart="" role="group" aria-label={t('crm.today.momentum.chart', '{{name}}, a chart. The arrow keys read a day.', { name: label })} tabIndex={0}
      onPointerMove={onMove} onPointerLeave={() => setAt(null)} onKeyDown={onKey} onBlur={() => setAt(null)}
      className="relative cursor-crosshair touch-pan-y rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-a-accent" style={{ height: HEIGHT }}>
      {/* The scale and the days. */}
      <svg width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} className="absolute inset-0 block" aria-hidden>
        {ticks.map(tick => {
          const y = TOP + innerH - (tick / top) * innerH
          return (
            <g key={tick}>
              <line x1={LEFT} x2={width - RIGHT} y1={y} y2={y} className="crm-home-grid" />
              <text x={LEFT - 8} y={y + 4} textAnchor="end" className="crm-home-axis">{count(tick, lang)}</text>
            </g>
          )
        })}
        {axisDays(n, width < 480 ? 4 : 6).map(i => (
          <text key={i} x={LEFT + (xs[i]?.x ?? 0)} y={HEIGHT - 8} textAnchor={i === n - 1 ? 'end' : i === 0 ? 'start' : 'middle'} className="crm-home-axis">{shortDay(dates[i], lang)}</text>
        ))}
      </svg>
      {/* The lines, drawn in from the left. */}
      <div className="crm-home-reveal absolute inset-0">
        <svg width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} className="block" aria-hidden>
          <g transform={`translate(${LEFT} ${TOP})`}>
            {drawn.map(line => (
              <g key={line.key} data-series={line.key}>
                <defs>
                  <linearGradient id={`${gradient}-${line.key}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" className="crm-home-stop-a" /><stop offset="1" className="crm-home-stop-b" /></linearGradient>
                </defs>
                <path d={areaPath(line.points, innerH)} fill={`url(#${gradient}-${line.key})`} />
                <path d={curvePath(line.points)} className="crm-home-line" />
              </g>
            ))}
            {x !== null && at !== null && (
              <g data-crosshair="">
                <line x1={x} x2={x} y1={0} y2={innerH} className="crm-home-cross" />
                {drawn.map(line => line.points[at] && <circle key={line.key} data-series={line.key} cx={x} cy={line.points[at].y} r={4.5} className="crm-home-dot" />)}
              </g>
            )}
          </g>
        </svg>
      </div>
      {x !== null && at !== null && (
        <div aria-hidden data-tooltip="" className="pointer-events-none absolute top-2 z-10 min-w-[8.5rem] rounded-xl border border-a-border bg-a-surface-2 px-3 py-2 text-xs shadow-a-lg"
          style={x > innerW * 0.6 ? { right: width - LEFT - x + 12 } : { left: LEFT + x + 12 }}>
          <p className="font-semibold text-a-text">{dayLabel(dates[at], lang)}</p>
          {lines.map(line => (
            <p key={line.key} data-series={line.key} className="mt-1 flex items-center justify-between gap-4 text-a-text-2">
              <span className="flex items-center gap-1.5"><span className="crm-home-swatch inline-block h-2 w-2 rounded-full" />{names[line.key]}</span>
              <span className="font-semibold tabular-nums text-a-text">{count(line.values[at] ?? 0, lang)}</span>
            </p>
          ))}
        </div>
      )}
      <span className="sr-only" aria-live="polite">{said}</span>
      <table className="sr-only">
        <caption>{label}</caption>
        <thead><tr><th scope="col">{t('crm.today.momentum.day', 'Day')}</th>{lines.map(l => <th key={l.key} scope="col">{names[l.key]}</th>)}</tr></thead>
        <tbody>
          {dates.map((day, i) => (
            <tr key={day}><th scope="row">{shortDay(day, lang)}</th>{lines.map(l => <td key={l.key}>{l.values[i] ?? 0}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
