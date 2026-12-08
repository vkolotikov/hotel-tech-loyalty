import React, { useState, useEffect } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api } from '../lib/api'
import { serverMessage } from '../lib/serverMessage'
import { useSettings, triggerExport, type DealFieldConfig } from '../lib/crmSettings'
import { formatDayKey, todayKey } from '../lib/venueTime'
import toast from 'react-hot-toast'
import {
  Download, Plus, ChevronLeft, ChevronRight, ChevronDown, Search, X, Archive, BriefcaseBusiness,
  CreditCard, Settings2, PlayCircle, Eye, PackageCheck, CheckCircle2, MoreHorizontal, Ban, RotateCcw, ArrowRight,
  Mail, Phone, AlertTriangle, Users, Sparkles, TrendingUp, CheckSquare, FileText, ListPlus, ExternalLink, UserRound, BadgeCheck,
  Inbox, Star, Flame, Check,
} from 'lucide-react'
import FreshnessBadge, { type FreshnessBadgeProps } from '../components/FreshnessBadge'
import { InquiryDrawer } from '../components/InquiryDrawer'
import { CustomerDrawer } from '../components/CustomerDrawer'
import { TaskDrawer } from '../components/TaskDrawer'
import { CancelDealModal } from '../components/CancelDealModal'
import { hxWhite, useDataInk } from '../theme/hx'
import {
  dealActions, dealState, filterCount, paidInFullBody, stillOwed, workflowOf, type WorkingStep,
  type DealKpis, type DealRow, type DealSort,
} from '../crm/deals/dealLogic'
import {
  adminDealsQuery, adminExportQuery, dealMenu, dueWord, hasOpenStep, scopeOf, scopePills, viewOf, withView,
  type DealFilter, type DealScope, type DueWord,
} from './dealsAdmin'

// The five working steps, then completed; a deal can also be called off (`cancelled`, owner 2026-12-06). Order drives
// the progress bar on each row. Backend keys stay stable; the labels are generic so the steps fit any trade.
const STAGES = [
  { key: 'payment_pending', label: 'Awaiting Payment', color: '#f59e0b', icon: CreditCard },
  { key: 'design_needed',   label: 'Preparation',      color: '#a855f7', icon: Settings2 },
  { key: 'design_sent',     label: 'Review',           color: '#3b82f6', icon: Eye },
  { key: 'in_production',   label: 'In Progress',      color: '#0ea5e9', icon: PlayCircle },
  { key: 'ready_to_ship',   label: 'Ready',            color: '#10b981', icon: PackageCheck },
  { key: 'completed',       label: 'Completed',        color: '#22c55e', icon: CheckCircle2 },
  { key: 'cancelled',       label: 'Cancelled',        color: '#ef4444', icon: Ban },
] as const

// The colour a cancelled deal wears wherever its step's colour would go.
const CANCELLED_COLOUR = STAGES[6].color

const STAGE_META = STAGES.reduce((m, s) => ({ ...m, [s.key]: s }), {} as Record<string, typeof STAGES[number]>)

const stageMeta = (key: string) => STAGE_META[key] ?? { ...STAGES[3], key, label: key }

const PAYMENT_META: Record<string, { label: string; bg: string; text: string }> = {
  pending:      { label: 'Pending',      bg: 'bg-amber-500/15', text: 'text-amber-400' },
  invoice_sent: { label: 'Invoice sent', bg: 'bg-blue-500/15',  text: 'text-blue-400'  },
  partial:      { label: 'Partial',      bg: 'bg-purple-500/15', text: 'text-purple-400' },
  paid:         { label: 'Paid',         bg: 'bg-emerald-500/15', text: 'text-emerald-400' },
  refunded:     { label: 'Refunded',     bg: 'bg-red-500/15',   text: 'text-red-400'   },
}

const FILTER_LABEL: Record<DealFilter, string> = {
  active: 'All active', payment_pending: 'Awaiting Payment', design_needed: 'Preparation', design_sent: 'Review',
  in_production: 'In Progress', ready_to_ship: 'Ready', overdue: 'Overdue', high_value: 'High Value', unpaid: 'Not paid in full',
  closed: 'All closed', completed: 'Completed', cancelled: 'Cancelled', completed_month: 'Completed this month',
}

type Menu = { kind: 'stage' | 'payment' | 'row'; id: number; rect: DOMRect }

/**
 * Deals & Fulfillment, the full admin's (owner 2026-12-06, "also update the full admin deals page the same way"): it opens
 * on the active deals, with an Active / Closed switch — completed, cancelled and won-then-lost deals are Closed (the
 * server's `Crm\DealListQuery`). Its decisions are `dealsAdmin.ts` over the CRM's own `dealLogic.ts`, so both admins act
 * on a deal alike: move on, complete, cancel with a reason, open again, paid in full, add a task (the task drawer).
 */
