import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowRight, ArrowUp, Award, Check, Crown, Flame, HelpCircle, History, Lock, Mail, Medal as MedalIcon, Settings2, Smile, Sparkles, Star, Trophy, Users, Zap } from 'lucide-react'
import { Notice } from '../../workspace/ui/Notice'
import { useBoot } from '../TimeProvider'
import { timeApi } from '../lib/api'
import { errorText } from '../lib/errors'
import { dayLabel, firstName, weekdayName } from '../lib/format'
import { barWidth, staggerDelay } from '../lib/motion'
import { useRecognition, useRecognitionHistory } from '../lib/queries'
import type { PlaceRow, RankRow, Recognition, RecognitionHistory, RecognitionMe } from '../lib/types'
import { Avatar } from '../ui/Avatar'
import { Card } from '../ui/Card'
import { EmptyState } from '../ui/EmptyState'
import { IconButton } from '../ui/IconButton'
import { Tipped } from '../ui/InfoTip'
import { Page } from '../ui/Page'
import { Pill } from '../ui/Pill'
import { QueryState } from '../ui/QueryState'
import { SectionNav, type Section } from '../ui/SectionNav'
import { Tabs } from '../ui/Tabs'
import { useToast } from '../ui/Toast'
import { Toggle } from '../ui/inputs'
import { CountUp } from '../ui/motion'
import { Buddy } from './Buddy'
import { BuddyPicker } from './BuddyPicker'
import { ThanksCard } from './ThanksCard'
import { lookOf, moodOf, nextUnlock, podiumBuddy } from './buddyLogic'
import { GoalRing, LevelChip, Medal, PlaceChip, PlaceMark, StreakChip } from './parts'
import { useBadgeWords, useLevelWords } from './useBadgeWords'
import {
  badgePct, bestDay, dayHeights, dotOf, earnedCount, levelOf, movedUp, nextBadge, nextStep, pastWeeks, podiumOf, rankingTabs, rankingView, ruleRows, shareOf, sortBadges,
  teamView, winsTab, winsTabs, xpLeft, type RankingTab, type RuleRow, type WinsTab,
} from './winsLogic'
import { BUDDY_NAMES, BUDDY_SAYS, RULE_WORDS } from './words'

const PANEL = 'time-wins-panel'
const PREFIX = 'time-wins-section'

/**
 * Achievements (2026-11-28, the owner: "badges … a week rating system … so they are interested to fill and do tasks"):
 * in three sections since 2026-11-29 ("more logical … clean", `?tab=`). My week: the points and the place, the week day
 * by day, today's goal (with my character and what it says), my level, the ranking — this week's with the team's shared
 * goal, this month's and the past weeks' podiums — my badges and thanks. Buddy: the choice of a character and its
 * outfit. How it works: how points are earned, and the Monday email. Every figure is the server's (time/recognition and
 * its longer view, App\Services\Time\Recognition); who sees the ranking is the organisation's choice, and the page only
 * shows what the answers hold.
 */
export function WinsPage() {
  const { t } = useTranslation()
  const boot = useBoot()
  const rec = useRecognition()
  const manager = boot.staff.can.manage_settings

  return (
    <Page icon={Trophy} title={t('time.nav.wins', 'Achievements')} line={t('time.wins.line', 'Points and badges for planning your day and finishing what you planned.')}
      actions={manager ? <IconButton icon={Settings2} to="/time/settings?tab=recognition" label={t('time.wins.open_settings', 'Recognition settings')} /> : undefined}>
      {rec.off ? (
        <EmptyState icon={Trophy} title={t('time.wins.off_title', 'Recognition is switched off')}
          line={manager
            ? t('time.wins.off_manager', 'Nobody collects points or badges. You can switch it on in Settings.')
            : t('time.wins.off_line', 'Your organisation does not use points, badges and the ranking.')} />
      ) : (
        <QueryState loading={rec.isLoading} error={rec.error} onRetry={rec.refetch}>
          {rec.data && <WinsView data={rec.data} />}
        </QueryState>
      )}
    </Page>
  )
}

