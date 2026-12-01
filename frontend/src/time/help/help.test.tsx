import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { TimeContext } from '../TimeProvider'
import type { Bootstrap, Person } from '../lib/types'
import { AREAS } from '../shell/nav'
import { HelpPage } from './HelpPage'
import {
  EVERYWHERE, HANDS, HELP_TABS, IN_FIELDS, ON_CALENDAR, START_IDS, TIPS, TOPICS, askLink, askable, emphasis, guideColumns, helpTab, keysFor, nextStep, openTopic, progressOf,
  readTried, searchTopics, startSteps, stepKeys, tipsFor, topicLink, topicsFor, withTried, type StartFacts,
} from './helpLogic'
import { english } from './words'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: string | Record<string, unknown>, vars?: Record<string, unknown>) => {
      const text = typeof fallback === 'string' ? fallback : key
      return text.replace(/\{\{(\w+)\}\}/g, (_, name) => String((vars ?? {})[name] ?? ''))
    },
    i18n: { language: 'en' },
  }),
}))
vi.mock('../../lib/api', () => ({ api: {} }))

const manager = { manager: true, aiReady: true, recognition: true }
const staff = { manager: false, aiReady: true, recognition: true }
const nothing: StartFacts = { types: 0, tasks: 0, people: 1, withSkills: 0, work: 0, tried: [] }

