import { percent } from '../lib/format'
import type { Home, HomeHighlight, OpenLeadValue, Today } from '../lib/types'
import { barShare, countChange, rateChange, type Change } from '../insights/insightsMath'
import { NEED_TABS, needCounts, type NeedTab } from './todayLogic'

/**
 * The home screen's decisions, pure for the tests (round 6, owner 2026-12-05: "modern, animated, interesting,
 * interactive valuable home screen … KPI and usefull info"). Every figure is the server's (CrmHome, CrmToday); this
 * file only picks, orders and places them: which tile shows what and how it moved against the period before, where a
 * line of a chart runs, which day a pointer is over, when "since your last visit" is worth saying, which highlight is
 * on. A share or a change here is always worked out from two counts the server answered.
 */

/* ─── The last visit ─────────────────────────────────────────────────────── */

/** The one key the home screen keeps on a device: when this person last looked. */
export const SEEN_KEY = 'crm:home-seen'
/** Coming back within half an hour is the same sitting: what was new stays new. */
export const SESSION_GAP_MS = 30 * 60_000
/** "Since your last visit" is said only when that visit is at least an hour old. */
export const SINCE_MIN_MS = 60 * 60_000

/** `since`: the visit before this sitting (what the server is asked about); `last`: the latest look. */
export interface Seen { since: string | null; last: string }

function instantOf(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const at = Date.parse(value)
  return Number.isNaN(at) ? null : new Date(at).toISOString()
}

/** What the device kept, or nothing when it kept nothing we can read. */
export function readSeen(raw: string | null | undefined): Seen | null {
  if (!raw) return null
  try {
    const kept = JSON.parse(raw) as { since?: unknown; last?: unknown } | null
    if (!kept || typeof kept !== 'object') return null
    const last = instantOf(kept.last)
    return last ? { since: instantOf(kept.since), last } : null
  } catch {
    return null
  }
}

/**
 * A visit at `now`: within 30 minutes of the last look it continues the same sitting and keeps its `since`; later it
 * starts a new one, whose `since` is that last look. A first visit has nothing to compare with.
 */
export function visit(seen: Seen | null, now: Date): Seen {
  const at = now.toISOString()
  if (!seen) return { since: null, last: at }
  return now.getTime() - Date.parse(seen.last) <= SESSION_GAP_MS ? { since: seen.since, last: at } : { since: seen.last, last: at }
}

/** The device's record of the last visit; the page works the same where it cannot be read or written. */
export const seenStore = {
  read(): Seen | null {
    try {
      return readSeen(window.localStorage.getItem(SEEN_KEY))
    } catch {
      return null
    }
  },
  write(seen: Seen): void {
    try {
      window.localStorage.setItem(SEEN_KEY, JSON.stringify(seen))
    } catch {
      // A device that keeps nothing: the next visit simply has nothing to compare with.
    }
  },
}

/** What came in since the last visit, when it is worth a line: that visit at least an hour ago and something not nought. */
export function sinceLine(since: Home['since'] | undefined, now: Date): { at: string; leads: number; chats: number; won: number } | null {
  if (!since) return null
  const at = Date.parse(since.at)
  if (Number.isNaN(at) || now.getTime() - at < SINCE_MIN_MS) return null
  if (!(since.leads > 0) && !(since.chats > 0) && !(since.won > 0)) return null
  return { at: since.at, leads: since.leads, chats: since.chats, won: since.won }
}

/* ─── The hero ───────────────────────────────────────────────────────────── */

export interface DayChip { tab: NeedTab; count: number; tone: 'clear' | 'pending' | 'danger' }

/** The state of the day: each tab of "Needs you now" with the server's count, in danger when something is overdue. */
export function dayChips(today: Pick<Today, 'chats' | 'leads' | 'tasks'>): DayChip[] {
  const counts = needCounts(today)
  const overdue: Record<NeedTab, boolean> = { chats: false, follow_ups: today.leads.overdue > 0, tasks: today.tasks.overdue > 0 }
  return NEED_TABS.map(tab => ({ tab, count: counts[tab], tone: counts[tab] === 0 ? 'clear' : overdue[tab] ? 'danger' : 'pending' }))
}

