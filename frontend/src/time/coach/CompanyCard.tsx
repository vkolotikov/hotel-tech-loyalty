import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Bot, Brain, Building2, Megaphone, MessagesSquare, Save, Share2, Users, type LucideIcon } from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { Notice } from '../../workspace/ui/Notice'
import { timeApi } from '../lib/api'
import { errorText } from '../lib/errors'
import { plannerApi } from '../lib/tasks'
import type { CompanyField, CompanyProfile } from '../lib/types'
import { Card } from '../ui/Card'
import { TipField } from '../ui/Field'
import { IconButton } from '../ui/IconButton'
import { Pill } from '../ui/Pill'
import { QueryState } from '../ui/QueryState'
import { TextArea, TextInput } from '../ui/inputs'
import { useToast } from '../ui/Toast'
import { COMPANY_MAX, COMPANY_SHORT, companyChanges, companyProblem, companyReadable, companyValues, sameUse, toggledUse } from './coachLogic'

const LABELS: Record<string, string> = {
  name: 'Name', website: 'Website', overview: 'What the business does', offerings: 'Products and services', audiences: 'Customers',
  markets: 'Markets and locations', terms: 'Terms and deadlines', usp: 'What sets it apart', values: 'Values',
}
const HINTS: Record<string, string> = {
  overview: 'In two or three sentences: what you do, for whom, how big the team is.',
  offerings: 'What you sell or deliver, one per line.',
  audiences: 'Who buys from you and what they expect.',
  markets: 'The countries, cities or sites you serve.',
  terms: 'Opening hours, delivery times, payment and cancellation terms: whatever sets a deadline.',
  usp: 'Why customers choose you over others.',
  values: 'What the team stands for in its work.',
}
const TOOLS: Record<string, { icon: LucideIcon; name: string }> = {
  crm: { icon: Users, name: 'CRM' }, chatbot: { icon: MessagesSquare, name: 'AI chatbot' }, content: { icon: Megaphone, name: 'Content' },
}

const companyKey = ['time', 'company'] as const

/**
 * The company profile on Teach the AI (owner 2026-12-01: "we fill all data once and then can use between tools, we can
 * make some selections to use same data or add new ones"). It is the brand's one profile, shared with the CRM, the AI
 * chatbot and Content: what stands in it was typed in any of them (or is what Content knows, or the brand's own name),
 * and what a manager types here is theirs too. Beside each field a manager chooses whether the planner's AI reads it.
 * It saves on its own (the shared profile's writer, only the fields changed), apart from the planner's notes below.
 */
export function CompanyCard() {
  const query = useQuery({ queryKey: companyKey, queryFn: timeApi.company, staleTime: 60_000 })
  return (
    <QueryState loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} rows={3}>
      {query.data && <CompanyForm key={`${query.data.brand?.id ?? 0}:${query.data.revision}:${query.data.use.join()}`} data={query.data} />}
    </QueryState>
  )
}

