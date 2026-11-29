import { daysBetween, isDay } from '../lib/dates'
import type { Badge, Level, PlaceOf, PlaceRow, RankRow, Recognition, RecognitionDay, RecognitionHistory, RecognitionMe, RecognitionMode } from '../lib/types'
import { buddiesOn, buddyOf, unlockedBetween, type Gear } from './buddyLogic'

/**
 * Recognition's decisions (2026-11-28), pure because the page tests render to a string. Every figure here is the
 * server's (App\Services\Time\Recognition: points, the daily goal, the streak, badges, places); these only say what a
 * screen shows of them and what is worth celebrating between two answers.
 */

/* ─── Who sees the ranking ───────────────────────────────────────── */

export const MODES = ['ranking', 'podium', 'own', 'off'] as const

/**
 * The organisation's choice; where none was made (or an answer names none) it is the server's default, the top three
 * and one's own place (Recognition::DEFAULT_MODE).
 */
export function modeOf(value: unknown): RecognitionMode {
  return (MODES as readonly unknown[]).includes(value) ? (value as RecognitionMode) : 'podium'
}

/** The daily goal as the settings form holds it: a whole number from 1 to 20, or null for what cannot be saved. */
export const GOAL_MIN = 1
export const GOAL_MAX = 20

export function goalValue(text: string): number | null {
  if (!/^\d{1,2}$/.test(text.trim())) return null
  const n = Number(text.trim())
  return n >= GOAL_MIN && n <= GOAL_MAX ? n : null
}

/* ─── Today ──────────────────────────────────────────────────────── */

type TodayState = RecognitionMe['today']

/** How far the daily goal is, in per cent; full once the server says it is met (a day of few long tasks). */
export function goalPct(today: TodayState): number {
  if (today.goal_met) return 100
  if (today.goal <= 0) return 0
  return Math.min(99, Math.max(0, Math.round((today.done / today.goal) * 100)))
}

/** What earns the next points today: plan the day, reach the goal, finish the rest, or nothing more. */
export type NextStep = { code: 'plan' } | { code: 'goal'; left: number } | { code: 'sweep'; left: number } | { code: 'done' }

export function nextStep(today: TodayState): NextStep {
  if (today.planned === 0) return { code: 'plan' }
  if (!today.goal_met) return { code: 'goal', left: Math.max(1, today.goal - today.done) }
  if (!today.sweep && today.planned > today.done) return { code: 'sweep', left: today.planned - today.done }
  return { code: 'done' }
}

/* ─── The week ───────────────────────────────────────────────────── */

/** A day of the week strip: still to come, without tasks, with tasks, the goal met, or everything done. */
export type DotState = 'future' | 'empty' | 'open' | 'goal' | 'sweep'

export function dotOf(day: RecognitionDay): DotState {
  if (day.future) return 'future'
  if (day.sweep) return 'sweep'
  if (day.goal_met) return 'goal'
  return day.planned > 0 ? 'open' : 'empty'
}

/** Each day's bar in per cent of the week's best day (0 for a day without points; at least a sliver for one with). */
export function dayHeights(days: readonly RecognitionDay[]): number[] {
  const top = Math.max(0, ...days.map(d => d.points))
  return days.map(d => (top > 0 && d.points > 0 ? Math.max(8, Math.round((d.points / top) * 100)) : 0))
}

/** My best day before today, where there is one to beat; and whether today has beaten it. */
export interface BestDay { date: string; points: number; beaten: boolean }

export function bestDay(me: Pick<RecognitionMe, 'best_day' | 'today'>): BestDay | null {
  const best = me.best_day
  if (!best || typeof best.points !== 'number' || best.points <= 0) return null
  return { date: best.date, points: best.points, beaten: me.today.points > best.points }
}

/* ─── Badges ─────────────────────────────────────────────────────── */

/** The badges the bundles have words for (a newer server's code is shown by its own name). */
export const BADGE_CODES = ['priority_hero', 'goal_getter', 'clean_sweep', 'well_planned', 'on_time', 'timekeeper', 'streak_3', 'streak_7', 'podium', 'champion', 'team_player'] as const
export type BadgeCode = (typeof BADGE_CODES)[number]

export function isBadgeCode(code: string): code is BadgeCode {
  return (BADGE_CODES as readonly string[]).includes(code)
}

const share = (b: Badge) => (b.need > 0 ? Math.min(1, b.have / b.need) : 0)

/** Earned first, then the ones still to earn with the nearest first; otherwise the server's order. */
export function sortBadges(badges: readonly Badge[]): Badge[] {
  return badges.map((b, i) => ({ b, i }))
    .sort((x, y) => Number(y.b.earned) - Number(x.b.earned) || share(y.b) - share(x.b) || x.i - y.i)
    .map(x => x.b)
}

