import { describe, expect, it } from 'vitest'
import { ACTIVATION_WORDS, activationError, activationRequest, passwordProblem, readActivationLink } from './activation'

const link = (query: string) => readActivationLink(new URLSearchParams(query))
const refused = (status: number, data: unknown) => ({ response: { status, data } })

describe('the activation page', () => {
  it('reads a teammate\'s invitation: an email and six digits', () => {
    expect(link('email=ana%40example.test&code=048213')).toEqual({ kind: 'invitation', email: 'ana@example.test', code: '048213' })
    // Older invitation emails named the code `token`.
    expect(link('email=ana%40example.test&token=048213')).toEqual({ kind: 'invitation', email: 'ana@example.test', code: '048213' })
  })

  it('reads billing\'s set-your-password link: an email and a long token', () => {
    const token = 'aB3'.repeat(21) + 'x'
    expect(link(`token=${token}&email=ana%40example.test`)).toEqual({ kind: 'account', email: 'ana@example.test', token })
  })

  it('reads a link without its email or its secret as incomplete', () => {
    expect(link('')).toEqual({ kind: 'incomplete' })
    expect(link('email=ana%40example.test')).toEqual({ kind: 'incomplete' })
    expect(link('code=048213')).toEqual({ kind: 'incomplete' })
  })

  it('sends an invitation to the claim endpoint and a billing token to the activate endpoint', () => {
    expect(activationRequest({ kind: 'invitation', email: 'ana@example.test', code: '048213' }, 'secret-pass', 'secret-pass')).toEqual({
      url: '/v1/auth/claim',
      body: { email: 'ana@example.test', code: '048213', password: 'secret-pass', password_confirmation: 'secret-pass' },
    })
    // The fault of 2 December: a 64-character token sent as a six-character `code` was refused on every try.
    const sent = activationRequest({ kind: 'account', email: 'ana@example.test', token: 't'.repeat(64) }, 'secret-pass', 'secret-pass')
    expect(sent).toEqual({ url: '/v1/auth/activate', body: { email: 'ana@example.test', token: 't'.repeat(64), password: 'secret-pass' } })
    expect(sent.body).not.toHaveProperty('code')
  })

  it('stops a short or mistyped password before anything is sent', () => {
    expect(passwordProblem('short', 'short')).toBe(ACTIVATION_WORDS.short)
    expect(passwordProblem('long-enough', 'long-enougj')).toBe(ACTIVATION_WORDS.mismatch)
    expect(passwordProblem('long-enough', 'long-enough')).toBeNull()
  })

  it('says what to do about a code that no longer works', () => {
    const invitation = link('email=ana%40example.test&code=048213')
    const stale = refused(422, { message: 'Invalid or expired code. Request a new code for this account.', errors: { code: ['Invalid or expired code. Request a new code for this account.'] } })
    expect(activationError(invitation, stale)).toBe(ACTIVATION_WORDS.stale)
    expect(ACTIVATION_WORDS.stale).toContain('administrator')
    expect(ACTIVATION_WORDS.stale).not.toContain('Request a new code')

    const locked = refused(422, { message: 'Too many wrong codes for this address. Try again in an hour.', errors: { code: ['Too many wrong codes for this address. Try again in an hour.'] } })
    expect(activationError(invitation, locked)).toBe(ACTIVATION_WORDS.locked)
    expect(activationError(invitation, refused(429, { message: 'Too Many Attempts.' }))).toBe(ACTIVATION_WORDS.slow)
  })

  it('says the same about a billing token that expired, and keeps the server\'s own words otherwise', () => {
    const account = link(`email=ana%40example.test&token=${'t'.repeat(64)}`)
    expect(activationError(account, refused(400, { error: 'Invalid or expired reset link.' }))).toBe(ACTIVATION_WORDS.stale)
    expect(activationError(account, refused(502, { error: 'Could not reach the account service. Please try again in a moment.' })))
      .toBe('Could not reach the account service. Please try again in a moment.')
    expect(activationError(account, refused(422, { message: 'The password field must be at least 8 characters.', errors: { password: ['The password field must be at least 8 characters.'] } })))
      .toBe('The password field must be at least 8 characters.')
    expect(activationError(account, new Error('Network Error'))).toBe(ACTIVATION_WORDS.failed)
    expect(activationError(account, undefined)).toBe(ACTIVATION_WORDS.failed)
  })
})
