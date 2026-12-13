import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { BookOpen, ChartNoAxesColumn, Check, LoaderCircle, MailSearch, Pencil, RefreshCw, ShieldCheck, Sparkles, X } from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { Notice } from '../../workspace/ui/Notice'
import { useBoot } from '../CrmProvider'
import { ItemPanel } from '../assistant/KnowledgeForms'
import { readList } from '../assistant/knowledge'
import { KNOWLEDGE_KEY } from '../assistant/queries'
import type { KnowledgeCategory, KnowledgeList } from '../assistant/types'
import { get, send } from '../lib/api'
import { dateTime } from '../lib/format'
import { businessLink } from '../settings/lists'
import { useUnsaved } from '../settings/unsaved'
import { Card } from '../ui/Card'
import { Confirm } from '../ui/Confirm'
import { IconButton } from '../ui/IconButton'
import { TextArea } from '../ui/inputs'
import { QueryState } from '../ui/QueryState'
import { useToast } from '../ui/Toast'
import { TONE_CHIP } from '../ui/tones'
import { PAIRS, learningError, reviewPayload, running, type Learning, type Report, type Suggestion } from './emailLearning'
import { useSettingsScope } from './profileQueries'

export function EmailLearningCard({ onLessons }: { onLessons: () => void }) {
  const { brand, target, scope } = useSettingsScope()
  const queryKey = ['crm', 'email-learning', brand, target] as const
  const query = useQuery({
    queryKey, queryFn: () => get<Learning>(`crm/email-learning${scope}`),
    refetchInterval: state => running(state.state.data?.run) ? 4000 : false,
  })
  return (
    <QueryState loading={query.isLoading} error={query.error} rows={3} onRetry={() => void query.refetch()}>
      {query.data && <Review key={query.data.brand.id} data={query.data} scope={scope} queryKey={queryKey} onLessons={onLessons} />}
    </QueryState>
  )
}

