import { useId, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ChevronDown, ReceiptText } from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { Notice } from '../../workspace/ui/Notice'
import { failureOf, send } from '../lib/api'
import { errorText } from '../lib/errors'
import { assistantKey, SALES_FIELD, type Assistant } from './assistantData'

const QUANTITIES = ['1', '10', '25', '50', '100', '150', '250', '500', '1000', '2000']

function QuoteNumber({ field, value, options, onChange }: {
  field: 'quantity' | 'total'; value: string; options: string[]; onChange: (value: string) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [typing, setTyping] = useState(false)
  const quantity = field === 'quantity'
  const label = t(`crm.sales.quote.${field}`)
  const choices = [...new Set([...options, value].filter(Boolean))]
  return <div className="min-w-0 space-y-1">
    <label htmlFor={id} className="block font-medium text-a-text">{label}</label>
    {typing ? <div className="relative">
      <input id={id} className={`${SALES_FIELD} pr-10`} value={value} onChange={event => onChange(event.target.value)} autoFocus required
        inputMode={quantity ? 'numeric' : 'decimal'} pattern={quantity ? '[1-9][0-9]{0,7}' : '[0-9]{1,17}([.,][0-9]{1,4})?'}
        type={quantity ? 'number' : 'text'} min={quantity ? 1 : undefined} max={quantity ? 10000000 : undefined} step={quantity ? 1 : undefined} />
      <button type="button" className="absolute inset-y-0 right-0 grid w-9 place-items-center text-a-text-2"
        aria-label={t('crm.sales.quote.choose', { field: label })} onClick={() => setTyping(false)}><ChevronDown size={16} aria-hidden /></button>
    </div> : <select id={id} className={SALES_FIELD} value={value} required onChange={event => {
      if (event.target.value === 'custom') setTyping(true)
      else onChange(event.target.value)
    }}>
      <option value="" disabled>—</option>
      {choices.map(option => <option key={option} value={option}>{option}</option>)}
      <option value="custom">{t(quantity ? 'crm.sales.quote.enter_quantity' : 'crm.sales.quote.enter_total')}</option>
    </select>}
  </div>
}

export function OpportunityQuote({ leadId, data }: { leadId: number; data: Assistant }) {
  const { t } = useTranslation()
  const cache = useQueryClient()
  const currencyId = useId()
  const key = assistantKey(leadId)
  const initial = { quantity: String(data.quote?.quantity ?? ''), total: data.quote?.total ?? '',
    currency: data.quote?.currency ?? data.quote_default?.currency ?? '' }
  const [edit, setEdit] = useState<{ form: typeof initial; revision: number } | null>(null)
  const form = edit?.form ?? initial
  const change = (field: keyof typeof initial, value: string) =>
    setEdit({ revision: edit?.revision ?? data.revision, form: { ...form, [field]: value } })
  const totals = [data.quote, data.quote_default].flatMap(quote => quote?.currency === form.currency && quote.total != null ? [quote.total] : [])
  const save = useMutation({
    mutationFn: (remove: boolean) => send<Assistant>('put', `crm/leads/${leadId}/assistant/quote`, {
      revision: edit?.revision ?? data.revision,
      quote: remove ? null : { quantity: Number(form.quantity), total: form.total.replace(',', '.'), currency: form.currency },
    }),
    onSuccess: next => { cache.setQueryData(key, next); setEdit(null) },
  })
  const changed = failureOf(save.error).code === 'strategy_changed'
  return <details className="group rounded-xl border border-a-border bg-a-surface px-3 py-1 text-sm">
    <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-lg font-semibold text-a-text focus-visible:outline-2 focus-visible:outline-a-accent [&::-webkit-details-marker]:hidden">
      <ReceiptText size={16} aria-hidden className="text-a-text-2" />{t('crm.sales.quote.title')}
      {data.quote && <span className="font-normal text-a-text-2">{data.quote.quantity} · {data.quote.currency} {data.quote.total}</span>}
      <ChevronDown size={14} aria-hidden className="ml-auto shrink-0 text-a-text-2 group-open:rotate-180" />
    </summary>
    <form className="space-y-3 pb-2" onSubmit={event => { event.preventDefault(); if (edit && !changed) save.mutate(false) }}>
      <fieldset disabled={!data.can_review || save.isPending} className="grid gap-3 sm:grid-cols-3">
        <QuoteNumber field="quantity" value={form.quantity} options={QUANTITIES} onChange={value => change('quantity', value)} />
        <QuoteNumber field="total" value={form.total} options={totals} onChange={value => change('total', value)} />
        <div className="min-w-0 space-y-1">
          <label htmlFor={currencyId} className="block font-medium text-a-text">{t('crm.sales.quote.currency')}</label>
          <select id={currencyId} className={SALES_FIELD} value={form.currency} onChange={event => change('currency', event.target.value)} required>
            <option value="" disabled>—</option>
            {(data.quote_currencies ?? (form.currency ? [form.currency] : [])).map(code => <option key={code} value={code}>{code}</option>)}
          </select>
        </div>
      </fieldset>
      {save.error && <Notice tone="danger">{changed
        ? <button type="button" className="underline" onClick={async () => { await cache.invalidateQueries({ queryKey: key }); setEdit(null); save.reset() }}>{t('crm.sales.reload')}</button>
        : errorText(t, save.error)}</Notice>}
      {data.can_review && <div className="flex flex-wrap justify-end gap-2">
        {data.quote && <Button type="button" variant="secondary" size="sm" disabled={save.isPending || changed} onClick={() => save.mutate(true)}>{t('crm.sales.quote.remove')}</Button>}
        <Button type="submit" size="sm" disabled={!edit || changed} loading={save.isPending}>{t('crm.sales.quote.save')}</Button>
      </div>}
    </form>
  </details>
}
