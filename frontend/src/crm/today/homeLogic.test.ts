import { describe, expect, it } from 'vitest'
import type { Home, OpenLeadValue, Today } from '../lib/types'
import {
  areaPath, averageWord, axisDays, clockZone, curvePath, dayChips, dayRing, figureSize, heroClock, highlightsOf, highlightTo, isLive, isoWeekdayName, keyIndex, kpiTiles, liveRows, momentumLines,
  momentumTabOf, nearestIndex, plot, readSeen, rotates, saidAsNotLoaded, scaleOf, sinceLine, stageBars, turn, usualWord, valueChange, visit,
} from './homeLogic'

const value = (amount: string | null, more: Partial<OpenLeadValue> = {}): OpenLeadValue =>
  ({ currency: 'EUR', amount, converted: false, rate_date: null, missing_currency: 0, missing_rate: 0, groups: [], ...more })

const home: Home = {
  days: 7, from: '2026-11-29', to: '2026-12-05', before: { from: '2026-11-22', to: '2026-11-28' },
  series: {
    dates: ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'],
    leads: [2, 5, 3, 0, 4, 6, 1], won: [0, 1, 0, 0, 2, 0, 0], lost: [1, 0, 0, 0, 0, 1, 0], chats: [9, 12, 7, 4, 10, 11, 3],
  },
  totals: {
    leads: { now: 21, before: 14 }, won: { now: 3, before: 4 }, lost: { now: 2, before: 4 }, chats: { now: 56, before: 56 },
    ai_resolved: { now: 28, before: 0 }, leads_from_chat: { now: 6, before: 5 },
  },
  won_value: { now: value('12500.00'), before: value('10000.00') },
  my_day: { done: 3, due: 1 },
  since: { at: '2026-12-05T06:00:00+00:00', leads: 2, chats: 5, won: 1 },
  highlights: [{ code: 'wins_week', count: 3, lead: { id: 9, name: 'Bo Berg' } }, { code: 'stale_leads', count: 4, days: 14 }],
}

const today = {
  chats: { waiting: 2, open: 5, unassigned: 1, list: [] },
  leads: { open: 84, new: 6, due_today: 1, overdue: 2, follow_ups: [], new_list: [] },
  tasks: { due_today: 2, overdue: 0, list: [] },
} satisfies Pick<Today, 'chats' | 'leads' | 'tasks'>

describe('the last visit', () => {
  const at = (iso: string) => new Date(iso)

  it('reads what the device kept, and nothing from anything else', () => {
    expect(readSeen(JSON.stringify({ since: '2026-12-05T06:00:00Z', last: '2026-12-05T09:00:00Z' }))).toEqual({ since: '2026-12-05T06:00:00.000Z', last: '2026-12-05T09:00:00.000Z' })
    expect(readSeen(JSON.stringify({ since: 'soon', last: '2026-12-05T09:00:00Z' }))).toEqual({ since: null, last: '2026-12-05T09:00:00.000Z' })
    for (const raw of [null, '', 'not json', '7', 'null', '{"last":"yesterday"}', '{"since":"2026-12-05T06:00:00Z"}']) expect(readSeen(raw)).toBeNull()
  })

  it('has nothing to compare a first visit with', () => {
    expect(visit(null, at('2026-12-05T09:00:00Z'))).toEqual({ since: null, last: '2026-12-05T09:00:00.000Z' })
  })

  it('continues the same sitting within 30 minutes and keeps its since', () => {
    const seen = { since: '2026-12-04T16:00:00.000Z', last: '2026-12-05T09:00:00.000Z' }
    expect(visit(seen, at('2026-12-05T09:30:00Z'))).toEqual({ since: '2026-12-04T16:00:00.000Z', last: '2026-12-05T09:30:00.000Z' })
    // A clock set back is the same sitting too.
    expect(visit(seen, at('2026-12-05T08:00:00Z')).since).toBe('2026-12-04T16:00:00.000Z')
  })

  it('starts a new sitting after that, counted from the last look', () => {
    const seen = { since: '2026-12-04T16:00:00.000Z', last: '2026-12-05T09:00:00.000Z' }
    expect(visit(seen, at('2026-12-05T09:30:01Z'))).toEqual({ since: '2026-12-05T09:00:00.000Z', last: '2026-12-05T09:30:01.000Z' })
  })

  it('says the line only for a visit at least an hour old with something that is not nought', () => {
    const now = at('2026-12-05T09:00:00Z')
    expect(sinceLine(home.since, now)).toEqual({ at: '2026-12-05T06:00:00+00:00', leads: 2, chats: 5, won: 1 })
    expect(sinceLine({ at: '2026-12-05T08:00:00Z', leads: 0, chats: 1, won: 0 }, now)).not.toBeNull()
    expect(sinceLine({ at: '2026-12-05T08:00:01Z', leads: 4, chats: 1, won: 0 }, now)).toBeNull()
    expect(sinceLine({ at: '2026-12-04T08:00:00Z', leads: 0, chats: 0, won: 0 }, now)).toBeNull()
    expect(sinceLine({ at: 'whenever', leads: 4, chats: 0, won: 0 }, now)).toBeNull()
    expect(sinceLine(null, now)).toBeNull()
    expect(sinceLine(undefined, now)).toBeNull()
  })
})