export function earnedCount(badges: readonly Badge[]): number {
  return badges.filter(b => b.earned).length
}

/** The badge nearest to being earned that something already counts towards; none when nothing is under way. */
export function nextBadge(badges: readonly Badge[]): Badge | null {
  return sortBadges(badges).find(b => !b.earned && b.have > 0) ?? null
}

/** A badge's progress in per cent. */
export function badgePct(badge: Badge): number {
  return badge.earned ? 100 : Math.round(share(badge) * 100)
}

/* ─── Levels ─────────────────────────────────────────────────────── */

/** The titles the bundles have words for (the server's Levels::TITLES; a newer one is shown by its own name). */
export const LEVEL_TITLES = ['rookie', 'regular', 'pro', 'expert', 'master', 'legend'] as const
export type LevelTitle = (typeof LEVEL_TITLES)[number]

export function isLevelTitle(code: string): code is LevelTitle {
  return (LEVEL_TITLES as readonly string[]).includes(code)
}

/** My level as the answer holds it; none on an answer without one (an older server, for the moment a release takes). */
export function levelOf(me: Pick<RecognitionMe, 'level'> | null | undefined): Level | null {
  const level = me?.level
  return level && typeof level.level === 'number' && typeof level.xp === 'number' ? level : null
}

/** How many more finished tasks the next level takes; none at the last level. */
export function xpLeft(level: Level): number | null {
  return level.next === null ? null : Math.max(0, level.next - level.xp)
}

/* ─── The ranking ────────────────────────────────────────────────── */

export interface PodiumSpot<Row extends PlaceRow = RankRow> { row: Row; step: 1 | 2 | 3 }

/**
 * The podium: the first three places with points, the winner in the middle (second, first, third). Equal points share
 * a step. No podium until two people have points — one person alone on it says nothing.
 */
export function podiumOf<Row extends PlaceRow>(ranking: readonly Row[]): PodiumSpot<Row>[] {
  const placed = ranking.filter(r => r.rank !== null && r.rank <= 3 && r.points > 0).slice(0, 3)
  if (placed.length < 2) return []
  const spots = placed.map(row => ({ row, step: row.rank as 1 | 2 | 3 }))
  return spots.length === 3 ? [spots[1], spots[0], spots[2]] : [spots[1], spots[0]]
}

/** A row's bar: its points in per cent of the leader's. */
export function shareOf(points: number, ranking: readonly PlaceRow[]): number {
  const top = Math.max(0, ...ranking.map(r => r.points))
  return top > 0 ? Math.max(0, Math.min(100, Math.round((points / top) * 100))) : 0
}

/** What the page shows of a ranking: the table, only the person's own figures, or nothing to show yet. */
export type RankingView = 'table' | 'private' | 'empty'

export function rankingView(data: Pick<Recognition, 'mode' | 'manager'> & { ranking?: readonly PlaceRow[] }): RankingView {
  const rows = data.ranking ?? []
  if (data.mode === 'own' && !data.manager) return 'private'
  return rows.length === 0 ? 'empty' : 'table'
}

/** The places a row's person gained since yesterday; the server never tells places lost. */
export function movedUp(row: Pick<RankRow, 'moved'>): number {
  return typeof row.moved === 'number' && row.moved > 0 ? row.moved : 0
}

/** The spans the ranking card shows: this week, this month, and the weeks before. */
export const RANKING_TABS = ['week', 'month', 'past'] as const
export type RankingTab = (typeof RANKING_TABS)[number]

/**
 * The spans there are to open: the month and the past weeks come from the longer view, which a server has when its
 * week's answer names the team's points (they arrived together); an older answer shows the week alone.
 */
export function rankingTabs(data: Pick<Recognition, 'team'>): RankingTab[] {
  return data.team !== undefined ? [...RANKING_TABS] : ['week']
}

/** A past week as the card lists it. */
export type PastWeek = NonNullable<RecognitionHistory['weeks']>[number]

/** The past weeks worth a row: those with a podium to show or points of my own (where places are private, only mine). */
export function pastWeeks(history: Pick<RecognitionHistory, 'weeks'> | undefined): PastWeek[] {
  return (history?.weeks ?? []).filter(week => week.podium.length > 0 || week.me !== null)
}

/* ─── The page's sections ────────────────────────────────────────── */

/**
 * Achievements in sections (2026-11-29, "more logical … clean"): my week (the points, the ranking, the badges and
 * thanks), my character and its outfit, and how it all works (the rules, the Monday email). Kept in the address (`?tab=`).
 */