describe('Help & guide: its rules', () => {
  it('reads its section from the address', () => {
    expect(HELP_TABS.map(tab => helpTab(tab))).toEqual(['start', 'how', 'smart', 'keys'])
    expect(helpTab(null)).toBe('start')
    expect(helpTab('brands')).toBe('start')
  })

  it('shows a staff member the guides they can follow, and Achievements only where recognition is on', () => {
    // Every guide but the one to brands, which is shown only where the organisation runs several.
    expect(topicsFor(manager)).toHaveLength(TOPICS.length - 1)
    expect(topicsFor(manager).map(topic => topic.id)).not.toContain('brands')
    expect(topicsFor({ ...manager, brands: true })).toHaveLength(TOPICS.length)
    expect(topicsFor({ ...staff, brands: true }).map(topic => topic.id)).not.toContain('brands')
    const mine = topicsFor(staff).map(topic => topic.id)
    expect(mine).not.toContain('teach')
    expect(mine).not.toContain('types')
    expect(mine).not.toContain('team')
    expect(mine).not.toContain('settings')
    expect(mine).toContain('assistant')
    expect(mine).toContain('wins')
    expect(topicsFor({ manager: true, recognition: false }).map(topic => topic.id)).not.toContain('wins')
    // Every guide belongs to an area and leads to a page of the planner that exists.
    const pages = AREAS.map(area => area.to)
    for (const topic of TOPICS) {
      expect(pages, topic.id).toContain(topic.to.split('?')[0])
      expect(topic.steps, topic.id).toBeGreaterThanOrEqual(3)
      expect(topic.steps, topic.id).toBeLessThanOrEqual(5)
    }
    expect(stepKeys({ id: 'week', steps: 3 })).toEqual(['topic.week.s1', 'topic.week.s2', 'topic.week.s3'])
  })

  it('finds guides by every word typed, whatever its case or accents', () => {
    const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
    const text: Record<string, string> = { a: 'Déplacer une tâche *Annuler*', b: 'Planifier la semaine', c: 'Faire glisser une tâche sur la semaine' }
    const find = (query: string) => searchTopics(list, topic => text[topic.id], query).map(topic => topic.id)
    expect(find('')).toEqual(['a', 'b', 'c'])
    expect(find('  ')).toEqual(['a', 'b', 'c'])
    expect(find('TACHE')).toEqual(['a', 'c'])
    expect(find('deplacer')).toEqual(['a'])
    expect(find('semaine tâche')).toEqual(['c'])
    // A name marked to stand out is found as it is read, without its marks.
    expect(find('annuler')).toEqual(['a'])
    expect(find('budget')).toEqual([])
    // The English guides themselves: "drag" finds moving a task by hand first.
    const words = (id: string, steps: number) => [english(`topic.${id}.title`), english(`topic.${id}.keys`), ...stepKeys({ id, steps }).map(english)].join(' ')
    expect(searchTopics(TOPICS, topic => words(topic.id, topic.steps), 'resize')[0].id).toBe('calendar')
    expect(searchTopics(TOPICS, topic => words(topic.id, topic.steps), 'voice').map(topic => topic.id)).toEqual(['capture'])
  })

  it('lays the areas out in two columns that read in order, and one when a search leaves one', () => {
    expect(guideColumns(['day', 'plan', 'tasks', 'ai', 'team'])).toEqual([['day', 'plan', 'tasks'], ['ai', 'team']])
    expect(guideColumns(['team', 'day'])).toEqual([['day'], ['team']])
    expect(guideColumns(['ai'])).toEqual([['ai']])
    expect(guideColumns([])).toEqual([])
  })

  it('opens one guide, and only one the person is shown', () => {
    expect(openTopic('week', [{ id: 'day' }, { id: 'week' }])).toBe('week')
    expect(openTopic('teach', [{ id: 'day' }])).toBeNull()
    expect(openTopic(null, [{ id: 'day' }])).toBeNull()
  })

  it('hands a question to the assistant through its address', () => {
    expect(askLink(' Who is free on Friday? ')).toBe('/time/assistant?q=Who%20is%20free%20on%20Friday%3F')
    expect(askable('pl', true)).toBe(false)
    expect(askable('plan', true)).toBe(true)
    expect(askable('plan my week', false)).toBe(false)
    const assistant = TOPICS.find(topic => topic.id === 'assistant')!
    expect(topicLink(assistant, 'What first?', true)).toBe('/time/assistant?q=What%20first%3F')
    // Without the AI the guide still opens its page.
    expect(topicLink(assistant, 'What first?', false)).toBe('/time/assistant')
    expect(topicLink(TOPICS.find(topic => topic.id === 'week')!, '', true)).toBe('/time/plan?view=week')
  })

  it('cuts a sentence where a button’s name stands out', () => {
    expect(emphasis('Press *New task* in the top bar.')).toEqual([{ text: 'Press ', strong: false }, { text: 'New task', strong: true }, { text: ' in the top bar.', strong: false }])
    expect(emphasis('*Take* makes it yours')).toEqual([{ text: 'Take', strong: true }, { text: ' makes it yours', strong: false }])
    expect(emphasis('Settings → *Who plans*')).toEqual([{ text: 'Settings → ', strong: false }, { text: 'Who plans', strong: true }])
    expect(emphasis('No names here')).toEqual([{ text: 'No names here', strong: false }])
    expect(emphasis('A lone * stays')).toEqual([{ text: 'A lone * stays', strong: false }])
  })

  it('ticks a manager’s set-up by what the planner holds, and the rest once opened from here', () => {
    const fresh = startSteps(manager, nothing)
    expect(fresh.map(step => step.id)).toEqual(['types', 'tasks', 'team', 'skills', 'teach', 'first', 'ai_plan'])
    expect(fresh.every(step => !step.done)).toBe(true)
    expect(fresh.filter(step => !step.known).map(step => step.id)).toEqual(['teach', 'ai_plan'])
    expect(progressOf(fresh)).toEqual({ done: 0, total: 7, pct: 0 })
    expect(nextStep(fresh)).toBe('types')

    const under = startSteps(manager, { types: 4, tasks: 9, people: 5, withSkills: 0, work: 0, tried: ['teach'] })
    expect(under.filter(step => step.done).map(step => step.id)).toEqual(['types', 'tasks', 'team', 'teach'])
    expect(nextStep(under)).toBe('skills')
    expect(progressOf(under)).toEqual({ done: 4, total: 7, pct: 57 })
    // Opening a step the planner can see for itself ticks nothing.
    expect(startSteps(manager, { ...nothing, tried: ['types'] }).find(step => step.id === 'types')!.done).toBe(false)
    // A team of one is not a team yet.
    expect(startSteps(manager, { ...nothing, people: 1 }).find(step => step.id === 'team')!.done).toBe(false)

    const done = startSteps(manager, { types: 1, tasks: 1, people: 2, withSkills: 1, work: 3, tried: ['teach', 'ai_plan'] })
    expect(progressOf(done)).toEqual({ done: 7, total: 7, pct: 100 })
    expect(nextStep(done)).toBeNull()
    // Without the AI its step is not offered, and the count follows.
    expect(startSteps({ ...manager, aiReady: false }, nothing).map(step => step.id)).not.toContain('ai_plan')
  })

  it('gives a staff member things to try, without what their organisation does not have', () => {
    const mine = startSteps(staff, nothing)
    expect(mine.map(step => step.id)).toEqual(['my_day', 'tick', 'clock', 'ai_me', 'ask', 'thanks'])
    expect(mine.every(step => !step.known)).toBe(true)
    expect(startSteps({ manager: false, aiReady: false, recognition: false }, nothing).map(step => step.id)).toEqual(['my_day', 'tick', 'clock'])
    expect(progressOf(startSteps(staff, { ...nothing, tried: ['tick', 'clock'] }))).toEqual({ done: 2, total: 6, pct: 33 })
    // Every step either kind of reader can have has its words.
    const all = new Set([...startSteps(manager, nothing), ...mine].map(step => step.id))
    expect([...all].sort()).toEqual([...START_IDS].sort())
    for (const id of START_IDS) {
      expect(english(`start.step.${id}.title`), id).not.toBe(`start.step.${id}.title`)
      expect(english(`start.step.${id}.line`), id).not.toBe(`start.step.${id}.line`)
    }
  })

  it('remembers on the device only steps that exist, once each', () => {
    expect(withTried([], 'tick')).toEqual(['tick'])
    expect(withTried(['tick'], 'tick')).toEqual(['tick'])
    expect(readTried('["clock","nonsense","tick",7]')).toEqual(['tick', 'clock'])
    expect(readTried('{"tick":true}')).toEqual([])
    expect(readTried('not json')).toEqual([])
    expect(readTried(null)).toEqual([])
  })

  it('offers the habits a person can act on, tomorrow’s on tomorrow', () => {
    const mine = tipsFor(staff, '2026-12-31')
    expect(mine.map(tip => tip.id)).toEqual(['length', 'tomorrow', 'clock', 'pool', 'ai_first', 'friday', 'thanks'])
    expect(mine.find(tip => tip.id === 'tomorrow')!.to).toBe('/time/plan?date=2027-01-01')
    expect(tipsFor(manager, '2026-12-01')).toHaveLength(TIPS.length)
    expect(tipsFor({ manager: true, recognition: false }, '2026-12-01').map(tip => tip.id)).not.toContain('thanks')
    for (const tip of TIPS) expect(AREAS.map(area => area.key), tip.id).toContain(tip.area)
  })

  it('prints the keys this computer has', () => {
    const find = EVERYWHERE.find(row => row.id === 'find')!
    expect(keysFor(find, true)).toEqual([['⌘', 'K'], ['/']])
    expect(keysFor(find, false)).toEqual([['Ctrl', 'K'], ['/']])
    // The keys the shell listens for (TimeShell's onShortcuts) and the calendar's own.
    expect(EVERYWHERE.map(row => row.id)).toEqual(['find', 'new', 'capture', 'plan', 'backlog', 'sheet'])
    expect(keysFor(ON_CALENDAR[1], false)).toEqual([['Alt', 'Shift', '↑'], ['Alt', 'Shift', '↓']])
    expect(IN_FIELDS.find(row => row.id === 'type_time')!.keys).toEqual([])
    expect(HANDS).toContain('draw')
  })

  it('reads an English word from the bundle, and says the key when there is none', () => {
    expect(english('title')).toBe('Help & guide')
    expect(english('topic.add.s1')).toContain('*{{new_task}}*')
    expect(english('topic.nothing.s9')).toBe('topic.nothing.s9')
    expect(english('topic')).toBe('topic')
  })
})

