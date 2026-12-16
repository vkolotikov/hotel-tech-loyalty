import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import '../i18n'
import { ProviderButtons } from './SignInMethods'
import { availableProviders, readReturn, signInProblem } from './webSignIn'

describe('signing in without a password', () => {
  const receipt = 'b'.repeat(64)
  const state = { flow: 'a'.repeat(64), path: '/crm/login', plan: 'growth', period: 'yearly', redirect: '/crm/tasks' }

  it('only shows enabled providers and always names them, without loading third-party scripts', () => {
    const render = (items: unknown) => renderToStaticMarkup(
      <ProviderButtons enabled={availableProviders(items)} disabled={false} begin={() => {}} />,
    )
    expect(render(undefined)).toBe('')
    expect(render(['random'])).toBe('')
    const html = render(['apple', 'google', 'microsoft', 'google'])
    expect(html.match(/<button/g)).toHaveLength(3)
    for (const name of ['Google', 'Apple', 'Microsoft']) expect(html).toContain('Continue with ' + name)
    expect(html).not.toContain('<script')
  })

  it('keeps the original plan, interval and local destination without putting them into the exchange', () => {
    expect(readReturn('#signin=' + receipt, state.path, JSON.stringify(state))).toEqual({
      body: { flow: state.flow, receipt },
      context: { plan: 'growth', period: 'yearly', redirect: '/crm/tasks' },
    })
    expect(readReturn('#signin=' + receipt, state.path, JSON.stringify({ ...state, redirect: '//bad.test/' }))?.context.redirect).toBe('/')
  })

  it('ignores a return from another route, a missing browser proof, malformed storage or a cancelled login', () => {
    expect(readReturn('#signin=' + receipt, '/login', JSON.stringify(state))).toBeNull()
    for (const stored of [null, '{}', 'bad', 'null']) expect(readReturn('#signin=' + receipt, state.path, stored)).toBeNull()
    for (const hash of ['#signin-error', '#signin=bad', '#email=me@example.test']) {
      expect(readReturn(hash, state.path, JSON.stringify(state))).toBeNull()
    }
  })

  it('distinguishes code errors, cooldowns and account refusals without echoing provider messages', () => {
    expect(signInProblem({ response: { data: { error: 'invalid' } } })).toBe('invalid')
    expect(signInProblem({ response: { status: 429, data: { error: 'locked' } } })).toBe('locked')
    expect(signInProblem({ response: { status: 429 } })).toBe('wait')
    expect(signInProblem({ response: { data: { errors: { account: ['denied'] } } } })).toBe('account')
    expect(signInProblem(new Error('provider failure'))).toBe('unavailable')
  })
})
