import { useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ArrowDown, BookOpen, Building2, Compass, Eye, Package, RotateCw, Sparkles, X, type LucideIcon } from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { Notice } from '../../workspace/ui/Notice'
import { failureOf, get, send } from '../lib/api'
import { brandParam, currentBrand, setBrand } from '../lib/brand'
import { useBoot } from '../CrmProvider'
import { BEHAVIOUR_KEY } from '../assistant/queries'
import { KnowledgeBrandPicker } from '../shell/KnowledgeBrandPicker'
import { errorText } from '../lib/errors'
import { ReadOnlyNote, SaveBar } from '../settings/parts'
import { useLeaveGuard, useUnsaved } from '../settings/unsaved'
import { Confirm } from '../ui/Confirm'
import { InfoTip } from '../ui/InfoTip'
import { QueryState } from '../ui/QueryState'
import { SidePanel } from '../ui/SidePanel'
import { useToast } from '../ui/Toast'
import { TONE_CHIP, type Tone } from '../ui/tones'
import { ProfileField } from './ProfileField'
import { ProgressBar, ProgressRing } from './profileParts'
import { useSalesProfile } from './profileQueries'
import { ProfileSources } from './ProfileSources'
import {
  GROUPS, asksBeforeDismissAll, captureMessageKey, countedKeys, dismissCalls, draftFields, effectiveValue, emptyFills, fieldEvidence, fieldState, firstEmpty, hasSource, isCapturing,
  offeredSuggestions, pendingSuggestions, progress, refusedFields, saveBody, shareOffered, shownKeys, suggestionOpen, suggestionSummary, takenCalls,
  unsavedCount, validWebsite, websiteAddress, withFields, withShared, withoutSuggestion,
  type CaptureData, type DismissBody, type Draft, type Fields, type Group, type Profile, type SaveBody, type Sources,
} from './salesProfile'

const GROUP_LOOK: Record<Group, { icon: LucideIcon; tone: Tone }> = {
  company: { icon: Building2, tone: 'accent' },
  market: { icon: Compass, tone: 'progress' },
  services: { icon: Package, tone: 'success' },
}

/**
 * The brand's business profile (Settings, Business & email AI; round 6, owner 2026-12-05: "the logic how details are
 * filled"). One editor instead of a five-step wizard: everything in sight, every field edited where it stands, and one
 * save bar that saves from anywhere. "Fill with AI" reads the sources in a panel and puts each finding under its field
 * as a suggestion — never over a value: Use makes it an unsaved edit, Dismiss sets it aside on the server for the whole
 * team (`DELETE crm/sales-profile/capture`). Every decision is salesProfile.ts.
 */
export function ProfileEditor({ canEdit }: { canEdit: boolean }) {
  const { scope, queryKey, query } = useSalesProfile()
  return (
    <QueryState loading={query.isLoading} error={query.data ? null : query.error} rows={3} onRetry={() => void query.refetch()}>
      {query.data && <Editor key={query.data.brand.id} scope={scope} profile={query.data} queryKey={queryKey} canEdit={canEdit} />}
    </QueryState>
  )
}

