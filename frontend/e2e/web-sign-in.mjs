import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright'
import { createServer, preview } from 'vite'

// Only local fixtures. Simulate an external document navigation before returning to the same tab.
const origin = 'http://signin.localhost:5187'
const out = process.env.E2E_OUTPUT || 'test-results/signin'
await fs.mkdir(out, { recursive: true })
const options = { host: '127.0.0.1', port: 5187, strictPort: true }
// Serve the same root-level pages as Laravel, including the second request after an HTTP redirect.
const shell = {
  name: 'sign-in-shell',
  configurePreviewServer(server) {
    server.middlewares.use((request, _response, next) => {
      if (request.headers['sec-fetch-dest'] === 'document') request.url = '/spa/index.html'
      next()
    })
  },
}
const server = process.env.E2E_BUILT
  ? await preview({ preview: options, base: '/spa/', plugins: [shell] })
  : await createServer({ server: options }).then(server => server.listen())
const browser = await chromium.launch({ channel: 'chrome' })
const failures = []
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 960 }, reducedMotion: 'reduce', locale: 'en-GB', serviceWorkers: 'block' })
    page.setDefaultTimeout(15000)
    page.on('pageerror', err => failures.push(err.message))
    let startPath = ''
    let trials = []
    let exchanges = 0
    let email = ''
    let provider = ''
    let enabled = ['google', 'apple', 'microsoft']
    const receipt = 'b'.repeat(64)
    const flow = 'a'.repeat(64)
    const trial = { step: 'trial', ticket: 'fixture', email: 'owner@example.test', name: 'Sam' }
    await page.route('**/*', async route => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin !== origin) return route.abort()
      if (url.pathname === '/authorize') return route.fulfill({
        status: 303, headers: { Location: origin + startPath + '#signin=' + receipt },
      })
      if (url.pathname === '/assets/images/hexatech_logo.webp') return route.fulfill({ path: '../public/assets/images/hexatech_logo.webp' })
      if (!url.pathname.startsWith('/api/')) return route.continue()
      const body = request.postDataJSON() || {}
      const reply = (json, status = 200) => route.fulfill({ json, status })
      if (url.pathname.endsWith('/theme')) return reply({ theme: {} })
      if (url.pathname.endsWith('/social')) return reply({ providers: enabled })
      if (url.pathname.endsWith('/start')) {
        startPath = body.path
        provider = url.pathname.split('/').at(-2)
        return reply({ flow, url: origin + '/authorize' })
      }
      if (url.pathname.endsWith('/social/finish')) {
        exchanges++
        assert.deepEqual(body, { flow, receipt })
        if (provider === 'apple') return reply({ token: 'fixture', user: { id: 8, user_type: 'staff', name: 'Sam' }, staff: { id: 4 } })
        return reply(provider === 'google' ? trial : { step: 'confirm', email: trial.email, proof: 'example', provider })
      }
      if (url.pathname.endsWith('/email-code')) {
        email = body.email
        return reply({ challenge: 'fixture' })
      }
      if (url.pathname.endsWith('/email-code/verify')) {
        if (body.code !== '123456') return reply({ error: 'invalid' }, 422)
        return reply({ ...trial, email })
      }
      if (url.pathname.endsWith('/trial')) {
        trials.push(body)
        return reply({ error: 'not_available', message: 'Fixture refusal' }, 422)
      }
      if (url.pathname.endsWith('/modules')) return reply({ plans: [
        { slug: 'crm', modules: ['crm'], available: true, trial_days: 7, monthly_amount: 8500, currency: 'EUR' },
      ] })
      return reply({ plans: [] })
    })
    const button = name => page.getByRole('button', { name, exact: true })
    const capture = async name => {
      await page.evaluate(() => document.fonts.ready)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
      await page.screenshot({ path: path.join(out, name + '-' + width + '.png'), fullPage: true })
    }
    await page.goto(origin + '/login')
    await button('Continue with Apple').waitFor()
    await capture('login')
    if (width === 390) {
      // The longest heading must fit next to the picker or wrap below it on a narrow phone.
      await page.getByTitle('Language: English').click()
      await page.getByRole('button', { name: /Русский/ }).click()
      await page.getByTitle('Language: Русский').waitFor()
      await page.setViewportSize({ width: 320, height: 740 })
      assert.ok(await page.locator('main h1').evaluate(title =>
        document.documentElement.scrollWidth <= innerWidth && title.scrollWidth <= title.clientWidth + 1,
      ))
      await page.getByTitle('Language: Русский').click()
      await page.getByRole('button', { name: /English/ }).click()
      await page.setViewportSize({ width, height: 844 })
    }
    await button('Use a one-time email code').click()
    await page.locator('input[name=email]').fill('user@example.test')
    await button('Email me a code').click()
    const code = page.locator('input[autocomplete=one-time-code]')
    await code.fill('111111')
    await button('Confirm code').click()
    await page.getByRole('alert').waitFor()
    await code.fill('123456')
    await button('Confirm code').click()
    await button('Start a free trial').click()
    await page.locator('#trial-business').waitFor()
    assert.equal(trials.length, 0)
    await page.goto(origin + '/crm/register')
    await button('Continue with Google').waitFor()
    await capture('register')
    await button('Continue with Google').click()
    await page.locator('#trial-business').waitFor()
    assert.equal(page.url(), origin + '/crm/register')
    assert.equal(await page.locator('#trial-name').inputValue(), 'Sam')
    await page.locator('#trial-business').fill('Example studio')
    await page.locator('[data-industry=beauty]').click()
    await page.locator('#trial-phone').fill('20000000')
    await page.locator('form button[type=submit]').click()
    await page.getByText('Fixture refusal').waitFor()
    assert.equal(trials.length, 1)
    assert.equal(trials[0].plan, 'crm')
    assert.equal(trials[0].industry, 'beauty')
    assert.equal(trials[0].trial_ticket, trial.ticket)
    assert.ok(!('password' in trials[0]))
    await page.goto(origin + '/crm/login')
    await button('Continue with Microsoft').click()
    await button('Email me a code').click()
    await code.waitFor()
    await capture('confirm')
    assert.equal(exchanges, 2)
    enabled = []
    await page.goto(origin + '/login')
    await page.locator('#signin-password').waitFor()
    await capture('email')
    await button('Use a one-time email code').waitFor()
    assert.equal(await button('Continue with Google').count(), 0)
    enabled = ['apple']
    await page.goto(origin + '/login?redirect=%2Ftools')
    await button('Continue with Apple').click()
    await page.waitForURL(origin + '/tools')
    assert.equal(exchanges, 3)
    await page.close()
    console.log('Sign-in fixtures passed at width', width)
  }
  assert.deepEqual(failures, [])
} finally {
  await browser.close()
  await server.close()
}