export interface DayRing { done: number; total: number; share: number; state: 'none' | 'open' | 'complete' }

/** Your day: tasks done today of those done and still due. Nothing planned is not "all done". */
export function dayRing(my: Home['my_day'] | undefined): DayRing {
  const done = Math.max(0, my?.done ?? 0)
  const due = Math.max(0, my?.due ?? 0)
  const total = done + due
  return { done, total, share: percent(done, total) ?? 0, state: total === 0 ? 'none' : due === 0 ? 'complete' : 'open' }
}

/**
 * The zone the hero's clock, day and greeting are read in: the pulse's. The clock stands beside the pulse's place, and
 * for a venue that named no zone (UTC) the pulse reads the clock by the place's own (VenuePulse, `timezone_source`), as
 * every other dashboard's clock does — so "Riga" never stands beside the time in UTC. The bootstrap's zone until the
 * pulse answers, and when it cannot.
 */
export function clockZone(pulse: { timezone?: string | null } | undefined, venue: string): string {
  return pulse?.timezone || venue
}

/** The venue's clock for the hero: the time as the person's language writes it, its seconds, and the day. */
export function heroClock(now: Date, zone: string, lang: string): { time: string; seconds: string; date: string } {
  const format = (opts: Intl.DateTimeFormatOptions) => {
    try {
      return new Intl.DateTimeFormat(lang, { ...opts, timeZone: zone }).format(now)
    } catch {
      return new Intl.DateTimeFormat(lang, opts).format(now)
    }
  }
  return {
    time: format({ hour: '2-digit', minute: '2-digit' }),
    seconds: format({ second: '2-digit' }).padStart(2, '0'),
    date: format({ weekday: 'long', day: 'numeric', month: 'long' }),
  }
}

/* ─── The figures ────────────────────────────────────────────────────────── */

export const DAYS_PARAM = 'days'

export const KPI_KEYS = ['leads', 'won', 'win_rate', 'won_value', 'chats', 'ai_resolved'] as const
export type KpiKey = (typeof KPI_KEYS)[number]

export interface KpiTile {
  key: KpiKey
  unit: 'count' | 'percent' | 'money'
  /** The figure; null when there is none to say (a win rate with nothing closed, an amount that cannot be valued). */
  value: number | null
  /** Won value only: the server's valuation, written by the page as every other amount of the CRM is. */
  valuation?: OpenLeadValue
  change: Change | null
  /** The figure day by day, for the tiles the server answers a series for. */
  series: number[] | null
  /** A second figure beside the first: the deals behind an amount, won and lost behind a rate, the chats behind the AI's share. */
  aside: { won: number; lost: number } | { deals: number } | { share: number | null } | null
  /** Where the figure lives. */
  to: string
}

/**
 * An amount against the one before: only when both are whole (nothing left out for want of a currency or a rate) and
 * in one currency — otherwise two sums of different things would be compared.
 */
export function valueChange(now: OpenLeadValue, before: OpenLeadValue): Change | null {
  const whole = (v: OpenLeadValue) => v.amount !== null && v.missing_currency === 0 && v.missing_rate === 0
  if (!whole(now) || !whole(before) || now.currency !== before.currency) return null
  return countChange(Number(now.amount), Number(before.amount))
}

