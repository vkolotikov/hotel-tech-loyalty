import { useId, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Check, Cpu, PenLine, Plus, RotateCcw, Scale, SlidersHorizontal, TextQuote, X } from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { Notice } from '../../workspace/ui/Notice'
import { send } from '../lib/api'
import { errorText } from '../lib/errors'
import { TipField } from '../settings/formKit'
import { ReadOnlyNote, SaveBar } from '../settings/parts'
import { useUnsaved } from '../settings/unsaved'
import { Card } from '../ui/Card'
import { IconButton } from '../ui/IconButton'
import { InfoTip } from '../ui/InfoTip'
import { QueryState } from '../ui/QueryState'
import { Select, TextArea, TextInput } from '../ui/inputs'
import { useToast } from '../ui/Toast'
import { TONE_CHIP } from '../ui/tones'
import {
  CUSTOMER_LANGUAGE, EFFORTS, FORMALITIES, GREETINGS, LENGTHS, PRICE_POLICIES, SPEEDS, addPhrase, changedFromDefault, changes, isDirty, languageName,
  MESSAGE_STYLES, STYLE_KEYS, modelOptions, offered, phraseRefusal, problems, range, removePhrase, settingsErrorKey,
  type EmailSettings, type EmailSettingsAnswer,
} from './emailSettingsLogic'
import { useEmailSettings } from './profileQueries'
import '../settings/settings.css'

/**
 * A brand's email-assistant settings (Settings, Business & email, `?part=email`; the server's EmailSettings): which
 * model writes its customer emails and how hard it thinks, the style, the price policy, when a follow-up is due and
 * the brand's own lines. Everyone who drafts reads them; a manager changes them, and only the settings that were
 * changed are sent. What may be chosen, every limit and every default are the answer's.
 *
 * Round 6 (owner 2026-12-05, "easier to understand"): the four groups are cards beside each other; a setting with a
 * handful of choices shows every one with its one-line meaning (the default carries a badge) instead of hiding them
 * in a list; the first line says whether anything differs from the defaults and puts them back; and Save is the same
 * bar as everywhere in Settings, there while something changed.
 */
export function EmailSettingsCard({ canEdit }: { canEdit: boolean }) {
  const { scope, queryKey, query } = useEmailSettings()
  const answer = query.data
  return (
    <QueryState loading={query.isLoading} error={answer ? null : query.error} rows={3} onRetry={() => void query.refetch()}>
      {answer && <SettingsForm key={answer.brand.id} answer={answer} canEdit={canEdit} scope={scope} queryKey={queryKey} />}
    </QueryState>
  )
}

const HINT = 'mt-1 text-xs text-a-text-2'

type Choice<T> = { value: T; name: string; hint?: string; isDefault: boolean }

/**
 * How many option cards stand in a row, by how many there are and how wide their own group is: never a row that leaves
 * a hole (three as a list until three fit; four as two pairs until four fit).
 */
const CHOICE_COLUMNS: Record<number, string> = {
  2: 'grid-cols-2',
  3: 'grid-cols-1 @[36rem]:grid-cols-3',
  4: 'grid-cols-2 @[46rem]:grid-cols-4',
  5: 'grid-cols-1 @[56rem]:grid-cols-5',
}

/**
 * A setting with a handful of choices, all in sight: each a small card with its name, one line on what it does and a
 * badge on the default. Radios underneath, so the keyboard and a screen reader get a radio group.
 */
