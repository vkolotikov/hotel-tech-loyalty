// Run with node scripts/crm-marketing.mjs from frontend. All responses are fixtures, including all QuickBooks and payment requests.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const brand = { id: 23, name: 'Studio' }
const staff = { id: 1, name: 'Maria', role: 'manager', can: { view_analytics: true, manage_integrations: true, manage_bot: true } }
const user = { id: 1, name: 'Maria', user_type: 'staff', language: 'en', organization_id: 19 }
const budget = { status: 'unlimited', percent: null }
const boot = { name: 'HexaTech CRM', organization: { id: 19, name: 'Studio', industry: 'retail' },
  brands: [brand], brand_id: 23, all_brands: true, accent: null, venue: { timezone: 'Europe/Riga', today: '2026-12-13', currency: 'EUR' },
  features: { chatbot: true, engagement: true }, ai: budget, staff, counts: { chats_waiting: 0, leads_new: 0, tasks_due: 0 }, setup: { complete: true, done: 6, total: 6 } }
const lead = { id: 41, guest_id: 12, brand_id: 23, pipeline_id: null, pipeline_stage_id: null, status: 'Confirmed', priority: 'Medium', source: 'chatbot',
  total_value: null, value_currency: 'GBP', assigned_to: 'Maria', next_task_type: null, next_task_due: null, next_task_notes: null,
  next_task_completed: false, fulfillment_stage: null, payment_status: null, paid_amount: null, created_at: '2026-11-01T09:00:00Z',
  guest: { id: 12, full_name: 'Ada Lovelace', company: 'Studio', email: 'ada@example.org' }, open_tasks: [], phone_calls_made: 0, emails_sent: 0 }
const fig = { count: 0, value: 0 }
const paged = { data: [], current_page: 1, total: 0, last_page: 1, meta: { current_page: 1, total: 0, last_page: 1 } }
const errors = []

const writes = []
const server = await createServer({ server: { host: '127.0.0.1', port: 5328, strictPort: true, open: false } })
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
    if (!pathname.includes('/api/')) return host === '127.0.0.1:5328' ? route.continue() : route.abort()
    const path = pathname.split('/v1/').pop().replace(/^admin\//, '')
    const input = req.postDataJSON()
    if (['POST','PUT','PATCH'].includes(req.method())) writes.push([path, searchParams.get('brand_id'), input])
    const data = {
      'crm/mail-settings':{ identity:{} }, 'integrations/messenger':{data:[]}, 'crm/intake-tokens':{data:[],limit:8}, 'lead-forms':[],
      'auth/me': { ...user, user, staff }, 'branding/theme': { theme: {} }, 'crm/bootstrap': boot, 'crm/bot-gaps': { data: [] }, 'crm/ai-usage': { budget },
      'crm/alerts': { items: [], count: 0 }, 'chatbot-config/behavior': { is_active: true },
      'deals/kpis': { total: 1, closed: fig, cancelled: fig, awaiting_payment: fig, design_needed: fig, in_production: fig, ready_to_ship: fig, completed_month: fig },
      deals: { ...paged, data: [lead], total: 1 }, 'inquiries/41': lead, tasks: paged, pipelines: [], 'crm-settings': {}, 'custom-fields': [],
      'inquiry-lost-reasons': [], 'guests/facets': {}, 'saved-views': [], 'chat-inbox-agents': [],
      'inquiries/41/attachments': paged, 'inquiries/41/activities': paged, 'inquiries/41/chat-history': { conversations: [] }, 'crm/leads/41/assistant': { results: {} },
    }
    const paid = { channel:'google_ads', campaign_id:'465', website:'shop.de', country:'DE', keyword:'metal cards', utm_campaign:'Business cards' }
    const totals = {spend:270,leads:17,qualified:9,paid:3,new:2,repeat:1,revenue:1490,profit:570,after_ads:300,roas:5.52,clicks:145}
    data['crm/marketing'] = {currency:'EUR',summary:totals,groups:[{key:'google_ads',...totals},{key:'google_organic',leads:6,paid:1}],
      options:{channel:['google_ads','google_organic']}, health:{coverage:94.1,paid_coverage:100,upload_failures:0,sync_failures:1,missing_net:2},
      imports:[{brand:23,provider:'meta',state:'stale',through:'2026-12-10',rows:0}],
      total:1,records:[{id:41,channel:'google_ads',campaign:'Business cards',product:'Metal',revenue:720,profit:245,status:'Confirmed',at:lead.created_at}]}
    data['crm/marketing-profile'] = {sites:[{host:'shop.de',country:'DE'}],connected:[],uploads:false,collect_clicks:false}
    data['crm/marketing-lead/41'] = {first:paid,last:paid,events:{quote_saved:lead.created_at},paid:true,currency:'EUR',profit:245,quality:'complete'}
    return route.fulfill({ json: data[path] ?? {} })
  })
  page.setDefaultTimeout(20000)
  try {
    const visit = async path => page.goto('http://127.0.0.1:5328/crm/'+path, {waitUntil:'domcontentloaded',timeout:90000})
    const capture = async name => {
      if (process.env.CRM_PREVIEW) await page.screenshot({path:process.env.CRM_PREVIEW+'/'+name+'.png',fullPage:true})
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false)
    }
    await visit('insights?tab=marketing')
    await page.getByText('Channel and campaign results',{exact:true}).first().waitFor()
    await page.getByText('#41').waitFor()
    await page.getByText('No successful import in 36 hours').waitFor()
    await page.getByText('Needs attention',{exact:true}).waitFor()
    await capture('marketing-desktop')
    await page.getByRole('button',{name:'Google Ads',exact:true}).click()
    await page.getByText('#41').waitFor()
    await page.getByText('#41').click()
    await page.getByText('Marketing attribution',{exact:true}).first().waitFor()
    await page.getByText('Attribution details').click()
    await capture('marketing-lead')
    await page.setViewportSize({width:390,height:860})
    await visit('insights?tab=marketing')
    await page.getByText('#41').waitFor()
    await capture('marketing-phone')
    await visit('integrations?tab=marketing')
    await page.getByText('Websites and properties',{exact:true}).first().waitFor()
    await page.getByRole('button',{name:'Add rule'}).click()
    const rule = page.locator('fieldset').filter({hasText:'Additional fee'})
    await rule.getByLabel('Product',{exact:true}).fill('Metal')
    for (const input of await rule.getByRole('spinbutton').all()) await input.fill('1.50')
    await page.getByRole('button',{name:'Save',exact:true}).first().click()
    await page.getByText('Saved',{exact:true}).waitFor()
    assert.equal(writes.filter(([path,brand])=>path==='crm/marketing-profile'&&brand==='23').length,1)
    const saved = writes.find(([path])=>path==='crm/marketing-profile')[2]
    assert.equal(saved.cost_rules[0].percent,'1.50')
    assert.equal(saved.cost_rules[0].product,'Metal')
    await capture('marketing-setup')
    assert.deepEqual(errors,[])
    console.log('Marketing report, filter, record and setup passed')
  } catch (error) {
    console.error(errors.slice(0,4),(await page.locator('body').innerText()).slice(-650))
    throw error
  }
} finally {
  await browser.close()
  await server.close()
}
