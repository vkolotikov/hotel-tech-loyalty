import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../lib/api', () => ({ api: {} }))

import { timeUrl } from './api'
import { brandParam, currentBrand, setBrand, settle, showsSwitcher, toggledBrand } from './brand'

describe('the brand the planner shows', () => {
  afterEach(() => setBrand('all'))

  it('is every brand until one is chosen, and is named on every call', () => {
    expect(currentBrand()).toBe('all')
    expect(timeUrl('time/today')).toBe('/v1/admin/time/today?brand_id=all')
    setBrand(23)
    expect(brandParam()).toBe('23')
    expect(timeUrl('time/today')).toBe('/v1/admin/time/today?brand_id=23')
    expect(timeUrl('planner/tasks?date=2026-12-01')).toBe('/v1/admin/planner/tasks?date=2026-12-01&brand_id=23')
    setBrand('all')
    expect(timeUrl('time/bootstrap')).toBe('/v1/admin/time/bootstrap?brand_id=all')
  })

  it('gives way to what the server allows', () => {
    const brands = [{ id: 7 }, { id: 23 }]
    // A choice that is this person's stands.
    expect(settle(23, brands, true, null)).toBe(23)
    expect(settle('all', brands, true, null)).toBe('all')
    // A brand that is gone, or another organisation's: the brand the server scoped the answer to, else all brands.
    expect(settle(99, brands, true, 7)).toBe(7)
    expect(settle(99, brands, true, null)).toBe('all')
    // Someone kept to one brand is not offered all brands: the server's brand, else their first.
    expect(settle('all', [{ id: 23 }], false, 23)).toBe(23)
    expect(settle('all', [{ id: 23 }], false, null)).toBe(23)
    expect(settle('all', [], false, null)).toBe('all')
  })

  it('shows a switcher only with more than one brand', () => {
    expect(showsSwitcher([])).toBe(false)
    expect(showsSwitcher([{ id: 1 }])).toBe(false)
    expect(showsSwitcher([{ id: 1 }, { id: 2 }])).toBe(true)
  })

  it('switches a person’s brand on and off, kept in order; none is every brand', () => {
    expect(toggledBrand([], 23)).toEqual([23])
    expect(toggledBrand([23], 7)).toEqual([7, 23])
    expect(toggledBrand([7, 23], 7)).toEqual([23])
    expect(toggledBrand([23], 23)).toEqual([])
  })
})
