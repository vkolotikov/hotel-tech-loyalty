import { useState } from 'react'
import { useMutation, useQueryClient, useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowDownUp, Settings2, Archive, BriefcaseBusiness, CheckCircle2, Columns3, CreditCard, Filter, PackageCheck, Mail, Plus, Sparkles, Trophy, type LucideIcon } from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { Field } from '../../workspace/ui/Field'
import { useBoot } from '../CrmProvider'
import { get, params, send } from '../lib/api'
import { errorText } from '../lib/errors'
import { useListSearch } from '../lib/useListSearch'
import type { OpenLeadValue } from '../lib/types'
import { count, reportingValue } from '../lib/format'
import { useRecordList, useRecords } from '../lib/useRecords'
import { Card } from '../ui/Card'
import { EmptyState } from '../ui/EmptyState'
import { SearchInput, Select, Toggle } from '../ui/inputs'
import { Popover } from '../ui/Menu'
import { Page } from '../ui/Page'
import { Pager } from '../ui/Pager'
import { QueryState } from '../ui/QueryState'
import { StatRow, StatTile } from '../ui/StatTile'
import { Tabs } from '../ui/Tabs'
import { FilterChip, Toolbar } from '../ui/Toolbar'
import { useToast } from '../ui/Toast'
import { useTeam } from '../tasks/taskData'
import { downloadBlob, exportName, getFile } from '../leads/download'
import { useColumnSwitch, useCrmSettings, useDealFields, useLeadSettings } from '../leads/leadData'
import { activeFields, ownerOptions, type ExportFormat } from '../leads/leadLogic'
import { dealFigures } from '../leads/recordLogic'
import { ExportMenu, ToolPopover } from '../leads/toolbarParts'
import { TaskForm } from '../tasks/TaskForm'
import { CancelDealDialog } from './CancelDeal'
import { DealList, type DealAsk } from './DealList'
import { PaymentDialog } from './PaymentDialog'
import { PriceDialog } from './PriceDialog'
import {
  DEAL_COLUMNS, DEAL_SORTS, dealColumns, dealFilterCount, dealsExportQuery, dealsQuery, filterCount, PAYMENTS,
  readDealView, sortDirection, workflowOf, scopeOf, scopePills, withDealView, writeDealView, type DealKpis, type DealRow, type DealScope, type DealView,
} from './dealLogic'
import { dealColumnLabel, dealFilterLabel, dealSortLabel, fulfilmentLabel, paymentLabel } from './dealWords'
import type { CustomField, Paginated } from '../leads/leadTypes'

const BUTTON = 'inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-a-accent'

/**
 * Deals. Owner 2026-12-06 ("modernize … similar like leads list and details view … add task option … when deal canceled
 * or finished, dont show it in main screen"): the page opens on the active deals; what is over (completed, cancelled,
 * or the lead marked lost after its win) is the Closed view, one press away with its count; every row has the leads
 * list's "…" menu, a task is added from it and from the next step's cell, and a deal is cancelled with its reason.
 *
 * Before that (round 2, the main platform's Deals & fulfilment; round 5, owner 2026-11-12: "minimize copy, more icons …
 * popups"): the won leads, each walked through its steps — awaiting payment, preparation, review, in progress, ready,
 * completed (`PATCH deals/{id}/stage`) — and its payment (`PATCH deals/{id}/payment`, what is still owed); at most four
 * figures, only those that hold something (`deals/kpis`); step pills with the server's counts; a search, Filters for
 * the payment and the owner, three sorts, the columns the full admin's switch keeps, and the export (Excel or CSV). A
 * deal opens in its lead's panel on the Deal tab (`?lead=&rtab=deal`); one is added by hand or from a pasted message
 * read by the AI in the header's New panel (`?create=deal|deal_capture`): the lead form in its deal mode, which closes
 * the new lead as won through the server's own `/won`.
 */