export const WINS_TABS = ['week', 'buddy', 'rules'] as const
export type WinsTab = (typeof WINS_TABS)[number]

/** The sections there are to open: the character's only for someone on the team list where characters are shown. */
export function winsTabs(data: Pick<Recognition, 'me' | 'buddies'>): WinsTab[] {
  return WINS_TABS.filter(tab => tab !== 'buddy' || (Boolean(data.me) && data.buddies === true))
}

/** The section an address asks for, when there is one; else my week. */
export function winsTab(asked: string | null, tabs: readonly WinsTab[]): WinsTab {
  return asked !== null && (tabs as readonly string[]).includes(asked) ? (asked as WinsTab) : 'week'
}

/* ─── The team's week ────────────────────────────────────────────── */

/**
 * The goal the whole team shares: this week's points together against last week's whole. `last` is none where there
 * was no last week to beat (or its sum is not told); then the strip only counts.
 */
export interface TeamView { points: number; last: number | null; pct: number | null; reached: boolean; left: number | null }

export function teamView(team: Recognition['team']): TeamView | null {
  if (!team || typeof team.points !== 'number') return null
  const last = typeof team.last_week === 'number' && team.last_week > 0 ? team.last_week : null
  if (last === null) return team.points > 0 ? { points: team.points, last: null, pct: null, reached: false, left: null } : null
  const reached = team.points >= last
  return { points: team.points, last, pct: reached ? 100 : Math.max(0, Math.min(99, Math.floor((team.points / last) * 100))), reached, left: reached ? 0 : last - team.points }
}

/* ─── Last week in short ─────────────────────────────────────────── */

/** How many days into a new week last week's recap is offered: Monday to Wednesday. */
export const RECAP_DAYS = 3

export interface Recap { week: string; mine: PlaceOf | null; winners: PlaceRow[]; team: number | null }

/**
 * Last week in short, for the first days of a new one: my points and place, the winners, the team's whole. Nothing
 * once the person closed it (`closed` is the week they closed it in), later in the week, or when last week left
 * nothing to tell.
 */
export function recapOf(data: Recognition | undefined, closed: string | null): Recap | null {
  const week = data?.week?.from
  if (!data?.me || !isDay(week) || !isDay(data.today) || closed === week) return null
  const day = daysBetween(week, data.today)
  if (day < 0 || day >= RECAP_DAYS) return null
  const mine = data.me.last_week && data.me.last_week.points > 0 ? data.me.last_week : null
  const winners = data.last_week_winners ?? []
  if (!mine && winners.length === 0) return null
  const team = typeof data.team?.last_week === 'number' && data.team.last_week > 0 ? data.team.last_week : null
  return { week, mine, winners, team }
}

/* ─── How points are earned ──────────────────────────────────────── */

export const RULE_CODES = ['task', 'quarter_hour', 'important', 'on_time', 'clocked', 'daily_goal', 'clean_sweep', 'day_planned'] as const
export type RuleCode = (typeof RULE_CODES)[number]

const DAY_RULES: readonly RuleCode[] = ['daily_goal', 'clean_sweep', 'day_planned']

export interface RuleRow { code: RuleCode; points: number; kind: 'task' | 'day' }

/** The ways to earn, in the order the page lists them, each with the server's own figure. */
export function ruleRows(rules: Recognition['rules']): RuleRow[] {
  if (!rules) return []
  return RULE_CODES.filter(code => typeof rules.points[code] === 'number')
    .map(code => ({ code, points: rules.points[code], kind: DAY_RULES.includes(code) ? 'day' as const : 'task' as const }))
}

/* ─── What is worth celebrating ──────────────────────────────────── */

export const CHEER_KINDS = ['level', 'badge', 'lead', 'best', 'sweep', 'goal', 'team', 'thanks', 'planned', 'important'] as const
export type CheerKind = (typeof CHEER_KINDS)[number]

/**
 * One moment to celebrate; `big` ones get confetti. A badge names itself (`more` counts the others that came with it);
 * a level names itself, its title and the outfits it unlocked.
 */
export interface Cheer { kind: CheerKind; badge?: string; more?: number; level?: number; title?: string; gear?: Gear[]; big: boolean }

/**
 * What changed between two answers: the moment (if any), the other moments that came with it (best first, never a
 * badge: `more` counts those), the points gained, and what the card says with them (`team` is last week's whole, which
 * the team's moment names).
 */
export interface Cheers { main: Cheer | null; also: CheerKind[]; points: number; streak: number; of: number | null; done: number; team?: number | null }