function Review({ data, scope, queryKey, onLessons }: {
  data: Learning; scope: string; queryKey: readonly unknown[]; onLessons: () => void
}) {
  const { t, i18n } = useTranslation()
  const boot = useBoot()
  const toast = useToast()
  const cache = useQueryClient()
  const { brand, run } = data
  const [confirm, setConfirm] = useState(false)
  const [edit, setEdit] = useState<{ id: string; text: string } | null>(null)
  const [question, setQuestion] = useState<Suggestion | null>(null)
  const ready = run?.status === 'ready' ? run : null
  const editing = edit && ready?.suggestions.some(item => item.id === edit.id) ? edit : null
  useUnsaved('email-learning', !!editing)
  const launch = useMutation({
    mutationFn: () => send<Learning>('post', `crm/email-learning${scope}`, { review_brand: brand.id, language: (i18n.resolvedLanguage || 'en').split('-')[0] }),
    onSuccess: next => { cache.setQueryData(queryKey, next); review.reset() },
    onSettled: () => setConfirm(false),
  })
  const review = useMutation({
    mutationFn: (body: ReturnType<typeof reviewPayload>) => send<Learning>('put', `crm/email-learning${scope}`, body),
    onSuccess: (next, body) => {
      cache.setQueryData(queryKey, next)
      setEdit(null)
      if (body.action === 'approve') {
        void cache.invalidateQueries({ queryKey: ['crm', 'email-lessons'] })
        toast(t('crm.learning.approved'))
      }
    },
    onError: () => { void cache.invalidateQueries({ queryKey }) },
  })
  const working = running(run) || launch.isPending
  const busy = working || review.isPending
  const failure = launch.error ?? review.error ?? (run?.status === 'failed' ? run.error : null)
  const canAnswer = boot.features.chatbot && boot.staff.can.manage_bot
  const scan = ready ? t('crm.learning.again') : t('crm.learning.start')
  const ScanIcon = working ? LoaderCircle : ready ? RefreshCw : MailSearch
  return (
    <div className="@container space-y-4">
      <Card title={t('crm.learning.title')} icon={MailSearch} tone="ai" hint={brand.name}>
        {data.connected ? <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 max-w-3xl flex-[1_1_22rem] space-y-2">
            <p className="text-sm leading-relaxed text-a-text">{t('crm.learning.explain', { limit: data.limit, days: data.days })}</p>
            <div className="flex items-start gap-2 text-xs leading-relaxed text-a-text-2">
              <ShieldCheck className="mt-0.5 shrink-0" size={15} aria-hidden />{t('crm.learning.privacy')}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {run && <time dateTime={run.started_at} className="text-xs text-a-text-2">{dateTime(run.started_at, i18n.language, boot.venue.timezone)}</time>}
            <Button size="sm" aria-live="polite" disabled={busy || !!editing} onClick={() => ready?.suggestions.length ? setConfirm(true) : launch.mutate()}>
              <ScanIcon aria-hidden size={16} className={working ? 'motion-safe:animate-spin' : ''} />
              {working ? t('crm.learning.scanning') : scan}
            </Button>
          </div>
        </div> : <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-a-text-2">
          {t('crm.learning.disconnected')}
          <Link className="font-medium text-a-accent-text hover:underline" to={businessLink('mailbox', brand.id)}>{t('crm.learning.connect')}</Link>
        </div>}
      </Card>

      {failure && <Notice tone="danger">{t(learningError(failure))}</Notice>}
      {ready && <div className="grid min-w-0 items-start gap-4 @[47rem]:grid-cols-[minmax(19rem,2fr)_minmax(0,3fr)]">
        <Outcomes report={ready} windowDays={data.window} />
        <Card title={t('crm.learning.review')} icon={Sparkles} tone="ai" hint={ready.suggestions.length}
          action={<Button variant="ghost" size="sm" onClick={onLessons}>{t('crm.sales.lessons.all')}</Button>}>
          {ready.insufficient ? <Notice tone="warning">{t('crm.learning.thin')}</Notice>
            : !ready.suggestions.length ? <p className="text-sm text-a-text-2">{t('crm.learning.empty')}</p>
            : <>
              <p className="pb-2 text-xs leading-relaxed text-a-text-2">{t('crm.learning.review_tip')}</p>
              <ul className="divide-y divide-a-border">
                {ready.suggestions.map(item => {
                  const knowledge = item.scope === 'knowledge'
                  const active = editing?.id === item.id
                  const disabled = busy || (!!editing && !active)
                  return <li key={item.id} className="space-y-2.5 py-4 last:pb-0">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className={`rounded-lg px-2 py-1 text-xs font-medium ${TONE_CHIP[knowledge ? 'pending' : 'ai']}`}>{t(`crm.learning.scope.${item.scope}`)}</span>
                      <span className="text-xs tabular-nums text-a-text-2">{t('crm.learning.evidence', { sent: item.evidence.sent, replied: item.evidence.replied })}</span>
                    </div>
                    {active && editing
                      ? <TextArea rows={3} aria-label={t('crm.sales.lessons.rule')} maxLength={data.length} value={editing.text}
                          onChange={event => setEdit({ id: item.id, text: event.target.value })} />
                      : <p className="break-words text-sm leading-relaxed text-a-text">{item.text}</p>}
                    <div className="flex flex-wrap items-center gap-2">
                      {knowledge ? canAnswer && <Button variant="secondary" size="sm" disabled={disabled} onClick={() => setQuestion(item)}>
                        <BookOpen size={14} aria-hidden />{t('crm.learning.answer')}
                      </Button> : <>
                        <Button variant="secondary" size="sm" disabled={disabled || (active && (editing?.text.trim().length ?? 0) < 12)}
                          onClick={() => review.mutate(reviewPayload(brand.id, ready.id, item, 'approve', editing?.text))}>
                          <Check size={15} aria-hidden />{t('crm.learning.approve')}
                        </Button>
                        {active ? <Button variant="ghost" size="sm" disabled={busy} onClick={() => setEdit(null)}>{t('crm.common.cancel')}</Button>
                          : <IconButton label={t('crm.common.edit')} icon={Pencil} size="sm" disabled={disabled} onClick={() => setEdit({ id: item.id, text: item.text })} />}
                      </>}
                      {!active && <Button size="sm" variant="ghost" className="ml-auto" disabled={disabled}
                        onClick={() => review.mutate(reviewPayload(brand.id, ready.id, item, 'dismiss'))}>
                        <X size={14} aria-hidden />{t('crm.learning.dismiss')}
                      </Button>}
                    </div>
                  </li>
                })}
              </ul>
            </>}
        </Card>
        {question && canAnswer && <Answer key={question.id} brandId={brand.id} item={question}
          onSaved={() => review.mutate(reviewPayload(brand.id, ready.id, question, 'dismiss'))} onClose={() => setQuestion(null)} />}
      </div>}
      {confirm && <Confirm title={scan} confirm={scan} danger={false} busy={launch.isPending}
        onConfirm={() => launch.mutate()} onClose={() => setConfirm(false)}>{t('crm.learning.replace')}</Confirm>}
    </div>
  )
}

