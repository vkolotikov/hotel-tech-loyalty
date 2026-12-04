import { describe, expect, it } from 'vitest'
import { asksSubscription } from './useSubscription'

const stored = (value: string | null) => ({ getItem: (key: string) => (key === 'loyalty-auth' ? value : null) })
const session = (user: unknown, token: unknown = 'tok_test_session', version = 1) => JSON.stringify({ state: { token, user }, version })

/**
 * The subscription is asked for on every route (the full admin's assistant is mounted there). Until 2026-12-04 a
 * signed-out page asked too, once a minute, and got a 401 each time.
 */
describe('asksSubscription: only a signed-in staff member asks', () => {
  it('asks for a staff session', () => {
    expect(asksSubscription(stored(session({ id: 7, user_type: 'staff' })))).toBe(true)
  })

  it('does not ask when nobody is signed in', () => {
    expect(asksSubscription(stored(null))).toBe(false)
    expect(asksSubscription(stored(''))).toBe(false)
    expect(asksSubscription(stored(session(null, null)))).toBe(false)
    // A token without the person it belongs to is not a session the request would send.
    expect(asksSubscription(stored(session(null)))).toBe(false)
    expect(asksSubscription(stored(session({ id: 7, user_type: 'staff' }, '')))).toBe(false)
  })

  it('does not ask for a loyalty member, as before', () => {
    expect(asksSubscription(stored(session({ id: 9, user_type: 'member' })))).toBe(false)
  })

  it('does not ask for what is not a session of this version', () => {
    expect(asksSubscription(stored('not json'))).toBe(false)
    expect(asksSubscription(stored(session({ id: 7, user_type: 'staff' }, 'tok_test_session', 0)))).toBe(false)
  })
})
