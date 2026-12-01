import type { AiContext, ChannelDef, CoachOverview, CompanyField, DurationRow, GroupDef, Learned, StrategyFix, TaskNote, TypeNote } from '../lib/types'

/**
 * The AI coach, decided in pure functions (2026-11-14): its sections, the learning window, where each readiness gap is
 * filled, how the knowledge editor's rows are built from the settings and written back (only the rows a manager touched,
 * over the map as it is now), and what a one-press fix writes. Every figure is the server's (Learning, AiReadiness).
 */

export const COACH_TABS = ['overview', 'durations', 'people', 'knowledge'] as const
export type CoachTab = (typeof COACH_TABS)[number]

/** The section in the address; teaching the AI is a manager's, so anyone else lands on the overview. */
export function coachTab(raw: string | null | undefined, manager: boolean): CoachTab {
  const tab = (COACH_TABS as readonly string[]).includes(raw ?? '') ? (raw as CoachTab) : 'overview'
  return tab === 'knowledge' && !manager ? 'overview' : tab
}

/** How far back the planner learns (Learning::MAX_WEEKS is 26). */
export const WEEK_CHOICES = [4, 8, 12, 26] as const
export const WEEKS_DEFAULT = 8

export function weeksOf(raw: string | null | undefined): number {
  const n = Number(raw)
  return (WEEK_CHOICES as readonly number[]).includes(n) ? n : WEEKS_DEFAULT
}

/** The readiness items, as AiReadiness names them. */
export const READINESS = ['about', 'rules', 'types', 'people', 'skills', 'hours', 'history', 'clocked'] as const

/** Where a gap is filled: the coach's own knowledge section, the team page, or nowhere (it fills itself with use). */
export function readinessWhere(code: string): 'knowledge' | 'team' | null {
  if (code === 'about' || code === 'rules' || code === 'types') return 'knowledge'
  if (code === 'people' || code === 'skills' || code === 'hours') return 'team'
  return null
}

/** The items still short of complete, the furthest behind first (the order the page offers them). */
export function gaps<T extends { code: string; pct: number }>(items: readonly T[]): T[] {
  return items.filter(i => i.pct < 100).sort((a, b) => a.pct - b.pct || READINESS.indexOf(a.code as never) - READINESS.indexOf(b.code as never))
}

/** How a readiness score reads: little to go by, getting there, or well taught. */
export function readinessState(score: number): 'low' | 'mid' | 'high' {
  return score >= 75 ? 'high' : score >= 40 ? 'mid' : 'low'
}

/**
 * The overview's figures: the team's for a manager; a staff member's own (the one row the server sends them), or
 * nothing done yet when they have none.
 */
export function figuresOf(data: Pick<CoachOverview, 'learning'>, manager: boolean): Learned['totals'] {
  if (manager) return data.learning.totals
  const mine = data.learning.people[0]
  if (!mine) return { tasks: 0, done: 0, on_time_pct: null, late_open: 0, clocked: 0, clocked_pct: null, accuracy_pct: null }
  return {
    tasks: mine.tasks, done: mine.done, on_time_pct: mine.on_time_pct, late_open: mine.late_open, clocked: mine.clocked,
    clocked_pct: mine.done > 0 ? Math.round((mine.clocked / mine.done) * 100) : null, accuracy_pct: mine.accuracy_pct,
  }
}

/** Whether a length's drift is worth colour: real time a fifth over the plan, or under it. */
export function driftTone(drift: number | null): 'over' | 'under' | 'ok' | 'none' {
  if (drift === null) return 'none'
  return drift >= 120 ? 'over' : drift <= 80 ? 'under' : 'ok'
}

/**
 * The widths of a row's two bars (2026-11-28), each against the longer of the two: what was planned, and what the
 * work really took (null while too few were clocked to say).
 */
export function durationBars(row: Pick<DurationRow, 'planned_median' | 'real_median'>): { planned: number; real: number | null } {
  const planned = Math.max(0, row.planned_median ?? 0)
  const real = row.real_median === null ? null : Math.max(0, row.real_median)
  const longest = Math.max(planned, real ?? 0)
  if (longest <= 0) return { planned: 0, real: real === null ? null : 0 }
  return { planned: Math.round((planned / longest) * 100), real: real === null ? null : Math.round((real / longest) * 100) }
}

