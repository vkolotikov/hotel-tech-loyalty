import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  ArrowRight, BadgeCheck, BarChart3, BookOpen, Bot, CalendarClock, CalendarPlus, CalendarRange, CheckCircle2, ChevronDown, Compass, GraduationCap, Hand, Heart, Home,
  Hourglass, Inbox, Keyboard, Layers, Lightbulb, LifeBuoy, ListChecks, Mic, MousePointerClick, Move, Repeat, Rocket, Settings2, Sparkles, Sunrise, Timer, Trophy,
  Users, Wand2, type LucideIcon,
} from 'lucide-react'
import { useBoot } from '../TimeProvider'
import { usePeople } from '../lib/queries'
import { AiButton } from '../ui/AiButton'
import { Card } from '../ui/Card'
import { DoneMark } from '../ui/DoneMark'
import { Page } from '../ui/Page'
import { Pill } from '../ui/Pill'
import { SectionNav, type Section } from '../ui/SectionNav'
import { SearchInput } from '../ui/inputs'
import { TONE_CHIP, type Tone } from '../ui/tones'
import {
  EVERYWHERE, HANDS, IN_FIELDS, ON_CALENDAR, askLink, askable, emphasis, guideColumns, helpTab, keysFor, nextStep, openTopic, progressOf, readTried, searchTopics,
  startSteps, stepKeys, tipsFor, topicLink, topicsFor, withTried, type GuideArea, type HelpTab, type KeyRow, type Reader, type StartStep, type Tip, type Topic,
} from './helpLogic'
import { english } from './words'

const PREFIX = 'time-help'
const PANEL = 'time-help-panel'
/** The steps opened from this page, kept on the device (a convenience: nothing on the server depends on it). */
const TRIED_KEY = 'time:help-tried'

const AREA_LOOK: Record<GuideArea, { icon: LucideIcon; tone: Tone }> = {
  day: { icon: Home, tone: 'accent' },
  plan: { icon: CalendarRange, tone: 'progress' },
  tasks: { icon: ListChecks, tone: 'pending' },
  ai: { icon: Sparkles, tone: 'ai' },
  team: { icon: Users, tone: 'success' },
}

const TOPIC_ICONS: Record<string, LucideIcon> = {
  day: Home, calendar: Move, add: MousePointerClick, week: CalendarRange, task_form: ListChecks, repeat: Repeat, pool: Inbox, types: Layers,
  ai_day: Wand2, ai_week: CalendarClock, capture: Mic, assistant: Bot, coach: GraduationCap, teach: BookOpen, team: Users, insights: BarChart3, wins: Trophy,
  settings: Settings2, brands: Layers,
}

const STEP_ICONS: Record<string, LucideIcon> = {
  types: Layers, tasks: ListChecks, team: Users, skills: BadgeCheck, teach: BookOpen, first: CalendarPlus, ai_plan: Wand2,
  my_day: Home, tick: CheckCircle2, clock: Timer, ai_me: Wand2, ask: Bot, thanks: Heart,
}

const TIP_LOOK: Record<string, { icon: LucideIcon; tone: Tone }> = {
  length: { icon: Hourglass, tone: 'progress' }, tomorrow: { icon: Sunrise, tone: 'gold' }, clock: { icon: Timer, tone: 'accent' },
  pool: { icon: Inbox, tone: 'pending' }, ai_first: { icon: Wand2, tone: 'ai' }, friday: { icon: BarChart3, tone: 'success' },
  teach: { icon: BookOpen, tone: 'ai' }, thanks: { icon: Heart, tone: 'danger' },
}

const HAND_ICONS: Record<string, LucideIcon> = {
  drag: Move, edge: ChevronDown, press: MousePointerClick, draw: CalendarPlus, chip: Inbox, tick: CheckCircle2, finger: Hand,
}

const BUTTON = 'inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-a-border bg-a-surface px-3 text-sm font-semibold text-a-text transition-colors hover:bg-a-surface-2 focus-visible:outline-2 focus-visible:outline-a-accent'

