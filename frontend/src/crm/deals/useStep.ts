import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { send } from '../lib/api'
import { errorText } from '../lib/errors'
import { useToast } from '../ui/Toast'
import { workflowOf } from './dealLogic'
import { useCrmSettings, useLeadChanged } from '../leads/leadData'
import { fulfilmentLabel } from './dealWords'

/**
 * Change a deal's fulfilment step (`PATCH deals/{id}/stage`): a working step, completed, cancelled (with the person's
 * reason, written on the lead's timeline by the server) or, from either, a working step again.
 */
export function useStep() {
  const { t } = useTranslation()
  const toast = useToast()
  const changed = useLeadChanged()
  const settings = useCrmSettings()
  const workflow = workflowOf(settings.data?.deal_steps)
  const label = (key?: string | null) => fulfilmentLabel(t, key, workflow)
  const stage = useMutation({
    mutationFn: ({ id, next, note }: { id: number; next: string; note?: string; done?: () => void }) => send('patch', `deals/${id}/stage`, note ? { stage: next, note } : { stage: next }),
    onSuccess: (_r, { next, done }) => {
      changed()
      done?.()
      toast(next === 'cancelled' ? t('crm.deals.cancelled_toast', 'Deal cancelled') : next === 'completed' ? t('crm.deals.completed_toast', 'Deal completed')
        : t('crm.deals.deal_moved', 'Now: {{step}}', { step: label(next) }))
    },
    onError: e => toast(errorText(t, e), 'danger'),
  })
  return {
    working: workflow.map(s => s.key), label,
    set: (id: number, next: string, note?: string, done?: () => void) => stage.mutate({ id, next, note, done }),
    busy: (id: number) => stage.isPending && stage.variables?.id === id,
  }
}

export type Step = ReturnType<typeof useStep>
