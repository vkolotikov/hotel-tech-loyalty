import { describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { TimeContext } from '../TimeProvider'
import type { Badge, Bootstrap, Level, PlaceRow, RankRow, Recognition, RecognitionHistory, RecognitionMe, RecognitionMode } from '../lib/types'
import { Celebration, CheerView } from './Celebration'
import { ProgressBand, ProgressBandView } from './ProgressBand'
import { WeekRecap, WeekRecapView } from './WeekRecap'
import { MonthRanking, PastWeeks, WinsPage, WinsView } from './WinsPage'
import { recapOf, type Cheers } from './winsLogic'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: string | Record<string, unknown>, vars?: Record<string, unknown>) => {
      const text = typeof fallback === 'string' ? fallback : key
      return text.replace(/\{\{(\w+)\}\}/g, (_, name) => String((vars ?? {})[name] ?? ''))
    },
    i18n: { language: 'en-GB' },
  }),
}))
vi.mock('../../lib/api', () => ({ api: {} }))

const boot = (manager: boolean, recognition?: RecognitionMode): Bootstrap => ({
  name: 'HexaTech Time Planner',
  organization: { id: 7, name: 'Villa Riga', industry: 'hotel' },
  accent: null,
  venue: { timezone: 'Europe/Riga', today: '2026-11-04' },
  features: { time_management: true, voice: false },
  ai: { status: 'ok', percent: 10, ready: true, state: 'ready' },
  staff: { id: 3, key: 'u3', name: 'Anna Berzina', role: manager ? 'manager' : 'staff', can: { plan_team: true, edit_people: manager, team_buckets: manager, manage_settings: manager, manage_templates: true } },
  settings: { window: { start: '09:00', end: '18:00' }, minutes_per_day: 480, days_per_week: 5, groups: [], channels: [], ...(recognition ? { recognition } : {}), daily_goal: 3 },
  counts: { today_open: 2, overdue: 0, pool: 0 },
})

const badge = (code: string, have: number, need: number): Badge => ({ code, earned: have >= need, have, need })
const BADGES: Badge[] = [
  badge('priority_hero', 1, 3), badge('goal_getter', 3, 3), badge('clean_sweep', 0, 1), badge('well_planned', 0, 3), { code: 'on_time', earned: false, have: 4, need: 5 },
  badge('timekeeper', 0, 5), badge('streak_3', 3, 3), badge('streak_7', 3, 7), badge('podium', 1, 1), badge('champion', 0, 1),
]

const me = (today: Partial<RecognitionMe['today']> = {}, week: Partial<RecognitionMe['week']> = {}, extra: Partial<RecognitionMe> = {}): RecognitionMe => ({
  person: 'u3', name: 'Anna Berzina',
  today: { planned: 4, done: 2, goal: 3, goal_met: false, sweep: false, day_planned: false, planned_pct: 45, important_done: 1, points: 46, ...today },
  week: { points: 182, done: 11, important: 1, on_time_pct: 91, clocked: 0, days_goal: 2, days_sweep: 0, days_planned: 0, rank: 2, of: 4, ...week },
  streak: 3, badges: BADGES, last_week: { points: 240, rank: 1, of: 4 },
  days: [
    { date: '2026-11-02', future: false, points: 76, planned: 3, done: 3, goal_met: true, sweep: true, day_planned: true },
    { date: '2026-11-03', future: false, points: 60, planned: 5, done: 4, goal_met: true, sweep: false, day_planned: false },
    { date: '2026-11-04', future: false, points: 46, planned: 4, done: 2, goal_met: false, sweep: false, day_planned: false },
    ...['2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08'].map(date => ({ date, future: true, points: 0, planned: 0, done: 0, goal_met: false, sweep: false, day_planned: false })),
  ],
  ...extra,
})

const row = (person: string, name: string, points: number, rank: number | null, extra: Partial<RankRow> = {}): RankRow => ({ person, name, manager: false, points, done: 6, rank, me: false, streak: 0, badges: 0, ...extra })
const RANKING: RankRow[] = [
  row('u9', 'Boris Ozols', 240, 1, { manager: true, streak: 5, badges: 4 }),
  row('u3', 'Anna Berzina', 182, 2, { me: true, streak: 3, badges: 3, done: 11 }),
  row('u5', 'Clara Liepa', 95, 3, { badges: 1 }),
  row('u6', 'Dainis Kalns', 20, 4),
]

const seen = (extra: Partial<Recognition> = {}): Recognition => ({
  mode: 'ranking', manager: false, today: '2026-11-04', week: { from: '2026-11-02', to: '2026-11-08' },
  rules: { points: { task: 5, quarter_hour: 1, time_cap: 12, important: 8, on_time: 3, clocked: 2, daily_goal: 20, clean_sweep: 25, day_planned: 10 }, daily_goal: 3, planned_share: 60, day_task_cap: 15, on_time_share: 90 },
  me: me(), ranking: RANKING, hidden: 0, ...extra,
})

function render(element: ReactElement, opts: { path?: string; boot?: Bootstrap; data?: Recognition; history?: RecognitionHistory } = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  if (opts.data) qc.setQueryData(['time', 'recognition'], opts.data)
  if (opts.history) qc.setQueryData(['time', 'recognition', 'history'], opts.history)
  const at = opts.path ?? '/time/wins'
  // The address may carry what a page keeps in it (`?span=`); the route is its path alone.
  const path = at.split('?')[0]
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[at]}>
        <TimeContext.Provider value={{ data: opts.boot ?? boot(false), isLoading: false, isError: false, error: null, refetch: () => {} }}>
          <Routes><Route path={path} element={element} /></Routes>
        </TimeContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ')

