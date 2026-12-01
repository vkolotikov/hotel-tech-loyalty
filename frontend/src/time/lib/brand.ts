/**
 * Which brand the planner shows (owner 2026-12-01: "make a brand selection on top, as some companies manage few brands
 * and each of them have their employees"): every brand of the organisation together, or one. The choice is kept on
 * this device and named on every call (lib/api.ts); the server decides what a brand shows (BrandMiddleware, the
 * models' brand scope, the brand's people and set-up) and which brands a person may choose at all (the bootstrap).
 * Pure but for the one stored value, as the CRM's.
 */
export type BrandChoice = number | 'all'

const KEY = 'time:brand'

function stored(): BrandChoice {
  try {
    const raw = window.localStorage.getItem(KEY)
    const n = Number(raw)
    return raw && raw !== 'all' && Number.isInteger(n) && n > 0 ? n : 'all'
  } catch { return 'all' }
}

let current: BrandChoice = typeof window === 'undefined' ? 'all' : stored()

/** The `brand_id` every call names. */
export const brandParam = (): string => String(current)

export const currentBrand = (): BrandChoice => current

export function setBrand(next: BrandChoice): void {
  current = next
  try { window.localStorage.setItem(KEY, String(next)) } catch { /* not kept: all brands next time */ }
}

/**
 * The choice as the server allows it: a brand that is not this person's (deleted, another organisation's, someone
 * kept to one brand) falls back to the brand the server scoped the request to, else to all brands where that is
 * theirs to choose, else to the first brand they have.
 */
export function settle(choice: BrandChoice, brands: readonly { id: number }[], allBrands: boolean, served: number | null): BrandChoice {
  if (choice === 'all' ? allBrands : brands.some(b => b.id === choice)) return choice
  if (served !== null && brands.some(b => b.id === served)) return served
  if (allBrands) return 'all'
  return brands[0]?.id ?? 'all'
}

/** One brand needs no switcher: the organisation's name stands there as before. */
export const showsSwitcher = (brands: readonly unknown[]): boolean => brands.length > 1

/** A person's brands as the Team page changes them: a brand switched on or off; none at all means every brand. */
export function toggledBrand(brands: readonly number[], id: number): number[] {
  return brands.includes(id) ? brands.filter(b => b !== id) : [...brands, id].sort((a, b) => a - b)
}
