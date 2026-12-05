import { useId, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { Cpu, PenLine, Plus, Scale, SlidersHorizontal, TextQuote, X } from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { Notice } from '../../workspace/ui/Notice'
import { get, params, send } from '../lib/api'
import { brandParam } from '../lib/brand'
import { errorText } from '../lib/errors'
import { PartHeading, TipField } from '../settings/formKit'
import { Card } from '../ui/Card'
import { IconButton } from '../ui/IconButton'
import { InfoTip } from '../ui/InfoTip'
import { QueryState } from '../ui/QueryState'
import { Select, TextArea, TextInput } from '../ui/inputs'
import { useToast } from '../ui/Toast'
import {
  CUSTOMER_LANGUAGE, EFFORTS, FORMALITIES, GREETINGS, LENGTHS, PRICE_POLICIES, SPEEDS, addPhrase, changedFromDefault, changes, isDirty, languageName,
  modelOptions, offered, phraseRefusal, problems, range, removePhrase, settingsErrorKey,
  type Effort, type EmailSettings, type EmailSettingsAnswer, type Formality, type Greeting, type Length, type PricePolicy, type Speed,
} from './emailSettingsLogic'

/**
 * A brand's email-assistant settings (Settings, Business profile; the server's EmailSettings): which model writes its
 * customer emails and how hard it thinks, the style, the price policy, when a follow-up is due and the brand's own
 * lines. Everyone who drafts reads them; a manager changes them, and only the settings that were changed are sent.
 * What may be chosen, every limit and every default are the answer's.
 */
export function EmailSettingsCard({ canEdit }: { canEdit: boolean }) {
  const { t } = useTranslation()
  const [search] = useSearchParams()
  const brand = brandParam()
  const requested = Number(search.get('for_brand'))
  const target = brand === 'all' && Number.isSafeInteger(requested) && requested > 0 ? requested : null
  const scope = params({ for_brand: target })
  const queryKey = ['crm', 'email-settings', brand, target] as const
  const query = useQuery({ queryKey, queryFn: () => get<EmailSettingsAnswer>(`crm/email-settings${scope}`) })
  const answer = query.data
  const changed = answer ? changedFromDefault(answer.settings, answer.defaults) : 0

  return (
    <Card title={t('crm.sales.email_settings.title')} description={t('crm.sales.email_settings.description')} icon={SlidersHorizontal} tone="ai"
      hint={answer ? (changed > 0 ? t('crm.sales.email_settings.changed', { n: changed }) : t('crm.sales.email_settings.all_default')) : undefined} className="mt-4">
      <QueryState loading={query.isLoading} error={answer ? null : query.error} rows={3} onRetry={() => void query.refetch()}>
        {answer && <SettingsForm key={answer.brand.id} answer={answer} canEdit={canEdit} scope={scope} queryKey={queryKey} />}
      </QueryState>
    </Card>
  )
}

const GRID = 'grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-3'
const HINT = 'mt-1 text-xs text-a-text-2'

function SettingsForm({ answer, canEdit, scope, queryKey }: { answer: EmailSettingsAnswer; canEdit: boolean; scope: string; queryKey: readonly unknown[] }) {
  const { t, i18n } = useTranslation()
  const toast = useToast()
  const cache = useQueryClient()
  const neverId = useId()
  const { settings: saved, defaults, options, limits } = answer
  const [draft, setDraft] = useState<EmailSettings | null>(null)
  const [phrase, setPhrase] = useState('')
  const form = draft ?? saved
  const set = (patch: Partial<EmailSettings>) => setDraft({ ...form, ...patch })
  const save = useMutation({
    mutationFn: () => send<EmailSettingsAnswer>('put', `crm/email-settings${scope}`, changes(form, saved)),
    onSuccess: next => {
      cache.setQueryData(queryKey, next)
      setDraft(null)
      toast(t('crm.sales.email_settings.saved'))
    },
  })
  const dirty = isDirty(form, saved)
  const refused = problems(form, limits)
  const phraseProblem = phraseRefusal(form.never_say, phrase, limits)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (canEdit && dirty && refused.length === 0) save.mutate()
  }
  const addNever = () => {
    if (phraseProblem) return
    set({ never_say: addPhrase(form.never_say, phrase, limits) })
    setPhrase('')
  }
  const onPhraseKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return
    // Enter in this box adds the phrase: it never saves the whole form.
    event.preventDefault()
    addNever()
  }
  /** A choice's name, marked when it is what a brand that set nothing gets. */
  const mark = (name: string, isDefault: boolean) => isDefault ? t('crm.sales.email_settings.default_mark', { name }) : name
  const language = (i18n.language || 'en').split('-')[0]

  return (
    <form className="space-y-5" onSubmit={submit} noValidate>
      <fieldset disabled={!canEdit || save.isPending} className="min-w-0 space-y-5">
        <section className="space-y-2">
          <PartHeading icon={Cpu} title={t('crm.sales.email_settings.groups.model')} />
          <div className={GRID}>
            <TipField label={t('crm.sales.email_settings.model_label')} tip={t('crm.sales.email_settings.model_tip')}>
              {id => (
                <Select id={id} value={form.model} onChange={event => set({ model: event.target.value })}>
                  {modelOptions(options.models, defaults.model, form.model).map(model => (
                    <option key={model.id} value={model.id}>
                      {model.isDefault ? mark(model.name, true)
                        : model.factor ? t('crm.sales.email_settings.model_cost', { model: model.name, factor: model.factor }) : model.name}
                    </option>
                  ))}
                </Select>
              )}
            </TipField>
            <TipField label={t('crm.sales.email_settings.effort_label')}>
              {id => (<>
                <Select id={id} value={form.effort} aria-describedby={`${id}-hint`} onChange={event => set({ effort: event.target.value as Effort })}>
                  {offered(EFFORTS, options.efforts).map(effort => (
                    <option key={effort} value={effort}>{mark(t(`crm.sales.email_settings.effort.${effort}`), effort === defaults.effort)}</option>
                  ))}
                </Select>
                <p id={`${id}-hint`} className={HINT}>{t(`crm.sales.email_settings.effort_hint.${form.effort}`)}</p>
              </>)}
            </TipField>
            <TipField label={t('crm.sales.email_settings.speed_label')}>
              {id => (<>
                <Select id={id} value={form.speed} aria-describedby={`${id}-hint`} onChange={event => set({ speed: event.target.value as Speed })}>
                  {offered(SPEEDS, options.speeds).map(speed => (
                    <option key={speed} value={speed}>{mark(t(`crm.sales.email_settings.speed.${speed}`), speed === defaults.speed)}</option>
                  ))}
                </Select>
                <p id={`${id}-hint`} className={HINT}>{t(`crm.sales.email_settings.speed_hint.${form.speed}`)}</p>
              </>)}
            </TipField>
          </div>
        </section>

        <section className="space-y-2">
          <PartHeading icon={PenLine} title={t('crm.sales.email_settings.groups.style')} />
          <div className={GRID}>
            <TipField label={t('crm.sales.email_settings.length_label')} tip={t('crm.sales.email_settings.length_tip')}>
              {id => (
                <Select id={id} value={form.length} onChange={event => set({ length: event.target.value as Length })}>
                  {offered(LENGTHS, Object.keys(options.lengths ?? {})).map(length => {
                    const words = options.lengths?.[length]
                    return <option key={length} value={length}>{mark(t(`crm.sales.email_settings.length.${length}`, { from: words?.[0] ?? '', to: words?.[1] ?? '' }), length === defaults.length)}</option>
                  })}
                </Select>
              )}
            </TipField>
            <TipField label={t('crm.sales.email_settings.formality_label')}>
              {id => (
                <Select id={id} value={form.formality} onChange={event => set({ formality: event.target.value as Formality })}>
                  {offered(FORMALITIES, options.formalities).map(formality => (
                    <option key={formality} value={formality}>{mark(t(`crm.sales.email_settings.formality.${formality}`), formality === defaults.formality)}</option>
                  ))}
                </Select>
              )}
            </TipField>
            <TipField label={t('crm.sales.email_settings.greeting_label')}>
              {id => (
                <Select id={id} value={form.greeting} onChange={event => set({ greeting: event.target.value as Greeting })}>
                  {offered(GREETINGS, options.greetings).map(greeting => (
                    <option key={greeting} value={greeting}>{mark(t(`crm.sales.email_settings.greeting.${greeting}`), greeting === defaults.greeting)}</option>
                  ))}
                </Select>
              )}
            </TipField>
            <TipField label={t('crm.sales.email_settings.language_label')} tip={t('crm.sales.email_settings.language_tip')}>
              {id => (
                <Select id={id} value={form.language} onChange={event => set({ language: event.target.value })}>
                  {(options.languages ?? [CUSTOMER_LANGUAGE]).map(code => (
                    <option key={code} value={code}>
                      {code === CUSTOMER_LANGUAGE ? mark(t('crm.sales.email_settings.language_customer'), code === defaults.language) : languageName(code, language)}
                    </option>
                  ))}
                </Select>
              )}
            </TipField>
          </div>
        </section>

        <section className="space-y-2">
          <PartHeading icon={Scale} title={t('crm.sales.email_settings.groups.rules')} />
          <div className={GRID}>
            <TipField label={t('crm.sales.email_settings.price_policy_label')} tip={t('crm.sales.email_settings.price_policy_tip')}>
              {id => (
                <Select id={id} value={form.price_policy} onChange={event => set({ price_policy: event.target.value as PricePolicy })}>
                  {offered(PRICE_POLICIES, options.price_policies).map(policy => (
                    <option key={policy} value={policy}>{mark(t(`crm.sales.email_settings.price_policy.${policy}`), policy === defaults.price_policy)}</option>
                  ))}
                </Select>
              )}
            </TipField>
            <TipField label={t('crm.sales.email_settings.follow_up_label')} tip={t('crm.sales.email_settings.follow_up_tip')}>
              {id => (
                <Select id={id} value={form.follow_up_after_days} onChange={event => set({ follow_up_after_days: Number(event.target.value) })}>
                  {range(limits.follow_up_after_days).map(days => <option key={days} value={days}>{mark(String(days), days === defaults.follow_up_after_days)}</option>)}
                </Select>
              )}
            </TipField>
            <TipField label={t('crm.sales.email_settings.open_points_label')} tip={t('crm.sales.email_settings.open_points_tip')}>
              {id => (
                <Select id={id} value={form.open_points_named} onChange={event => set({ open_points_named: Number(event.target.value) })}>
                  {range(limits.open_points_named).map(points => <option key={points} value={points}>{mark(String(points), points === defaults.open_points_named)}</option>)}
                </Select>
              )}
            </TipField>
          </div>
        </section>

        <section className="space-y-2">
          <PartHeading icon={TextQuote} title={t('crm.sales.email_settings.groups.lines')} />
          <div className="grid min-w-0 gap-4 lg:grid-cols-2">
            <TipField label={t('crm.sales.email_settings.closing_label')} tip={t('crm.sales.email_settings.closing_tip')}>
              {id => (
                <TextInput id={id} value={form.closing_line} maxLength={limits.closing_line} placeholder={t('crm.sales.email_settings.closing_placeholder')}
                  aria-invalid={refused.includes('closing_line') || undefined} onChange={event => set({ closing_line: event.target.value })} />
              )}
            </TipField>
            <TipField label={t('crm.sales.email_settings.mention_label')} tip={t('crm.sales.email_settings.mention_tip')}>
              {id => (
                <TextArea id={id} rows={2} value={form.always_mention} maxLength={limits.always_mention} placeholder={t('crm.sales.email_settings.mention_placeholder')}
                  aria-invalid={refused.includes('always_mention') || undefined} onChange={event => set({ always_mention: event.target.value })} />
              )}
            </TipField>
          </div>
          <div className="min-w-0">
            <div className="mb-1 flex min-h-5 items-center gap-1">
              <span id={neverId} className="text-xs font-medium text-a-text-2">{t('crm.sales.email_settings.never_label')}</span>
              <InfoTip text={t('crm.sales.email_settings.never_tip')} />
              <span className="text-xs tabular-nums text-a-text-2">{t('crm.sales.email_settings.never_count', { used: form.never_say.length, limit: limits.never_say })}</span>
            </div>
            {form.never_say.length > 0 && (
              <ul aria-labelledby={neverId} className="mb-2 flex flex-wrap gap-1.5">
                {form.never_say.map(item => (
                  <li key={item} className={`inline-flex min-h-8 max-w-full items-center gap-0.5 rounded-full border border-a-border bg-a-surface-2 pl-3 text-sm text-a-text ${canEdit ? '' : 'pr-3'}`}>
                    <span className="min-w-0 truncate">{item}</span>
                    {canEdit && <IconButton icon={X} size="sm" label={t('crm.sales.email_settings.never_remove', { phrase: item })} onClick={() => set({ never_say: removePhrase(form.never_say, item) })} />}
                  </li>
                ))}
              </ul>
            )}
            {!canEdit && form.never_say.length === 0 && <p className="text-sm text-a-text-2">{t('crm.common.none')}</p>}
            {canEdit && (
              <div className="flex max-w-md items-center gap-2">
                <TextInput aria-labelledby={neverId} value={phrase} maxLength={limits.phrase} disabled={phraseProblem === 'full'}
                  placeholder={t('crm.sales.email_settings.never_placeholder')} onChange={event => setPhrase(event.target.value)} onKeyDown={onPhraseKey} />
                <Button type="button" size="sm" variant="secondary" disabled={phraseProblem !== null} onClick={addNever}><Plus size={15} aria-hidden />{t('crm.common.add')}</Button>
              </div>
            )}
            {canEdit && phraseProblem === 'known' && phrase.trim() !== '' && <p role="status" className={HINT}>{t('crm.sales.email_settings.errors.phrase_known')}</p>}
            {canEdit && phraseProblem === 'full' && <p role="status" className={HINT}>{t('crm.sales.email_settings.errors.phrase_full')}</p>}
          </div>
        </section>
      </fieldset>

      {save.error && <Notice tone="danger">{t(settingsErrorKey(save.error) ?? '', errorText(t, save.error))}</Notice>}
      {canEdit
        ? <div className="flex flex-wrap items-center gap-2 border-t border-a-border pt-3">
          <Button type="submit" size="sm" loading={save.isPending} disabled={!dirty || refused.length > 0}>{t('crm.common.save')}</Button>
          {dirty && <Button type="button" size="sm" variant="secondary" disabled={save.isPending} onClick={() => { setDraft(null); setPhrase(''); save.reset() }}>{t('crm.sales.email_settings.discard')}</Button>}
        </div>
        : <p className="border-t border-a-border pt-3 text-xs text-a-text-2">{t('crm.sales.email_settings.read_only')}</p>}
    </form>
  )
}