/** The page's body over one answer of the server: the sections, and the one that is open. */
export function WinsView({ data }: { data: Recognition }) {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const me = data.me ?? null
  const tabs = winsTabs(data)
  const tab = winsTab(params.get('tab'), tabs)
  const open = (next: WinsTab) => setParams(before => {
    const after = new URLSearchParams(before)
    if (next === 'week') after.delete('tab')
    else after.set('tab', next)
    return after
  }, { replace: true })
  const all: Record<WinsTab, Section<WinsTab>> = {
    week: { key: 'week', icon: Trophy, tone: 'gold', title: t('time.wins.my_week', 'My week'), caption: t('time.wins.tab.week_line', 'Points, the ranking, badges and thanks') },
    buddy: { key: 'buddy', icon: Smile, tone: 'gold', title: t('time.wins.tab.buddy', 'Buddy'), caption: t('time.wins.buddy.pick_line', 'Pick the character that keeps you company. Your colleagues see it beside your name.') },
    rules: { key: 'rules', icon: HelpCircle, tone: 'neutral', title: t('time.wins.tab.rules', 'How it works'), caption: t('time.wins.tab.rules_line', 'How points are earned, and the Monday email') },
  }

  return (
    <div className="space-y-4">
      <SectionNav label={t('time.wins.sections', 'Achievements sections')} idPrefix={PREFIX} panelId={PANEL} sections={tabs.map(key => all[key])} value={tab} onChange={open} />
      <div id={PANEL} role="tabpanel" aria-labelledby={`${PREFIX}-${tab}`} className="space-y-4 animate-a-fade" key={tab}>
        {tab === 'week' && (
          <>
            {me ? <Hero data={data} me={me} /> : <Notice tone="info">{t('time.wins.not_on_team', 'You are not on the planner’s team list, so you collect no points.')}</Notice>}
            <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
              <RankingCard data={data} />
              {me && (
                <div className="min-w-0 space-y-4">
                  <BadgesCard data={data} me={me} />
                  <ThanksCard />
                </div>
              )}
            </div>
          </>
        )}
        {tab === 'buddy' && me && <BuddyPicker me={me} rules={data.rules} />}
        {tab === 'rules' && (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-start">
            <RulesCard data={data} />
            {me && <WeekEmailCard />}
          </div>
        )}
      </div>
    </div>
  )
}

