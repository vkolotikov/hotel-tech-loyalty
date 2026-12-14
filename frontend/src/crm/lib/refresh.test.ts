import { describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryObserver } from '@tanstack/react-query'
import type { LeadRow } from '../leads/leadTypes'
import { send } from './api'
import { refreshCrm, visibleCustomers } from './refresh'

vi.mock('./api', () => ({ send: vi.fn() }))

const row = (id: number, guest_id: number | null, brand_id = 23) => ({ id, guest_id, brand_id }) as LeadRow

describe('CRM refresh', () => {
  it('deduplicates customers within a brand, skipping rows without a contact', () => {
    expect(visibleCustomers([row(1, 2), row(2, 2), row(3, 2, 33), row(4, null)])).toEqual([1, 3])
  })

  it('limits checks to one visible page and reports unavailable providers', async () => {
    const client = new QueryClient()
    const first = { data: Array.from({ length: 30 }, (_, i) => row(1 + i, 1 + i)) }
    const observer = new QueryObserver(client, { queryKey: ['crm', 'leads', 'list'], queryFn: async () => first })
    const off = observer.subscribe(() => {})
    client.setQueryData(['crm', 'leads', 'board'], { data: [row(100, 100)] })
    vi.mocked(send).mockResolvedValue({ status: 'updated' }).mockResolvedValueOnce({ status: 'partial' })
    expect(await refreshCrm(client)).toEqual({ checked: 24, partial: true })
    expect(send).toHaveBeenCalledTimes(25)
    expect(send).not.toHaveBeenCalledWith('post', 'crm/refresh-lead/100', {})
    vi.mocked(send).mockClear()
    expect(await refreshCrm(client, 50)).toEqual({ checked: 1, partial: false })
    expect(send).toHaveBeenCalledExactlyOnceWith('post', 'crm/refresh-lead/50', {})
    off()
    client.clear()
  })
})
