import { InvoiceCard } from './InvoiceCard'
import { useTranslation } from 'react-i18next'
import { ArrowRight, Trophy } from 'lucide-react'
import { Notice } from '../../workspace/ui/Notice'
import type { Result } from '../sales/assistantData'
import { CustomFieldsCard, ContactCard, AiCard, StayCard } from './LeadSide'
import { DetailsCard, KeyFacts } from './LeadFacts'
import { useLeadFields } from './leadData'
import { activeFields, hasStay, kindOf } from './leadLogic'
import type { LeadDetail, Stage } from './leadTypes'

/** The facts, brief and details on the lead’s Overview tab. */
export function OverviewTab({ lead, stages, brief, onBrief, onEdit, onDeal }: {
  lead: LeadDetail
  stages: Stage[]
  brief?: Result
  onBrief: () => void
  onEdit: () => void
  /** To the Deal tab (a won lead). */
  onDeal: () => void
}) {
  const { t } = useTranslation()
  const fieldsQuery = useLeadFields()
  const fields = activeFields(fieldsQuery.data)
  const kind = kindOf(lead, stages)
  return (
    <div className="space-y-4">
      {kind === 'won' && (
        <Notice tone="success">
          <span className="inline-flex flex-wrap items-center gap-x-2">
            <span className="inline-flex items-center gap-1.5"><Trophy size={14} aria-hidden />{t('crm.leads.is_won_short', 'Won: a deal now.')}</span>
            <button type="button" onClick={onDeal} className="inline-flex items-center gap-1 font-medium underline">{t('crm.leads.open_deal', 'Open the deal')}<ArrowRight size={13} aria-hidden /></button>
          </span>
        </Notice>
      )}
      {kind === 'lost' && (
        <Notice tone="warning">{lead.lost_reason ? t('crm.leads.is_lost_because', 'Lost: {{reason}}', { reason: lead.lost_reason.label }) : t('crm.leads.is_lost', 'Lost.')}</Notice>
      )}
      <section aria-label={t('crm.leads.overview', 'Overview')} className="space-y-4 rounded-2xl border border-a-border bg-a-surface p-4 shadow-a-sm">
        <KeyFacts lead={lead} onEdit={onEdit} />
      </section>
      <InvoiceCard lead={lead} />
      <AiCard lead={lead} brief={brief} onOpen={onBrief} />
      <div className="@container">
        <div className="grid items-start gap-4 @2xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="grid min-w-0 gap-4">
            <ContactCard lead={lead} />
            {fields.length > 0 && <CustomFieldsCard lead={lead} fields={fields} />}
            {hasStay(lead) && <StayCard lead={lead} />}
          </div>
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <DetailsCard lead={lead} onEdit={onEdit} />
          </div>
        </div>
      </div>
    </div>
  )
}
