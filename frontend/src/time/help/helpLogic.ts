import { fold } from '../../workspace/find/findCore'
import { addDays } from '../lib/dates'
import type { AreaKey } from '../shell/nav'

/**
 * Help & guide's rules (owner 2026-12-01: "well designed interactive easy to use help section, where users can
 * understand more about and how effectively use time planner"), pure, because the tests render to a string: which
 * section an address names, which guides a person is shown and which match what they typed, the first steps and what
 * counts as done, the habits, and where each button leads. The words are the bundles' (`time.help.…`, words.ts).
 *
 * A new guide is a line of TOPICS (its area, how many steps it has, whose it is, where "Try it" leads) with its
 * `topic.<id>.title`, `.keys` and `.s1…sN` in all five `help.<lang>.json`, and its icon in HelpPage's TOPIC_ICONS.
 */

export const HELP_TABS = ['start', 'how', 'smart', 'keys'] as const
export type HelpTab = (typeof HELP_TABS)[number]

/** The section an address names (`?tab=`); anything else is the first. */
export function helpTab(raw: string | null | undefined): HelpTab {
  return (HELP_TABS as readonly string[]).includes(raw ?? '') ? (raw as HelpTab) : 'start'
}

/** Who is reading: what they may do decides which guides and steps they are shown. */
export interface Reader {
  manager: boolean
  /** Whether the AI can be asked just now (`boot.ai.ready`). */
  aiReady: boolean
  /** Whether the organisation shows recognition at all (off: no Achievements). */
  recognition: boolean
  /** Whether the organisation runs several brands (the brand switcher is there): the guide to brands is shown. */
  brands?: boolean
}

/* ─── The guides ─── */

export const GUIDE_AREAS = ['day', 'plan', 'tasks', 'ai', 'team'] as const
export type GuideArea = (typeof GUIDE_AREAS)[number]

export interface Topic {
  id: string
  area: GuideArea
  /** How many steps it has (`topic.<id>.s1` … `s<steps>`). */
  steps: number
  /** A manager's work: a staff member is not shown it (its button would lead to what they may not change). */
  manager?: boolean
  /** Only where the organisation shows recognition. */
  recognition?: boolean
  /** Only where the organisation runs several brands. */
  brands?: boolean
  /** Where "Try it" leads; `ask` hands the guide's own question to the assistant instead. */
  to: string
  ask?: boolean
}

export const TOPICS: readonly Topic[] = [
  { id: 'day', area: 'day', steps: 4, to: '/time' },
  { id: 'calendar', area: 'plan', steps: 4, to: '/time/plan' },
  { id: 'add', area: 'plan', steps: 4, to: '/time/plan' },
  { id: 'week', area: 'plan', steps: 3, to: '/time/plan?view=week' },
  { id: 'task_form', area: 'tasks', steps: 4, to: '/time/plan' },
  { id: 'repeat', area: 'tasks', steps: 3, to: '/time/plan' },
  { id: 'pool', area: 'tasks', steps: 4, to: '/time/backlog' },
  { id: 'types', area: 'tasks', steps: 4, manager: true, to: '/time/settings?tab=types' },
  { id: 'ai_day', area: 'ai', steps: 4, to: '/time/plan?ai=me' },
  { id: 'ai_week', area: 'ai', steps: 3, to: '/time/plan?view=week&ai=week' },
  { id: 'capture', area: 'ai', steps: 4, to: '/time' },
  { id: 'assistant', area: 'ai', steps: 4, to: '/time/assistant', ask: true },
  { id: 'coach', area: 'ai', steps: 3, to: '/time/coach' },
  { id: 'teach', area: 'ai', steps: 5, manager: true, to: '/time/coach?tab=knowledge' },
  { id: 'team', area: 'team', steps: 4, manager: true, to: '/time/team' },
  { id: 'insights', area: 'team', steps: 3, to: '/time/insights' },
  { id: 'wins', area: 'team', steps: 4, recognition: true, to: '/time/wins' },
  { id: 'settings', area: 'team', steps: 4, manager: true, to: '/time/settings' },
  // Brands in the planner (2026-12-01): a manager's, and only where there is more than one brand to speak of.
  { id: 'brands', area: 'team', steps: 5, manager: true, brands: true, to: '/time/settings?tab=brands' },
]

/**
 * The areas in the page's two columns on a wide screen, each column in reading order (so a phone, which stacks them,
 * reads My day, the Planner, tasks, the AI, the team): the daily work on the left, the AI and the team on the right.
 * Only areas that have a guide to show; a column left empty is not drawn.
 */
export function guideColumns(present: readonly GuideArea[]): GuideArea[][] {
  const left: readonly GuideArea[] = ['day', 'plan', 'tasks']
  return [GUIDE_AREAS.filter(area => left.includes(area)), GUIDE_AREAS.filter(area => !left.includes(area))]
    .map(column => column.filter(area => present.includes(area)))
    .filter(column => column.length > 0)
}

