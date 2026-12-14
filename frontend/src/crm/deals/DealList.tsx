import { useState } from 'react'
import { DealBulkActions } from './DealBulkActions'
import { useMutation } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowDown, ArrowUp, ArrowUpDown, ArrowRight, Ban, BadgeCheck, CheckCircle2, CircleCheckBig, ExternalLink, ListPlus, Pencil, RotateCcw, UserRound } from 'lucide-react'
import { priceAction } from './dealPrice'
import { useBoot } from '../CrmProvider'
import { send } from '../lib/api'
import { errorText } from '../lib/errors'
import { dayLabel, money } from '../lib/format'
import { useRecords } from '../lib/useRecords'
import { Avatar } from '../ui/Avatar'
import { ActionMenu, type MenuItem } from '../ui/Menu'
import { Pill } from '../ui/Pill'
import { useToast } from '../ui/Toast'
import { useLeadChanged } from '../leads/leadData'
import type { CustomField } from '../leads/leadTypes'
import { CustomFieldsView } from '../leads/CustomFields'
import { amount, customText, dayOf, followUp } from '../leads/leadLogic'
import { dueIn } from '../leads/listLogic'
import { ContactLinks, NextCell } from '../leads/parts'
import { rowOpens } from '../leads/recordLogic'
import { dealActions, dealItem, dealState, paidInFullBody, stillOwed, sortDirection, type DealSort, type DealView, type DealColumn, type DealRow } from './dealLogic'
import { DealStep, PayPill } from './DealStep'
import { dealStateLabel } from './dealWords'
import { useStep, type Step } from './useStep'

/** What a row asks the page to open (a dialog or a form the page holds). */
export type DealAsk = { kind: 'task' | 'cancel' | 'pay' | 'price'; deal: DealRow }

/**
 * The deals as a list (round 2; round 5 "opening tabs, slides or popups"; owner 2026-12-06 "modernize and make
 * something similar like leads list … add task option"): the leads list's frame — a deal opens in its lead's panel on
 * the Deal tab (its name is the link, Ctrl-click still opens a tab, a press on the row's empty space does the same),
 * one row per deal under a header row on a wide screen, a card on a phone, and a "…" menu on each: open it, add a task,
 * the next step done, move on, completed, paid in full, the contact, cancel or open it again. The next step's cell adds
 * a task where there is none. What each deal allows is `dealActions`; every write is the server's.
 */
