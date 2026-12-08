import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight, BadgeCheck, Ban, BriefcaseBusiness, Check, CheckSquare, CircleCheckBig, CreditCard, ListPlus, RotateCcw, XCircle } from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { useBoot } from '../CrmProvider'
import { get, params, send } from '../lib/api'
import { errorText } from '../lib/errors'
import { dateTime, money } from '../lib/format'
import { Card } from '../ui/Card'
import { ActionMenu } from '../ui/Menu'
import { QueryState } from '../ui/QueryState'
import { useToast } from '../ui/Toast'
import { splitBuckets, type Task } from '../tasks/taskLogic'
import { TaskList } from '../tasks/TaskList'
import { CancelDealDialog } from '../deals/CancelDeal'
import { dealActions, dealState, paidInFullBody, stillOwed } from '../deals/dealLogic'
import { DealFieldsCard } from '../deals/DealFieldsCard'
import { PayPill } from '../deals/DealStep'
import { useStep } from '../deals/useStep'
import { PaymentDialog } from '../deals/PaymentDialog'
import { useLeadChanged } from './leadData'
import { amount } from './leadLogic'
import { NextCell } from './parts'
import { dealOf } from './recordLogic'
import type { LeadDetail, MetaList } from './leadTypes'

/**
 * The Deal tab of a won lead, the deal's own view (round 5; owner 2026-12-06 "modernize … similar like leads … details
 * view … add task option"): what it is worth and how far it is at a glance; a closed deal says so and opens again from
 * a step; its steps — a press sets one (`PATCH deals/{id}/stage`), "Move on" takes the next; its payment — the value,
 * what was paid and what is still owed, the payment's state (`PATCH deals/{id}/payment`) and "Paid in full"; beside them
 * the next step and the open tasks, with Add a task; and at the foot Completed and Cancel. On a wide panel the work
 * stands beside the tasks (`@container`). What a deal allows is `dealActions`.
 */
