import { useRef, useId, useState, type FormEvent } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Search, Sparkles, X } from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { CountryInput } from '../ui/CountryInput'
import { Field } from '../../workspace/ui/Field'
import { Notice } from '../../workspace/ui/Notice'
import { useBoot } from '../CrmProvider'
import { failureOf, get, params, send } from '../lib/api'
import { errorText, focusInvalid } from '../lib/errors'
import { withRecord } from '../lib/records'
import { CONTROL, Select, TextArea, TextInput } from '../ui/inputs'
import { QueryState } from '../ui/QueryState'
import { SidePanel } from '../ui/SidePanel'
import { Tabs } from '../ui/Tabs'
import { useToast } from '../ui/Toast'
import { useTeam } from '../tasks/taskData'
import { LeadCurrency } from './LeadCurrency'
import { CustomFieldInputs } from './CustomFields'
import { useLeadChanged, useDealFields, useLeadFields, useLeadSettings, usePipelines } from './leadData'
import {
  activeFields, customErrors, defaultPipeline, EMPTY_LEAD, firstOpenStage, guestBody, leadBody, missingCustom, ownerOptions,
  sortedStages, sourceOptions, validateLead, type LeadDraft, type LeadField,
} from './leadLogic'
import type { GuestHit, LeadDetail, Paginated } from './leadTypes'
import { problemText, sourceLabel } from './leadWords'

const SERVER_FIELDS: Record<string, LeadField> = {
  full_name: 'name', email: 'email', guest_id: 'guest', total_value: 'value', check_out: 'checkOut', num_rooms: 'rooms', num_adults: 'adults', num_children: 'children',
}

/**
 * Add a lead (the full admin's Add inquiry): a new contact (`POST guests`) or one already known, then the lead
 * (`POST inquiries`) in the default pipeline's first stage unless another is chosen. Stay details only for a hotel;
 * the enquiry type where the organisation has types; its own fields when it has some. Opens from the header's New and
 * the pages' Add and a contact's "New lead" (`?create=lead|deal`, `&guest=`, CreateHost), on an old link to
 * `/crm/leads?new=1&guest=`, or filled in
 * by the AI from a pasted message (`initial`). What was made opens in its record panel over the same page (round 5),
 * a deal on its Deal tab.
 *
 * From Deals (`deal`, owner 2026-11-08): the same form adds a deal — the lead, then `POST inquiries/{id}/won`, the
 * server's own close as won (the won stage, "Confirmed", the timeline line, a hotel's draft reservation). A lead made
 * by a try whose close failed is closed again on the next try, never made twice.
 */
