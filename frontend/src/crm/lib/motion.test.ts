import { afterEach, describe, expect, it, vi } from 'vitest'
import { countAt, easeOut, fillOf, motionOk, staggerDelay } from './motion'

describe('the CRM’s motion arithmetic', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('lets things move unless the device asked for less', () => {
    expect(motionOk()).toBe(true)
    vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query.includes('reduce') }) })
    expect(motionOk()).toBe(false)
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) })
    expect(motionOk()).toBe(true)
    vi.stubGlobal('window', {})
    expect(motionOk()).toBe(true)
  })

  it('eases out: quick at the start, the end exactly, never outside 0 to 1', () => {
    expect(easeOut(0)).toBe(0)
    expect(easeOut(1)).toBe(1)
    expect(easeOut(0.5)).toBeCloseTo(0.875)
    expect(easeOut(-3)).toBe(0)
    expect(easeOut(7)).toBe(1)
    expect(easeOut(Number.NaN)).toBe(1)
  })

  it('counts in whole numbers and ends on the figure itself', () => {
    expect(countAt(97, 0)).toBe(0)
    expect(countAt(97, 0.5)).toBe(85)
    expect(countAt(97, 1)).toBe(97)
    expect(countAt(97, 4)).toBe(97)
    expect(countAt(1250.5, 1)).toBe(1250.5)
    expect(countAt(97, Number.NaN)).toBe(97)
  })

  it('keeps a fill inside its track', () => {
    expect(fillOf(45.4)).toBe(45)
    expect(fillOf(140)).toBe(100)
    expect(fillOf(-2)).toBe(0)
    expect(fillOf(null)).toBe(0)
    expect(fillOf(Number.NaN)).toBe(0)
  })

  it('staggers cards 60 ms apart, never longer than the tenth waits', () => {
    expect(staggerDelay(0)).toBe(0)
    expect(staggerDelay(3)).toBe(180)
    expect(staggerDelay(40)).toBe(600)
    expect(staggerDelay(-1)).toBe(0)
  })
})