function bootOf(isManager: boolean, over: Partial<Bootstrap> = {}): Bootstrap {
  return {
    name: 'HexaTech Time Planner',
    organization: { id: 7, name: 'Card Works', industry: 'services' },
    accent: null,
    venue: { timezone: 'Europe/Riga', today: '2026-12-01' },
    features: { time_management: true, voice: false },
    ai: { status: 'ok', percent: 10, ready: true, state: 'ready' },
    staff: {
      id: 9, key: 'u9', name: 'Boris Ozols', role: isManager ? 'manager' : 'staff',
      can: { plan_team: isManager, edit_people: isManager, team_buckets: isManager, manage_settings: isManager, manage_templates: isManager },
    },
    settings: {
      window: { start: '09:00', end: '18:00' }, minutes_per_day: 480, days_per_week: 5,
      groups: [{ name: 'Production', icon: null, color: '#0ea5e9' }],
      channels: [],
    },
    counts: { today_open: 0, overdue: 0, pool: 0 },
    ...over,
  }
}

const person = (key: string, skills: string[] | null): Person => ({
  key, user_id: 1, staff_id: 1, name: key, role: 'staff', department: null, manager: false, avatar_url: null, has_account: true,
  profile: { skills, knowledge: '', work_start: null, work_end: null, work_days: null, break_minutes: 0 }, prefers: { groups: [], tasks: [] },
  experience: { done: 0, on_time: 0, groups: {} }, today: null,
})