export function LeadForm({ presetGuest, initial, deal = false, onClose }: { presetGuest?: number | null; initial?: LeadDraft | null; deal?: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const boot = useBoot()
  const [, setSearch] = useSearchParams()
  const toast = useToast()
  const changed = useLeadChanged()
  const formId = useId()
  const pipelines = usePipelines()
  const settings = useLeadSettings()
  const team = useTeam()
  const fieldsQuery = useLeadFields()
  const fields = activeFields(fieldsQuery.data)
  const dealSchema = useDealFields(deal)
  const dealFields = activeFields(dealSchema.data)
  const [dealValues, setDealValues] = useState<Record<string, unknown>>({})
  const missingDeal = missingCustom(dealFields, dealValues)
  const stay = boot.organization.industry === 'hotel'
  const defaultCurrency = boot.venue.lead_currency ?? boot.venue.currency
  const stages = sortedStages(defaultPipeline(pipelines.data)?.stages).filter(s => s.kind === 'open')

  const [draft, setDraft] = useState<LeadDraft>(() => initial ?? ({
    ...EMPTY_LEAD,
    contact: presetGuest ? 'existing' : 'new',
    guestId: presetGuest ?? null,
    owner: boot.staff.name,
  }))
  const [guestName, setGuestName] = useState<string | null>(null)
  /** A contact made by an earlier try whose lead failed: used again, never made twice. */
  const [madeGuest, setMadeGuest] = useState<number | null>(null)
  /** A deal's lead made by an earlier try whose close as won failed: closed again, never made twice. */
  const [madeLead, setMadeLead] = useState<LeadDetail | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const [tried, setTried] = useState(false)
  const set = (patch: Partial<LeadDraft>) => setDraft(d => ({ ...d, ...patch }))

  const preset = useQuery({
    queryKey: ['crm', 'leads', 'guest', presetGuest],
    queryFn: () => get<GuestHit>(`guests/${presetGuest}`),
    enabled: Boolean(presetGuest),
    staleTime: 60_000,
  })

  const status = draft.status || firstOpenStage(stages)?.name || ''
  const errors = validateLead(draft)
  const missing = missingCustom(fields, draft.custom)

  const create = useMutation({
    mutationFn: async () => {
      let lead = madeLead
      if (!lead) {
        let guestId = draft.contact === 'existing' ? draft.guestId : madeGuest
        if (!guestId) {
          const guest = await send<{ id: number }>('post', 'guests', guestBody(draft), draft.mailbox?.brandId ?? draft.whatsappBrandId)
          guestId = guest.id
          setMadeGuest(guest.id)
        }
        lead = await send<LeadDetail>('post', 'inquiries', leadBody({ ...draft, status }, guestId, { stay, fields }), draft.mailbox?.brandId ?? draft.whatsappBrandId)
      }
      if (deal) {
        setMadeLead(lead)
        await send('post', `inquiries/${lead.id}/won`, { deal_custom_data: dealValues }, draft.mailbox?.brandId ?? draft.whatsappBrandId)
      }
      return lead
    },
    onSuccess: lead => {
      changed()
      toast(deal ? t('crm.deals.added', 'Deal added') : t('crm.leads.added', 'Lead added'))
      onClose()
      // The new record opens over the page it was made on (the address keeps the page's own keys; `?new=` and
      // `?guest=`, the old way in, are let go so the form does not open again).
      setSearch(prev => {
        const next = withRecord(prev, 'lead', lead.id, deal ? 'deal' : null)
        next.delete('new')
        next.delete('guest')
        return next
      })
    },
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setTried(true)
    if ((deal && !dealSchema.isSuccess) || Object.keys(errors).length > 0 || missing.length > 0 || missingDeal.length > 0) return focusInvalid(formRef.current)
    create.mutate()
  }

  const failure = failureOf(create.error)
  const serverBad = new Set(Object.keys(failure.fields ?? {}).map(k => SERVER_FIELDS[k]).filter(Boolean))
  const problem = (field: LeadField) => (tried ? problemText(t, errors[field]) : undefined) ?? (serverBad.has(field) ? t('crm.leads.problem_check', 'Check this.') : undefined)
  const owners = ownerOptions(boot.staff.name, settings.owners, team.data ?? [], null)
  const pickedName = guestName ?? preset.data?.full_name ?? (draft.guestId === draft.mailbox?.guestId ? draft.mailbox?.guestName : null) ?? null

  return (
    <SidePanel title={deal ? t('crm.deals.new_title', 'Add a deal') : t('crm.leads.new_title', 'Add a lead')} onClose={onClose}
      footer={(
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" type="button" onClick={onClose} disabled={create.isPending}>{t('crm.common.cancel', 'Cancel')}</Button>
          <Button type="submit" form={formId} disabled={deal && !dealSchema.isSuccess} loading={create.isPending}>{deal ? t('crm.deals.add', 'Add the deal') : t('crm.leads.add', 'Add the lead')}</Button>
        </div>
      )}>
      <form ref={formRef} id={formId} onSubmit={submit} noValidate className="space-y-5">
        {initial?.mailbox && <Notice tone="info"><strong>{initial.mailbox.subject || t('crm.mail.capture.no_subject')}</strong>
          <div>{t('crm.mail.capture.review', { read: initial.mailbox.read, total: initial.mailbox.total })}</div></Notice>}
        {initial && !initial.mailbox && <Notice tone="info"><span className="inline-flex items-start gap-2"><Sparkles size={15} aria-hidden className="crm-ai-text mt-0.5 shrink-0" />{deal
          ? t('crm.deals.capture_filled', 'Filled in by the AI from the message. Check it before you add the deal.')
          : t('crm.leads.capture_filled', 'Filled in by the AI from the message. Check it before you add the lead.')}</span></Notice>}
        {create.isError && <Notice tone="danger">{errorText(t, create.error)}</Notice>}
        {madeLead && create.isError ? <Notice tone="info">{t('crm.deals.won_kept', 'The lead was saved but is not won yet; trying again only marks it won.')}</Notice>
          : madeGuest && create.isError && <Notice tone="info">{t('crm.leads.contact_kept', 'The contact was saved; trying again adds only the lead.')}</Notice>}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-a-text">{t('crm.leads.contact', 'Contact')}</h3>
          {!madeGuest && (
            <Tabs label={t('crm.leads.contact', 'Contact')} value={draft.contact} onChange={contact => set({ contact })}
              items={[{ key: 'new', label: t('crm.leads.contact_new', 'New contact') }, { key: 'existing', label: t('crm.leads.contact_existing', 'Someone you know') }]} />
          )}
          {draft.contact === 'new' ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('crm.leads.field_name', 'Name')}>
                <TextInput value={draft.name} onChange={e => set({ name: e.target.value })} maxLength={200} autoFocus disabled={Boolean(madeGuest)}
                  autoComplete="off" aria-invalid={problem('name') ? true : undefined} />
                {problem('name') && <span className="mt-1 block text-xs text-a-danger">{problem('name')}</span>}
              </Field>
              <Field label={t('crm.leads.field_company', 'Company (optional)')}>
                <TextInput value={draft.company} onChange={e => set({ company: e.target.value })} maxLength={200} disabled={Boolean(madeGuest)} autoComplete="off" />
              </Field>
              <Field label={t('crm.leads.field_email', 'Email (optional)')}>
                <TextInput type="email" value={draft.email} onChange={e => set({ email: e.target.value })} maxLength={150} disabled={Boolean(madeGuest)}
                  autoComplete="off" aria-invalid={problem('email') ? true : undefined} />
                {problem('email') && <span className="mt-1 block text-xs text-a-danger">{problem('email')}</span>}
              </Field>
              <Field label={t('crm.leads.field_phone', 'Phone (optional)')}>
                <TextInput type="tel" value={draft.phone} onChange={e => set({ phone: e.target.value })} maxLength={50} disabled={Boolean(madeGuest)} autoComplete="off" />
              </Field>
              <Field label={t('crm.business.fields.website_url')}>
                <TextInput value={draft.website} onChange={e => set({ website: e.target.value })} maxLength={2048} inputMode="url" placeholder="https://" disabled={Boolean(madeGuest)} />
              </Field>
              <Field label={t('crm.leads.field_country_opt', 'Country (optional)')}>
                <CountryInput value={draft.country} onChange={e => set({ country: e.target.value })} maxLength={100} disabled={Boolean(madeGuest)} autoComplete="off" />
              </Field>
            </div>
          ) : (
            <GuestPicker picked={draft.guestId} name={pickedName}
              onPick={g => { set({ guestId: g.id }); setGuestName(g.full_name || g.email || null) }}
              onClear={() => { set({ guestId: null }); setGuestName(null) }} />
          )}
          {draft.contact === 'existing' && draft.guestId && draft.mailbox?.guestId === draft.guestId && draft.mailbox.missing.length > 0 && (
            <fieldset className="space-y-2"><legend className="text-sm font-medium text-a-text">{t('crm.mail.capture.contact_details')}</legend>
              <div className="grid gap-3 sm:grid-cols-2">{draft.mailbox.missing.map(key => <Field key={key} label={t(key === 'website' ? 'crm.business.fields.website_url' : key === 'phone' ? 'crm.leads.field_phone' : key === 'company' ? 'crm.leads.field_company' : 'crm.leads.field_country_opt')}>
                <TextInput value={draft[key]} maxLength={key === 'website' ? 2048 : key === 'phone' ? 50 : key === 'company' ? 200 : 100} onChange={event => set({ [key]: event.target.value })} />
              </Field>)}</div></fieldset>
          )}
          {draft.contact === 'existing' && problem('guest') && <p className="text-xs text-a-danger">{t('crm.leads.problem_guest', 'Choose who the lead is for.')}</p>}
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-a-text">{deal ? t('crm.deals.the_deal', 'The deal') : t('crm.leads.the_lead', 'The lead')}</h3>
          {deal && <p className="text-xs text-a-text-2">{t('crm.deals.new_note', 'It is added as won; you then take it through its steps and its payment here.')}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            {!deal && (
              <Field label={t('crm.leads.field_stage', 'Stage')}>
                <Select value={status} onChange={e => set({ status: e.target.value })}>
                  {stages.length === 0 && <option value="">{t('crm.leads.stage_default', 'First stage')}</option>}
                  {stages.map(s => <option key={s.id} value={s.name}>{s.name}</option>)}
                </Select>
              </Field>
            )}
            <Field label={t('crm.leads.field_source', 'Where it came from')}>
              <Select value={draft.source} onChange={e => set({ source: e.target.value })}>
                <option value="">{sourceLabel(t, '')}</option>
                {sourceOptions(settings.sources).map(s => <option key={s} value={s}>{sourceLabel(t, s)}</option>)}
              </Select>
            </Field>
            <Field label={t('crm.leads.field_value', 'Value ({{currency}}, optional)', { currency: draft.currency ?? defaultCurrency })}>
              <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2">
                <LeadCurrency value={draft.currency ?? defaultCurrency} onChange={currency => set({ currency })} />
                <TextInput type="number" inputMode="decimal" min={0} step="0.01" value={draft.value} onChange={e => set({ value: e.target.value })}
                aria-invalid={problem('value') ? true : undefined} />
              </div>
              {problem('value') && <span className="mt-1 block text-xs text-a-danger">{problem('value')}</span>}
            </Field>
            <Field label={t('crm.leads.field_priority', 'Priority')}>
              <Select value={draft.priority} onChange={e => set({ priority: e.target.value })}>
                <option value="">{t('crm.leads.priority_none', 'Not set')}</option>
                {settings.priorities.map(p => <option key={p} value={p}>{p}</option>)}
              </Select>
            </Field>
            <Field label={t('crm.leads.field_owner', 'Owner')}>
              <Select value={draft.owner} onChange={e => set({ owner: e.target.value })}>
                <option value="">{t('crm.leads.owner_none', 'Nobody yet')}</option>
                {owners.map(o => <option key={o} value={o}>{o === boot.staff.name ? t('crm.leads.owner_me', 'Me ({{name}})', { name: o }) : o}</option>)}
              </Select>
            </Field>
            {settings.types.length === 0 ? (
              <Field label={t('crm.leads.field_type', 'Type of enquiry')}><TextInput maxLength={50} value={draft.type} onChange={e => set({ type: e.target.value })} /></Field>
            ) : (
              <Field label={t('crm.leads.field_type', 'Type of enquiry')}>
                <Select value={draft.type} onChange={e => set({ type: e.target.value })}>
                  <option value="">{t('crm.leads.type_none', 'Not set')}</option>
                  {[...new Set([...settings.types, ...(draft.type ? [draft.type] : [])])].map(v => <option key={v} value={v}>{v}</option>)}
                </Select>
              </Field>
            )}
          </div>
          <Field label={t('crm.leads.field_notes', 'Notes (optional)')}>
            <TextArea rows={3} value={draft.notes} onChange={e => set({ notes: e.target.value })} placeholder={t('crm.leads.notes_placeholder', 'What they asked for, dates, budget…')} />
          </Field>
        </section>

        {stay && (
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-a-text">{t('crm.leads.stay', 'Stay (optional)')}</h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label={t('crm.leads.check_in', 'Arrival')}>
                <TextInput type="date" value={draft.checkIn} onChange={e => set({ checkIn: e.target.value })} />
              </Field>
              <Field label={t('crm.leads.check_out', 'Departure')}>
                <TextInput type="date" value={draft.checkOut} min={draft.checkIn || undefined} onChange={e => set({ checkOut: e.target.value })}
                  aria-invalid={problem('checkOut') ? true : undefined} />
                {problem('checkOut') && <span className="mt-1 block text-xs text-a-danger">{problem('checkOut')}</span>}
              </Field>
              <Field label={t('crm.leads.rooms', 'Rooms')}>
                <TextInput type="number" inputMode="numeric" min={1} step={1} value={draft.rooms} onChange={e => set({ rooms: e.target.value })}
                  aria-invalid={problem('rooms') ? true : undefined} />
                {problem('rooms') && <span className="mt-1 block text-xs text-a-danger">{problem('rooms')}</span>}
              </Field>
              <Field label={t('crm.leads.adults', 'Adults')}>
                <TextInput type="number" inputMode="numeric" min={1} step={1} value={draft.adults} onChange={e => set({ adults: e.target.value })}
                  aria-invalid={problem('adults') ? true : undefined} />
                {problem('adults') && <span className="mt-1 block text-xs text-a-danger">{problem('adults')}</span>}
              </Field>
              <Field label={t('crm.leads.children', 'Children')}>
                <TextInput type="number" inputMode="numeric" min={0} step={1} value={draft.children} onChange={e => set({ children: e.target.value })}
                  aria-invalid={problem('children') ? true : undefined} />
                {problem('children') && <span className="mt-1 block text-xs text-a-danger">{problem('children')}</span>}
              </Field>
            </div>
            <Field label={t('crm.leads.requests', 'Special requests (optional)')}>
              <TextArea rows={2} value={draft.requests} onChange={e => set({ requests: e.target.value })} />
            </Field>
          </section>
        )}

        {fields.length > 0 && (
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-a-text">{t('crm.leads.more_fields', 'More about the lead')}</h3>
            <CustomFieldInputs fields={fields} values={draft.custom} onChange={custom => set({ custom })}
              invalid={[...(tried ? missing : []), ...customErrors(failure.fields)]} />
            {tried && missing.length > 0 && <p className="text-xs text-a-danger">{t('crm.leads.problem_custom', 'Fill in the fields marked as needed.')}</p>}
          </section>
        )}
        {deal && <QueryState loading={dealSchema.isLoading} error={dealSchema.error} onRetry={() => { void dealSchema.refetch() }}>
          {dealFields.length > 0 && <section className="space-y-3">
            <h3 className="text-sm font-semibold text-a-text">{t('crm.deals.fields', 'Deal fields')}</h3>
            <CustomFieldInputs fields={dealFields} values={dealValues} onChange={setDealValues} invalid={tried ? missingDeal : []} />
            {tried && missingDeal.length > 0 && <p className="text-xs text-a-danger">{t('crm.leads.problem_custom', 'Fill in the fields marked as needed.')}</p>}
          </section>}
        </QueryState>}
      </form>
    </SidePanel>
  )
}

/** Find a contact by name, email, phone or company (`GET guests?search=`). */
function GuestPicker({ picked, name, onPick, onClear }: { picked: number | null; name: string | null; onPick: (g: GuestHit) => void; onClear: () => void }) {
  const { t } = useTranslation()
  const [q, setQ] = useState('')
  const term = q.trim()
  const found = useQuery({
    queryKey: ['crm', 'leads', 'guest-search', term],
    queryFn: () => get<Paginated<GuestHit>>(`guests${params({ search: term, per_page: 8 })}`),
    enabled: term.length >= 2,
    staleTime: 30_000,
  })

  if (picked) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-a-border bg-a-surface-2 px-3 py-2 text-sm text-a-text">
        <span className="min-w-0 flex-1 truncate">{name ?? t('crm.leads.contact_number', 'Contact #{{id}}', { id: picked })}</span>
        <button type="button" onClick={onClear} aria-label={t('crm.leads.contact_change', 'Choose someone else')} className="rounded-sm p-1 text-a-text-2 hover:text-a-text"><X size={15} aria-hidden /></button>
      </div>
    )
  }
  const rows = found.data?.data ?? []
  return (
    <div>
      <label className="relative block">
        <span className="sr-only">{t('crm.leads.contact_search', 'Find a contact')}</span>
        <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-a-text-2" />
        <input type="search" value={q} onChange={e => setQ(e.target.value)} autoFocus className={`${CONTROL} pl-9`}
          placeholder={t('crm.leads.contact_search_hint', 'Name, email, phone or company')} />
      </label>
      {term.length >= 2 && (
        <ul className="mt-1.5 divide-y divide-a-border overflow-hidden rounded-xl border border-a-border">
          {found.isLoading && <li className="px-3 py-2 text-sm text-a-text-2">{t('crm.common.loading', 'Loading…')}</li>}
          {!found.isLoading && rows.length === 0 && <li className="px-3 py-2 text-sm text-a-text-2">{t('crm.leads.contact_none', 'Nobody matches. Add them as a new contact.')}</li>}
          {rows.map(g => (
            <li key={g.id}>
              <button type="button" onClick={() => onPick(g)} className="flex w-full flex-col items-start px-3 py-2 text-left hover:bg-a-surface-2">
                <span className="text-sm text-a-text">{g.full_name || g.email || t('crm.common.no_name', 'No name')}</span>
                <span className="text-xs text-a-text-2">{[g.company, g.email, g.phone].filter(Boolean).join(' · ')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