function Outcomes({ report, windowDays }: { report: Report; windowDays: number }) {
  const { t } = useTranslation()
  const { total, groups } = report
  return <Card title={t('crm.learning.outcomes')} icon={ChartNoAxesColumn} tone="progress" description={t('crm.learning.method', { days: windowDays })}>
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {total.rate !== null && <span className="text-3xl font-semibold tabular-nums text-a-text">{total.rate}%</span>}
        <div className="min-w-0 flex-1 text-xs leading-relaxed text-a-text-2">
          <p className="font-semibold text-a-text">{t('crm.learning.total', { sent: total.sent, replied: total.replied, days: windowDays })}</p>
          <p>{t('crm.learning.coverage', { contacts: report.contacts, checked: report.checked, skipped: report.skipped })}</p>
        </div>
      </div>
      {!!total.sent && <div className="divide-y divide-a-border">
        {PAIRS.map(pair => <div key={pair[0]} className="space-y-3 py-3 first:pt-0 last:pb-0">
          {pair.map(key => <div key={key} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="text-a-text">{t(`crm.learning.group.${key}`)}</span>
              <span className="shrink-0 tabular-nums text-a-text-2">{groups[key].sent
                ? t('crm.learning.rate', { ...groups[key] }) : t('crm.learning.no_examples')}</span>
            </div>
            <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-a-surface-2">
              <div className="h-full rounded-full bg-a-accent" style={{ width: `${groups[key].rate ?? 0}%` }} />
            </div>
          </div>)}
        </div>)}
      </div>}
      <p className="text-xs leading-relaxed text-a-text-2">{t('crm.learning.caution')}</p>
    </div>
  </Card>
}

/** Only a question is prefilled. The manager writes and saves a verified answer in the regular knowledge editor. */
function Answer({ brandId, item, onSaved, onClose }: { brandId: number; item: Suggestion; onSaved: () => void; onClose: () => void }) {
  const answers = useQuery({ queryKey: [...KNOWLEDGE_KEY, 'items', brandId], queryFn: () => get<KnowledgeList>('knowledge/items?controls=1', brandId) })
  const categories = useQuery({ queryKey: [...KNOWLEDGE_KEY, 'categories', brandId], queryFn: () => get<KnowledgeCategory[]>('knowledge/categories', brandId) })
  return <QueryState loading={answers.isLoading || categories.isLoading} error={answers.error ?? categories.error} rows={1}
    onRetry={() => { void answers.refetch(); void categories.refetch() }}>
    <ItemPanel item={null} emailQuestion={{ text: item.text, brandId, onSaved }} onClose={onClose}
      categories={categories.data ?? []} controls={readList(answers.data).controls} />
  </QueryState>
}
