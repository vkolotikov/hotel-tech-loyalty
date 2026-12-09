import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Check, ListChecks, X } from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { failureOf, send } from '../lib/api'
import { errorText } from '../lib/errors'
import { useLeadChanged } from '../leads/leadData'
import { Select } from '../ui/inputs'
import { useToast } from '../ui/Toast'
import type { Step } from './useStep'

export function DealBulkActions({ selected, owners, step, allowStep, onClear, onBusy }: {
  selected: ReadonlySet<number>
  owners: string[]
  step: Step
  allowStep: boolean
  onClear: () => void
  onBusy: (busy: boolean) => void
}) {
  const { t } = useTranslation()
  const changed = useLeadChanged()
  const toast = useToast()
  const [choice, setChoice] = useState('')
  const run = useMutation({
    mutationFn: () => {
      const owner = choice.startsWith('owner:')
      return send<{ updated: number }>('patch', 'deals/bulk', {
        ids: [...selected], action: owner ? 'owner' : 'step', value: choice.slice(choice.indexOf(':') + 1) || null,
      })
    },
    onMutate: () => onBusy(true),
    onSuccess: result => {
      changed()
      onClear()
      toast(t('crm.deals.bulk_updated', { count: result.updated }))
    },
    onError: error => {
      if (failureOf(error).code === 'selection_changed') {
        changed()
        onClear()
        toast(t('crm.deals.selection_changed'), 'danger')
      } else toast(errorText(t, error), 'danger')
    },
    onSettled: () => onBusy(false),
  })
  const label = t('crm.deals.bulk_actions')
  return (
    <form aria-label={label} onSubmit={e => { e.preventDefault(); if (choice && !run.isPending) run.mutate() }}
      className="flex flex-wrap items-center gap-2 rounded-t-2xl border-b border-a-border bg-a-accent/10 px-4 py-2.5">
      <span aria-live="polite" className="mr-1 inline-flex items-center gap-2 text-sm font-semibold text-a-text"><ListChecks size={17} aria-hidden />
        {t('crm.leads.bulk_selected', '{{count}} chosen', { count: selected.size })}
      </span>
      <Select aria-label={label} value={choice} disabled={run.isPending} onChange={event => setChoice(event.target.value)} className="min-w-0 max-w-60">
        <option value="" disabled>{label}</option>
        {allowStep && <optgroup label={t('crm.deals.col_step', 'Step')}>
          {step.working.map(key => <option key={key} value={'step:' + key}>{step.label(key)}</option>)}
          <option value="step:completed">{t('crm.deals.complete', 'Mark completed')}</option>
        </optgroup>}
        <optgroup label={t('crm.leads.bulk_owner', 'Give to')}>
          {owners.map(owner => <option key={owner} value={'owner:' + owner}>{owner}</option>)}
          <option value="owner:">{t('crm.deals.owner_none', 'Nobody yet')}</option>
        </optgroup>
      </Select>
      <Button type="submit" size="sm" disabled={!choice || run.isPending}><Check size={15} aria-hidden />{t('crm.deals.bulk_apply')}</Button>
      <button type="button" onClick={onClear} disabled={run.isPending} aria-label={t('crm.leads.bulk_clear', 'Clear the choice')}
        title={t('crm.leads.bulk_clear', 'Clear the choice')} className="ml-auto grid h-9 w-9 place-items-center rounded-lg text-a-text-2 hover:bg-a-surface"><X size={16} aria-hidden /></button>
    </form>
  )
}