function loadTried(): string[] {
  if (typeof window === 'undefined') return []
  try { return readTried(window.localStorage.getItem(TRIED_KEY)) } catch { return [] }
}

/** A sentence with the UI's own names drawn strong (they are marked `*…*` in the bundles). */
function Sentence({ text }: { text: string }) {
  return <>{emphasis(text).map((part, i) => (part.strong ? <strong key={i} className="font-semibold text-a-text">{part.text}</strong> : <span key={i}>{part.text}</span>))}</>
}

/**
 * Help & guide (owner 2026-12-01: "well designed interactive easy to use help section, where users can understand more
 * about and how effectively use time planner"). One box searches the guides and hands a question to the assistant; four
 * sections, kept in `?tab=`: the first steps with what is already done, the guides step by step (one open at a time,
 * `?topic=`, found by `?find=`), the habits that make the planner pay off, and the keys and gestures. A manager and a
 * staff member are shown what each can do. Every decision is helpLogic's; the words are `time.help.…`, with the
 * names of buttons and tabs taken from the bundles that name them, so a guide always says what the screen says.
 */
export function HelpPage() {
  const { t } = useTranslation()
  const boot = useBoot()
  const navigate = useNavigate()
  const [search, setSearch] = useSearchParams()
  const people = usePeople().data?.people ?? []
  const [tried, setTried] = useState<string[]>(loadTried)

  const tab = helpTab(search.get('tab'))
  const query = search.get('find') ?? ''
  const reader: Reader = { manager: boot.staff.can.manage_settings, aiReady: boot.ai.ready, recognition: boot.settings.recognition !== 'off', brands: (boot.brands?.length ?? 0) > 1 }

  // The screen's own names, for the guides to quote: a guide says "New task" as the button does, in every language.
  const names = {
    my_day: t('time.nav.today', 'My day'), planner: t('time.nav.plan', 'Planner'), backlog: t('time.nav.backlog', 'Backlog & pool'),
    assistant: t('time.nav.assistant', 'AI assistant'), coach: t('time.nav.coach', 'AI coach'), team: t('time.nav.team', 'Team & skills'),
    insights: t('time.nav.insights', 'Insights'), wins: t('time.nav.wins', 'Achievements'), settings: t('time.nav.settings', 'Settings'),
    new_task: t('time.shell.new_task', 'New task'), add_ai: t('time.shell.capture', 'Add with AI'),
    quick: t('time.today.quick', 'Add a task for today'), with_ai: t('time.today.with_ai', 'With AI'), speak: t('time.voice.speak', 'Speak'),
    start: t('time.task.start_clock', 'Start'), finish: t('time.task.finish', 'Finish'), undo: t('time.common.undo', 'Undo'),
    add_next: t('time.task.add_next', 'Add & next'), how_long: t('time.task.length', 'How long'), use_it: t('time.task.use', 'Use it'),
    repeat: t('time.task.repeat', 'Repeat'), template: t('time.task.use_template', 'Use a template'),
    take: t('time.backlog.take', 'Take'), plan_today: t('time.backlog.plan_today', 'Plan for today'), release: t('time.backlog.release', 'Back to the pool'),
    week: t('time.plan.week', 'Week'), plan_me: t('time.today.plan', 'Plan my day with AI'), plan_team: t('time.plan.plan_team_ai', 'Plan the team with AI'),
    plan_week: t('time.plan.week_mine', 'Plan my week'), plan_week_team: t('time.plan.week_team', 'Plan the team’s week'),
    find_tasks: t('time.capture.read', 'Find the tasks'), apply: t('time.assistant.apply', 'Apply'),
    lengths: t('time.coach.tab.durations', 'Task lengths'), strategy: t('time.coach.make', 'Make a strategy'), teach: t('time.coach.tab.knowledge', 'Teach the AI'),
    company: t('time.coach.company.title', 'Company profile'), planner_only: t('time.coach.business', 'For the planner only'), draft: t('time.coach.draft', 'Draft with AI'),
    review: t('time.review.run', 'Review with AI'), thanks: t('time.wins.thanks.say', 'Say thanks'), how_it_works: t('time.wins.tab.rules', 'How it works'),
    types: t('time.settings.tab.types', 'Task types'), tasks: t('time.settings.tab.tasks', 'Tasks'), templates: t('time.settings.tab.templates', 'Templates'),
    day: t('time.settings.tab.day', 'The working day'), who_plans: t('time.settings.tab.planning', 'Who plans'), recognition: t('time.settings.tab.recognition', 'Recognition'),
    all_brands: t('time.shell.brand_all', 'All brands'), brands: t('time.settings.tab.brands', 'Brands'), brand_own: t('time.settings.brands.own', 'Its own'),
  }
  const w = (key: string, vars?: Record<string, unknown>) => t(`time.help.${key}`, english(key), { ...names, ...vars })

  const change = (apply: (p: URLSearchParams) => void) => setSearch(prev => { const p = new URLSearchParams(prev); apply(p); return p }, { replace: true })
  const go = (next: HelpTab) => change(p => { if (next === 'start') p.delete('tab'); else p.set('tab', next) })
  // What is typed is looked for in the guides at once: the page turns to them.
  const find = (text: string) => change(p => {
    if (text === '') p.delete('find'); else { p.set('find', text); p.set('tab', 'how') }
    p.delete('topic')
  })
  const ask = (e: FormEvent) => {
    e.preventDefault()
    if (askable(query, reader.aiReady)) navigate(askLink(query))
  }
  const remember = (id: string) => {
    const next = withTried(tried, id)
    setTried(next)
    try { window.localStorage.setItem(TRIED_KEY, JSON.stringify(next)) } catch { /* not kept: the step is ticked until the page is left */ }
  }

  const topics = topicsFor(reader)
  const textOf = (topic: Topic) => [w(`topic.${topic.id}.title`), w(`topic.${topic.id}.keys`), ...stepKeys(topic).map(key => w(key))].join(' ')
  const found = searchTopics(topics, textOf, query)
  const opened = openTopic(search.get('topic'), found) ?? (query.trim() !== '' && found.length === 1 ? found[0].id : null)

  const steps = startSteps(reader, {
    types: boot.settings.groups.length, tasks: boot.settings.channels.length, people: people.length,
    withSkills: people.filter(p => p.profile.skills !== null).length,
    work: boot.counts.today_open + boot.counts.overdue + boot.counts.pool, tried,
  })

  const sections: Section<HelpTab>[] = [
    { key: 'start', icon: Rocket, tone: 'accent', title: w('tab.start'), caption: w('caption.start') },
    { key: 'how', icon: Compass, tone: 'progress', title: w('tab.how'), caption: w('caption.how'), badge: query.trim() !== '' ? found.length : undefined },
    { key: 'smart', icon: Lightbulb, tone: 'gold', title: w('tab.smart'), caption: w('caption.smart') },
    { key: 'keys', icon: Keyboard, tone: 'neutral', title: w('tab.keys'), caption: w('caption.keys') },
  ]

  return (
    <Page icon={LifeBuoy} title={t('time.help.title', 'Help & guide')} line={t('time.help.line', 'How the planner works, and how to get the most from it.')}>
      <form onSubmit={ask} data-help-search="" className="flex flex-wrap items-center gap-2 rounded-2xl border border-a-border bg-a-surface p-2 shadow-a-sm">
        <SearchInput label={t('time.help.search.placeholder', 'What do you want to do?')} value={query} onChange={find} className="min-w-0 flex-1 basis-full sm:basis-48" />
        {reader.aiReady && (
          <AiButton type="submit" className="ml-auto" disabled={!askable(query, reader.aiReady)} title={t('time.help.search.ask_hint', 'Hands your question to the AI assistant')}>
            <Bot size={15} aria-hidden />{t('time.help.search.ask', 'Ask the AI')}
          </AiButton>
        )}
      </form>

      <SectionNav label={t('time.help.sections', 'Help sections')} idPrefix={PREFIX} panelId={PANEL} sections={sections} value={tab} onChange={go} />

      <div id={PANEL} role="tabpanel" aria-labelledby={`${PREFIX}-${tab}`} className="animate-a-fade" key={tab}>
        {tab === 'start' && <StartTab steps={steps} manager={reader.manager} w={w} onOpen={remember} onSmart={() => go('smart')} />}
        {tab === 'how' && (
          <HowTab found={found} opened={opened} query={query} aiReady={reader.aiReady} manager={reader.manager} w={w}
            onToggle={id => change(p => { if (opened === id) p.delete('topic'); else p.set('topic', id) })} />
        )}
        {tab === 'smart' && <SmartTab tips={tipsFor(reader, boot.venue.today)} names={names} w={w} />}
        {tab === 'keys' && <KeysTab names={names} w={w} />}
      </div>
    </Page>
  )
}

