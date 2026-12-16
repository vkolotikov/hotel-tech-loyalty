import { useEffect, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Cable, Globe, Plus, Trash2 } from 'lucide-react'
import { useBoot } from '../CrmProvider'
import { get, send } from '../lib/api'
import { brandParam } from '../lib/brand'
import { QueryState } from '../ui/QueryState'
import { Card } from '../ui/Card'
import { action, ghost, field, costs, type CostRule, siteKeys, windowOf, type Profile, type Site } from './logic'

const path = 'crm/marketing-profile'
const ids = ['google_ads','login_account','meta','qualified_lead','order_confirmed','payment_received'] as const
const providers = ['google_ads','analytics','gtm','meta'] as const

export function Connections() {
  const {t} = useTranslation()
  const query = useQuery({queryKey:['crm','marketing-profile',brandParam()],queryFn:()=>get<Profile>(path)})
  return <QueryState loading={query.isLoading} error={query.error} onRetry={()=>void query.refetch()}>
    {query.data?.select_brand ? <Card>{t('crm.marketing.select_brand')}</Card> : query.data &&
      <EditProfile profile={query.data} refresh={()=>query.refetch()} key={brandParam()}/>}
  </QueryState>
}

function EditProfile({profile,refresh}:{profile:Profile,refresh:()=>Promise<unknown>}) {
  const {t} = useTranslation()
  const {venue} = useBoot()
  const word = (k:string)=>t(`crm.marketing.${k}`)
  const [rules,setRules] = useState<CostRule[]>(profile.cost_rules ?? [])
  const [sites,setSites] = useState<Site[]>(profile.sites.length ? profile.sites : [{}])
  const [state,setState] = useState('')
  const [pending,setPending] = useState(false)
  const [range,setRange] = useState(windowOf(venue.today,'30','',''))
  useEffect(()=>{
    try {
      const result = sessionStorage.getItem('crm:marketing:response')
      if (!result) return
      sessionStorage.removeItem('crm:marketing:response')
      const {state,code,at} = JSON.parse(result)
      if (!state || !code || !at || Date.now()-at>600000) {setState(word('failed')); return}
      setPending(true)
      void send('post','crm/marketing-profile/connect',{state,code}).then(async()=>{
        await refresh()
        setState(word('saved'))
      }).catch(()=>setState(word('failed'))).finally(()=>setPending(false))
    } catch {setState(word('failed'))}
  },[refresh,t])
  async function connect(provider:string) {
    setPending(true)
    try {
      const result = await send<{url:string}>('post','crm/marketing-profile/connect',{provider})
      const auth = new URL(result.url)
      const nonce = auth.searchParams.get('state')
      if (!nonce || !['https://accounts.google.com','https://www.facebook.com'].includes(auth.origin)) throw new Error()
      sessionStorage.setItem('crm:marketing:state',nonce)
      window.location.assign(auth.href)
    } catch {setState(word('failed'));setPending(false)}
  }
  async function save(e:FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const f = new FormData(form)
    setPending(true)
    try {
      const current = Object.fromEntries(ids.map(k=>[k,f.get(k)||null]))
      await send('put','crm/marketing-profile',{...current,sites,cost_rules:rules,currency:f.get('currency'),collect_clicks:f.has('collect_clicks'),enhanced:f.has('enhanced'),
        uploads:f.has('uploads'),sync_daily:f.has('sync_daily'),disconnect:f.has('disconnect'),exclude_emails:String(f.get('exclude_emails')||'').split(',').map(s=>s.trim()).filter(Boolean),
        exclude_google_costs:String(f.get('exclude_google_costs')||'').split(',').map(s=>s.trim()).filter(Boolean),
        keys:{google_refresh:f.get('google_refresh')||null,meta_token:f.get('meta_token')||null}})
      for (const input of form.querySelectorAll<HTMLInputElement>('input[type=password]')) input.value=''
      await refresh()
      setState(word('saved'))
    } catch { setState(word('failed')) } finally {setPending(false)}
  }
  async function sync(provider:string,rows?:unknown) {
    setPending(true)
    try {
      const result = await send<{checked?:number,imported?:number,missing?:string[]}>('post','crm/marketing-profile/sync',{...range,provider,rows})
      setState(word(result.checked != null ? 'checked':'imported')+' · '+String(result.checked ?? result.imported)+
        (result.missing?.length ? ' · '+word('not_linked')+' '+result.missing.join(', ') : ''))
    } catch { setState(word('failed')) } finally {setPending(false)}
  }
  return <div className="space-y-4">
    <form className="space-y-4" onSubmit={save}>
      <Card title={word('sites')} description={word('sites_note')} icon={Globe} tone="accent"
        action={<button type="button" className={ghost} onClick={()=>setSites([...sites,{}])}><Plus size={16} className="inline"/> {word('add')}</button>}>
        {sites.map((site,index)=><div key={index} className="mb-3 grid items-end gap-2 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto]">
          {siteKeys.map(k=><label key={k} className="flex min-w-0 flex-col gap-1 text-xs text-a-text-2">{word(k)}
            <input className={field} value={site[k] ?? ''} required={k==='host'||k==='country'} maxLength={k==='country'?2:190}
              onChange={e=>setSites(sites.map((s,i)=>i===index ? {...s,[k]:k==='country'?e.target.value.toUpperCase():e.target.value.trim()}:s))}/>
          </label>)}
          <button type="button" className={ghost} title={word('remove')} aria-label={word('remove')} disabled={sites.length===1}
            onClick={()=>setSites(sites.filter((_,i)=>i!==index))}><Trash2 size={16}/></button>
        </div>)}
        <label className="inline-flex items-center gap-2 text-sm">{word('currency')}
          <select className={field} name="currency" defaultValue={profile.currency||'EUR'}>{['EUR','GBP','USD'].map(c=><option key={c}>{c}</option>)}</select></label>
      </Card>
      <Card title={word('cost_rules')} description={word('rules_note')}
        action={<button type="button" className={ghost} disabled={rules.length>=100}
          onClick={()=>setRules([...rules,{from:venue.today,currency:profile.currency ?? 'EUR'}])}><Plus size={16} className="inline"/> {word('add_rule')}</button>}>
        {rules.map((rule,i)=>{
          const change = (key:keyof CostRule,value:string)=>setRules(rules.map((r,j)=>i===j ? {...r,[key]:value} : r))
          return <fieldset key={i} className="mb-3 grid items-end gap-2 border-t border-a-border pt-3 sm:grid-cols-3 xl:grid-cols-5">
            <label className="flex min-w-0 flex-col gap-1 text-xs sm:col-span-2">{word('product')}
              <input required maxLength={160} className={field} value={rule.product ?? ''} onChange={e=>change('product',e.target.value)}/></label>
            <label className="flex min-w-0 flex-col gap-1 text-xs">{word('currency')}
              <select className={field} value={rule.currency} onChange={e=>change('currency',e.target.value)}>
                {['EUR','GBP','USD'].map(code=><option key={code}>{code}</option>)}</select></label>
            <label className="flex min-w-0 flex-col gap-1 text-xs">{word('from')}
              <input type="date" required className={field} value={rule.from} onChange={e=>change('from',e.target.value)}/></label>
            <button type="button" className={ghost} onClick={()=>setRules(rules.filter((_,j)=>j!==i))}>{word('remove')}</button>
            {([...costs,'percent'] as const).map(key=><label key={key} className="flex min-w-0 flex-col gap-1 text-xs">{word(key)}
              <input type="number" step="0.01" min="0" max={key==='percent'?100:99999999} required className={field}
                value={rule[key] ?? ''} onChange={e=>change(key,e.target.value)}/></label>)}
          </fieldset>
        })}
      </Card>
      <Card title={word('connections')} icon={Cable} description={word('credentials')}>
        <div className="mb-4 flex flex-wrap gap-2">
          {(['google','meta'] as const).map(provider=><button type="button" className={ghost} key={provider}
            disabled={pending || !profile.sites.length || !profile[provider==='google'?'google_ready':'meta_ready']}
            onClick={()=>void connect(provider)}>{word(provider==='google'?'google_connect':'meta_connect')}
            {profile.connected.includes(provider==='google'?'google_refresh':'meta_token') && ' · '+word('stored')}</button>)}
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {ids.map(k=><label key={k} className="flex flex-col gap-1 text-sm">{word(k)} ID
            <input className={field} name={k} defaultValue={profile[k]||''} inputMode="numeric" pattern="[0-9]+"/></label>)}
          {(['google_refresh','meta_token'] as const).map(k=><label key={k} className="flex flex-col gap-1 text-sm">{word(k)}
            <input className={field} name={k} type="password" autoComplete="new-password" placeholder={profile.connected.includes(k)?word('stored'):''}/></label>)}
          <label className="flex flex-col gap-1 text-sm">{word('exclude_google_costs')}
            <input name="exclude_google_costs" className={field} placeholder="1234567890/123456789"
              defaultValue={profile.exclude_google_costs?.join(', ')}/></label>
          <label className="flex flex-col gap-1 text-sm">{word('exclude_emails')}
            <input name="exclude_emails" className={field} defaultValue={profile.exclude_emails?.join(', ')}/></label>
        </div>
        <div className="mt-4 flex flex-wrap gap-4 text-sm">
          {(['sync_daily','collect_clicks','enhanced','uploads','disconnect'] as const).map(k=><label className="flex items-center gap-2" key={k}>
            <input type="checkbox" name={k} defaultChecked={k!=='disconnect' && profile[k]} disabled={k==='uploads' && !profile.send_enabled}/>{word(k)}</label>)}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
          <button className={action} disabled={pending}>{word('save')}</button>
          {!profile.google_ready && <span className="text-a-text-2">{word('setup_needed')}</span>}
          {!profile.send_enabled && <span className="text-a-text-2">{word('offline')}</span>}
        </div>
      </Card>
    </form>
    <div role="status" className="text-sm font-medium">{state}</div>
    <Card title={word('sync')} description={word('sync_note')} action={<Link className="text-sm text-a-accent" to="/crm/insights?tab=marketing">{word('title')}</Link>}>
      <div className="flex flex-wrap gap-2">
        {(['from','to'] as const).map(k=><input key={k} aria-label={word(k)} type="date" className={field} value={range[k]} onChange={e=>setRange({...range,[k]:e.target.value})}/>)}
        {providers.map(k=><button key={k} className={ghost} disabled={pending} onClick={()=>void sync(k)}>{word(k)}</button>)}
      </div>
      <label className="mt-4 flex flex-wrap gap-2 text-sm">{word('import')}
        <input type="file" accept=".json" disabled={pending} onChange={async e=>{
          const file=e.target.files?.[0]
          e.target.value=''
          if (!file) return
          try { if (file.size>2000000) throw new Error(); await sync('import',JSON.parse(await file.text())) } catch { setState(word('failed')) }
        }}/></label>
    </Card>
  </div>
}