describe('My day’s band of progress', () => {
  it('shows the goal as a ring, what earns the next points, today’s and the week’s points, the streak and the place', () => {
    const html = render(<ProgressBandView data={seen()} />)
    const words = text(html)
    expect(html).toContain('aria-label="My progress"')
    expect(html).toContain('aria-label="Daily goal: 2 of 3 tasks done"')
    expect(html).toContain('data-goal-met="false"')
    expect(html).toContain('time-ring-accent')
    expect(html).toContain('stroke-dashoffset="33"')
    // What earns the next points is the one sentence; the label over it comes only once the goal is met.
    expect(words).toContain('1 more tasks to reach today’s goal')
    expect(words).not.toContain('Today’s goal')
    // Each figure is its icon and its number; the sentence is its tooltip and what a screen reader says.
    expect(html).toMatch(/data-chip="today" title="Today: 46 points"[^>]*>.*?<span aria-hidden="true">46<\/span><span class="sr-only">Today: 46 points<\/span>/)
    expect(html).toMatch(/data-streak="3" title="3 days in a row"[^>]*>.*?<span aria-hidden="true">3<\/span><span class="sr-only">3 days in a row<\/span>/)
    expect(html).toMatch(/data-chip="week" title="This week: 182 points · Place 2 of 4"/)
    expect(html).toMatch(/<span aria-hidden="true">182<span class="text-a-text-2"> · #2<\/span><\/span><span class="sr-only">This week: 182 points · Place 2 of 4<\/span>/)
    expect(html).toMatch(/data-chip="planned" title="Day planned: 45 %\. Plan at least 60 % of your working time for the planning bonus"[^>]*>.*?<span aria-hidden="true">45 %<\/span>/)
    // The way to Achievements is an icon with its name.
    expect(html).toMatch(/<a aria-label="Achievements" title="Achievements"[^>]*href="\/time\/wins"/)
    // The week as seven dots: a star for Monday's clean sweep, a tick for Tuesday's goal, today ringed.
    expect((html.match(/<li /g) ?? []).length).toBe(7)
    expect(html).toContain('Mon 2 Nov: everything done')
    expect(html).toContain('Tue 3 Nov: goal reached')
    expect(html).toContain('Wed 4 Nov: goal not reached')
    expect(html).toContain('Thu 5 Nov: still to come')
    expect((html.match(/ring-2 ring-a-accent/g) ?? []).length).toBe(1)
  })

  it('turns gold once the goal is met, and asks for the rest for a clean sweep', () => {
    const html = render(<ProgressBandView data={seen({ me: me({ done: 3, goal_met: true, day_planned: true, planned_pct: 72 }) })} />)
    const words = text(html)
    expect(html).toContain('data-goal-met="true"')
    expect(html).toContain('time-gold-wash')
    expect(html).toContain('time-ring-gold')
    expect(html).toContain('stroke-dashoffset="0"')
    expect(words).toContain('Daily goal reached')
    expect(words).toContain('Finish the last 1 tasks for a clean sweep')
    expect(words).toContain('Day planned: 72 %')
    // Met, the ring holds a tick (more may be done than the goal names); the count is the label's.
    expect(words).not.toContain('3/3')
    expect(html).toMatch(/lucide-check [^"]*time-gold-text time-pop/)
    expect(html).toContain('aria-label="Daily goal: 3 of 3 tasks done"')
  })

  it('says when everything is done, and asks to plan a day without tasks', () => {
    const swept = render(<ProgressBandView data={seen({ me: me({ planned: 4, done: 4, goal_met: true, sweep: true }) })} />)
    const done = text(swept)
    expect(done).toContain('Everything planned is done. Great work!')
    // A clean sweep puts a star in the ring.
    expect(swept).toMatch(/lucide-star [^"]*time-gold-text time-pop/)
    const empty = render(<ProgressBandView data={seen({ me: me({ planned: 0, done: 0, planned_pct: null, points: 0 }, { rank: null, of: null }, { streak: 0 }) })} />)
    expect(text(empty)).toContain('Plan your day to start earning points')
    // No streak, no place and no calendar figure to show: none is drawn.
    expect(text(empty)).not.toContain('in a row')
    expect(text(empty)).not.toContain('Place ')
    expect(text(empty)).not.toContain('Day planned')
  })

  it('tells nobody a place who is alone in the ranking, or told none', () => {
    expect(text(render(<ProgressBandView data={seen({ me: me({}, { rank: 1, of: 1 }) })} />))).not.toContain('Place ')
    expect(text(render(<ProgressBandView data={seen({ mode: 'own', me: me({}, { rank: null, of: null }) })} />))).not.toContain('Place ')
  })

  it('is not drawn when recognition is off, for someone outside the team list, or before the first answer', () => {
    expect(render(<ProgressBand />, { data: seen() })).toContain('aria-label="My progress"')
    expect(render(<ProgressBand />)).toBe('')
    expect(render(<ProgressBand />, { data: seen({ me: null }) })).toBe('')
    // Switched off while an earlier answer is still remembered: nothing of it is shown.
    expect(render(<ProgressBand />, { data: seen(), boot: boot(false, 'off') })).toBe('')
    expect(render(<ProgressBand />, { data: { mode: 'off', manager: false } })).toBe('')
  })
})

describe('Achievements', () => {
  it('shows my week: the points, the place, the streak, last week, each day and today’s goal', () => {
    const html = render(<WinsPage />, { data: seen() })
    const words = text(html)
    expect(words).toContain('Achievements')
    expect(html).toContain('aria-label="My week"')
    expect(words).toContain('This week · Mon 2 Nov – Sun 8 Nov')
    expect(words).toContain('182 points')
    expect(words).toContain('Place 2 of 4')
    expect(words).toContain('Last week: 240 points, place 1')
    expect(html).toContain('aria-label="Mon 2 Nov: 76 points"')
    expect(html).toContain('aria-label="Wed 4 Nov: 46 points"')
    expect(html).toContain('aria-label="Daily goal: 2 of 3 tasks done"')
    expect(words).toContain('Tasks finished 11')
    expect(words).toContain('On time 91 %')
    expect(words).toContain('Days with the goal 2')
    // A staff member gets no way to the settings.
    expect(html).not.toContain('tab=recognition')
  })

  it('draws the podium with the winner in the middle and the whole ranking under it, my row marked', () => {
    const html = render(<WinsView data={seen()} />)
    const words = text(html)
    expect(html).toContain('aria-label="The top three"')
    const podium = html.slice(html.indexOf('aria-label="The top three"'), html.indexOf('aria-label="This week’s ranking"'))
    expect([...podium.matchAll(/aria-label="(Place \d: [^"]+)"/g)].map(m => m[1])).toEqual(['Place 2: Anna Berzina, 182 points', 'Place 1: Boris Ozols, 240 points', 'Place 3: Clara Liepa, 95 points'])
    expect(podium).toContain('time-gold-fill')
    expect(podium).toContain('time-silver-fill')
    expect(podium).toContain('time-bronze-fill')
    expect(podium).toContain('time-rise-y')
    const table = html.slice(html.indexOf('<ol class="space-y-1.5"'))
    expect((table.slice(0, table.indexOf('</ol>')).match(/<li /g) ?? []).length).toBe(4)
    expect((html.match(/data-me="true"/g) ?? []).length).toBe(1)
    expect(words).toContain('Dainis Kalns')
    expect(words).toContain('20 points')
    expect(words).toContain('11 finished')
    expect(words).not.toContain('more colleagues')
  })

  it('shows the top three and my own place when the organisation shows no more, and says how many are not shown', () => {
    const html = render(<WinsView data={seen({ mode: 'podium', ranking: RANKING.slice(0, 3), hidden: 1 })} />)
    expect(text(html)).toContain('and 1 more colleagues')
    expect(text(html)).not.toContain('Dainis Kalns')
  })

  it('shows no ranking and no places to a staff member when everyone sees only their own points', () => {
    const own = seen({ mode: 'own', me: me({}, { rank: null, of: null }, { last_week: { points: 240, rank: null, of: null }, badges: BADGES.slice(0, 8) }), ranking: [row('u3', 'Anna Berzina', 182, null, { me: true })] })
    const html = render(<WinsView data={own} />)
    const words = text(html)
    expect(words).toContain('Your organisation keeps the ranking private')
    expect(html).not.toContain('aria-label="The top three"')
    expect(words).not.toContain('Place ')
    expect(words).toContain('Last week: 240 points')
    expect(words).not.toContain('On the podium')
    // A manager still sees the table in that mode.
    const manager = render(<WinsView data={seen({ mode: 'own', manager: true })} />)
    expect(manager).toContain('aria-label="The top three"')
    expect(text(manager)).not.toContain('keeps the ranking private')
  })

  it('says so when nobody has points yet, and when nobody else has work', () => {
    expect(text(render(<WinsView data={seen({ ranking: [] })} />))).toContain('Nobody has points this week yet')
    const alone = render(<WinsView data={seen({ ranking: [RANKING[1]] })} />)
    expect(text(alone)).toContain('Nobody else has work in the planner this week yet.')
    expect(alone).not.toContain('aria-label="The top three"')
  })

  it('lists my badges, the earned ones first in gold, the others with how far they have got', () => {
    const html = render(<WinsView data={seen()} />)
    const words = text(html)
    expect(words).toContain('3 of 10 earned. They are earned anew every week.')
    expect([...html.matchAll(/data-badge="(\w+)" data-earned="(true|false)"/g)].map(m => `${m[1]}:${m[2]}`).slice(0, 5))
      .toEqual(['goal_getter:true', 'streak_3:true', 'podium:true', 'on_time:false', 'streak_7:false'])
    expect((html.match(/class="time-medal[^"]*" data-earned="true"|data-earned="true" class="time-medal/g) ?? []).length).toBe(3)
    // How many are earned is said beside the title.
    expect(html).toMatch(/data-card-hint=""[^>]*>3 \/ 10</)
    // A badge is its medal, its name and how far it is; how to earn it is read out, and shown when it is asked for
    // (pointed at, focused, tapped): once for a screen reader, once in the bubble that is hidden until then.
    const badgeOf = (code: string) => { const from = html.indexOf(`data-badge="${code}"`); return html.slice(from, html.indexOf('</li>', from)) }
    const earned = badgeOf('goal_getter')
    expect(html).toMatch(/<li data-badge="goal_getter" data-earned="true"[^>]*tabindex="0"/)
    expect(text(earned)).toContain('Goal getter Earned Reach the daily goal on 3 days of a week')
    expect(earned).toMatch(/<span class="sr-only">Reach the daily goal on 3 days of a week<\/span><span aria-hidden="true" class="[^"]*hidden[^"]*group-hover\/tip:block group-focus-within\/tip:block[^"]*">Reach the daily goal on 3 days of a week<\/span>/)
    const open = badgeOf('well_planned')
    expect(open).toMatch(/<span aria-hidden="true">0\/3<\/span><span class="sr-only">0 of 3<\/span>/)
    expect(text(open)).toContain('Well planned 0/3 0 of 3 Plan at least 60 % of your working time on 3 days of a week')
    expect(text(badgeOf('streak_7'))).toContain('Unstoppable 3/7 3 of 7 Reach the daily goal 7 days in a row')
    // The one to go for is named above them, with what it takes in words.
    const banner = html.slice(html.indexOf('data-next-badge="on_time"'), html.indexOf('<ul class="grid'))
    expect(text(banner)).toContain('Next up Right on time Finish 5 or more tasks in a week, 90 % of them on their day or earlier 4/5 4 of 5')
  })

  it('shows a badge the bundles do not know yet by its own name', () => {
    const html = render(<WinsView data={seen({ me: me({}, {}, { badges: [...BADGES, { code: 'night_owl', earned: true, have: 1, need: 1 }] }) })} />)
    expect(text(html)).toContain('night owl')
    expect(html).toContain('data-badge="night_owl"')
  })

  it('says how points are earned with the server’s figures, in its own section', () => {
    // My week does not carry the rules; they are a section of their own.
    expect(text(render(<WinsView data={seen()} />))).not.toContain('+5 Every finished task')
    const words = text(render(<WinsView data={seen()} />, { path: '/time/wins?tab=rules' }))
    expect(words).toContain('How points are earned')
    expect(words).toContain('+5 Every finished task')
    expect(words).toContain('+1 For each planned quarter of an hour of the task, up to 12 points')
    expect(words).toContain('+8 A high-priority task')
    expect(words).toContain('+20 The daily goal reached (3 finished in a day)')
    expect(words).toContain('+25 A clean sweep: everything planned for the day finished')
    expect(words).toContain('+10 A filled calendar: at least 60 % of your working time planned')
    expect(words).toContain('The best 15 tasks of a day count.')
  })

  it('tells someone outside the team list that they collect no points, and still shows the ranking', () => {
    const html = render(<WinsView data={seen({ me: null })} />)
    expect(text(html)).toContain('You are not on the planner’s team list')
    expect(html).toContain('aria-label="The top three"')
    expect(html).not.toContain('aria-label="My week"')
    expect(text(html)).not.toContain('Badges')
  })

  it('gives a manager the way to the settings, and says when recognition is off', () => {
    expect(render(<WinsPage />, { data: seen({ manager: true }), boot: boot(true) })).toContain('href="/time/settings?tab=recognition"')
    const off = render(<WinsPage />, { boot: boot(false, 'off'), data: seen() })
    expect(text(off)).toContain('Recognition is switched off')
    expect(text(off)).toContain('Your organisation does not use points, badges and the ranking.')
    expect(off).not.toContain('aria-label="My week"')
    expect(text(render(<WinsPage />, { boot: boot(true, 'off') }))).toContain('You can switch it on in Settings.')
  })
})

describe('the characters in the screens', () => {
  const withBuddy = (buddy: string | null, choice: string | null = buddy, today: Partial<RecognitionMe['today']> = {}, week: Partial<RecognitionMe['week']> = {}) =>
    seen({ buddies: true, me: me(today, week, { buddy, buddy_choice: choice }), ranking: RANKING.map((r, i) => ({ ...r, buddy: ['pip', buddy, 'ember', null][i] })) })

  it('stands my character in the band’s ring in the mood of the day, the count on a pill under it', () => {
    const html = render(<ProgressBandView data={withBuddy('hexi')} />)
    expect(html).toContain('data-buddy-ring="hexi"')
    expect(html).toMatch(/<svg viewBox="0 0 120 120" width="60" height="60"[^>]*data-kind="hexi" data-mood="busy"/)
    expect(html).toContain('aria-label="Daily goal: 2 of 3 tasks done"')
    // The ring is larger to hold it, and the count moved to the pill.
    expect(html).toMatch(/role="img" aria-label="Daily goal: 2 of 3 tasks done"[^>]*style="width:80px;height:80px"/)
    expect(html).toMatch(/absolute -bottom-2[^>]*>2\/3<\/span>/)
    expect(html).not.toContain('data-crown')

    const met = render(<ProgressBandView data={withBuddy('miu', 'miu', { done: 3, goal_met: true }, { rank: 1, of: 4 })} />)
    expect(met).toMatch(/data-kind="miu" data-mood="proud" data-crown="true"/)
    expect(met).toMatch(/absolute -bottom-2[^>]*time-gold-fill[^>]*><svg[^>]*lucide-check[^>]*>.*?<\/svg>3<\/span>/)
    expect(render(<ProgressBandView data={withBuddy('pip', 'pip', { planned: 0, done: 0, planned_pct: null })} />)).toContain('data-mood="sleepy"')
    expect(render(<ProgressBandView data={withBuddy('pip', 'pip', { planned: 4, done: 4, goal_met: true, sweep: true })} />)).toContain('data-mood="party"')
  })

  it('keeps the plain ring for someone without a character, or where the organisation shows none', () => {
    for (const data of [withBuddy(null, 'none'), { ...withBuddy('hexi'), buddies: false }, withBuddy('dragon')]) {
      const html = render(<ProgressBandView data={data} />)
      expect(html).not.toContain('data-buddy-ring')
      expect(html).not.toContain('time-buddy')
      expect(html).toMatch(/style="width:64px;height:64px"/)
      expect(text(html)).toContain('2/3')
    }
  })

  it('lets my character say the day’s sentence on Achievements, in a bubble opened by its call', () => {
    const html = render(<WinsView data={withBuddy('ember')} />)
    expect(html).toContain('data-buddy-ring="ember"')
    expect(html).toMatch(/width="104" height="104"[^>]*data-kind="ember" data-mood="busy"/)
    expect(html).toMatch(/data-says="busy" title="Today: 46 points" class="min-w-0 px-3\.5 py-2\.5 time-bubble"/)
    expect(text(html)).toContain('Nice! 1 more tasks to reach today’s goal')
    // Without a character the words stand as they did, with no bubble and no call.
    const plain = render(<WinsView data={withBuddy(null, 'none')} />)
    expect(plain).not.toContain('time-bubble')
    expect(plain).not.toContain('data-says')
    expect(text(plain)).not.toContain('Nice!')
    expect(text(plain)).toContain('1 more tasks to reach today’s goal')
  })

  it('stands the team’s characters on the podium — the winner crowned and celebrating — and beside the names', () => {
    const html = render(<WinsView data={withBuddy('hexi')} />)
    const podium = html.slice(html.indexOf('aria-label="The top three"'), html.indexOf('aria-label="This week’s ranking"'))
    expect([...podium.matchAll(/data-kind="(\w+)" data-mood="(\w+)"( data-crown="true")?/g)].map(m => `${m[1]}:${m[2]}${m[3] ? ':crown' : ''}`))
      .toEqual(['hexi:proud', 'pip:party:crown', 'ember:proud'])
    // The crown is the winner's character's: no second one over it.
    expect(podium).not.toContain('lucide-crown')
    const table = html.slice(html.indexOf('<ol class="space-y-1.5"'))
    const rows = table.slice(0, table.indexOf('</ol>'))
    expect([...rows.matchAll(/width="34" height="34"[^>]*data-kind="(\w+)"[^>]*data-still="true"/g)].map(m => m[1])).toEqual(['pip', 'hexi', 'ember'])
    // The fourth has no character: initials, as before.
    expect((rows.match(/<span aria-hidden="true" class="grid shrink-0 place-items-center rounded-full font-semibold h-7 w-7/g) ?? []).length).toBe(1)

    // An answer that says nothing of characters (an older server): the podium is initials under the crown, and nothing is offered.
    const none = render(<WinsView data={seen()} />)
    expect(none).not.toContain('time-buddy')
    expect(none).toContain('lucide-crown')
  })

  it('offers the choice of a character, the one in use marked, and "no character" for a choice of none', () => {
    // The choice is a section of its own; My week keeps the character in the ring and leaves the picker out.
    expect(render(<WinsView data={withBuddy('ember', null)} />)).not.toContain('role="radiogroup" aria-label="Your buddy"')
    const html = render(<WinsView data={withBuddy('ember', null)} />, { path: '/time/wins?tab=buddy' })
    expect(html).toMatch(/aria-selected="true"[^>]*data-section="buddy"/)
    expect(text(html)).toContain('Your buddy')
    expect(text(html)).toContain('Your colleagues see it beside your name.')
    // Never chosen: the one the account was given is the one in use.
    expect([...html.matchAll(/role="radio" aria-checked="(true|false)" data-buddy="(\w+)"/g)].map(m => `${m[2]}:${m[1]}`))
      .toEqual(['hexi:false', 'pip:false', 'miu:false', 'ember:true', 'nimbo:false', 'bolt:false', 'none:false'])
    const picker = html.slice(html.indexOf('role="radiogroup" aria-label="Your buddy"'))
    expect((picker.match(/Yours/g) ?? []).length).toBe(1)
    for (const name of ['Hexi', 'Pip', 'Miu', 'Ember', 'Nimbo', 'Bolt', 'No character']) expect(text(picker)).toContain(name)
    // The one in use moves; the others wait.
    expect(picker).toMatch(/data-kind="ember" data-mood="proud" class/)
    expect((picker.match(/data-still="true"/g) ?? []).length).toBe(5)
    // An answer without the list of outfits (an older server) offers none.
    expect(picker).not.toContain('data-outfits')

    const none = render(<WinsView data={withBuddy(null, 'none')} />, { path: '/time/wins?tab=buddy' })
    expect([...none.matchAll(/role="radio" aria-checked="(true|false)" data-buddy="(\w+)"/g)].map(m => `${m[2]}:${m[1]}`))
      .toEqual(['hexi:false', 'pip:false', 'miu:false', 'ember:false', 'nimbo:false', 'bolt:false', 'none:true'])
  })

  it('offers no choice where the organisation shows no characters, or to someone outside the team list', () => {
    expect(render(<WinsView data={{ ...withBuddy('ember'), buddies: false }} />)).not.toContain('data-buddy=')
    expect(render(<WinsView data={{ ...withBuddy('ember'), buddies: false }} />)).not.toContain('time-buddy')
    expect(render(<WinsView data={seen({ me: null, buddies: true })} />)).not.toContain('data-buddy=')
  })
})

describe('levels and outfits', () => {
  const GEAR = { bowtie: 2, cap: 3, shades: 5, headphones: 7, tophat: 10, cape: 13 }
  const level = (extra: Partial<Level> = {}): Level => ({ level: 4, xp: 36, floor: 30, next: 50, pct: 30, title: 'regular', ...extra })
  const levelled = (mine: Partial<RecognitionMe> = {}, extra: Partial<Recognition> = {}) => seen({
    buddies: true, rules: { ...seen().rules!, gear: GEAR },
    me: me({}, {}, { buddy: 'pip', buddy_choice: 'pip', gear: 'cap', gear_choice: null, level: level(), ...mine }),
    ranking: RANKING.map((r, i) => ({ ...r, buddy: ['bolt', 'pip', 'ember', null][i], level: [7, 4, 2, 1][i], gear: ['headphones', 'cap', 'bowtie', null][i], moved: [0, 2, 0, 0][i] })),
    team: { points: 537, last_week: 610 }, ...extra,
  })

  it('shows my level on Achievements: its title, the way to the next, and the outfit the next one unlocks', () => {
    const html = render(<WinsView data={levelled()} />)
    const strip = html.slice(html.indexOf('data-level="4"'), html.indexOf('<dl '))
    const words = text(strip)
    expect(words).toContain('Level 4 · Regular')
    expect(words).toContain('14 more finished tasks to level 5')
    expect(strip).toMatch(/bg-a-accent time-grow" style="width:30%"/)
    // The next outfit is tried on by my own character, behind a lock.
    expect(words).toContain('Level 5 unlocks: Shades')
    expect(strip).toMatch(/data-next-gear="shades".*data-kind="pip" data-mood="ready" data-gear="shades" data-still="true"/)
    expect(strip).toContain('lucide-lock')

    // The last level has nothing more to reach; everything unlocked, nothing more to show.
    const top = text(render(<WinsView data={levelled({ level: level({ level: 20, xp: 1900, floor: 1750, next: null, pct: 100, title: 'legend' }) })} />))
    expect(top).toContain('Level 20 · Legend')
    expect(top).toContain('The highest level there is. 1900 tasks finished so far.')
    expect(top).not.toContain('unlocks:')
  })

  it('shows the level without an outfit to someone without a character, and nothing on an answer without a level', () => {
    const none = render(<WinsView data={levelled({ buddy: null, buddy_choice: 'none', gear: null })} />)
    expect(text(none)).toContain('Level 4 · Regular')
    expect(none).not.toContain('data-next-gear')
    expect(render(<WinsView data={{ ...levelled(), buddies: false }} />)).not.toContain('data-next-gear')
    expect(render(<WinsView data={seen()} />)).not.toContain('data-level=')
    expect(text(render(<WinsView data={seen()} />, { path: '/time/wins?tab=rules' }))).not.toContain('Your level grows')
    expect(text(render(<WinsView data={levelled()} />, { path: '/time/wins?tab=rules' }))).toContain('Your level grows with every task you ever finished (up to 15 a day) and never starts again.')
  })

  it('carries the level to My day’s band, and dresses my character there and on Achievements', () => {
    const band = render(<ProgressBandView data={levelled()} />)
    expect(band).toMatch(/data-level-chip="4" title="Level 4"[^>]*><span aria-hidden="true">Lv 4<\/span><span class="sr-only">Level 4<\/span>/)
    expect(band).toMatch(/width="60" height="60"[^>]*data-kind="pip" data-mood="busy" data-gear="cap"/)
    expect(render(<ProgressBandView data={seen()} />)).not.toContain('data-level-chip')
    expect(render(<WinsView data={levelled()} />)).toMatch(/width="104" height="104"[^>]*data-kind="pip" data-mood="busy" data-gear="cap"/)
    // The week's leader wears the crown in place of the cap.
    const lead = render(<ProgressBandView data={levelled({ week: { ...me().week, rank: 1, of: 4 } })} />)
    expect(lead).toMatch(/data-kind="pip" data-mood="busy" data-crown="true" class/)
  })

  it('shows each colleague’s level and outfit in the ranking, and who moved up today', () => {
    const html = render(<WinsView data={levelled()} />)
    const table = html.slice(html.indexOf('<ol class="space-y-1.5"'))
    const rows = table.slice(0, table.indexOf('</ol>'))
    expect([...rows.matchAll(/data-level-chip="(\d+)"/g)].map(m => m[1])).toEqual(['7', '4', '2', '1'])
    expect([...rows.matchAll(/width="34" height="34"[^>]*data-kind="(\w+)" data-mood="ready"(?: data-gear="(\w+)")? data-still="true"/g)].map(m => `${m[1]}:${m[2] ?? '-'}`))
      .toEqual(['bolt:headphones', 'pip:cap', 'ember:bowtie'])
    // Only the one who gained places is marked, with the words for a pointer and a screen reader.
    expect((rows.match(/data-moved=/g) ?? []).length).toBe(1)
    expect(rows).toMatch(/data-moved="2" title="Up 2 places today"/)
    expect(text(rows)).toContain('Up 2 places today')
    // On the podium the winner is crowned in place of the headphones; the others wear theirs.
    const podium = html.slice(html.indexOf('aria-label="The top three"'), html.indexOf('aria-label="This week’s ranking"'))
    expect([...podium.matchAll(/data-kind="(\w+)" data-mood="\w+"( data-crown="true")?(?: data-gear="(\w+)")?/g)].map(m => `${m[1]}:${m[2] ? 'crown' : '-'}:${m[3] ?? '-'}`))
      .toEqual(['pip:-:cap', 'bolt:crown:-', 'ember:-:bowtie'])
  })

  it('offers the outfits my level unlocked, the others with the level that brings them, and what is worn marked', () => {
    const html = render(<WinsView data={levelled()} />, { path: '/time/wins?tab=buddy' })
    const outfits = html.slice(html.indexOf('data-outfits'))
    expect(text(outfits)).toContain('Its outfit')
    // What unlocks them is the title's (i).
    expect(outfits).toContain('aria-label="Your level unlocks outfits. You are at level 4."')
    // Never chosen: the newest unlocked is the one worn.
    expect([...outfits.matchAll(/role="radio" aria-checked="(true|false)" data-gear="(\w+)"( data-locked="true")?( disabled="")?/g)].map(m => `${m[2]}:${m[1]}${m[3] ? ':locked' : ''}${m[4] ? ':disabled' : ''}`))
      .toEqual(['bowtie:false', 'cap:true', 'shades:false:locked:disabled', 'headphones:false:locked:disabled', 'tophat:false:locked:disabled', 'cape:false:locked:disabled', 'none:false'])
    for (const word of ['Bow tie', 'Cap', 'Shades', 'Headphones', 'Top hat', 'Cape', 'Nothing', 'Level 5', 'Level 7', 'Level 10', 'Level 13']) expect(text(outfits)).toContain(word)
    expect(text(outfits)).not.toContain('Level 2')
    // Each is tried on by my own character.
    expect([...outfits.matchAll(/width="64" height="64"[^>]*data-kind="(\w+)" data-mood="ready" data-gear="(\w+)" data-still="true"/g)].map(m => `${m[1]}:${m[2]}`))
      .toEqual(['pip:bowtie', 'pip:cap', 'pip:shades', 'pip:headphones', 'pip:tophat', 'pip:cape'])
    // In the row of characters mine wears what is in use.
    expect(html).toMatch(/data-buddy="pip"[^>]*>.*?width="84" height="84"[^>]*data-kind="pip" data-mood="proud" data-gear="cap" class/)

    // A choice of nothing is a choice: nothing is worn, and "Nothing" is marked.
    const bare = render(<WinsView data={levelled({ gear: null, gear_choice: 'none' })} />, { path: '/time/wins?tab=buddy' })
    expect([...bare.matchAll(/role="radio" aria-checked="true" data-gear="(\w+)"/g)].map(m => m[1])).toEqual(['none'])
    expect(bare).toMatch(/width="84" height="84"[^>]*data-kind="pip" data-mood="proud" class/)
  })

  it('offers no outfits to someone who chose no character', () => {
    const html = render(<WinsView data={levelled({ buddy: null, buddy_choice: 'none', gear: null, gear_choice: 'cap' })} />, { path: '/time/wins?tab=buddy' })
    expect(html).toContain('data-buddy="none"')
    expect(html).not.toContain('data-outfits')
  })
})

describe('the team’s goal, the month and the past weeks', () => {
  const place = (person: string, name: string, points: number, rank: number | null, extra: Partial<PlaceRow> = {}): PlaceRow => ({ person, name, manager: false, points, done: 6, rank, me: false, ...extra })
  const history = (extra: Partial<RecognitionHistory> = {}): RecognitionHistory => ({
    mode: 'ranking', manager: false, buddies: true, today: '2026-11-04',
    month: {
      from: '2026-11-01', to: '2026-11-30', me: { points: 182, rank: 2, of: 3 }, hidden: 0, team: 517,
      ranking: [place('u9', 'Boris Ozols', 240, 1, { buddy: 'bolt', level: 7, gear: 'headphones' }), place('u3', 'Anna Berzina', 182, 2, { me: true, buddy: 'pip', level: 4, gear: 'cap' }), place('u5', 'Clara Liepa', 95, 3, { level: 2 })],
    },
    weeks: [
      { from: '2026-10-26', to: '2026-11-01', me: { points: 240, rank: 1, of: 4 }, team: 610,
        podium: [place('u3', 'Anna Berzina', 240, 1, { me: true, buddy: 'pip', gear: 'cap' }), place('u9', 'Boris Ozols', 210, 2, { buddy: 'bolt' }), place('u5', 'Clara Liepa', 160, 3)] },
      { from: '2026-10-19', to: '2026-10-25', me: null, team: 88, podium: [place('u9', 'Boris Ozols', 88, 1, { buddy: 'bolt' })] },
    ],
    ...extra,
  })
  const withTeam = (team: Recognition['team'], extra: Partial<Recognition> = {}) => seen({ team, ...extra })

  it('shows the goal the team shares: this week’s points together against last week’s whole', () => {
    const html = render(<WinsView data={withTeam({ points: 410, last_week: 520 })} />)
    const strip = html.slice(html.indexOf('data-team="open"'), html.indexOf('aria-label="The top three"'))
    expect(text(strip)).toContain('Team goal: beat last week')
    expect(strip).toContain('title="410 of 520 points together. 110 to go."')
    expect(strip).toContain('<p class="sr-only">410 of 520 points together. 110 to go.</p>')
    expect(strip).toMatch(/<span aria-hidden="true"[^>]*>410<span class="text-sm text-a-text-2"> \/ 520<\/span><\/span>/)
    expect(strip).toMatch(/time-grow bg-a-accent" style="width:78%"/)

    const reached = render(<WinsView data={withTeam({ points: 640, last_week: 520 })} />)
    const gold = reached.slice(reached.indexOf('data-team="reached"'), reached.indexOf('aria-label="The top three"'))
    expect(gold).toContain('time-gold-border time-gold-wash')
    expect(text(gold)).toContain('Team goal reached!')
    expect(text(gold)).toContain('640 points together. Last week: 520.')
    expect(gold).toMatch(/time-grow time-gold-fill" style="width:100%"/)
  })

  it('only counts where there was no last week to beat, and shows no strip where nothing is told', () => {
    const counting = render(<WinsView data={withTeam({ points: 60, last_week: 0 })} />)
    const strip = counting.slice(counting.indexOf('data-team="counting"'), counting.indexOf('aria-label="The top three"'))
    expect(text(strip)).toContain('The team this week')
    expect(text(strip)).toContain('60 points together')
    expect(strip).not.toContain(' %')
    for (const data of [withTeam({ points: null, last_week: null }), withTeam({ points: 0, last_week: 0 }), seen()]) expect(render(<WinsView data={data} />)).not.toContain('data-team=')
    // Where places are private the sum is still everyone's to see.
    const own = render(<WinsView data={withTeam({ points: 410, last_week: 520 }, { mode: 'own', ranking: [RANKING[1]] })} />)
    expect(own).toContain('data-team="open"')
    expect(text(own)).toContain('Your organisation keeps the ranking private')
  })

  it('offers this week, this month and the past weeks, the one open kept in the address', () => {
    const html = render(<WinsView data={withTeam({ points: 410, last_week: 520 })} />)
    expect([...html.matchAll(/<button type="button" aria-pressed="(true|false)"[^>]*>([^<]+)<\/button>/g)].map(m => `${m[2]}:${m[1]}`))
      .toEqual(['This week:true', 'This month:false', 'Past weeks:false'])
    expect(html).toContain('aria-label="Which ranking"')
    expect(text(html)).toContain('Monday to Sunday, by points. It starts again every week.')
    // An older answer has only the week: no pills, whatever the address asks.
    const old = render(<WinsView data={seen()} />, { path: '/time/wins?span=month', history: history() })
    expect(old).not.toContain('aria-label="Which ranking"')
    expect(old).toContain('aria-label="This week’s ranking"')
    // An address that names no span there is opens the week.
    expect(render(<WinsView data={withTeam({ points: 1, last_week: 0 })} />, { path: '/time/wins?span=year' })).toContain('aria-label="This week’s ranking"')
  })

  it('opens this month’s ranking: the podium, everyone I may see with level and outfit, and the team’s whole', () => {
    const html = render(<WinsView data={withTeam({ points: 410, last_week: 520 }, { buddies: true })} />, { path: '/time/wins?span=month', history: history() })
    expect([...html.matchAll(/<button type="button" aria-pressed="true"[^>]*>([^<]+)<\/button>/g)].map(m => m[1])).toEqual(['This month'])
    const card = html.slice(html.indexOf('data-span="month"'))
    const words = text(card)
    expect(text(html)).toContain('This month’s ranking')
    expect(text(html)).toContain('From the first of the month to today, by points.')
    expect(words).toContain('the team: 517 points')
    expect(card).toContain('aria-label="The top three"')
    expect(card).toContain('aria-label="This month’s ranking"')
    const rows = card.slice(card.indexOf('<ol class="space-y-1.5"'))
    expect([...rows.matchAll(/data-level-chip="(\d+)"/g)].map(m => m[1])).toEqual(['7', '4', '2'])
    expect(rows).toMatch(/data-me="true"[^>]*>.*?data-kind="pip" data-mood="ready" data-gear="cap" data-still="true"/)
    // A month has no streaks, badges or moves to tell, and the week's own strip is not under it.
    expect(rows).not.toContain('data-moved')
    expect(card).not.toContain('data-team=')
    expect(card).not.toContain('aria-label="This week’s ranking"')
  })

  it('keeps a month private where places are, shows what is hidden, and says when nobody has points', () => {
    const own = render(<MonthRanking history={history({ mode: 'own', month: { ...history().month!, me: { points: 182, rank: null, of: null }, ranking: [place('u3', 'Anna Berzina', 182, null, { me: true })], hidden: 2, team: null } })} />)
    expect(text(own)).toContain('Your organisation keeps the ranking private')
    expect(text(own)).toContain('Your month so far: 182 points')
    expect(own).not.toContain('<ol')
    expect(text(own)).not.toContain('the team:')
    const podium = text(render(<MonthRanking history={history({ mode: 'podium', month: { ...history().month!, hidden: 4 } })} />))
    expect(podium).toContain('and 4 more colleagues')
    expect(text(render(<MonthRanking history={history({ month: { ...history().month!, me: null, ranking: [], team: 0 } })} />))).toContain('Nobody has points this month yet.')
    expect(render(<MonthRanking history={{ mode: 'ranking', manager: false }} />)).toBe('')
  })

  it('opens the past weeks: each one’s first three, the team’s whole and my own place', () => {
    const html = render(<WinsView data={withTeam({ points: 410, last_week: 520 }, { buddies: true })} />, { path: '/time/wins?span=past', history: history() })
    const list = html.slice(html.indexOf('<ol data-span="past"'))
    expect([...list.matchAll(/data-week="([\d-]+)"/g)].map(m => m[1])).toEqual(['2026-10-26', '2026-10-19'])
    const first = list.slice(list.indexOf('data-week="2026-10-26"'), list.indexOf('data-week="2026-10-19"'))
    expect(text(first)).toContain('The team: 610 points')
    expect(text(first)).toContain('You: 240 points, place 1 of 4')
    expect([...first.matchAll(/<li( data-me="true")? class="inline-flex[^>]*>/g)].map(m => (m[1] ? 'me' : '-'))).toEqual(['me', '-', '-'])
    expect(text(first)).toMatch(/You 240 points .*Boris 210 points .*Clara 160 points/)
    // A character beside a name where the person has one, in what it wears.
    expect([...first.matchAll(/width="24" height="24"[^>]*data-kind="(\w+)" data-mood="ready"(?: data-gear="(\w+)")? data-still="true"/g)].map(m => `${m[1]}:${m[2] ?? '-'}`)).toEqual(['pip:cap', 'bolt:-'])
    const second = list.slice(list.indexOf('data-week="2026-10-19"'))
    expect(text(second)).toContain('The team: 88 points')
    expect(text(second)).not.toContain('You:')
  })

  it('tells only my own points of a past week where places are private, and says when there is no earlier week', () => {
    const own = render(<PastWeeks history={history({ mode: 'own', weeks: [
      { from: '2026-10-26', to: '2026-11-01', me: { points: 240, rank: null, of: null }, team: null, podium: [] },
      { from: '2026-10-19', to: '2026-10-25', me: null, team: null, podium: [] },
    ] })} />)
    expect([...own.matchAll(/data-week="([\d-]+)"/g)].map(m => m[1])).toEqual(['2026-10-26'])
    expect(text(own)).toContain('You: 240 points')
    expect(text(own)).not.toContain('place')
    expect(text(own)).not.toContain('The team:')
    expect(text(render(<PastWeeks history={history({ weeks: [] })} />))).toContain('No earlier week with points yet. A week appears here once it is over.')
  })

  it('marks the badge to go for next: the nearest one under way', () => {
    const html = render(<WinsView data={seen()} />)
    expect([...html.matchAll(/data-badge="(\w+)" data-earned="false" data-next="true"/g)].map(m => m[1])).toEqual(['on_time'])
    expect(html).toMatch(/data-next-badge="on_time"[^>]*>.*?Next up/)
    expect((html.match(/Next up/g) ?? []).length).toBe(1)
    // Nothing under way: nothing is marked and nothing is named.
    const idle = seen({ me: me({}, {}, { badges: BADGES.map(b => (b.earned ? b : { ...b, have: 0 })) }) })
    expect(render(<WinsView data={idle} />)).not.toContain('data-next=')
    expect(render(<WinsView data={idle} />)).not.toContain('data-next-badge')
  })
})

describe('last week in short, on My day', () => {
  const winners: PlaceRow[] = [
    { person: 'u3', name: 'Anna Berzina', manager: false, points: 240, done: 12, rank: 1, me: true, buddy: 'pip', gear: 'cap' },
    { person: 'u9', name: 'Boris Ozols', manager: true, points: 210, done: 9, rank: 2, me: false, buddy: 'bolt' },
    { person: 'u5', name: 'Clara Liepa', manager: false, points: 160, done: 8, rank: 3, me: false },
  ]
  const monday = (extra: Partial<Recognition> = {}) => seen({ buddies: true, today: '2026-11-02', last_week_winners: winners, team: { points: 0, last_week: 610 }, ...extra })

  it('tells what I earned and where I came, the winners, the team’s whole and the way to the past weeks', () => {
    const html = render(<WeekRecap />, { data: monday() })
    expect(html).toMatch(/<section aria-label="Last week in short" data-recap="2026-11-02"/)
    const words = text(html)
    expect(words).toContain('You earned 240 points: place 1 of 4')
    expect(words).toMatch(/You 240 points .*Boris 210 points .*Clara 160 points/)
    expect(words).toContain('The team: 610 points')
    expect(html).toContain('aria-label="Last week’s winners"')
    expect(html).toContain('href="/time/wins?span=past"')
    expect(html).toContain('aria-label="Close"')
    expect([...html.matchAll(/data-kind="(\w+)" data-mood="ready"(?: data-gear="(\w+)")? data-still="true"/g)].map(m => `${m[1]}:${m[2] ?? '-'}`)).toEqual(['pip:cap', 'bolt:-'])
  })

  it('says only what there is to say', () => {
    // Places are private: my points alone, no winners, no sum that is not told.
    const own = monday({ mode: 'own', last_week_winners: [], team: { points: 0, last_week: null }, me: me({}, {}, { last_week: { points: 86, rank: null, of: null } }) })
    const words = text(render(<WeekRecap />, { data: own }))
    expect(words).toContain('You earned 86 points')
    expect(words).not.toContain('place')
    expect(words).not.toContain('The team:')
    // Earned nothing last week: a fresh start, with the winners.
    const fresh = monday({ me: me({}, {}, { last_week: null }) })
    expect(text(render(<WeekRecap />, { data: fresh }))).toContain('A new week, a fresh start')
    const view = render(<WeekRecapView data={fresh} recap={recapOf(fresh, null)!} onClose={() => {}} />)
    expect((view.match(/<li /g) ?? []).length).toBe(3)
  })

  it('is gone later in the week, after a week that left nothing to tell, and where recognition is off', () => {
    expect(render(<WeekRecap />, { data: monday({ today: '2026-11-05' }) })).toBe('')
    expect(render(<WeekRecap />, { data: monday({ last_week_winners: [], me: me({}, {}, { last_week: null }) }) })).toBe('')
    expect(render(<WeekRecap />, { data: monday(), boot: boot(false, 'off') })).toBe('')
    expect(render(<WeekRecap />)).toBe('')
  })
})

describe('the best day, a hello to my character, and the Monday email', () => {
  it('names the best day to beat, and says when today has beaten it', () => {
    const open = render(<WinsView data={seen({ me: me({}, {}, { best_day: { date: '2026-10-20', points: 129 } }) })} />)
    expect(open).toMatch(/data-best="open" title="Best day to beat: 129 points \(Tue 20 Oct\)"/)
    expect(text(open)).toContain('Best day 129 Best day to beat: 129 points (Tue 20 Oct)')
    // Last week beside it, the same way.
    expect(open).toMatch(/data-last-week="" title="Last week: 240 points, place 1"/)
    expect(text(open)).toContain('Last week 240 · #1 Last week: 240 points, place 1')
    const beaten = render(<WinsView data={seen({ me: me({ points: 140 }, {}, { best_day: { date: '2026-10-20', points: 129 } }) })} />)
    expect(beaten).toMatch(/data-best="beaten" title="Your best day yet! The one to beat was 129 points\." class="[^"]*time-gold-soft/)
    expect(text(beaten)).toContain('Your best day yet! The one to beat was 129 points.')
    // No day to beat yet, or an older answer: no line.
    expect(render(<WinsView data={seen({ me: me({}, {}, { best_day: null }) })} />)).not.toContain('data-best')
    expect(render(<WinsView data={seen()} />)).not.toContain('data-best')
  })

  it('lets me say hello to my character, and keeps the ring plain for someone without one', () => {
    const html = render(<WinsView data={seen({ buddies: true, me: me({}, {}, { buddy: 'miu', buddy_choice: 'miu' }) })} />)
    expect(html).toMatch(/<button type="button" data-poke="0" aria-label="Say hello to Miu"/)
    // Until it is tapped nothing moves for it and no heart is drawn.
    expect(html).not.toContain('time-buddy-poke')
    expect(html).not.toContain('♥')
    expect(render(<WinsView data={seen()} />)).not.toContain('data-poke')
  })

  it('names my own daily goal in how points are earned, where a manager gave me one', () => {
    expect(text(render(<WinsView data={seen()} />, { path: '/time/wins?tab=rules' }))).toContain('The daily goal reached (3 finished in a day)')
    expect(text(render(<WinsView data={seen({ me: me({ goal: 2 }) })} />, { path: '/time/wins?tab=rules' }))).toContain('The daily goal reached (2 finished in a day)')
  })

  it('offers my own switch for the Monday email, as the server says it stands', () => {
    const withEmail = (on: boolean | undefined) => ({ ...boot(false), staff: { ...boot(false).staff, ...(on === undefined ? {} : { week_email: on }) } })
    // It sits with how it all works, not on My week.
    const rules = '/time/wins?tab=rules'
    expect(render(<WinsView data={seen()} />, { boot: withEmail(false) })).not.toContain('data-week-email')
    const off = render(<WinsView data={seen()} />, { boot: withEmail(false), path: rules })
    expect(off).toContain('data-week-email="off"')
    expect(text(off)).toContain('Email me last week in short on Mondays')
    // What it sends is the switch's (i), outside its label.
    expect(off).toMatch(/<\/label><span[^>]*><button type="button" aria-label="Your points and place, the winners and the team’s week, to your account’s address on Monday morning\. Only when there is something to tell\."/)
    expect(off).toMatch(/data-week-email="off"><div[^>]*><label[^>]*>.*?<input type="checkbox" role="switch" class="peer sr-only"\/>/)
    expect(render(<WinsView data={seen()} />, { boot: withEmail(true), path: rules })).toMatch(/data-week-email="on"><div[^>]*><label[^>]*>.*?<input type="checkbox" role="switch" class="peer sr-only" checked=""\/>/)
    // An older answer does not say: nothing to switch. Someone outside the team list collects nothing to be told.
    expect(render(<WinsView data={seen()} />, { boot: withEmail(undefined), path: rules })).not.toContain('data-week-email')
    expect(render(<WinsView data={seen({ me: null })} />, { boot: withEmail(false), path: rules })).not.toContain('data-week-email')
  })

  it('celebrates the best day yet with confetti and a colleague’s thank-you quietly, without a points chip', () => {
    const cheers = (main: Cheers['main'], extra: Partial<Cheers> = {}): Cheers => ({ main, also: [], points: 28, streak: 0, of: 4, done: 3, ...extra })
    const best = render(<CheerView cheers={cheers({ kind: 'best', big: true })} rules={seen().rules} onClose={() => {}} />)
    expect(best).toContain('data-cheer="best"')
    expect(text(best)).toContain('Your best day yet!')
    expect(text(best)).toContain('Today beats every day of the last five weeks.')
    expect(best).toContain('data-confetti=""')
    const thanks = render(<CheerView cheers={cheers({ kind: 'thanks', big: false }, { points: 0 })} rules={seen().rules} onClose={() => {}} />)
    expect(thanks).toContain('data-cheer="thanks"')
    expect(text(thanks)).toContain('A colleague thanked you')
    expect(text(thanks)).toContain('Read it on the Achievements page.')
    expect(thanks).not.toContain('data-confetti')
    expect(text(thanks)).not.toContain('+0')
    expect(thanks).toContain('lucide-heart')
  })
})

describe('a celebration', () => {
  const cheers = (main: Cheers['main'], extra: Partial<Cheers> = {}): Cheers => ({ main, also: [], points: 28, streak: 3, of: 4, done: 3, ...extra })
  const rules = seen().rules

  it('says the daily goal is reached, with the points, the streak and confetti', () => {
    const html = render(<CheerView cheers={cheers({ kind: 'goal', big: true })} rules={rules} onClose={() => {}} />)
    const words = text(html)
    expect(html).toContain('data-cheer="goal"')
    expect(html).toContain('time-cheer')
    expect(words).toContain('Daily goal reached!')
    expect(words).toContain('Everything you finish after it still earns points.')
    expect(words).toContain('+28 points')
    expect(words).toContain('3 days in a row')
    expect(html).toContain('href="/time/wins"')
    expect(html).toContain('aria-label="Close"')
    expect((html.match(/class="time-confetti"/g) ?? []).length).toBe(44)
    expect(html).toContain('data-confetti=""')
    // The shower is decoration, and never in the way of a press.
    expect(html).toMatch(/aria-hidden="true" data-confetti="" class="pointer-events-none/)
  })

  it('names a new badge with its medal, and how many more arrived', () => {
    const html = render(<CheerView cheers={cheers({ kind: 'badge', badge: 'streak_3', more: 2, big: true })} rules={rules} onClose={() => {}} />)
    const words = text(html)
    expect(words).toContain('New badge: On a roll')
    expect(words).toContain('and 2 more badges')
    expect(html).toContain('data-earned="true"')
  })

  it('names what else came with the moment, two at most', () => {
    const html = render(<CheerView cheers={cheers({ kind: 'badge', badge: 'on_time', big: true }, { also: ['lead', 'sweep', 'goal'] })} rules={rules} onClose={() => {}} />)
    const also = html.slice(html.indexOf('data-cheer-also'), html.indexOf('</ul>'))
    expect((also.match(/<li /g) ?? []).length).toBe(2)
    expect(text(also)).toContain('You lead the week!')
    expect(text(also)).toContain('Clean sweep!')
    expect(text(also)).not.toContain('Daily goal reached!')
    expect(render(<CheerView cheers={cheers({ kind: 'goal', big: true })} rules={rules} onClose={() => {}} />)).not.toContain('data-cheer-also')
  })

  it('names the lead with how many it is among, and a clean sweep', () => {
    const lead = text(render(<CheerView cheers={cheers({ kind: 'lead', big: true })} rules={rules} onClose={() => {}} />))
    expect(lead).toContain('You lead the week!')
    expect(lead).toContain('First place of 4. Keep it up.')
    expect(text(render(<CheerView cheers={cheers({ kind: 'sweep', big: true })} rules={rules} onClose={() => {}} />))).toContain('Clean sweep!')
  })

  it('keeps the smaller moments to a card without confetti, and the streak chip to a real streak', () => {
    const html = render(<CheerView cheers={cheers({ kind: 'important', big: false }, { streak: 1 })} rules={rules} onClose={() => {}} />)
    expect(text(html)).toContain('Important task done')
    expect(html).not.toContain('time-confetti')
    expect(text(html)).not.toContain('in a row')
    expect(text(render(<CheerView cheers={cheers({ kind: 'planned', big: false })} rules={rules} onClose={() => {}} />))).toContain('Your day is well planned')
  })

  it('shows only the points for a plain task, as decoration', () => {
    const html = render(<CheerView cheers={cheers(null, { points: 12 })} rules={rules} onClose={() => {}} />)
    expect(html).toContain('data-cheer="points"')
    expect(text(html)).toContain('+12 points')
    expect(html).toContain('time-float-up')
    expect(html).not.toContain('time-confetti')
    expect(html).not.toContain('time-cheer')
  })

  it('lets my character cheer on the card, holding what was earned, and come up for the big moments', () => {
    const big = render(<CheerView cheers={cheers({ kind: 'badge', badge: 'on_time', big: true }, { also: ['lead'] })} rules={rules} buddy={{ kind: 'miu', gear: null }} onClose={() => {}} />)
    expect(big).toMatch(/data-cheer-buddy="miu"[^>]*><svg[^>]*width="68" height="68"[^>]*data-kind="miu" data-mood="party" data-crown="true"/)
    // The medal is in its hand, small; the cameo comes up from the foot of the screen.
    expect(big).toMatch(/absolute -bottom-1 -right-2"><span aria-hidden="true" data-earned="true" class="time-medal shrink-0 h-9 w-9"/)
    expect(big).toMatch(/aria-hidden="true" data-cameo="miu" class="pointer-events-none fixed bottom-0[^"]*"><svg[^>]*width="148" height="148"[^>]*class="time-buddy shrink-0 time-buddy-peek"/)

    const small = render(<CheerView cheers={cheers({ kind: 'important', big: false })} rules={rules} buddy={{ kind: 'pip', gear: null }} onClose={() => {}} />)
    expect(small).toMatch(/data-kind="pip" data-mood="proud" class/)
    expect(small).not.toContain('data-cameo')
    expect(small).not.toContain('data-crown')
    // Someone who leads the week keeps the crown on in every celebration, in place of a hat.
    const leading = render(<CheerView cheers={cheers({ kind: 'sweep', big: true })} rules={rules} buddy={{ kind: 'pip', gear: 'cap' }} leader onClose={() => {}} />)
    expect(leading).toMatch(/data-cheer-buddy="pip"[^>]*><svg[^>]*data-kind="pip" data-mood="party" data-crown="true" class/)
    expect(leading).toMatch(/data-cameo="pip"[^>]*><svg[^>]*data-crown="true" class/)

    // Without a character the card is as it was; a plain task's points bring no character.
    const none = render(<CheerView cheers={cheers({ kind: 'goal', big: true })} rules={rules} onClose={() => {}} />)
    expect(none).not.toContain('time-buddy')
    expect(none).toContain('class="time-medal shrink-0 h-12 w-12"')
    expect(render(<CheerView cheers={cheers(null, { points: 12 })} rules={rules} buddy={{ kind: 'hexi', gear: null }} onClose={() => {}} />)).not.toContain('time-buddy')
  })

  it('names a new level with its title and what it unlocked, my character already wearing it', () => {
    const html = render(<CheerView cheers={cheers({ kind: 'level', big: true, level: 5, title: 'pro', gear: ['shades'] })} rules={rules} buddy={{ kind: 'pip', gear: 'shades' }} onClose={() => {}} />)
    const words = text(html)
    expect(html).toContain('data-cheer="level"')
    expect(words).toContain('Level 5: Pro!')
    expect(words).toContain('New for your buddy: Shades.')
    expect(words).toContain('+28 points')
    expect(html).toMatch(/data-cheer-buddy="pip"[^>]*><svg[^>]*data-kind="pip" data-mood="party" data-gear="shades"/)
    expect(html).toMatch(/data-cameo="pip"[^>]*><svg[^>]*data-gear="shades"/)
    expect(html).toContain('data-confetti=""')
    // A level that unlocked nothing says what a level is for; two outfits at once are both named.
    expect(text(render(<CheerView cheers={cheers({ kind: 'level', big: true, level: 4, title: 'regular', gear: [] })} rules={rules} onClose={() => {}} />)))
      .toContain('Every task you finish takes you further.')
    expect(text(render(<CheerView cheers={cheers({ kind: 'level', big: true, level: 3, title: 'regular', gear: ['bowtie', 'cap'] })} rules={rules} onClose={() => {}} />)))
      .toContain('New for your buddy: Bow tie, Cap.')
    // A title the bundles do not know yet is shown as it is.
    expect(text(render(<CheerView cheers={cheers({ kind: 'level', big: true, level: 21, title: 'time_lord', gear: [] })} rules={rules} onClose={() => {}} />))).toContain('Level 21: time lord!')
  })

  it('celebrates the team reaching last week’s whole, without a points chip for someone whose own did not move', () => {
    const html = render(<CheerView cheers={cheers({ kind: 'team', big: true }, { points: 0, team: 520, streak: 0 })} rules={rules} onClose={() => {}} />)
    const words = text(html)
    expect(html).toContain('data-cheer="team"')
    expect(words).toContain('Team goal reached!')
    expect(words).toContain('Together you passed last week’s 520 points.')
    expect(words).not.toContain('+0')
    expect(html).not.toContain('time-gold-fill"><svg')
    expect(html).toContain('data-confetti=""')
    // With points of my own it is named beside the moment that brought them.
    const also = render(<CheerView cheers={cheers({ kind: 'goal', big: true }, { also: ['team'], team: 520 })} rules={rules} onClose={() => {}} />)
    expect(text(also.slice(also.indexOf('data-cheer-also'), also.indexOf('</ul>')))).toContain('Team goal reached!')
    expect(text(also)).toContain('+28 points')
  })

  it('starts quiet: the first answer of a session is only the starting line, with a status line ready for what comes', () => {
    const html = render(<Celebration />, { data: seen() })
    expect(html).toBe('<p role="status" class="sr-only"></p>')
  })
})