function CompanyForm({ data }: { data: CompanyProfile }) {
  const { t } = useTranslation()
  const toast = useToast()
  const qc = useQueryClient()
  const [values, setValues] = useState<Record<string, string>>(() => companyValues(data.fields))
  const [use, setUse] = useState<string[]>(data.use)
  const [checked, setChecked] = useState(false)
  const order = data.fields.map(f => f.key)
  const changes = companyChanges(data.fields, values)
  const dirty = Object.keys(changes).length > 0 || !sameUse(use, data.use)
  const problem = checked ? companyProblem(values) : null

  const save = useMutation({
    mutationFn: async () => {
      let profile = data
      if (Object.keys(changes).length > 0) profile = await timeApi.saveCompany(data.revision, changes)
      if (!sameUse(use, data.use)) await plannerApi.saveSetting('planner_ai_company', { use })
      return { ...profile, use }
    },
    onSuccess: profile => {
      qc.setQueryData(companyKey, profile)
      void qc.invalidateQueries({ queryKey: ['time', 'coach'] })
      toast(t('time.coach.company.saved', 'Company profile saved, for every tool.'))
    },
    // Changed elsewhere meanwhile: it is read again, and the form starts from what stands there now.
    onError: error => { void qc.invalidateQueries({ queryKey: companyKey }); toast(errorText(t, error), 'danger') },
  })
  const submit = () => {
    setChecked(true)
    if (!companyProblem(values)) save.mutate()
  }

  if (!data.brand) return null
  const label = (key: string) => t(`time.coach.company.field.${key}`, LABELS[key] ?? key)
  const tags = (field: CompanyField) => (
    <span className="flex min-w-0 items-center gap-1.5">
      {field.public && <Pill tone="pending" title={t('time.coach.company.public_hint', 'Your AI chatbot may tell customers what stands here.')}>{t('time.coach.company.public', 'Customers are told this')}</Pill>}
      {(field.from === 'content' || field.from === 'brand') && (values[field.key] ?? '') === field.value && (
        <Pill title={t('time.coach.company.from_hint', 'Filled in from elsewhere. Type over it to make it the shared profile’s own.')}>
          {field.from === 'content' ? t('time.coach.company.from.content', 'From Content') : t('time.coach.company.from.brand', 'From the brand')}
        </Pill>
      )}
    </span>
  )

  return (
    <Card title={t('time.coach.company.title', 'Company profile')} icon={Building2} tone="accent"
      description={t('time.coach.company.line', 'Describe the business once. Every HexaTech tool you use reads this same profile, so a change here is a change there too.')}
      hint={t('time.coach.company.brand', 'Brand: {{name}}', { name: data.brand.name })}
      action={<Button size="sm" onClick={submit} loading={save.isPending} disabled={!dirty}><Save size={14} aria-hidden />{t('time.coach.company.save', 'Save the profile')}</Button>}>
      <div data-company="" className="space-y-4">
        <p data-company-tools="" className="flex flex-wrap items-center gap-1.5 text-xs text-a-text-2">
          <Share2 size={13} aria-hidden className="shrink-0" />
          {data.tools.length > 0 ? (
            <>
              <span>{t('time.coach.company.shared_with', 'Shared with')}</span>
              {data.tools.map(tool => {
                const Icon = TOOLS[tool]?.icon ?? Bot
                return <Pill key={tool} tone="accent"><Icon size={11} aria-hidden />{t(`time.coach.company.tool.${tool}`, TOOLS[tool]?.name ?? tool)}</Pill>
              })}
            </>
          ) : <span>{t('time.coach.company.only_here', 'Only the planner uses it so far')}</span>}
        </p>
        {problem && (
          <Notice tone="warning">{problem === 'website'
            ? t('time.coach.company.website_problem', 'A website starts with http:// or https://.')
            : t('time.coach.problem_text', 'Keep each of these texts to {{max}} characters.', { max: COMPANY_MAX })}</Notice>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          {data.fields.filter(f => COMPANY_SHORT.includes(f.key)).map(field => (
            <TipField key={field.key} label={label(field.key)} fact={tags(field)}>
              {id => <TextInput id={id} value={values[field.key] ?? ''} maxLength={field.key === 'website' ? 2000 : 200} inputMode={field.key === 'website' ? 'url' : undefined}
                onChange={e => setValues(v => ({ ...v, [field.key]: e.target.value }))} />}
            </TipField>
          ))}
        </div>

        {data.fields.filter(f => !COMPANY_SHORT.includes(f.key)).map(field => {
          const on = use.includes(field.key)
          const word = on ? t('time.coach.company.use', 'The planner’s AI reads this') : t('time.coach.company.use_off', 'The planner’s AI does not read this')
          return (
            <div key={field.key} data-company-field={field.key} data-use={on ? '' : undefined} className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <TipField label={label(field.key)} tip={t(`time.coach.company.hint.${field.key}`, HINTS[field.key] ?? '')} fact={tags(field)}>
                  {id => <TextArea id={id} rows={field.key === 'overview' || field.key === 'offerings' ? 3 : 2} value={values[field.key] ?? ''} maxLength={COMPANY_MAX}
                    onChange={e => setValues(v => ({ ...v, [field.key]: e.target.value }))}
                    placeholder={field.key === 'overview' ? t('time.coach.company.placeholder.overview', 'A family bakery with two shops and a team of nine; we bake at night and deliver to cafés before 7…') : undefined} />}
                </TipField>
              </div>
              {companyReadable(field.key) && (
                <IconButton icon={Brain} label={word} pressed={on} tone="ai" className="mt-5" data-company-use={field.key}
                  onClick={() => setUse(list => toggledUse(list, field.key, order))} />
              )}
            </div>
          )
        })}
      </div>
    </Card>
  )
}