function Editor({ scope, profile, queryKey, canEdit }: { scope: string; profile: Profile; queryKey: readonly unknown[]; canEdit: boolean }) {
  const { t, i18n } = useTranslation()
  const cache = useQueryClient()
  const toast = useToast()
  const boot = useBoot()
  const guard = useLeaveGuard()
  const base = useId()
  const chatbot = boot.features.chatbot
  const [draft, setDraft] = useState<Draft | null>(null)
  const [refused, setRefused] = useState<string[]>([])
  const [panel, setPanel] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  const [askAll, setAskAll] = useState(false)
  const hasKnowledge = Boolean(profile.knowledge && (profile.knowledge.answers || profile.knowledge.documents))
  const [sources, setSources] = useState<Sources>({ website: '', name: profile.fields.name ?? profile.brand.name, search: false, knowledge: hasKnowledge, files: [] })
  const [badCaptureWebsite, setBadCaptureWebsite] = useState(false)

  const fields = draftFields(profile, draft)
  const total = progress(profile, draft, countedKeys(profile, chatbot))
  const missing = firstEmpty(profile, draft, countedKeys(profile, chatbot))
  const count = unsavedCount(profile, draft)
  const dirty = count > 0
  useUnsaved('profile', dirty)

  const captureKey = ['crm', 'sales-profile-capture', brandParam(), profile.brand.id] as const
  const captureQuery = useQuery({
    queryKey: captureKey, queryFn: () => get<CaptureData>(`crm/sales-profile/capture${scope}`), enabled: canEdit,
    refetchInterval: query => isCapturing(query.state.data?.capture) ? 3000 : false,
  })
  const capture = captureQuery.data?.capture
  const offered = offeredSuggestions(capture, canEdit, chatbot)
  const pending = pendingSuggestions(profile, draft, offered)
  const waiting = Object.fromEntries(pending)
  const fills = emptyFills(profile, draft, offered)
  const summary = suggestionSummary(pending, fills)
  // Reviewing shows only the fields a suggestion waits under; with none left, the whole profile is back.
  const review = reviewing && pending.length > 0

  const fieldId = (key: string) => `${base}-${key}`
  const reveal = (key: string) => requestAnimationFrame(() => {
    const box = document.getElementById(fieldId(key))
    box?.scrollIntoView({ block: 'center' })
    box?.focus({ preventScroll: true })
  })
  const edit = (values: Fields, captureId?: string) => {
    setDraft(withFields(draft, profile, values, captureId))
    if (Object.keys(values).some(key => refused.includes(key))) setRefused(refused.filter(key => !(key in values)))
  }

  // Setting suggestions aside is the server's, for everyone. The screen does not wait for it: the cache shows the
  // server's own rule at once (withoutSuggestion), the answer replaces it, and a refusal puts things back and says so.
  const dismissal = useMutation({
    mutationFn: async ({ calls }: { calls: DismissBody[]; quiet?: boolean }) => {
      let answer: CaptureData | undefined
      for (const call of calls) answer = await send<CaptureData>('delete', `crm/sales-profile/capture${scope}`, call)
      return answer
    },
    onMutate: async ({ calls }) => {
      await cache.cancelQueries({ queryKey: captureKey })
      const before = cache.getQueryData<CaptureData>(captureKey)
      cache.setQueryData<CaptureData | undefined>(captureKey, calls.reduce<CaptureData | undefined>((data, call) => withoutSuggestion(data, call), before))
      return { before }
    },
    onSuccess: answer => { if (answer) cache.setQueryData(captureKey, answer) },
    onError: (error, { quiet }, context) => {
      cache.setQueryData(captureKey, context?.before)
      void cache.invalidateQueries({ queryKey: captureKey })
      if (!quiet) toast(errorText(t, error), 'danger')
    },
  })
  const dismiss = (field?: string) => {
    if (!capture || dismissal.isPending) return
    const calls = dismissCalls(capture, draft, field, pending.map(([key]) => key))
    if (calls.length > 0) dismissal.mutate({ calls })
  }
  const dismissAll = () => {
    if (asksBeforeDismissAll(pending.length)) setAskAll(true)
    else dismiss()
  }

  const start = useMutation({
    mutationFn: () => {
      const form = new FormData()
      form.set('profile_brand', String(profile.brand.id))
      form.set('website', websiteAddress(sources.website))
      form.set('search_web', sources.search ? '1' : '0')
      form.set('use_knowledge', sources.knowledge ? '1' : '0')
      if (sources.search) form.set('company_name', sources.name.trim())
      form.set('language', (i18n.resolvedLanguage ?? 'en').split('-')[0])
      sources.files.forEach(file => form.append('attachments[]', file))
      return send<CaptureData>('post', `crm/sales-profile/capture${scope}`, form)
    },
    onMutate: () => cache.cancelQueries({ queryKey: captureKey }),
    onSuccess: next => {
      cache.setQueryData(captureKey, next)
      setSources(previous => ({ ...previous, files: [] }))
      // The panel has done its part: the profile shows the reading, then the suggestions under their fields.
      setPanel(false)
    },
  })
  const save = useMutation({
    mutationFn: ({ body }: { body: SaveBody; from: Draft }) => send<Profile>('put', `crm/sales-profile${scope}`, body),
    onSuccess: (next, { body, from }) => {
      cache.setQueryData(queryKey, next)
      void cache.invalidateQueries({ queryKey: BEHAVIOUR_KEY })
      setDraft(null)
      setRefused([])
      toast(t('crm.sales.profile.saved'))
      // A suggestion that was used and saved has done its work: it is set aside, so nobody is offered it again.
      const taken = takenCalls(from, body)
      if (taken.length > 0) dismissal.mutate({ calls: taken, quiet: true })
    },
    onError: error => {
      const named = refusedFields(failureOf(error).fields)
      if (named.length === 0) return
      setRefused(named)
      setReviewing(false)
      reveal(named[0])
    },
  })
  const conflict = failureOf(save.error).code === 'sales_profile_changed'
  const busy = isCapturing(capture) || start.isPending
  const startFailure = failureOf(start.error)
  const say = (code: string) => t(captureMessageKey(code), { defaultValue: t('crm.errors.unknown') })
  const captureError = badCaptureWebsite ? t('crm.wizard.errors.capture_bad_website')
    : start.error ? startFailure.fields && Object.keys(startFailure.fields).some(key => key.startsWith('attachments'))
      ? t('crm.wizard.errors.file_rejected')
      : startFailure.code.startsWith('capture_') ? say(startFailure.code) : errorText(t, start.error)
      : capture?.status === 'failed' ? say(capture.error ?? 'ai_failed') : undefined

  const beginCapture = () => {
    if (sources.website.trim() && !validWebsite(websiteAddress(sources.website))) {
      setBadCaptureWebsite(true)
      return
    }
    start.mutate()
  }
  const onSave = () => {
    if (!draft || !dirty || !canEdit || save.isPending || conflict) return
    const result = saveBody(profile, draft, chatbot)
    if ('refused' in result) {
      // A website that is no public address: said at the field, wherever the person pressed Save.
      setRefused([result.refused])
      setReviewing(false)
      reveal(result.refused)
      return
    }
    save.mutate({ body: result.body, from: draft })
  }
  const discard = () => { setDraft(null); setRefused([]); save.reset() }
  const reload = async () => {
    await cache.invalidateQueries({ queryKey })
    discard()
  }

  const groups = GROUPS.map(group => {
    const shown = shownKeys(profile, group, chatbot)
    return { group, keys: review ? shown.filter(key => key in waiting) : shown, done: progress(profile, draft, shown) }
  }).filter(item => item.keys.length > 0)
  const beside = groups.filter(item => item.group !== 'services')
  const sales = groups.filter(item => item.group === 'services')
  const field = (key: string) => {
    const share = shareOffered(profile, draft, key, chatbot)
    return (
      <ProfileField key={key} id={fieldId(key)} name={key} profile={profile} fields={fields} state={fieldState(profile, draft, key)}
        canEdit={canEdit && !save.isPending} refused={refused.includes(key)} evidence={fieldEvidence(profile, draft, key, capture)}
        suggestion={waiting[key]} suggestionOpen={review || suggestionOpen(profile, draft, key)} dismissing={dismissal.isPending}
        share={share ? (draft?.shared ?? profile.shared_fields ?? []).includes(key) : undefined}
        onChange={value => edit({ [key]: value })} onUse={() => { if (capture && waiting[key]) edit({ [key]: waiting[key].value }, capture.id) }}
        onDismiss={() => dismiss(key)} onShare={on => setDraft(withShared(draft, profile, key, on))} />
    )
  }
  const card = (item: (typeof groups)[number], wide = false) => {
    const { icon: Icon, tone } = GROUP_LOOK[item.group]
    const complete = item.done.filled === item.done.total
    return (
      <section key={item.group} data-group={item.group} aria-labelledby={`${base}-group-${item.group}`}
        className={`min-w-0 overflow-hidden rounded-2xl border border-a-border bg-a-surface shadow-a-sm ${wide ? '@[94rem]:col-span-2' : ''}`}>
        <div className="flex min-h-12 items-center gap-2.5 px-4 py-2">
          <span aria-hidden className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${TONE_CHIP[tone]}`}><Icon size={15} /></span>
          <h3 id={`${base}-group-${item.group}`} className="min-w-0 flex-1 truncate text-sm font-semibold text-a-text">{t(`crm.wizard.steps.${item.group}`)}</h3>
          <InfoTip text={t(`crm.wizard.intro.${item.group}`)} align="right" />
          <span className={`shrink-0 text-xs font-semibold tabular-nums ${complete ? 'text-a-st-confirmed' : 'text-a-text-2'}`}
            aria-label={t('crm.wizard.progress', { filled: item.done.filled, total: item.done.total })}>{item.done.filled}/{item.done.total}</span>
        </div>
        <ProgressBar percent={item.done.percent} complete={complete} />
        <div className={`grid gap-x-5 gap-y-5 p-4 ${wide && !review ? '@[94rem]:grid-cols-2' : ''}`}>{item.keys.map(field)}</div>
      </section>
    )
  }

  return (
    <div data-profile-editor className="min-w-0">
    <form aria-label={t('crm.sales.profile.title')} noValidate className="@container space-y-4" onSubmit={event => { event.preventDefault(); onSave() }}>
      {!canEdit && <ReadOnlyNote>{t('crm.sales.profile.read_only')}</ReadOnlyNote>}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-2xl border border-a-border bg-a-surface px-4 py-3 shadow-a-sm">
        {/* A width of its own to start from: in a narrow column the actions go under it, and never squeeze it to a sliver. */}
        <div className="flex min-w-0 flex-[1_1_17rem] items-center gap-3">
          <ProgressRing percent={total.percent} complete={total.filled === total.total}>{total.filled}/{total.total}</ProgressRing>
          <div className="min-w-0 space-y-1">
            {(boot.brands?.length ?? 0) > 1
              ? <div className="w-fit max-w-full"><KnowledgeBrandPicker value={profile.brand.id} disabled={save.isPending || start.isPending} beforeChange={guard} /></div>
              : <h2 className="break-words text-lg font-semibold text-a-text">{profile.brand.name}</h2>}
            <p className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-sm tabular-nums text-a-text-2">
              {t('crm.wizard.progress', { filled: total.filled, total: total.total })}
              <InfoTip text={t('crm.sales.profile.caption')} />
              {canEdit && missing && !review && (
                <button type="button" onClick={() => reveal(missing)}
                  className="ml-1.5 inline-flex min-h-6 items-center gap-1 rounded-sm font-medium text-a-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-a-accent">
                  <ArrowDown size={13} aria-hidden />{t('crm.sales.profile.first_empty')}
                </button>
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {chatbot && (
            <Link to="/crm/assistant?tab=knowledge" className="inline-flex items-center gap-1.5 text-sm font-medium text-a-accent-text hover:underline" onClick={event => {
              if (!guard()) { event.preventDefault(); return }
              if (currentBrand() !== profile.brand.id) { setBrand(profile.brand.id); void cache.resetQueries() }
            }}><BookOpen size={15} aria-hidden />{t('crm.wizard.open_knowledge')}</Link>
          )}
          {canEdit && (
            <Button type="button" size="sm" className="crm-ai-fill min-h-9" loading={busy} onClick={() => setPanel(true)}>
              {!busy && <Sparkles size={15} aria-hidden />}{t('crm.sales.profile.fill_ai')}
            </Button>
          )}
        </div>
      </div>

      {canEdit && busy && (
        <div role="status" data-capture="running" className="crm-ai-border space-y-2 overflow-hidden rounded-2xl border bg-a-surface px-4 py-3 shadow-a-sm animate-a-fade">
          <p className="flex items-center gap-2 text-sm text-a-text"><Sparkles size={15} className="crm-ai-text shrink-0" aria-hidden />
            <span className="font-medium">{t('crm.wizard.capturing')}</span>
            <span className="text-a-text-2">{t('crm.sales.profile.capturing_line')}</span>
          </p>
          <span aria-hidden className="block h-1 overflow-hidden rounded-full bg-a-surface-2"><span className="crm-set-sweep crm-ai-fill block h-full rounded-full" /></span>
        </div>
      )}
      {canEdit && !busy && captureQuery.isError && !captureQuery.data && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1"><Notice tone="warning">{errorText(t, captureQuery.error)}</Notice></div>
          <Button type="button" size="sm" variant="secondary" onClick={() => void captureQuery.refetch()}>{t('crm.common.retry')}</Button>
        </div>
      )}
      {canEdit && !busy && !panel && capture?.status === 'failed' && captureError && (
        <div className="flex flex-wrap items-center gap-2">
          <div role="alert" className="min-w-0 flex-1"><Notice tone="warning">{captureError}</Notice></div>
          <Button type="button" size="sm" variant="secondary" onClick={() => setPanel(true)}>{t('crm.sales.profile.open_sources')}</Button>
          <Button type="button" size="sm" variant="ghost" disabled={dismissal.isPending} onClick={() => dismiss()}><X size={14} aria-hidden />{t('crm.sales.profile.dismiss')}</Button>
        </div>
      )}
      {summary !== 'none' && capture && (
        // Loud only while a suggestion would fill an empty field. Beside a profile that is written, it is one calm line.
        <div data-capture="ready" data-weight={summary} className={summary === 'fill'
          ? 'crm-ai-border flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border bg-a-surface px-4 py-2.5 shadow-a-sm animate-a-fade'
          : 'flex flex-wrap items-center gap-x-3 gap-y-1 px-1 animate-a-fade'}>
          <p role="status" className={`flex min-w-0 flex-[1_1_14rem] items-center gap-2 ${summary === 'fill' ? 'text-sm font-medium text-a-text' : 'text-xs text-a-text-2'}`}>
            {summary === 'fill'
              ? <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-lg crm-ai-soft"><Sparkles size={15} /></span>
              : <Sparkles size={14} aria-hidden className="crm-ai-text shrink-0" />}
            {t('crm.wizard.suggestion_count', { count: pending.length })}
            <InfoTip text={t('crm.sales.profile.suggestions_tip')} />
          </p>
          <span className="flex flex-wrap items-center gap-1.5">
            {summary === 'fill' && (
              <Button type="button" size="sm" className="crm-ai-fill" onClick={() => edit(fills, capture.id)}>
                {t('crm.wizard.fill_empty')}<span className="tabular-nums opacity-80">{Object.keys(fills).length}</span>
              </Button>
            )}
            <Button type="button" size="sm" variant={summary === 'fill' || review ? 'secondary' : 'ghost'} aria-pressed={review} onClick={() => setReviewing(!review)}>
              {review ? <><Eye size={14} aria-hidden />{t('crm.sales.profile.show_all')}</> : t('crm.wizard.review_suggestions')}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={dismissal.isPending} onClick={dismissAll}>{t('crm.sales.profile.dismiss_all')}</Button>
          </span>
        </div>
      )}
      {!!capture?.warnings?.length && capture.status === 'ready' && summary === 'fill' && (
        <Notice tone="warning">{capture.warnings.map(code => say(code)).join(' ')}</Notice>
      )}

      {/* Company over Market beside Sales, which holds as many fields as both; four across where there is room. A review
          keeps the two stacks (a group with nothing waiting is left out, and one stack alone takes the width). */}
      <div key={review ? 'review' : 'all'} data-profile-grid={review ? 'review' : 'all'}
        className={`grid items-start gap-4 animate-a-fade ${beside.length > 0 && sales.length > 0 ? '@[66rem]:grid-cols-2' : ''} ${review ? '' : '@[94rem]:grid-cols-4'}`}>
        {beside.length > 0 && <div className={`grid min-w-0 gap-4 ${review ? '' : '@[94rem]:contents'}`}>{beside.map(item => card(item))}</div>}
        {sales.map(item => card(item, !review))}
      </div>

      {save.error && (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1"><Notice tone="danger">{conflict ? t('crm.sales.profile.changed') : refused.length ? t('crm.settings.fix_first') : errorText(t, save.error)}</Notice></div>
          {conflict && <Button type="button" variant="secondary" size="sm" onClick={() => void reload()}><RotateCw size={14} aria-hidden />{t('crm.sales.reload')}</Button>}
        </div>
      )}
      {canEdit && <SaveBar dirty={dirty} valid={refused.length === 0} busy={save.isPending} count={count} submit blocked={conflict} onDiscard={discard} />}
    </form>

      {/* Outside the form: Enter in the panel's website box must not save the profile. */}
      {askAll && (
        <Confirm title={t('crm.sales.profile.dismiss_all_title')} confirm={t('crm.sales.profile.dismiss_all')} danger={false}
          onConfirm={() => { setAskAll(false); dismiss() }} onClose={() => setAskAll(false)}>
          {t('crm.sales.profile.dismiss_all_body', { n: pending.length })}
        </Confirm>
      )}
      {panel && (
        <SidePanel title={t('crm.sales.profile.fill_ai')} onClose={() => setPanel(false)} footer={(
          <div className="flex flex-wrap items-center justify-end gap-3">
            {busy && <span role="status" className="mr-auto text-sm text-a-text-2">{t('crm.wizard.capturing')}</span>}
            <Button type="button" size="sm" className="crm-ai-fill min-h-9" disabled={!canEdit || busy || !hasSource(sources, profile.knowledge)} loading={busy} onClick={beginCapture}>
              {!busy && <Sparkles size={15} aria-hidden />}{t(capture?.status === 'ready' ? 'crm.wizard.capture_again' : 'crm.wizard.capture')}
            </Button>
          </div>
        )}>
          <div className="space-y-3">
            <p className="text-sm leading-relaxed text-a-text-2">{t('crm.sales.profile.sources_line')}</p>
            {!!capture?.warnings?.length && capture.status === 'ready' && <Notice tone="warning">{capture.warnings.map(code => say(code)).join(' ')}</Notice>}
            <ProfileSources value={sources} onChange={value => { setSources(value); setBadCaptureWebsite(false); start.reset() }}
              limits={captureQuery.data?.limits} knowledge={profile.knowledge} website={effectiveValue(profile, fields, 'website')}
              disabled={!canEdit || busy} capture={capture} error={captureError} />
          </div>
        </SidePanel>
      )}
    </div>
  )
}
