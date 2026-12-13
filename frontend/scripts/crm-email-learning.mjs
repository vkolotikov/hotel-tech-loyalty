// Run with node scripts/crm-email-learning.mjs from frontend. All responses are fixtures, including the mailbox.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const brand = { id: 8, name: 'Studio' }
const staff = { id: 1, name: 'Maria', role: 'manager', can: { manage_integrations: true, manage_bot: true } }
const user = { id: 1, name: 'Maria', user_type: 'staff', language: 'en', organization_id: 7 }
const budget = { status: 'unlimited', percent: null }
const boot = { name: 'HexaTech CRM', organization: { id: 7, name: 'Studio', industry: 'retail' },
  brands: [brand], brand_id: 8, all_brands: true, accent: null, venue: { timezone: 'Europe/Riga', today: '2026-12-13', currency: 'EUR' },
  features: { chatbot: true, engagement: true }, ai: budget, staff, counts: { chats_waiting: 0, leads_new: 0, tasks_due: 0 }, setup: { complete: true, done: 6, total: 6 } }
const styles = { reply_style: ['auto','direct','consultative','personal'], proposal_style: ['auto','recommend','compare','summary'],
  follow_up_style: ['auto','gentle','helpful','decision'] }
const defaults = { model: 'gpt-6.2-sol', effort: 'high', speed: 'fast', length: 'as_instructed', formality: 'as_customer',
  greeting: 'as_customer', language: 'customer', price_policy: 'state_supported', follow_up_after_days: 3, open_points_named: 3,
  closing_line: '', always_mention: '', never_say: [], reply_style: 'auto', proposal_style: 'auto', follow_up_style: 'auto' }
const settings = { brand, defaults, settings: { ...defaults }, options: { models: [{ id: defaults.model, input: 2, output: 10 }], styles,
  languages: ['customer', 'en'], lengths: { as_instructed: null, brief: [60,120], standard: [120,220], detailed: [220,350] } },
  limits: { follow_up_after_days: [2,14], open_points_named: [1,3], closing_line: 160, always_mention: 300, never_say: 10, phrase: 60 } }
const result = (sent, replied) => ({ sent, replied, rate: Math.round(100 * replied / sent) })
const run = { id: 'report', status: 'ready', started_at: '2026-12-13T10:00:00Z', checked: 24, contacts: 19, skipped: 1,
  total: result(44, 26), groups: { short: result(24,16), long: result(20,10), one_question: result(21,15), other: result(23,11),
    repeat: result(12,5), first: result(32,21) },
  suggestions: [
    { id: 'a', scope: 'reply', text: 'Lead with the answer, then explain the one trade-off that affects the customer’s choice.', evidence: result(9,7) },
    { id: 'b', scope: 'follow_up', text: 'Refer to the last proof by its finish and ask which detail is still undecided.', evidence: result(5,3) },
    { id: 'c', scope: 'knowledge', text: 'Which artwork formats work best for a proof?', evidence: result(4,2) },
  ] }