/** A row's suggested length differs from what is written down: worth a "use it" press. */
export function canUseSuggested(row: Pick<DurationRow, 'suggested' | 'typical' | 'advice'>): boolean {
  return row.suggested !== null && row.advice !== 'few' && row.suggested !== row.typical
}

/* ─── The knowledge editor ─────────────────────────────────────────── */

export const TEXT_MAX = 2000
export const GOALS_MAX = 1000
export const NOTE_MAX = 600
export const MINUTES_MIN = 5
export const MINUTES_MAX = 720

export interface TypeRow { type: string; color: string | null; notes: string; minutes: string; best_time: string }
export interface TaskRow { key: string; label: string; color: string; groups: string[]; notes: string; minutes: string }

/** One row per task type in the settings, filled from what is written down. */
export function typeRows(groups: readonly GroupDef[], notes: Record<string, TypeNote>): TypeRow[] {
  return groups.map(g => {
    const n = notes[g.name]
    return { type: g.name, color: g.color, notes: n?.notes ?? '', minutes: n?.typical_minutes ? String(n.typical_minutes) : '', best_time: n?.best_time ?? '' }
  })
}

/** One row per task in the settings, filled from what is written down. */
export function taskRows(channels: readonly ChannelDef[], notes: Record<string, TaskNote>): TaskRow[] {
  return channels.map(c => {
    const n = notes[c.key]
    return { key: c.key, label: c.label, color: c.color, groups: c.groups, notes: n?.notes ?? '', minutes: n?.typical_minutes ? String(n.typical_minutes) : '' }
  })
}

/** A typed length: whole minutes from 5 to 720, empty for none; anything else is a problem (undefined). */
export function minutesValue(raw: string): number | null | undefined {
  const s = raw.trim()
  if (s === '') return null
  const n = Number(s)
  return Number.isInteger(n) && n >= MINUTES_MIN && n <= MINUTES_MAX ? n : undefined
}

export type KnowledgeProblem = 'text' | 'goals' | 'note' | 'minutes'

/** What stops the knowledge from being saved, first problem first. */
export function knowledgeProblem(context: AiContext, types: readonly TypeRow[], tasks: readonly TaskRow[]): KnowledgeProblem | null {
  if (context.about.trim().length > TEXT_MAX || context.rules.trim().length > TEXT_MAX) return 'text'
  if (context.goals.trim().length > GOALS_MAX) return 'goals'
  if ([...types, ...tasks].some(r => r.notes.trim().length > NOTE_MAX)) return 'note'
  if ([...types, ...tasks].some(r => minutesValue(r.minutes) === undefined)) return 'minutes'
  return null
}

/** A type's entry as the server keeps it, or null when the row says nothing (the server drops it). */
export function typeEntry(row: TypeRow): TypeNote | null {
  const entry = { notes: row.notes.trim(), typical_minutes: minutesValue(row.minutes) ?? null, best_time: row.best_time || null }
  return entry.notes || entry.typical_minutes !== null || entry.best_time ? entry : null
}

export function taskEntry(row: TaskRow): TaskNote | null {
  const entry = { notes: row.notes.trim(), typical_minutes: minutesValue(row.minutes) ?? null }
  return entry.notes || entry.typical_minutes !== null ? entry : null
}

/**
 * The map to save: the one as it is now (read afresh, so another manager's entries are kept), with only the rows this
 * manager touched set or removed.
 */
export function mergeNotes<N>(fresh: Record<string, N>, edited: Record<string, N | null>): Record<string, N> {
  const out: Record<string, N> = { ...fresh }
  for (const [key, entry] of Object.entries(edited)) {
    if (entry === null) delete out[key]
    else out[key] = entry
  }
  return out
}