type Words = (key: string, vars?: Record<string, unknown>) => string

/** The first steps: how far along, then each step with its state and the way to it. */
function StartTab({ steps, manager, w, onOpen, onSmart }: { steps: StartStep[]; manager: boolean; w: Words; onOpen: (id: string) => void; onSmart: () => void }) {
  const progress = progressOf(steps)
  const next = nextStep(steps)
  return (
    <Card title={manager ? w('start.title_manager') : w('start.title_staff')} icon={Rocket} tone="accent"
      description={manager ? w('start.line_manager') : w('start.line_staff')}
      action={(
        <div data-start-progress={`${progress.done}/${progress.total}`} className="flex items-center gap-2.5">
          <span aria-hidden className="hidden h-1.5 w-24 overflow-hidden rounded-full bg-a-surface-2 sm:block">
            <span className="block h-full rounded-full bg-a-accent transition-[width]" style={{ width: `${progress.pct}%` }} />
          </span>
          <span className="font-a-mono text-sm font-semibold tabular-nums text-a-text" aria-label={`${w('start.progress_label')}: ${w('start.progress', progress)}`}>{w('start.progress', progress)}</span>
        </div>
      )}>
      <ol className="space-y-2">
        {steps.map(step => {
          const Icon = STEP_ICONS[step.id] ?? Rocket
          const upNext = step.id === next
          return (
            <li key={step.id} data-start-step={step.id} data-done={step.done ? '' : undefined}
              className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-3 py-2.5 transition-colors ${step.done ? 'border-a-st-confirmed/40 bg-a-st-confirmed/8' : upNext ? 'border-a-accent/60 bg-a-accent/8' : 'border-a-border'}`}>
              <DoneMark done={step.done} />
              <span aria-hidden className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${TONE_CHIP[step.done ? 'success' : upNext ? 'accent' : 'neutral']}`}><Icon size={16} /></span>
              <div className="min-w-40 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-a-text">
                  {w(`start.step.${step.id}.title`)}
                  {step.done ? <Pill tone="success">{w('start.done')}</Pill> : upNext ? <Pill tone="accent">{w('start.next')}</Pill> : null}
                </p>
                <p className="text-sm text-a-text-2">{w(`start.step.${step.id}.line`)}</p>
              </div>
              <Link to={step.to} onClick={() => { if (!step.known) onOpen(step.id) }} className={`${BUTTON} ${upNext ? 'border-a-accent! bg-a-accent! text-a-accent-ink! hover:opacity-90' : ''}`}>
                {w('start.open')}<ArrowRight size={14} aria-hidden />
              </Link>
            </li>
          )
        })}
      </ol>
      {next === null && (
        <p data-start-all-done="" className="mt-3 flex flex-wrap items-center gap-3 rounded-xl bg-a-surface-2 px-3 py-2.5 text-sm text-a-text">
          <span className="min-w-40 flex-1">{w('start.all_done')}</span>
          <button type="button" onClick={onSmart} className={BUTTON}><Lightbulb size={14} aria-hidden />{w('tab.smart')}</button>
        </p>
      )}
    </Card>
  )
}

