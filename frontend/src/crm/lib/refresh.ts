import type { QueryClient, QueryKey } from '@tanstack/react-query'
import { send } from './api'
import { brandParam } from './brand'
import type { LeadRow, Paginated } from '../leads/leadTypes'

const isList = ([root, area, view]: QueryKey) => root === 'crm' &&
  ((area === 'leads' && ['list', 'board', 'due'].includes(String(view))) || (area === 'deals' && view === 'list'))

/** Don't hit the same brand's inbox twice for a customer with several opportunities. */
export function visibleCustomers(rows: LeadRow[]): number[] {
  const seen = new Set<string>()
  const ids = []
  for (const row of rows) {
    if (!row.guest_id || !row.id) continue
    const key = `${row.brand_id ?? row.id}/${row.guest_id}`
    if (seen.has(key)) continue
    seen.add(key)
    ids.push(row.id)
  }
  return ids
}

type Result = { status: 'updated' | 'skipped' | 'busy' | 'partial' }

/** Scope the provider check to the open lead or one page. Refresh the actual lists before and after the check. */
export async function refreshCrm(client: QueryClient, lead?: number) {
  const scope = brandParam()
  let partial = false
  let checked = 0
  const reread = async (predicate: (key: QueryKey) => boolean) => {
    try {
      await client.invalidateQueries({ predicate: q => predicate(q.queryKey) }, { throwOnError: true })
    } catch { partial = true }
  }
  if (!lead) await reread(isList)
  const rows = client.getQueriesData<Paginated<LeadRow>>({ type: 'active', predicate: q => isList(q.queryKey) })
    .flatMap(([, page]) => page?.data ?? [])
  const ids = lead ? [lead] : visibleCustomers(rows).slice(0, 25)
  async function check() {
    while (ids.length && scope === brandParam()) {
      const id = ids.shift()
      if (!id) return
      try {
        const { status } = await send<Result>('post', `crm/refresh-lead/${id}`, {})
        if (status === 'updated') checked++
        else if (status !== 'skipped') partial = true
      } catch {
        partial = true
        // Stop dispatching more reads if the server is unreachable or rate limited.
        ids.length = 0
      }
    }
  }
  await Promise.all([check(), check()])
  if (scope === brandParam()) {
    await reread(([root, area]) => root === 'crm-mail' ? area === `crm:${scope}` : root === 'crm' &&
      ['leads', 'deals', 'contacts', 'today', 'home', 'activity', 'alerts', 'inbox', 'whatsapp-history', 'whatsapp-status', 'team', 'tasks'].includes(String(area)))
  }
  return { checked, partial }
}