describe('the hero', () => {
  it('gives each tab of “Needs you now” the server’s count, in danger only when something is overdue', () => {
    expect(dayChips(today)).toEqual([
      { tab: 'chats', count: 2, tone: 'pending' }, { tab: 'follow_ups', count: 3, tone: 'danger' }, { tab: 'tasks', count: 2, tone: 'pending' },
    ])
    const calm = { ...today, chats: { ...today.chats, waiting: 0 }, leads: { ...today.leads, due_today: 0, overdue: 0 } }
    expect(dayChips(calm).map(c => c.tone)).toEqual(['clear', 'clear', 'pending'])
  })

  it('fills the day’s ring with the tasks done of those done and still due', () => {
    expect(dayRing({ done: 3, due: 1 })).toEqual({ done: 3, total: 4, share: 75, state: 'open' })
    expect(dayRing({ done: 4, due: 0 })).toEqual({ done: 4, total: 4, share: 100, state: 'complete' })
    expect(dayRing({ done: 0, due: 0 })).toEqual({ done: 0, total: 0, share: 0, state: 'none' })
    expect(dayRing(undefined).state).toBe('none')
  })

  it('reads the clock in the venue’s zone, never the browser’s', () => {
    const clock = heroClock(new Date('2026-12-05T22:30:07Z'), 'Europe/Riga', 'en-GB')
    expect(clock).toEqual({ time: '00:30', seconds: '07', date: 'Sunday 6 December' })
    expect(heroClock(new Date('2026-12-05T22:30:07Z'), 'Nowhere/Else', 'en-GB').seconds).toBe('07')
  })

  it('ticks in the pulse’s zone, so the place never stands beside another zone’s time', () => {
    // A venue that named no zone: the bootstrap says UTC, the pulse reads the clock by its place.
    expect(clockZone({ timezone: 'Europe/Riga' }, 'UTC')).toBe('Europe/Riga')
    // Until the pulse answers, and when it cannot: the bootstrap's.
    expect(clockZone(undefined, 'UTC')).toBe('UTC')
    expect(clockZone({ timezone: null }, 'Europe/London')).toBe('Europe/London')
    expect(clockZone({ timezone: '' }, 'Europe/London')).toBe('Europe/London')
    // A venue that named its zone gets the same from both.
    expect(clockZone({ timezone: 'Europe/London' }, 'Europe/London')).toBe('Europe/London')
  })
})