/** The guides, area by area; one open at a time. */
function HowTab({ found, opened, query, aiReady, manager, w, onToggle }: {
  found: Topic[]; opened: string | null; query: string; aiReady: boolean; manager: boolean; w: Words; onToggle: (id: string) => void
}) {
  if (found.length === 0) {
    return (
      <Card>
        <div data-help-none="" className="flex flex-wrap items-center gap-3 py-4">
          <p className="min-w-40 flex-1 text-sm text-a-text-2">{w('how.none', { query: query.trim() })}</p>
          {askable(query, aiReady) && <Link to={askLink(query)} className={`${BUTTON} time-ai-soft border-transparent!`}><Bot size={14} aria-hidden />{w('search.ask')}</Link>}
        </div>
      </Card>
    )
  }
  // Two columns that each keep their own height: a guide that opens pushes down only what is under it.
  const columns = guideColumns(found.map(topic => topic.area))
  return (
    <div className={`grid items-start gap-4 ${columns.length > 1 ? 'lg:grid-cols-2' : ''}`}>
      {columns.map(column => (
        <div key={column.join('-')} className="min-w-0 space-y-4">
          {column.map(area => {
            const look = AREA_LOOK[area]
            const list = found.filter(topic => topic.area === area)
            return (
              <Card key={area} title={w(`area.${area}`)} icon={look.icon} tone={look.tone} hint={list.length} padded={false}>
                <ul data-help-area={area} className="divide-y divide-a-border">
                  {list.map(topic => (
                    <Guide key={topic.id} topic={topic} open={opened === topic.id} tone={look.tone} aiReady={aiReady} manager={manager} w={w} onToggle={() => onToggle(topic.id)} />
                  ))}
                </ul>
              </Card>
            )
          })}
        </div>
      ))}
    </div>
  )
}

