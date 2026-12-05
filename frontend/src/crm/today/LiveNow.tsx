import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { LucideIcon } from 'lucide-react'
import { ArrowRight, ChevronRight, Globe, KanbanSquare, MessageCircle, Radio, UserPlus, UserX, Users } from 'lucide-react'
import { Skeleton } from '../../workspace/ui/Skeleton'
import { useBoot } from '../CrmProvider'
import { get } from '../lib/api'
import { count, money } from '../lib/format'
import type { Today } from '../lib/types'
import type { Pipeline } from '../insights/types'
import { pickPipeline, stageRows } from '../insights/insightsMath'
import type { VisitorList } from '../visitors/types'
import { Card } from '../ui/Card'
import { IconButton } from '../ui/IconButton'
import { OpenValueTile } from '../ui/OpenValueTile'
import { CountUp, GrowBar, LiveDot } from '../ui/motion'
import { TONE_CHIP } from '../ui/tones'
import { isLive, liveRows, stageBars, type LiveKey } from './homeLogic'
import { MODULE, ROW } from './parts'
import { staggerDelay } from '../lib/motion'

const LIVE_ICON: Record<LiveKey, LucideIcon> = { online: Globe, waiting: MessageCircle, unassigned: UserX, new_leads: UserPlus, open_leads: Users }

/**
 * What is happening now (round 6): who is on the website (the Visitors page's own count, where the plan has live
 * visitors), the chats waiting and those with nobody, the leads of the last 24 hours and the open ones — each row its
 * list. The dot pulses while someone is on the site or waiting.
 */
export function LiveNow({ data, lang }: { data: Today; lang: string }) {
  const { t } = useTranslation()
  const boot = useBoot()
  // The Visitors page's own read, under its key: one answer for both. Without it the row is left out.
  const online = useQuery({
    queryKey: ['crm', 'visitors', 'stats'],
    queryFn: () => get<VisitorList>('visitors?status=online').then(r => r?.stats),
    enabled: boot.features.engagement,
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: false,
  })
  const onSite = boot.features.engagement && !online.isError ? online.data?.online ?? null : null
  const live = isLive(data, onSite)
  const labels: Record<LiveKey, string> = {
    online: t('crm.today.live.online', 'On the website now'),
    waiting: t('crm.today.live.waiting', 'Chats waiting'),
    unassigned: t('crm.today.live.unassigned', 'Chats with nobody'),
    new_leads: t('crm.today.live.new_leads', 'New leads, 24 h'),
    open_leads: t('crm.today.live.open_leads', 'Open leads'),
  }

  return (
    <Card title={t('crm.today.live.title', 'Live now')} icon={Radio} tone={live ? 'success' : 'neutral'} padded={false} fill className={MODULE}
      hint={<span className="inline-flex items-center gap-1.5 align-middle"><LiveDot tone={live ? 'success' : 'idle'} />{live ? t('crm.today.live.on', 'Live') : t('crm.today.live.quiet', 'Quiet')}</span>}>
      {/* The rows share the card's height, so the card never ends in an empty half. */}
      <ul className="flex flex-1 flex-col divide-y divide-a-border overflow-hidden rounded-b-2xl">
        {liveRows(data, onSite).map(row => {
          const Icon = LIVE_ICON[row.key]
          return (
            <li key={row.key} className="flex min-h-[3.25rem] flex-1">
              <Link to={row.to} data-live={row.key} className={ROW}>
                <span aria-hidden className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${TONE_CHIP[row.tone]}`}><Icon size={15} /></span>
                <span className="min-w-0 flex-1 truncate text-sm text-a-text">{labels[row.key]}</span>
                <span className="shrink-0 font-a-display text-xl leading-none tabular-nums text-a-text"><CountUp value={row.count} format={n => count(n, lang)} /></span>
                <ChevronRight size={15} aria-hidden className="shrink-0 text-a-text-2" />
              </Link>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

/**
 * The open pipeline (round 6): what it is worth (the server's valuation, as every other amount of the CRM is written)
 * and where its leads stand — the default pipeline's own open stages as bars that grow, each with its count.
 */
export function PipelineCard({ data, lang, currency }: { data: Today; lang: string; currency: string }) {
  const { t } = useTranslation()
  // Insights reads the same list under the same key.
  const pipelines = useQuery({ queryKey: ['crm', 'insights', 'pipelines'], queryFn: () => get<Pipeline[]>('pipelines'), staleTime: 60_000, retry: false })
  const list = Array.isArray(pipelines.data) ? pipelines.data : []
  const pipeline = pickPipeline(list, null)
  const bars = pipeline ? stageBars(stageRows(pipeline)) : []

  return (
    <Card title={t('crm.today.pipeline', 'Open pipeline')} icon={KanbanSquare} tone="success" fill className={MODULE}
      hint={list.length > 1 && pipeline ? pipeline.name : undefined}
      action={<IconButton icon={ArrowRight} size="sm" label={t('crm.today.pipeline_open', 'Open the pipeline')} to="/crm/pipeline" />}>
      <div className="space-y-4">
        <OpenValueTile label={t('crm.today.pipeline_value', 'Worth')} valuation={data.pipeline.valuation} fallback={money(data.pipeline.open_value, currency, lang)}
          hint={t('crm.today.open_short', '{{count}} open', { count: data.pipeline.open_count })} to="/crm/pipeline" />
        {pipelines.isLoading && <div className="space-y-3">{[0, 1, 2].map(i => <Skeleton key={i} className="h-7 w-full" />)}</div>}
        {bars.length > 0 && (
          <ol aria-label={t('crm.today.stages', 'Leads by stage')} className="space-y-2">
            {bars.map((stage, i) => (
              <li key={stage.id} className="grid grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)_auto] items-center gap-3 text-sm">
                <span className="truncate text-a-text" title={stage.name}>{stage.name}</span>
                <GrowBar pct={stage.share} tone={stage.count > 0 ? 'accent' : 'muted'} delay={staggerDelay(i, 80)} />
                <span className="min-w-6 text-right font-semibold tabular-nums text-a-text">{count(stage.count, lang)}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </Card>
  )
}