describe('the figures', () => {
  const tiles = kpiTiles(home)
  const tile = (key: string) => tiles.find(t => t.key === key)!

  it('shows the six in their order, each leading to where it lives', () => {
    expect(tiles.map(t => [t.key, t.to])).toEqual([
      ['leads', '/crm/leads'], ['won', '/crm/deals'], ['win_rate', '/crm/insights?days=7&tab=pipeline'], ['won_value', '/crm/deals'],
      ['chats', '/crm/inbox'], ['ai_resolved', '/crm/insights?days=7'],
    ])
  })

  it('sets each count against the period before', () => {
    expect(tile('leads')).toMatchObject({ value: 21, change: { kind: 'up', amount: 50, unit: 'percent' }, series: home.series.leads })
    expect(tile('won')).toMatchObject({ value: 3, change: { kind: 'down', amount: 25, unit: 'percent' } })
    expect(tile('chats').change).toEqual({ kind: 'same', amount: 0, unit: 'percent' })
    expect(tile('ai_resolved')).toMatchObject({ value: 28, change: { kind: 'new' }, aside: { share: 50 }, series: null })
  })

  it('works the win rate out of won and lost, in points against the rate before, and says nothing when nothing closed', () => {
    expect(tile('win_rate')).toMatchObject({ unit: 'percent', value: 60, change: { kind: 'up', amount: 10, unit: 'points' }, aside: { won: 3, lost: 2 } })
    const none = kpiTiles({ ...home, totals: { ...home.totals, won: { now: 0, before: 4 }, lost: { now: 0, before: 4 } } }).find(t => t.key === 'win_rate')!
    expect(none.value).toBeNull()
    expect(none.change).toBeNull()
    const first = kpiTiles({ ...home, totals: { ...home.totals, won: { now: 3, before: 0 }, lost: { now: 2, before: 0 } } }).find(t => t.key === 'win_rate')!
    expect(first.value).toBe(60)
    expect(first.change).toBeNull()
  })

  it('compares the won value only when both sums are whole and in one currency', () => {
    expect(tile('won_value')).toMatchObject({ unit: 'money', value: 12500, change: { kind: 'up', amount: 25, unit: 'percent' }, aside: { deals: 3 } })
    expect(valueChange(value('100.00'), value('0.00'))).toEqual({ kind: 'new' })
    expect(valueChange(value('0.00'), value('0.00'))).toBeNull()
    expect(valueChange(value('100.00', { missing_currency: 1 }), value('50.00'))).toBeNull()
    expect(valueChange(value('100.00'), value('50.00', { missing_rate: 2 }))).toBeNull()
    expect(valueChange(value('100.00'), value('50.00', { currency: 'USD' }))).toBeNull()
    expect(valueChange(value(null), value('50.00'))).toBeNull()
    expect(kpiTiles({ ...home, won_value: { now: value(null), before: value('1.00') } }).find(t => t.key === 'won_value')!.value).toBeNull()
  })

  it('writes a long figure smaller, so an amount stays on one line', () => {
    expect(['87', '65 %', '€48,200', '—'].map(figureSize)).toEqual(['lg', 'lg', 'lg', 'lg'])
    expect(['≈ €51,048.28', '€48,200.00'].map(figureSize)).toEqual(['md', 'md'])
    expect(figureSize('≈ €1,251,048.28')).toBe('sm')
  })
})

describe('lines and areas', () => {
  it('places a series edge to edge, nought on the floor and the top at the ceiling', () => {
    expect(plot([0, 5, 10], 100, 40)).toEqual([{ x: 0, y: 40 }, { x: 50, y: 20 }, { x: 100, y: 0 }])
    expect(plot([4], 100, 40)).toEqual([{ x: 50, y: 0 }])
    expect(plot([0, 0], 100, 40)).toEqual([{ x: 0, y: 40 }, { x: 100, y: 40 }])
    expect(plot([5, 30], 100, 40, 20)[1].y).toBe(0)
    expect(plot([], 100, 40)).toEqual([])
  })

  it('draws a soft line through every point and closes the area on the floor', () => {
    const points = plot([0, 10], 100, 40)
    expect(curvePath(points)).toBe('M0 40 C50 40 50 0 100 0')
    expect(areaPath(points, 40)).toBe('M0 40 C50 40 50 0 100 0 L100 40 L0 40 Z')
    expect(curvePath([])).toBe('')
    expect(areaPath([], 40)).toBe('')
  })

  it('rounds a scale up to whole steps, never fewer than two', () => {
    expect(scaleOf(0)).toEqual({ top: 2, ticks: [0, 1, 2] })
    expect(scaleOf(7)).toEqual({ top: 8, ticks: [0, 2, 4, 6, 8] })
    expect(scaleOf(9)).toEqual({ top: 10, ticks: [0, 5, 10] })
    expect(scaleOf(43)).toEqual({ top: 60, ticks: [0, 20, 40, 60] })
    expect(scaleOf(97)).toEqual({ top: 100, ticks: [0, 25, 50, 75, 100] })
    expect(scaleOf(Number.NaN).top).toBe(2)
  })

  it('finds the day under a pointer and moves the crosshair by the keys', () => {
    expect(nearestIndex(0, 300, 7)).toBe(0)
    expect(nearestIndex(149, 300, 7)).toBe(3)
    expect(nearestIndex(900, 300, 7)).toBe(6)
    expect(nearestIndex(-4, 300, 7)).toBe(0)
    expect(nearestIndex(10, 300, 1)).toBe(0)
    expect(keyIndex(null, 'ArrowLeft', 7)).toBe(6)
    expect(keyIndex(null, 'ArrowRight', 7)).toBe(6)
    expect(keyIndex(6, 'ArrowRight', 7)).toBe(6)
    expect(keyIndex(3, 'ArrowLeft', 7)).toBe(2)
    expect(keyIndex(0, 'ArrowLeft', 7)).toBe(0)
    expect(keyIndex(3, 'Home', 7)).toBe(0)
    expect(keyIndex(3, 'End', 7)).toBe(6)
    expect(keyIndex(3, 'Escape', 7)).toBe(-1)
    expect(keyIndex(3, 'a', 7)).toBeNull()
    expect(keyIndex(null, 'End', 0)).toBeNull()
  })

  it('labels a few days under a chart, the latest always', () => {
    expect(axisDays(7)).toEqual([0, 2, 4, 6])
    expect(axisDays(30)).toEqual([5, 11, 17, 23, 29])
    expect(axisDays(90).at(-1)).toBe(89)
    expect(axisDays(90).length).toBeLessThanOrEqual(6)
    expect(axisDays(1)).toEqual([0])
    expect(axisDays(0)).toEqual([])
  })
})