const learning = { brand, connected: true, days: 180, window: 7, limit: 24, length: 240, run: null }
const lessons = { brand, lessons: [], limit: 40, length: 240 }
const writes = []
const server = await createServer({ server: { host: '127.0.0.1', port: 5294, strictPort: true, open: false } })
await server.listen()
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 980 }, locale: 'en-GB' })
  page.on('pageerror', error => console.error(error.message.slice(0, 180)))
  await page.addInitScript(({ user, staff }) => {
    localStorage.setItem('loyalty-auth', JSON.stringify({ state: { token: 'fixture', user, staff }, version: 1 }))
    localStorage.setItem('auth_token', 'fixture')
    localStorage.setItem('crm:brand', '8')
    localStorage.setItem('i18nextLng', 'en')
  }, { user, staff })
  await page.route('**/*', route => {
    const req = route.request()
    const { pathname, searchParams, host } = new URL(req.url())
    if (!pathname.includes('/api/')) return host === '127.0.0.1:5294' ? route.continue() : route.abort()
    const path = pathname.split('/v1/').pop().replace(/^admin\//, '')
    const input = req.postDataJSON()
    if (['POST','PUT'].includes(req.method())) writes.push([path, searchParams.get('brand_id'), input])
    const data = {
      'auth/me': { ...user, user, staff }, 'branding/theme': { theme: {} }, 'crm/bootstrap': boot, 'crm/bot-gaps': { data: [] }, 'crm/ai-usage': { budget },
      'crm/sales-profile': { brand, steps: {}, fields: {}, manual: {}, inherited: {}, defaults: {}, revision: 1 },
      'crm/email-settings': settings, 'crm/email-learning': learning, 'crm/email-lessons': lessons,
      'knowledge/items': { items: [], controls: { markets: ['FR','DE'], use_in: ['all','chat','email'], markets_max: 40 } },
      'knowledge/categories': [], 'crm/alerts': { items: [], count: 0 }, 'chatbot-config/behavior': { is_active: true },
    }
    if (path === 'crm/email-learning' && req.method() === 'POST') {
      learning.run = run
      return route.fulfill({ json: { ...learning, run: { id: 'report', status: 'queued', started_at: run.started_at } }, status: 202 })
    }
    if (path === 'crm/email-learning' && req.method() === 'PUT') {
      const current = run.suggestions.find(s => s.id === input.suggestion)
      if (input.action === 'approve') lessons.lessons.push({ ...current, text: input.text ?? current.text, source: 'mailbox', applies_to: current.scope, is_active: true })
      run.suggestions = run.suggestions.filter(s => s.id !== input.suggestion)
    }
    if (path === 'crm/email-settings' && req.method() === 'PUT') Object.assign(settings.settings, input)
    return route.fulfill({ json: data[path] ?? {} })
  })
  page.setDefaultTimeout(16000)
  try {
    await page.goto('http://127.0.0.1:5294/crm/assistant?tab=email&part=learning', { waitUntil: 'domcontentloaded' })
    const button = name => page.getByRole('button', { name, exact: true })
    await page.locator('[data-part="learning"]').waitFor({ timeout: 90000 })
    await button('Scan sent mail').click()
    await button('Use rule').first().waitFor()
    if (process.env.CRM_PREVIEW) await page.screenshot({path: '../review.png'})
    await page.setViewportSize({width: 390, height: 844})
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true)
    if (process.env.CRM_PREVIEW) await page.screenshot({path: '../mobile.png',fullPage:true})
    await page.setViewportSize({width: 1440, height: 980})
    await button('Edit').first().click()
    await page.getByRole('textbox', { name: 'Rule' }).fill('Answer the specific question in the opening line.')
    await button('Use rule').first().click()
    await button('Use rule').nth(1).waitFor({ state: 'detached' })
    assert.equal(lessons.lessons[0]?.text, 'Answer the specific question in the opening line.')
    await button('Add an answer').click()
    await page.locator('input[value^="Which artwork formats"]').waitFor()
    await page.locator('textarea').first().fill('Send a vector file for the sharpest lines.')
    await button('Save').click()
    await button('Add an answer').waitFor({ state: 'detached' })
    assert.equal(writes.find(w => w[0] === 'knowledge/items')?.[2].use_in, 'email')
    assert.ok(writes.every(w => w[1] === '8'))
    await button('Dismiss').click()
    await button('All rules').click()
    await page.getByText('Answer the specific question in the opening line.').waitFor()
    await page.locator('[data-part="settings"]').click()
    await page.locator('label[data-choice="consultative"]').click()
    await page.locator('label[data-choice="compare"]').click()
    await page.locator('label[data-choice="gentle"]').click()
    if (process.env.CRM_PREVIEW) await page.screenshot({path: '../styles.png'})
    await button('Save').click()
    await page.locator('[data-save-bar]').waitFor({ state: 'detached' })
    assert.deepEqual(writes.at(-1)[2], { reply_style: 'consultative', proposal_style: 'compare', follow_up_style: 'gentle' })
    console.log('Verified scan, mobile width, rule edit and approval, knowledge, dismissal and all three styles.')
  } catch (error) {
    if (process.env.CRM_PREVIEW) await page.screenshot({path: '../error.png'})
    console.error((await page.locator('body').innerText()).slice(-800))
    throw error
  }
} finally {
  await browser.close()
  await server.close()
}