/** The settings key a typical-length fix writes, and the map it writes, over the map as it is now. */
export function typicalWrite(fix: Pick<StrategyFix, 'type_name' | 'task_key' | 'minutes'>, types: Record<string, TypeNote>, tasks: Record<string, TaskNote>):
  { key: 'planner_type_notes'; value: Record<string, TypeNote> } | { key: 'planner_task_notes'; value: Record<string, TaskNote> } | null {
  const minutes = fix.minutes ?? null
  if (minutes === null || minutes < MINUTES_MIN || minutes > MINUTES_MAX) return null
  if (fix.task_key) {
    const now = tasks[fix.task_key]
    return { key: 'planner_task_notes', value: { ...tasks, [fix.task_key]: { notes: now?.notes ?? '', typical_minutes: minutes } } }
  }
  if (fix.type_name) {
    const now = types[fix.type_name]
    return { key: 'planner_type_notes', value: { ...types, [fix.type_name]: { notes: now?.notes ?? '', typical_minutes: minutes, best_time: now?.best_time ?? null } } }
  }
  return null
}

/** A people draft's body for `PUT time/people/{user}`: only what the AI wrote, never an empty field over a kept one. */
export function personDraftBody(draft: { job_title: string; knowledge: string; strengths: string; develop: string }): Record<string, string> {
  const body: Record<string, string> = {}
  for (const key of ['job_title', 'knowledge', 'strengths', 'develop'] as const) {
    const value = draft[key].trim()
    if (value) body[key] = value
  }
  return body
}

/**
 * A drafted type or task note put into the editor's row: the draft fills what is empty and never replaces what a
 * manager already set (2026-12-01: a draft used to overwrite a note or a length someone had typed).
 */
export function withTypeDraft(row: TypeRow, draft: Partial<TypeNote>): TypeRow {
  return {
    ...row,
    notes: row.notes.trim() ? row.notes : draft.notes?.trim() ?? '',
    minutes: row.minutes.trim() ? row.minutes : draft.typical_minutes ? String(draft.typical_minutes) : '',
    best_time: row.best_time ? row.best_time : draft.best_time ?? '',
  }
}

export function withTaskDraft(row: TaskRow, draft: Partial<TaskNote>): TaskRow {
  return {
    ...row,
    notes: row.notes.trim() ? row.notes : draft.notes?.trim() ?? '',
    minutes: row.minutes.trim() ? row.minutes : draft.typical_minutes ? String(draft.typical_minutes) : '',
  }
}

/** Whether a draft changed a row (only those are marked for the manager to read). */
export function drafted<R extends object>(before: R, after: R): boolean {
  return (Object.keys(after) as (keyof R)[]).some(key => before[key] !== after[key])
}

/* ─── The shared company profile (2026-12-01) ─── */

export const COMPANY_MAX = 3000

/** The profile's one-line fields; the others are paragraphs. */
export const COMPANY_SHORT = ['name', 'website']

/** Whether the planner's AI may be given a field at all: the name always goes with the business, a website tells it nothing. */
export function companyReadable(key: string): boolean {
  return !COMPANY_SHORT.includes(key)
}

/** The fields as the form holds them. */
export function companyValues(fields: readonly Pick<CompanyField, 'key' | 'value'>[]): Record<string, string> {
  return Object.fromEntries(fields.map(f => [f.key, f.value]))
}

/** What a manager changed: only these fields are sent, so what another tool wrote meanwhile in the others stays. */
export function companyChanges(loaded: readonly Pick<CompanyField, 'key' | 'value'>[], values: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const field of loaded) {
    const now = (values[field.key] ?? '').trim()
    if (now !== field.value.trim()) out[field.key] = now
  }
  return out
}

export type CompanyProblem = 'text' | 'website'

export function companyProblem(values: Record<string, string>): CompanyProblem | null {
  const site = (values.website ?? '').trim()
  if (site !== '' && !/^https?:\/\/\S+\.\S+/i.test(site)) return 'website'
  return Object.values(values).some(v => v.trim().length > COMPANY_MAX) ? 'text' : null
}

/** A field switched on or off for the planner's AI, kept in the profile's own order. */
export function toggledUse(use: readonly string[], key: string, order: readonly string[]): string[] {
  const next = use.includes(key) ? use.filter(k => k !== key) : [...use, key]
  return order.filter(k => next.includes(k) && companyReadable(k))
}

export function sameUse(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every(k => b.includes(k))
}

/** Speed against the team as a percentage (1.2 → +20 %); null when there is nothing to compare. */
export function speedPct(speed: number | null): number | null {
  return speed === null ? null : Math.round((speed - 1) * 100)
}
