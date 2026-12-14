// Local Chrome with synthetic messages only. Run from frontend with node scripts/crm-whatsapp.mjs.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const brand = { id: 23, name: 'Studio' }
const staff = { id: 1, name: 'Maria', role: 'manager', can: { manage_integrations: true, manage_bot: true } }
const user = { id: 1, name: 'Maria', user_type: 'staff', language: 'en', organization_id: 19 }
const budget = { status: 'unlimited', percent: null }
const boot = { name: 'HexaTech CRM', organization: { id: 19, name: 'Studio', industry: 'retail' },
  brands: [brand], brand_id: 23, all_brands: true, accent: null, venue: { timezone: 'Europe/Riga', today: '2026-12-13', currency: 'EUR' },
  features: { chatbot: true, engagement: true, whatsapp_brand_id: 23, ai_capture: true }, ai: budget, staff, counts: { chats_waiting: 0, leads_new: 0, tasks_due: 0 }, setup: { complete: true, done: 6, total: 6 } }
const lead = { id: 41, guest_id: 12, brand_id: 23, pipeline_id: null, pipeline_stage_id: null, status: 'New', priority: 'Medium', source: 'chatbot',
  total_value: null, value_currency: 'GBP', assigned_to: 'Maria', next_task_type: null, next_task_due: null, next_task_notes: null,
  next_task_completed: false, fulfillment_stage: null, payment_status: null, paid_amount: null, created_at: '2026-11-01T09:00:00Z',
  guest: { id: 12, full_name: 'Ada Lovelace', company: 'Studio', email: 'ada@example.org' }, open_tasks: [], phone_calls_made: 0, emails_sent: 0 }

const chat = { available: true, state: 'connected', messages: [
  { id: 'm2', direction: 'outbound', sent_at: '2026-12-13T10:00:00Z', body: 'The proof will be ready on Monday.' },
  { id: 'm1', direction: 'inbound', sent_at: '2026-12-13T09:00:00Z', body: 'When can we see the proof?' },
] }
const paged = { data: [], current_page: 1, total: 0, last_page: 1, meta: { current_page: 1, total: 0, last_page: 1 } }
const errors = []

const writes = []
const server = await createServer({ server: { host: '127.0.0.1', port: 5299, strictPort: true, open: false } })
await server.listen()
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 980 }, locale: 'en-GB' })
  page.on('pageerror', error => errors.push(error.message.slice(0, 180)))
  await page.addInitScript(({ user, staff }) => {
    localStorage.setItem('loyalty-auth', JSON.stringify({ state: { token: 'fixture', user, staff }, version: 1 }))
    localStorage.setItem('auth_token', 'fixture')
    localStorage.setItem('crm:brand', '23')
    localStorage.setItem('i18nextLng', 'en')
  }, { user, staff })
  await page.route('**/*', route => {
    const req = route.request()
    const { pathname, searchParams, host } = new URL(req.url())
    if (!pathname.includes('/api/')) return host === '127.0.0.1:5299' ? route.continue() : route.abort()
    const path = pathname.split('/v1/').pop().replace(/^admin\//, '')
    const input = req.postDataJSON()
    if (['POST','PUT','PATCH'].includes(req.method())) writes.push([path, searchParams.get('brand_id'), input])
    const data = {
      'auth/me': { ...user, user, staff }, 'branding/theme': { theme: {} }, 'crm/bootstrap': boot, 'crm/bot-gaps': { data: [] }, 'crm/ai-usage': { budget },
      'crm/alerts': { items: [], count: 0 }, 'chatbot-config/behavior': { is_active: true },

      'crm/refresh-lead/41': { status: 'updated' },
      inquiries: { ...paged, data: [lead], total: 1 }, 'inquiries/41': lead, tasks: paged, pipelines: [], 'crm-settings': {}, 'custom-fields': [],
      'inquiry-lost-reasons': [], 'guests/facets': {}, 'saved-views': [], 'chat-inbox-agents': [],
      'inquiries/41/attachments': paged, 'inquiries/41/activities': paged, 'inquiries/41/chat-history': { conversations: [] }, 'crm/leads/41/assistant': { results: {} },
      'inquiries/41/whatsapp-history': chat, 'crm/whatsapp-lookup': chat,
    }
    return route.fulfill({ json: data[path] ?? {} })
  })
  page.setDefaultTimeout(12000)
  try {
    const button = name => page.getByRole('button', { name, exact: true })
    await page.goto('http://127.0.0.1:5299/crm/leads', { waitUntil: 'domcontentloaded', timeout: 90000 })
    await page.getByText('Ada Lovelace', { exact: true }).first().waitFor({ timeout: 30000 })
    const updated = () => page.waitForResponse(response => response.url().includes('/crm/refresh-lead/41') && response.status() === 200)
    await Promise.all([updated(), page.getByRole('button', { name: /Refresh CRM/ }).click()])
    await page.getByRole('button', { name: /Refresh CRM/ }).waitFor()
    assert.equal(writes.filter(w => w[0] === 'crm/refresh-lead/41').length, 1)
    await button('Find in WhatsApp').first().click()
    await page.getByLabel('WhatsApp number').fill('07700')
    assert.equal(await button('Search').isDisabled(), true)
    await page.getByLabel('WhatsApp number').fill('0044 7700 900123')
    await button('Search').click()
    await page.getByText('When can we see the proof?').waitFor()
    await page.getByText('The proof will be ready on Monday.').waitFor()
    assert.equal(writes.find(w => w[0] === 'crm/whatsapp-lookup')[2].phone, '0044 7700 900123')
    for (const width of [1440,390]) {
      await page.setViewportSize({ width, height: 930 })
      const panel = page.getByRole('dialog').last()
      if (process.env.CRM_PREVIEW) await page.screenshot({path: '../chat-' + width + '.png'})
      assert.equal(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true)
    }
    await button('Review new lead').click()
    await page.locator('input[value="+447700900123"]').first().waitFor()
    assert.equal(await page.locator('option[value="WhatsApp"]:checked').count() > 0, true)
    assert.equal(writes.some(w => ['guests', 'inquiries'].includes(w[0])), false)
    await page.goto('http://127.0.0.1:5299/crm/leads?lead=41&rtab=whatsapp')
    await page.getByText('When can we see the proof?').waitFor()
    await Promise.all([updated(), button('Refresh messages for this lead').click()])
    await button('Refresh messages for this lead').waitFor()
    assert.equal(writes.filter(w => w[0] === 'crm/refresh-lead/41').length, 2)
    assert.deepEqual(errors, [])
    console.log('Passed header and record refresh, search, capture preview, automatic history and both viewports')
  } catch (error) {
    if (process.env.CRM_PREVIEW) await page.screenshot({path: '../chat-error.png'})
    console.error(errors.slice(0,4), writes.map(([path]) => path), (await page.locator('body').innerText()).slice(-500))
    throw error
  }
} finally {
  await browser.close()
  await server.close()
}