export function DealTab({ lead, onAddTask, onTasks }: { lead: LeadDetail; onAddTask: () => void; onTasks: () => void }) {
  const { t, i18n } = useTranslation()
  const boot = useBoot()
  const lang = i18n.language
  const toast = useToast()
  const changed = useLeadChanged()
  const step = useStep()
  const [paying, setPaying] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const deal = dealOf(lead)
  const name = lead.guest?.full_name || lead.guest?.email || t('crm.common.no_name', 'No name')
  const state = dealState(deal)
  const can = dealActions(deal, step.working)
  const current = deal.fulfillment_stage
  const at = step.working.findIndex(s => s === current)
  const cur = lead.value_currency ?? boot.venue.currency
  const value = amount(deal.total_value)
  const paid = amount(deal.paid_amount) ?? 0
  const owed = stillOwed(deal.total_value, deal.paid_amount)
  const full = useMutation({
    mutationFn: () => send('patch', `deals/${deal.id}/payment`, paidInFullBody(deal.total_value)),
    onSuccess: () => { changed(); toast(t('crm.deals.paid_toast', 'Paid in full')) },
    onError: e => toast(errorText(t, e), 'danger'),
  })
  const busy = step.busy(deal.id)
  const reopen = step.working.map(s => ({ key: s, label: step.label(s), icon: RotateCcw, onSelect: () => step.set(deal.id, s) }))

  return (
    <div className="@container space-y-4">
      {state === 'active' && <Card icon={BriefcaseBusiness} title={t('crm.deals.workflow', 'Deal steps')}
        action={<Button size="sm" className="max-w-[min(48vw,22rem)]" loading={busy} onClick={() => step.set(deal.id, can.next ?? 'completed')}
          aria-label={can.next ? t('crm.deals.step_next_named', 'Move {{name}} on to {{step}}', { name, step: step.label(can.next) }) : t('crm.deals.complete', 'Mark completed')}>
          <ArrowRight size={14} className="shrink-0" /><span className="truncate">{can.next ? t('crm.deals.step_next', 'Move on to {{step}}', { step: step.label(can.next) }) : t('crm.deals.complete', 'Mark completed')}</span>
        </Button>}>
        <div className="mb-3 flex flex-wrap items-baseline gap-2">
          <strong className="break-words text-sm text-a-text [overflow-wrap:anywhere]">{step.label(current)}</strong>
          {at >= 0 && <span className="text-xs text-a-text-2">{t('crm.leads.stage_of', 'step {{at}} of {{total}}', { at: at + 1, total: step.working.length })}</span>}
        </div>
        <ol aria-label={t('crm.deals.steps', 'Steps')} className="grid gap-1.5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,7rem),1fr))]">
          {step.working.map((s, i) => <li key={s} className="min-w-0">
            <button type="button" disabled={busy || i === at} onClick={() => step.set(deal.id, s)} title={step.label(s)}
              aria-current={i === at ? 'step' : undefined}
              aria-label={i === at ? t('crm.deals.step_here', '{{step}}, where the deal is', { step: step.label(s) }) : t('crm.deals.step_set', 'Set the step: {{step}}', { step: step.label(s) })}
              className={`w-full rounded-lg border px-2 py-2 text-left text-xs focus-visible:outline-2 focus-visible:outline-a-accent ${i === at ? 'border-a-accent bg-a-accent/12 font-semibold text-a-accent-text' : 'border-a-border text-a-text-2 hover:bg-a-surface-2'}`}>
              <span className="flex items-center gap-1.5">{i < at ? <Check size={13} className="shrink-0 text-a-st-confirmed" /> : <span className="tabular-nums">{i + 1}</span>}<span className="truncate">{step.label(s)}</span></span>
            </button>
          </li>)}
        </ol>
        {deal.fulfillment_started_at && <p className="mt-3 text-xs text-a-text-2">{t('crm.deals.started', 'Started {{when}}', { when: dateTime(deal.fulfillment_started_at, lang, boot.venue.timezone) })}</p>}
      </Card>}

      {state !== 'active' && (
        <div role="status" className={`flex flex-wrap items-center gap-3 rounded-2xl border px-4 py-3 ${state === 'completed' ? 'border-a-st-confirmed/30 bg-a-st-confirmed/8' : 'border-a-danger/30 bg-a-danger/8'}`}>
          <span aria-hidden className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${state === 'completed' ? 'bg-a-st-confirmed/15 text-a-st-confirmed' : 'bg-a-danger/15 text-a-danger'}`}>
            {state === 'completed' ? <CircleCheckBig size={18} /> : deal.status === 'Lost' ? <XCircle size={18} /> : <Ban size={18} />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-a-text">
              {state === 'completed' ? t('crm.deals.closed_completed', 'This deal is completed') : deal.status === 'Lost' ? t('crm.deals.closed_lost', 'The lead was marked lost') : t('crm.deals.closed_cancelled', 'This deal was cancelled')}
            </p>
            {state === 'completed' && deal.fulfillment_completed_at && <p className="text-xs text-a-text-2">{dateTime(deal.fulfillment_completed_at, lang, boot.venue.timezone)}</p>}
            {deal.status === 'Lost' && <p className="text-xs text-a-text-2">{t('crm.deals.closed_lost_line', 'Change the lead\'s stage to work on it again.')}</p>}
          </div>
          {can.reopen && (
            <ActionMenu label={t('crm.deals.reopen', 'Open it again')} items={[{ heading: t('crm.deals.reopen_at', 'Open it again at') }, ...reopen]} align="right"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-a-border bg-a-surface px-3 text-sm font-semibold text-a-text hover:bg-a-surface-2 focus-visible:outline-2 focus-visible:outline-a-accent"
              button={<><RotateCcw size={14} aria-hidden />{t('crm.deals.reopen', 'Open it again')}</>} />
          )}
        </div>
      )}

      <dl className="grid grid-cols-3 gap-2">
        <Figure label={t('crm.deals.total', 'Deal value')} value={money(value, cur, lang)} strike={state === 'cancelled'} />
        <Figure label={t('crm.deals.paid', 'Paid')} value={money(paid, cur, lang)} tone="success" />
        <Figure label={t('crm.deals.balance', 'Still to pay')} value={owed === null || state === 'cancelled' ? '—' : money(owed, cur, lang)} tone={owed && state !== 'cancelled' ? 'pending' : undefined} />
      </dl>

      <div className="grid gap-4 @[52rem]:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)]">
        <div className="min-w-0 space-y-4">
          <Card title={t('crm.deals.col_payment', 'Payment')} icon={CreditCard} tone={owed && state !== 'cancelled' ? 'pending' : 'success'}
            action={<PayPill deal={deal} name={name} onPay={() => setPaying(true)} />}>
            <div className="flex flex-wrap items-center gap-3">
              {value === null && <p className="text-sm text-a-text-2">{t('crm.deals.no_value', 'No deal value yet.')}</p>}
              <PaidBar paid={paid} value={value} />
              {can.paidInFull && (
                <Button variant="secondary" size="sm" className="ml-auto" onClick={() => full.mutate()} loading={full.isPending}><BadgeCheck size={14} aria-hidden />{t('crm.deals.pay_full', 'Paid in full')}</Button>
              )}
            </div>
          </Card>
          <DealFieldsCard key={lead.id} lead={lead} />
        </div>

        <DealTasks lead={lead} name={name} onAdd={onAddTask} onAll={onTasks} />
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-a-border pt-4">
        <Link to="/crm/deals" className="inline-flex items-center gap-1 text-sm font-medium text-a-accent-text hover:underline">
          {t('crm.deals.all', 'All deals')}<ArrowRight size={13} aria-hidden />
        </Link>
        <span className="ml-auto flex flex-wrap gap-2">
          {can.cancel && <Button variant="secondary" size="sm" onClick={() => setCancelling(true)}><Ban size={14} aria-hidden />{t('crm.deals.cancel', 'Cancel the deal')}</Button>}
          {can.complete && can.next && <Button size="sm" onClick={() => step.set(deal.id, 'completed')} loading={busy}><CircleCheckBig size={14} aria-hidden />{t('crm.deals.complete', 'Mark completed')}</Button>}
        </span>
      </div>
      {paying && <PaymentDialog deal={deal} onClose={() => setPaying(false)} />}
      {cancelling && <CancelDealDialog dealId={deal.id} name={name} onClose={() => setCancelling(false)} />}
    </div>
  )
}

/** The next step and the deal's open tasks (`GET tasks?inquiry_id=`, the Tasks tab's own read), with Add a task. */
function DealTasks({ lead, name, onAdd, onAll }: { lead: LeadDetail; name: string; onAdd: () => void; onAll: () => void }) {
  const { t, i18n } = useTranslation()
  const boot = useBoot()
  const query = { inquiry_id: lead.id, status: 'all', per_page: 100 }
  const tasks = useQuery({ queryKey: ['crm', 'tasks', 'lead', lead.id], queryFn: () => get<MetaList<Task>>(`tasks${params(query)}`) })
  const buckets = splitBuckets(tasks.data?.data ?? [], boot.venue.today, boot.venue.timezone)
  const open = [...buckets.overdue, ...buckets.today, ...buckets.upcoming]
  return (
    <Card title={t('crm.leads.tasks', 'Tasks')} icon={CheckSquare} tone="accent" padded={false}
      hint={buckets.overdue.length > 0 ? <span className="font-medium text-a-danger">{t('crm.leads.tasks_overdue', '{{count}} overdue', { count: buckets.overdue.length })}</span> : undefined}
      action={<Button size="sm" onClick={onAdd}><ListPlus size={14} aria-hidden />{t('crm.leads.task_add_short', 'Add a task')}</Button>}>
      <div className="border-b border-a-border px-4 py-3">
        <p className="mb-1 text-xs font-medium text-a-text-2">{t('crm.deals.col_next', 'Next step')}</p>
        <NextCell lead={lead} today={boot.venue.today} lang={i18n.language} />
      </div>
      <QueryState loading={tasks.isLoading} error={tasks.error} onRetry={() => { void tasks.refetch() }} rows={2}>
        {open.length === 0
          ? <p className="px-4 py-5 text-center text-sm text-a-text-2">{t('crm.deals.tasks_none', 'No open tasks.')}</p>
          : <TaskList tasks={open.slice(0, 5)} showLead={false} leadName={name} />}
        {open.length > 5 && (
          <button type="button" onClick={onAll} className="flex min-h-10 w-full items-center justify-center gap-1 border-t border-a-border text-sm font-medium text-a-accent-text hover:bg-a-surface-2 focus-visible:outline-2 focus-visible:outline-a-accent">
            {t('crm.deals.tasks_all', 'All {{count}} tasks', { count: open.length })}<ArrowRight size={13} aria-hidden />
          </button>
        )}
      </QueryState>
    </Card>
  )
}

/** How much of the value is paid, as a bar (the server's figures; none without a known value). */
function PaidBar({ paid, value }: { paid: number; value: number | null }) {
  const { t } = useTranslation()
  if (value === null || value <= 0) return null
  const share = Math.max(0, Math.min(1, paid / value))
  const percent = Math.round(share * 100)
  return (
    <span className="flex min-w-40 flex-1 items-center gap-2">
      <span role="img" aria-label={t('crm.deals.paid_share', '{{percent}}% paid', { percent })} className="block h-2 flex-1 overflow-hidden rounded-full bg-a-surface-2">
        <span className={`block h-full rounded-full ${share >= 1 ? 'bg-a-st-confirmed' : 'bg-a-st-pending'}`} style={{ width: `${percent}%` }} />
      </span>
      <span aria-hidden className="text-xs tabular-nums text-a-text-2">{percent}%</span>
    </span>
  )
}

function Figure({ label, value, tone, strike = false }: { label: string; value: string; tone?: 'success' | 'pending' | 'danger'; strike?: boolean }) {
  return (
    <div className="min-w-0 rounded-xl border border-a-border bg-a-surface-2/50 p-2.5">
      <dt className="truncate text-xs text-a-text-2">{label}</dt>
      <dd className={`mt-0.5 truncate font-a-display text-lg tabular-nums ${strike ? 'text-a-text-2 line-through' : tone === 'success' ? 'text-a-st-confirmed' : tone === 'pending' ? 'text-a-st-pending' : tone === 'danger' ? 'text-a-danger' : 'text-a-text'}`}>{value}</dd>
    </div>
  )
}