export function DealsPage() {
  const { t, i18n } = useTranslation()
  const boot = useBoot()
  const lang = i18n.language
  const toast = useToast()
  const records = useRecords()
  const [sp, setSp] = useSearchParams()
  const view = readDealView(sp)
  const settings = useCrmSettings()
  const lists = useLeadSettings()
  const team = useTeam()
  const fieldSchema = useDealFields()
  const fields = activeFields(fieldSchema.data)
  const workflow = workflowOf(settings.data?.deal_steps)
  const columns = dealColumns(settings.data)
  const [ask, setAsk] = useState<DealAsk | null>(null)
  const [exporting, setExporting] = useState(false)

  const set = (patch: Partial<DealView>) => setSp(writeDealView(withDealView(view, patch), sp), { replace: true })
  const query = dealsQuery(view.filter, view.page, view.sort, view)
  const deals = useQuery({ queryKey: ['crm', 'deals', 'list', query], queryFn: () => get<Paginated<DealRow>>(`deals${params(query)}`) })
  const kpis = useQuery({ queryKey: ['crm', 'deals', 'kpis'], queryFn: () => get<DealKpis>('deals/kpis'), staleTime: 60_000, refetchInterval: 60_000 })

  const [q, setQ] = useListSearch(view.q, q => set({ q }))

  const exportFile = async (format: ExportFormat) => {
    setExporting(true)
    try {
      const file = await getFile(`inquiries/export${params(dealsExportQuery(view, format))}`)
      downloadBlob(file, exportName('deals', boot.venue.today, format))
    } catch (error) {
      toast(errorText(t, error), 'danger')
    } finally {
      setExporting(false)
    }
  }

  const rows = deals.data?.data ?? []
  // The panel's previous and next walk the deals as the list shows them.
  useRecordList('lead', rows.map(row => row.id))
  const owners = ownerOptions(boot.staff.name, lists.owners, team.data ?? [], view.owner || null)
  const scope = scopeOf(view.filter)
  const filtered = (view.filter !== 'active' && view.filter !== 'closed') || dealFilterCount(view) > 0
  const hidden = scope === 'active' ? view.hiddenSteps ?? [] : []
  const panelCount = [view.payment, view.owner, hidden.length].filter(Boolean).length
  const fig = (valuation?: OpenLeadValue) => {
    if (!valuation?.groups.length) return undefined
    const excluded = valuation.missing_currency + valuation.missing_rate
    const amount = valuation.amount === null ? '' : reportingValue(valuation, lang)
    return [amount && t('crm.deals.deal_value', 'Deal value {{amount}}', { amount }), excluded > 0 && t('crm.deals.excluded', '{{count}} excluded', { count: excluded })].filter(Boolean).join(' · ')
  }
  const dealName = (deal: DealRow) => deal.guest?.full_name || deal.guest?.email || t('crm.common.no_name', 'No name')
  const k = kpis.data
  const shown = dealFigures(k)
  const filtersLabel = t('crm.deals.filters', 'Filters')

  return (
    <Page wide icon={BriefcaseBusiness} title={t('crm.nav.deals', 'Deals')} line={t('crm.deals.line', 'Won leads, followed through to the work done and the money in.')}
      actions={(
        <>
          {/* The AI capture is every staff member's (the server's `ai_capture`, the same answer its route gives). */}
          {boot.features.ai_capture && <Button variant="secondary" onClick={() => records.create('deal_mail_capture')} title={t('crm.mail.capture.from')}>
            <Mail size={15} aria-hidden /><span className="hidden sm:inline">{t('crm.mail.capture.from')}</span><span className="sr-only sm:hidden">{t('crm.mail.capture.from')}</span>
          </Button>}
          {boot.features.ai_capture && (
            <button type="button" onClick={() => records.create('deal_capture')} title={t('crm.deals.capture_long', 'A deal from a message, read by the AI')}
              className="crm-ai-soft inline-flex min-h-10 items-center gap-2 rounded-full px-3.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-a-accent">
              <Sparkles size={15} aria-hidden /><span className="hidden sm:inline">{t('crm.deals.capture', 'From a message')}</span><span className="sr-only sm:hidden">{t('crm.deals.capture', 'From a message')}</span>
            </button>
          )}
          <Button onClick={() => records.create('deal')} className="min-h-10"><Plus size={15} aria-hidden />{t('crm.deals.new_title', 'Add a deal')}</Button>
        </>
      )}>
      {k && shown.length > 0 && (
        <StatRow label={t('crm.deals.figures', 'Deals at a glance')} count={shown.length}>
          {shown.includes('active') && <StatTile icon={Trophy} tone="accent" label={t('crm.deals.kpi_active', 'Deals in progress')} value={count(k.total ?? 0, lang)} to="/crm/deals?filter=active" active={view.filter === 'active'} />}
          {shown.includes('unpaid') && <StatTile icon={CreditCard} tone="pending" label={t('crm.deals.kpi_unpaid', 'Not paid in full')} value={count(k.awaiting_payment.count, lang)} hint={fig(k.awaiting_payment.valuation)} to="/crm/deals?filter=unpaid" active={view.filter === 'unpaid'} />}
          {shown.includes('ready') && <StatTile icon={PackageCheck} tone="accent" label={fulfilmentLabel(t, 'ready_to_ship', workflow)} value={count(k.ready_to_ship.count, lang)} hint={fig(k.ready_to_ship.valuation)} to="/crm/deals?filter=ready_to_ship" active={view.filter === 'ready_to_ship'} />}
          {shown.includes('completed') && <StatTile icon={CheckCircle2} tone="success" label={t('crm.deals.kpi_completed', 'Completed this month')} value={count(k.completed_month.count, lang)} hint={fig(k.completed_month.valuation)} to="/crm/deals?filter=completed_month" active={view.filter === 'completed_month'} />}
        </StatRow>
      )}

      <Toolbar
        chips={dealFilterCount(view) > 0 ? (
          <>
            {hidden.length > 0 && <FilterChip label={t('crm.deals.hidden_steps', 'Hidden steps: {{count}}', { count: hidden.length })} removeLabel={t('crm.deals.chip_remove', 'Remove')} onRemove={() => set({ hiddenSteps: [] })} />}
            {view.q.trim() && <FilterChip label={t('crm.deals.chip_search', 'Search: {{value}}', { value: view.q.trim() })} removeLabel={t('crm.deals.chip_remove', 'Remove')} onRemove={() => { setQ(''); set({ q: '' }) }} />}
            {view.payment && <FilterChip label={t('crm.deals.chip_payment', 'Payment: {{value}}', { value: paymentLabel(t, view.payment) })} removeLabel={t('crm.deals.chip_remove', 'Remove')} onRemove={() => set({ payment: '' })} />}
            {view.owner && <FilterChip label={t('crm.deals.chip_owner', 'Owner: {{value}}', { value: view.owner })} removeLabel={t('crm.deals.chip_remove', 'Remove')} onRemove={() => set({ owner: '' })} />}
          </>
        ) : undefined}
        actions={(
          <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
            <ToolPopover icon={ArrowDownUp} label={t('crm.deals.sort', 'Sort')}>
              <div className="space-y-3 p-2">
                <Field label={t('crm.deals.sort', 'Sort')}>
                  <Select value={view.sort} onChange={e => set({ sort: e.target.value as DealView['sort'], direction: sortDirection(view) })}>
                    {DEAL_SORTS.map(s => <option key={s} value={s}>{dealSortLabel(t, s)}</option>)}
                  </Select>
                </Field>
                <Tabs compact label={t('crm.deals.direction', 'Sort direction')} value={sortDirection(view)} onChange={direction => set({ direction })}
                  items={[{ key: 'asc', label: t('crm.deals.asc', 'Ascending') }, { key: 'desc', label: t('crm.deals.desc', 'Descending') }]} />
              </div>
            </ToolPopover>
            <DealColumnsMenu columns={columns} fields={fields} loading={!settings.isSuccess} />
            <ExportMenu onExport={format => { void exportFile(format) }} busy={exporting} />
          </div>
        )}>
        <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
          <div className="min-w-0 flex-1 sm:w-64 sm:flex-none"><SearchInput placeholder={t('crm.deals.search_short', 'Search deals')} label={t('crm.leads.search', 'Search name, email, phone or company')} value={q} onChange={setQ} /></div>
          <Popover label={panelCount > 0 ? `${filtersLabel} · ${panelCount}` : filtersLabel} align="left" width="w-72"
            className={`${BUTTON} shrink-0 ${panelCount > 0 ? 'border-a-accent/40 bg-a-accent/12 text-a-accent-text' : 'border-a-border bg-a-surface text-a-text-2 hover:text-a-text'}`}
            button={<><Filter size={15} aria-hidden /><span className="hidden sm:inline">{filtersLabel}</span>{panelCount > 0 && <span className="rounded-full bg-a-accent px-1.5 text-xs font-semibold leading-5 text-a-accent-ink">{panelCount}</span>}</>}>
            <div className="max-h-[55dvh] space-y-3 overflow-auto p-2">
              <Field label={t('crm.deals.payment', 'Payment')}>
                <Select value={view.payment} onChange={e => set({ payment: e.target.value })}>
                  <option value="">{t('crm.deals.any_payment', 'Any payment')}</option>
                  {PAYMENTS.map(p => <option key={p} value={p}>{paymentLabel(t, p)}</option>)}
                </Select>
              </Field>
              <Field label={t('crm.deals.owner', 'Owner')}>
                <Select value={view.owner} onChange={e => set({ owner: e.target.value })}>
                  <option value="">{t('crm.deals.any_owner', 'Anyone')}</option>
                  {owners.map(o => <option key={o} value={o}>{o}</option>)}
                </Select>
              </Field>
              {scope === 'active' && <fieldset className="space-y-3 border-t border-a-border pt-3">
                <legend className="text-xs font-medium text-a-text-2">{t('crm.deals.show_steps', 'Show deals in these steps')}</legend>
                {['unstarted', ...workflow.map(s => s.key)].map(key => <Toggle key={key} label={fulfilmentLabel(t, key === 'unstarted' ? null : key, workflow)}
                  checked={!hidden.includes(key)} onChange={on => set({ filter: 'active', hiddenSteps: on ? hidden.filter(s => s !== key) : [...hidden, key] })} />)}
              </fieldset>}
            </div>
          </Popover>
        </div>
      </Toolbar>

      <div className="flex flex-wrap items-center gap-2">
        <ScopeSwitch value={scope} active={k?.total} closed={k?.closed?.count} onChange={next => set({ filter: next })} />
        <div className="min-w-0 flex-1">
          <Tabs compact label={t('crm.deals.which', 'Which deals')} value={view.filter} onChange={filter => set({ filter })}
            items={scopePills(scope, view.filter, workflow.filter(s => !hidden.includes(s.key)).map(s => s.key)).map(key => ({ key, label: dealFilterLabel(t, key, workflow), count: key === scope ? undefined : filterCount(key, k) }))} />
        </div>
        {deals.data && rows.length > 0 && (
          <span className="shrink-0 text-xs text-a-text-2" aria-live="polite">
            {deals.isFetching && !deals.isLoading ? t('crm.common.loading', 'Loading…') : t('crm.common.total', '{{count}} in all', { count: deals.data.total })}
          </span>
        )}
      </div>

      <Card padded={false}>
        <QueryState loading={deals.isLoading} error={deals.error} onRetry={() => { void deals.refetch() }}>
          {rows.length === 0 ? (
            <EmptyState icon={scope === 'closed' ? Archive : Trophy}
              title={filtered ? t('crm.deals.none', 'No deal here') : scope === 'closed' ? t('crm.deals.empty_closed', 'Nothing closed yet') : t('crm.deals.empty_active', 'No active deals')}
              line={filtered ? undefined : scope === 'closed' ? t('crm.deals.empty_closed_line', 'Completed and cancelled deals show here.') : t('crm.deals.empty_line_short', 'A lead marked won shows here.')}
              action={filtered ? <Button variant="secondary" onClick={() => { setQ(''); setSp(writeDealView({ ...view, filter: scope, q: '', payment: '', owner: '', hiddenSteps: [], page: 1 }, sp), { replace: true }) }}>{scope === 'closed' ? t('crm.deals.show_closed', 'Show every closed deal') : t('crm.deals.show_active', 'Show every active deal')}</Button> : undefined} />
          ) : <DealList key={JSON.stringify([boot.brand_id, query, rows.map(row => row.id)])} owners={owners} deals={rows} columns={columns} view={view} onSort={(sort, direction) => set({ sort, direction })} fields={fields.filter(f => f.show_in_list)} onAsk={setAsk} />}
        </QueryState>
      </Card>
      {deals.data && <Pager page={deals.data.current_page} last={deals.data.last_page} total={deals.data.total} onPage={page => set({ page })} />}
      {ask?.kind === 'pay' && <PaymentDialog deal={ask.deal} onClose={() => setAsk(null)} />}
      {ask?.kind === 'price' && <PriceDialog deal={ask.deal} onClose={() => setAsk(null)} />}
      {ask?.kind === 'cancel' && <CancelDealDialog dealId={ask.deal.id} name={dealName(ask.deal)} onClose={() => setAsk(null)} />}
      {ask?.kind === 'task' && <TaskForm task={null} inquiryId={ask.deal.id} leadName={dealName(ask.deal)} onClose={() => setAsk(null)} />}
    </Page>
  )
}

