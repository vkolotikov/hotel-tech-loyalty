import { useEffect, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight, Rocket, Sun } from 'lucide-react'
import { Skeleton } from '../../workspace/ui/Skeleton'
import { useBoot } from '../CrmProvider'
import { crmApi } from '../lib/api'
import { motionOk } from '../lib/motion'
import { periodOf, type Period } from '../insights/insightsMath'
import { Card } from '../ui/Card'
import { Page } from '../ui/Page'
import { Rise } from '../ui/motion'
import { TaskOpen } from '../tasks/TaskOpen'
import { ChatWeek, NewLeads, TeamActivity } from './Feeds'
import { Hero } from './Hero'
import { Highlights } from './Highlights'
import { DAYS_PARAM, seenStore, visit } from './homeLogic'
import { KpiStrip } from './KpiStrip'
import { LiveNow, PipelineCard } from './LiveNow'
import { Momentum } from './Momentum'
import { NEEDS_ID, NeedsNow } from './NeedsNow'
import { MODULE, ModuleState, RowsSkeleton } from './parts'
import { NEED_PARAM, type NeedTab } from './todayLogic'
import './home.css'

/**
 * The CRM's home screen (2026-11-07 as Today; round 6, owner 2026-12-05: "much modern, animated, interesting,
 * interactive valuable home screen … full width … KPI and usefull info"). In reading order: the hero (the venue's day
 * and clock, the state of the day, your own day); the period's six figures; what needs you now beside what is live and
 * the open pipeline; the period day by day beside what stands out; then the team's activity, the new leads and the
 * website chat's week. The page lays itself out on its own width (three columns of modules from about 1500 px, two
 * from about 1000, one on a phone). Every figure is the server's (CrmToday, CrmHome, CrmActivityFeed); each module
 * has its own loading and failure, so one read that fails never takes the page down.
 */
export function TodayPage() {
  const { t, i18n } = useTranslation()
  const boot = useBoot()
  const lang = i18n.language
  const zone = boot.venue.timezone
  const currency = boot.venue.currency
  const [search, setSearch] = useSearchParams()
  const days = periodOf(search.get(DAYS_PARAM))
  // The last visit, read once when the page opens: the sitting it belongs to decides what "since" is asked about.
  const [seen] = useState(() => visit(seenStore.read(), new Date()))
  const [openTask, setOpenTask] = useState<number | null>(null)

  const today = useQuery({ queryKey: ['crm', 'today'], queryFn: crmApi.today, staleTime: 20_000, refetchInterval: 60_000 })
  const home = useQuery({
    queryKey: ['crm', 'home', days, seen.since], queryFn: () => crmApi.home(days, seen.since),
    staleTime: 60_000, refetchInterval: 5 * 60_000, placeholderData: keepPreviousData,
  })
  // The venue's place and weather (2026-11-09); the page stands without it.
  const pulse = useQuery({ queryKey: ['crm', 'pulse'], queryFn: crmApi.pulse, staleTime: 10 * 60_000, refetchInterval: 15 * 60_000, retry: false })

  // Looking is a visit: when the page opens, and each time its figures are read again while it stays open.
  useEffect(() => { seenStore.write({ since: seen.since, last: new Date().toISOString() }) }, [seen.since, home.dataUpdatedAt])

  const setDays = (next: Period) => setSearch(prev => {
    const out = new URLSearchParams(prev)
    out.set(DAYS_PARAM, String(next))
    return out
  }, { replace: true })
  // A chip of the hero opens its tab of "Needs you now" and brings the card into view (never a link to a fragment).
  const showNeed = (tab: NeedTab) => {
    setSearch(prev => {
      const out = new URLSearchParams(prev)
      out.set(NEED_PARAM, tab)
      return out
    }, { replace: true })
    document.getElementById(NEEDS_ID)?.scrollIntoView({ behavior: motionOk() ? 'smooth' : 'auto', block: 'center' })
    document.getElementById(`crm-need-${tab}`)?.focus({ preventScroll: true })
  }
  const retryToday = () => { void today.refetch() }
  const retryHome = () => { void home.refetch() }
  const homeState = { home: home.data, loading: home.isLoading, error: home.error, onRetry: retryHome, lang }
  const needsTitle = t('crm.today.now_title', 'Needs you now')

  return (
    <Page bare wide icon={Sun} title={t('crm.today.title', 'Today')}>
      <div className="@container space-y-4">
        {!boot.setup.complete && <SetupBanner done={boot.setup.done} total={boot.setup.total} />}
        <Hero today={today.data} todayLoading={today.isLoading} home={home.data} homeLoading={home.isLoading} pulse={pulse.data} pulseLoading={pulse.isLoading && !pulse.isFetched} onNeed={showNeed} />
        <KpiStrip {...homeState} days={days} onDays={setDays} />

        {/* One grid in reading order, placed by the page's own width (see `LAYOUT`). */}
        <div className="grid grid-cols-1 gap-4 @[44rem]:grid-cols-12">
          {/* The work: what needs you now, beside what is live and the open pipeline. */}
          <Rise index={2} id={NEEDS_ID} className={LAYOUT.needs}>
            {today.data
              ? <NeedsNow data={today.data} lang={lang} zone={zone} currency={currency} onOpenTask={setOpenTask} />
              : (
                <Card title={needsTitle} className={MODULE} padded={false} fill>
                  <div className={today.isLoading ? '' : 'p-4'}>
                    <ModuleState loading={today.isLoading} error={today.error} onRetry={retryToday} skeleton={<RowsSkeleton rows={5} />}>{null}</ModuleState>
                  </div>
                </Card>
              )}
          </Rise>
          <Rise index={3} className={LAYOUT.live}>
            {today.data ? <LiveNow data={today.data} lang={lang} /> : <ModuleSkeleton failed={!!today.error} />}
          </Rise>
          <Rise index={4} className={LAYOUT.pipeline}>
            {today.data ? <PipelineCard data={today.data} lang={lang} currency={currency} /> : <ModuleSkeleton failed={!!today.error} />}
          </Rise>

          {/* The insight: the period day by day, beside what stands out. */}
          <Rise index={5} className={LAYOUT.momentum}><Momentum {...homeState} /></Rise>
          <Rise index={6} className={LAYOUT.highlights}><Highlights {...homeState} /></Rise>

          {/* The rest of the day: who did what, who is new, and the website chat's week. */}
          <Rise index={7} className={LAYOUT.activity}><TeamActivity lang={lang} /></Rise>
          <div className={LAYOUT.aside}>
            <Rise index={8} className={LAYOUT.newLeads}>
              {today.data ? <NewLeads data={today.data} lang={lang} currency={currency} /> : <ModuleSkeleton failed={!!today.error} />}
            </Rise>
            <Rise index={9} className={LAYOUT.chatWeek}>
              {today.data ? <ChatWeek data={today.data} lang={lang} /> : <ModuleSkeleton failed={!!today.error} />}
            </Rise>
          </div>
        </div>
      </div>
      {/* A task's form is drawn outside the sized container, which would otherwise hold it in. */}
      {openTask !== null && <TaskOpen id={openTask} onClose={() => setOpenTask(null)} />}
    </Page>
  )
}