function Guide({ topic, open, tone, aiReady, manager, w, onToggle }: { topic: Topic; open: boolean; tone: Tone; aiReady: boolean; manager: boolean; w: Words; onToggle: () => void }) {
  const Icon = TOPIC_ICONS[topic.id] ?? Compass
  const title = w(`topic.${topic.id}.title`)
  const body = `${PREFIX}-topic-${topic.id}`
  const question = topic.ask ? w(`topic.${topic.id}.ask`) : ''
  return (
    <li data-help-topic={topic.id} data-open={open ? '' : undefined}>
      <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={open ? body : undefined}
        className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-a-surface-2/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-a-accent">
        <span aria-hidden className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${TONE_CHIP[tone]}`}><Icon size={16} /></span>
        <span className="min-w-0 flex-1 text-sm font-semibold text-a-text">{title}</span>
        {manager && topic.manager && <Pill>{w('how.manager')}</Pill>}
        <span className="hidden shrink-0 text-xs text-a-text-2 sm:inline">{w('how.steps', { count: topic.steps })}</span>
        <ChevronDown size={16} aria-hidden className={`shrink-0 text-a-text-2 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div id={body} className="space-y-3 px-4 pb-4 pt-1 animate-a-fade">
          <ol className="space-y-2">
            {stepKeys(topic).map((key, i) => (
              <li key={key} className="flex items-start gap-3 text-sm leading-relaxed text-a-text-2">
                <span aria-hidden className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-a-surface-2 font-a-mono text-xs font-semibold text-a-text">{i + 1}</span>
                <span className="min-w-0"><Sentence text={w(key)} /></span>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center gap-2 pl-9">
            <Link to={topicLink(topic, question, aiReady)} data-help-try="" className={`${BUTTON} border-a-accent! bg-a-accent! text-a-accent-ink! hover:opacity-90`}>
              {w('how.try')}<ArrowRight size={14} aria-hidden />
            </Link>
            {topic.ask && aiReady && <span className="min-w-0 text-xs text-a-text-2">“{question}”</span>}
          </div>
        </div>
      )}
    </li>
  )
}

/** The habits: a card each, with the one page it sends to. */
function SmartTab({ tips, names, w }: { tips: Tip[]; names: Record<string, string>; w: Words }) {
  const page: Record<string, string> = { plan: names.planner, today: names.my_day, backlog: names.backlog, insights: names.insights, coach: names.coach, wins: names.wins }
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {tips.map(tip => {
        const look = TIP_LOOK[tip.id] ?? { icon: Lightbulb, tone: 'neutral' as Tone }
        return (
          <li key={tip.id} data-help-tip={tip.id} className="flex flex-col gap-3 rounded-2xl border border-a-border bg-a-surface p-4 shadow-a-sm">
            <span aria-hidden className={`grid h-10 w-10 place-items-center rounded-xl ${TONE_CHIP[look.tone]}`}><look.icon size={19} /></span>
            <div className="flex-1 space-y-1">
              <h3 className="text-sm font-semibold text-a-text">{w(`smart.${tip.id}.title`)}</h3>
              <p className="text-sm leading-relaxed text-a-text-2">{w(`smart.${tip.id}.line`)}</p>
            </div>
            <Link to={tip.to} className={`${BUTTON} self-start`}>{w('open_page', { page: page[tip.area] ?? names.planner })}<ArrowRight size={14} aria-hidden /></Link>
          </li>
        )
      })}
    </ul>
  )
}