function ChoiceCards<T extends string>({ label, tip, value, choices, disabled, onChange }: {
  label: string; tip?: string; value: T; choices: Choice<T>[]; disabled: boolean; onChange: (value: T) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  return (
    <div className="@container min-w-0">
      <div className="mb-1.5 flex min-h-5 items-center gap-1">
        <span id={id} className="text-xs font-medium text-a-text-2">{label}</span>
        {tip && <InfoTip text={tip} />}
      </div>
      <div role="radiogroup" aria-labelledby={id} className={`grid gap-2 ${CHOICE_COLUMNS[choices.length] ?? 'grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))]'}`}>
        {choices.map(choice => {
          const on = choice.value === value
          return (
            <label key={choice.value} data-choice={choice.value} data-on={on || undefined}
              className={`crm-set-choice flex min-w-0 flex-col gap-1 rounded-xl border px-3 py-2 transition-colors ${disabled ? '' : 'cursor-pointer'} ${on ? 'border-a-accent bg-a-accent/10' : `border-a-border bg-a-surface-2/40 ${disabled ? '' : 'hover:border-a-text-2/50'}`}`}>
              <span className="flex items-start gap-2">
                <input type="radio" className="sr-only" name={id} value={choice.value} checked={on} onChange={() => onChange(choice.value)} />
                <span aria-hidden className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border ${on ? 'border-a-accent bg-a-accent' : 'border-a-text-2/50'}`}>
                  {on && <span className="h-1.5 w-1.5 rounded-full bg-a-surface" />}
                </span>
                <span className="min-w-0 flex-1 text-sm font-medium leading-snug text-a-text">
                  {choice.name}
                  {/* After the name's last word, so a long name keeps the card's whole width; a space and no margin,
                      so a badge that wraps starts under the name's first letter. */}
                  {choice.isDefault && ' '}
                  {choice.isDefault && <span className="inline-block rounded-full bg-a-surface-2 px-1.5 align-middle text-xs font-normal leading-5 text-a-text-2">{t('crm.sales.email_settings.default_badge')}</span>}
                </span>
              </span>
              {choice.hint && <span className="text-xs leading-snug text-a-text-2">{choice.hint}</span>}
            </label>
          )
        })}
      </div>
    </div>
  )
}

/** A few numbers to choose from, as one segmented row (radios underneath); the default carries its badge. */
function Segments({ label, tip, value, numbers, usual, disabled, onChange }: {
  label: string; tip?: string; value: number; numbers: number[]; usual: number; disabled: boolean; onChange: (value: number) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  return (
    <div className="min-w-0">
      <div className="mb-1.5 flex min-h-5 items-center gap-1">
        <span id={id} className="text-xs font-medium text-a-text-2">{label}</span>
        {tip && <InfoTip text={tip} />}
      </div>
      <div role="radiogroup" aria-labelledby={id} className="inline-flex max-w-full flex-wrap gap-1 rounded-xl border border-a-border bg-a-surface-2/40 p-1">
        {numbers.map(number => {
          const on = number === value
          return (
            <label key={number} data-choice={number} data-on={on || undefined}
              className={`crm-set-choice inline-flex min-h-8 min-w-11 items-center justify-center gap-1.5 rounded-lg px-3 text-sm tabular-nums transition-colors ${disabled ? '' : 'cursor-pointer'} ${on ? 'bg-a-accent/15 font-semibold text-a-text shadow-a-sm' : `text-a-text-2 ${disabled ? '' : 'hover:text-a-text'}`}`}>
              <input type="radio" className="sr-only" name={id} value={number} checked={on} onChange={() => onChange(number)} />
              {number}
              {number === usual && <span className="rounded-full bg-a-surface-2 px-1.5 text-xs font-normal leading-5 text-a-text-2">{t('crm.sales.email_settings.default_badge')}</span>}
            </label>
          )
        })}
      </div>
    </div>
  )
}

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
  useUnsaved('email-settings', dirty)
  const refused = problems(form, limits)
  const changed = changedFromDefault(form, defaults)
  const phraseProblem = phraseRefusal(form.never_say, phrase, limits)
  const locked = !canEdit || save.isPending
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (canEdit && dirty && refused.length === 0) save.mutate()
  }
  const discard = () => { setDraft(null); setPhrase(''); save.reset() }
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
  /** A choice's name in a list, marked when it is what a brand that set nothing gets. */
  const mark = (name: string, isDefault: boolean) => isDefault ? t('crm.sales.email_settings.default_mark', { name }) : name
  const language = (i18n.language || 'en').split('-')[0]
  const words = (length: string) => ({ from: options.lengths?.[length]?.[0] ?? '', to: options.lengths?.[length]?.[1] ?? '' })

  return (
    <form className="@container space-y-4" onSubmit={submit} noValidate>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-a-border bg-a-surface px-4 py-2.5 shadow-a-sm">
        <span aria-hidden className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${TONE_CHIP.ai}`}><SlidersHorizontal size={15} /></span>
        <div className="flex min-w-0 flex-[1_1_9rem] items-center gap-1.5">
          <h2 className="min-w-0 truncate text-sm font-semibold text-a-text">{t('crm.sales.email_settings.title')}</h2>
          <InfoTip text={t('crm.sales.email_settings.description')} />
        </div>
        <span data-settings-state={changed > 0 ? 'changed' : 'default'} role="status"
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${changed > 0 ? TONE_CHIP.pending : TONE_CHIP.success}`}>
          {changed > 0 ? <SlidersHorizontal size={13} aria-hidden /> : <Check size={13} aria-hidden />}
          {changed > 0 ? t('crm.sales.email_settings.changed', { n: changed }) : t('crm.sales.email_settings.all_default')}
        </span>
        {canEdit && changed > 0 && (
          <Button type="button" size="sm" variant="ghost" disabled={save.isPending} onClick={() => setDraft({ ...form, ...defaults })}>
            <RotateCcw size={14} aria-hidden />{t('crm.sales.email_settings.reset')}
          </Button>
        )}
      </div>
      {!canEdit && <ReadOnlyNote>{t('crm.sales.email_settings.read_only')}</ReadOnlyNote>}

      {options.styles && <fieldset disabled={locked} className="min-w-0">
        <Card title={t('crm.learning.styles')} icon={TextQuote} tone="ai" description={t('crm.learning.styles_tip')}>
          <div className="grid gap-4 @[64rem]:grid-cols-3">
            {STYLE_KEYS.map(key => <ChoiceCards key={key} label={t(`crm.learning.${key}`)} disabled={locked}
              value={form[key] ?? 'auto'} onChange={value => set({ [key]: value })}
              choices={offered<string>(MESSAGE_STYLES[key], options.styles?.[key]).map(value => ({
                value, name: t(`crm.learning.style.${value}`), hint: t(`crm.learning.hint.${value}`), isDefault: value === defaults[key],
              }))} />)}
          </div>
        </Card>
      </fieldset>}

      {/* Two stacks beside each other where there is room (a short card leaves no hole beside a tall one): the model
          and the rules, then the style and the brand's own lines. */}
      <fieldset disabled={locked} className="grid min-w-0 items-start gap-4 @[64rem]:grid-cols-2">
        <div className="grid min-w-0 gap-4">
          <Card title={t('crm.sales.email_settings.groups.model')} icon={Cpu} tone="ai">
            <div className="space-y-4">
              <div className="max-w-md">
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
              </div>
              <ChoiceCards label={t('crm.sales.email_settings.effort_label')} value={form.effort} disabled={locked} onChange={effort => set({ effort })}
                choices={offered(EFFORTS, options.efforts).map(effort => ({
                  value: effort, name: t(`crm.sales.email_settings.effort.${effort}`), hint: t(`crm.sales.email_settings.effort_hint.${effort}`), isDefault: effort === defaults.effort,
                }))} />
              <ChoiceCards label={t('crm.sales.email_settings.speed_label')} value={form.speed} disabled={locked} onChange={speed => set({ speed })}
                choices={offered(SPEEDS, options.speeds).map(speed => ({
                  value: speed, name: t(`crm.sales.email_settings.speed.${speed}`), hint: t(`crm.sales.email_settings.speed_hint.${speed}`), isDefault: speed === defaults.speed,
                }))} />
            </div>
          </Card>

          <Card title={t('crm.sales.email_settings.groups.rules')} icon={Scale} tone="pending">
            <div className="space-y-4">
              <ChoiceCards label={t('crm.sales.email_settings.price_policy_label')} tip={t('crm.sales.email_settings.price_policy_tip')} value={form.price_policy}
                disabled={locked} onChange={price_policy => set({ price_policy })}
                choices={offered(PRICE_POLICIES, options.price_policies).map(policy => ({
                  value: policy, name: t(`crm.sales.email_settings.price_policy.${policy}`), hint: t(`crm.sales.email_settings.price_policy_hint.${policy}`),
                  isDefault: policy === defaults.price_policy,
                }))} />
              <div className="flex flex-wrap items-start gap-x-6 gap-y-4">
                <div className="w-full max-w-[14rem]">
                  <TipField label={t('crm.sales.email_settings.follow_up_label')} tip={t('crm.sales.email_settings.follow_up_tip')}>
                    {id => (
                      <Select id={id} value={form.follow_up_after_days} onChange={event => set({ follow_up_after_days: Number(event.target.value) })}>
                        {range(limits.follow_up_after_days).map(days => <option key={days} value={days}>{mark(String(days), days === defaults.follow_up_after_days)}</option>)}
                      </Select>
                    )}
                  </TipField>
                </div>
                <Segments label={t('crm.sales.email_settings.open_points_label')} tip={t('crm.sales.email_settings.open_points_tip')} value={form.open_points_named}
                  numbers={range(limits.open_points_named)} usual={defaults.open_points_named} disabled={locked} onChange={open_points_named => set({ open_points_named })} />
              </div>
            </div>
          </Card>
        </div>

        <div className="grid min-w-0 gap-4">
          <Card title={t('crm.sales.email_settings.groups.style')} icon={PenLine} tone="accent">
            <div className="space-y-4">
              <ChoiceCards label={t('crm.sales.email_settings.length_label')} tip={t('crm.sales.email_settings.length_tip')} value={form.length} disabled={locked}
                onChange={length => set({ length })}
                choices={offered(LENGTHS, Object.keys(options.lengths ?? {})).map(length => ({
                  value: length, name: t(`crm.sales.email_settings.length.${length}`, words(length)), hint: t(`crm.sales.email_settings.length_hint.${length}`, words(length)),
                  isDefault: length === defaults.length,
                }))} />
              <ChoiceCards label={t('crm.sales.email_settings.formality_label')} value={form.formality} disabled={locked} onChange={formality => set({ formality })}
                choices={offered(FORMALITIES, options.formalities).map(formality => ({
                  value: formality, name: t(`crm.sales.email_settings.formality.${formality}`), hint: t(`crm.sales.email_settings.formality_hint.${formality}`),
                  isDefault: formality === defaults.formality,
                }))} />
              <ChoiceCards label={t('crm.sales.email_settings.greeting_label')} value={form.greeting} disabled={locked} onChange={greeting => set({ greeting })}
                choices={offered(GREETINGS, options.greetings).map(greeting => ({
                  value: greeting, name: t(`crm.sales.email_settings.greeting.${greeting}`), hint: t(`crm.sales.email_settings.greeting_hint.${greeting}`),
                  isDefault: greeting === defaults.greeting,
                }))} />
              <div className="max-w-md">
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
            </div>
          </Card>

          <Card title={t('crm.sales.email_settings.groups.lines')} icon={TextQuote} tone="success">
            <div className="space-y-4">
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
            </div>
          </Card>
        </div>
      </fieldset>

      {save.error && <div role="alert"><Notice tone="danger">{t(settingsErrorKey(save.error) ?? '', errorText(t, save.error))}</Notice></div>}
      {canEdit && <SaveBar dirty={dirty} valid={refused.length === 0} busy={save.isPending} count={Object.keys(changes(form, saved)).length} submit onDiscard={discard} />}
    </form>
  )
}