/** The guides a person is shown: a manager's only to a manager, recognition's only where it is on, brands' only with several. */
export function topicsFor(reader: Pick<Reader, 'manager' | 'recognition' | 'brands'>, topics: readonly Topic[] = TOPICS): Topic[] {
  return topics.filter(topic => (!topic.manager || reader.manager) && (!topic.recognition || reader.recognition) && (!topic.brands || reader.brands === true))
}

/** The keys of a guide's steps, in order. */
export function stepKeys(topic: Pick<Topic, 'id' | 'steps'>): string[] {
  return Array.from({ length: topic.steps }, (_, i) => `topic.${topic.id}.s${i + 1}`)
}

/**
 * The guides that match what was typed: every word of it, whatever its case or accents, somewhere in the guide's
 * title, steps or keywords as the person's language has them (`textOf` hands those over, the UI's names filled in).
 */
export function searchTopics<T extends Pick<Topic, 'id'>>(topics: readonly T[], textOf: (topic: T) => string, query: string): T[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return [...topics]
  return topics.filter(topic => {
    const text = fold(textOf(topic).replace(/\*/g, ''))
    return words.every(word => text.includes(word))
  })
}

/** The guide an address opens (`?topic=`): only one the person is shown. */
export function openTopic(raw: string | null | undefined, shown: readonly Pick<Topic, 'id'>[]): string | null {
  return raw && shown.some(topic => topic.id === raw) ? raw : null
}

/** A question handed to the assistant through its address (the one way a question reaches it). */
export function askLink(question: string): string {
  return `/time/assistant?q=${encodeURIComponent(question.trim())}`
}

/** Where a guide's "Try it" leads: its page, or the assistant with the guide's own question asked. */
export function topicLink(topic: Pick<Topic, 'to' | 'ask'>, question: string, aiReady: boolean): string {
  return topic.ask && aiReady && question.trim() !== '' ? askLink(question) : topic.to
}

/** Whether what was typed is worth asking the AI (as Find: three letters or more). */
export function askable(query: string, aiReady: boolean): boolean {
  return aiReady && query.trim().length >= 3
}

/* ─── A step's sentence: the UI's own names stand out ─── */

export interface Part { text: string; strong: boolean }

/** A sentence cut where `*…*` marks a button's or a tab's name; a lone asterisk is just a character. */
export function emphasis(text: string): Part[] {
  const out: Part[] = []
  const re = /\*([^*]+)\*/g
  let at = 0
  for (const m of text.matchAll(re)) {
    if (m.index > at) out.push({ text: text.slice(at, m.index), strong: false })
    out.push({ text: m[1], strong: true })
    at = m.index + m[0].length
  }
  if (at < text.length) out.push({ text: text.slice(at), strong: false })
  return out
}

/* ─── Start here ─── */

/** What the planner already knows, from what the page has loaded anyway (the bootstrap, the team). */
export interface StartFacts {
  types: number
  tasks: number
  /** People on the team, the reader among them. */
  people: number
  /** People whose skills (the types they may take from the pool) someone has set. */
  withSkills: number
  /** Tasks that exist today, late or in the pool. */
  work: number
  /** The steps opened from this page on this device. */
  tried: readonly string[]
}

export interface StartStep {
  id: string
  to: string
  done: boolean
  /** Whether the planner itself can tell (else "done" means opened from here on this device). */
  known: boolean
}

/**
 * The first steps. A manager's are the set-up, in the order it is done, ticked by what the planner holds where it can
 * tell (types, tasks, a team, skills, work on the days); a staff member's are the things to try. A step the planner
 * cannot see done is ticked once it was opened from here (kept on the device, a convenience and nothing more).
 */
export function startSteps(reader: Reader, facts: StartFacts): StartStep[] {
  const tried = (id: string) => facts.tried.includes(id)
  const seen = (id: string, to: string, done: boolean): StartStep => ({ id, to, done, known: true })
  const open = (id: string, to: string): StartStep => ({ id, to, done: tried(id), known: false })
  if (reader.manager) {
    return [
      seen('types', '/time/settings?tab=types', facts.types > 0),
      seen('tasks', '/time/settings?tab=tasks', facts.tasks > 0),
      seen('team', '/time/team', facts.people > 1),
      seen('skills', '/time/team', facts.withSkills > 0),
      open('teach', '/time/coach?tab=knowledge'),
      seen('first', '/time/plan', facts.work > 0),
      ...(reader.aiReady ? [open('ai_plan', '/time/plan?ai=me')] : []),
    ]
  }
  return [
    open('my_day', '/time'),
    open('tick', '/time'),
    open('clock', '/time'),
    ...(reader.aiReady ? [open('ai_me', '/time/plan?ai=me'), open('ask', '/time/assistant')] : []),
    ...(reader.recognition ? [open('thanks', '/time/wins')] : []),
  ]
}

