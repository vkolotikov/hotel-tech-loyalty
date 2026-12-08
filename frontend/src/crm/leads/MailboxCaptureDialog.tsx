import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Mail, Search, Sparkles } from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { Dialog } from '../../workspace/ui/Dialog'
import { Field } from '../../workspace/ui/Field'
import { Notice } from '../../workspace/ui/Notice'
import { useBoot } from '../CrmProvider'
import { send } from '../lib/api'
import { errorText } from '../lib/errors'
import { dateTime } from '../lib/format'
import { Select, TextInput } from '../ui/inputs'
import { useLeadSettings } from './leadData'
import type { LeadDraft } from './leadLogic'
import type { CaptureAnswer, MailboxThread } from './leadTypes'
import { draftFromCapture } from './listLogic'

const problems: Record<string, string> = {
  mail_not_connected: 'crm.mail.capture.not_connected', mail_setup_required: 'crm.mail.capture.setup',
  crm_contact_review_required: 'crm.mail.capture.ambiguous', mail_own_address: 'crm.mail.capture.own',
  mail_thread_changed: 'crm.mail.capture.changed', mail_empty_thread: 'crm.mail.capture.empty_thread',
  mail_choose_brand: 'crm.mail.capture.choose_brand', mail_unavailable: 'crm.mail.capture.unavailable',
}
type Lookup = { code: string } | { threads: MailboxThread[] } | CaptureAnswer

export function MailboxCaptureDialog({ deal = false, customer, recordBrand, onClose, onRead }: {
  deal?: boolean; customer?: string; recordBrand?: number | null; onClose: () => void; onRead: (draft: LeadDraft) => void
}) {
  const { t, i18n } = useTranslation()
  const boot = useBoot()
  const settings = useLeadSettings()
  const brands = boot.brands ?? []
  const initialBrand = recordBrand ?? boot.brand_id ?? (brands.length === 1 ? brands[0].id : null)
  const [brand, setBrand] = useState(initialBrand)
  const [address, setAddress] = useState(customer ?? '')
  const [threads, setThreads] = useState<MailboxThread[] | null>(null)
  const [chosen, setChosen] = useState('')
  const [code, setCode] = useState('')
  const email = address.trim()
  const reset = () => { setThreads(null); setChosen(''); setCode(''); lookup.reset() }
  const lookup = useMutation({
    mutationFn: (thread: string | null) => send<Lookup>('post', 'crm-ai/capture-mailbox', {
      email, kind: deal ? 'deal' : 'lead', language: i18n.language.split('-')[0], thread,
    }, brand ?? undefined),
    onSuccess: result => {
      if ('code' in result) {
        setCode(result.code)
        if (result.code === 'mail_thread_changed') { setThreads(null); setChosen('') }
      } else if ('threads' in result) {
        setThreads(result.threads)
        setChosen(result.threads.length === 1 ? result.threads[0].key : '')
      } else {
        const draft = draftFromCapture(result, { owner: boot.staff.name, types: settings.types, sources: settings.sources,
          priorities: settings.priorities, hotel: boot.organization.industry === 'hotel' })
        if (draft) onRead(draft)
        else setCode('mail_empty_thread')
      }
    },
  })
  const choosing = Boolean(threads?.length)
  const busy = lookup.isPending
  const canSearch = Boolean(brand) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  const title = customer ? t('crm.mail.capture.record') : deal ? t('crm.mail.capture.deal') : t('crm.mail.capture.lead')
  const brandName = brands.find(b => b.id === brand)?.name
  return (
    <Dialog title={title} onClose={onClose} busy={busy}>
      <form className="space-y-4" onSubmit={event => {
        event.preventDefault()
        if (!canSearch || busy || (choosing && !chosen)) return
        setCode(''); lookup.mutate(choosing ? chosen : null)
      }}>
        {!initialBrand ? <Field label={t('crm.mail.capture.mailbox')}>
          <Select value={brand ?? ''} disabled={busy} onChange={e => { setBrand(Number(e.target.value) || null); reset() }}>
            <option value="">{t('crm.mail.capture.choose_brand')}</option>
            {brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </Select>
        </Field> : brandName && <p className="flex items-center gap-2 text-sm text-a-text-2">
          <Mail size={15} aria-hidden />{t('crm.mail.capture.in_brand', { brand: brandName })}
        </p>}
        <Field label={t('crm.mail.capture.address')}>
          <TextInput type="email" autoComplete="off" autoFocus={!customer} maxLength={150} value={address} readOnly={Boolean(customer)} disabled={busy}
            placeholder="customer@example.com" onChange={e => { setAddress(e.target.value); reset() }} />
        </Field>
        {lookup.isError && <Notice tone="danger">{errorText(t, lookup.error)}</Notice>}
        {code && <Notice tone="warning">{t(problems[code] ?? 'crm.mail.capture.unavailable')}
          {(code === 'mail_not_connected' || code === 'mail_setup_required') && <Link className="ml-1 underline" to="/crm/integrations?tab=mailbox" onClick={onClose}>{t('crm.mail.capture.settings')}</Link>}
        </Notice>}
        {threads?.length === 0 && <p role="status" className="text-sm text-a-text-2">{t('crm.mail.capture.no_results', { email })}</p>}
        {choosing && <fieldset className="space-y-2"><legend className="mb-1 text-sm font-semibold text-a-text">{t('crm.mail.capture.conversations')}</legend>
          <div className="max-h-64 space-y-1.5 overflow-y-auto">{threads?.map(row => <label key={row.key}
            className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${chosen === row.key ? 'border-a-accent bg-a-surface-2' : 'border-a-border hover:bg-a-surface-2'}`}>
            <input type="radio" name="mail-thread" checked={chosen === row.key} value={row.key} disabled={busy} onChange={() => { setChosen(row.key); setCode('') }} className="mt-1 accent-a-accent" />
            <span className="min-w-0"><span className="block break-words text-sm font-medium text-a-text">{row.subject || t('crm.mail.capture.no_subject')}</span>
              <span className="block text-xs text-a-text-2">{t('crm.mail.capture.messages', { count: row.count })}{row.latest && <> · {dateTime(row.latest, i18n.language, boot.venue.timezone)}</>}</span>
            </span>
          </label>)}</div>
        </fieldset>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>{t('crm.common.cancel')}</Button>
          <Button type="submit" disabled={!canSearch || (choosing && !chosen)} loading={busy}>
            {choosing ? <Sparkles size={15} aria-hidden /> : <Search size={15} aria-hidden />}
            {choosing ? t('crm.mail.capture.summarize') : t('crm.mail.capture.search')}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