/** The six figures of the period, each against the period straight before it. */
export function kpiTiles(home: Home): KpiTile[] {
  const { totals, series, days } = home
  const closedNow = totals.won.now + totals.lost.now
  const closedBefore = totals.won.before + totals.lost.before
  const rateNow = percent(totals.won.now, closedNow)
  const rateBefore = percent(totals.won.before, closedBefore)
  const amount = home.won_value.now.amount === null ? null : Number(home.won_value.now.amount)
  const insights = `/crm/insights?days=${days}`
  return [
    { key: 'leads', unit: 'count', value: totals.leads.now, change: countChange(totals.leads.now, totals.leads.before), series: series.leads, aside: null, to: '/crm/leads' },
    { key: 'won', unit: 'count', value: totals.won.now, change: countChange(totals.won.now, totals.won.before), series: series.won, aside: null, to: '/crm/deals' },
    {
      key: 'win_rate', unit: 'percent', value: rateNow,
      change: rateNow === null || rateBefore === null ? null : rateChange(rateNow, rateBefore, closedBefore),
      series: null, aside: { won: totals.won.now, lost: totals.lost.now }, to: `${insights}&tab=pipeline`,
    },
    {
      key: 'won_value', unit: 'money', value: Number.isFinite(amount) ? amount : null, valuation: home.won_value.now,
      change: valueChange(home.won_value.now, home.won_value.before), series: null, aside: { deals: totals.won.now }, to: '/crm/deals',
    },
    { key: 'chats', unit: 'count', value: totals.chats.now, change: countChange(totals.chats.now, totals.chats.before), series: series.chats, aside: null, to: '/crm/inbox' },
    {
      key: 'ai_resolved', unit: 'count', value: totals.ai_resolved.now, change: countChange(totals.ai_resolved.now, totals.ai_resolved.before),
      series: null, aside: { share: percent(totals.ai_resolved.now, totals.chats.now) }, to: insights,
    },
  ]
}

/**
 * How large a tile's figure is written, by the length of the finished figure (never of a figure still counting up): a
 * long amount steps down so it stays on one line in a tile half a phone wide.
 */
export function figureSize(text: string): 'lg' | 'md' | 'sm' {
  const length = [...text].length
  return length <= 8 ? 'lg' : length <= 12 ? 'md' : 'sm'
}

/* ─── Lines and areas ────────────────────────────────────────────────────── */

export interface Point { x: number; y: number }

const round = (n: number) => Math.round(n * 100) / 100

/**
 * A series' points in a box `width` by `height`: the first day at the left edge, the last at the right, nought on the
 * floor and `top` (the largest value unless given) at the ceiling. One value sits in the middle.
 */
export function plot(values: readonly number[], width: number, height: number, top?: number): Point[] {
  const max = Math.max(1, top ?? Math.max(0, ...values))
  const step = values.length > 1 ? width / (values.length - 1) : 0
  return values.map((v, i) => ({
    x: round(values.length > 1 ? i * step : width / 2),
    y: round(height - (Math.min(max, Math.max(0, Number.isFinite(v) ? v : 0)) / max) * height),
  }))
}

/** A soft line through the points: each bend eased sideways only, so the line never dips under a day's own value. */
export function curvePath(points: readonly Point[]): string {
  if (points.length === 0) return ''
  let d = `M${points[0].x} ${points[0].y}`
  for (let i = 1; i < points.length; i++) {
    const mid = round((points[i - 1].x + points[i].x) / 2)
    d += ` C${mid} ${points[i - 1].y} ${mid} ${points[i].y} ${points[i].x} ${points[i].y}`
  }
  return d
}

/** The same line closed down to the floor: the area under it. */
export function areaPath(points: readonly Point[], height: number): string {
  if (points.length === 0) return ''
  return `${curvePath(points)} L${points[points.length - 1].x} ${height} L${points[0].x} ${height} Z`
}

/** A round top for a chart's scale and the lines under it: whole steps of 1, 2, 2.5 or 5 (times ten), four or fewer. */
export function scaleOf(max: number): { top: number; ticks: number[] } {
  const peak = Math.max(1, Number.isFinite(max) ? Math.ceil(max) : 1)
  const raw = peak / 4
  const power = 10 ** Math.floor(Math.log10(Math.max(1, raw)))
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map(n => n * power).find(n => Number.isInteger(n) && n >= raw) ?? 10 * power)
  const top = step * Math.max(2, Math.ceil(peak / step))
  return { top, ticks: Array.from({ length: top / step + 1 }, (_, i) => i * step) }
}

