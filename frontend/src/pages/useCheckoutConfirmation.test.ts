import { describe, expect, it } from 'vitest'
import { checkoutResult } from './useCheckoutConfirmation'

describe('Checkout confirmation', () => {
  it('requires a fresh receipt for this specific checkout', () => {
    expect(checkoutResult(null, { status: 'ACTIVE' })).toBe('pending')
    expect(checkoutResult('new', { reference: 'old', status: 'ACTIVE' })).toBe('pending')
    expect(checkoutResult('new', null)).toBe('pending')
    for (const status of ['PAUSED', 'UNPAID', 'PAST_DUE', 'CANCELED', 'EXPIRED']) {
      expect(checkoutResult('new', { reference: 'new', status })).toBe('pending')
    }
  })
  it('distinguishes a saved card from an active contract', () => {
    expect(checkoutResult('new', { reference: 'new', status: 'TRIALING' })).toBe('saved')
    expect(checkoutResult('new', { reference: 'new', status: 'ACTIVE' })).toBe('active')
  })
})