/** My week: the points and the place, the week day by day, and today's goal. */
function Hero({ data, me }: { data: Recognition; me: RecognitionMe }) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const today = me.today
  const step = nextStep(today)
  const heights = dayHeights(me.days)
  const kind = lookOf(data, me)?.kind ?? null
  const mood = moodOf(today)
  const range = data.week ? `${dayLabel(data.week.from, lang)} – ${dayLabel(data.week.to, lang)}` : ''
  const best = bestDay(me)
  const fact = 'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs'
  const lastWeek = !me.last_week ? '' : me.last_week.rank !== null
    ? t('time.wins.last_week_place', 'Last week: {{count}} points, place {{rank}}', { count: me.last_week.points, rank: me.last_week.rank })
    : t('time.wins.last_week', 'Last week: {{count}} points', { count: me.last_week.points })
  const bestWords = !best ? '' : best.beaten
    ? t('time.wins.best.beaten', 'Your best day yet! The one to beat was {{count}} points.', { count: best.points })
    : t('time.wins.best.open', 'Best day to beat: {{count}} points ({{day}})', { count: best.points, day: dayLabel(best.date, lang) })
  // A tap on the character: it hops and a heart floats up (a small hello; nothing is sent or kept).
  const [pokes, setPokes] = useState(0)
  const headline = step.code === 'plan' ? t('time.wins.band.plan', 'Plan your day to start earning points')
    : step.code === 'goal' ? t('time.wins.band.goal_left', '{{count}} more tasks to reach today’s goal', { count: step.left })
      : step.code === 'sweep' ? t('time.wins.band.sweep_left', 'Finish the last {{count}} tasks for a clean sweep', { count: step.left })
        : t('time.wins.band.done', 'Everything planned is done. Great work!')
  const facts: { label: string; value: string }[] = [
    { label: t('time.wins.fact.done', 'Tasks finished'), value: String(me.week.done) },
    { label: t('time.wins.fact.important', 'High priority'), value: String(me.week.important) },
    { label: t('time.wins.fact.on_time', 'On time'), value: me.week.on_time_pct === null ? '—' : `${me.week.on_time_pct} %` },
    { label: t('time.wins.fact.goal_days', 'Days with the goal'), value: String(me.week.days_goal) },
  ]

  return (
    <section aria-label={t('time.wins.my_week', 'My week')} className="rounded-2xl border p-5 shadow-a-sm time-gold-border time-gold-wash">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:items-center">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-a-text-2">{t('time.wins.this_week', 'This week')}{range ? ` · ${range}` : ''}</p>
          <p className="mt-1 flex items-baseline gap-2">
            <span className="font-a-display text-6xl leading-none time-gold-figure"><CountUp value={me.week.points} /></span>
            <span className="text-sm font-semibold text-a-text-2">{t('time.wins.points_label', 'points')}</span>
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {me.week.rank !== null && me.week.of !== null && (
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-a-border bg-a-surface py-0.5 pl-0.5 pr-2.5 text-xs font-semibold text-a-text">
                <PlaceMark rank={me.week.rank} />{t('time.wins.place', 'Place {{rank}} of {{of}}', { rank: me.week.rank, of: me.week.of })}
              </span>
            )}
            <StreakChip streak={me.streak} />
          </div>
          {/* What to beat, each as a chip: last week's points and place, and the best day of the weeks behind. */}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {me.last_week && me.last_week.points > 0 && (
              <span data-last-week="" title={lastWeek} className={`${fact} bg-a-surface/70 text-a-text-2`}>
                <History size={13} aria-hidden />
                <span aria-hidden>{t('time.wins.short.last_week', 'Last week')} <b className="font-semibold text-a-text">{me.last_week.points}</b>{me.last_week.rank !== null && ` · #${me.last_week.rank}`}</span>
                <span className="sr-only">{lastWeek}</span>
              </span>
            )}
            {best && (
              <span data-best={best.beaten ? 'beaten' : 'open'} title={bestWords} className={`${fact} ${best.beaten ? 'font-semibold time-gold-soft' : 'bg-a-surface/70 text-a-text-2'}`}>
                <Zap size={13} aria-hidden />
                <span aria-hidden>{t('time.wins.short.best_day', 'Best day')} <b className="font-semibold text-a-text">{best.points}</b></span>
                <span className="sr-only">{bestWords}</span>
              </span>
            )}
          </div>
        </div>

        <ol className="flex h-36 items-end gap-2 sm:gap-3" aria-label={t('time.wins.week_days', 'This week, day by day')}>
          {me.days.map((day, i) => {
            const state = dotOf(day)
            const met = state === 'goal' || state === 'sweep'
            return (
              <li key={day.date} className="flex h-full min-w-8 flex-1 flex-col items-center justify-end gap-1 lg:w-10 lg:flex-none"
                aria-label={`${dayLabel(day.date, lang)}: ${t('time.wins.points', '{{count}} points', { count: day.points })}`}>
                <span aria-hidden className="grid h-4 place-items-center time-gold-text">
                  {state === 'sweep' ? <Star size={14} /> : state === 'goal' ? <Check size={14} /> : null}
                </span>
                <span aria-hidden className="text-xs font-semibold text-a-text-2">{day.future ? '' : day.points}</span>
                <span aria-hidden className="flex w-full flex-1 items-end">
                  <span className={`block w-full rounded-t-md time-rise-y ${met ? 'time-gold-fill' : 'bg-a-accent/45'} ${heights[i] === 0 ? 'opacity-40' : ''}`}
                    style={{ height: `${Math.max(4, heights[i])}%`, animationDelay: `${staggerDelay(i, 60)}ms` }} />
                </span>
                <span aria-hidden className={`text-xs ${day.date === data.today ? 'font-bold text-a-text' : 'text-a-text-2'}`}>{weekdayName(i + 1, lang)}</span>
              </li>
            )
          })}
        </ol>

        <div className="flex min-w-0 items-center gap-4 lg:justify-end">
          {kind ? (
            <button type="button" data-poke={pokes} onClick={() => setPokes(n => n + 1)}
              aria-label={t('time.wins.buddy.poke', 'Say hello to {{name}}', { name: t(`time.wins.buddy.name.${kind}`, BUDDY_NAMES[kind]) })}
              className="relative shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-a-accent">
              <span key={pokes} className={`block ${pokes > 0 ? 'time-buddy-poke' : ''}`}><GoalRing data={data} me={me} at="hero" /></span>
              {pokes > 0 && <span key={`heart-${pokes}`} aria-hidden className="pointer-events-none absolute -top-1 right-2 text-xl opacity-0 time-gold-text time-float-up">♥</span>}
            </button>
          ) : <GoalRing data={data} me={me} at="hero" />}
          {/* With a character, the words are what it says: a bubble with its tail towards it, opened by its call. */}
          <div data-says={kind ? mood : undefined} title={t('time.wins.band.today', 'Today: {{count}} points', { count: today.points })}
            className={kind ? 'min-w-0 px-3.5 py-2.5 time-bubble' : 'min-w-0'}>
            {today.goal_met && <p className="text-xs font-semibold uppercase tracking-wide time-gold-text">{t('time.wins.band.goal_met', 'Daily goal reached')}</p>}
            <p className="text-sm font-semibold text-a-text">
              {kind && <span className="time-gold-text">{t(`time.wins.buddy.say.${mood}`, BUDDY_SAYS[mood])} </span>}{headline}
            </p>
            <Link to="/time" className="mt-1 inline-flex items-center gap-1 text-sm font-semibold text-a-accent-text">{t('time.wins.open_day', 'Open my day')}<ArrowRight size={14} aria-hidden /></Link>
          </div>
        </div>
      </div>

      <LevelStrip data={data} me={me} />

      <dl className="mt-5 grid grid-cols-2 gap-3 border-t pt-4 time-gold-border sm:grid-cols-4">
        {facts.map(fact => (
          <div key={fact.label} className="min-w-0">
            <dt className="truncate text-xs text-a-text-2">{fact.label}</dt>
            <dd className="font-a-display text-2xl leading-tight text-a-text">{fact.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

/**
 * My level (Levels): every task I ever finished, the way to the next level, and the outfit the next one that brings
 * something will unlock for my character. Nothing on an answer without a level (an older server).
 */
function LevelStrip({ data, me }: { data: Recognition; me: RecognitionMe }) {
  const { t } = useTranslation()
  const words = useLevelWords()
  const level = levelOf(me)
  if (!level) return null
  const left = xpLeft(level)
  const look = lookOf(data, me)
  const next = look ? nextUnlock(data.rules, level.level) : null
  return (
    <div data-level={level.level} className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3 border-t pt-4 time-gold-border">
      <div className="flex min-w-0 flex-1 basis-64 items-center gap-3.5">
        <span aria-hidden className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-a-accent font-a-display text-2xl leading-none text-a-accent-ink shadow-a-sm">{level.level}</span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-a-text">{t('time.wins.level.now', 'Level {{level}} · {{name}}', { level: level.level, name: words.title(level.title) })}</p>
          <div aria-hidden className="mt-1.5 h-2 overflow-hidden rounded-full bg-a-surface-2">
            <span className="block h-full rounded-full bg-a-accent time-grow" style={{ width: `${barWidth(level.pct)}%` }} />
          </div>
          <p className="mt-1 text-xs text-a-text-2">
            {left === null
              ? t('time.wins.level.top', 'The highest level there is. {{count}} tasks finished so far.', { count: level.xp })
              : t('time.wins.level.left', '{{count}} more finished tasks to level {{next}}', { count: left, next: level.level + 1 })}
          </p>
        </div>
      </div>
      {look && next && (
        <div data-next-gear={next.gear} className="flex min-w-0 items-center gap-2.5">
          <span aria-hidden className="relative shrink-0 opacity-80">
            <Buddy kind={look.kind} gear={next.gear} size={46} still />
            <span className="absolute -bottom-0.5 -right-1 grid h-5 w-5 place-items-center rounded-full border border-a-border bg-a-surface text-a-text-2"><Lock size={11} /></span>
          </span>
          <p className="min-w-0 text-sm text-a-text-2">
            {t('time.wins.level.unlocks', 'Level {{level}} unlocks:', { level: next.level })} <span className="font-semibold text-a-text">{words.gear(next.gear)}</span>
          </p>
        </div>
      )}
    </div>
  )
}

const STEP_HEIGHT = { 1: 'h-24', 2: 'h-16', 3: 'h-11' } as const
const STEP_FILL = { 1: 'time-gold-fill', 2: 'time-silver-fill', 3: 'time-bronze-fill' } as const

/**
 * The ranking: this week's (with the team's shared goal over it), and — on a server that has the longer view — this
 * month's and the past weeks' podiums, opened by the pills and kept in the address (`?span=`). Each shows what the
 * organisation's choice lets the person see.
 */
function RankingCard({ data }: { data: Recognition }) {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const tabs = rankingTabs(data)
  const asked = params.get('span') as RankingTab | null
  const tab: RankingTab = asked !== null && tabs.includes(asked) ? asked : 'week'
  const history = useRecognitionHistory(tab !== 'week')
  const open = (next: RankingTab) => setParams(before => {
    const after = new URLSearchParams(before)
    if (next === 'week') after.delete('span')
    else after.set('span', next)
    return after
  }, { replace: true })
  const words: Record<RankingTab, { pill: string; title: string; line: string }> = {
    week: { pill: t('time.wins.span.week', 'This week'), title: t('time.wins.ranking', 'This week’s ranking'), line: t('time.wins.ranking_line', 'Monday to Sunday, by points. It starts again every week.') },
    month: { pill: t('time.wins.span.month', 'This month'), title: t('time.wins.month.title', 'This month’s ranking'), line: t('time.wins.month.line', 'From the first of the month to today, by points.') },
    past: { pill: t('time.wins.span.past', 'Past weeks'), title: t('time.wins.past.title', 'Past weeks'), line: t('time.wins.past.line', 'The winners of the weeks before this one.') },
  }

  return (
    <Card title={words[tab].title} icon={Trophy} tone="gold" description={words[tab].line}>
      {tabs.length > 1 && (
        <div className="mb-4">
          <Tabs label={t('time.wins.span.label', 'Which ranking')} items={tabs.map(key => ({ key, label: words[key].pill }))} value={tab} onChange={open} />
        </div>
      )}
      {tab === 'week' ? <WeekRanking data={data} /> : (
        <QueryState loading={history.isLoading} error={history.error} onRetry={history.refetch}>
          {history.data && (tab === 'month' ? <MonthRanking history={history.data} /> : <PastWeeks history={history.data} />)}
        </QueryState>
      )}
    </Card>
  )
}

/** The goal the whole team shares: this week's points together against last week's whole. */
function TeamStrip({ data }: { data: Recognition }) {
  const { t } = useTranslation()
  const team = teamView(data.team)
  if (!team) return null
  const words = team.last === null ? t('time.wins.team.points', '{{count}} points together', { count: team.points })
    : team.reached ? t('time.wins.team.beaten', '{{points}} points together. Last week: {{last}}.', { points: team.points, last: team.last })
      : t('time.wins.team.of', '{{points}} of {{last}} points together. {{count}} to go.', { points: team.points, last: team.last, count: team.left ?? 0 })
  return (
    <div data-team={team.reached ? 'reached' : team.last !== null ? 'open' : 'counting'}
      className={`mb-4 rounded-xl border p-3 ${team.reached ? 'time-gold-border time-gold-wash' : 'border-a-border bg-a-surface-2/50'}`}>
      <div className="flex items-center gap-3">
        <span aria-hidden className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${team.reached ? 'time-gold-fill' : 'bg-a-accent/15 text-a-accent-text'}`}>
          {team.reached ? <Sparkles size={17} className="time-pop" /> : <Users size={17} />}
        </span>
        <div className="min-w-0 flex-1" title={words}>
          <p className="text-sm font-semibold leading-snug text-a-text">
            {team.reached ? t('time.wins.team.reached', 'Team goal reached!')
              : team.last !== null ? t('time.wins.team.goal', 'Team goal: beat last week')
                : t('time.wins.team.title', 'The team this week')}
          </p>
          <p className="sr-only">{words}</p>
        </div>
        <span aria-hidden className={`shrink-0 whitespace-nowrap font-a-display text-xl leading-none ${team.reached ? 'time-gold-figure' : 'text-a-text'}`}>
          {team.points}{team.last !== null && <span className="text-sm text-a-text-2"> / {team.last}</span>}
        </span>
      </div>
      {team.pct !== null && (
        <div aria-hidden className="mt-2.5 h-2 overflow-hidden rounded-full bg-a-surface-2">
          <span className={`block h-full rounded-full time-grow ${team.reached ? 'time-gold-fill' : 'bg-a-accent'}`} style={{ width: `${barWidth(team.pct)}%` }} />
        </div>
      )}
    </div>
  )
}

/** The first three on their steps, the winner in the middle; a person's character stands on the step, else initials. */
function Podium({ flags, rows }: { flags: Pick<Recognition, 'buddies'>; rows: readonly PlaceRow[] }) {
  const { t } = useTranslation()
  const spots = podiumOf(rows)
  if (spots.length === 0) return null
  return (
    <ol className="mb-4 flex items-end justify-center gap-3 border-b border-a-border px-2 pt-1" aria-label={t('time.wins.podium', 'The top three')}>
      {spots.map(({ row, step }) => {
        const buddy = podiumBuddy(flags, row, step)
        return (
          <li key={row.person} className="flex w-24 min-w-0 flex-col items-center gap-1"
            aria-label={`${t('time.wins.place_n', 'Place {{rank}}', { rank: step })}: ${row.name}, ${t('time.wins.points', '{{count}} points', { count: row.points })}`}>
            {/* The winner's character is crowned and celebrating. */}
            {buddy ? <Buddy {...buddy} size={76} /> : (
              <>
                <span aria-hidden className="grid h-5 place-items-center time-gold-text">{step === 1 && <Crown size={18} className="time-pop" />}</span>
                <Avatar name={row.name} size="lg" tone={row.me ? 'accent' : 'neutral'} />
              </>
            )}
            <span aria-hidden className="w-full truncate text-center text-sm font-semibold text-a-text">{row.me ? t('time.wins.you', 'You') : firstName(row.name)}</span>
            <span aria-hidden className="text-xs font-semibold text-a-text-2">{row.points}</span>
            <span aria-hidden className={`grid w-full justify-center rounded-t-xl pt-1.5 text-lg font-bold time-rise-y ${STEP_FILL[step]} ${STEP_HEIGHT[step]}`}
              style={{ animationDelay: `${staggerDelay(3 - step, 140)}ms` }}>{step}</span>
          </li>
        )
      })}
    </ol>
  )
}

/** Everyone the person may see, their own row marked; a week's row also says the streak, the badges and places gained. */
function Rows({ flags, rows, label }: { flags: Pick<Recognition, 'buddies'>; rows: readonly (PlaceRow & Partial<Pick<RankRow, 'streak' | 'badges' | 'moved'>>)[]; label: string }) {
  const { t } = useTranslation()
  return (
    <ol className="space-y-1.5" aria-label={label}>
      {rows.map(row => {
        const look = lookOf(flags, row)
        const up = movedUp(row)
        const streak = row.streak ?? 0
        const badges = row.badges ?? 0
        return (
          <li key={row.person} data-me={row.me ? 'true' : undefined}
            className={`flex items-center gap-3 rounded-xl px-2.5 py-2 ${row.me ? 'bg-a-accent/10 ring-1 ring-a-accent/40' : ''}`}>
            <PlaceMark rank={row.rank} />
            {row.rank !== null && <span className="sr-only">{t('time.wins.place_n', 'Place {{rank}}', { rank: row.rank })}</span>}
            {look ? <Buddy kind={look.kind} gear={look.gear} size={34} still /> : <Avatar name={row.name} size="sm" />}
            <span className="min-w-0 flex-1">
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="truncate text-sm font-semibold text-a-text">{row.name}</span>
                {row.me && <Pill tone="accent">{t('time.wins.you', 'You')}</Pill>}
                {typeof row.level === 'number' && <LevelChip level={row.level} />}
                {up > 0 && (
                  <span data-moved={up} title={t('time.wins.moved', 'Up {{count}} places today', { count: up })}
                    className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-a-st-confirmed/12 px-1.5 text-xs font-bold leading-5 text-a-st-confirmed">
                    <ArrowUp size={12} aria-hidden /><span aria-hidden>{up}</span>
                    <span className="sr-only">{t('time.wins.moved', 'Up {{count}} places today', { count: up })}</span>
                  </span>
                )}
              </span>
              <span aria-hidden className="mt-1 block h-1.5 overflow-hidden rounded-full bg-a-surface-2">
                <span className="block h-full rounded-full time-grow time-gold-fill" style={{ width: `${shareOf(row.points, rows)}%` }} />
              </span>
            </span>
            {(streak >= 2 || badges > 0) && (
              <span className="hidden shrink-0 items-center gap-2.5 text-xs text-a-text-2 sm:flex">
                {streak >= 2 && (
                  <span className="inline-flex items-center gap-0.5" title={t('time.wins.streak', '{{count}} days in a row', { count: streak })}>
                    <Flame size={13} aria-hidden className="time-gold-text" />{streak}
                    <span className="sr-only">{t('time.wins.streak', '{{count}} days in a row', { count: streak })}</span>
                  </span>
                )}
                {badges > 0 && (
                  <span className="inline-flex items-center gap-0.5" title={t('time.wins.badges_n', '{{count}} badges', { count: badges })}>
                    <MedalIcon size={13} aria-hidden className="time-gold-text" />{badges}
                    <span className="sr-only">{t('time.wins.badges_n', '{{count}} badges', { count: badges })}</span>
                  </span>
                )}
              </span>
            )}
            <span className="shrink-0 text-right" title={`${t('time.wins.points', '{{count}} points', { count: row.points })} · ${t('time.wins.finished_n', '{{count}} finished', { count: row.done })}`}>
              <span aria-hidden className="block text-sm font-bold tabular-nums text-a-text">{row.points}</span>
              <span aria-hidden className="inline-flex items-center gap-0.5 text-xs tabular-nums text-a-text-2"><Check size={11} />{row.done}</span>
              <span className="sr-only">{t('time.wins.points', '{{count}} points', { count: row.points })}, {t('time.wins.finished_n', '{{count}} finished', { count: row.done })}</span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}

/** What a staff member reads where the organisation keeps places private. */
function PrivateNote() {
  const { t } = useTranslation()
  return (
    <div className="flex items-start gap-3 text-sm text-a-text-2">
      <Lock size={16} aria-hidden className="mt-0.5 shrink-0" />
      <p>{t('time.wins.private', 'Your organisation keeps the ranking private: everyone sees only their own points and badges.')}</p>
    </div>
  )
}

/** This week: the team's goal, the podium, then everyone the person may see. */
function WeekRanking({ data }: { data: Recognition }) {
  const { t } = useTranslation()
  const rows = data.ranking ?? []
  const view = rankingView(data)
  const hidden = data.hidden ?? 0
  return (
    <>
      <TeamStrip data={data} />
      {view === 'private' && <PrivateNote />}
      {view === 'empty' && <p className="text-sm text-a-text-2">{t('time.wins.ranking_empty', 'Nobody has points this week yet. Finish a planned task to open the ranking.')}</p>}
      {view === 'table' && (
        <>
          <Podium flags={data} rows={rows} />
          <Rows flags={data} rows={rows} label={t('time.wins.ranking', 'This week’s ranking')} />
          {hidden > 0 && <p className="mt-3 text-sm text-a-text-2">{t('time.wins.hidden', 'and {{count}} more colleagues', { count: hidden })}</p>}
          {rows.length === 1 && hidden === 0 && <p className="mt-3 text-sm text-a-text-2">{t('time.wins.alone', 'Nobody else has work in the planner this week yet.')}</p>}
        </>
      )}
    </>
  )
}

/** This month so far: the same table over a longer span. */
export function MonthRanking({ history }: { history: RecognitionHistory }) {
  const { t, i18n } = useTranslation()
  const month = history.month
  if (!month) return null
  const view = rankingView({ mode: history.mode, manager: history.manager, ranking: month.ranking })
  const mine = month.me
  return (
    <div data-span="month">
      <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-a-text-2">
        {dayLabel(month.from, i18n.language)} – {dayLabel(month.to, i18n.language)}
        {month.team !== null && <span> · {t('time.wins.month.team', 'the team: {{count}} points', { count: month.team })}</span>}
      </p>
      {view === 'private' && (
        <>
          <PrivateNote />
          {mine && <p className="mt-3 text-sm font-semibold text-a-text">{t('time.wins.month.mine', 'Your month so far: {{count}} points', { count: mine.points })}</p>}
        </>
      )}
      {view === 'empty' && <p className="text-sm text-a-text-2">{t('time.wins.month.empty', 'Nobody has points this month yet.')}</p>}
      {view === 'table' && (
        <>
          <Podium flags={history} rows={month.ranking} />
          <Rows flags={history} rows={month.ranking} label={t('time.wins.month.title', 'This month’s ranking')} />
          {month.hidden > 0 && <p className="mt-3 text-sm text-a-text-2">{t('time.wins.hidden', 'and {{count}} more colleagues', { count: month.hidden })}</p>}
        </>
      )}
    </div>
  )
}

/** The weeks before this one, the newest first: each one's first three, the team's whole and my own place. */
export function PastWeeks({ history }: { history: RecognitionHistory }) {
  const { t, i18n } = useTranslation()
  const weeks = pastWeeks(history)
  if (weeks.length === 0) {
    return <p data-span="past" className="text-sm text-a-text-2">{t('time.wins.past.empty', 'No earlier week with points yet. A week appears here once it is over.')}</p>
  }
  return (
    <ol data-span="past" className="space-y-2.5" aria-label={t('time.wins.past.title', 'Past weeks')}>
      {weeks.map((week, i) => (
        <li key={week.from} data-week={week.from} className="rounded-xl border border-a-border p-3 animate-a-rise" style={{ animationDelay: `${staggerDelay(i)}ms` }}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <h3 className="text-sm font-semibold text-a-text">{dayLabel(week.from, i18n.language)} – {dayLabel(week.to, i18n.language)}</h3>
            {week.team !== null && <span className="text-xs text-a-text-2">{t('time.wins.past.team', 'The team: {{count}} points', { count: week.team })}</span>}
          </div>
          {week.podium.length > 0 && (
            <ol className="mt-2 flex flex-wrap gap-1.5" aria-label={t('time.wins.podium', 'The top three')}>
              {week.podium.map(row => <PlaceChip key={row.person} flags={history} row={row} />)}
            </ol>
          )}
          {week.me && (
            <p className="mt-2 text-xs text-a-text-2">
              {week.me.rank !== null && week.me.of !== null
                ? t('time.wins.past.mine_place', 'You: {{count}} points, place {{rank}} of {{of}}', { count: week.me.points, rank: week.me.rank, of: week.me.of })
                : t('time.wins.past.mine', 'You: {{count}} points', { count: week.me.points })}
            </p>
          )}
        </li>
      ))}
    </ol>
  )
}

/** My badges: the earned ones in gold first, then the ones still to earn with how far each has got. */
function BadgesCard({ data, me }: { data: Recognition; me: RecognitionMe }) {
  const { t } = useTranslation()
  const words = useBadgeWords(data.rules)
  const badges = sortBadges(me.badges)
  // The one nearest to being earned that something already counts towards: the next to go for.
  const next = nextBadge(me.badges)?.code ?? null
  const upNext = badges.find(badge => badge.code === next) ?? null
  return (
    <Card title={t('time.wins.badges', 'Badges')} icon={Award} tone="gold" hint={`${earnedCount(badges)} / ${badges.length}`}
      description={t('time.wins.badges_line', '{{earned}} of {{total}} earned. They are earned anew every week.', { earned: earnedCount(badges), total: badges.length })}>
      {/* The one to go for, in words: what it takes and how far it has got. */}
      {upNext && (
        <div data-next-badge={upNext.code} className="mb-3 flex items-center gap-3 rounded-xl border border-a-accent/50 bg-a-accent/5 p-2.5">
          <Medal code={upNext.code} earned={false} size="sm" />
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
              <span className="text-xs font-semibold uppercase tracking-wide text-a-accent-text">{t('time.wins.next_badge', 'Next up')}</span>
              <span className="font-semibold text-a-text">{words.name(upNext.code)}</span>
            </p>
            <p className="text-xs text-a-text-2">{words.hint(upNext.code, upNext.need)}</p>
          </div>
          <span className="shrink-0 text-sm font-semibold tabular-nums text-a-text">
            <span aria-hidden>{upNext.have}/{upNext.need}</span>
            <span className="sr-only">{t('time.wins.progress', '{{have}} of {{need}}', { have: upNext.have, need: upNext.need })}</span>
          </span>
        </div>
      )}
      {/* Every badge as its medal, its name and how far it is; how to earn one shows when it is pointed at, focused or tapped. */}
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-3 xl:grid-cols-4">
        {badges.map((badge, i) => (
          <Tipped key={badge.code} as="li" data-badge={badge.code} data-earned={badge.earned ? 'true' : 'false'} data-next={badge.code === next ? 'true' : undefined}
            style={{ animationDelay: `${staggerDelay(i)}ms` }} align={i % 3 === 2 ? 'right' : 'left'} text={words.hint(badge.code, badge.need)}
            className={`flex min-w-0 flex-col items-center gap-1 rounded-2xl border px-2 py-2.5 text-center animate-a-rise ${badge.earned ? 'time-gold-border time-gold-wash' : badge.code === next ? 'border-a-accent/60 bg-a-accent/5' : 'border-a-border bg-a-surface'}`}>
            <Medal code={badge.code} earned={badge.earned} size="md" />
            <span className="text-xs font-semibold leading-snug text-a-text">{words.name(badge.code)}</span>
            {badge.earned ? (
              <span className="mt-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold time-gold-soft"><Check size={12} aria-hidden /><span className="sr-only">{t('time.wins.earned', 'Earned')}</span></span>
            ) : (
              <span className="mt-auto block w-full pt-0.5">
                <span aria-hidden className="block h-1.5 overflow-hidden rounded-full bg-a-surface-2">
                  <span className="block h-full rounded-full bg-a-accent time-grow" style={{ width: `${barWidth(badgePct(badge))}%` }} />
                </span>
                <span className="mt-0.5 block text-xs font-semibold tabular-nums text-a-text-2">
                  <span aria-hidden>{badge.have}/{badge.need}</span>
                  <span className="sr-only">{t('time.wins.progress', '{{have}} of {{need}}', { have: badge.have, need: badge.need })}</span>
                </span>
              </span>
            )}
          </Tipped>
        ))}
      </ul>
    </Card>
  )
}

/**
 * My own switch for last week in short by email on Mondays (2026-11-29): off unless I switch it on, sent to my
 * account's address, and only when last week left something to tell (`php artisan time:send-week-email`).
 */
function WeekEmailCard() {
  const { t } = useTranslation()
  const boot = useBoot()
  const toast = useToast()
  const client = useQueryClient()
  const on = boot.staff.week_email
  const save = useMutation({
    mutationFn: (next: boolean) => timeApi.weekEmail(next),
    onSuccess: () => { void client.invalidateQueries({ queryKey: ['time'] }); toast(t('time.common.saved', 'Saved')) },
    onError: error => toast(errorText(t, error), 'danger'),
  })
  // An older answer does not say: nothing to switch that could not be saved.
  if (on === undefined) return null
  return (
    <Card title={t('time.wins.email.title', 'Monday email')} icon={Mail} tone="gold" description={t('time.wins.email.line', 'Last week in short, in your inbox.')}>
      <div data-week-email={on ? 'on' : 'off'}>
        <Toggle checked={on} disabled={save.isPending} onChange={next => save.mutate(next)}
          label={t('time.wins.email.toggle', 'Email me last week in short on Mondays')}
          tip={t('time.wins.email.hint', 'Your points and place, the winners and the team’s week, to your account’s address on Monday morning. Only when there is something to tell.')} />
      </div>
    </Card>
  )
}

/** How points are earned: the server's own figures, for a task and for a day. */
function RulesCard({ data }: { data: Recognition }) {
  const { t } = useTranslation()
  const rules = data.rules
  const rows = ruleRows(rules)
  if (!rules || rows.length === 0) return null
  // The daily goal's sentence names the person's own goal where a manager gave them one.
  const vars = { cap: rules.points.time_cap ?? 0, goal: data.me?.today.goal ?? rules.daily_goal, share: rules.planned_share }
  const list = (kind: RuleRow['kind']) => (
    <ul className="mt-2 space-y-2">
      {rows.filter(row => row.kind === kind).map(row => (
        <li key={row.code} className="flex items-start gap-3">
          <span className="min-w-12 shrink-0 rounded-full px-2 py-0.5 text-center text-xs font-bold time-gold-soft">+{row.points}</span>
          <span className="text-sm text-a-text">{t(`time.wins.rule.${row.code}`, RULE_WORDS[row.code], vars)}</span>
        </li>
      ))}
    </ul>
  )
  return (
    <Card title={t('time.wins.rules', 'How points are earned')} icon={Star} tone="gold"
      description={t('time.wins.rules_line', 'For finishing what was planned, and for a day that went to plan.')}>
      <div className="space-y-5">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-a-text-2">{t('time.wins.rules_task', 'For a finished task')}</h3>
          {list('task')}
        </div>
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-a-text-2">{t('time.wins.rules_day', 'For a day')}</h3>
          {list('day')}
        </div>
      </div>
      <p className="mt-4 text-sm text-a-text-2">
        {t('time.wins.rules_note', 'Points follow your tasks as they are now: a task set back to not done gives its points back. The best {{cap}} tasks of a day count.', { cap: rules.day_task_cap })}
      </p>
      {rules.gear && (
        <p className="mt-2 text-sm text-a-text-2">
          {t('time.wins.rules_level', 'Your level grows with every task you ever finished (up to {{cap}} a day) and never starts again.', { cap: rules.day_task_cap })}
        </p>
      )}
    </Card>
  )
}