export function Deals() {
  const { t } = useTranslation()
  const ink = useDataInk()
  const qc = useQueryClient()
  const settings = useSettings()
  // Per-org column visibility — admin toggles in Settings → Pipelines → Fields → Deals.
  const workflow = workflowOf(settings.deal_steps)
  const working = workflow.map(s => s.key)
  const dealFields: DealFieldConfig = settings.deal_fields
  const visibleCols = Object.values(dealFields.list).filter(Boolean).length + 2 // +2 for deal/customer + actions
  // The view lives in the address (`?view=`), so the Deals hub's tiles land on it and a reload keeps it.
  const [searchParams, setSearchParams] = useSearchParams()
  const filter = viewOf(searchParams.get('view'))
  const scope = scopeOf(filter)
  const [sort, setSort] = useState<DealSort>('due_date')
  const [page, setPage] = useState(1)
  const [typed, setTyped] = useState('')
  const [search, setSearch] = useState('')
  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(typed.trim()); setPage(1) }, 300)
    return () => window.clearTimeout(timer)
  }, [typed])
  // Dropdowns carry the trigger's rect and render `position: fixed`, outside the table's horizontal scroller.
  const [menu, setMenu] = useState<Menu | null>(null)
  const [exporting, setExporting] = useState(false)
  const [expandedRow, setExpandedRow] = useState<number | null>(null)
  const [drawerDealId, setDrawerDealId] = useState<number | null>(null)
  const [customerDrawerGuestId, setCustomerDrawerGuestId] = useState<number | null>(null)
  const [taskFor, setTaskFor] = useState<number | null>(null)
  const [cancelling, setCancelling] = useState<{ id: number; name: string } | null>(null)
  const today = todayKey()

  const choose = (view: DealFilter) => {
    setSearchParams(sp => withView(sp, view), { replace: true })
    setPage(1)
    setExpandedRow(null)
  }

  const params = adminDealsQuery(filter, page, sort, search)
  const { data, isLoading } = useQuery<any>({
    queryKey: ['deals', params],
    queryFn: () => api.get('/v1/admin/deals', { params }).then(r => r.data),
  })
  // The rows are the leads with their guest as `GET deals` answers them (more fields than `DealRow` names).
  const deals: any[] = data?.data ?? []

  const { data: kpis } = useQuery<DealKpis>({
    queryKey: ['deals-kpis'],
    queryFn: () => api.get('/v1/admin/deals/kpis').then(r => r.data),
    staleTime: 60_000,
    refetchInterval: 60_000,
  })

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['deals'] })
    qc.invalidateQueries({ queryKey: ['deals-kpis'] })
  }

  const stageMutation = useMutation({
    mutationFn: ({ id, stage }: { id: number; stage: string }) => api.patch(`/v1/admin/deals/${id}/stage`, { stage }),
    onSuccess: (_r, v) => {
      refresh()
      toast.success(v.stage === 'completed'
        ? t('deals.toasts.completed', 'Deal completed')
        : t('deals.toasts.stage_updated', 'Stage updated'))
    },
    onError: (e: unknown) => toast.error(serverMessage(e) || t('deals.toasts.stage_failed', 'Failed to update stage')),
  })

  const paymentMutation = useMutation({
    mutationFn: ({ id, body }: { id: number; body: Record<string, unknown> }) => api.patch(`/v1/admin/deals/${id}/payment`, body),
    onSuccess: () => { refresh(); toast.success(t('deals.toasts.payment_updated', 'Payment updated')) },
    onError: (e: unknown) => toast.error(serverMessage(e) || t('deals.toasts.payment_failed', 'Failed to update payment')),
  })

  const doneMutation = useMutation({
    mutationFn: (id: number) => api.post(`/v1/admin/inquiries/${id}/complete-task`),
    onSuccess: () => { refresh(); toast.success(t('deals.toasts.step_done', 'Next step done')) },
    onError: (e: unknown) => toast.error(serverMessage(e) || t('deals.toasts.step_failed', 'Could not mark the step done')),
  })

  const handleExport = async () => {
    setExporting(true)
    try { await triggerExport('/v1/admin/inquiries/export', adminExportQuery(filter, sort, search)) }
    catch { toast.error(t('deals.toasts.export_failed', 'Export failed')) }
    finally { setExporting(false) }
  }

  const currency = (n?: number | string | null) => {
    if (n == null || n === '') return '—'
    return `${settings.currency_symbol}${Number(n).toLocaleString()}`
  }

  // An instant (when a step started) in the reader's own words; a next step's day is a calendar day, never moved.
  const fmtDate = (s?: string | null) => (s ? new Date(s).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : null)
  const fmtDay = (s?: string | null) => (s ? formatDayKey(s.slice(0, 10), [], { month: 'short', day: 'numeric', year: 'numeric' }) : null)

  const dueText = (w: DueWord | null): { text: string; tone: string } | null => {
    if (!w) return null
    if (w.kind === 'overdue') return { text: t('deals.due.overdue', 'Overdue'), tone: 'text-red-400' }
    if (w.kind === 'today') return { text: t('deals.due.today', 'Today'), tone: 'text-amber-400' }
    if (w.kind === 'tomorrow') return { text: t('deals.due.tomorrow', 'Tomorrow'), tone: 'text-amber-400' }
    return { text: t('deals.due.in_days', { count: w.days, defaultValue: 'In {{count}} days' }), tone: 'text-gray-400' }
  }

  const stageLabel = (key: string) => workflow.find(s => s.key === key)?.label || t(`deals.stages.${key}`, STAGE_META[key]?.label ?? key)
  const filterLabel = (f: DealFilter) => workflow.find(s => s.key === f)?.label || t(`deals.filters.${f}`, FILTER_LABEL[f])

  // The progress bar under each step: the five working steps, filled up to the current one (all once completed).
  const stageProgress = (stageKey?: string | null) => {
    const activeStages = working.map(stageMeta)
    const idx = stageKey ? activeStages.findIndex(s => s.key === stageKey) : -1
    const completedTerminal = stageKey === 'completed'
    return activeStages.map((s, i) => ({ stage: s, filled: completedTerminal || (idx >= 0 && i <= idx), isCurrent: i === idx }))
  }

  const avatarInitials = (name?: string | null) => {
    if (!name) return '?'
    return name.split(' ').slice(0, 2).map(p => p[0]?.toUpperCase() ?? '').join('') || '?'
  }

  const nameOf = (d: DealRow) => d.guest?.full_name ?? t('deals.row.no_name', 'No name')
  const openMenu = (kind: Menu['kind'], id: number) => (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    const rect = e.currentTarget.getBoundingClientRect()
    setMenu(menu?.id === id && menu.kind === kind ? null : { kind, id, rect })
  }

  const stateChip = (d: DealRow) => {
    const state = dealState(d)
    if (state === 'active') return null
    const lost = d.status === 'Lost'
    const label = lost ? t('deals.state.lost', 'Lead lost') : stageLabel(state)
    return (
      <span className={`inline-flex items-center gap-0.5 text-[9.5px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-sm border ${state === 'completed' ? 'border-emerald-500/30 text-emerald-300 bg-emerald-500/10' : 'border-red-500/30 text-red-300 bg-red-500/10'}`}>
        {state === 'completed' ? <Check size={9} /> : <Ban size={9} />}{label}
      </span>
    )
  }

  const scopeButton = (s: DealScope, icon: React.ReactNode, label: string, count: number | undefined) => {
    const on = scope === s
    return (
      <button type="button" aria-pressed={on} onClick={() => choose(s === 'active' ? 'active' : 'closed')}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-semibold transition-all ${on ? 'bg-primary-500 text-on-primary shadow-md shadow-primary-500/25' : 'text-gray-300 hover:text-white hover:bg-white/4'}`}>
        {icon}{label}
        {count != null && <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold tabular-nums ${on ? 'bg-black/20 text-on-primary' : 'bg-white/6 text-gray-400 border border-white/10'}`}>{count}</span>}
      </button>
    )
  }

  const pills = scopePills(scope, filter, working)
  const menuDeal = menu ? deals.find(d => d.id === menu.id) ?? null : null
  const emptyTitle = filter === 'active'
    ? t('deals.empty.active', 'No active deals')
    : filter === 'closed' ? t('deals.empty.closed', 'Nothing closed yet') : t('deals.empty.filtered_title', 'No deals match this filter')
  const emptyBody = filter === 'active'
    ? t('deals.empty.body', 'Confirm an inquiry as won to start tracking it here. Stages, payments and fulfillment all flow through this page.')
    : filter === 'closed' ? t('deals.empty.closed_body', 'Completed and cancelled deals appear here.') : t('deals.empty.filtered_body', 'Try another filter.')

  return (
    <div className="space-y-5" onClick={() => setMenu(null)}>
      {/* Header */}
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">{t('deals.title', 'Deals & Fulfillment')}</h1>
          <p className="text-sm text-t-secondary mt-0.5">{t('deals.subtitle', 'Track order status, payments and fulfillment in one place.')}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button onClick={handleExport} disabled={exporting}
            className="flex items-center gap-1.5 bg-dark-surface border border-dark-border hover:border-primary-500 text-t-secondary hover:text-white font-medium text-sm px-3 py-2 rounded-lg transition-colors disabled:opacity-50">
            <Download size={14} /> {t('deals.actions.export', 'Export')}
          </button>
          <Link to="/inquiries"
            className="flex items-center gap-1.5 bg-primary-600 text-on-primary px-4 py-2 rounded-lg text-sm font-semibold hover:bg-primary-700 transition-colors">
            <Plus size={15} /> {t('deals.actions.new_deal', 'New deal')}
          </Link>
        </div>
      </div>

      {/* Active / Closed, the view's pills, search and sort */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="inline-flex items-center gap-1 bg-dark-surface border border-dark-border rounded-xl p-1" role="group" aria-label={t('deals.scope.label', 'Which deals')}>
            {scopeButton('active', <BriefcaseBusiness size={14} aria-hidden />, t('deals.scope.active', 'Active'), kpis?.total)}
            {scopeButton('closed', <Archive size={14} aria-hidden />, t('deals.scope.closed', 'Closed'), kpis?.closed?.count)}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" aria-hidden />
              <input type="search" value={typed} onChange={e => setTyped(e.target.value)}
                placeholder={t('deals.search', 'Search deals')} aria-label={t('deals.search', 'Search deals')}
                className="h-9 w-56 rounded-lg border border-dark-border bg-dark-surface pl-8 pr-8 text-sm text-white placeholder:text-gray-500 focus:border-primary-500 focus:outline-hidden" />
              {typed && (
                <button type="button" onClick={() => setTyped('')} aria-label={t('deals.search_clear', 'Clear the search')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm p-0.5 text-gray-500 hover:text-white"><X size={13} /></button>
              )}
            </div>
            <div className="inline-flex items-center gap-1.5 bg-dark-surface border border-dark-border rounded-lg px-3 h-9 text-xs">
              <span className="text-gray-500 text-[11px] uppercase tracking-wider font-semibold">{t('deals.sort.label_short', 'Sort')}</span>
              <select value={sort} onChange={e => { setSort(e.target.value as DealSort); setPage(1) }}
                className="bg-transparent text-white font-semibold focus:outline-hidden cursor-pointer">
                <option value="due_date">{t('deals.sort.due_date', 'Due Date')}</option>
                <option value="amount">{t('deals.sort.amount', 'Amount')}</option>
                <option value="created">{t('deals.sort.created', 'Newest')}</option>
              </select>
            </div>
          </div>
        </div>
        <div className="inline-flex items-center gap-1 bg-dark-surface border border-dark-border rounded-xl p-1 flex-wrap self-start">
          {pills.map(key => {
            const active = filter === key
            // The pill that is the whole view carries no count (the switch above shows it), and nor does an empty one.
            const figure = key === 'active' || key === 'closed' ? undefined : filterCount(key, kpis)
            const count = figure ? figure : undefined
            const tone = key === 'overdue' || key === 'cancelled' ? 'red' : key === 'high_value' || key === 'completed' ? 'emerald' : null
            return (
              <button key={key} type="button" aria-pressed={active} onClick={() => choose(key)}
                className={['inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-all active:scale-[0.98]',
                  active ? 'bg-primary-500 text-on-primary shadow-md shadow-primary-500/25' : 'text-gray-300 hover:text-white hover:bg-white/4'].join(' ')}>
                {filterLabel(key)}
                {count != null && (
                  <span className={['text-[10px] px-1.5 py-0.5 rounded-full font-bold tabular-nums',
                    active ? 'bg-black/20 text-on-primary'
                      : tone === 'red' ? 'bg-red-500/15 text-red-300 border border-red-500/30'
                      : tone === 'emerald' ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      : 'bg-white/6 text-gray-400 border border-white/10'].join(' ')}>
                    {count}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      <div className="bg-dark-surface border border-dark-border rounded-xl">
        <div className="overflow-x-auto rounded-xl">
          <table className="w-full text-sm min-w-[980px]">
            <thead>
              <tr className="border-b border-dark-border bg-dark-bg/40 sticky top-0 z-10 backdrop-blur-xs">
                <th className="text-left px-3 py-2.5 text-[10.5px] uppercase tracking-wider font-bold text-gray-500 whitespace-nowrap">
                  {t('deals.table.deal_customer', 'Deal · Customer')}
                </th>
                {dealFields.list.product_details && <th className="text-left px-3 py-2.5 text-[10.5px] uppercase tracking-wider font-bold text-gray-500 whitespace-nowrap">{t('deals.table.product_details', 'Product · Details')}</th>}
                {dealFields.list.amount && <th className="text-right px-3 py-2.5 text-[10.5px] uppercase tracking-wider font-bold text-gray-500 whitespace-nowrap">{t('deals.table.amount', 'Amount')}</th>}
                {dealFields.list.payment && <th className="text-left px-3 py-2.5 text-[10.5px] uppercase tracking-wider font-bold text-gray-500 whitespace-nowrap">{t('deals.table.payment', 'Payment')}</th>}
                {dealFields.list.fulfillment && <th className="text-left px-3 py-2.5 text-[10.5px] uppercase tracking-wider font-bold text-gray-500 whitespace-nowrap">{t('deals.table.fulfillment', 'Fulfillment')}</th>}
                {dealFields.list.next_action && <th className="text-left px-3 py-2.5 text-[10.5px] uppercase tracking-wider font-bold text-gray-500 whitespace-nowrap">{t('deals.table.next_action', 'Next action')}</th>}
                {dealFields.list.due_date && <th className="hidden 2xl:table-cell text-left px-3 py-2.5 text-[10.5px] uppercase tracking-wider font-bold text-gray-500 whitespace-nowrap">{t('deals.table.due_date', 'Due')}</th>}
                {dealFields.list.owner && <th className="text-left px-3 py-2.5 text-[10.5px] uppercase tracking-wider font-bold text-gray-500 whitespace-nowrap">{t('deals.table.owner', 'Owner')}</th>}
                <th className="px-2 py-2.5 w-14"><span className="sr-only">{t('deals.table.actions', 'Actions')}</span></th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr>
                  <td colSpan={visibleCols} className="px-4 py-16 text-center">
                    <div className="mx-auto inline-flex items-center gap-2 text-gray-600 text-[12px]">
                      <span className="w-3 h-3 rounded-full border-2 border-gray-600 border-t-primary-500 animate-spin" />
                      {t('deals.table.loading', 'Loading…')}
                    </div>
                  </td>
                </tr>
              )}
              {!isLoading && deals.length === 0 && (
                <tr>
                  <td colSpan={visibleCols} className="px-4 py-16 text-center">
                    <div className="mx-auto max-w-[420px] flex flex-col items-center gap-3">
                      <div className="w-14 h-14 rounded-2xl bg-white/3 border border-white/8 flex items-center justify-center">
                        {scope === 'closed' ? <Archive size={26} className="text-gray-600" /> : <Inbox size={26} className="text-gray-600" />}
                      </div>
                      <div className="text-[15px] font-semibold text-white">{search ? t('deals.empty.filtered_title', 'No deals match this filter') : emptyTitle}</div>
                      <div className="text-[12.5px] text-gray-500 leading-relaxed">{search ? t('deals.empty.filtered_body', 'Try another filter.') : emptyBody}</div>
                      {(filter !== 'active' && filter !== 'closed') && (
                        <button onClick={() => choose(scope === 'closed' ? 'closed' : 'active')}
                          className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold bg-primary-500 hover:bg-primary-400 text-on-primary transition-colors">
                          {scope === 'closed' ? t('deals.empty.show_closed', 'Show every closed deal') : t('deals.empty.show_active', 'Show every active deal')}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              )}
              {deals.map(d => {
                const payment = d.payment_status ? PAYMENT_META[d.payment_status] : null
                const state = dealState(d)
                const can = dealActions(d, working)
                const lost = d.status === 'Lost'
                const stage = d.fulfillment_stage ? stageMeta(d.fulfillment_stage) : null
                const progress = stageProgress(d.fulfillment_stage)
                const openStep = hasOpenStep(d)
                const rel = openStep ? dueText(dueWord(d.next_task_due, today)) : null
                const isOverdue = openStep && rel?.tone === 'text-red-400'
                const isExpanded = expandedRow === d.id
                const owed = stillOwed(d.total_value, d.paid_amount)
                const stageColor = state === 'cancelled' ? CANCELLED_COLOUR : (stage?.color ?? '#666')

                // Avatar tinted by the step's colour, so a column of rows reads as a colour-coded summary.
                const avatarColor = state === 'cancelled' ? CANCELLED_COLOUR : (stage?.color ?? '#74c895')
                const avatarStyle: React.CSSProperties = {
                  background: `linear-gradient(135deg, ${avatarColor}55, ${avatarColor}15)`,
                  border: `1px solid ${avatarColor}40`,
                  color: hxWhite(),
                }

                return (
                  <React.Fragment key={d.id}>
                  <tr
                    onClick={() => setDrawerDealId(d.id)}
                    className={[
                    'group border-b border-dark-border/40 hover:bg-white/2.5 transition-colors cursor-pointer',
                    isOverdue ? 'bg-red-500/2.5' : '',
                    isExpanded ? 'bg-white/2' : '',
                  ].join(' ')}>
                    {/* Deal / Customer */}
                    <td className="px-3 py-3 min-w-[230px]">
                      <div className="flex items-start gap-3">
                        <div className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center text-[12.5px] font-bold tracking-tight shadow-inner" style={avatarStyle} aria-hidden>
                          {avatarInitials(d.guest?.full_name)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Link to={`/inquiries/${d.id}`} className="font-semibold text-[14px] text-white hover:text-primary-300 transition-colors truncate" onClick={e => e.stopPropagation()}>
                              {d.guest?.full_name ?? '—'}
                            </Link>
                            {stateChip(d)}
                            {state === 'active' && <FreshnessBadge createdAt={d.created_at} lastContactedAt={d.last_contacted_at} t={t as unknown as FreshnessBadgeProps['t']} />}
                            {d.guest?.vip_level && d.guest.vip_level !== 'Standard' && (
                              <span className="inline-flex items-center gap-0.5 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-sm border border-amber-500/30 text-amber-300 bg-amber-500/10" title={t('deals.row.vip_tooltip', 'VIP level on the guest profile')}>
                                <Star size={9} className="fill-amber-300" />{d.guest.vip_level}
                              </span>
                            )}
                          </div>
                          {(d.guest?.company || d.property?.name) && (
                            <div className="text-[11.5px] text-gray-400 mt-0.5 flex items-center gap-1 truncate">
                              {d.guest?.company && <span className="truncate">{d.guest.company}</span>}
                              {d.guest?.company && d.property?.name && <span className="text-gray-600">·</span>}
                              {d.property?.name && <span className="text-gray-500 truncate">{d.property.name}</span>}
                            </div>
                          )}
                          {(d.guest?.email || d.guest?.phone || d.guest?.mobile) && (
                            <div className="text-[11px] text-gray-500 mt-0.5 flex items-center gap-1.5 truncate">
                              {d.guest?.email && (
                                <a href={`mailto:${d.guest.email}`} onClick={e => e.stopPropagation()} className="inline-flex items-center gap-1 truncate hover:text-primary-300" title={d.guest.email}>
                                  <Mail size={10} className="opacity-60 shrink-0" />
                                  <span className="truncate max-w-[180px]">{d.guest.email}</span>
                                </a>
                              )}
                              {(d.guest?.phone || d.guest?.mobile) && (
                                <>
                                  {d.guest?.email && <span className="text-gray-600">·</span>}
                                  <a href={`tel:${d.guest?.phone ?? d.guest?.mobile}`} onClick={e => e.stopPropagation()} className="inline-flex items-center gap-1 hover:text-primary-300" title={d.guest?.phone || d.guest?.mobile || ''}>
                                    <Phone size={10} className="opacity-60 shrink-0" />
                                    <span className="tabular-nums">{d.guest?.phone ?? d.guest?.mobile}</span>
                                  </a>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* Product · Details */}
                    {dealFields.list.product_details && (
                      <td className="px-3 py-3 max-w-[200px]">
                        <div className="text-[12.5px] text-white font-medium truncate">{d.room_type_requested || d.inquiry_type || t('deals.row.no_product', '—')}</div>
                        {(d.num_rooms > 1 || d.event_pax) && (
                          <div className="text-[10.5px] text-gray-500 mt-0.5 truncate">
                            {d.num_rooms ? `${d.num_rooms} ${t('deals.row.rooms', 'rooms')}` : `${d.event_pax} ${t('deals.row.pax', 'pax')}`}
                          </div>
                        )}
                        {d.event_name && <div className="text-[10px] text-gray-600 truncate mt-0.5">{d.event_name}</div>}
                      </td>
                    )}

                    {/* Amount, struck through once the deal is cancelled; what is still to pay under it */}
                    {dealFields.list.amount && (
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        <div className={`inline-flex items-center px-2.5 py-1 rounded-md text-[13px] font-bold tabular-nums ${state === 'cancelled' ? 'bg-white/4 border border-white/10 text-gray-500 line-through' : 'bg-emerald-500/8 border border-emerald-500/25 text-emerald-300'}`}>
                          {currency(d.total_value)}
                        </div>
                        {state !== 'cancelled' && owed != null && owed > 0 && d.payment_status !== 'paid' && Number(d.paid_amount || 0) > 0 && (
                          <div className="text-[10px] mt-0.5 text-amber-300 tabular-nums">{t('deals.row.still_to_pay', { amount: currency(owed), defaultValue: '{{amount}} still to pay' })}</div>
                        )}
                      </td>
                    )}

                    {/* Payment */}
                    {dealFields.list.payment && (
                      <td className="px-3 py-3 whitespace-nowrap" onClick={e => e.stopPropagation()}>
                        <button onClick={openMenu('payment', d.id)} aria-haspopup="menu"
                          aria-label={t('deals.row.payment_named', { name: nameOf(d), defaultValue: 'Change the payment for {{name}}' })}
                          className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full font-bold border hover:brightness-110 transition ${payment?.bg ?? 'bg-white/4'} ${payment?.text ?? 'text-gray-400'}`}
                          style={{ borderColor: payment ? 'color-mix(in srgb, currentColor 35%, transparent)' : hxWhite(0.1) }}>
                          {payment ? t(`deals.payment.${d.payment_status}`, payment.label) : t('deals.row.no_payment', 'Set status')}
                          <ChevronDown size={9} className="opacity-70" />
                        </button>
                      </td>
                    )}

                    {/* The step and its progress; a cancelled deal offers its steps to open it again; a lost lead's is a word */}
                    {dealFields.list.fulfillment && (
                      <td className="px-3 py-3 max-w-[220px]" onClick={e => e.stopPropagation()}>
                        {lost ? (
                          <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full font-bold border border-red-500/40 bg-red-500/15 text-red-300">
                            <Ban size={9} /> {t('deals.state.lost', 'Lead lost')}
                          </span>
                        ) : (
                          <button onClick={openMenu('stage', d.id)} aria-haspopup="menu"
                            aria-label={t('deals.row.stage_named', { name: nameOf(d), step: stage ? stageLabel(stage.key) : '—', defaultValue: 'The step of {{name}}: {{step}}' })}
                            className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full font-bold border whitespace-nowrap hover:brightness-110 transition"
                            style={{ background: stageColor + '20', color: ink(state === 'cancelled' ? CANCELLED_COLOUR : (stage?.color ?? '#a0a0a0')), borderColor: stageColor + '50' }}>
                            {stage ? <><stage.icon size={9} /> {stageLabel(stage.key)}</> : t('deals.row.set_stage', 'Set stage')}
                            <ChevronDown size={9} className="opacity-70" />
                          </button>
                        )}
                        {state !== 'cancelled' && (
                          <div className="flex gap-0.5 mt-1.5 max-w-[160px]">
                            {progress.map((p, i) => (
                              <div key={i} className="h-1.5 flex-1 rounded-full transition-all" title={stageLabel(p.stage.key)}
                                style={{
                                  background: p.filled ? p.stage.color : hxWhite(0.06),
                                  opacity: p.isCurrent ? 1 : (p.filled ? 0.7 : 1),
                                  boxShadow: p.isCurrent ? `0 0 6px ${p.stage.color}80` : undefined,
                                }} />
                            ))}
                          </div>
                        )}
                      </td>
                    )}

                    {/* Next action, or a way to add one */}
                    {dealFields.list.next_action && (
                      <td className="px-3 py-3 max-w-[200px]" onClick={e => e.stopPropagation()}>
                        {openStep ? (
                          <div className="flex items-start gap-1.5">
                            {isOverdue
                              ? <AlertTriangle size={12} className="text-red-400 shrink-0 mt-0.5" />
                              : <CheckSquare size={12} className="text-gray-500 shrink-0 mt-0.5" />}
                            <div className="min-w-0">
                              <div className="text-[12px] text-gray-200 font-semibold truncate">{d.next_task_type || t('deals.row.follow_up', 'Follow up')}</div>
                              {rel && (
                                <div className={`text-[10.5px] font-semibold ${rel.tone}`}>
                                  {rel.text}
                                  {/* The day itself here while the Due column is hidden (below the widest screens). */}
                                  {d.next_task_due && <span className="2xl:hidden font-normal text-gray-500"> · {fmtDay(d.next_task_due)}</span>}
                                </div>
                              )}
                            </div>
                          </div>
                        ) : (
                          <button type="button" onClick={() => setTaskFor(d.id)}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-dashed border-white/15 px-2 py-1 text-[11px] font-semibold text-gray-400 hover:border-primary-500/60 hover:text-primary-300">
                            <ListPlus size={12} aria-hidden /> {t('deals.row.add_task', 'Add a task')}
                          </button>
                        )}
                      </td>
                    )}

                    {/* Due date */}
                    {dealFields.list.due_date && (
                      <td className="hidden 2xl:table-cell px-3 py-3 whitespace-nowrap">
                        {d.next_task_due ? (
                          <>
                            <div className="text-[12px] text-gray-200 font-medium tabular-nums">{fmtDay(d.next_task_due)}</div>
                            {rel && <div className={`text-[10.5px] ${rel.tone} font-semibold mt-0.5`}>{rel.text}</div>}
                          </>
                        ) : <span className="text-xs text-gray-700">—</span>}
                      </td>
                    )}

                    {/* Owner */}
                    {dealFields.list.owner && (
                      <td className="px-3 py-3 whitespace-nowrap">
                        {d.assigned_to ? (
                          <div className="flex items-center gap-2 max-w-[140px]">
                            <div className="shrink-0 w-7 h-7 rounded-full bg-white/6 border border-white/15 text-gray-200 flex items-center justify-center text-[10.5px] font-bold" aria-hidden>
                              {avatarInitials(d.assigned_to)}
                            </div>
                            <span className="text-[12px] text-gray-200 font-semibold truncate">{d.assigned_to}</span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 max-w-[140px]">
                            <div className="shrink-0 w-7 h-7 rounded-full border border-dashed border-amber-500/30 text-amber-400 bg-amber-500/6 flex items-center justify-center text-[10.5px] font-bold">?</div>
                            <span className="text-[12px] text-amber-400 font-semibold">{t('deals.row.unassigned', 'Unassigned')}</span>
                          </div>
                        )}
                      </td>
                    )}

                    {/* Expand, open, and the deal's menu */}
                    <td className="px-2 py-3 w-14">
                      <div className="flex items-center justify-end gap-0.5">
                        <button type="button" onClick={(e) => { e.stopPropagation(); setExpandedRow(isExpanded ? null : d.id) }}
                          aria-expanded={isExpanded}
                          aria-label={isExpanded ? t('deals.row.collapse', 'Collapse') : t('deals.row.expand', 'Expand')}
                          title={isExpanded ? t('deals.row.collapse', 'Collapse') : t('deals.row.expand', 'Expand')}
                          className="p-1.5 rounded-lg hover:bg-white/6 text-gray-500 hover:text-white transition-colors">
                          <ChevronDown size={14} className={`transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                        </button>
                        <button type="button" onClick={openMenu('row', d.id)} aria-haspopup="menu"
                          aria-label={t('deals.row.menu_named', { name: nameOf(d), defaultValue: 'More for the deal with {{name}}' })}
                          title={t('deals.row.menu', 'More')}
                          className="p-1.5 rounded-lg hover:bg-white/6 text-gray-500 hover:text-white transition-colors opacity-70 group-hover:opacity-100">
                          <MoreHorizontal size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>

                  {isExpanded && (
                    <tr className="bg-dark-bg/50 border-b border-dark-border/50">
                      <td colSpan={visibleCols} className="px-5 py-5">
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">

                          {/* CUSTOMER */}
                          <div className="rounded-xl border border-sky-500/15 bg-sky-500/3 p-4">
                            <div className="flex items-center justify-between mb-3">
                              <div className="inline-flex items-center gap-2">
                                <div className="w-6 h-6 rounded-md bg-sky-500/15 border border-sky-500/25 flex items-center justify-center">
                                  <Users size={11} className="text-sky-400" strokeWidth={2.5} />
                                </div>
                                <div className="text-[10.5px] uppercase tracking-wider text-sky-300/80 font-bold">
                                  {t('deals.expanded.customer', 'Customer')}
                                </div>
                              </div>
                              {d.guest?.id && (
                                <Link
                                  to={`/guests/${d.guest.id}`}
                                  onClick={e => e.stopPropagation()}
                                  className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-primary-300 hover:text-primary-200 bg-primary-500/8 hover:bg-primary-500/15 border border-primary-500/25 rounded-md px-2 py-1 transition-colors"
                                >
                                  {t('deals.expanded.view_full_customer', 'View full customer')}
                                </Link>
                              )}
                            </div>
                            {d.guest?.id ? (
                              <>
                                {/* Lifetime stat chips */}
                                {(d.guest.stays_count > 0 || d.guest.total_spent > 0 || d.guest.vip_level) && (
                                  <div className="flex items-center flex-wrap gap-1.5 mb-3">
                                    {d.guest.vip_level && d.guest.vip_level !== 'Standard' && (
                                      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-300">
                                        <Star size={9} className="fill-amber-300" /> {d.guest.vip_level}
                                      </span>
                                    )}
                                    {d.guest.stays_count > 0 && (
                                      <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold px-2 py-1 rounded-md bg-white/4 border border-white/10 text-gray-200">
                                        {d.guest.stays_count} {d.guest.stays_count === 1 ? t('deals.expanded.stay', 'stay') : t('deals.expanded.stays', 'stays')}
                                      </span>
                                    )}
                                    {d.guest.total_spent > 0 && (
                                      <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold px-2 py-1 rounded-md bg-emerald-500/8 border border-emerald-500/25 text-emerald-300 tabular-nums">
                                        {currency(d.guest.total_spent)} {t('deals.expanded.ltv', 'LTV')}
                                      </span>
                                    )}
                                  </div>
                                )}
                                <div className="space-y-2.5 text-[12px]">
                                  {d.guest.email && (
                                    <div>
                                      <div className="flex items-center gap-1.5 text-[10px] text-gray-500 mb-0.5 font-medium uppercase tracking-wide">
                                        <span className="w-1 h-1 rounded-full bg-sky-400/60" />
                                        {t('deals.expanded.email', 'Email')}
                                      </div>
                                      <div className="text-gray-200 truncate">{d.guest.email}</div>
                                    </div>
                                  )}
                                  {(d.guest.phone || d.guest.mobile) && (
                                    <div>
                                      <div className="flex items-center gap-1.5 text-[10px] text-gray-500 mb-0.5 font-medium uppercase tracking-wide">
                                        <span className="w-1 h-1 rounded-full bg-sky-400/60" />
                                        {t('deals.expanded.phone', 'Phone')}
                                      </div>
                                      <div className="text-gray-200 tabular-nums">{d.guest.phone ?? d.guest.mobile}</div>
                                    </div>
                                  )}
                                  {d.guest.company && (
                                    <div>
                                      <div className="flex items-center gap-1.5 text-[10px] text-gray-500 mb-0.5 font-medium uppercase tracking-wide">
                                        <span className="w-1 h-1 rounded-full bg-sky-400/60" />
                                        {t('deals.expanded.company', 'Company')}
                                      </div>
                                      <div className="text-gray-200 truncate">{d.guest.company}</div>
                                    </div>
                                  )}
                                  {d.guest.nationality && (
                                    <div>
                                      <div className="flex items-center gap-1.5 text-[10px] text-gray-500 mb-0.5 font-medium uppercase tracking-wide">
                                        <span className="w-1 h-1 rounded-full bg-sky-400/60" />
                                        {t('deals.expanded.nationality', 'Nationality')}
                                      </div>
                                      <div className="text-gray-200">{d.guest.nationality}</div>
                                    </div>
                                  )}
                                </div>
                              </>
                            ) : (
                              <div className="text-gray-600 italic text-[12px]">{t('deals.expanded.no_guest_linked', 'No guest linked')}</div>
                            )}
                          </div>

                          {/* DEAL & FULFILLMENT */}
                          <div className="rounded-xl border border-primary-500/15 bg-primary-500/2.5 p-4">
                            <div className="inline-flex items-center gap-2 mb-3">
                              <div className="w-6 h-6 rounded-md bg-primary-500/15 border border-primary-500/25 flex items-center justify-center">
                                <TrendingUp size={11} className="text-primary-300" strokeWidth={2.5} />
                              </div>
                              <div className="text-[10.5px] uppercase tracking-wider text-primary-300/80 font-bold">
                                {t('deals.expanded.deal_fulfillment', 'Deal & Fulfillment')}
                              </div>
                            </div>

                            {/* AI Brief — surfaces ai_brief / ai_suggested_action
                              * when present, identical surface to the Leads
                              * expanded card. Hide entirely on legacy rows. */}
                            {(d.ai_brief || d.ai_suggested_action) && (
                              <div className="rounded-lg border border-primary-500/25 bg-linear-to-br from-primary-500/8 to-transparent p-3 mb-3">
                                <div className="flex items-center justify-between gap-2 mb-1.5">
                                  <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-primary-300">
                                    <Sparkles size={11} />
                                    {t('deals.expanded.ai_brief', 'AI Brief')}
                                  </div>
                                  {(d.ai_going_cold_risk ?? '').toLowerCase() === 'high' && (
                                    <span className="inline-flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-sm bg-red-500/15 border border-red-500/30 text-red-300">
                                      <Flame size={9} /> {t('deals.expanded.going_cold', 'Going cold')}
                                    </span>
                                  )}
                                </div>
                                {d.ai_suggested_action && (
                                  <div className="text-[12px] italic text-primary-200/95 mb-2 leading-snug">
                                    {d.ai_suggested_action}
                                  </div>
                                )}
                                {d.ai_brief && (
                                  <div className="text-[11.5px] text-gray-300 leading-relaxed line-clamp-3">
                                    {d.ai_brief}
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Money breakdown — top of the column because it's
                              * the post-sale information that matters most. */}
                            <div className="grid grid-cols-3 gap-2 mb-3">
                              <div className="rounded-md bg-white/3 border border-white/6 p-2">
                                <div className="text-[9.5px] uppercase tracking-wider text-gray-500 font-bold">{t('deals.expanded.total', 'Total')}</div>
                                <div className="text-[13px] text-white font-bold tabular-nums mt-1">{currency(d.total_value)}</div>
                              </div>
                              <div className="rounded-md bg-emerald-500/6 border border-emerald-500/20 p-2">
                                <div className="text-[9.5px] uppercase tracking-wider text-emerald-400/80 font-bold">{t('deals.expanded.paid', 'Paid')}</div>
                                <div className="text-[13px] text-emerald-300 font-bold tabular-nums mt-1">{currency(d.paid_amount ?? 0)}</div>
                              </div>
                              <div className="rounded-md bg-amber-500/6 border border-amber-500/20 p-2">
                                <div className="text-[9.5px] uppercase tracking-wider text-amber-400/80 font-bold">{t('deals.expanded.balance', 'Balance')}</div>
                                <div className="text-[13px] text-amber-300 font-bold tabular-nums mt-1">
                                  {currency(Math.max(0, Number(d.total_value || 0) - Number(d.paid_amount || 0)))}
                                </div>
                              </div>
                            </div>

                            <div className="space-y-2.5 text-[12px]">
                              {(d.room_type_requested || d.inquiry_type) && (
                                <div>
                                  <div className="flex items-center gap-1.5 text-[10px] text-gray-500 mb-0.5 font-medium uppercase tracking-wide">
                                    <span className="w-1 h-1 rounded-full bg-primary-400/60" />
                                    {t('deals.expanded.item', 'Item')}
                                  </div>
                                  <div className="text-gray-200">{d.room_type_requested ?? d.inquiry_type}</div>
                                </div>
                              )}
                              {(d.num_rooms || d.event_pax) && (
                                <div>
                                  <div className="flex items-center gap-1.5 text-[10px] text-gray-500 mb-0.5 font-medium uppercase tracking-wide">
                                    <span className="w-1 h-1 rounded-full bg-primary-400/60" />
                                    {t('deals.expanded.quantity', 'Quantity')}
                                  </div>
                                  <div className="text-gray-200">
                                    {d.num_rooms ? `${d.num_rooms} ${t('deals.row.rooms', 'rooms')}` : `${d.event_pax} ${t('deals.row.pax', 'pax')}`}
                                  </div>
                                </div>
                              )}
                              {d.property?.name && (
                                <div>
                                  <div className="flex items-center gap-1.5 text-[10px] text-gray-500 mb-0.5 font-medium uppercase tracking-wide">
                                    <span className="w-1 h-1 rounded-full bg-primary-400/60" />
                                    {t('deals.expanded.property', 'Property')}
                                  </div>
                                  <div className="text-gray-200">{d.property.name}</div>
                                </div>
                              )}
                              <div>
                                <div className="flex items-center gap-1.5 text-[10px] text-gray-500 mb-0.5 font-medium uppercase tracking-wide">
                                  <span className="w-1 h-1 rounded-full bg-primary-400/60" />
                                  {t('deals.expanded.fulfillment_stage', 'Stage')}
                                </div>
                                <div
                                  className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full font-bold border"
                                  style={{ background: (stage?.color ?? '#666') + '20', color: ink(stage?.color ?? '#a0a0a0'), borderColor: (stage?.color ?? '#666') + '50' }}
                                >
                                  {stage ? <><stage.icon size={9} /> {stageLabel(stage.key)}</> : t('deals.row.set_stage', 'Set stage')}
                                </div>
                              </div>
                              {d.source && (
                                <div>
                                  <div className="flex items-center gap-1.5 text-[10px] text-gray-500 mb-0.5 font-medium uppercase tracking-wide">
                                    <span className="w-1 h-1 rounded-full bg-primary-400/60" />
                                    {t('deals.expanded.source', 'Source')}
                                  </div>
                                  <div className="text-gray-200 truncate">{d.source}</div>
                                </div>
                              )}
                              {d.fulfillment_started_at && (
                                <div className="pt-1 text-[11px] text-gray-500">
                                  {t('deals.expanded.started', 'Started')}:{' '}
                                  <span className="text-gray-300">{fmtDate(d.fulfillment_started_at)}</span>
                                </div>
                              )}
                            </div>
                          </div>

                          {/* NEXT ACTION + NOTES */}
                          <div className="rounded-xl border border-emerald-500/15 bg-emerald-500/2.5 p-4">
                            <div className="flex items-center justify-between mb-3">
                              <div className="inline-flex items-center gap-2">
                                <div className="w-6 h-6 rounded-md bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center">
                                  <CheckSquare size={11} className="text-emerald-400" strokeWidth={2.5} />
                                </div>
                                <div className="text-[10.5px] uppercase tracking-wider text-emerald-300/80 font-bold">
                                  {t('deals.expanded.next_action', 'Next action')}
                                </div>
                              </div>
                              <Link
                                to={`/inquiries/${d.id}`}
                                onClick={e => e.stopPropagation()}
                                className="text-[10.5px] font-semibold text-emerald-300 hover:text-emerald-200 bg-emerald-500/8 hover:bg-emerald-500/15 border border-emerald-500/25 rounded-md px-2 py-1 transition-colors inline-flex items-center gap-1"
                              >
                                <Eye size={11} /> {t('deals.expanded.open_detail', 'Open full detail')}
                              </Link>
                            </div>

                            {openStep ? (
                              <div className={`rounded-lg border p-3 ${isOverdue ? 'border-red-500/40 bg-red-500/5' : 'border-emerald-500/25 bg-dark-surface2/60'}`}>
                                <div className="flex items-center gap-2 mb-1">
                                  <CheckSquare size={12} className={isOverdue ? 'text-red-400' : 'text-emerald-400'} />
                                  <span className="text-[12.5px] text-white font-semibold truncate">{d.next_task_type || t('deals.row.follow_up', 'Follow up')}</span>
                                </div>
                                {d.next_task_due && (
                                  <div className={`text-[11px] font-semibold ${isOverdue ? 'text-red-400' : 'text-gray-400'}`}>
                                    {t('deals.expanded.due', 'Due')} {fmtDay(d.next_task_due)} {rel && `· ${rel.text}`}
                                  </div>
                                )}
                                {d.next_task_notes && (
                                  <div className="text-[11px] text-gray-500 mt-1 italic line-clamp-2 leading-snug">
                                    {d.next_task_notes}
                                  </div>
                                )}
                              </div>
                            ) : d.next_task_completed ? (
                              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/6 p-3 inline-flex items-center gap-2 text-[12px] text-emerald-300 font-semibold">
                                <CheckCircle2 size={13} /> {t('deals.expanded.task_done', 'Task complete')}
                              </div>
                            ) : (
                              <div className="text-[11.5px] text-gray-500">
                                {t('deals.expanded.no_task_short', 'No task scheduled.')}
                              </div>
                            )}

                            {d.notes && (
                              <div className="mt-4 pt-4 border-t border-white/5">
                                <div className="flex items-center gap-1.5 mb-2">
                                  <FileText size={11} className="text-emerald-400/70" />
                                  <div className="text-[10.5px] uppercase tracking-wider text-emerald-300/80 font-bold">
                                    {t('deals.expanded.notes', 'Notes')}
                                  </div>
                                </div>
                                <div className="text-[12px] text-gray-300 leading-relaxed whitespace-pre-wrap line-clamp-6">
                                  {d.notes}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                        {/* The deal's actions, as in the CRM's Deal tab */}
                        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/5 pt-4" onClick={e => e.stopPropagation()}>
                          <button type="button" onClick={() => setTaskFor(d.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-primary-500/30 bg-primary-500/10 px-3 py-1.5 text-[12px] font-semibold text-primary-200 hover:bg-primary-500/20">
                            <ListPlus size={13} aria-hidden /> {t('deals.row.add_task', 'Add a task')}
                          </button>
                          {openStep && (
                            <button type="button" onClick={() => doneMutation.mutate(d.id)} disabled={doneMutation.isPending}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-dark-border px-3 py-1.5 text-[12px] font-semibold text-gray-300 hover:text-white disabled:opacity-50">
                              <CheckCircle2 size={13} aria-hidden /> {t('deals.menu.step_done', 'Next step done')}
                            </button>
                          )}
                          <span className="flex-1" />
                          {can.cancel && (
                            <button type="button" onClick={() => setCancelling({ id: d.id, name: nameOf(d) })}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 px-3 py-1.5 text-[12px] font-semibold text-red-300 hover:bg-red-500/10">
                              <Ban size={13} aria-hidden /> {t('deals.menu.cancel', 'Cancel the deal')}
                            </button>
                          )}
                          {can.complete && (
                            <button type="button" onClick={() => stageMutation.mutate({ id: d.id, stage: 'completed' })} disabled={stageMutation.isPending}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[12px] font-semibold text-on-fill hover:bg-emerald-500 disabled:opacity-50">
                              <CheckCircle2 size={13} aria-hidden /> {t('deals.menu.complete', 'Mark completed')}
                            </button>
                          )}
                          {can.reopen && (
                            <button type="button" onClick={() => stageMutation.mutate({ id: d.id, stage: working[0] })} disabled={stageMutation.isPending}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-dark-border px-3 py-1.5 text-[12px] font-semibold text-gray-300 hover:text-white disabled:opacity-50">
                              <RotateCcw size={13} aria-hidden /> {t('deals.expanded.reopen', 'Open it again')}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                  </React.Fragment>
                )
              })}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {data && data.last_page > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-dark-border text-sm">
            <span className="text-t-secondary">
              {t('deals.pagination', { from: data.from ?? 0, to: data.to ?? 0, total: data.total ?? 0, defaultValue: 'Showing {{from}} to {{to}} of {{total}} deals' })}
            </span>
            <div className="flex items-center gap-1">
              <button disabled={page === 1} onClick={() => setPage(p => Math.max(1, p - 1))} aria-label={t('deals.previous', 'Previous page')}
                className="p-1.5 rounded-md border border-dark-border text-t-soft hover:text-white disabled:opacity-40">
                <ChevronLeft size={14} />
              </button>
              {Array.from({ length: Math.min(data.last_page, 5) }, (_, i) => i + 1).map(n => (
                <button key={n} onClick={() => setPage(n)}
                  className={`w-8 h-8 rounded-md text-xs font-semibold ${n === page ? 'bg-primary-600 text-on-primary' : 'text-t-soft hover:text-white hover:bg-dark-surface2'}`}>
                  {n}
                </button>
              ))}
              {data.last_page > 5 && <span className="text-gray-600 px-1">…</span>}
              {data.last_page > 5 && (
                <button onClick={() => setPage(data.last_page)} className="w-8 h-8 rounded-md text-xs font-semibold text-t-soft hover:text-white hover:bg-dark-surface2">
                  {data.last_page}
                </button>
              )}
              <button disabled={page >= (data.last_page ?? 1)} onClick={() => setPage(p => p + 1)} aria-label={t('deals.next', 'Next page')}
                className="p-1.5 rounded-md border border-dark-border text-t-soft hover:text-white disabled:opacity-40">
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Fixed-position menus, outside the table's scroller, anchored to the trigger's rect. */}
      {menu && menuDeal && (
        <div role="menu" onClick={e => e.stopPropagation()}
          style={{ position: 'fixed', top: menu.rect.bottom + 4, ...(menu.kind === 'row' ? { right: Math.max(8, window.innerWidth - menu.rect.right) } : { left: menu.rect.left }), zIndex: 60 }}
          className="bg-dark-surface border border-dark-border rounded-lg shadow-xl min-w-[200px] max-h-[70vh] overflow-y-auto py-1">
          {menu.kind === 'stage' && <StageMenu working={working} deal={menuDeal} ink={ink} stageLabel={stageLabel}
            onStep={stage => { stageMutation.mutate({ id: menuDeal.id, stage }); setMenu(null) }}
            onCancel={() => { setCancelling({ id: menuDeal.id, name: nameOf(menuDeal) }); setMenu(null) }} />}
          {menu.kind === 'payment' && Object.entries(PAYMENT_META).map(([key, meta]) => (
            <button key={key} role="menuitem"
              onClick={() => { paymentMutation.mutate({ id: menuDeal.id, body: { payment_status: key } }); setMenu(null) }}
              className={`w-full text-left flex items-center gap-2 px-3 py-1.5 text-xs hover:bg-dark-surface2 ${meta.text}`}>
              {menuDeal.payment_status === key ? <Check size={11} /> : <span className="w-[11px]" />}
              {t(`deals.payment.${key}`, meta.label)}
            </button>
          ))}
          {menu.kind === 'row' && dealMenu(menuDeal, working).map((key, i) => {
            if (key === '-') return <div key={`d${i}`} className="my-1 border-t border-dark-border" role="separator" />
            const go = (fn: () => void) => () => { fn(); setMenu(null) }
            const can = dealActions(menuDeal, working)
            if (key === 'reopen') {
              return (
                <div key="reopen">
                  <div className="px-3 pt-1.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-gray-500">{t('deals.menu.reopen_at', 'Open it again at')}</div>
                  {working.map(s => (
                    <MenuItem key={s} icon={RotateCcw} label={stageLabel(s)} onClick={go(() => stageMutation.mutate({ id: menuDeal.id, stage: s }))} />
                  ))}
                </div>
              )
            }
            const items: Record<Exclude<typeof key, 'reopen' | '-'>, { icon: typeof Check; label: string; onClick: () => void; danger?: boolean }> = {
              open: { icon: ExternalLink, label: t('deals.menu.open', 'Open the deal'), onClick: go(() => setDrawerDealId(menuDeal.id)) },
              task: { icon: ListPlus, label: t('deals.menu.add_task', 'Add a task'), onClick: go(() => setTaskFor(menuDeal.id)) },
              done: { icon: CheckCircle2, label: t('deals.menu.step_done', 'Next step done'), onClick: go(() => doneMutation.mutate(menuDeal.id)) },
              next: { icon: ArrowRight, label: t('deals.menu.move_on', { step: can.next ? stageLabel(can.next) : '', defaultValue: 'Move on to {{step}}' }), onClick: go(() => can.next && stageMutation.mutate({ id: menuDeal.id, stage: can.next })) },
              complete: { icon: CheckCircle2, label: t('deals.menu.complete', 'Mark completed'), onClick: go(() => stageMutation.mutate({ id: menuDeal.id, stage: 'completed' })) },
              paid: { icon: BadgeCheck, label: t('deals.menu.paid_in_full', 'Paid in full'), onClick: go(() => paymentMutation.mutate({ id: menuDeal.id, body: paidInFullBody(menuDeal.total_value) })) },
              customer: { icon: UserRound, label: t('deals.menu.customer', 'Open the customer'), onClick: go(() => menuDeal.guest_id && setCustomerDrawerGuestId(menuDeal.guest_id)) },
              cancel: { icon: Ban, label: t('deals.menu.cancel', 'Cancel the deal'), danger: true, onClick: go(() => setCancelling({ id: menuDeal.id, name: nameOf(menuDeal) })) },
            }
            const item = items[key]
            return <MenuItem key={key} icon={item.icon} label={item.label} danger={item.danger} onClick={item.onClick} />
          })}
        </div>
      )}

      {/* Deal card drawer — same slide-in as the Leads list */}
      <InquiryDrawer
        open={drawerDealId !== null}
        inquiry={drawerDealId !== null ? deals.find(d => d.id === drawerDealId) : null}
        onClose={() => setDrawerDealId(null)}
        onInquiryUpdated={refresh}
        onInquiryDeleted={() => { setDrawerDealId(null); refresh() }}
        onRequestCustomerDrawer={(gid) => setCustomerDrawerGuestId(gid)}
      />
      <CustomerDrawer
        open={customerDrawerGuestId !== null}
        guestId={customerDrawerGuestId}
        onClose={() => setCustomerDrawerGuestId(null)}
        onGuestUpdated={() => qc.invalidateQueries({ queryKey: ['deals'] })}
        onGuestDeleted={() => { setCustomerDrawerGuestId(null); qc.invalidateQueries({ queryKey: ['deals'] }) }}
      />
      {taskFor !== null && (
        <TaskDrawer task={null} defaultInquiryId={taskFor} onClose={() => setTaskFor(null)}
          onSaved={() => { setTaskFor(null); refresh(); qc.invalidateQueries({ queryKey: ['tasks'] }) }} />
      )}
      {cancelling && (
        <CancelDealModal dealId={cancelling.id} name={cancelling.name} onClose={() => setCancelling(null)}
          onDone={() => { setCancelling(null); refresh() }} />
      )}
    </div>
  )
}

function MenuItem({ icon: Icon, label, onClick, danger = false }: { icon: typeof Check; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" role="menuitem" onClick={onClick}
      className={`w-full text-left flex items-center gap-2 px-3 py-1.5 text-xs hover:bg-dark-surface2 ${danger ? 'text-red-400' : 'text-gray-200'}`}>
      <Icon size={12} aria-hidden /> {label}
    </button>
  )
}

/** A deal's step menu: move on, every step (the current one ticked), cancel — or, once cancelled, the steps to open it again at. */
function StageMenu({ deal, working, ink, stageLabel, onStep, onCancel }: {
  working: readonly WorkingStep[]
  deal: DealRow; ink: (hex: string) => string; stageLabel: (key: string) => string
  onStep: (stage: string) => void; onCancel: () => void
}) {
  const { t } = useTranslation()
  const can = dealActions(deal, working)
  if (dealState(deal) === 'cancelled') {
    return (
      <>
        <div className="px-3 pt-1.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-gray-500">{t('deals.menu.reopen_at', 'Open it again at')}</div>
        {working.map(s => <MenuItem key={s} icon={RotateCcw} label={stageLabel(s)} onClick={() => onStep(s)} />)}
      </>
    )
  }
  return (
    <>
      {can.next && (
        <>
          <MenuItem icon={ArrowRight} label={t('deals.menu.move_on', { step: stageLabel(can.next), defaultValue: 'Move on to {{step}}' })} onClick={() => onStep(can.next as string)} />
          <div className="my-1 border-t border-dark-border" role="separator" />
        </>
      )}
      {[...working, 'completed'].map(key => {
        const s = stageMeta(key)
        const Icon = s.icon
        const current = deal.fulfillment_stage === key
        return (
          <button key={key} type="button" role="menuitemradio" aria-checked={current} onClick={() => { if (!current) onStep(key) }}
            className="w-full text-left flex items-center gap-2 px-3 py-1.5 text-xs hover:bg-dark-surface2" style={{ color: ink(s.color) }}>
            <Icon size={11} /> <span className="flex-1">{stageLabel(key)}</span>{current && <Check size={11} />}
          </button>
        )
      })}
      {can.cancel && (
        <>
          <div className="my-1 border-t border-dark-border" role="separator" />
          <MenuItem icon={Ban} label={t('deals.menu.cancel', 'Cancel the deal')} danger onClick={onCancel} />
        </>
      )}
    </>
  )
}
