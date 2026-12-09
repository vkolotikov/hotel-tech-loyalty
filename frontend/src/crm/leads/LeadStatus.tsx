import { useTranslation } from 'react-i18next'
import { Ban, BriefcaseBusiness, ChevronDown, CircleCheckBig, Flag, XCircle } from 'lucide-react'
import { dealState, type DealRow } from '../deals/dealLogic'
import { dealStateLabel } from '../deals/dealWords'
import type { Step } from '../deals/useStep'
import { ActionMenu, type MenuItem } from '../ui/Menu'
import { RecordStatus, type RecordStep } from '../ui/RecordStatus'
import { stageColor } from './leadLogic'
import type { LeadDetail, Stage } from './leadTypes'
import { stageSteps } from './listLogic'
import { ReplyBadges } from './parts'

export function LeadStatus({ lead, stages, deal, step, onStage, stageItems, moving, onTab }: {
  lead: LeadDetail; stages: Stage[]; deal: DealRow | null; step: Step
  stageItems: (MenuItem | 'divider')[]; onStage: (stage: Stage) => void; moving: boolean; onTab: (tab: string) => void
}) {
  const { t } = useTranslation()
  const replies = <ReplyBadges status={lead.reply_status} onOpen={onTab} />

  if (deal) {
    const state = dealState(deal)
    const active = state === 'active'
    const at = step.working.findIndex(key => key === deal.fulfillment_stage)
    const steps: RecordStep[] = active ? step.working.map((key, index) => {
      const label = step.label(key)
      return { key, label, state: index === at ? 'current' : index < at ? 'done' : 'next',
        actionLabel: index === at ? t('crm.deals.step_here', '{{step}}, where the deal is', { step: label }) : t('crm.deals.step_set', 'Set the step: {{step}}', { step: label }),
        onPick: () => step.set(deal.id, key) }
    }) : []
    return <RecordStatus label={t('crm.deals.workflow', 'Deal steps')} value={active ? step.label(deal.fulfillment_stage) : dealStateLabel(t, deal)}
      icon={active ? BriefcaseBusiness : state === 'completed' ? CircleCheckBig : Ban} tone={active ? 'progress' : state === 'completed' ? 'success' : 'danger'}
      steps={steps} busy={step.busy(deal.id)}>{replies}</RecordStatus>
  }

  const { open, current } = stageSteps(lead, stages)
  const steps = open.map(({ stage, state }) => ({ key: stage.id, label: stage.name, state,
    actionLabel: state === 'current' ? t('crm.leads.stage_here', '{{stage}}, where the lead is', { stage: stage.name }) : t('crm.leads.stage_move', 'Move to {{stage}}', { stage: stage.name }),
    onPick: () => onStage(stage) }))
  const lost = current?.kind === 'lost' || lead.status === 'Lost'
  const name = current?.name || lead.status || t('crm.contacts.not_set', 'Not set')
  const change = t('crm.leads.change_stage', 'Change the stage')
  return <RecordStatus label={t('crm.leads.nav_stage', 'Stage')} value={stageItems.length ? <ActionMenu
    label={`${change} · ${name}`} title={change} items={stageItems} align="left"
    className="inline-flex min-h-7 max-w-full items-center gap-1 rounded-md text-left font-semibold hover:text-a-accent-text focus-visible:outline-2 focus-visible:outline-a-accent"
    button={<>{name}<ChevronDown size={13} aria-hidden className="shrink-0 text-a-text-2" /></>} /> : name}
    icon={lost ? XCircle : Flag} tone={lost ? 'danger' : 'progress'} color={stageColor(current?.color)}
    steps={steps} busy={moving}>{replies}</RecordStatus>
}
