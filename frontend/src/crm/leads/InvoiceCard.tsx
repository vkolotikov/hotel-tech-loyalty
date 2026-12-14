import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ChevronDown, ChevronLeft, ChevronRight, Link2, ReceiptText, ScanSearch } from 'lucide-react'
import { Dialog } from '../../workspace/ui/Dialog'
import { useToast } from '../ui/Toast'
import { useBoot } from '../CrmProvider'
import { failureOf, get, send } from '../lib/api'
import { dateTime, money } from '../lib/format'
import { errorText } from '../lib/errors'
import { Button } from '../../workspace/ui/Button'
import { Card } from '../ui/Card'
import { TextInput } from '../ui/inputs'
import { useLeadChanged } from './leadData'
import type { AccountingInvoice, LeadRow } from './leadTypes'

type Status = { number: string | null; state: string | null; invoice: AccountingInvoice | null }

export function InvoiceLine({ lead, summaryShown = false }: { lead: LeadRow; summaryShown?: boolean }) {
  const { t, i18n } = useTranslation()
  const invoice = lead.qbo_invoice
  if (!invoice) return null
  const label = invoice.status === 'open' && invoice.sent ? 'sent' : invoice.status
  return <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-a-text-2">
    <span className={`rounded-full px-2 py-0.5 font-semibold ${invoice.status === 'paid' ? 'bg-a-st-confirmed/10 text-a-st-confirmed' : 'bg-a-surface-2 text-a-text'}`}>{t(`crm.deals.qb_${label}`)}</span>
    <ReceiptText size={13} aria-hidden />{invoice.number}
    {!summaryShown && <>{' · '}{t(invoice.paid === null ? 'crm.deals.qb_applied' : 'crm.deals.qb_received')} {money(invoice.paid ?? invoice.applied, invoice.currency, i18n.language)}</>}
    {lead.qbo_sync_state === 'unavailable' && <> · {t('crm.deals.qb_cached')}</>}
  </span>
}

export function InvoiceCard({ lead, summaryShown = false }: { lead: LeadRow; summaryShown?: boolean }) {
  const boot = useBoot()
  return boot.organization.id === 19 && lead.brand_id === 23
    ? <InvoiceDetails key={[lead.id, lead.guest_id, lead.guest?.email].join('/')} lead={lead} summaryShown={summaryShown} /> : null
}

type Invoice = Omit<AccountingInvoice, 'verified_at'> & { date?: string | null }
type CustomerHistory = {
  state: string
  checked?: string
  count?: number
  incomplete?: boolean
  invoices?: Invoice[]
  unapplied?: Record<string, number>
}
type Selection = { number: string | null; previous: string | null; invoice?: Invoice; previousValue: LeadRow['total_value']; previousProduct: LeadRow['deal_product'] }

