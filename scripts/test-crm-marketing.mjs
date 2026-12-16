import test from 'node:test'
import assert from 'node:assert/strict'
import {installAcquisition,snapshot} from '../public/crm-attribution.mjs'

const now = Date.now()
const host = 'shop.de'
const website = 'https://shop.de/'
const builder = 'https://builder.fds-cards.co.uk'
const arrival = website+'cards?utm_source=google&utm_medium=cpc&utm_id=42&utm_term=metal+cards&ad_group_id=32&gclid=synthetic-click'
const view = (url,previous,at=now) => snapshot(url,'',at,previous,'de',500)

test('Google ad, direct return and payment reminder retain the initial visit',()=>{
    const first = view(arrival)
    assert.equal(first.last.evidence,'google_click')
    assert.equal(first.last.utm_term,'metal cards')
    assert.equal(first.first.landing,'/cards')
    assert.equal(JSON.stringify(first).includes('synthetic-click'),false)
    const direct = view(website,first,now+40000)
    assert.deepEqual(direct,first)
    const reminder = view(website+'en/quote/private?utm_medium=email&utm_source=crm',direct,now+45000)
    assert.deepEqual(reminder,first)
    const second = view(website+'?utm_source=linkedin&utm_medium=paid_social&utm_id=71',direct,now+50000)
    assert.equal(second.first.campaign_id,'42')
    assert.equal(second.last.campaign_id,'71')
    assert.equal(view(website,second,now+31*86400000).last.campaign_id,undefined)
})

test('organic referrer keeps hostname only, navigation and payment paths are redacted',()=>{
    const search=snapshot(website,'https://www.google.de/search?q=private',now,null,'de',1400)
    assert.equal(search.first.referrer,'google.de')
    assert.equal(search.first.evidence,'referrer')
    assert.equal(JSON.stringify(search).includes('private'),false)
    assert.equal(view(website+'pay/private?utm_source=next').first.landing,undefined)
    assert.equal(view(website+'?utm_source=back',search).last.referrer,'google.de')
})

test('consent, bounded handoff, iframe origin, click permission and revocation',()=>{
    const link={href:builder+'/de/v2?gclid=synthetic-click'}
    const unrelated={href:'https://outside.test/'}
    const sent=[]
    const frame={contentWindow:{postMessage:(data,origin)=>sent.push({data,origin})}}
    const handlers={}
    const storage=new Map()
    globalThis.location=new URL(arrival)
    globalThis.document={documentElement:{lang:'de'},referrer:'',querySelectorAll:s=>s==='iframe'?[frame]:[link,unrelated],addEventListener:()=>{}}
    globalThis.window={innerWidth:1350,addEventListener:(k,fn)=>handlers[k]=fn}
    globalThis.localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}
    installAcquisition('fds-de',host)
    const api=window.hxAcquisition
    api.setConsent(false)
    assert.equal(storage.size,0)
    assert.equal(api.lead().analytics,false)
    api.setConsent(true)
    const dest=new URL(link.href)
    assert.equal(dest.searchParams.get('utm_term'),'metal cards')
    assert.equal(dest.searchParams.get('fds_site'),'fds-de')
    assert.equal(dest.searchParams.get('fds_entry'),'/cards')
    assert.equal(JSON.parse(dest.searchParams.get('fds_attribution')).touches[0].channel,'google')
    assert.equal(dest.searchParams.has('gclid'),false)
    assert.equal(unrelated.href,'https://outside.test/')
    assert.equal(api.lead().clicks,undefined)
    api.setConsent(true,true,false)
    assert.equal(api.lead().clicks,undefined)
    api.setConsent(true,true,true)
    assert.equal(api.lead().clicks.gclid,'synthetic-click')
    const message={origin:builder,source:frame.contentWindow,data:{type:'fds:acquisition-request'}}
    handlers.message({...message,origin:'https://outside.test'})
    handlers.message({...message,source:{}})
    assert.equal(sent.length,0)
    handlers.message(message)
    assert.equal(sent[0].origin,builder)
    assert.equal(JSON.stringify([sent,[...storage],link]).includes('synthetic-click'),false)
    api.setConsent(false)
    assert.equal(storage.size,0)
    assert.equal(api.lead().clicks,undefined)
    assert.equal(new URL(link.href).searchParams.has('fds_attribution'),false)
    assert.equal(new URL(link.href).searchParams.has('fds_entry'),false)
})
