import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { get, params } from '../lib/api'
import { brandParam } from '../lib/brand'
import type { EmailSettingsAnswer } from './emailSettingsLogic'
import type { Lessons } from './lessonLogic'
import type { Profile } from './salesProfile'

/**
 * Whose settings the business section shows: the brand chosen in the header, or — from "All brands" — the brand a
 * link named (`?for_brand=`; a lead's assistant links to its own brand's profile). `scope` is what a call adds to its
 * path, and the two names key the cache.
 */
export function useSettingsScope(): { brand: string; target: number | null; scope: string } {
  const [search] = useSearchParams()
  const brand = brandParam()
  const requested = Number(search.get('for_brand'))
  const target = brand === 'all' && Number.isSafeInteger(requested) && requested > 0 ? requested : null
  return { brand, target, scope: params({ for_brand: target }) }
}

export const PROFILE_PATH = 'crm/sales-profile'
export const CAPTURE_PATH = 'crm/sales-profile/capture'

/**
 * The reads of the business section, each under one key whoever asks: the part that shows it, and the section's list
 * of parts, which says how far each is (16/16, 3 changed, 5 rules) without a second request.
 */
export function useSalesProfile() {
  const { brand, target, scope } = useSettingsScope()
  const queryKey = ['crm', 'sales-profile', brand, target] as const
  return { scope, queryKey, query: useQuery({ queryKey, queryFn: () => get<Profile>(PROFILE_PATH + scope) }) }
}

export function useEmailSettings() {
  const { brand, target, scope } = useSettingsScope()
  const queryKey = ['crm', 'email-settings', brand, target] as const
  return { scope, queryKey, query: useQuery({ queryKey, queryFn: () => get<EmailSettingsAnswer>(`crm/email-settings${scope}`) }) }
}

export function useEmailLessons() {
  const { brand, target, scope } = useSettingsScope()
  const queryKey = ['crm', 'email-lessons', brand, target] as const
  return { scope, queryKey, query: useQuery({ queryKey, queryFn: () => get<Lessons>(`crm/email-lessons${scope}`) }) }
}