/** Every step a reader of either kind can have (the words every bundle must hold). */
export const START_IDS = ['types', 'tasks', 'team', 'skills', 'teach', 'first', 'ai_plan', 'my_day', 'tick', 'clock', 'ai_me', 'ask', 'thanks'] as const

export function progressOf(steps: readonly Pick<StartStep, 'done'>[]): { done: number; total: number; pct: number } {
  const done = steps.filter(step => step.done).length
  return { done, total: steps.length, pct: steps.length > 0 ? Math.round((done / steps.length) * 100) : 100 }
}

/** The step to do next: the first that is not done; none when all are. */
export function nextStep(steps: readonly StartStep[]): string | null {
  return steps.find(step => !step.done)?.id ?? null
}

/** A step opened from the page, remembered once. */
export function withTried(tried: readonly string[], id: string): string[] {
  return tried.includes(id) ? [...tried] : [...tried, id]
}

/** What the device kept, read back: only steps that exist, however the stored text looks. */
export function readTried(raw: string | null | undefined): string[] {
  try {
    const list: unknown = JSON.parse(raw ?? '[]')
    return Array.isArray(list) ? (START_IDS as readonly string[]).filter(id => list.includes(id)) : []
  } catch {
    return []
  }
}

/* ─── Work smarter ─── */

export interface Tip {
  id: string
  /** The area its button opens, named on the button. */
  area: AreaKey
  to: string
  manager?: boolean
  recognition?: boolean
}

export const TIPS: readonly Tip[] = [
  { id: 'length', area: 'plan', to: '/time/plan' },
  { id: 'tomorrow', area: 'plan', to: '/time/plan' },
  { id: 'clock', area: 'today', to: '/time' },
  { id: 'pool', area: 'backlog', to: '/time/backlog?tab=pool' },
  { id: 'ai_first', area: 'plan', to: '/time/plan?ai=me' },
  { id: 'friday', area: 'insights', to: '/time/insights' },
  { id: 'teach', area: 'coach', to: '/time/coach?tab=knowledge', manager: true },
  { id: 'thanks', area: 'wins', to: '/time/wins', recognition: true },
]

/** The habits a person is shown, each with where its button leads ("plan tomorrow" opens tomorrow at the venue). */
export function tipsFor(reader: Pick<Reader, 'manager' | 'recognition'>, today: string, tips: readonly Tip[] = TIPS): Tip[] {
  return tips
    .filter(tip => (!tip.manager || reader.manager) && (!tip.recognition || reader.recognition))
    .map(tip => (tip.id === 'tomorrow' ? { ...tip, to: `/time/plan?date=${addDays(today, 1)}` } : tip))
}

/* ─── Shortcuts ─── */

/** A row of keys: each inner list is one way to press it. `mod` stands for ⌘ on a Mac and Ctrl elsewhere. */
export interface KeyRow { id: string; keys: string[][] }

/** The keys that work on every page, as the shell listens for them (TimeShell's onShortcuts and its sheet). */
export const EVERYWHERE: readonly KeyRow[] = [
  { id: 'find', keys: [['mod', 'K'], ['/']] },
  { id: 'new', keys: [['N']] },
  { id: 'capture', keys: [['A']] },
  { id: 'plan', keys: [['P']] },
  { id: 'backlog', keys: [['B']] },
  { id: 'sheet', keys: [['?']] },
]

/** The calendar's keys (plan/dragLogic.ts keyStep) and the day and time fields' (ui/datePick.ts, ui/timePick.ts). */
export const ON_CALENDAR: readonly KeyRow[] = [
  { id: 'move', keys: [['Alt', '↑'], ['Alt', '↓']] },
  { id: 'length', keys: [['Alt', 'Shift', '↑'], ['Alt', 'Shift', '↓']] },
  { id: 'cancel', keys: [['Esc']] },
]

export const IN_FIELDS: readonly KeyRow[] = [
  { id: 'days', keys: [['←', '→', '↑', '↓']] },
  { id: 'months', keys: [['PgUp'], ['PgDn']] },
  { id: 'time', keys: [['↑'], ['↓']] },
  { id: 'type_time', keys: [] },
]

/** What a hand does on the calendar, in the order a person meets it. */
export const HANDS = ['drag', 'edge', 'press', 'draw', 'chip', 'tick', 'finger'] as const

/** A row's keys as they are printed on this computer. */
export function keysFor(row: KeyRow, mac: boolean): string[][] {
  return row.keys.map(way => way.map(key => (key === 'mod' ? (mac ? '⌘' : 'Ctrl') : key)))
}