function Keys({ ways, or }: { ways: string[][]; or: string }) {
  return (
    <span className="flex shrink-0 flex-wrap items-center justify-end gap-1.5 text-a-text-2">
      {ways.map((way, i) => (
        <span key={way.join('+')} className="flex items-center gap-1">
          {i > 0 && <span className="px-0.5 text-xs">{or}</span>}
          {way.map(key => <kbd key={key} className="rounded-md border border-a-border bg-a-surface-2 px-1.5 font-a-mono text-xs leading-5 text-a-text">{key}</kbd>)}
        </span>
      ))}
    </span>
  )
}

/** The keyboard, and what a hand does on the calendar. */
function KeysTab({ names, w }: { names: Record<string, string>; w: Words }) {
  const { t } = useTranslation()
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '')
  const everywhere: Record<string, string> = {
    find: t('workspace.find.title', 'Find'), new: names.new_task, capture: names.add_ai, plan: names.planner, backlog: names.backlog,
    sheet: t('workspace.shortcuts.title', 'Keyboard shortcuts'),
  }
  const rows = (list: readonly KeyRow[], nameOf: (row: KeyRow) => string): ReactNode => (
    <dl className="divide-y divide-a-border">
      {list.map(row => (
        <div key={row.id} data-help-key={row.id} className="flex items-center justify-between gap-4 py-2.5">
          <dt className="min-w-0 text-sm text-a-text">{nameOf(row)}</dt>
          <dd><Keys ways={keysFor(row, mac)} or={w('keys.or')} /></dd>
        </div>
      ))}
    </dl>
  )
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <div className="space-y-4">
        <Card title={w('keys.everywhere')} icon={Keyboard} tone="accent">{rows(EVERYWHERE, row => everywhere[row.id] ?? row.id)}</Card>
        <Card title={w('keys.fields')} icon={CalendarClock} tone="pending">{rows(IN_FIELDS, row => w(`keys.row.${row.id}`))}</Card>
      </div>
      <div className="space-y-4">
        <Card title={w('keys.calendar')} icon={CalendarRange} tone="progress">{rows(ON_CALENDAR, row => w(`keys.row.${row.id}`))}</Card>
        <Card title={w('keys.hands')} icon={Hand} tone="success">
          <ul className="space-y-2.5">
            {HANDS.map(id => {
              const Icon = HAND_ICONS[id] ?? Hand
              return (
                <li key={id} data-help-hand={id} className="flex items-start gap-3 text-sm text-a-text">
                  <span aria-hidden className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md bg-a-surface-2 text-a-text-2"><Icon size={14} /></span>
                  {w(`hand.${id}`)}
                </li>
              )
            })}
          </ul>
        </Card>
      </div>
    </div>
  )
}
