import { lazy, Suspense, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { isDay } from '../time/lib/dates'
import { ChunkErrorBoundary } from '../components/ChunkErrorBoundary'
import { useBoot } from './CrmProvider'
import { useRecords } from './lib/useRecords'
import type { LeadDraft } from './leads/leadLogic'

const LeadForm = lazy(() => import('./leads/LeadForm').then(m => ({ default: m.LeadForm })))
const WhatsAppCaptureDialog = lazy(() => import('./whatsapp/WhatsAppHistory').then(m => ({ default: m.WhatsAppCaptureDialog })))
const MailboxCaptureDialog = lazy(() => import('./leads/MailboxCaptureDialog').then(m => ({ default: m.MailboxCaptureDialog })))
const CaptureDialog = lazy(() => import('./leads/CaptureDialog').then(m => ({ default: m.CaptureDialog })))
const NewContactPanel = lazy(() => import('./contacts/NewContactPanel').then(m => ({ default: m.NewContactPanel })))
const CompanyFormPanel = lazy(() => import('./contacts/CompanyForm').then(m => ({ default: m.CompanyFormPanel })))
const TaskForm = lazy(() => import('./tasks/TaskForm').then(m => ({ default: m.TaskForm })))

/**
 * Round 5 (owner 2026-11-12, "popups … nice flow"): something new is made in a panel over the page it was asked for on
 * (`?create=…`, from the header's New menu or a page's own button), and what was made opens in its record panel. A lead
 * from a message is read by the AI first (every staff member, `ai_capture`), then checked in the lead form.
 */
export function CreateHost() {
  const records = useRecords()
  const boot = useBoot()
  const kind = records.creating
  if (!kind) return null
  return <CreatePanel key={`${kind}-${boot.brand_id ?? 'all'}`} />
}

function CreatePanel() {
  const records = useRecords()
  const [search] = useSearchParams()
  const taskDay = search.get('task_day')
  const boot = useBoot()
  const kind = records.creating
  const [captured, setCaptured] = useState<LeadDraft | null>(null)
  const close = () => { setCaptured(null); records.create(null) }
  const fromMessage = kind === 'capture' || kind === 'deal_capture'
  const fromMail = kind === 'mail_capture' || kind === 'deal_mail_capture'
  const fromWhatsApp = kind === 'whatsapp_capture' && !!boot.features.whatsapp_brand_id
  const asDeal = kind === 'deal' || kind === 'deal_capture' || kind === 'deal_mail_capture'

  let body = null
  if (fromWhatsApp && !captured) {
    body = <WhatsAppCaptureDialog onClose={close} onRead={setCaptured} />
  } else if (fromMail && boot.features.ai_capture && !captured) {
    body = <MailboxCaptureDialog deal={asDeal} onClose={close} onRead={setCaptured} />
  } else if (fromMessage && boot.features.ai_capture && !captured) {
    body = <CaptureDialog deal={asDeal} onClose={close} onRead={setCaptured} />
  } else if (kind === 'lead' || kind === 'deal' || fromMessage || fromMail || fromWhatsApp) {
    body = <LeadForm deal={asDeal} initial={captured} presetGuest={records.presetGuest} onClose={close} />
  } else if (kind === 'contact') {
    body = <NewContactPanel onClose={close} onCreated={guest => records.open('contact', guest.id)} />
  } else if (kind === 'company') {
    body = <CompanyFormPanel onClose={close} onSaved={company => records.open('company', company.id)} />
  } else if (kind === 'task') {
    body = <TaskForm task={null} initialDate={isDay(taskDay) ? taskDay : undefined} onClose={close} />
  }
  return (
    <ChunkErrorBoundary>
      <Suspense fallback={null}>{body}</Suspense>
    </ChunkErrorBoundary>
  )
}
