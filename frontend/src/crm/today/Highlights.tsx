import { useEffect, useState, type FocusEvent } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { LucideIcon } from 'lucide-react'
import { ArrowRight, CalendarDays, ChevronLeft, ChevronRight, Hourglass, Medal, Megaphone, Sparkles, Trophy, Zap } from 'lucide-react'
import { Skeleton } from '../../workspace/ui/Skeleton'
import { count, dayLabel } from '../lib/format'
import { motionOk } from '../lib/motion'
import type { Home, HomeHighlight } from '../lib/types'
import { useRecords } from '../lib/useRecords'
import { sourceLabel } from '../leads/leadWords'
import { Card } from '../ui/Card'
import { IconButton } from '../ui/IconButton'
import type { Tone } from '../ui/tones'
import { averageWord, highlightsOf, highlightTo, isoWeekdayName, rotates, ROTATE_MS, turn, usualWord } from './homeLogic'
import { AllClear, MODULE, ModuleState, TEXT_LINK } from './parts'

const LOOK: Record<HomeHighlight['code'], { icon: LucideIcon; tone: Tone }> = {
  wins_week: { icon: Trophy, tone: 'success' },
  today_vs_usual: { icon: Zap, tone: 'accent' },
  record_day: { icon: Medal, tone: 'pending' },
  top_source: { icon: Megaphone, tone: 'progress' },
  busiest_weekday: { icon: CalendarDays, tone: 'ai' },
  stale_leads: { icon: Hourglass, tone: 'danger' },
}
/** A tone as ink alone (the slide's icon sits on the plain surface). */
const TONE_INK: Record<Tone, string> = {
  neutral: 'text-a-text-2', accent: 'text-a-accent-text', pending: 'text-a-st-pending', progress: 'text-a-st-progress',
  success: 'text-a-st-confirmed', danger: 'text-a-danger', ai: 'crm-ai-text',
}

/**
 * Highlights (round 6): what the server found worth telling (CrmHome's codes, each with its own numbers), one card at
 * a time. They take turns every seven seconds — never for a device that asked for less motion, and not while someone
 * points at one or has the focus in it; the dots and the arrows always work.
 */