function render(at: string, isManager: boolean, over: Partial<Bootstrap> = {}, people: Person[] = [person('a', null), person('b', null)]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  qc.setQueryData(['time', 'people'], { people, knowledge_max: 1000 })
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[at]}>
        <TimeContext.Provider value={{ data: bootOf(isManager, over), isLoading: false, isError: false, error: null, refetch: () => {} }}>
          <Routes><Route path="/time/help" element={<HelpPage />} /></Routes>
        </TimeContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('Help & guide: the page', () => {
  it('opens on a manager’s set-up, ticked by what the planner holds, with the next step marked', () => {
    const html = render('/time/help', true)
    expect(html).toMatch(/<h1[^>]*>Help &amp; guide<\/h1>/)
    // One box searches the guides and hands a question to the AI.
    expect(html).toMatch(/data-help-search=""[^>]*>.*placeholder="What do you want to do\?".*<button type="submit"[^>]*disabled=""[^>]*>.*Ask the AI/)
    expect(html).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*data-section="start"/)
    expect(html.match(/role="tab"/g)).toHaveLength(4)
    expect(html).toContain('Set up the planner')
    // Types and a team of two are there; tasks are the next thing to add.
    expect(html).toContain('data-start-progress="2/7"')
    expect(html).toMatch(/data-start-step="types" data-done=""/)
    expect(html).toMatch(/data-start-step="team" data-done=""/)
    expect(html).toMatch(/data-start-step="tasks" class="[^"]*border-a-accent\/60/)
    expect(html).toMatch(/Add the tasks of each type.*?Next/)
    expect(html).toMatch(/href="\/time\/settings\?tab=tasks"/)
    expect(html).toMatch(/data-start-step="teach".*?href="\/time\/coach\?tab=knowledge"/)
    expect(html).not.toContain('data-start-all-done')
  })

  it('gives a staff member their own first steps, and no AI where it cannot be asked', () => {
    const html = render('/time/help', false)
    expect(html).toContain('Your first steps')
    expect(html).toContain('data-start-progress="0/6"')
    expect(html).toContain('Start the clock')
    expect(html).not.toContain('Add your task types')
    const quiet = render('/time/help', false, { ai: { status: 'ok', percent: 0, ready: false, state: 'not_configured' } })
    expect(quiet).toContain('data-start-progress="0/4"')
    expect(quiet).not.toContain('Ask the AI')
    expect(quiet).not.toContain('data-start-step="ask"')
  })

  it('lists the guides by area, a manager’s among them only for a manager', () => {
    const html = render('/time/help?tab=how', true)
    expect(html.match(/data-help-topic="/g)).toHaveLength(TOPICS.length - 1)
    expect(html).not.toContain('data-help-topic="brands"')
    // An organisation with several brands gets the guide to them, quoting the switcher's and the section's own names.
    const brands = [{ id: 1, name: 'Card Works', is_default: true, color: null, logo: null }, { id: 2, name: 'Card Academy', is_default: false, color: null, logo: null }]
    const several = render('/time/help?tab=how&topic=brands', true, { brands, all_brands: true, brand_id: null })
    expect(several).toMatch(/data-help-topic="brands" data-open=""/)
    expect(several).toMatch(/<strong[^>]*>All brands<\/strong><span> shows everything/)
    expect(several).toContain('href="/time/settings?tab=brands"')
    expect(render('/time/help?tab=how&topic=brands', false, { brands, all_brands: true, brand_id: null })).not.toContain('data-help-topic="brands"')
    expect(html.match(/data-help-area="/g)).toHaveLength(5)
    expect(html).toMatch(/My day.*The Planner.*Tasks.*The AI.*Team and results/)
    expect(html).toMatch(/data-help-topic="teach".*?For managers/)
    expect(html).not.toContain('data-open')
    const mine = render('/time/help?tab=how', false)
    expect(mine.match(/data-help-topic="/g)).toHaveLength(topicsFor(staff).length)
    expect(mine).not.toContain('data-help-topic="teach"')
    expect(mine).not.toContain('For managers')
    // Recognition switched off: no guide to Achievements.
    expect(render('/time/help?tab=how', true, { settings: { ...bootOf(true).settings, recognition: 'off' } })).not.toContain('data-help-topic="wins"')
  })

  it('opens one guide with its steps in the screen’s own words, and a way to try it', () => {
    const html = render('/time/help?tab=how&topic=add', true)
    expect(html.match(/data-open=""/g)).toHaveLength(1)
    expect(html).toMatch(/data-help-topic="add" data-open=""><button type="button" aria-expanded="true"/)
    // The button's name is the bundle's own, drawn strong.
    expect(html).toMatch(/Press an empty hour: <\/span><strong[^>]*>New task<\/strong><span> opens for that day, hour and person\./)
    expect(html).toMatch(/<strong[^>]*>Add &amp; next<\/strong>/)
    expect(html).toMatch(/data-help-try=""[^>]*href="\/time\/plan"|href="\/time\/plan" data-help-try=""/)
    expect(html).not.toMatch(/\{\{|\*[A-Z]/)
    // The assistant's guide asks its own question.
    const ask = render('/time/help?tab=how&topic=assistant', true)
    expect(ask).toMatch(/href="\/time\/assistant\?q=What%20should%20I%20do%20first%20today%3F"/)
    expect(ask).toContain('“What should I do first today?”')
    // A staff member cannot open a manager's guide by its address.
    expect(render('/time/help?tab=how&topic=teach', false)).not.toContain('data-open')
  })

  it('searches the guides from the address, opens a single match, and offers the AI when nothing matches', () => {
    const html = render('/time/help?tab=how&find=voice', true)
    expect(html.match(/data-help-topic="/g)).toHaveLength(1)
    expect(html).toMatch(/data-help-topic="capture" data-open=""/)
    expect(html).toMatch(/value="voice"/)
    // The count of matches stands on the section's tab, and the question may go to the AI.
    expect(html).toMatch(/data-section="how"[^>]*>.*?How to<\/span><span[^>]*>1<\/span>/)
    expect(html).toMatch(/<button type="submit"[^>]*>.*?Ask the AI/)
    expect(html).not.toMatch(/<button type="submit"[^>]*disabled=""/)
    const none = render('/time/help?tab=how&find=payroll%20export', true)
    expect(none).toMatch(/data-help-none="".*No guide matches “payroll export”\..*href="\/time\/assistant\?q=payroll%20export"/)
    expect(none).not.toContain('data-help-topic')
  })

  it('shows the habits with the page each sends to, and the keys and gestures', () => {
    const smart = render('/time/help?tab=smart', true)
    expect(smart.match(/data-help-tip="/g)).toHaveLength(TIPS.length)
    expect(smart).toMatch(/data-help-tip="tomorrow".*?href="\/time\/plan\?date=2026-12-02".*?Open Planner/)
    expect(smart).toMatch(/data-help-tip="friday".*?Open Insights/)
    expect(render('/time/help?tab=smart', false)).not.toContain('data-help-tip="teach"')

    const keys = render('/time/help?tab=keys', true)
    expect(keys).toMatch(/Everywhere.*On the calendar/)
    expect(keys).toMatch(/data-help-key="new"[^>]*>.*?New task.*?<kbd[^>]*>N<\/kbd>/)
    expect(keys).toMatch(/data-help-key="find".*?<kbd[^>]*>Ctrl<\/kbd><kbd[^>]*>K<\/kbd>.*?or.*?<kbd[^>]*>\/<\/kbd>/)
    expect(keys).toMatch(/data-help-key="length".*?<kbd[^>]*>Alt<\/kbd><kbd[^>]*>Shift<\/kbd>/)
    expect(keys.match(/data-help-hand="/g)).toHaveLength(HANDS.length)
    expect(keys).toContain('Draw over the hours to add a task of that length')
  })
})