/** The day a pointer is over: the point nearest to `x` in a chart `width` wide with `n` days. */
export function nearestIndex(x: number, width: number, n: number): number {
  if (n <= 1 || !(width > 0)) return 0
  return Math.min(n - 1, Math.max(0, Math.round((x / width) * (n - 1))))
}

/**
 * Where a key moves a chart's crosshair among `n` days: the arrows a day (from the latest day when nothing is chosen),
 * Home and End to the ends, Escape lets go (-1). Null for a key that is not the chart's.
 */
export function keyIndex(current: number | null, key: string, n: number): number | null {
  if (n <= 0) return null
  const clamp = (i: number) => Math.min(n - 1, Math.max(0, i))
  if (key === 'ArrowLeft') return clamp((current ?? n) - 1)
  if (key === 'ArrowRight') return current === null ? n - 1 : clamp(current + 1)
  if (key === 'Home') return 0
  if (key === 'End') return n - 1
  if (key === 'Escape') return -1
  return null
}

/* ─── Momentum ───────────────────────────────────────────────────────────── */

export const MOMENTUM_TABS = ['leads', 'closed', 'chats'] as const
export type MomentumTab = (typeof MOMENTUM_TABS)[number]
export const MOMENTUM_PARAM = 'chart'

export function momentumTabOf(param: string | null | undefined): MomentumTab {
  return (MOMENTUM_TABS as readonly string[]).includes(param ?? '') ? (param as MomentumTab) : 'leads'
}

export type SeriesKey = 'leads' | 'won' | 'lost' | 'chats'
export interface MomentumLine { key: SeriesKey; values: number[]; total: number }

/** The lines a tab draws, each with the period's total (the series' own sum: the same days the server counted). */
export function momentumLines(series: Home['series'], tab: MomentumTab): MomentumLine[] {
  const keys: SeriesKey[] = tab === 'closed' ? ['won', 'lost'] : [tab]
  return keys.map(key => ({ key, values: series[key], total: series[key].reduce((sum, v) => sum + v, 0) }))
}

/** Which days carry a label under a chart: at most `max`, evenly, the latest always. */
export function axisDays(count: number, max = 6): number[] {
  if (count <= 0) return []
  const step = Math.max(1, Math.ceil((count - 1) / Math.max(1, max - 1)))
  const out: number[] = []
  for (let i = count - 1; i >= 0; i -= step) out.unshift(i)
  return out
}

/* ─── Highlights ─────────────────────────────────────────────────────────── */

export const HIGHLIGHT_CODES = ['wins_week', 'today_vs_usual', 'record_day', 'top_source', 'busiest_weekday', 'stale_leads'] as const
/** A highlight stays this long before the next one takes its place. */
export const ROTATE_MS = 7000

/** The highlights this page has words for, in the server's order. */
export function highlightsOf(list: readonly HomeHighlight[] | null | undefined): HomeHighlight[] {
  return (list ?? []).filter(h => (HIGHLIGHT_CODES as readonly string[]).includes(h?.code))
}

/** The card after (or before) `index` of `count`, round and round. */
export function turn(index: number, count: number, by: 1 | -1): number {
  if (count <= 0) return 0
  return (((index + by) % count) + count) % count
}

/** Whether the cards take turns by themselves: more than one, nobody reading or pointing at them, and motion allowed. */
export function rotates(state: { count: number; paused: boolean; motion: boolean }): boolean {
  return state.count > 1 && !state.paused && state.motion
}

/**
 * How today stands against a usual same weekday: "ahead" once it has passed the usual figure; before that only the
 * two numbers are said — a day that is not over is never called a slow one.
 */
export function usualWord(today: number, usual: number): 'ahead' | 'so_far' {
  return today > usual ? 'ahead' : 'so_far'
}