export function Highlights({ home, loading, error, onRetry, lang }: { home: Home | undefined; loading: boolean; error: unknown; onRetry: () => void; lang: string }) {
  const { t } = useTranslation()
  const list = highlightsOf(home?.highlights)
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  // Each time the cards are let go the stay starts again, and so does the line that shows it.
  const [stay, setStay] = useState(0)
  const at = Math.min(index, Math.max(0, list.length - 1))
  const auto = rotates({ count: list.length, paused, motion: motionOk() })
  // The line that shows how long a card stays is there only where cards take turns at all (never under reduced motion).
  const turns = rotates({ count: list.length, paused: false, motion: motionOk() })

  useEffect(() => {
    if (!auto) return
    const id = window.setTimeout(() => setIndex(turn(at, list.length, 1)), ROTATE_MS)
    return () => window.clearTimeout(id)
  }, [auto, at, list.length, stay])

  const hold = () => setPaused(true)
  const letGo = () => { setPaused(false); setStay(n => n + 1) }
  const onBlur = (e: FocusEvent<HTMLDivElement>) => { if (!e.currentTarget.contains(e.relatedTarget)) letGo() }
  const go = (next: number) => { setIndex(next); setStay(n => n + 1) }
  const title = t('crm.today.highlight.title', 'Highlights')
  const current = list[at]

  return (
    <Card title={title} icon={Sparkles} hue="violet" fill className={MODULE}
      description={t('crm.today.highlight.line', 'What stands out in your leads, deals and chats right now.')}
      hint={list.length > 1 ? `${at + 1}/${list.length}` : undefined}
      action={list.length > 1 ? (
        <>
          <IconButton icon={ChevronLeft} size="sm" label={t('crm.today.highlight.previous', 'Previous highlight')} onClick={() => go(turn(at, list.length, -1))} />
          <IconButton icon={ChevronRight} size="sm" label={t('crm.today.highlight.next', 'Next highlight')} onClick={() => go(turn(at, list.length, 1))} />
        </>
      ) : undefined}>
      <ModuleState loading={loading} error={home ? null : error} onRetry={onRetry} skeleton={<Skeleton className="h-40 w-full rounded-xl" />}>
        {!current
          ? <AllClear title={t('crm.today.highlight.none', 'Nothing stands out yet')} />
          : (
            <div role="group" aria-roledescription={t('crm.today.highlight.carousel', 'carousel')} aria-label={title} data-paused={paused || undefined}
              onPointerEnter={hold} onPointerLeave={letGo} onFocus={hold} onBlur={onBlur} className="flex min-h-[13rem] flex-1 flex-col">
              <div aria-live={paused ? 'polite' : 'off'} className="flex flex-1 flex-col">
                <Slide key={current.code} highlight={current} days={home?.days ?? 30} lang={lang} />
              </div>
              {list.length > 1 && (
                <div className="mt-3 space-y-2">
                  <div className="flex items-center gap-1.5">
                    {list.map((h, i) => (
                      <button key={h.code} type="button" aria-current={i === at ? 'true' : undefined} onClick={() => go(i)}
                        aria-label={t('crm.today.highlight.go', 'Highlight {{n}} of {{total}}', { n: i + 1, total: list.length })}
                        className="grid h-6 w-5 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-a-accent">
                        <span className={`block h-1.5 rounded-full transition-all ${i === at ? 'w-5 crm-ai-fill' : 'w-1.5 bg-a-text-2/40'}`} />
                      </button>
                    ))}
                  </div>
                  {turns && (
                    <span aria-hidden className="block h-0.5 overflow-hidden rounded-full bg-a-surface-2">
                      {auto && <span key={`${at}-${stay}`} className="crm-home-timer rounded-full" />}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
      </ModuleState>
    </Card>
  )
}

/** One highlight: its icon, the figure as a headline, one sentence with the numbers behind it, and the way to it. */
function Slide({ highlight: h, days, lang }: { highlight: HomeHighlight; days: number; lang: string }) {
  const { t } = useTranslation()
  const records = useRecords()
  const { icon: Icon, tone } = LOOK[h.code]
  let headline = ''
  let sentence = ''
  let link = t('crm.today.highlight.see_leads', 'See the leads')
  let to = highlightTo(h, days)

  switch (h.code) {
    case 'wins_week':
      headline = t('crm.today.highlight.wins_week.title', 'Won in the last 7 days: {{count}}', { count: h.count })
      sentence = h.lead?.name
        ? t('crm.today.highlight.wins_week.latest', 'The latest: {{name}}.', { name: h.lead.name })
        : t('crm.today.highlight.wins_week.line', 'Every one of them is among your deals.')
      link = h.lead ? t('crm.today.highlight.wins_week.open', 'Open the latest') : t('crm.today.highlight.see_deals', 'See the deals')
      if (h.lead) to = records.href('lead', h.lead.id)
      break
    case 'today_vs_usual':
      headline = t('crm.today.highlight.today_vs_usual.title', 'New leads today: {{count}}', { count: h.today })
      sentence = usualWord(h.today, h.usual) === 'ahead'
        ? t('crm.today.highlight.today_vs_usual.ahead', 'Already ahead of this weekday’s average over the last {{weeks}} weeks: {{usual}}.', { weeks: h.weeks, usual: averageWord(h.usual, lang) })
        : t('crm.today.highlight.today_vs_usual.so_far', 'This weekday brings {{usual}} on average over the last {{weeks}} weeks, and the day is not over.', { weeks: h.weeks, usual: averageWord(h.usual, lang) })
      break
    case 'record_day':
      headline = t('crm.today.highlight.record_day.title', 'Best day for new leads: {{count}}', { count: h.count })
      sentence = h.is_today
        ? t('crm.today.highlight.record_day.today', 'That is today: the most in these {{days}} days.', { days })
        : t('crm.today.highlight.record_day.line', '{{date}} brought the most in these {{days}} days.', { date: dayLabel(h.date, lang), days })
      break
    case 'top_source':
      headline = t('crm.today.highlight.top_source.title', '{{share}} % of new leads: {{source}}', { source: sourceLabel(t, h.source), share: h.share })
      sentence = t('crm.today.highlight.top_source.line', '{{count}} of the {{total}} new leads of these {{days}} days came from this source.', { count: h.count, total: count(h.total, lang), days })
      link = t('crm.today.highlight.top_source.open', 'See these leads')
      break
    case 'busiest_weekday':
      headline = t('crm.today.highlight.busiest_weekday.title', 'Busiest day: {{weekday}}', { weekday: isoWeekdayName(h.weekday, lang) })
      sentence = t('crm.today.highlight.busiest_weekday.line', '{{count}} of the {{total}} new leads of the last {{weeks}} weeks came in on that day.', { count: h.count, total: count(h.total, lang), weeks: h.weeks })
      link = t('crm.today.highlight.open_insights', 'Open Insights')
      break
    case 'stale_leads':
      headline = t('crm.today.highlight.stale_leads.title', 'Quiet for {{days}} days or more: {{count}}', { days: h.days, count: h.count })
      sentence = t('crm.today.highlight.stale_leads.line', 'Open leads with nothing new for {{days}} days. A short message often brings one back.', { days: h.days })
      link = t('crm.today.highlight.stale_leads.open', 'See which')
      break
  }

  return (
    <div data-highlight={h.code} className="crm-home-slide relative flex flex-1 flex-col justify-center overflow-hidden rounded-2xl bg-a-surface-2 p-4 @[36rem]:p-5">
      {/* The same icon, large and faint, behind the words. */}
      <span aria-hidden className={`pointer-events-none absolute -bottom-6 -right-5 opacity-10 ${TONE_INK[tone]}`}><Icon strokeWidth={1.5} className="h-24 w-24 @[36rem]:h-32 @[36rem]:w-32" /></span>
      <div className="relative flex items-start gap-3.5">
        <span aria-hidden className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-a-surface ${TONE_INK[tone]}`}><Icon size={22} /></span>
        <div className="min-w-0">
          <p className="font-a-display text-[26px] leading-[1.15] text-a-text">{headline}</p>
          <p className="mt-1.5 text-sm leading-snug text-a-text-2">{sentence}</p>
          <Link to={to} className={`${TEXT_LINK} mt-3`}>{link}<ArrowRight size={14} aria-hidden /></Link>
        </div>
      </div>
    </div>
  )
}