describe('momentum', () => {
  it('draws the tab the address names, the leads otherwise', () => {
    expect(momentumTabOf('closed')).toBe('closed')
    expect(momentumTabOf('nonsense')).toBe('leads')
    expect(momentumTabOf(null)).toBe('leads')
  })

  it('gives each tab its lines with the period’s totals', () => {
    expect(momentumLines(home.series, 'leads')).toEqual([{ key: 'leads', values: home.series.leads, total: 21 }])
    expect(momentumLines(home.series, 'closed').map(l => [l.key, l.total])).toEqual([['won', 3], ['lost', 2]])
    expect(momentumLines(home.series, 'chats')[0].total).toBe(56)
  })
})

describe('highlights', () => {
  it('keeps the ones it has words for, in the server’s order', () => {
    expect(highlightsOf([...home.highlights, { code: 'something_new' } as never]).map(h => h.code)).toEqual(['wins_week', 'stale_leads'])
    expect(highlightsOf(undefined)).toEqual([])
  })

  it('takes turns round and round, and only by itself when nobody reads and motion is allowed', () => {
    expect(turn(0, 3, 1)).toBe(1)
    expect(turn(2, 3, 1)).toBe(0)
    expect(turn(0, 3, -1)).toBe(2)
    expect(turn(0, 0, 1)).toBe(0)
    expect(rotates({ count: 3, paused: false, motion: true })).toBe(true)
    expect(rotates({ count: 3, paused: true, motion: true })).toBe(false)
    expect(rotates({ count: 3, paused: false, motion: false })).toBe(false)
    expect(rotates({ count: 1, paused: false, motion: true })).toBe(false)
  })

  it('never calls a day that is not over a slow one', () => {
    expect(usualWord(5, 3.4)).toBe('ahead')
    expect(usualWord(3, 3.4)).toBe('so_far')
    expect(usualWord(0, 3.4)).toBe('so_far')
  })

  it('names a weekday from the server’s number and says an average with one decimal at most', () => {
    expect(isoWeekdayName(1, 'en-GB')).toBe('Monday')
    expect(isoWeekdayName(7, 'en-GB')).toBe('Sunday')
    expect(isoWeekdayName(3, 'de')).toBe('Mittwoch')
    expect(averageWord(3.42, 'en-GB')).toBe('3.4')
    expect(averageWord(3.4, 'de')).toBe('3,4')
    expect(averageWord(12, 'en-GB')).toBe('12')
  })

  it('leads each highlight to where its figure lives', () => {
    expect(highlightTo({ code: 'top_source', source: 'Web form & chat', count: 9, total: 21, share: 43 }, 30)).toBe('/crm/leads?source=Web%20form%20%26%20chat')
    expect(highlightTo({ code: 'busiest_weekday', weekday: 2, count: 12, total: 40, weeks: 4 }, 30)).toBe('/crm/insights?days=30&tab=pipeline')
    expect(highlightTo({ code: 'stale_leads', count: 4, days: 14 }, 30)).toBe('/crm/insights?tab=pipeline')
    expect(highlightTo({ code: 'record_day', date: '2026-12-04', count: 6, is_today: false }, 30)).toBe('/crm/leads')
    expect(highlightTo({ code: 'wins_week', count: 3, lead: null }, 30)).toBe('/crm/deals')
  })
})