/** A weekday's full name in the person's language, from the server's number (1 = Monday … 7 = Sunday). */
export function isoWeekdayName(weekday: number, lang: string): string {
  // 1 November 2026 was a Sunday: the day `weekday` after it carries that weekday.
  const day = new Date(Date.UTC(2026, 10, 1 + ((((Math.round(weekday) - 1) % 7) + 7) % 7) + 1))
  return new Intl.DateTimeFormat(lang, { weekday: 'long', timeZone: 'UTC' }).format(day)
}

/** An average as it is said: one decimal at most, in the person's language ("3.4", "3,4", "12"). */
export function averageWord(value: number, lang: string): string {
  return new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(Number.isFinite(value) ? value : 0)
}

/** Where a highlight leads; a win's own lead is opened by the page (its record), so that one is not an address here. */
export function highlightTo(h: HomeHighlight, days: number): string {
  switch (h.code) {
    case 'wins_week': return '/crm/deals'
    case 'top_source': return `/crm/leads?source=${encodeURIComponent(h.source)}`
    case 'busiest_weekday': return `/crm/insights?days=${days}&tab=pipeline`
    case 'stale_leads': return '/crm/insights?tab=pipeline'
    default: return '/crm/leads'
  }
}

/* ─── Live now and the pipeline ──────────────────────────────────────────── */

export type LiveKey = 'online' | 'waiting' | 'unassigned' | 'new_leads' | 'open_leads'
export interface LiveRow { key: LiveKey; count: number; to: string; tone: 'success' | 'pending' | 'danger' | 'accent' | 'neutral' }

/**
 * What is happening now, each row leading to its list. `online` is the visitors' own count (null where the plan has no
 * live visitors, or it could not be read: the row is left out, never shown as nought).
 */
export function liveRows(today: Pick<Today, 'chats' | 'leads'>, online: number | null | undefined): LiveRow[] {
  const rows: LiveRow[] = []
  if (online !== null && online !== undefined) rows.push({ key: 'online', count: online, to: '/crm/visitors', tone: online > 0 ? 'success' : 'neutral' })
  rows.push(
    { key: 'waiting', count: today.chats.waiting, to: '/crm/inbox?status=waiting', tone: today.chats.waiting > 0 ? 'pending' : 'neutral' },
    { key: 'unassigned', count: today.chats.unassigned, to: '/crm/inbox?unassigned=1', tone: today.chats.unassigned > 0 ? 'danger' : 'neutral' },
    { key: 'new_leads', count: today.leads.new, to: '/crm/leads', tone: today.leads.new > 0 ? 'accent' : 'neutral' },
    { key: 'open_leads', count: today.leads.open, to: '/crm/pipeline', tone: 'neutral' },
  )
  return rows
}

/** Whether anything is live right now: someone on the website, or a chat waiting. */
export function isLive(today: Pick<Today, 'chats'>, online: number | null | undefined): boolean {
  return (online ?? 0) > 0 || today.chats.waiting > 0
}

/** A pipeline's open stages in their order, each with its bar's length against the fullest. */
export function stageBars(rows: readonly { id: number; name: string; kind: string; count: number }[]): { id: number; name: string; count: number; share: number }[] {
  const open = rows.filter(r => r.kind === 'open')
  const max = Math.max(0, ...open.map(r => r.count))
  return open.map(r => ({ id: r.id, name: r.name, count: r.count, share: barShare(r.count, max) }))
}

/* ─── A module that could not be read ────────────────────────────────────── */

/**
 * Whether a module's failure is said as "could not be loaded", by the key of the sentence it would otherwise get
 * (`errorKey`). A read that is not there (a server that does not answer the endpoint yet, as while a release goes out)
 * or that broke gets that one quiet sentence: "it may have been deleted" is a record's sentence, never a figure's. What
 * a person can act on (no connection, no right, too many requests, a plan without it) keeps its own sentence.
 */
