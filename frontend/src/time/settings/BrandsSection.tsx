import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Layers, PackageOpen, Users } from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { useBoot } from '../TimeProvider'
import { timeApi } from '../lib/api'
import { errorText } from '../lib/errors'
import type { BrandSetup, BrandsAnswer } from '../lib/types'
import { BrandMark } from '../shell/BrandSwitcher'
import { Card } from '../ui/Card'
import { Confirm } from '../ui/Confirm'
import { QueryState } from '../ui/QueryState'
import { Tabs } from '../ui/Tabs'
import { Select } from '../ui/inputs'
import { useToast } from '../ui/Toast'
import { adoptTarget } from './settingsLogic'

const KEY = ['time', 'brands'] as const

/**
 * Brands in the planner, a manager's (owner 2026-12-01: "some companies manage few brands and each of them have their
 * employees … selections to use same data or add new ones"): for each brand, whether it shares the organisation's
 * task types, tasks and AI notes or keeps its own (a brand that goes its own way starts from the organisation's, so
 * nothing is typed twice); and the work that has no brand — everything from before brands — which shows under every
 * brand until it is given to one. Who works for which brand is the Team page's.
 */
export function BrandsSection() {
  const { t } = useTranslation()
  const boot = useBoot()
  const toast = useToast()
  const qc = useQueryClient()
  const query = useQuery({ queryKey: KEY, queryFn: timeApi.brands, staleTime: 30_000 })
  const [target, setTarget] = useState<number | null>(null)
  const [asking, setAsking] = useState(false)
  const settle = (answer: BrandsAnswer) => {
    qc.setQueryData(KEY, answer)
    // Types, tasks, notes and the tasks themselves may all read differently now.
    void qc.invalidateQueries({ queryKey: ['time'], predicate: q => q.queryKey[1] !== 'brands' })
  }
  const setup = useMutation({
    mutationFn: ({ id, next }: { id: number; next: BrandSetup; name: string }) => timeApi.brandSetup(id, next),
    onSuccess: (answer, { next, name }) => {
      settle(answer)
      toast(next === 'own'
        ? t('time.settings.brands.now_own', '{{name}} now keeps its own set-up, starting from the organisation’s.', { name })
        : t('time.settings.brands.now_shared', '{{name}} shares the organisation’s set-up again. Its own is kept in case it returns.', { name }))
    },
    onError: error => toast(errorText(t, error), 'danger'),
  })
  const adopt = useMutation({
    mutationFn: (id: number) => timeApi.adoptUnbranded(id),
    onSuccess: (answer, id) => {
      settle(answer)
      setAsking(false)
      const name = answer.brands.find(b => b.id === id)?.name ?? ''
      toast(t('time.settings.brands.given', 'Given to {{name}}: tasks {{tasks}}, templates {{templates}}.', { name, tasks: answer.moved?.tasks ?? 0, templates: answer.moved?.templates ?? 0 }))
    },
    onError: error => { setAsking(false); toast(errorText(t, error), 'danger') },
  })

  return (
    <QueryState loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} rows={3}>
      {query.data && (() => {
        const data = query.data
        const chosen = adoptTarget(target, boot.brand_id ?? null, data.brands)
        const chosenName = data.brands.find(b => b.id === chosen)?.name ?? ''
        const loose = data.unbranded.tasks + data.unbranded.templates
        return (
          <div className="space-y-4">
            <Card title={t('time.settings.brands.title', 'Brands in the planner')} icon={Layers} tone="accent"
              description={t('time.settings.brands.line', 'A brand can share the organisation’s task types, tasks and AI notes, or keep its own. The working day, who plans and recognition are the same for every brand.')}>
              <ul data-brands="" className="space-y-2">
                {data.brands.map(b => (
                  <li key={b.id} data-brand-row={b.id} data-setup={b.setup} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-a-border px-3 py-2.5">
                    <BrandMark brand={b} />
                    <span className="min-w-0 flex-1 basis-40">
                      <span className="block truncate text-sm font-semibold text-a-text">{b.name}</span>
                      <span className="block text-xs text-a-text-2">{t('time.settings.brands.tasks', 'Tasks: {{count}}', { count: b.tasks })}</span>
                    </span>
                    <Tabs<BrandSetup> label={t('time.settings.brands.setup', 'Set-up of {{name}}', { name: b.name })} value={b.setup}
                      onChange={next => { if (next !== b.setup && !setup.isPending) setup.mutate({ id: b.id, next, name: b.name }) }}
                      items={[{ key: 'shared', label: t('time.settings.brands.shared', 'Shared') }, { key: 'own', label: t('time.settings.brands.own', 'Its own') }]} />
                  </li>
                ))}
              </ul>
              <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-a-text-2">
                <Users size={13} aria-hidden className="shrink-0" />{t('time.settings.brands.people_hint', 'Who works for which brand is set on the Team page.')}
                <Link to="/time/team" className="font-semibold text-a-accent-text hover:underline">{t('time.settings.brands.open_team', 'Open the team')}</Link>
              </p>
            </Card>

            <Card title={t('time.settings.brands.unbranded_title', 'Work without a brand')} icon={PackageOpen} tone="pending"
              description={t('time.settings.brands.unbranded_line', 'Tasks and templates made before brands, or under All brands, belong to every brand and show under each.')}
              hint={loose > 0 ? t('time.settings.brands.unbranded_count', 'Tasks: {{tasks}} · Templates: {{templates}}', data.unbranded) : undefined}>
              {loose === 0 ? (
                <p data-unbranded="0" className="text-sm text-a-text-2">{t('time.settings.brands.nothing', 'Nothing is without a brand.')}</p>
              ) : (
                <div data-unbranded={loose} className="flex flex-wrap items-center gap-2">
                  <span className="text-sm text-a-text-2">{t('time.settings.brands.give', 'Give them to')}</span>
                  <Select value={chosen ?? ''} onChange={e => setTarget(Number(e.target.value) || null)} aria-label={t('time.settings.brands.give', 'Give them to')} className="w-56!">
                    {data.brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </Select>
                  <Button variant="secondary" disabled={chosen === null} onClick={() => setAsking(true)}>{t('time.settings.brands.give_button', 'Give to this brand')}</Button>
                </div>
              )}
            </Card>

            {asking && chosen !== null && (
              <Confirm title={t('time.settings.brands.give_title', 'Give this work to {{name}}?', { name: chosenName })} confirm={t('time.settings.brands.give_button', 'Give to this brand')}
                danger={false} busy={adopt.isPending} onClose={() => setAsking(false)} onConfirm={() => adopt.mutate(chosen)}>
                <p>{t('time.settings.brands.give_body', '{{tasks}} tasks and {{templates}} templates will be {{name}}’s only and no longer show under the other brands. This is not undone with one press.', { ...data.unbranded, name: chosenName })}</p>
              </Confirm>
            )}
          </div>
        )
      })()}
    </QueryState>
  )
}
