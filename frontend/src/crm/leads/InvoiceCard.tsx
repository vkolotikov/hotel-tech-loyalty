import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { BadgeCheck, ChevronLeft, ChevronRight, Link2, Pencil, ReceiptText } from 'lucide-react'
import { useBoot } from '../CrmProvider'
import { get, send } from '../lib/api'
import { dateTime, money } from '../lib/format'
import { errorText } from '../lib/errors'
import { Button } from '../../workspace/ui/Button'
import { Card } from '../ui/Card'
import { TextInput } from '../ui/inputs'
import { useLeadChanged } from './leadData'
import type { AccountingInvoice, LeadRow } from './leadTypes'

type Status = { number: string | null; state: string | null; invoice: AccountingInvoice | null }

export function InvoiceLine({ lead }: { lead: LeadRow }) {
  const { t, i18n } = useTranslation()
  const invoice = lead.qbo_invoice
  if (!invoice) return null
  const label = invoice.status === 'open' && invoice.sent ? 'sent' : invoice.status
  return <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-a-text-2">
    <ReceiptText size={13} aria-hidden />{invoice.number} · {t(`crm.deals.qb_${label}`)}
    {' · '}{money(invoice.paid ?? invoice.applied, invoice.currency, i18n.language)} {t(invoice.paid === null ? 'crm.deals.qb_applied' : 'crm.deals.qb_received')}
    {lead.qbo_sync_state === 'unavailable' && <> · {t('crm.deals.qb_cached')}</>}
  </span>
}

export function InvoiceCard({ lead }: { lead: LeadRow }) {
  const boot = useBoot()
  return boot.organization.id === 19 && lead.brand_id === 23 ? <InvoiceDetails key={lead.id} lead={lead} /> : null
}

function InvoiceDetails({ lead }: { lead: LeadRow }) {
  const { t, i18n } = useTranslation()
  const boot = useBoot()
  const changed = useLeadChanged()
  const qc = useQueryClient()
  const [input, setInput] = useState<string | null>(null)
  const key = ['crm', 'accounting-invoice', boot.organization.id, lead.brand_id, lead.id]
  const path = 'inquiries/' + lead.id + '/quickbooks-invoice'
  const result = useQuery({ queryKey: key, queryFn: async () => {
    const status = await get<Status>(path)
    if (status.state !== (lead.qbo_sync_state ?? null) || status.invoice?.verified_at !== lead.qbo_invoice?.verified_at) changed()
    return status
  }, staleTime: 60000, refetchInterval: 300000, retry: false })
  const save = useMutation({
    mutationFn: (number: string) => send<Status>('put', `inquiries/${lead.id}/quickbooks-invoice`, { number: number.trim() || null }),
    onSuccess: data => { qc.setQueryData(key, data); setInput(null); changed() },
  })
  const data = result.data ?? { number: lead.qbo_invoice_number, state: lead.qbo_sync_state, invoice: lead.qbo_invoice }
  const inv = data.invoice
  const label = t('crm.deals.qb_number')
  const format = (v: number) => inv ? money(v, inv.currency, i18n.language) : ''
  return <Card title="QuickBooks Online" icon={ReceiptText} tone="success"
    action={data.number && input === null ? <button className="rounded-lg p-2 text-a-text-2 hover:bg-a-surface-2" onClick={() => setInput(data.number ?? '')} aria-label={label}><Pencil size={15} /></button> : undefined}>
    <CustomerInvoices key={String(lead.guest_id) + '/' + (lead.guest?.email ?? '')} lead={lead} linked={data.number ?? null} onSelect={setInput} />
    {(input !== null || !data.number) && <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); save.mutate(input ?? '') }}>
      <label className="min-w-32 flex-1 text-xs font-medium text-a-text-2">{label}
        <TextInput className="mt-1" maxLength={21} value={input ?? ''} disabled={save.isPending} onChange={e => setInput(e.target.value)} />
      </label>
      <Button type="submit" size="sm" loading={save.isPending} disabled={input === null}>{t('crm.deals.qb_link')}</Button>
    </form>}
    {(result.error || save.error) && <p role="alert" className="mt-2 text-sm text-a-danger">{errorText(t, save.error ?? result.error)}</p>}
    {data.number && <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-a-text">{data.number}
      {inv && <span className="rounded-full bg-a-surface-2 px-2 py-1 text-xs">{t(`crm.deals.qb_${inv.status}`)}</span>}
      {inv?.sent && <span className="text-xs text-a-text-2">{t('crm.deals.qb_sent')}</span>}
    </p>}
    {data.state && data.state !== 'matched' && <p role="status" className="mt-2 text-sm text-a-text-2">{t(`crm.deals.qb_${data.state}`)}</p>}
    {inv && <><dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
      {[[t('crm.deals.qb_total'), format(inv.total)], [t(inv.paid === null ? 'crm.deals.qb_applied' : 'crm.deals.qb_received'), format(inv.paid ?? inv.applied)], [t('crm.deals.qb_balance'), format(inv.balance)]].map(([word,value]) =>
        <div key={word}><dt className="text-xs text-a-text-2">{word}</dt><dd className="font-semibold tabular-nums text-a-text">{value}</dd></div>)}
    </dl><p className="mt-2 text-xs text-a-text-2">{t('crm.deals.qb_checked')} · {dateTime(inv.verified_at, i18n.language, boot.venue.timezone)}</p></>}
  </Card>
}

