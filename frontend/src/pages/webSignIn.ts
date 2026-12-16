import { safeRedirect } from '../appointments/lib/landing'

export const providers = ['google', 'apple', 'microsoft'] as const
export type Provider = (typeof providers)[number]
export const providerNames = { google: 'Google', apple: 'Apple', microsoft: 'Microsoft' }

export type TrialProof = { step: 'trial'; ticket: string; email: string; name: string }
export type Connection = { step: 'confirm'; proof: string; email: string; provider: Provider }
export type SignInContext = { plan: string; period: 'monthly' | 'yearly'; redirect: string }

export function availableProviders(data: unknown) {
  return providers.filter(provider => Array.isArray(data) && data.includes(provider))
}

export function readReturn(hash: string, path: string, stored: string | null) {
  const receipt = /^#signin=([0-9a-f]{64})$/.exec(hash)?.[1]
  if (!receipt || !stored) return null
  try {
    const data = JSON.parse(stored)
    if (data.path !== path || typeof data.flow !== 'string' || !/^[0-9a-f]{64}$/.test(data.flow)) return null
    const context: SignInContext = {
      plan: typeof data.plan === 'string' && /^[a-z0-9_-]{1,50}$/.test(data.plan) ? data.plan : 'growth',
      period: data.period === 'yearly' ? 'yearly' : 'monthly',
      redirect: safeRedirect(typeof data.redirect === 'string' ? data.redirect : null),
    }
    return { body: { flow: data.flow, receipt }, context }
  } catch {
    return null
  }
}

export function signInProblem(error: unknown) {
  const response = (error as { response?: { status?: number; data?: { error?: string; errors?: Record<string, unknown> } } })?.response
  const data = response?.data
  if (data?.errors?.account) return 'account'
  if (data?.errors?.proof) return 'expired'
  if (data?.error === 'invalid') return 'invalid'
  if (data?.error === 'locked') return 'locked'
  if (response?.status === 429) return 'wait'
  return 'unavailable'
}
