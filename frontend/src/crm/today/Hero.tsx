import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { LucideIcon } from 'lucide-react'
import { CalendarCheck, CalendarClock, CalendarPlus, Check, CheckSquare, History, MapPin, MessageCircle, Monitor, UserPlus } from 'lucide-react'
import { WeatherIcon } from '../../components/WeatherIcon'
import { useNow } from '../../hooks/useNow'
import { degrees, weatherKind, weatherWords, type Pulse } from '../../lib/venuePulse'
import { Button } from '../../workspace/ui/Button'
import { Skeleton } from '../../workspace/ui/Skeleton'
import { useMedia } from '../../workspace/lib/useMedia'
import { useBoot } from '../CrmProvider'
import { count, timeAgo } from '../lib/format'
import type { Home, Today } from '../lib/types'
import { useRecords } from '../lib/useRecords'
import { Ring } from '../ui/motion'
import { TONE_CHIP, type Tone } from '../ui/tones'
import { clockZone, dayChips, dayRing, heroClock, sinceLine, type DayChip } from './homeLogic'
import { firstName, greetingOf, venueClock, type NeedTab } from './todayLogic'

const CHIP_ICON: Record<NeedTab, LucideIcon> = { chats: MessageCircle, follow_ups: CalendarClock, tasks: CheckSquare }
const CHIP_TONE: Record<DayChip['tone'], Tone> = { clear: 'success', pending: 'pending', danger: 'danger' }
const PILL = 'inline-flex min-h-10 items-center gap-2 rounded-full border border-a-border bg-a-surface px-3 text-sm font-semibold text-a-text shadow-a-sm transition-colors hover:bg-a-surface-2 focus-visible:outline-2 focus-visible:outline-a-accent'

/**
 * The home screen's first panel (round 6, owner 2026-12-05): the venue's day and a clock that ticks in the pulse's zone
 * (`clockZone`: the place's own for a venue that named none, the bootstrap's until the pulse answers), good
 * morning by that clock, what came in since the last visit, the state of the day as chips that open their tab of
 * "Needs you now", the ring of your own day, and the ways to add. Behind it a slow aurora of the accent and the AI's
 * violet (still for a device that asked for less motion). The counts are CrmToday's and CrmHome's; the place and the
 * weather are the pulse's, and the panel stands without them.
 */
export function Hero({ today, todayLoading, home, homeLoading, pulse, pulseLoading = false, onNeed }: {
  today: Today | undefined
  todayLoading: boolean
  home: Home | undefined
  homeLoading: boolean
  pulse: Pulse | undefined
  /** The pulse is being asked and has never answered or failed: the clock waits for its zone rather than show another's time first. */
  pulseLoading?: boolean
  onNeed: (tab: NeedTab) => void
}) {
  const { t, i18n } = useTranslation()
  const boot = useBoot()
  const records = useRecords()
  const lang = i18n.language
  const zone = clockZone(pulse, boot.venue.timezone)
  const now = useNow(1000)
  const clock = heroClock(now, zone, lang)
  // A phone greets without the name and leaves adding to the frame's New button, so the greeting is never cut.
  const phone = useMedia('(max-width: 639px)')
  const name = phone ? '' : firstName(boot.staff.name)
  const greeting = greetingOf(venueClock(now, zone).hour)
  const hello = !name
    ? (greeting === 'morning' ? t('crm.today.hello.morning', 'Good morning') : greeting === 'afternoon' ? t('crm.today.hello.afternoon', 'Good afternoon') : t('crm.today.hello.evening', 'Good evening'))
    : greeting === 'morning' ? t('crm.today.greeting.morning', 'Good morning, {{name}}', { name })
    : greeting === 'afternoon' ? t('crm.today.greeting.afternoon', 'Good afternoon, {{name}}', { name })
    : t('crm.today.greeting.evening', 'Good evening, {{name}}', { name })
  const since = sinceLine(home?.since, now)
  const labels: Record<NeedTab, string> = {
    chats: t('crm.today.tab_chats', 'Chats waiting'),
    follow_ups: t('crm.today.tab_follow_ups', 'Follow-ups'),
    tasks: t('crm.today.tab_tasks', 'Your tasks'),
  }

  return (
    <section className="crm-home-hero animate-a-rise shadow-a-sm" aria-label={t('crm.today.hero_label', 'Your day at a glance')}>
      <div className="crm-home-aurora" aria-hidden><i /><i /><i /></div>
      <div className="relative grid gap-5 p-4 @[36rem]:p-6 @[58rem]:grid-cols-[minmax(0,1fr)_auto] @[58rem]:items-center @[58rem]:gap-8 @[58rem]:p-7">
        <div className="min-w-0 space-y-4">
          <div>
            <p className="crm-home-soft text-xs font-semibold uppercase tracking-[0.14em]">{clock.date}</p>
            <h1 className="mt-1 font-a-display text-[30px] font-normal leading-[1.1] text-a-text @[36rem]:text-[36px] @[58rem]:text-[42px]">{hello}</h1>
            {since && (
              <p className="crm-home-soft mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                <History size={14} aria-hidden className="shrink-0" />
                <span>{t('crm.today.since', 'Since your last visit, {{ago}}:', { ago: timeAgo(since.at, lang, now) })}</span>
                <span className="font-semibold text-a-text">
                  {[
                    since.leads > 0 && t('crm.today.since_leads', 'leads +{{count}}', { count: since.leads }),
                    since.chats > 0 && t('crm.today.since_chats', 'chats +{{count}}', { count: since.chats }),
                    since.won > 0 && t('crm.today.since_won', 'won {{count}}', { count: since.won }),
                  ].filter(Boolean).join(' · ')}
                </span>
              </p>
            )}
          </div>

          {/* The state of the day: each chip opens its tab of "Needs you now" and brings it into view. */}
          <div role="group" aria-label={t('crm.today.state_label', 'The state of your day')} className="flex flex-wrap gap-2">
            {today
              ? dayChips(today).map(chip => {
                const Icon = chip.tone === 'clear' ? Check : CHIP_ICON[chip.tab]
                const tone = CHIP_TONE[chip.tone]
                return (
                  <button key={chip.tab} type="button" data-need={chip.tab} onClick={() => onNeed(chip.tab)} className={`${PILL} pl-2 font-medium`}
                    title={t('crm.today.chip_open', 'Show {{name}}', { name: labels[chip.tab] })}>
                    <span aria-hidden className={`grid h-6 w-6 shrink-0 place-items-center rounded-full ${TONE_CHIP[tone]}`}><Icon size={13} /></span>
                    <span>{labels[chip.tab]}</span>
                    <span className={`min-w-6 rounded-full px-1.5 text-center text-xs font-semibold leading-5 tabular-nums ${chip.count > 0 ? TONE_CHIP[tone] : 'bg-a-surface-2 text-a-text-2'}`}>{count(chip.count, lang)}</span>
                  </button>
                )
              })
              : todayLoading && [0, 1, 2].map(i => <Skeleton key={i} className="h-10 w-36 rounded-full" />)}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!phone && (
              <>
                <Button onClick={() => records.create('lead')} className="min-h-10"><UserPlus size={15} aria-hidden />{t('crm.today.add_lead', 'Add a lead')}</Button>
                <button type="button" onClick={() => records.create('task')} className={PILL}><CalendarPlus size={15} aria-hidden />{t('crm.today.add_task', 'Add a task')}</button>
              </>
            )}
            <Link to="/crm/team" className={PILL}><Monitor size={15} aria-hidden />{t('crm.team.title')}</Link>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-4 @[58rem]:flex-nowrap @[58rem]:gap-8">
          <YourDay home={home} loading={homeLoading} />
          <div className="min-w-0">
            {pulseLoading && !pulse
              ? <Skeleton className="h-[44px] w-44 rounded-xl @[58rem]:h-[60px] @[58rem]:w-60" />
              : (
                <p className="flex items-baseline gap-1.5 font-a-display leading-none text-a-text">
                  <span className="sr-only">{t('crm.today.clock_label', 'The time now: {{time}}', { time: clock.time })}</span>
                  <span aria-hidden className="text-[44px] tabular-nums @[58rem]:text-[60px]">{clock.time}</span>
                  <span aria-hidden key={clock.seconds} className="crm-home-tick crm-home-soft text-[18px] tabular-nums @[58rem]:text-[20px]">{clock.seconds}</span>
                </p>
              )}
            <Place pulse={pulse} zone={zone} />
          </div>
        </div>
      </div>
    </section>
  )
}

