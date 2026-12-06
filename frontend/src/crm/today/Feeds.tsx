import type { ReactNode } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Activity, ArrowRight, BarChart3, Loader2, MessageCircle, UserPlus } from 'lucide-react'
import { get, params } from '../lib/api'
import { count, money, percent, timeAgo } from '../lib/format'
import { conversationPath } from '../lib/links'
import type { Today } from '../lib/types'
import { useRecords } from '../lib/useRecords'
import { Avatar } from '../ui/Avatar'
import { Card } from '../ui/Card'
import { IconButton } from '../ui/IconButton'
import { Pill } from '../ui/Pill'
import { QueryState } from '../ui/QueryState'
import { CountUp, Ring } from '../ui/motion'
import { sourceLabel } from '../leads/leadWords'
import { AllClear, FIGURE, Lines, MODULE, ROW, ShowAll, TEXT_LINK } from './parts'
import { ACTIVITY_PER_PAGE, activityTarget, nextActivityPage, NOW_ROWS, type ActivityPage, type ActivityRow } from './todayLogic'
import { activityHue } from './homeLogic'
import { activityIcon, activityLabel } from './todayWords'

/** The home screen's bottom row (round 6): the team's activity, the new leads, and the website chat's week. */

/** The team's activity (`GET crm/activity`): who did what, on which lead, a page at a time. */
export function TeamActivity({ lang }: { lang: string }) {
  const { t } = useTranslation()
  const records = useRecords()
  const feed = useInfiniteQuery({
    queryKey: ['crm', 'activity'],
    queryFn: ({ pageParam }) => get<ActivityPage>(`crm/activity${params({ page: pageParam, per_page: ACTIVITY_PER_PAGE })}`),
    initialPageParam: 1,
    getNextPageParam: last => nextActivityPage(last),
    staleTime: 30_000,
    refetchInterval: 120_000,
  })
  const rows = feed.data?.pages.flatMap(p => p.data) ?? []
  const total = feed.data?.pages[0]?.meta.total ?? 0
  const where = (row: ActivityRow): string | null => {
    const target = activityTarget(row)
    if (!target) return null
    return target.kind === 'chat' ? conversationPath(target.id) : records.href(target.kind, target.id)
  }

  return (
    <Card title={t('crm.today.activity_title', 'Team activity')} icon={Activity} hue="blue" padded={false} fill className={MODULE}
      hint={total > 0 ? count(total, lang) : undefined}>
      <div className={feed.data ? '' : 'p-4'}>
        <QueryState loading={feed.isLoading} error={feed.error} onRetry={() => { void feed.refetch() }} rows={3}>
          {rows.length === 0
            ? <AllClear title={t('crm.today.no_activity', 'Nothing logged yet')} />
            : (
              <ul className="divide-y divide-a-border">
                {rows.map(row => {
                  const to = where(row)
                  const what = row.subject ?? row.excerpt ?? activityLabel(t, row.type)
                  const about = row.lead?.name ?? row.contact?.name ?? null
                  const Kind = activityIcon(row.type)
                  // One line a row: the kind is its icon (named for a pointer and a screen reader), then who and what.
                  const body: ReactNode = (
                    <>
                      <span role="img" aria-label={activityLabel(t, row.type)} title={activityLabel(t, row.type)} className="crm-home-chip grid h-8 w-8 shrink-0 place-items-center rounded-lg"><Kind size={15} aria-hidden /></span>
                      <span className="min-w-0 flex-1 truncate text-sm text-a-text">
                        <span className="font-medium">{row.by?.name ?? t('crm.today.by_system', 'System')}</span>
                        <span className="text-a-text-2"> · {[about, what].filter(Boolean).join(' — ')}</span>
                      </span>
                      <span className="shrink-0 text-xs tabular-nums text-a-text-2">{timeAgo(row.occurred_at, lang)}</span>
                    </>
                  )
                  return (
                    <li key={row.id} data-hue={activityHue(row.type)} className="flex">
                      {to ? <Link to={to} className={ROW}>{body}</Link> : <div className={ROW.replace('hover:bg-a-surface-2', '')}>{body}</div>}
                    </li>
                  )
                })}
              </ul>
            )}
        </QueryState>
      </div>
      {feed.hasNextPage && (
        <div className="mt-auto border-t border-a-border px-4 py-2">
          <button type="button" onClick={() => { void feed.fetchNextPage() }} disabled={feed.isFetchingNextPage} className={TEXT_LINK}>
            {feed.isFetchingNextPage ? <Loader2 size={14} aria-hidden className="animate-spin" /> : null}{t('crm.today.more', 'Show more')}
          </button>
        </div>
      )}
    </Card>
  )
}

