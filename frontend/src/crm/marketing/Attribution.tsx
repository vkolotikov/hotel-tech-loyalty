import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Compass } from 'lucide-react'
import { get, send } from '../lib/api'
import { brandParam } from '../lib/brand'
import { dateTime, money } from '../lib/format'
import { useBoot } from '../CrmProvider'
import { Card } from '../ui/Card'
import { action, costs, field, type Detail } from './logic'

export function Attribution({id}:{id:number}) {
  const {t,i18n} = useTranslation()
  const boot = useBoot()
  const word = (k:string) => t(`crm.marketing.${k}`)
  const path = 'crm/marketing-lead/'+id
  const query = useQuery({queryKey:['crm','marketing-lead',brandParam(),id],queryFn:()=>get<Detail>(path),retry:false})
  const [state,setState] = useState('')
  const data = query.data
  if (!data) return query.isError ? <p className="text-sm text-a-text-2">{word('failed')}</p> : null
  const currency = data.currency
  async function save(e:FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setState('saving')
    try {
      await send('put',`crm/marketing-lead/${id}`,{net_amount:f.get('net_amount'),currency,costs:Object.fromEntries(costs.map(k=>[k,f.get(k)]))})
      await query.refetch()
      setState('saved')
    } catch {setState('failed')}
  }
  return <Card className="mb-4" icon={Compass} title={word('attribution')} hint={word(data.excluded ? 'excluded' : data.quality)} tone="accent">
    <div className="grid gap-4 sm:grid-cols-2">
      {(['first','last'] as const).map(side=>{
        const item = data[side]
        return <div key={side} className="min-w-0 break-words">
          <div className="text-xs text-a-text-2">{word(side)}</div>
          <div className="mt-1 font-semibold">{word(item?.channel || 'unknown')}</div>
          <div className="text-sm">{[item?.country,item?.website,item?.campaign || item?.utm_campaign || item?.campaign_id,item?.keyword].filter(Boolean).join(' · ')}</div>
          <div className="text-xs text-a-text-2">{dateTime(item?.observed_at,i18n.language,boot.venue.timezone)}</div>
        </div>
      })}
    </div>
    <div className="mt-3 flex flex-wrap gap-2 text-xs">
      {Object.keys(data.events ?? {}).map(k=><span className="rounded-full bg-a-surface-2 px-2 py-1" key={k}>{word(k)}</span>)}
      {data.paid && <strong className="py-1">{word('profit')} · {money(data.profit,currency,i18n.language)}</strong>}
    </div>
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer font-medium text-a-accent">{word('details')}</summary>
      <dl className="mt-2 grid grid-cols-2 gap-3">
        {(['first','last'] as const).map(side=><div key={side} className="min-w-0 break-words">
          <dt className="font-semibold">{word(side)}</dt>
          {Object.entries(data[side] ?? {}).filter(([k])=>!['channel','observed_at'].includes(k)).map(([k,v])=>
            <dd key={k}><span className="text-a-text-2">{k.startsWith('utm_') ? k : word(k)} · </span>{v}</dd>)}
        </div>)}
      </dl>
      <div className="mt-3 text-xs text-a-text-2">{word('consent')} · {word(data.consent||'unknown')} · {data.id}</div>
    </details>
    {data.paid && boot.staff.can.manage_integrations && <details className="mt-3 text-sm">
      <summary className="cursor-pointer font-medium text-a-accent">{word('costs')} · {currency}</summary>
      <form className="mt-3 grid gap-2 sm:grid-cols-2" onSubmit={save}>
        {['net_amount',...costs].map(k=><label key={k} className="flex flex-col gap-1">{word(k)}
          <input required className={field} name={k} type="number" step="0.01" min={0} defaultValue={(k==='net_amount' ? data.net_amount : data.costs?.[k]) ?? ''}/>
        </label>)}
        <button className={action} disabled={state==='saving'}>{word('save')}</button>
        <span role="status">{state && word(state)}</span>
      </form>
    </details>}
  </Card>
}
