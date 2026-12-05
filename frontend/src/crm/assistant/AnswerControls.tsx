import { useId, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import { Field } from '../../workspace/ui/Field'
import { Select, TextInput, Toggle } from '../ui/inputs'
import { Pill } from '../ui/Pill'
import { MARKETS_MAX, addMarket, marketName, marketOptions, useChoices, withUseIn, type ItemForm, type ItemProblem } from './knowledge'
import { Choice, Problem } from './parts'
import type { KnowledgeControls, UseIn } from './types'

/**
 * The four controls of an answer (owner 2026-12-05, docs/crm-knowledge-controls.md), in the answer's form: the
 * markets it is for, where it is used, whether every email draft is handed it, and the days it holds. The countries
 * and their number are the server's (`controls`); every decision here is knowledge.ts's. Whether an answer is used
 * is the server's one rule (KnowledgeItem::usableFor): this only writes what the rule reads.
 */
export function AnswerControls({ form, onChange, controls, problems }: {
  form: ItemForm
  onChange: (next: ItemForm) => void
  controls: KnowledgeControls | null
  problems: readonly ItemProblem[]
}) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const marketsId = useId()
  const offered = controls?.markets
  const max = controls?.markets_max ?? MARKETS_MAX
  const options = useMemo(() => marketOptions(offered ?? [], form.markets, lang), [offered, form.markets, lang])
  const full = form.markets.length >= max
  const chatOnly = form.use_in === 'chat'
  const words: Record<UseIn, { label: string; line: string }> = {
    all: { label: t('crm.assistant.knowledge.use_all', 'All'), line: t('crm.assistant.knowledge.use_all_line', 'Emails and the website chat') },
    email: { label: t('crm.assistant.knowledge.use_email', 'Emails'), line: t('crm.assistant.knowledge.use_email_line', 'Email drafts and inbox reply drafts') },
    chat: { label: t('crm.assistant.knowledge.use_chat', 'Website chat'), line: t('crm.assistant.knowledge.use_chat_line', 'The website\'s assistant only') },
  }

  return (
    <fieldset className="space-y-4 rounded-xl border border-a-border p-3">
      <legend className="px-1 text-xs font-medium text-a-text-2">{t('crm.assistant.knowledge.controls', 'Where and when it is used')}</legend>

      <div>
        <span id={marketsId} className="mb-1 block text-xs font-medium text-a-text-2">{t('crm.assistant.knowledge.markets', 'Markets')}</span>
        <ul aria-labelledby={marketsId} className="mb-2 flex flex-wrap gap-1.5">
          {form.markets.length === 0 && <li><Pill>{t('crm.assistant.knowledge.every_market', 'Every market')}</Pill></li>}
          {form.markets.map(code => {
            const name = marketName(code, lang)
            return (
              <li key={code} className="inline-flex max-w-full items-center gap-1 rounded-full border border-a-border bg-a-surface-2 py-0.5 pl-2.5 pr-1 text-xs text-a-text">
                <span className="truncate">{name}</span>
                <button type="button" onClick={() => onChange({ ...form, markets: form.markets.filter(c => c !== code) })}
                  aria-label={t('crm.assistant.remove_item', 'Remove {{item}}', { item: name })} className="rounded-full p-0.5 text-a-text-2 hover:text-a-danger">
                  <X size={12} aria-hidden />
                </button>
              </li>
            )
          })}
        </ul>
        {options.length > 0 && (
          <label className="block">
            <span className="sr-only">{t('crm.assistant.knowledge.add_market', 'Add a market')}</span>
            <Select value="" disabled={full} onChange={e => onChange({ ...form, markets: addMarket(form.markets, e.target.value, offered ?? [], max) })}>
              <option value="">{t('crm.assistant.knowledge.add_market', 'Add a market')}</option>
              {options.map(option => <option key={option.code} value={option.code}>{option.name}</option>)}
            </Select>
          </label>
        )}
        <span className="mt-1 block text-xs text-a-text-2">
          {full
            ? t('crm.assistant.knowledge.markets_full', 'At most {{max}} markets.', { max })
            : t('crm.assistant.knowledge.markets_hint', 'An enquiry from another market is not answered from it. None chosen: every market.')}
        </span>
      </div>

      <Choice label={t('crm.assistant.knowledge.use_in', 'Use in')} columns="sm:grid-cols-3" value={form.use_in}
        options={useChoices(controls).map(use => ({ value: use, label: words[use].label, line: words[use].line }))}
        onChange={next => onChange(withUseIn(form, next))} />

      <Toggle label={t('crm.assistant.knowledge.pinned', 'Always include in emails')} disabled={chatOnly} checked={!chatOnly && form.always_in_emails}
        hint={chatOnly
          ? t('crm.assistant.knowledge.pinned_chat', 'Not for an answer used in the website chat only.')
          : t('crm.assistant.knowledge.pinned_hint', 'Every email draft is handed it, whatever the customer asked. Five answers at most.')}
        onChange={on => onChange({ ...form, always_in_emails: on })} />

      <div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('crm.assistant.knowledge.valid_from', 'Valid from')}>
            <TextInput type="date" value={form.valid_from} onChange={e => onChange({ ...form, valid_from: e.target.value })} />
          </Field>
          <Field label={t('crm.assistant.knowledge.valid_until', 'Valid until')}>
            <TextInput type="date" value={form.valid_until} min={form.valid_from || undefined} aria-invalid={problems.includes('dates_order') || undefined}
              onChange={e => onChange({ ...form, valid_until: e.target.value })} />
          </Field>
        </div>
        {problems.includes('dates_order') && <Problem>{t('crm.assistant.knowledge.dates_order', 'The last day cannot be before the first.')}</Problem>}
        <span className="mt-1 block text-xs text-a-text-2">{t('crm.assistant.knowledge.valid_hint', 'Outside these days the answer is used nowhere. It stays in the list.')}</span>
      </div>
    </fieldset>
  )
}