/**
 * Where each module stands, by the page's own width (a container query, so the side panel never has to be counted):
 * one column on a phone; from 44rem the small cards in pairs; from 62rem two columns, the wide one changing sides so
 * that cards of like height stand together (needs | live, pipeline | momentum, highlights and new leads | activity,
 * the chat's week across); from 94rem three (needs, live, pipeline | momentum, highlights | activity, new leads over
 * the chat's week). The order in the page is the reading order at every width.
 */
const LAYOUT = {
  needs: 'min-w-0 scroll-mt-4 @[44rem]:col-span-12 @[62rem]:col-span-7 @[94rem]:col-span-6',
  live: 'min-w-0 @[44rem]:col-span-6 @[62rem]:col-span-5 @[94rem]:col-span-3',
  pipeline: 'min-w-0 @[44rem]:col-span-6 @[62rem]:col-span-5 @[94rem]:col-span-3',
  momentum: 'min-w-0 @[44rem]:col-span-12 @[62rem]:col-span-7 @[94rem]:col-span-8',
  highlights: 'min-w-0 @[44rem]:col-span-12 @[62rem]:col-span-5 @[94rem]:col-span-4',
  activity: 'min-w-0 @[44rem]:col-span-12 @[62rem]:col-span-7 @[62rem]:row-span-2 @[94rem]:col-span-6 @[94rem]:row-span-1',
  // Its two cards are the grid's own until the widest layout, where they share one column: the list takes what is left.
  aside: 'contents @[94rem]:col-span-6 @[94rem]:flex @[94rem]:min-w-0 @[94rem]:flex-col @[94rem]:gap-4',
  newLeads: 'min-w-0 @[44rem]:col-span-6 @[62rem]:col-span-5 @[94rem]:flex-1',
  chatWeek: 'min-w-0 @[44rem]:col-span-6 @[62rem]:col-span-12',
} as const

/** A module of today's read before it arrived: its shape, quiet; nothing at all once that read failed ("Needs you now" says so). */
function ModuleSkeleton({ failed }: { failed: boolean }) {
  return failed ? null : <Skeleton className="h-56 w-full rounded-2xl" />
}

/** While setup is not done: how far it is, in one line, and the way on. */
function SetupBanner({ done, total }: { done: number; total: number }) {
  const { t } = useTranslation()
  const share = total > 0 ? Math.round((done / total) * 100) : 0
  return (
    <Link to="/crm/start" className="flex items-center gap-3 rounded-2xl border border-a-accent/30 bg-a-accent/8 px-3 py-2 text-sm text-a-text transition-colors hover:border-a-accent/60 focus-visible:outline-2 focus-visible:outline-a-accent">
      <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-a-accent text-a-accent-ink"><Rocket size={16} /></span>
      <span className="min-w-0 truncate font-semibold">{t('crm.today.setup_title', 'Finish setting up HexaTech CRM')}</span>
      <span className="shrink-0 text-xs tabular-nums text-a-text-2">{t('crm.today.setup_count', '{{done}}/{{total}}', { done, total })}</span>
      <span aria-hidden className="hidden h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-a-surface-2 sm:block">
        <span className="block h-full rounded-full bg-a-accent" style={{ width: `${share}%` }} />
      </span>
      <ArrowRight size={16} aria-hidden className="ml-auto shrink-0 text-a-accent-text" />
    </Link>
  )
}
