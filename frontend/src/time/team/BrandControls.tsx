import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Layers, UserPlus } from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { useBoot } from '../TimeProvider'
import { timeApi } from '../lib/api'
import { showsSwitcher, toggledBrand } from '../lib/brand'
import { errorText } from '../lib/errors'
import { useRefresh } from '../lib/queries'
import type { OtherPerson, Person } from '../lib/types'
import { BrandMark } from '../shell/BrandSwitcher'
import { Avatar } from '../ui/Avatar'
import { Card } from '../ui/Card'
import { Group } from '../ui/Field'
import { useToast } from '../ui/Toast'

/**
 * The brands a person works for (owner 2026-12-01: "each of them have their employees"), on their profile panel: a
 * chip per brand of the organisation; none chosen is every brand. It is the planner's own list (the planner profile),
 * saved at once by the profile's writer — a brand's planner then plans only for its people. Shown to a manager of an
 * organisation with more than one brand, for a person with an account.
 */
export function BrandsField({ person }: { person: Person }) {
  const { t } = useTranslation()
  const boot = useBoot()
  const toast = useToast()
  const refresh = useRefresh()
  const brands = boot.brands ?? []
  const mine = person.profile.brands ?? []
  const save = useMutation({
    mutationFn: (next: number[]) => timeApi.updatePerson(person.user_id!, { brands: next }),
    onSuccess: () => { refresh(); toast(t('time.team.brands_saved', '{{name}}’s brands saved', { name: person.name })) },
    onError: error => toast(errorText(t, error), 'danger'),
  })
  if (!showsSwitcher(brands) || !boot.staff.can.edit_people || person.user_id === null) return null
  const chip = (on: boolean) => `inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors disabled:opacity-60 ${on ? 'border-a-accent bg-a-accent/12 font-semibold text-a-text' : 'border-a-border bg-a-surface text-a-text-2 hover:text-a-text'}`

  return (
    <Group title={t('time.team.brands', 'Brands')} tip={t('time.team.brands_hint', 'The brands whose planner this person is in. None chosen means every brand.')}>
      <div data-person-brands="" className="flex flex-wrap gap-1.5">
        <button type="button" aria-pressed={mine.length === 0} disabled={save.isPending} onClick={() => { if (mine.length > 0) save.mutate([]) }} className={chip(mine.length === 0)}>
          <Layers size={13} aria-hidden />{t('time.team.every_brand', 'Every brand')}
        </button>
        {brands.map(b => (
          <button key={b.id} type="button" data-person-brand={b.id} aria-pressed={mine.includes(b.id)} disabled={save.isPending}
            onClick={() => save.mutate(toggledBrand(mine, b.id))} className={chip(mine.includes(b.id))}>
            {b.name}
          </button>
        ))}
      </div>
    </Group>
  )
}

/**
 * With a brand chosen, the people of the organisation who are not in its planner (they work for other brands), for a
 * manager to add: the server sends them only then and only to a manager.
 */
export function OthersCard({ others }: { others: OtherPerson[] }) {
  const { t } = useTranslation()
  const boot = useBoot()
  const toast = useToast()
  const refresh = useRefresh()
  const brand = (boot.brands ?? []).find(b => b.id === boot.brand_id) ?? null
  const add = useMutation({
    mutationFn: (person: OtherPerson) => timeApi.updatePerson(person.user_id!, { brands: toggledBrand(person.brands.filter(id => id !== brand!.id), brand!.id) }),
    onSuccess: (_, person) => { refresh(); toast(t('time.team.others_added', '{{name}} added to {{brand}}', { name: person.name, brand: brand?.name ?? '' })) },
    onError: error => toast(errorText(t, error), 'danger'),
  })
  const list = others.filter(o => o.has_account && o.user_id !== null)
  if (!brand || list.length === 0) return null

  return (
    <Card title={t('time.team.others_title', 'Not in {{brand}} yet', { brand: brand.name })} icon={UserPlus} tone="neutral"
      description={t('time.team.others_line', 'People of the organisation who work for other brands. Add someone to plan their days here too.')} hint={list.length}>
      <ul data-others="" className="grid gap-2 sm:grid-cols-2">
        {list.map(person => (
          <li key={person.key} className="flex items-center gap-2.5 rounded-xl border border-a-border px-3 py-2">
            <Avatar name={person.name} size="sm" />
            <span className="min-w-0 flex-1 truncate text-sm text-a-text">{person.name}</span>
            <Button size="sm" variant="secondary" loading={add.isPending && add.variables?.key === person.key} disabled={add.isPending} onClick={() => add.mutate(person)}>
              <BrandMark brand={brand} />{t('time.team.others_add', 'Add to {{brand}}', { brand: brand.name })}
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  )
}
