// Run with node scripts/crm-deal-payments.mjs from frontend. All responses are fixtures, including all QuickBooks and payment requests.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const brand = { id: 23, name: 'Studio' }
const staff = { id: 1, name: 'Maria', role: 'manager', can: { manage_integrations: true, manage_bot: true } }
const user = { id: 1, name: 'Maria', user_type: 'staff', language: 'en', organization_id: 19 }
const budget = { status: 'unlimited', percent: null }
const boot = { name: 'HexaTech CRM', organization: { id: 19, name: 'Studio', industry: 'retail' },
  brands: [brand], brand_id: 23, all_brands: true, accent: null, venue: { timezone: 'Europe/Riga', today: '2026-12-13', currency: 'EUR' },
  features: { chatbot: true, engagement: true }, ai: budget, staff, counts: { chats_waiting: 0, leads_new: 0, tasks_due: 0 }, setup: { complete: true, done: 6, total: 6 } }
const lead = { id: 41, guest_id: 12, brand_id: 23, pipeline_id: null, pipeline_stage_id: null, status: 'Confirmed', priority: 'Medium', source: 'chatbot',
  total_value: null, value_currency: 'GBP', assigned_to: 'Maria', next_task_type: null, next_task_due: null, next_task_notes: null,
  next_task_completed: false, fulfillment_stage: null, payment_status: null, paid_amount: null, created_at: '2026-11-01T09:00:00Z',
  guest: { id: 12, full_name: 'Ada Lovelace', company: 'Studio', email: 'ada@example.org' }, open_tasks: [], phone_calls_made: 0, emails_sent: 0 }
const invoice = { id: '18', number: 'INV-102', currency: 'GBP', total: 345.5, paid: 345.5, applied: 345.5, balance: 0, status: 'paid', sent: true, date: '2026-12-10',
  items: [{ name: 'Metal business cards', quantity: 50, unit_price: 6, amount: 300 }, { name: 'Presentation box', quantity: 50, unit_price: 0.91, amount: 45.5 }] }
const fig = { count: 0, value: 0 }
const paged = { data: [], current_page: 1, total: 0, last_page: 1, meta: { current_page: 1, total: 0, last_page: 1 } }
const errors = []
let scans = 0
const writes = []
const server = await createServer({ server: { host: '127.0.0.1', port: 5296, strictPort: true, open: false } })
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
    if (!pathname.includes('/api/')) return host === '127.0.0.1:5296' ? route.continue() : route.abort()
    const path = pathname.split('/v1/').pop().replace(/^admin\//, '')
    const input = req.postDataJSON()
    if (['POST','PUT','PATCH'].includes(req.method())) writes.push([path, searchParams.get('brand_id'), input])
    const data = {
      'auth/me': { ...user, user, staff }, 'branding/theme': { theme: {} }, 'crm/bootstrap': boot, 'crm/bot-gaps': { data: [] }, 'crm/ai-usage': { budget },
      'crm/alerts': { items: [], count: 0 }, 'chatbot-config/behavior': { is_active: true },
      'deals/kpis': { total: 1, closed: fig, cancelled: fig, awaiting_payment: fig, design_needed: fig, in_production: fig, ready_to_ship: fig, completed_month: fig },
      deals: { ...paged, data: [lead], total: 1 }, 'inquiries/41': lead, tasks: paged, pipelines: [], 'crm-settings': {}, 'custom-fields': [],
      'inquiry-lost-reasons': [], 'guests/facets': {}, 'saved-views': [], 'chat-inbox-agents': [],
      'inquiries/41/attachments': paged, 'inquiries/41/activities': paged, 'inquiries/41/chat-history': { conversations: [] }, 'crm/leads/41/assistant': { results: {} },
    }
    if (path === 'deals/41/payment') {
      Object.assign(lead, { total_value: input.total_value, value_currency: input.currency, deal_product: input.deal_product })
      return route.fulfill({ json: { success: true } })
    }
    if (path === 'inquiries/41/quickbooks-invoice') {
      if (searchParams.has('history_page')) {
        if (searchParams.get('scan') === '1') scans++
        return route.fulfill({ json: scans ? { state: 'matched', count: 1, invoices: [invoice] } : { state: 'none' } })
      }
      if (req.method() === 'PUT') Object.assign(lead, { qbo_invoice_number: invoice.number, qbo_sync_state: 'matched',
        qbo_invoice: { ...invoice, verified_at: '2026-12-14T06:00:00Z' }, total_value: invoice.total, deal_product: 'Metal business cards, Presentation box',
        payment_status: 'paid', paid_amount: invoice.total, fulfillment_stage: 'design_needed' })
      return route.fulfill({ json: { number: lead.qbo_invoice_number ?? null, state: lead.qbo_sync_state ?? null, invoice: lead.qbo_invoice ?? null } })
    }
    return route.fulfill({ json: data[path] ?? {} })
  })
  page.setDefaultTimeout(10000)
  try {
    const button = name => page.getByRole('button', { name, exact: true })
    await page.goto('http://127.0.0.1:5296/crm/deals', { waitUntil: 'domcontentloaded', timeout: 90000 })
    await button('Add price · Ada Lovelace').first().click({ timeout: 20000 })
    await page.getByLabel('Product or service').fill('Business cards')
    await page.getByLabel('Deal value', { exact: true }).fill('100,25')
    await button('Save').click()
    await button('Edit price · Ada Lovelace').first().waitFor()
    assert.equal(lead.total_value, 100.25)
    await page.getByText('Ada Lovelace', { exact: true }).first().click()
    await button('Scan QuickBooks').waitFor()
    await button('Scan QuickBooks').click()
    await button('Use invoice').waitFor()
    assert.equal(scans, 1)
    if (process.env.CRM_PREVIEW) await page.screenshot({path: '../deal-review.png'})
    await button('Use invoice').click()
    await page.getByRole('dialog').last().getByText('Presentation box', { exact: true }).waitFor()
    assert.equal(writes.filter(w => w[0].endsWith('quickbooks-invoice')).length, 0)
    await button('Use price and products').last().click()
    await button('Edit product').waitFor()
    assert.equal(writes.find(w => w[0].endsWith('quickbooks-invoice'))[2].invoice_id, '18')
    assert.equal(writes.find(w => w[0].endsWith('quickbooks-invoice'))[2].previous_value, 100.25)
    await button('Edit product').click()
    assert.equal(await page.getByLabel('Deal value', { exact: true }).last().isDisabled(), true)
    await button('Cancel').last().click()
    for (const width of [1440,390]) {
      await page.setViewportSize({ width, height: 980 })
      await button('Scan QuickBooks').scrollIntoViewIfNeeded()
      if (process.env.CRM_PREVIEW) await page.screenshot({ path: '../deal-' + width + '.png' })
      const panel = page.getByRole('dialog').first()
      assert.equal(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true)
    }
    assert.deepEqual(errors, [])
    console.log('Passed Deals list, price edit, scan, review, verified import, price lock and panel widths')
  } catch (error) {
    if (process.env.CRM_PREVIEW) await page.screenshot({path: '../deal-error.png'})
    console.error(errors.slice(0,4), (await page.locator('body').innerText()).slice(-800))
    throw error
  }
} finally {
  await browser.close()
  await server.close()
}
