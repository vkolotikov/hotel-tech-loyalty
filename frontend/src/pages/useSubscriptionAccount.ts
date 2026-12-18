import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuthStore } from '../stores/authStore'
import type { BillingAccount } from './subscriptionView'

const forbidden = (e: unknown) => (e as { response?: { status?: number } })?.response?.status === 403

export function useSubscriptionAccount(enabled: boolean, version?: string | null) {
  const { user, staff } = useAuthStore()
  const query = useQuery({
    queryKey: ['subscription-account', user?.id, staff?.role, version],
    queryFn: ({ signal }) => api.get<BillingAccount>('/v1/auth/subscription/account', { signal, timeout: 15_000 }).then(r => r.data),
    enabled,
    gcTime: 0,
    staleTime: 30_000,
    retry: (count, error) => !forbidden(error) && count === 0,
    retryDelay: 1400,
  })
  return { ...query, denied: forbidden(query.error), account: query.isError ? undefined : query.data }
}