type CustomerHistory = {
  state: string
  checked?: string
  count?: number
  has_payments?: boolean
  incomplete?: boolean
  invoices?: (Omit<AccountingInvoice, 'verified_at'> & { date: string | null })[]
  unapplied?: Record<string, number>
}

function CustomerInvoices({ lead, linked, onSelect }: { lead: LeadRow; linked: string | null; onSelect: (number: string) => void }) {
  const { t, i18n } = useTranslation()
  const boot = useBoot()
  const [page, setPage] = useState(1)
  const { data, isLoading } = useQuery({
    queryKey: ['crm', 'invoice-email-history', boot.organization.id, lead.brand_id, lead.id, lead.guest_id, lead.guest?.email, page],
    queryFn: () => get<CustomerHistory>('inquiries/' + lead.id + '/quickbooks-invoice?history_page=' + page),
    staleTime: 60000, refetchInterval: 300000, retry: false,
  })
  const last = Math.max(1, Math.ceil((data?.count ?? 0) / 10))
  return <section className="mb-4 border-b border-a-border pb-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-semibold text-a-text">{t('crm.deals.qb_email_history')}</h3>
      {data?.has_payments && <span className="inline-flex items-center gap-1 text-xs font-semibold text-a-success"><BadgeCheck size={15} />{t('crm.deals.qb_customer_paid')}</span>}
    </div>
    {isLoading ? <p role="status" className="mt-1 text-xs text-a-text-2">{t('crm.common.loading')}</p>
      : data?.state !== 'matched' ? <p role="status" className="mt-1 text-xs text-a-text-2">{t('crm.deals.qb_' + (data?.state ?? 'unavailable'))}</p>
      : <>{!data.count && <p className="mt-1 text-xs text-a-text-2">{t('crm.deals.qb_no_invoices')}</p>}
        <ul className="divide-y divide-a-border">{data.invoices?.map(inv => <li key={inv.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-2"><strong className="text-a-text">{inv.number || '#' + inv.id}</strong>
              <span className="text-xs text-a-text-2">{inv.date} · {t('crm.deals.qb_' + (inv.status === 'open' && inv.sent ? 'sent' : inv.status))}</span></div>
            <div className="flex flex-wrap gap-x-3 text-xs text-a-text-2">
              <span>{t('crm.deals.qb_total')} {money(inv.total, inv.currency, i18n.language)}</span>
              <span>{t(inv.paid === null ? 'crm.deals.qb_applied' : 'crm.deals.qb_received')} {money(inv.paid ?? inv.applied, inv.currency, i18n.language)}</span>
              <span>{t('crm.deals.qb_balance')} {money(inv.balance, inv.currency, i18n.language)}</span>
            </div>
          </div>
          {inv.number && inv.number !== linked && <button type="button" className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-a-text hover:bg-a-surface-2" onClick={() => onSelect(inv.number)}>
            <Link2 size={14} />{t('crm.deals.qb_choose')}</button>}
        </li>)}</ul>
        {Object.entries(data.unapplied ?? {}).map(([currency, amount]) => <p key={currency} className="mt-2 text-sm text-a-text">{t('crm.deals.qb_unapplied')} · {money(amount, currency, i18n.language)}</p>)}
        {data.incomplete && <p role="status" className="mt-2 text-xs text-a-text-2">{t('crm.deals.qb_incomplete')}</p>}
        {last > 1 || page > 1 ? <div className="mt-2 flex items-center gap-2 text-xs text-a-text-2">
          <button type="button" aria-label={t('crm.common.previous')} disabled={page === 1} onClick={() => setPage(page - 1)}><ChevronLeft size={18} /></button>
          {t('crm.common.page_of', { page, last })}
          <button type="button" aria-label={t('crm.common.next')} disabled={page >= last} onClick={() => setPage(page + 1)}><ChevronRight size={18} /></button>
        </div> : null}
        {data.checked && <p className="mt-2 text-xs text-a-text-2">{t('crm.deals.qb_checked')} · {dateTime(data.checked, i18n.language, boot.venue.timezone)}</p>}
      </>}
  </section>
}
