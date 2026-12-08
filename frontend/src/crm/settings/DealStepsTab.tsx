import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowDown, ArrowUp, CheckCircle2, ListOrdered, Pencil, Plus, Trash2 } from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { useCrmSettings } from '../leads/leadData'
import { workflowOf, type StepDefinition } from '../deals/dealLogic'
import { fulfilmentLabel } from '../deals/dealWords'
import { failureOf, send } from '../lib/api'
import { errorText } from '../lib/errors'
import { Card } from '../ui/Card'
import { QueryState } from '../ui/QueryState'
import { TextInput } from '../ui/inputs'
import { useToast } from '../ui/Toast'
import { moveItem } from './lists'
import { IconButton, Problem, SaveBar } from './parts'
import { useUnsaved } from './unsaved'

export function DealStepsTab({ canManage }: { canManage: boolean }) {
  const { t } = useTranslation()
  const settings = useCrmSettings()
  const qc = useQueryClient()
  const toast = useToast()
  const [draft, setDraft] = useState<{ previous: StepDefinition[]; steps: StepDefinition[] } | null>(null)
  const saved = workflowOf(settings.data?.deal_steps)
  const steps = draft?.steps ?? saved
  const change = (next: StepDefinition[]) => setDraft({ previous: draft?.previous ?? saved, steps: next })
  const name = (s: StepDefinition) => s.label ?? fulfilmentLabel(t, s.key)
  useUnsaved('deal-steps', !!draft)
  const save = useMutation({
    mutationFn: () => send<StepDefinition[]>('put', 'crm-settings/deal_steps', draft),
    onSuccess: value => {
      qc.setQueryData(['crm', 'leads', 'settings'], (old: Record<string, unknown> | undefined) => ({ ...old, deal_steps: value }))
      setDraft(null)
      toast(t('crm.common.saved', 'Saved'))
    },
    onError: () => { void settings.refetch() },
  })
  const failure = failureOf(save.error)
  return <QueryState loading={settings.isLoading} error={settings.error} onRetry={() => { void settings.refetch() }}>
    <Card title={t('crm.deals.workflow', 'Deal steps')} icon={ListOrdered} padded={false}
      action={canManage && !draft && <Button size="sm" variant="secondary" onClick={() => { save.reset(); change(saved) }}>
        <Pencil size={14} />{t('crm.common.edit', 'Edit')}
      </Button>}>
      <ol className="divide-y divide-a-border">
        {steps.map((s, i) => <li key={s.key} className="flex items-center gap-2 px-4 py-2">
          <span className="w-6 shrink-0 text-center text-xs tabular-nums text-a-text-2">{i + 1}</span>
          {draft ? <>
            <TextInput className="min-w-0 flex-1" aria-label={t('crm.deals.step_name', 'Step name')} value={s.label ?? fulfilmentLabel(t, s.key)}
              disabled={save.isPending} maxLength={120} aria-invalid={!name(s).trim()} onChange={e => change(steps.map(v => v.key === s.key ? { ...v, label: e.target.value } : v))} />
            <IconButton icon={ArrowUp} label={t('crm.settings.fields.up', 'Move {{name}} up', { name: name(s) })} disabled={i === 0 || save.isPending} onClick={() => change(moveItem(steps, i, -1))} />
            <IconButton icon={ArrowDown} label={t('crm.settings.fields.down', 'Move {{name}} down', { name: name(s) })} disabled={i === steps.length - 1 || save.isPending} onClick={() => change(moveItem(steps, i, 1))} />
            <IconButton danger icon={Trash2} label={t('crm.settings.fields.delete', 'Delete {{name}}', { name: name(s) })} disabled={steps.length === 1 || save.isPending} onClick={() => change(steps.filter(v => v.key !== s.key))} />
          </> : <span className="py-2 text-sm font-medium text-a-text">{name(s)}</span>}
        </li>)}
      </ol>
      <div className="flex items-center gap-3 border-t border-a-border px-5 py-3 text-sm text-a-st-confirmed"><CheckCircle2 size={16} />{fulfilmentLabel(t, 'completed')}</div>
      {draft && <div className="space-y-3 border-t border-a-border p-3">
        <Button size="sm" variant="secondary" disabled={steps.length >= 40 || save.isPending} onClick={() => change([...steps, { key: `step_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`, label: '' }])}>
          <Plus size={14} />{t('crm.deals.add_step', 'Add a step')}
        </Button>
        {save.isError && <Problem>{failure.status === 409 ? t('crm.deals.steps_changed', 'The steps changed. Discard your edits to load them again.')
          : failure.fields?.in_use ? t('crm.deals.step_in_use', 'Move the deals using this step before removing it.') : errorText(t, save.error)}</Problem>}
        <SaveBar dirty valid={steps.every(s => name(s).trim())} busy={save.isPending} onSave={() => save.mutate()} onDiscard={() => { save.reset(); setDraft(null) }} />
      </div>}
    </Card>
  </QueryState>
}