/** When several badges arrive at once, the one worth the most is named. */
const BADGE_WEIGHT: readonly string[] = ['champion', 'podium', 'streak_7', 'team_player', 'streak_3', 'clean_sweep', 'goal_getter', 'priority_hero', 'well_planned', 'on_time', 'timekeeper']

const BIG: readonly CheerKind[] = ['level', 'badge', 'lead', 'best', 'sweep', 'goal', 'team']

/** Whether the team reached last week's whole between two answers of the same week, with the same whole to reach. */
function teamCrossed(before: Recognition, after: Recognition): boolean {
  if (before.team === undefined || before.week?.from !== after.week?.from) return false
  const was = teamView(before.team)
  const now = teamView(after.team)
  return Boolean(was && now && now.reached && !was.reached && was.last === now.last)
}

/**
 * What a person earned between two answers of the server. Nothing unless something went up on the same day, for the
 * same person, under the same rules (so the first answer of a session, a new day, a task un-done or a manager's change
 * of the goal celebrates nothing). The best moment wins the card: a new level, a new badge, taking the lead, a clean
 * best day of the weeks read, a clean sweep, the daily goal, the team reaching last week's whole, a colleague's
 * thank-you, a well-planned day, an important task; what else came with it is named on the card (`also`), and a plain
 * task only shows its points. The team's moment and a thank-you come from others: they are celebrated for a person
 * whose own points did not move, too.
 */
export function cheersBetween(before: Recognition | undefined, after: Recognition | undefined): Cheers | null {
  const a = before?.me
  const b = after?.me
  if (!before || !after || !a || !b) return null
  if (before.today !== after.today || a.person !== b.person || before.mode !== after.mode) return null
  // The organisation's goal, or the person's own, changed in between: what was met is judged anew, not earned.
  if ((before.rules?.daily_goal ?? null) !== (after.rules?.daily_goal ?? null) || a.today.goal !== b.today.goal) return null
  const points = b.week.points - a.week.points
  if (points < 0) return null
  const was = levelOf(a)
  const now = levelOf(b)
  const levelUp = was !== null && now !== null && now.level > was.level
  const team = teamCrossed(before, after)
  const thanked = typeof a.thanks === 'number' && typeof b.thanks === 'number' && b.thanks > a.thanks
  if (points === 0 && !levelUp && !team && !thanked) return null
  // Today passed the best day there was to beat (the same one in both answers).
  const mark = a.best_day && b.best_day && a.best_day.date === b.best_day.date && a.best_day.points === b.best_day.points ? b.best_day.points : null
  const best = points > 0 && mark !== null && mark > 0 && a.today.points <= mark && b.today.points > mark

  const had = new Set(a.badges.filter(x => x.earned).map(x => x.code))
  const fresh = points > 0 ? b.badges.filter(x => x.earned && !had.has(x.code)).map(x => x.code)
    .sort((x, y) => (BADGE_WEIGHT.indexOf(x) + 1 || 99) - (BADGE_WEIGHT.indexOf(y) + 1 || 99)) : []
  const leads = points > 0 && b.week.rank === 1 && a.week.rank !== 1 && (b.week.of ?? 0) > 1

  // Everything that happened, best first; the first is the card, the rest are named on it.
  const moments: CheerKind[] = []
  if (levelUp) moments.push('level')
  if (fresh.length > 0) moments.push('badge')
  if (leads) moments.push('lead')
  if (best) moments.push('best')
  if (b.today.sweep && !a.today.sweep) moments.push('sweep')
  if (b.today.goal_met && !a.today.goal_met) moments.push('goal')
  if (team) moments.push('team')
  if (thanked) moments.push('thanks')
  if (b.today.day_planned && !a.today.day_planned) moments.push('planned')
  if (b.today.important_done > a.today.important_done) moments.push('important')

  const kind = moments[0] ?? null
  const main: Cheer | null = kind === null ? null : {
    kind,
    big: BIG.includes(kind),
    ...(kind === 'badge' ? { badge: fresh[0], ...(fresh.length > 1 ? { more: fresh.length - 1 } : {}) } : {}),
    // What the level unlocked is named only to someone who has a character to wear it.
    ...(kind === 'level' && was && now ? { level: now.level, title: now.title, gear: buddiesOn(after) && buddyOf(b.buddy) ? unlockedBetween(after.rules, was.level, now.level) : [] } : {}),
  }
  return { main, also: moments.slice(1), points, streak: b.streak, of: b.week.of, done: b.today.done, ...(team ? { team: teamView(after.team)?.last ?? null } : {}) }
}