function InvoiceDetails({ lead, summaryShown }: { lead: LeadRow; summaryShown: boolean }) {
  const { t, i18n } = useTranslation()
  const boot = useBoot()
  const changed = useLeadChanged()
  const qc = useQueryClient()
  const toast = useToast()
  const [input, setInput] = useState<string | null>(null)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [page, setPage] = useState(1)
  const [scan, setScan] = useState(0)
  const [expanded, setExpanded] = useState(!lead.qbo_invoice_number)
  const key = ['crm', 'accounting-invoice', boot.organization.id, lead.brand_id, lead.id, lead.guest_id, lead.guest?.email]
  const result = useQuery({ queryKey: key, queryFn: async () => {
    const status = await get<Status>(`inquiries/${lead.id}/quickbooks-invoice`)
    if (status.state !== (lead.qbo_sync_state ?? null) || status.invoice?.verified_at !== lead.qbo_invoice?.verified_at) changed()
    return status
  }, staleTime: 60000, refetchInterval: 300000, retry: false })
  const history = useQuery({
    queryKey: ['crm', 'invoice-email-history', ...key.slice(2), page, scan],
    queryFn: () => get<CustomerHistory>(`inquiries/${lead.id}/quickbooks-invoice?history_page=${page}${scan ? '&scan=1' : ''}`),
    staleTime: 60000, retry: false, refetchOnWindowFocus: false, refetchInterval: scan ? false : 300000,
  })
  const save = useMutation({
    mutationFn: ({ number, previous, invoice, previousValue, previousProduct }: Selection) => send<Status>('put', `inquiries/${lead.id}/quickbooks-invoice`, {
      number, previous, ...(invoice && { import: true, invoice_id: invoice.id, currency: invoice.currency, total: invoice.total,
        previous_value: previousValue ?? null, previous_product: previousProduct ?? null }),
    }),
    onSuccess: data => {
      qc.setQueryData(key, data)
      setInput(null)
      setSelection(null)
      setExpanded(!data.number)
      changed()
      toast(t('crm.common.saved'))
    },
    onError: () => { changed(); void result.refetch() },
  })
  const data = result.data ?? { number: lead.qbo_invoice_number, state: lead.qbo_sync_state, invoice: lead.qbo_invoice }
  const inv = data.invoice
  const linked = data.number || null
  const rows = history.data
  const last = Math.max(1, Math.ceil((rows?.count ?? 0) / 10))
  const choose = (number: string | null, invoice?: Invoice) => {
    save.reset()
    setSelection({ number, previous: linked, invoice, previousValue: lead.total_value, previousProduct: lead.deal_product })
  }
  const error = failureOf(save.error)
  const refusal = ['unmatched', 'assigned_elsewhere', 'review_contact', 'disconnected', 'unavailable'].includes(error.code)
    ? t(`crm.deals.qb_${error.code}`) : error.status === 409 ? t('crm.invoice.changed') : errorText(t, save.error)
  const scanNow = () => { setExpanded(true); setPage(1); setScan(Date.now()) }

  return <Card title="QuickBooks Online" icon={ReceiptText} tone="success">
    <div className="space-y-3">
      {linked && <section className="space-y-2 border-b border-a-border pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong className="flex items-center gap-1.5 text-sm text-a-text"><Link2 size={14} aria-hidden />{linked}</strong>
          <button type="button" className="rounded px-1 text-xs font-medium text-a-text-2 hover:underline" onClick={() => choose(null)}>{t('crm.invoice.unlink')}</button>
        </div>
        {inv && <>
          <InvoicePreview invoice={inv} compact={summaryShown && lead.qbo_invoice?.verified_at === inv.verified_at} />
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-a-text-2">{t('crm.deals.qb_checked')} · {dateTime(inv.verified_at, i18n.language, boot.venue.timezone)}</span>
            {inv.status !== 'void' && <button type="button" className="min-h-8 font-semibold text-a-accent-text hover:underline" onClick={() => choose(linked, inv)}>{t('crm.invoice.import')}</button>}
          </div>
        </>}
        {data.state && data.state !== 'matched' && <p role="status" className="text-xs text-a-text-2">{t(`crm.deals.qb_${data.state}`)}</p>}
      </section>}
      {result.error && <p role="alert" className="text-sm text-a-danger">{errorText(t, result.error)}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" variant="secondary" loading={!!scan && history.isFetching} onClick={scanNow}>
          <ScanSearch size={15} aria-hidden />{t('crm.invoice.scan')}
        </Button>
        <button type="button" className="min-h-8 text-xs font-semibold text-a-accent-text hover:underline" aria-expanded={input !== null}
          onClick={() => setInput(input === null ? linked ?? '' : null)}>{t(input === null ? 'crm.invoice.manual' : 'crm.common.cancel')}</button>
      </div>
      {input !== null && <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); if (input.trim()) choose(input.trim()) }}>
        <label className="min-w-32 flex-1 text-xs font-medium text-a-text-2">{t('crm.deals.qb_number')}
          <TextInput className="mt-1" maxLength={21} value={input} onChange={e => setInput(e.target.value)} />
        </label>
        <Button type="submit" size="sm" disabled={!input.trim()}>{t('crm.invoice.link')}</Button>
      </form>}
      <section>
        <button type="button" aria-expanded={expanded} className="flex w-full items-center gap-1 text-left text-xs font-semibold text-a-text" onClick={() => setExpanded(!expanded)}>
          {expanded ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
          {t('crm.deals.qb_email_history')}{rows?.count != null && <> · {rows.count}</>}
        </button>
        {expanded && (history.isLoading ? <p role="status" className="mt-1 text-xs text-a-text-2">{t('crm.common.loading')}</p>
          : rows?.state !== 'matched' ? <p role="status" className="mt-1 text-xs text-a-text-2">{t(`crm.deals.qb_${rows?.state ?? 'unavailable'}`)}</p>
          : <>
            {!rows.count && <p className="mt-1 text-xs text-a-text-2">{t('crm.deals.qb_no_invoices')}</p>}
            <ul className="mt-2 space-y-2">{rows.invoices?.map(row => <li key={row.id} className="space-y-2 rounded-xl border border-a-border bg-a-surface-2/40 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-a-text-2">
                  <strong className="text-sm text-a-text">{row.number || '#' + row.id}</strong>{row.date}
                  {inv?.id === row.id && <span className="text-a-st-confirmed">{t('crm.invoice.linked')}</span>}
                </div>
                {row.number && row.status !== 'void' && <button type="button" className="inline-flex min-h-8 items-center gap-1 rounded-lg px-1 text-xs font-semibold text-a-accent-text hover:underline" onClick={() => choose(row.number, row)}>
                  <Link2 size={14} aria-hidden />{t('crm.deals.qb_choose')}</button>}
              </div>
              <InvoicePreview invoice={row} />
            </li>)}</ul>
            {Object.entries(rows.unapplied ?? {}).map(([currency, value]) => <p key={currency} className="mt-2 text-sm text-a-text">{t('crm.deals.qb_unapplied')} · {money(value, currency, i18n.language)}</p>)}
            {rows.incomplete && <p role="status" className="mt-2 text-xs text-a-text-2">{t('crm.deals.qb_incomplete')}</p>}
            {(last > 1 || page > 1) && <div className="mt-2 flex items-center gap-2 text-xs text-a-text-2">
              <button type="button" aria-label={t('crm.common.previous')} disabled={page === 1} onClick={() => setPage(page - 1)}><ChevronLeft size={18} /></button>
              {t('crm.common.page_of', { page, last })}
              <button type="button" aria-label={t('crm.common.next')} disabled={page >= last} onClick={() => setPage(page + 1)}><ChevronRight size={18} /></button>
            </div>}
            {rows.checked && <p className="mt-2 text-xs text-a-text-2">{t('crm.deals.qb_checked')} · {dateTime(rows.checked, i18n.language, boot.venue.timezone)}</p>}
          </>)}
      </section>
    </div>
    {selection && <Dialog title={t(!selection.number ? 'crm.invoice.unlink' : selection.invoice ? 'crm.invoice.import' : 'crm.invoice.link')} onClose={() => setSelection(null)} busy={save.isPending}>
      <div className="space-y-3">
        <p className="text-sm font-semibold text-a-text">{lead.guest?.email} · {selection.number ?? selection.previous}</p>
        {selection.invoice && <InvoicePreview invoice={selection.invoice} />}
        <p className="text-sm text-a-text-2">{t(!selection.number ? 'crm.invoice.unlink_note' : selection.invoice ? 'crm.invoice.import_note' : 'crm.invoice.link_note')}</p>
        {save.isError && <p role="alert" className="text-sm text-a-danger">{refusal}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={() => setSelection(null)} disabled={save.isPending}>{t('crm.common.cancel')}</Button>
          <Button onClick={() => save.mutate(selection)} loading={save.isPending} disabled={error.code === 'changed'}>{t(!selection.number ? 'crm.invoice.unlink' : selection.invoice ? 'crm.invoice.import' : 'crm.invoice.link')}</Button>
        </div>
      </div>
    </Dialog>}
  </Card>
}

function InvoicePreview({ invoice, compact = false }: { invoice: Invoice; compact?: boolean }) {
  const { t, i18n } = useTranslation()
  const format = (value: number) => money(value, invoice.currency, i18n.language)
  const label = invoice.status === 'open' && invoice.sent ? 'sent' : invoice.status
  return <div className="space-y-2">
    {!compact && <>
      <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${invoice.status === 'paid' ? 'bg-a-st-confirmed/10 text-a-st-confirmed' : 'bg-a-surface-2 text-a-text-2'}`}>{t(`crm.deals.qb_${label}`)}</span>
      <dl className="flex flex-wrap gap-2 text-sm">
        {[[t('crm.deals.qb_total'), format(invoice.total)], [t(invoice.paid === null ? 'crm.deals.qb_applied' : 'crm.deals.qb_received'), format(invoice.paid ?? invoice.applied)], [t('crm.deals.qb_balance'), format(invoice.balance)]].map(([word,value]) =>
          <div key={word} className="min-w-0 flex-1 basis-20"><dt className="text-xs text-a-text-2">{word}</dt><dd className="break-words font-semibold tabular-nums text-a-text">{value}</dd></div>)}
      </dl>
    </>}
    {!!invoice.items?.length && <ul className="divide-y divide-a-border border-t border-a-border">
      {invoice.items.map((item, index) => <li key={index} className="flex flex-wrap items-baseline justify-between gap-x-2 py-1.5 text-xs">
        <span className="min-w-0 break-words font-medium text-a-text">{item.name}</span>
        <span className="tabular-nums text-a-text-2">{item.quantity != null && item.unit_price != null && <>{item.quantity.toLocaleString(i18n.language)} × {new Intl.NumberFormat(i18n.language, { style: 'currency', currency: invoice.currency, maximumFractionDigits: 6 }).format(item.unit_price)}{item.amount != null && ' · '}</>}
          {item.amount != null && <strong className="text-a-text">{format(item.amount)}</strong>}</span>
      </li>)}
    </ul>}
  </div>
}