describe('live now and the pipeline', () => {
  it('lists what is happening now, each row with its list, and leaves the visitors out when they cannot be read', () => {
    expect(liveRows(today, 4).map(r => [r.key, r.count, r.to, r.tone])).toEqual([
      ['online', 4, '/crm/visitors', 'success'], ['waiting', 2, '/crm/inbox?status=waiting', 'pending'], ['unassigned', 1, '/crm/inbox?unassigned=1', 'danger'],
      ['new_leads', 6, '/crm/leads', 'accent'], ['open_leads', 84, '/crm/pipeline', 'neutral'],
    ])
    expect(liveRows(today, null).map(r => r.key)).toEqual(['waiting', 'unassigned', 'new_leads', 'open_leads'])
    expect(liveRows(today, 0)[0]).toMatchObject({ key: 'online', count: 0, tone: 'neutral' })
  })

  it('is live when someone is on the website or a chat waits', () => {
    expect(isLive(today, null)).toBe(true)
    expect(isLive({ chats: { ...today.chats, waiting: 0 } }, 0)).toBe(false)
    expect(isLive({ chats: { ...today.chats, waiting: 0 } }, 2)).toBe(true)
  })

  it('draws a pipeline’s open stages against the fullest', () => {
    const rows = [
      { id: 1, name: 'New enquiry', kind: 'open', count: 33 }, { id: 2, name: 'Proposal sent', kind: 'open', count: 42 },
      { id: 3, name: '2nd reminder', kind: 'open', count: 0 }, { id: 4, name: 'Won', kind: 'won', count: 20 }, { id: 5, name: 'Lost', kind: 'lost', count: 13 },
    ]
    expect(stageBars(rows)).toEqual([
      { id: 1, name: 'New enquiry', count: 33, share: 78.6 }, { id: 2, name: 'Proposal sent', count: 42, share: 100 }, { id: 3, name: '2nd reminder', count: 0, share: 0 },
    ])
    expect(stageBars([])).toEqual([])
  })

  it('says a module that is missing or broke as "could not be loaded", and keeps what a person can act on', () => {
    for (const key of ['crm.errors.not_found', 'crm.errors.unknown', 'crm.errors.invalid']) expect(saidAsNotLoaded(key), key).toBe(true)
    for (const key of ['crm.errors.network', 'crm.errors.not_allowed', 'crm.errors.too_many', 'crm.errors.subscription_required', 'crm.errors.not_in_plan']) {
      expect(saidAsNotLoaded(key), key).toBe(false)
    }
  })
})

describe('the colours and the two drawings of the leads', () => {
  it('hands a list of like things its hues in turn, round and round', async () => {
    const { hueAt, HUE_CYCLE } = await import('./homeLogic')
    expect([0, 1, HUE_CYCLE.length, -1].map(hueAt)).toEqual([HUE_CYCLE[0], HUE_CYCLE[1], HUE_CYCLE[0], HUE_CYCLE[HUE_CYCLE.length - 1]])
    expect(new Set(HUE_CYCLE).size).toBe(HUE_CYCLE.length)
  })

  it('draws an arc per named source and one for the rest, by the server’s total', async () => {
    const { sourceArcs } = await import('./homeLogic')
    const arcs = sourceArcs({ total: 10, rows: [{ source: 'website', count: 5 }, { source: 'referral', count: 3 }], other: 2 })
    expect(arcs.map(a => [a.source, a.count, a.start, a.length])).toEqual([['website', 5, 0, 50], ['referral', 3, 50, 30], [null, 2, 80, 20]])
    expect(arcs.map(a => a.hue)).toEqual(['blue', 'violet', 'none'])
    expect(sourceArcs({ total: 4, rows: [{ source: 'website', count: 4 }], other: 0 }).map(a => a.source)).toEqual(['website'])
  })

  it('draws no ring for an empty period, nor for a server that answers no sources', async () => {
    const { sourceArcs } = await import('./homeLogic')
    expect(sourceArcs({ total: 0, rows: [], other: 0 })).toEqual([])
    expect(sourceArcs(undefined)).toEqual([])
  })

  it('stands seven columns against the fullest, marks every fullest one and today', async () => {
    const { weekdayBars } = await import('./homeLogic')
    const bars = weekdayBars({ weeks: 4, today: 3, counts: [4, 0, 2, 4, 0, 0, 1] })
    expect(bars.map(b => b.share)).toEqual([100, 0, 50, 100, 0, 0, 25])
    expect(bars.filter(b => b.best).map(b => b.weekday)).toEqual([1, 4])
    expect(bars.filter(b => b.today).map(b => b.weekday)).toEqual([3])
    expect(weekdayBars({ weeks: 1, today: 1, counts: [0, 0, 0, 0, 0, 0, 0] }).some(b => b.best)).toBe(false)
    expect(weekdayBars(undefined)).toEqual([])
  })

  it('names a weekday shortly from the server’s number', async () => {
    const { isoWeekdayShort } = await import('./homeLogic')
    expect([1, 7].map(d => isoWeekdayShort(d, 'en'))).toEqual(['Mon', 'Sun'])
  })

  it('gives every kind of activity and every figure a hue', async () => {
    const { activityHue, KPI_HUE } = await import('./homeLogic')
    expect(activityHue('call')).toBe('green')
    expect(activityHue('whatever')).toBe('violet')
    expect(new Set(Object.values(KPI_HUE)).size).toBe(6)
  })
})
