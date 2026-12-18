import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuthStore } from '../stores/authStore'
import type { BillingAccount } from './subscriptionView'

const accountPath = '/v1/auth/subscription/account'

export async function updateRenewal(id: string, action: 'cancel' | 'resume') {
  const { data } = await api.post(accountPath + '/renewal', { id, action }, { timeout: 30_000 })
  if (data.id !== id || data.ending !== (action === 'cancel')) throw new Error('Unconfirmed renewal change')
}

const forbidden = (e: unknown) => (e as { response?: { status?: number } })?.response?.status === 403

export function useSubscriptionAccount(enabled: boolean, version?: string | null) {
  const { user, staff } = useAuthStore()
  const query = useQuery({
    queryKey: ['subscription-account', user?.id, staff?.role, version],
    queryFn: ({ signal }) => api.get<BillingAccount>(accountPath, { signal, timeout: 15_000 }).then(r => r.data),
    enabled,
    gcTime: 0,
    staleTime: 30_000,
    retry: (count, error) => !forbidden(error) && count === 0,
    retryDelay: 1400,
  })
  return { ...query, denied: forbidden(query.error), account: query.isError ? undefined : query.data }
}
