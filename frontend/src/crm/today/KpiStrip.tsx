import { useId, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { LucideIcon } from 'lucide-react'
import { Bot, Coins, MessageCircle, Target, Trophy, UserPlus } from 'lucide-react'
import { Skeleton } from '../../workspace/ui/Skeleton'
import { count, money } from '../lib/format'
import type { Home } from '../lib/types'
import { ChangeLine } from '../insights/charts'
import { changeTone, PERIODS, shortDay, type Period } from '../insights/insightsMath'
import { InfoTip } from '../ui/InfoTip'
import { CountUp, GrowBar, Rise } from '../ui/motion'
import { TONE_CHIP, type Tone } from '../ui/tones'
import { areaPath, curvePath, figureSize, keyIndex, kpiTiles, nearestIndex, plot, type KpiKey, type KpiTile, type SeriesKey } from './homeLogic'
import { FIGURE, ModuleState } from './parts'

const META: Record<KpiKey, { icon: LucideIcon; tone: Tone; series: SeriesKey }> = {
  leads: { icon: UserPlus, tone: 'accent', series: 'leads' },
  won: { icon: Trophy, tone: 'success', series: 'won' },
  win_rate: { icon: Target, tone: 'progress', series: 'won' },
  won_value: { icon: Coins, tone: 'success', series: 'won' },
  chats: { icon: MessageCircle, tone: 'ai', series: 'chats' },
  ai_resolved: { icon: Bot, tone: 'ai', series: 'chats' },
}
const BADGE = { good: 'bg-a-st-confirmed/12', bad: 'bg-a-danger/12', plain: 'bg-a-surface-2' } as const
const GRID = 'grid grid-cols-2 gap-3 @[44rem]:grid-cols-3 @[86rem]:grid-cols-6'
/** A figure's size by its length (`figureSize`), stepping up with the page's width (sizes in pixels: see `FIGURE` in parts). */
const SIZE = {
  lg: 'text-[28px] @[44rem]:text-[30px]',
  md: 'text-[20px] @[30rem]:text-[26px] @[44rem]:text-[28px]',
  sm: 'text-[18px] @[30rem]:text-[22px] @[44rem]:text-[24px]',
} as const

/**
 * The period's six figures (round 6): each counts up to the server's figure, says how it moved against the period
 * straight before, draws its days where the server answers them, and leads to where it lives. The period (7, 30 or
 * 90 days) is kept in the address.
 */
export function KpiStrip({ home, loading, error, onRetry, days, onDays, lang }: {
  home: Home | undefined; loading: boolean; error: unknown; onRetry: () => void; days: Period; onDays: (days: Period) => void; lang: string
}) {
  const { t } = useTranslation()
  const title = t('crm.today.kpi.title', 'Your numbers')
  return (
    <section aria-label={title} className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <h2 className="whitespace-nowrap text-sm font-semibold text-a-text">{title}</h2>
          <InfoTip text={t('crm.today.kpi.line', 'Each figure of the period, against the same number of days straight before it.')} />
          {home && <span className="hidden truncate text-xs text-a-text-2 @[30rem]:inline">{shortDay(home.from, lang)} – {shortDay(home.to, lang)}</span>}
        </div>
        <div role="group" aria-label={t('crm.today.kpi.period', 'Period')} className="inline-flex rounded-full border border-a-border bg-a-surface p-0.5 shadow-a-sm">
          {PERIODS.map(p => (
            <button key={p} type="button" aria-pressed={p === days} onClick={() => onDays(p)}
              className={`min-h-8 rounded-full px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-a-accent ${p === days ? 'bg-a-accent text-a-accent-ink' : 'text-a-text-2 hover:text-a-text'}`}>
              {t('crm.today.kpi.days', '{{days}} days', { days: p })}
            </button>
          ))}
        </div>
      </div>
      <ModuleState loading={loading} error={home ? null : error} onRetry={onRetry} boxed
        skeleton={<div className={GRID}>{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-[9.75rem] rounded-2xl" />)}</div>}>
        {home && (
          <div className={GRID}>
            {kpiTiles(home).map((tile, i) => <Tile key={tile.key} tile={tile} index={i} home={home} lang={lang} />)}
          </div>
        )}
      </ModuleState>
    </section>
  )
}

function Tile({ tile, index, home, lang }: { tile: KpiTile; index: number; home: Home; lang: string }) {
  const { t } = useTranslation()
  const { icon: Icon, tone, series } = META[tile.key]
  const label = {
    leads: t('crm.today.kpi.leads', 'New leads'),
    won: t('crm.today.kpi.won', 'Won'),
    win_rate: t('crm.today.kpi.win_rate', 'Win rate'),
    won_value: t('crm.today.kpi.won_value', 'Won value'),
    chats: t('crm.today.kpi.chats', 'Website chats'),
    ai_resolved: t('crm.today.kpi.ai_resolved', 'Closed by the AI'),
  }[tile.key]
  const valuation = tile.valuation
  const format = tile.unit === 'percent' ? (n: number) => `${n} %`
    : tile.unit === 'money' && valuation ? (n: number) => (valuation.converted ? '≈ ' : '') + money(n, valuation.currency, lang)
      : (n: number) => count(n, lang)
  const figure: ReactNode = tile.value === null
    ? <span title={t('crm.today.kpi.none', 'Nothing to show yet')}>—</span>
    : <CountUp value={tile.value} format={format} />
  const size = SIZE[figureSize(tile.value === null ? '—' : format(tile.value))]

  return (
    <Rise index={index} className="min-w-0">
      <article data-kpi={tile.key} className="crm-home-lift flex h-full min-w-0 flex-col rounded-2xl border border-a-border bg-a-surface p-3.5 shadow-a-sm">
        <div className="flex items-center justify-between gap-2">
          <span aria-hidden className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${TONE_CHIP[tone]}`}><Icon size={17} /></span>
          <span className={`relative z-10 inline-flex min-h-6 items-center rounded-full px-2 text-xs font-semibold tabular-nums ${BADGE[changeTone(tile.change, true)]}`}>
            <ChangeLine change={tile.change} upIsGood days={home.days} />
          </span>
        </div>
        <p className="mt-3 text-xs font-medium leading-snug text-a-text-2">
          {/* The whole tile is the link: its name carries it, stretched over the tile. */}
          <Link to={tile.to} className="rounded-2xl after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-a-accent">{label}</Link>
        </p>
        <p className={`break-words leading-tight ${FIGURE} ${size}`}>{figure}</p>
        <div className="mt-auto pt-2.5">
          {tile.series
            ? <Spark values={tile.series} dates={home.series.dates} series={series} lang={lang} label={t('crm.today.kpi.by_day', '{{name}}, day by day', { name: label })} />
            : <Aside tile={tile} lang={lang} />}
        </div>
      </article>
    </Rise>
  )
}

/** What a tile without a series shows under its figure: the two counts behind a rate, the deals behind an amount, the AI's share. */
function Aside({ tile, lang }: { tile: KpiTile; lang: string }) {
  const { t } = useTranslation()
  const note = 'text-xs leading-snug text-a-text-2'
  if (tile.aside && 'won' in tile.aside) {
    const { won, lost } = tile.aside
    const closed = won + lost
    return (
      <div className="space-y-1.5">
        <span aria-hidden className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-a-surface-2">
          {closed > 0 && <span className="crm-home-grow crm-home-bar-success h-full rounded-full" style={{ width: `${(won / closed) * 100}%` }} />}
          {lost > 0 && <span className="crm-home-grow crm-home-bar-danger h-full flex-1 rounded-full" />}
        </span>
        <p className={note}>{t('crm.today.kpi.won_lost', 'Won {{won}} · lost {{lost}}', { won: count(won, lang), lost: count(lost, lang) })}</p>
      </div>
    )
  }
  if (tile.aside && 'deals' in tile.aside) {
    const v = tile.valuation
    return (
      <div className="space-y-0.5">
        <p className={note}>{t('crm.today.kpi.deals', 'Deals won: {{count}}', { count: tile.aside.deals })}</p>
        {v && v.missing_currency > 0 && <p className={note}>{t('crm.leads.currency_to_review', 'Missing currency ({{count}} excluded)', { count: v.missing_currency })}</p>}
        {v && v.missing_rate > 0 && <p className={note}>{t('crm.leads.rate_missing', 'No exchange rate ({{count}} excluded)', { count: v.missing_rate })}</p>}
      </div>
    )
  }
  if (tile.aside && 'share' in tile.aside) {
    const share = tile.aside.share
    return (
      <div className="space-y-1.5">
        <GrowBar pct={share ?? 0} tone="ai" />
        <p className={note}>{share === null ? t('crm.today.kpi.no_chats', 'No chats in the period') : t('crm.today.kpi.ai_share', '{{share}} % of the chats', { share })}</p>
      </div>
    )
  }
  return null
}

const W = 120
const H = 40
const PAD = 4

/**
 * A figure's days as a small line that draws itself in. A pointer over it, or the arrow keys once it has the focus,
 * names a day and its value; at rest it marks the latest day.
 */
function Spark({ values, dates, series, lang, label }: { values: number[]; dates: string[]; series: SeriesKey; lang: string; label: string }) {
  const gradient = useId()
  const [at, setAt] = useState<number | null>(null)
  const points = plot(values, W, H - PAD * 2).map(p => ({ x: p.x, y: p.y + PAD }))
  const shown = at ?? values.length - 1
  const mark = points[shown]
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    setAt(nearestIndex(e.clientX - box.left, box.width, values.length))
  }
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = keyIndex(at, e.key, values.length)
    if (next === null) return
    e.preventDefault()
    setAt(next < 0 ? null : next)
  }
  const said = at === null ? '' : `${shortDay(dates[at] ?? '', lang)}: ${count(values[at] ?? 0, lang)}`

  return (
    <div data-series={series} role="group" aria-label={label} tabIndex={0} onPointerMove={onMove} onPointerLeave={() => setAt(null)} onKeyDown={onKey} onBlur={() => setAt(null)}
      className="relative z-10 h-10 cursor-crosshair touch-pan-y rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-a-accent">
      <div className="crm-home-reveal h-full">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-full w-full overflow-visible" aria-hidden>
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1"><stop offset="0" className="crm-home-stop-a" /><stop offset="1" className="crm-home-stop-b" /></linearGradient>
          </defs>
          <path d={areaPath(points, H)} fill={`url(#${gradient})`} />
          <path d={curvePath(points)} className="crm-home-line" vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
      {mark && (
        <span aria-hidden className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-current bg-a-surface crm-home-ink"
          style={{ left: `${(mark.x / W) * 100}%`, top: `${(mark.y / H) * 100}%` }} />
      )}
      {at !== null && mark && (
        <span aria-hidden className="pointer-events-none absolute bottom-full z-20 mb-1 -translate-x-1/2 whitespace-nowrap rounded-md border border-a-border bg-a-surface-2 px-1.5 py-0.5 text-xs font-medium tabular-nums text-a-text shadow-a-lg"
          style={{ left: `${Math.min(86, Math.max(14, (mark.x / W) * 100))}%` }}>
          {said}
        </span>
      )}
      <span className="sr-only" aria-live="polite">{said}</span>
    </div>
  )
}