/** Where the clock is, and the weather there when it is known. */
function Place({ pulse, zone }: { pulse: Pulse | undefined; zone: string }) {
  const { t } = useTranslation()
  const place = pulse?.place?.name ?? (zone.includes('/') ? zone.split('/').pop()!.replace(/_/g, ' ') : zone)
  const weather = pulse?.weather ?? null
  const words = weatherWords(weather?.current.code)
  return (
    <p className="crm-home-soft mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span className="inline-flex items-center gap-1"><MapPin size={13} aria-hidden />{place}</span>
      {weather && weather.current.temp !== null && (
        <span className="inline-flex items-center gap-1.5">
          <WeatherIcon kind={weatherKind(weather.current.code)} night={!weather.current.is_day} size={22} />
          <span className="font-semibold tabular-nums text-a-text">{degrees(weather.current.temp)}</span>
          <span>{t(`workspace.pulse.weather.${words.key}`, words.en)}</span>
        </span>
      )}
    </p>
  )
}

/** Your own day as a ring: tasks done today of those done and still due; a tick and a few sparks when all are done. */
function YourDay({ home, loading }: { home: Home | undefined; loading: boolean }) {
  const { t } = useTranslation()
  const box = 'flex items-center gap-3 rounded-2xl border border-a-border bg-a-surface px-3 py-2.5 shadow-a-sm'
  if (!home) {
    // A read that failed leaves the ring out; the rest of the panel stands.
    return loading ? <Skeleton className="h-[5.5rem] w-48 rounded-2xl" /> : null
  }
  const ring = dayRing(home.my_day)
  const title = t('crm.today.my_day', 'Your day')
  const words = ring.state === 'none' ? t('crm.today.my_day_none', 'No tasks due today')
    : ring.state === 'complete' ? t('crm.today.my_day_complete', 'All done: {{total}}', { total: ring.total })
    : t('crm.today.my_day_open', '{{done}} of {{total}} done', { done: ring.done, total: ring.total })
  return (
    <div className={box} data-day={ring.state}>
      <Ring value={ring.share} size={66} stroke={7} tone={ring.state === 'complete' ? 'success' : 'accent'} label={`${title}: ${words}`}>
        {ring.state === 'complete'
          ? (
            <>
              <span className="crm-home-burst"><i /><i /><i /><i /><i /><i /><i /><i /></span>
              <Check size={26} strokeWidth={3} className="crm-home-pop text-a-st-confirmed" />
            </>
          )
          : ring.state === 'none'
            ? <CalendarCheck size={22} className="text-a-text-2" />
            : <span className="font-a-display text-[18px] leading-none text-a-text">{ring.share} %</span>}
      </Ring>
      <div className="min-w-0">
        <p className="text-xs font-medium text-a-text-2">{title}</p>
        <p className="text-sm font-semibold leading-snug text-a-text">{words}</p>
      </div>
    </div>
  )
}