/** Active or Closed: the page's two views, each with its count from `deals/kpis` (none from an older server). */
function ScopeSwitch({ value, active, closed, onChange }: { value: DealScope; active?: number; closed?: number; onChange: (scope: DealScope) => void }) {
  const { t, i18n } = useTranslation()
  const items: { key: DealScope; label: string; icon: LucideIcon; count?: number }[] = [
    { key: 'active', label: t('crm.deals.scope_active', 'Active'), icon: BriefcaseBusiness, count: active },
    { key: 'closed', label: t('crm.deals.scope_closed', 'Closed'), icon: Archive, count: closed },
  ]
  return (
    <div role="group" aria-label={t('crm.deals.scope', 'Active or closed deals')} className="inline-flex shrink-0 rounded-full border border-a-border bg-a-surface-2/60 p-0.5">
      {items.map(({ key, label, icon: Icon, count: n }) => {
        const on = key === value
        return (
          <button key={key} type="button" aria-pressed={on} onClick={() => { if (!on) onChange(key) }}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-a-accent ${on ? 'bg-a-surface text-a-text shadow-a-sm' : 'text-a-text-2 hover:text-a-text'}`}>
            <Icon size={15} aria-hidden className={on ? 'text-a-accent-text' : undefined} />{label}
            {n !== undefined && <span className={`rounded-full px-1.5 text-xs tabular-nums leading-5 ${on ? 'bg-a-accent/12 text-a-accent-text' : 'bg-a-surface-2 text-a-text-2'}`}>{count(n, i18n.language)}</span>}
          </button>
        )
      })}
    </div>
  )
}

/** The list's columns for the whole team (the full admin's `deal_fields` switch). */
function DealColumnsMenu({ columns, fields, loading }: { columns: ReturnType<typeof dealColumns>; fields: CustomField[]; loading: boolean }) {
  const { t } = useTranslation()
  const toast = useToast()
  const canManage = useBoot().staff.can.manage_pipelines
  const qc = useQueryClient()
  const custom = useMutation({
    mutationFn: ({ id, on }: { id: number; on: boolean }) => send('put', `custom-fields/${id}`, { show_in_list: on }),
    onSuccess: async () => { await Promise.all([qc.invalidateQueries({ queryKey: ['crm', 'leads', 'deal-custom-fields'] }), qc.invalidateQueries({ queryKey: ['crm', 'settings'] })]) },
    onError: e => toast(errorText(t, e), 'danger'),
  })
  const save = useColumnSwitch('deal_fields', e => toast(errorText(t, e), 'danger'))
  return (
    <ToolPopover label={t('crm.deals.columns', 'Columns')} icon={Columns3}>
      {(
        <div className="max-h-[60dvh] space-y-3 overflow-auto p-2">
          <p className="text-xs text-a-text-2">{t('crm.deals.columns_line', 'What the list shows, for everyone in your team.')}</p>
          {DEAL_COLUMNS.map(column => (
            <Toggle key={column} label={dealColumnLabel(t, column)} disabled={loading || save.isPending} checked={columns[column]} onChange={on => save.mutate({ column, on })} />
          ))}
          {fields.map(f => <Toggle key={f.id} label={f.label} checked={!!f.show_in_list} disabled={!canManage || custom.isPending}
            onChange={on => custom.mutate({ id: f.id, on })} />)}
          {canManage && <div className="grid gap-2 border-t border-a-border pt-3 text-sm text-a-accent-text">
            <Link to="/crm/settings?tab=fields&entity=deal" className="flex items-center gap-2"><Columns3 size={15} />{t('crm.deals.fields', 'Deal fields')}</Link>
            <Link to="/crm/settings?tab=pipelines&entity=deal" className="flex items-center gap-2"><Settings2 size={15} />{t('crm.deals.workflow', 'Deal steps')}</Link>
          </div>}
        </div>
      )}
    </ToolPopover>
  )
}
