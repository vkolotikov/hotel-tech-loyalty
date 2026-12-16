// Load once on a public page. Call setConsent again on every change from the site's consent manager.
const lifetime = 30 * 86400000;
const key = 'hx.acquisition.v1';
const fields = ['utm_source','utm_medium','utm_campaign','utm_id','utm_content','utm_term','campaign_id','ad_id','ad_group_id'];
const clickKeys = ['gclid','gbraid','wbraid','msclkid','fbclid'];
const builder = 'https://builder.fds-cards.co.uk';
const hostname = url => { try { return new URL(url).hostname.toLowerCase().replace(/^www\./,''); } catch { return ''; } };
const safe = v => typeof v === 'string' && /^[\p{L}\p{N}][\p{L}\p{N} ,._|/+&()'-]{0,119}$/u.test(v);
export function snapshot(url, ref, at, previous, language, width) {
    const page = new URL(url);
    const website = hostname(url);
    const source = hostname(ref);
    const referrer = ![website,hostname(builder),'checkout.stripe.com'].includes(source) ? source : '';
    const query = page.searchParams;
    const details = Object.fromEntries(fields.map(k=>[k,query.get(k)]).filter(([,v])=>safe(v)));
    const evidence = ['gclid','gbraid','wbraid'].some(k=>query.get(k)) ? 'google_click' :
        query.get('msclkid') ? 'bing_click' : details.utm_source ? 'utm' : referrer ? 'referrer' : null;
    const campaign_id = details.utm_id || details.campaign_id;
    const landing = /^\/[a-z_/-]{0,144}$/i.test(page.pathname) && !/^\/(pay|account|admin|orders?|quote|reset|login|api|confirmation|checkout)(\/|$)/i.test(page.pathname) ? page.pathname : undefined;
    const touch = { ...details, campaign_id, website, referrer, landing, language, evidence,
        device: width < 720 ? 'mobile' : width < 1100 ? 'tablet' : 'desktop', observed_at: new Date(at).toISOString() };
    if (!evidence && query.get('fbclid')) touch.channel = 'social';
    const fresh = t => t?.website === website && Date.parse(t.observed_at) > at-lifetime && Date.parse(t.observed_at) <= at;
    const saved = fresh(previous?.last) ? previous.last : null;
    const newArrival = evidence && !['next','back','load','direct'].includes(details.utm_source?.toLowerCase())
        && !/\/(pay|orders?|quotes?|confirmation|checkout|reminder)(\/|$)/i.test(page.pathname)
        && !(saved && details.utm_medium === 'email' && /reminder|payment|quote/i.test(details.utm_campaign ?? ''));
    return { analytics:true, first:fresh(previous?.first) ? previous.first : saved || touch, last:newArrival ? touch : saved || touch };
}

function publicCampaign(t) {
    if (!t) return null;
    const source = t.utm_source?.toLowerCase();
    const paid = /^(cpc|ppc|paid|paid[ _-]?social|paid[ _-]?search|display|cpm)$/i.test(t.utm_medium || '');
    const channel = t.evidence === 'google_click' || (paid && ['google','adwords','googleads'].includes(source)) ? 'google'
        : paid && ['facebook','instagram','fb','ig','meta'].includes(source) ? 'meta'
        : paid && ['openai','chatgpt','chatgpt.com'].includes(source) ? 'chatgpt'
        : t.utm_medium === 'email' ? 'email'
        : !source && /^google\.(?:com|[a-z]{2}|co\.uk)$/.test(t.referrer) ? 'organic'
        : t.referrer ? 'referral' : null;
    if (!channel) return null;
    const id = v => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(v) ? v : null;
    return { channel, campaign_id:id(t.campaign_id), ad_group_id:id(t.ad_group_id), ad_id:id(t.ad_id || (/^\d+$/.test(t.utm_content) ? t.utm_content : null)),
        evidence:'handoff', observed_at:t.observed_at };
}

export function installAcquisition(site, expectedHost) {
    if (typeof window === 'undefined' || hostname(location.href) !== expectedHost || window.hxAcquisition) return;
    const href = location.href, ref = document.referrer, at = Date.now();
    let current, privateClicks;
    const read = () => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
    const prepare = link => {
        if (!link?.href) return;
        let u;
        try { u = new URL(link.href); } catch { return; }
        if (!site || u.origin !== builder || u.username || u.password ||
            !/^\/(?:(?:en|de|es|fr|it|ru|lv|us|et|eu)\/)?(?:v2|digital|parker|plastic-cards)?\/?$/.test(u.pathname)) return;
        for (const k of [...u.searchParams.keys()]) if (clickKeys.includes(k.toLowerCase())) u.searchParams.delete(k);
        u.searchParams.set('fds_site',site);
        if (!current) {
            for (const k of [...fields,'fds_attribution','fds_entry','_gl']) u.searchParams.delete(k);
            const decision = u.searchParams.get('fds_consent');
            if (decision?.includes('a')) u.searchParams.set('fds_consent',decision.replace('a','') || 'n');
        } else {
            const decision = u.searchParams.get('fds_consent') || '';
            u.searchParams.set('fds_consent','a'+decision.replace(/[^mo]/g,''));
            // Only public catalogue slugs. Never forward a query string, order or return path.
            if (current.last.landing && /^\/[a-z_/-]{0,144}$/i.test(current.last.landing)
                && !/\/(account|admin|orders?|pay|quote|checkout|confirmation|reset|login|api|c)(\/|$)/i.test(current.last.landing)) {
                u.searchParams.set('fds_entry',current.last.landing);
            } else u.searchParams.delete('fds_entry');
            const touches = [publicCampaign(current.first),publicCampaign(current.last)].filter(Boolean);
            if (touches.length && !u.searchParams.has('fds_attribution')) u.searchParams.set('fds_attribution',JSON.stringify({version:1,touches}));
            for (const k of fields) if (safe(current.last[k])) u.searchParams.set(k,current.last[k]);
        }
        link.href = u.href;
    };
    window.hxAcquisition = {
        setConsent(analytics, adUserData = false, collectClicks = false) {
            current = analytics === true ? snapshot(href,ref,at,read(),document.documentElement.lang,window.innerWidth) : null;
            privateClicks = null;
            if (current && adUserData === true && collectClicks === true) {
                const q = new URL(href).searchParams;
                privateClicks = Object.fromEntries(clickKeys.map(k=>[k,q.get(k)]).filter(([,v])=>v && /^[A-Za-z0-9._~-]{6,320}$/.test(v)));
            }
            try { if (current) localStorage.setItem(key,JSON.stringify(current)); else localStorage.removeItem(key); } catch {}
            document.querySelectorAll('a[href]').forEach(prepare);
        },
        campaign() { return current ? Object.fromEntries(fields.filter(k=>safe(current.last[k])).map(k=>[k,current.last[k]])) : {}; },
        lead(event = 'contact_submitted') {
            if (!current || Date.now()-at >= lifetime) return { analytics:false, events:[event] };
            return {...current, events:[event], ...(privateClicks ? {ad_user_data:true, clicks:privateClicks} : {})};
        },
    };
    document.addEventListener('click', e=>prepare(e.target?.closest?.('a[href]')), true);
    window.addEventListener('message', e=>{
        if (!site || e.origin !== builder || !e.source || e.data?.type !== 'fds:acquisition-request') return;
        if (![...document.querySelectorAll('iframe')].some(frame=>frame.contentWindow === e.source)) return;
        e.source.postMessage({type:'fds:acquisition',site,context:current},builder);
    });
}