export function saidAsNotLoaded(key: string): boolean {
  return key === 'crm.errors.not_found' || key === 'crm.errors.unknown' || key === 'crm.errors.invalid'
}

/* ─── Colour, and the two drawings of where and when leads come in (2026-12-06) ─── */

/** The home screen's hues (home.css `--crm-hue-*`); `none` is the quiet one, for what is left over. */
export type Hue = 'blue' | 'green' | 'pink' | 'amber' | 'cyan' | 'violet' | 'rose' | 'none'

export const KPI_HUE: Record<KpiKey, Hue> = { leads: 'blue', won: 'green', win_rate: 'pink', won_value: 'amber', chats: 'cyan', ai_resolved: 'violet' }
export const LIVE_HUE: Record<LiveKey, Hue> = { online: 'green', waiting: 'amber', unassigned: 'rose', new_leads: 'blue', open_leads: 'violet' }
/** The hues a list of like things takes in turn (a pipeline's stages, the sources of a ring). */
export const HUE_CYCLE: readonly Hue[] = ['blue', 'violet', 'cyan', 'amber', 'pink', 'green']

export function hueAt(index: number): Hue {
  return HUE_CYCLE[((Math.round(index) % HUE_CYCLE.length) + HUE_CYCLE.length) % HUE_CYCLE.length]
}

/** A timeline line's hue by its kind (the kinds `activityIcon` knows). */
export function activityHue(type: string): Hue {
  switch (type) {
    case 'note': return 'amber'
    case 'call': return 'green'
    case 'email': return 'blue'
    case 'meeting': return 'violet'
    case 'chat': return 'cyan'
    case 'status_change': return 'pink'
    case 'task_completed': return 'green'
    case 'file': return 'blue'
    default: return 'violet'
  }
}

export interface SourceArc { key: string; source: string | null; count: number; hue: Hue; /** Where the arc starts and how long it is, in hundredths of the ring. */ start: number; length: number }

/**
 * The ring of the period's lead sources: an arc per source the server named, in its order, then one for every other
 * lead (`source` null). Lengths are shares of the server's total; a source without leads and an empty period draw nothing.
 */
export function sourceArcs(sources: Home['sources'] | undefined): SourceArc[] {
  if (!sources || sources.total <= 0) return []
  const parts = [
    ...sources.rows.map((row, i) => ({ key: `s:${row.source}`, source: row.source as string | null, count: row.count, hue: hueAt(i) })),
    { key: 'other', source: null, count: sources.other, hue: 'none' as Hue },
  ].filter(part => part.count > 0)
  let start = 0
  return parts.map(part => {
    const length = (part.count / sources.total) * 100
    const arc = { ...part, start, length }
    start += length
    return arc
  })
}

export interface WeekdayBar { weekday: number; count: number; /** The column's height against the fullest, 0 to 100. */ share: number; best: boolean; today: boolean }

/** The seven columns of new leads by weekday, Monday first; `best` marks the fullest (every one of them when they tie). */
export function weekdayBars(weekdays: Home['weekdays'] | undefined): WeekdayBar[] {
  if (!weekdays) return []
  const counts = Array.from({ length: 7 }, (_, i) => Math.max(0, Number(weekdays.counts[i]) || 0))
  const max = Math.max(...counts)
  return counts.map((n, i) => ({ weekday: i + 1, count: n, share: barShare(n, max), best: max > 0 && n === max, today: weekdays.today === i + 1 }))
}

/** A weekday's short name ("Mon") from the server's number, as `isoWeekdayName` gives the long one. */
export function isoWeekdayShort(weekday: number, lang: string): string {
  const day = new Date(Date.UTC(2026, 10, 1 + ((((Math.round(weekday) - 1) % 7) + 7) % 7) + 1))
  return new Intl.DateTimeFormat(lang, { weekday: 'short', timeZone: 'UTC' }).format(day)
}
