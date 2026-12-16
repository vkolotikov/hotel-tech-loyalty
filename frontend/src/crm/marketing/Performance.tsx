import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Activity, ArrowUpRight, ChartNoAxesCombined, ListFilter, Users } from 'lucide-react'
import { useBoot } from '../CrmProvider'
import { get, params } from '../lib/api'
import { brandParam } from '../lib/brand'
import { dateTime, money } from '../lib/format'
import { useRecords } from '../lib/useRecords'
import { QueryState } from '../ui/QueryState'
import { Card } from '../ui/Card'
import { alerts, currencyFields, dimensions, eligibleRange, field, ghost, healthMetrics, measures, periods, windowOf, type Summary } from './logic'

export function MarketingPerformance() {
  const { t,i18n } = useTranslation()
  const word = (k:string) => t(`crm.marketing.${k}`)
  const {venue,staff} = useBoot()
  const records = useRecords()
  const [period,setPeriod] = useState('30')
  const [start,setStart] = useState(windowOf(venue.today,'30','','').from)
  const [end,setEnd] = useState(venue.today)
  const [filters,setFilters] = useState<Record<string,string>>({})
  const [page,setPage] = useState(1)
  const [group,setGroup] = useState('channel')
  const [basis,setBasis] = useState('acquisition')
  const [touch,setTouch] = useState('last')
  const [currency,setCurrency] = useState('')
  const {from,to} = windowOf(venue.today,period,start,end)
  const valid = eligibleRange(from,to)
  const path = 'crm/marketing'+params({from,to,group,basis:basis==='payment_date'?'payment':basis,touch,currency,page,...filters})
  const query = useQuery({queryKey:['crm','marketing',brandParam(),path],queryFn:()=>get<Summary>(path),enabled:valid,staleTime:30000,refetchInterval:300000})
  const report = query.data
  const issues = report ? alerts(report.health) : []
  const fmt = (key:string,n:number|null|undefined) => n == null ? '—' : currencyFields.has(key) ? money(n,report?.currency ?? 'EUR',i18n.language)
    : n.toLocaleString(i18n.language)+(key==='roas'?'×':['rate','coverage','paid_coverage'].includes(key)?'%':'')
  function choice(key:string,value:string,set:(v:string)=>void,items:readonly string[]) {
    return <label className="flex min-w-0 flex-col gap-1 text-xs text-a-text-2">{word(key)}
      <select className={field} value={value} onChange={e=>{set(e.target.value); setPage(1)}}>
        {items.map(item=><option key={item} value={item}>{['EUR','GBP','USD'].includes(item) ? item : word(item || 'default_currency')}</option>)}
      </select>
    </label>
  }
  const head = 'px-3 py-3 text-right font-medium text-xs text-a-text-2 whitespace-nowrap'
  const cell = 'px-3 py-3 text-right tabular-nums whitespace-nowrap text-sm'
  const display = (k:string,v:string) => k === 'channel' || k === 'quality' ? word(v) : v
  const filter = (k:string,v:string) => { setFilters(prev=>({...prev,[k]:v})); setPage(1) }
  const trend = Math.max(1,...(report?.groups.map(r=>r.leads ?? 0) ?? []))
  return <div className="min-w-0 space-y-4">
    <Card title={word('title')} icon={ChartNoAxesCombined} tone="accent" description={word('model')}
      hint={report?.rates?.date ? 'ECB · '+report.rates.date : report?.currency}>
      <div className="flex flex-wrap items-end gap-3">
        {choice('period',period,setPeriod,periods)}
        {period==='custom' && <>
          <input type="date" aria-label={word('from')} className={field} value={start} onChange={e=>{setStart(e.target.value);setPage(1)}}/>
          <input type="date" aria-label={word('to')} className={field} value={end} onChange={e=>{setEnd(e.target.value);setPage(1)}}/>
        </>}
        {choice('basis',basis,setBasis,['acquisition','payment_date'])}
        {choice('touch',touch,setTouch,['first','last'])}
        {choice('group',group,setGroup,dimensions)}
        {choice('currency',currency,setCurrency,['','EUR','GBP','USD'])}
      </div>
      <details className="mt-3">
        <summary className="cursor-pointer text-sm font-semibold text-a-accent"><ListFilter className="mr-2 inline" size={16}/>{word('filters')} · {Object.values(filters).filter(Boolean).length}</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {dimensions.map(k=><label key={k} className="flex min-w-0 flex-col gap-1 text-xs text-a-text-2">{word(k)}
            <select className={field} value={filters[k] ?? ''} onChange={e=>filter(k,e.target.value)}>
              <option value="">{word('all')}</option>
              {Array.from(new Set([...(report?.options[k] ?? []),filters[k]].filter(Boolean))).map(v=><option key={v} value={v}>{v==='—' ? v : display(k,v)}</option>)}
            </select></label>)}
          <button className={ghost} onClick={()=>{setFilters({});setPage(1)}}>{word('reset')}</button>
        </div>
      </details>
      {!valid && <p role="alert" className="mt-3 text-sm">{word('range_error')}</p>}
    </Card>
    {valid && <QueryState loading={query.isLoading} error={query.error} onRetry={()=>void query.refetch()}>
      {report && <div className="min-w-0 space-y-4">
        {issues.length>0 && <Card icon={Activity} title={word('alerts')} description={word('alerts_note')}
          action={staff.can.manage_integrations && <Link className="text-sm font-semibold text-a-accent" to="/crm/integrations?tab=marketing">{word('connections')}</Link>}>
          <div role="status" className="flex flex-wrap gap-2">{issues.map(key=><span className="rounded-lg bg-a-surface-2 px-3 py-2 text-sm" key={key}>
            {word(key)} <strong className="ml-1 tabular-nums">{fmt(key,report.health[key])}</strong>
          </span>)}</div>
        </Card>}
        <Card title={word('comparison')} description={word('cost_scope')} padded={false}
          hint={<span className="hidden sm:inline">{from+' – '+to}</span>}>
          <div className="px-4 pt-3 text-xs text-a-text-2 sm:hidden">{from+' – '+to}</div>
          <div className="grid grid-cols-2 border-b border-a-border sm:grid-cols-3 xl:grid-cols-6">
            {['spend','leads','paid','revenue','after_ads','roas'].map(k=><div key={k} className="min-w-0 px-4 py-4">
              <div className="text-xs text-a-text-2">{word(k)}</div>
              <strong className="mt-1 block break-words text-xl tabular-nums">{fmt(k,report.summary[k])}</strong>
            </div>)}
          </div>
          {!!report.summary.estimated_orders && <div className="space-y-1 border-b border-a-border px-4 py-3 text-sm">
            <div className="flex flex-wrap gap-4">{['estimated_orders','estimated_profit','estimated_after_ads'].map(k=><span key={k}>
              {word(k)} <strong>{fmt(k,report.summary[k])}</strong></span>)}</div>
            <p className="text-xs text-a-text-2">{word('estimate_note')}</p>
          </div>}
          <div tabIndex={0} role="region" aria-label={word('comparison')} className="overflow-auto">
            <table className="w-full border-separate border-spacing-0">
              <thead><tr><th className="sticky left-0 z-10 bg-a-surface px-4 text-left text-xs text-a-text-2">{word(group)}</th>
                {measures.map(k=><th key={k} className={head}>{word(k)}</th>)}</tr></thead>
              <tbody>{report.groups.map(row=><tr key={row.key} className="hover:bg-a-surface-2">
                <th scope="row" className="sticky left-0 min-w-40 max-w-64 border-t border-a-border bg-a-surface px-4 py-3 text-left text-sm">
                  <button className="block w-full break-words text-left hover:text-a-accent" onClick={()=>{
                    if (group==='campaign') {
                      const [channel,...rest]=row.key.split(' · ')
                      setFilters({...filters,channel,campaign:rest.join(' · ')})
                      setPage(1)
                    } else filter(group,row.key)
                  }}>{row.name || display(group,row.key)}
                  {row.name && <span className="block text-xs font-normal text-a-text-2">{row.key}</span>}</button>
                  <div className="mt-2 h-1 rounded-full bg-a-surface-2"><div className="h-full rounded-full bg-a-accent" style={{width:100*(row.leads ?? 0)/trend+'%'}} /></div>
                </th>
                {measures.map(k=><td key={k} className={cell+' border-t border-a-border'}>{fmt(k,row[k])}</td>)}
              </tr>)}</tbody>
            </table>
          </div>
          {!report.groups.length && <div className="p-4 text-sm text-a-text-2">{word('empty')}</div>}
          <div className="border-t border-a-border px-4 py-3 text-xs text-a-text-2">{word('missing')}</div>
        </Card>
        <Card icon={Activity} title={word('health')} description={word('health_note')}>
          {report.imports?.map(item=><div key={item.brand+item.provider} className="mb-3 flex flex-wrap gap-2 border-b border-a-border pb-2 text-sm">
            <strong>{word(item.provider)} · #{item.brand}</strong>
            <span>{word('daily_'+item.state)}</span>
            {item.through && <span className="text-a-text-2">{word('through')} {item.through} · {item.rows} {word('rows')}</span>}
          </div>)}
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2 xl:grid-cols-3">
            {healthMetrics.map(k=><div key={k} className="flex justify-between gap-3 text-sm"><dt className="text-a-text-2">{word(k)}</dt><dd className="font-semibold tabular-nums">{fmt(k,report.health[k])}</dd></div>)}
          </dl>
        </Card>
        <Card icon={Users} title={word('records')} hint={String(report.total)} padded={false}>
          <div className="overflow-auto"><table className="w-full text-left text-sm"><thead><tr>
            {['lead','channel','campaign','product','status','revenue','profit','estimated_profit'].map(k=><th key={k} className="px-4 py-2 text-xs font-medium text-a-text-2">{word(k)}</th>)}
          </tr></thead><tbody>{report.records.map(r=><tr key={r.id} className="border-t border-a-border">
            <td className="whitespace-nowrap px-4 py-3"><Link className="font-semibold text-a-accent" to={records.href('lead',r.id)}>#{r.id} <ArrowUpRight size={14} className="inline"/></Link>
              <div className="text-xs text-a-text-2">{dateTime(r.at,i18n.language,venue.timezone)}</div></td>
            {[word(r.channel),r.campaign,r.product,r.status,fmt('revenue',r.revenue),fmt('profit',r.profit),fmt('estimated_profit',r.estimated_profit)].map((s,i)=><td key={i} className="px-4 py-2 tabular-nums">{s || '—'}</td>)}
          </tr>)}</tbody></table></div>
          {report.total>50 && <div className="flex justify-end gap-2 p-3"><button className={ghost} disabled={page===1} onClick={()=>setPage(page-1)}>{word('previous')}</button>
            <button className={ghost} disabled={page*50>=report.total} onClick={()=>setPage(page+1)}>{word('next')}</button></div>}
        </Card>
      </div>}
    </QueryState>}
  </div>
}
