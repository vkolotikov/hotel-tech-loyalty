import { useId, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { BookOpen, ChevronDown, Clipboard, Clock3, Ellipsis, FileText, ListPlus, Mail, Megaphone, PencilLine, Reply, RotateCcw, Save, SlidersHorizontal, Sparkles, Target } from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { Notice } from '../../workspace/ui/Notice'
import { failureOf, params, send } from '../lib/api'
import { errorText } from '../lib/errors'
import { timeAgo } from '../lib/format'
import { Card } from '../ui/Card'
import { Confirm } from '../ui/Confirm'
import { InfoTip } from '../ui/InfoTip'
import { Pill } from '../ui/Pill'
import { QueryState } from '../ui/QueryState'
import { ActionMenu } from '../ui/Menu'
import { useToast } from '../ui/Toast'
import { businessLink } from '../settings/lists'
import { assistantKey, EMAIL_MODES, MODES, SALES_FIELD, strategyMode, working, type Assistant, type Mode, type Result, type Strategy, type useAssistant } from './assistantData'
import { keep, LEARN_KEY, learnChoice, learnFlag, stored } from './lessonLogic'
import { OpportunityQuote } from './OpportunityQuote'

const isEmailMode = (mode: Mode) => EMAIL_MODES.some(key => key === mode)
const ICONS = { brief: Sparkles, sales_strategy: Target, marketing_strategy: Megaphone, proposal: FileText, reply: Reply, follow_up: Clock3 }
const OUTPUT_TEXT = 'whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-relaxed text-a-text'
type Email = { subject: string; body: string }
type DraftSource = { source_id: string; revision: number }
type DraftAction = { focus: string; learn?: true; revise?: Email & DraftSource; prepare_draft?: DraftSource }
type Actions = { onUse: (email: Email) => void }

export function LeadAssistantPanel({ leadId, recipient, mode, onMode, query, onUse }: {
  leadId: number
  recipient?: string | null
  mode: Mode
  onMode: (mode: Mode) => void
  query: ReturnType<typeof useAssistant>
} & Actions) {
  const { t } = useTranslation()
  const emailMode = isEmailMode(mode)
  return (
    <div className="@container space-y-3">
      <nav aria-label={t('crm.sales.title')} className="flex items-stretch gap-1 rounded-xl border border-a-border bg-a-surface-2/60 p-1">
        {EMAIL_MODES.map(key => {
          const Icon = ICONS[key]
          return <button key={key} type="button" aria-pressed={mode === key} onClick={() => onMode(key)}
            className={`flex min-h-11 min-w-0 flex-auto flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-a-accent @md:min-h-10 @md:flex-1 @md:flex-row @md:gap-1.5 @md:px-1.5 @md:text-sm @xl:px-3 ${mode === key ? 'crm-ai-soft shadow-a-sm' : 'text-a-text-2 hover:bg-a-surface hover:text-a-text'}`}>
            <Icon size={16} aria-hidden className="shrink-0" /><span className="max-w-full leading-tight [overflow-wrap:anywhere]">{t(`crm.sales.compose.${key}`)}</span>
          </button>
        })}
        <div className="my-1 border-l border-a-border" />
        <ActionMenu label={t('crm.sales.more_tools')} title={t('crm.sales.more_tools')}
          className={`flex h-full min-h-10 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-a-accent @md:text-sm ${emailMode ? 'text-a-text-2 hover:bg-a-surface hover:text-a-text' : 'crm-ai-soft'}`}
          button={<><Ellipsis size={18} aria-hidden /><span className="hidden @xl:inline">{t('crm.sales.more_tools')}</span><ChevronDown size={12} aria-hidden className="hidden @xl:block" /></>}
          items={MODES.filter(key => !isEmailMode(key)).map(key => ({
            key, label: t(`crm.sales.modes.${key}`), icon: ICONS[key], checked: key === mode, onSelect: () => onMode(key),
          }))} />
      </nav>
      <div role="region" aria-label={t(`crm.sales.modes.${mode}`)}>
        <QueryState loading={query.isLoading} error={query.data ? null : query.error} rows={3} onRetry={() => void query.refetch()}>
          {query.data && <AssistantMode key={`${leadId}:${recipient ?? ''}:${mode}`} data={query.data} leadId={leadId} mode={mode}
            recipient={recipient} onUse={onUse} />}
        </QueryState>
      </div>
    </div>
  )
}

function AssistantMode({ data, leadId, mode, recipient, onUse }: {
  data: Assistant
  leadId: number
  mode: Mode
  recipient?: string | null
} & Actions) {
  const { t, i18n } = useTranslation()
  const cache = useQueryClient()
  const [focus, setFocus] = useState('')
  const key = assistantKey(leadId)
  const generating = working(data.run)
  const result = data.results[mode]
  const emailMode = isEmailMode(mode)
  const held = result?.decision && result.decision !== 'draft'
  const canPrepare = result?.decision === 'wait' && result.can_prepare && (mode === 'reply' || mode === 'follow_up')
  const review = data.reviews?.[mode]
  const showSetup = !emailMode || !result || held
  const notes = [...new Set(result?.review_notes ?? [])].filter(note => note.trim() && (!held || note !== result?.reason)).slice(0, emailMode ? 3 : 6)
  const generate = useMutation({
    onMutate: () => cache.cancelQueries({ queryKey: key }),
    mutationFn: (action?: DraftAction) => send<Assistant>('post', `crm/leads/${leadId}/assistant`, {
      mode, language: (i18n.resolvedLanguage ?? 'en').split('-')[0], ...(action ?? { focus: focus.trim() }),
    }),
    onSuccess: next => cache.setQueryData(key, next),
    onError: error => {
      if (failureOf(error).code === 'strategy_changed') void cache.invalidateQueries({ queryKey: key })
    },
  })
  const failure = !generate.isPending && data.run?.mode === mode && data.run.status === 'failed' ? data.run.error : null
  return (
    <div className="space-y-4">
      {showSetup && <div className="rounded-xl border border-a-border bg-a-surface p-3">
        {!emailMode && <h3 className="mb-2 text-sm font-semibold text-a-text">{t(`crm.sales.modes.${mode}`)}</h3>}
        <div className="flex flex-wrap items-start gap-2">
          <details className="group min-w-0 flex-1 text-sm">
            <summary className="inline-flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded-lg px-1.5 font-medium text-a-text-2 hover:text-a-text focus-visible:outline-2 focus-visible:outline-a-accent [&::-webkit-details-marker]:hidden">
              <SlidersHorizontal size={15} aria-hidden />{t('crm.sales.focus')}<ChevronDown size={13} aria-hidden className="transition-transform group-open:rotate-180" />
            </summary>
            <textarea aria-label={t('crm.sales.focus')} className={`${SALES_FIELD} mt-2`} rows={2} maxLength={emailMode ? 2000 : 600}
              value={focus} disabled={generating || generate.isPending} onChange={event => setFocus(event.target.value)} />
          </details>
          <Button size="sm" variant={canPrepare ? 'secondary' : undefined} className={canPrepare ? '' : 'crm-ai-fill'}
            loading={!canPrepare && (generate.isPending || (generating && data.run?.mode === mode))}
            disabled={generating || generate.isPending} onClick={() => generate.mutate()}>
            {canPrepare ? <RotateCcw size={15} aria-hidden /> : <Sparkles size={15} aria-hidden />}
            {t(canPrepare ? 'crm.sales.email.recheck' : result ? 'crm.sales.regenerate' : 'crm.sales.generate')}
          </Button>
        </div>
      </div>}
      {generating && data.run && <p role="status" className="text-sm text-a-text-2">{t('crm.sales.working', { mode: t(`crm.sales.modes.${data.run.mode}`) })}</p>}
      {generate.error && <div role="alert"><Notice tone="danger">{assistantError(t, generate.error)}</Notice></div>}
      {failure && <div role="status"><Notice tone="warning">{jobError(t, failure)}</Notice></div>}
      {result && (
        <div className="space-y-3">
          <Card title={t(held ? `crm.sales.email.${result.decision}` : emailMode ? 'crm.sales.email.draft' : 'crm.sales.result')} icon={held ? Clock3 : emailMode ? Mail : FileText} tone="ai"
            hint={timeAgo(result.generated_at, i18n.language)}>
            {emailMode && result.new_correspondence && result.reason_code !== 'conversation_changed' && <div role="status" className="mb-3"><Notice tone="warning">{t('crm.sales.email.new_correspondence')}</Notice></div>}
            {!held && emailMode && result.timing_advice !== undefined && <div className="mb-3">
              <Notice tone="warning"><strong>{t('crm.sales.email.timing')}</strong> {result.timing_advice || t('crm.sales.email.wait')}</Notice>
            </div>}
            {held ? <>
              <p role="status" className={OUTPUT_TEXT}>{result.reason}</p>
              {canPrepare && <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-a-border pt-3">
                <Button type="button" size="sm" className="crm-ai-fill" disabled={generating || generate.isPending}
                  loading={!!generate.variables?.prepare_draft && (generate.isPending || (generating && data.run?.mode === mode))}
                  onClick={() => generate.mutate({ focus: focus.trim(), prepare_draft: { source_id: result.id, revision: data.revision } })}>
                  <PencilLine size={15} aria-hidden />{t('crm.sales.email.prepare')}
                </Button>
                <p className="min-w-0 flex-1 basis-52 text-xs leading-relaxed text-a-text-2">{t('crm.sales.email.prepare_hint')}</p>
              </div>}
            </> : emailMode
              ? <DraftEditor key={result.id} initial={review?.source_id === result.id ? review : { subject: result.subject ?? '', body: result.body ?? '' }}
                recipient={recipient} onUse={onUse} leadId={leadId} mode={mode} resultId={result.id} data={data}
                busy={generate.isPending || generating} onGenerate={action => generate.mutate(action)} />
              : <Insight result={result} />}
          </Card>
          {notes.length > 0 && <Card title={t(emailMode ? 'crm.sales.email.recommendations' : 'crm.sales.review')} icon={Clipboard} tone="pending">
            <ul className="list-disc space-y-1 pl-4 text-sm text-a-text">{notes.map(note => <li key={note} className="[overflow-wrap:anywhere]">{note}</li>)}</ul>
          </Card>}
        </div>
      )}
      {strategyMode(mode) && <StrategyEditor leadId={leadId} mode={mode} data={data} result={result} />}
      {emailMode && (data.can_review || data.quote) && <OpportunityQuote leadId={leadId} data={data} />}
    </div>
  )

  function jobError(translate: typeof t, code: string) {
    return code === 'ai_budget_used_up' ? translate('crm.errors.ai_budget_used_up')
      : code === 'strategy_changed' ? translate('crm.sales.reload')
      : ['assistant_timed_out', 'assistant_unavailable', 'assistant_access_changed', 'draft_revision_failed'].includes(code) ? translate(`crm.sales.errors.${code}`)
      : translate('crm.errors.ai_failed')
  }

  function assistantError(translate: typeof t, error: unknown) {
    const code = failureOf(error).code
    if (code === 'strategy_changed') return translate('crm.sales.reload')
    return code === 'assistant_unavailable' ? translate('crm.sales.errors.assistant_unavailable') : errorText(translate, error)
  }
}

function Insight({ result }: { result: Result }) {
  return (
    <div className="space-y-4">
      <p className={OUTPUT_TEXT}>{result.summary}</p>
      {result.sections?.map(({ title, body }, index) => (
        <section key={index} className="space-y-1 border-t border-a-border pt-3">
          <h3 className="break-words text-sm font-semibold text-a-text">{title}</h3>
          <p className={OUTPUT_TEXT}>{body}</p>
        </section>
      ))}
    </div>
  )
}

function StrategyEditor({ leadId, mode, data, result }: { leadId: number; mode: Strategy; data: Assistant; result?: Result }) {
  const { t, i18n } = useTranslation()
  const cache = useQueryClient()
  const toast = useToast()
  const key = assistantKey(leadId)
  const [edit, setEdit] = useState<{ body: string; revision: number } | null>(null)
  const saved = data.strategies[mode]
  const aiText = result ? [result.summary, ...(result.sections?.map(section => `${section.title}\n${section.body}`) ?? [])]
    .filter(Boolean).join('\n\n').slice(0, 10000) : ''
  const body = edit?.body ?? saved?.body ?? aiText
  const setBody = (draft: string) => setEdit({ body: draft, revision: edit?.revision ?? data.revision })
  const save = useMutation({
    mutationFn: () => send<Assistant>('put', `crm/leads/${leadId}/assistant`, {
      mode, revision: edit?.revision ?? data.revision, body: body.trim(),
    }),
    onSuccess: next => {
      cache.setQueryData(key, next)
      setEdit(null)
      toast(t('crm.sales.strategy.saved'))
    },
  })
  const changed = failureOf(save.error).code === 'strategy_changed'
  return (
    <Card title={t('crm.sales.strategy.title')} icon={BookOpen} tone="accent"
      hint={saved ? timeAgo(saved.saved_at, i18n.language) : undefined}
      action={saved ? <Pill tone="success">{t('crm.sales.strategy.saved_label')}</Pill> : undefined}>
      <form className="space-y-3" onSubmit={event => {
        event.preventDefault()
        if (body.trim() !== (saved?.body ?? '') && !save.isPending && !changed) save.mutate()
      }}>
        <label className="block space-y-1 text-sm font-medium text-a-text">
          <span>{t('crm.sales.strategy.edit')}</span>
          <textarea className={SALES_FIELD} value={body} onChange={event => setBody(event.target.value)}
            rows={result || saved ? 6 : 3} maxLength={10000} disabled={save.isPending} placeholder={t('crm.sales.strategy.placeholder')} />
        </label>
        {save.error && <div role="alert"><Notice tone="danger">{changed ? t('crm.sales.strategy.changed') : errorText(t, save.error)}</Notice></div>}
        <div className="flex flex-wrap justify-end gap-2">
          {changed && (
            <Button type="button" size="sm" variant="secondary" onClick={async () => {
              await cache.invalidateQueries({ queryKey: key })
              setEdit(null)
              save.reset()
            }}>{t('crm.sales.reload')}</Button>
          )}
          {aiText && body !== aiText && (
            <Button type="button" size="sm" variant="secondary" disabled={save.isPending} onClick={() => setBody(aiText)}>
              <Sparkles size={15} aria-hidden />{t('crm.sales.strategy.use_ai')}
            </Button>
          )}
          <Button type="submit" size="sm" loading={save.isPending} disabled={changed || body.trim() === (saved?.body ?? '')}>
            <Save size={15} aria-hidden />{t('crm.sales.strategy.save')}
          </Button>
        </div>
      </form>
    </Card>
  )
}

function DraftEditor({ initial, recipient, onUse, leadId, resultId, mode, data, busy, onGenerate }: {
  initial: Email; recipient?: string | null; onUse: Actions['onUse']; leadId: number; resultId: string; mode: Mode; data: Assistant
  busy: boolean; onGenerate: (action: DraftAction) => void
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const fieldId = useId()
  const [edit, setEdit] = useState<{ draft: Email; revision: number } | null>(null)
  const draft = edit?.draft ?? initial
  const revision = edit?.revision ?? data.revision
  const setDraft = (next: Email) => setEdit({ draft: next, revision })
  const [confirmFresh, setConfirmFresh] = useState(false)
  const edited = draft.subject !== initial.subject || draft.body !== initial.body
  const [comment, setComment] = useState('')
  // A manager's comment is remembered for later emails unless they switched that off on this device.
  const [learn, setLearn] = useState(() => learnChoice(stored(LEARN_KEY)))
  const chooseLearn = (on: boolean) => { setLearn(on); keep(LEARN_KEY, on ? 'on' : 'off') }
  const teaching = learnFlag(data.can_review === true, comment, learn)
  const learned = data.results[mode]?.learned
  const cache = useQueryClient()
  const key = assistantKey(leadId)
  const forget = useMutation({
    mutationFn: (id: number) => send('delete', `crm/email-lessons/${id}${params({ for_brand: data.brand.id })}`),
    onSettled: () => cache.invalidateQueries({ queryKey: key }),
  })
  const save = useMutation({
    mutationFn: () => send<Assistant>('put', `crm/leads/${leadId}/assistant/review`, {
      mode, revision, source_id: resultId, subject: draft.subject, body: draft.body,
    }),
    onSuccess: next => { cache.setQueryData(key, next); setEdit(null); toast(t('crm.sales.email.reviewed')) },
  })
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${draft.subject}\n\n${draft.body}`)
      toast(t('crm.common.copied'))
    } catch {
      toast(t('crm.errors.unknown'), 'danger')
    }
  }
  const recipientAddress = recipient?.trim() ?? ''
  const ready = draft.subject.trim() && draft.body.trim()
  const emailAddress = /^[^\s,@;<>?&:#/]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(recipientAddress) ? recipientAddress : null
  const href = emailAddress && ready
    ? `mailto:${encodeURIComponent(emailAddress).replace('%40', '@')}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`
    : null

  return (
    <div className="space-y-3">
      <label className="block space-y-1 text-sm font-medium text-a-text">
        <span id={`${fieldId}-subject`}>{t('crm.sales.email.subject')}</span>
        <input aria-labelledby={`${fieldId}-subject`} className={SALES_FIELD} value={draft.subject} disabled={busy} maxLength={240} onChange={event => setDraft({ ...draft, subject: event.target.value })} />
      </label>
      <label className="block space-y-1 text-sm font-medium text-a-text">
        <span id={`${fieldId}-body`}>{t('crm.sales.email.body')}</span>
        <textarea aria-labelledby={`${fieldId}-body`} className={`${SALES_FIELD} min-h-56 resize-y leading-relaxed`} value={draft.body} maxLength={10000}
          rows={12} disabled={busy} onChange={event => setDraft({ ...draft, body: event.target.value })} />
      </label>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {data.can_review && <Button type="button" size="sm" variant="secondary" loading={save.isPending} disabled={busy || !ready || (data.reviews?.[mode]?.source_id === resultId && draft.subject === initial.subject && draft.body === initial.body)}
          onClick={() => save.mutate()}><Save size={15} aria-hidden />{t('crm.sales.email.approve')}</Button>}
        <Button type="button" size="sm" variant="secondary" disabled={!ready} onClick={() => void copy()}><Clipboard size={15} aria-hidden />{t('crm.common.copy')}</Button>
        <Button type="button" size="sm" variant="secondary" disabled={!ready} onClick={() => onUse(draft)}><ListPlus size={15} aria-hidden />{t('crm.sales.email.use_activity')}</Button>
        {href && <a href={href} className="crm-ai-soft inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-sm font-semibold"><Mail size={15} aria-hidden />{t('crm.sales.email.open')}</a>}
      </div>
      <details className="group rounded-xl border border-a-border px-3">
        <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-lg text-sm font-medium text-a-text focus-visible:outline-2 focus-visible:outline-a-accent [&::-webkit-details-marker]:hidden">
          <PencilLine size={15} aria-hidden className="crm-ai-text" />{t('crm.sales.revise_draft')}
          <ChevronDown size={14} aria-hidden className="ml-auto text-a-text-2 group-open:rotate-180" />
        </summary>
        <div className="space-y-2 pb-3">
          <label className="block space-y-1 text-sm font-medium text-a-text">
            <span>{t('inquiryDetail.proposal.comment')}</span>
            <textarea className={SALES_FIELD} rows={2} maxLength={2000} value={comment} disabled={busy}
              onChange={event => setComment(event.target.value)} />
          </label>
          {data.can_review && <label className="flex cursor-pointer items-center gap-2 text-sm text-a-text">
            <input type="checkbox" className="h-4 w-4 rounded border-a-border accent-a-accent" checked={learn} disabled={busy} onChange={event => chooseLearn(event.target.checked)} />
            <span>{t('crm.sales.lessons.remember')}</span>
            <InfoTip text={t('crm.sales.lessons.remember_tip')} />
          </label>}
          <div className="flex flex-wrap items-center gap-2">
            {data.results[mode]?.can_revise !== false && <Button type="button" size="sm" className="crm-ai-fill" disabled={busy || save.isPending || !ready || !comment.trim()}
              onClick={() => onGenerate({ focus: comment.trim(), ...teaching, revise: { source_id: resultId, revision, ...draft } })}>
              <Sparkles size={15} aria-hidden />{t('inquiryDetail.proposal.revise')}</Button>}
            <Button type="button" size="sm" variant="secondary" disabled={busy || save.isPending}
              onClick={() => edited ? setConfirmFresh(true) : onGenerate({ focus: comment.trim(), ...teaching })}><RotateCcw size={15} aria-hidden />{t('inquiryDetail.proposal.fresh')}</Button>
          </div>
        </div>
      </details>
      {learned && <Notice tone="success">
        <span className="font-medium">{t('crm.sales.lessons.learned')}</span> “{learned.text}”
        <span className="mt-1.5 flex flex-wrap items-center gap-3">
          {data.can_review && <button type="button" className="font-medium underline" disabled={forget.isPending} onClick={() => forget.mutate(learned.id)}>{t('crm.sales.lessons.undo')}</button>}
          <Link to={businessLink('lessons', data.brand.id)} className="font-medium underline">{t('crm.sales.lessons.all')}</Link>
        </span>
      </Notice>}
      {confirmFresh && <Confirm title={t('crm.sales.email.replace_edits')} confirm={t('inquiryDetail.proposal.fresh')} danger={false}
        onClose={() => setConfirmFresh(false)} onConfirm={() => { setConfirmFresh(false); onGenerate({ focus: comment.trim(), ...teaching }) }} />}
      {save.error && <Notice tone="danger">{failureOf(save.error).code === 'strategy_changed'
        ? <button type="button" className="underline" onClick={async () => {
          await cache.invalidateQueries({ queryKey: key })
          setEdit({ draft, revision: cache.getQueryData<Assistant>(key)?.revision ?? data.revision })
          save.reset()
        }}>{t('crm.sales.reload')}</button>
        : errorText(t, save.error)}</Notice>}
    </div>
  )
}
