import { InvoiceLine } from '../leads/InvoiceCard'
import { useTranslation } from 'react-i18next'
import { ArrowRight, Ban, Check, ChevronDown, RotateCcw } from 'lucide-react'
import { ActionMenu, type MenuItem } from '../ui/Menu'
import { Pill } from '../ui/Pill'
import { TONE_CHIP } from '../ui/tones'
import { dealActions, dealState, fulfilmentProgress, type DealRow } from './dealLogic'
import { dealStateLabel, fulfilmentTone, paymentLabel, paymentTone } from './dealWords'
import type { Step } from './useStep'

/**
 * A deal's step in one compact control (round 5, owner 2026-11-12: "takes much less room"): its step as a pill that
 * opens the steps — "Move on to …" first, then every step, the current one ticked, then "Cancel the deal" — over a slim
 * bar of how far it is. A cancelled deal's pill offers the working steps to open it again (owner 2026-12-06); a lead
 * marked lost after its win is the lead's to change, so its pill is only a word.
 */
export function DealStep({ deal, name, step, wide = false, onCancel }: { deal: DealRow; name: string; step: Step; wide?: boolean; onCancel?: () => void }) {
  const { t } = useTranslation()
  const state = dealState(deal)
  const can = dealActions(deal, step.working)
  const current = deal.fulfillment_stage
  const progress = fulfilmentProgress(current, step.working)
  const label = deal.status === 'Lost' ? dealStateLabel(t, deal) : step.label(current)
  const tone = state === 'cancelled' ? 'danger' : fulfilmentTone(current)
  const chip = `inline-flex max-w-full items-center gap-1 rounded-full py-0.5 pl-2 pr-1.5 text-xs font-medium focus-visible:outline-2 focus-visible:outline-a-accent disabled:opacity-50 ${TONE_CHIP[tone]}`

  if (!can.steps) {
    return <div className={`min-w-0 ${wide ? 'w-full' : 'w-36 max-w-full'}`}><Pill tone="danger">{label}</Pill></div>
  }
  const items: (MenuItem | 'divider' | { heading: string })[] = state === 'cancelled'
    ? [
        { heading: t('crm.deals.reopen_at', 'Open it again at') },
        ...step.working.map(s => ({ key: s, label: step.label(s), icon: RotateCcw, onSelect: () => step.set(deal.id, s) })),
      ]
    : [
        ...(can.next ? [{ key: 'next', label: t('crm.deals.step_next', 'Move on to {{step}}', { step: step.label(can.next) }), icon: ArrowRight, onSelect: () => step.set(deal.id, can.next as string) }, 'divider' as const] : []),
        ...[...step.working, 'completed'].map(s => ({ key: s, label: step.label(s), checked: s === current, onSelect: () => { if (s !== current) step.set(deal.id, s) } })),
        ...(can.cancel && onCancel ? ['divider' as const, { key: 'cancel', label: t('crm.deals.cancel', 'Cancel the deal'), icon: Ban, danger: true, onSelect: onCancel }] : []),
      ]
  return (
    <div className={`min-w-0 ${wide ? 'w-full' : 'w-36 max-w-full'}`}>
      <ActionMenu label={t('crm.deals.step_named', 'The step of {{name}}: {{step}}', { name, step: label })} items={items} align="left" className={chip}
        button={<>{state === 'completed' && <Check size={12} aria-hidden />}{state === 'cancelled' && <Ban size={12} aria-hidden />}<span className="truncate">{label}</span><ChevronDown size={12} aria-hidden className="shrink-0" /></>} />
      {state !== 'cancelled' && (
        <span role="img" aria-label={t('crm.deals.progress', '{{done}} of {{total}} steps done', { done: progress.done, total: progress.total })}
          className={`mt-1.5 block h-1 overflow-hidden rounded-full bg-a-surface-2 ${step.busy(deal.id) ? 'animate-pulse' : ''}`}>
          <span className={`block h-full rounded-full ${progress.done >= progress.total ? 'bg-a-st-confirmed' : 'bg-a-accent'}`} style={{ width: `${Math.round(progress.done / progress.total * 100)}%` }} />
        </span>
      )}
    </div>
  )
}

/** A deal's payment as a pill; a press opens the payment. */
export function PayPill({ deal, name, onPay }: { deal: DealRow; name: string; onPay: () => void }) {
  const { t } = useTranslation()
  if (deal.builder_paid_at) return <Pill tone={paymentTone(deal.payment_status)}>Builder · {paymentLabel(t, deal.payment_status)}</Pill>
  if (deal.qbo_invoice) return <InvoiceLine lead={deal} />
  return (
    <button type="button" onClick={onPay} className="inline-flex min-h-8 items-center gap-1 rounded-full focus-visible:outline-2 focus-visible:outline-a-accent"
      aria-label={t('crm.deals.pay_change', 'Change the payment for {{name}}', { name })} title={t('crm.deals.pay_change', 'Change the payment for {{name}}', { name })}>
      <Pill tone={paymentTone(deal.payment_status)}>{paymentLabel(t, deal.payment_status)}</Pill>
      <ChevronDown size={13} aria-hidden className="text-a-text-2" />
    </button>
  )
}