export function DealList({ deals, columns, fields, view, owners, onSort, onAsk }: { owners: string[]; view: DealView; onSort: (key: DealSort, direction: 'asc' | 'desc') => void; deals: DealRow[]; fields: CustomField[]; columns: Record<DealColumn, boolean>; onAsk: (ask: DealAsk) => void }) {
  const { t } = useTranslation()
  const records = useRecords()
  const step = useStep()
  const actions = useDealMenu(step, onAsk)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [busy, setBusy] = useState(false)
  const choose = (id: number) => setSelected(current => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const all = deals.length > 0 && selected.size === deals.length
  const pageLabel = t('crm.leads.select_page', 'Select this page')
  const pageCheck = <input type="checkbox" className="h-4 w-4 accent-a-accent" aria-label={pageLabel}
    ref={el => { if (el) el.indeterminate = selected.size > 0 && !all }}
    checked={all} disabled={busy} onChange={() => setSelected(all ? new Set() : new Set(deals.map(d => d.id)))} />
  const name = (deal: DealRow) => deal.guest?.full_name || deal.guest?.email || t('crm.common.no_name', 'No name')
  const heading = (key: DealSort, label: string, css = '') => {
    const current = view.sort === key ? sortDirection(view) : null
    const Icon = current === 'asc' ? ArrowUp : current === 'desc' ? ArrowDown : ArrowUpDown
    return <th scope="col" aria-sort={current === 'asc' ? 'ascending' : current === 'desc' ? 'descending' : undefined} className={`whitespace-nowrap px-3 py-2.5 font-medium ${css}`}>
      <button type="button" className="inline-flex items-center gap-1 hover:underline focus-visible:outline-a-accent" onClick={() => onSort(key, current ? (current === 'asc' ? 'desc' : 'asc') : sortDirection({ sort: key }))}>
        {label}<Icon size={13} aria-hidden />
      </button>
    </th>
  }
  const row = { choose, selected, bulkBusy: busy, fields, columns, step, actions, onAsk, href: (id: number) => records.href('lead', id, 'deal'), open: (id: number) => records.open('lead', id, 'deal') }
  return (
    <>
      {selected.size > 0 && <DealBulkActions selected={selected} owners={owners} step={step} allowStep={deals.every(d => !selected.has(d.id) || dealState(d) === 'active')}
        onClear={() => setSelected(new Set())} onBusy={setBusy} />}
      <label className="flex min-h-11 items-center gap-3 border-b border-a-border px-4 text-sm text-a-text-2 md:hidden">{pageCheck}{pageLabel}</label>
      <div data-crm-menu-scroll className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-a-border text-left text-xs font-medium text-a-text-2">
              <th scope="col" className="w-10 pl-4">{pageCheck}</th>
              {heading('name', t('crm.deals.col_deal', 'Deal'))}
              {columns.product_details && <th scope="col" className="px-3 py-2.5 font-medium">{t('crm.deals.col_item_short', 'For')}</th>}
              {columns.amount && heading('amount', t('crm.deals.col_amount', 'Amount'), 'text-right')}
              {columns.payment && <th scope="col" className="px-3 py-2.5 font-medium">{t('crm.deals.col_payment', 'Payment')}</th>}
              {columns.fulfillment && <th scope="col" className="px-3 py-2.5 font-medium">{t('crm.deals.col_step', 'Step')}</th>}
              {columns.next_action && <th scope="col" className="px-3 py-2.5 font-medium">{t('crm.deals.col_next', 'Next step')}</th>}
              {columns.due_date && heading('due_date', t('crm.deals.col_due', 'Due'))}
              {columns.owner && heading('owner', t('crm.deals.col_owner', 'Owner'))}
              {fields.map(f => <th scope="col" key={f.id} className="min-w-28 px-3 py-2.5 font-medium">{f.label}</th>)}
              <th scope="col" className="w-12 py-2.5 pr-3"><span className="sr-only">{t('crm.leads.actions', 'Actions')}</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-a-border">
            {deals.map(deal => <WideRow key={deal.id} deal={deal} name={name(deal)} {...row} />)}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-a-border md:hidden">
        {deals.map(deal => <PhoneCard key={deal.id} deal={deal} name={name(deal)} {...row} />)}
      </ul>
    </>
  )
}

/** The "…" menu's items for a deal, and the one write it makes itself (paid in full); the others are the step's. */
function useDealMenu(step: Step, onAsk: (ask: DealAsk) => void) {
  const { t } = useTranslation()
  const boot = useBoot()
  const toast = useToast()
  const changed = useLeadChanged()
  const records = useRecords()
  const paid = useMutation({
    mutationFn: (deal: DealRow) => send('patch', `deals/${deal.id}/payment`, paidInFullBody(deal.total_value)),
    onSuccess: () => { changed(); toast(t('crm.deals.paid_toast', 'Paid in full')) },
    onError: e => toast(errorText(t, e), 'danger'),
  })
  const done = useMutation({
    mutationFn: (deal: DealRow) => send('post', `inquiries/${deal.id}/complete-task`),
    onSuccess: () => { changed(); toast(t('crm.leads.next_done', 'Next step done')) },
    onError: e => toast(errorText(t, e), 'danger'),
  })
  const items = (deal: DealRow): (MenuItem | 'divider' | { heading: string })[] => {
    const can = dealActions(deal, step.working)
    const out: (MenuItem | 'divider' | { heading: string })[] = [
      { key: 'open', label: t('crm.deals.open', 'Open the deal'), icon: ExternalLink, onSelect: () => records.open('lead', deal.id, 'deal') },
      { key: 'task', label: t('crm.leads.task_add_short', 'Add a task'), icon: ListPlus, onSelect: () => onAsk({ kind: 'task', deal }) },
      { key: 'price', label: t(priceAction(deal)), icon: Pencil, onSelect: () => onAsk({ kind: 'price', deal }) },
    ]
    if (followUp(deal, boot.venue.today)) out.push({ key: 'done', label: t('crm.leads.next_mark_done_long', 'Next step done'), icon: CheckCircle2, onSelect: () => done.mutate(deal) })
    const work: MenuItem[] = []
    if (can.next) work.push({ key: 'next', label: t('crm.deals.step_next', 'Move on to {{step}}', { step: step.label(can.next) }), icon: ArrowRight, onSelect: () => step.set(deal.id, can.next as string) })
    if (can.complete) work.push({ key: 'complete', label: t('crm.deals.complete', 'Mark completed'), icon: CircleCheckBig, onSelect: () => step.set(deal.id, 'completed') })
    if (can.paidInFull && !deal.qbo_invoice && !deal.builder_paid_at) work.push({ key: 'paid', label: t('crm.deals.pay_full', 'Paid in full'), icon: BadgeCheck, onSelect: () => paid.mutate(deal) })
    if (work.length) out.push('divider', ...work)
    if (deal.guest_id) out.push('divider', { key: 'contact', label: t('crm.leads.open_contact', 'Open the contact'), icon: UserRound, onSelect: () => records.open('contact', deal.guest_id as number) })
    if (can.reopen) {
      out.push('divider', { heading: t('crm.deals.reopen_at', 'Open it again at') },
        ...step.working.map(s => ({ key: `re-${s}`, label: step.label(s), icon: RotateCcw, onSelect: () => step.set(deal.id, s) })))
    }
    if (can.cancel) out.push('divider', { key: 'cancel', label: t('crm.deals.cancel', 'Cancel the deal'), icon: Ban, danger: true, onSelect: () => onAsk({ kind: 'cancel', deal }) })
    return out
  }
  return { items, busy: (id: number) => (paid.isPending && paid.variables?.id === id) || (done.isPending && done.variables?.id === id) }
}

interface RowProps {
  choose: (id: number) => void
  selected: ReadonlySet<number>
  bulkBusy: boolean
  columns: Record<DealColumn, boolean>
  fields: CustomField[]
  deal: DealRow
  name: string
  step: Step
  actions: ReturnType<typeof useDealMenu>
  onAsk: (ask: DealAsk) => void
  href: (id: number) => string
  open: (id: number) => void
}

function Owed({ deal }: { deal: DealRow }) {
  const { t, i18n } = useTranslation()
  const boot = useBoot()
  const paid = amount(deal.paid_amount)
  const owed = stillOwed(deal.total_value, deal.paid_amount)
  if (deal.qbo_invoice || dealState(deal) === 'cancelled' || owed === null || owed <= 0 || paid === null || deal.payment_status === 'paid') return null
  return <span className="block text-xs font-medium text-a-st-pending">{t('crm.deals.owed', '{{amount}} still to pay', { amount: money(owed, deal.value_currency ?? boot.venue.currency, i18n.language) })}</span>
}

/** A closed deal says so beside its name (the Closed view lists both kinds together). */
function StateChip({ deal }: { deal: DealRow }) {
  const { t } = useTranslation()
  const state = dealState(deal)
  if (state === 'active') return null
  return <Pill tone={state === 'completed' ? 'success' : 'danger'}>{dealStateLabel(t, deal)}</Pill>
}

function Who({ deal, name, href }: Pick<RowProps, 'deal' | 'name' | 'href'>) {
  const state = dealState(deal)
  return (
    <div className="flex min-w-0 items-start gap-3">
      <Avatar name={name} tone={state === 'active' ? 'accent' : 'neutral'} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <Link to={href(deal.id)} className={`truncate font-medium hover:underline focus-visible:outline-2 focus-visible:outline-a-accent ${state === 'cancelled' ? 'text-a-text-2' : 'text-a-text'}`}>{name}</Link>
          <StateChip deal={deal} />
        </div>
        {deal.guest?.company && <p className="truncate text-xs text-a-text-2">{deal.guest.company}</p>}
      </div>
    </div>
  )
}

function SelectDeal({ deal, name, choose, selected, bulkBusy }: Pick<RowProps, 'deal' | 'name' | 'choose' | 'selected' | 'bulkBusy'>) {
  const { t } = useTranslation()
  return <input type="checkbox" checked={selected.has(deal.id)} disabled={bulkBusy} onChange={() => choose(deal.id)}
    aria-label={t('crm.leads.select_named', 'Choose {{name}}', { name })} className="h-4 w-4 shrink-0 accent-a-accent" />
}

function DealPrice({ deal, onAsk, name }: Pick<RowProps, 'deal' | 'onAsk' | 'name'>) {
  const { t, i18n } = useTranslation()
  const boot = useBoot()
  const value = amount(deal.total_value)
  const action = t(priceAction(deal))
  return <button type="button" className="inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-lg px-1 text-sm font-medium hover:bg-a-surface-2 focus-visible:outline-2 focus-visible:outline-a-accent"
    aria-label={action + ' · ' + name} title={action} onClick={() => onAsk({ kind: 'price', deal })}>
    {value === null ? <span className="text-a-accent-text">{action}</span>
      : <span className={dealState(deal) === 'cancelled' ? 'text-a-text-2 line-through' : 'text-a-text'}>{money(value, deal.value_currency ?? boot.venue.currency, i18n.language)}</span>}
    <Pencil size={12} aria-hidden className="shrink-0 text-a-text-2" />
  </button>
}

function WideRow({ deal, name, columns, fields, step, actions, onAsk, href, open, ...selection }: RowProps) {
  const { t, i18n } = useTranslation()
  const boot = useBoot()
  const lang = i18n.language
  const late = dueIn(deal.next_task_completed ? null : deal.next_task_due, boot.venue.today)?.state === 'late'
  const item = dealItem(deal)
  const busy = step.busy(deal.id) || actions.busy(deal.id)
  return (
    <tr onClick={e => { if (rowOpens(e.target as Element | null, e.defaultPrevented)) open(deal.id) }}
      className={`group cursor-pointer align-top transition-colors hover:bg-a-surface-2/60 ${selection.selected.has(deal.id) ? 'bg-a-accent/10' : ''} ${busy ? 'opacity-60' : ''}`}>
      <td className="w-10 py-3 pl-4 align-middle" onClick={e => e.stopPropagation()}><SelectDeal deal={deal} name={name} {...selection} /></td>
      <td className="py-3 px-3">
        <div className="flex min-w-0 items-start gap-2">
          <div className="min-w-0 flex-1"><Who deal={deal} name={name} href={href} /></div>
          <span className="shrink-0 opacity-100 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:focus-within:opacity-100"><ContactLinks guest={deal.guest} name={name} /></span>
        </div>
      </td>
      {columns.product_details && (
        <td className="max-w-44 px-3 py-3">
          <span className="block truncate text-sm text-a-text">{item ?? '—'}</span>
          {((deal.num_rooms ?? 0) > 1 || (deal.event_pax ?? 0) > 0) && (
            <span className="block text-xs text-a-text-2">{(deal.num_rooms ?? 0) > 1 ? t('crm.deals.rooms', '{{count}} rooms', { count: deal.num_rooms ?? 0 }) : t('crm.deals.people', '{{count}} people', { count: deal.event_pax ?? 0 })}</span>
          )}
        </td>
      )}
      {columns.amount && (
        <td className="px-3 py-3 text-right tabular-nums">
          <DealPrice deal={deal} name={name} onAsk={onAsk} />
          <Owed deal={deal} />
        </td>
      )}
      {columns.payment && <td className="px-3 py-2.5"><PayPill deal={deal} name={name} onPay={() => onAsk({ kind: 'pay', deal })} /></td>}
      {columns.fulfillment && <td className="px-3 py-3"><DealStep deal={deal} name={name} step={step} onCancel={() => onAsk({ kind: 'cancel', deal })} /></td>}
      {columns.next_action && (
        <td className="max-w-44 px-3 py-3">
          <NextCell lead={deal} today={boot.venue.today} lang={lang} onAdd={() => onAsk({ kind: 'task', deal })} />
        </td>
      )}
      {columns.due_date && (
        <td className={`whitespace-nowrap px-3 py-3 text-xs ${late ? 'font-medium text-a-danger' : 'text-a-text-2'}`}>
          {deal.next_task_due && !deal.next_task_completed ? dayLabel(dayOf(deal.next_task_due), lang) : '—'}
        </td>
      )}
      {columns.owner && (
        <td className="max-w-36 px-3 py-3">
          <span className="flex min-w-0 items-center gap-2">
            <Avatar name={deal.assigned_to} size="sm" />
            <span className={`block truncate text-sm ${deal.assigned_to ? 'text-a-text' : 'font-medium text-a-st-pending'}`}>{deal.assigned_to || t('crm.deals.owner_none', 'Nobody yet')}</span>
          </span>
        </td>
      )}
      {fields.map(f => <td key={f.id} className="max-w-52 break-words px-3 py-3">{customText(f, deal.deal_custom_data?.[f.key], t('crm.common.yes', 'Yes'), t('crm.common.no', 'No')) || '—'}</td>)}
      <td className="py-2 pr-3">
        <span className="flex items-center justify-end">
          <ActionMenu label={t('crm.deals.menu_named', 'More for the deal with {{name}}', { name })} items={actions.items(deal)} />
        </span>
      </td>
    </tr>
  )
}

function PhoneCard({ deal, name, columns, fields, step, actions, onAsk, href, ...selection }: RowProps) {
  const { t, i18n } = useTranslation()
  const boot = useBoot()
  const lang = i18n.language
  return (
    <li className={`space-y-2 px-4 py-3 ${selection.selected.has(deal.id) ? 'bg-a-accent/10' : ''} ${step.busy(deal.id) || actions.busy(deal.id) ? 'opacity-60' : ''}`}>
      <div className="flex items-start gap-2">
        <SelectDeal deal={deal} name={name} {...selection} />
        <div className="min-w-0 flex-1">
          <Who deal={deal} name={name} href={href} />
          {columns.product_details && dealItem(deal) && <p className="mt-0.5 truncate pl-12 text-xs text-a-text-2">{dealItem(deal)}</p>}
        </div>
        {columns.amount && (
          <span className="min-w-0 max-w-[42%] text-right tabular-nums">
            <DealPrice deal={deal} name={name} onAsk={onAsk} />
            <Owed deal={deal} />
          </span>
        )}
        <ActionMenu label={t('crm.deals.menu_named', 'More for the deal with {{name}}', { name })} items={actions.items(deal)} />
      </div>
      {(columns.payment || columns.fulfillment) && <div className="flex flex-wrap items-start gap-3">
        {columns.payment && <PayPill deal={deal} name={name} onPay={() => onAsk({ kind: 'pay', deal })} />}
        {columns.fulfillment && <DealStep deal={deal} name={name} step={step} onCancel={() => onAsk({ kind: 'cancel', deal })} />}
      </div>}
      {columns.next_action && <NextCell lead={deal} today={boot.venue.today} lang={lang} onAdd={() => onAsk({ kind: 'task', deal })} />}
      {(columns.owner || columns.due_date) && <dl className="flex flex-wrap gap-x-4 text-xs text-a-text-2">
        {columns.owner && <div className="flex gap-1"><dt>{t('crm.deals.col_owner', 'Owner')}</dt><dd>{deal.assigned_to || t('crm.deals.owner_none', 'Nobody yet')}</dd></div>}
        {columns.due_date && <div className="flex gap-1"><dt>{t('crm.deals.col_due', 'Due')}</dt><dd>{deal.next_task_due && !deal.next_task_completed ? dayLabel(dayOf(deal.next_task_due), lang) : '—'}</dd></div>}
      </dl>}
      {fields.length > 0 && <CustomFieldsView fields={fields} values={deal.deal_custom_data} />}
    </li>
  )
}
