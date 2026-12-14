import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Button } from '../../workspace/ui/Button'
import { Dialog } from '../../workspace/ui/Dialog'
import { Field } from '../../workspace/ui/Field'
import { Notice } from '../../workspace/ui/Notice'
import { useBoot } from '../CrmProvider'
import { failureOf, send } from '../lib/api'
import { errorText } from '../lib/errors'
import { TextInput } from '../ui/inputs'
import { useToast } from '../ui/Toast'
import { useLeadChanged } from '../leads/leadData'
import { LeadCurrency } from '../leads/LeadCurrency'
import { amount } from '../leads/leadLogic'
import type { DealRow } from './dealLogic'
import { fixedPrice, priceAction, priceBody } from './dealPrice'

export function PriceDialog({ deal, onClose }: { deal: DealRow; onClose: () => void }) {
  const { t } = useTranslation()
  const boot = useBoot()
  const toast = useToast()
  const changed = useLeadChanged()
  const [product, setProduct] = useState(deal.deal_product ?? '')
  const [value, setValue] = useState(String(amount(deal.total_value) ?? ''))
  const [currency, setCurrency] = useState(deal.value_currency ?? boot.venue.currency)
  const locked = fixedPrice(deal)
  const body = priceBody(deal, product, value, currency)
  const save = useMutation({
    mutationFn: (payload: NonNullable<typeof body>) => send('patch', `deals/${deal.id}/payment`, payload),
    onSuccess: () => { changed(); toast(t('crm.common.saved')); onClose() },
    onError: () => changed(),
  })
  return <Dialog title={t(priceAction(deal))} onClose={onClose} busy={save.isPending}>
    <form className="space-y-4" onSubmit={event => { event.preventDefault(); if (body) save.mutate(body) }}>
      {save.isError && <Notice tone="danger">{failureOf(save.error).status === 409 ? t('crm.invoice.changed') : errorText(t, save.error)}</Notice>}
      <p className="text-sm font-medium text-a-text-2">{deal.guest?.full_name || deal.guest?.email}</p>
      <Field label={t('crm.invoice.product')}>
        <TextInput value={product} maxLength={255} onChange={event => setProduct(event.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('crm.deals.total')}>
          <TextInput inputMode="decimal" disabled={locked} aria-invalid={!body || undefined} value={value} onChange={event => setValue(event.target.value)} />
        </Field>
        <Field label={t('crm.leads.currency')}>
          <LeadCurrency value={currency} disabled={locked || (deal.value_currency !== 'XXX' && (Number(deal.paid_amount) > 0 || deal.rate_offered != null))} onChange={setCurrency} />
        </Field>
      </div>
      {locked && <p className="text-xs text-a-text-2">{t('crm.invoice.source_price')}</p>}
      {!body && <p role="alert" className="text-sm text-a-danger">{t('crm.invoice.invalid')}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="secondary" disabled={save.isPending} onClick={onClose}>{t('crm.common.cancel')}</Button>
        <Button type="submit" disabled={!body} loading={save.isPending}>{t('crm.common.save')}</Button>
      </div>
    </form>
  </Dialog>
}