/** The leads that came in during the last 24 hours, each opening in its panel. */
export function NewLeads({ data, lang, currency }: { data: Today; lang: string; currency: string }) {
  const { t } = useTranslation()
  const records = useRecords()
  const rows = data.leads.new_list.slice(0, NOW_ROWS)
  return (
    <Card title={t('crm.today.new_title', 'New leads')} icon={UserPlus} hue="green" padded={false} hint={t('crm.today.last_24h_short', '24 h')} fill className={MODULE}
      action={<IconButton icon={ArrowRight} size="sm" label={t('crm.today.all_leads', 'All leads')} to="/crm/leads" />}>
      {rows.length === 0
        ? (
          <AllClear title={t('crm.today.no_new', 'No new leads today')}>
            <button type="button" onClick={() => records.create('lead')} className={TEXT_LINK}><UserPlus size={14} aria-hidden />{t('crm.today.add_lead', 'Add a lead')}</button>
          </AllClear>
        )
        : (
          <ul className="divide-y divide-a-border">
            {rows.map(lead => (
              <li key={lead.id} className="flex">
                <Link to={records.href('lead', lead.id)} className={ROW}>
                  <Avatar name={lead.name} size="sm" />
                  <Lines title={lead.name ?? t('crm.common.no_name', 'No name')} line={[lead.company, timeAgo(lead.created_at, lang)].filter(Boolean).join(' · ')} />
                  {lead.value !== null
                    ? <span className="shrink-0 text-xs tabular-nums text-a-text-2">{money(lead.value, currency, lang)}</span>
                    : lead.source && <Pill>{sourceLabel(t, lead.source)}</Pill>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      <ShowAll to="/crm/leads" total={data.leads.new} shown={rows.length} />
    </Card>
  )
}

/** The website chat over the last seven days (the server's counts): the AI's share as a ring, the two counts beside it. */
export function ChatWeek({ data, lang }: { data: Today; lang: string }) {
  const { t } = useTranslation()
  const aiShare = percent(data.week.ai_resolved, data.week.conversations)
  const share = aiShare === null ? '—' : `${aiShare} %`
  const hint = t('crm.today.week_hint', 'Chats the assistant closed with nobody from your team stepping in.')
  return (
    <Card title={t('crm.today.week_title', 'The website chat this week')} icon={MessageCircle} hue="violet" fill className={MODULE}
      action={<IconButton icon={BarChart3} size="sm" label={t('crm.today.week_more', 'Insights')} to="/crm/insights?days=7" />}>
      <div className="flex flex-1 flex-wrap items-center gap-x-5 gap-y-3">
        <div className="flex items-center gap-3" title={hint}>
          <Ring value={aiShare ?? 0} size={84} stroke={8} tone="ai" label={`${t('crm.today.week_ai', 'Closed by the AI')}: ${share}`}>
            <span className={`${FIGURE} text-[18px] leading-none`}>{share}</span>
          </Ring>
          <p className="max-w-[9rem] text-xs font-medium leading-snug crm-ai-text">{t('crm.today.week_ai', 'Closed by the AI')}</p>
        </div>
        <dl className="grid min-w-[10rem] flex-1 grid-cols-2 gap-2">
          <div data-hue="cyan" className="crm-home-tile min-w-0 rounded-xl border px-3 py-2">
            <dt className="text-xs leading-tight text-a-text-2">{t('crm.today.week_chats', 'Conversations')}</dt>
            <dd className={`${FIGURE} text-[24px] leading-tight`}><CountUp value={data.week.conversations} format={n => count(n, lang)} /></dd>
          </div>
          <div data-hue="blue" className="crm-home-tile min-w-0 rounded-xl border px-3 py-2">
            <dt className="text-xs leading-tight text-a-text-2">{t('crm.today.week_leads', 'Leads from chat')}</dt>
            <dd className={`${FIGURE} text-[24px] leading-tight`}><CountUp value={data.week.leads_from_chat} format={n => count(n, lang)} /></dd>
          </div>
        </dl>
      </div>
    </Card>
  )
}
