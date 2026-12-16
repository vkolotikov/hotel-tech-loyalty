import { addDays } from '../../workspace/lib/wallClock'

export const dimensions = ['channel','campaign','website','country','ad_group_id','keyword','product','status','order','payment','quality'] as const
export const measures = ['spend','leads','qualified','paid','revenue','profit','after_ads','estimated_profit','estimated_after_ads','roas','new','repeat','rate','cpl','cpql','cac','impressions','clicks','cpc','entries','quotes','proposals','refunds'] as const
export const currencyFields = new Set(['spend','revenue','profit','after_ads','estimated_profit','estimated_after_ads','cpl','cpql','cac','cpc','net_amount'])
export const healthMetrics = ['coverage','paid_coverage','missing_campaign','unattributed_paid','unverified','excluded','spend_days','upload_failures','sync_failures','duplicates','unknown_source','missing_net','missing_costs','estimated_orders'] as const
export const periods = ['today','yesterday','7','14','30','90','custom'] as const

export function windowOf(today: string, period: string, start: string, end: string) {
  if (period === 'custom') return { from:start, to:end }
  const to = period === 'yesterday' ? addDays(today,-1) : today
  return { from:addDays(to,1-(Number(period)||1)), to }
}

export function eligibleRange(from:string, to:string) {
  return Boolean(from && to && from <= to && addDays(from,365) >= to)
}

export type Numbers = Record<string,number|null>
export function alerts(health:Numbers) {
  return ['sync_failures','upload_failures','unattributed_paid','missing_campaign','unknown_source','unverified','missing_net','missing_costs']
    .filter(key=>(health[key] ?? 0)>0)
}
export type Summary = { currency:string, imports?:{brand:number,provider:string,state:string,through:string|null,rows:number|null}[], summary:Numbers, groups:({key:string,name?:string} & Numbers)[],
  health:Numbers, options:Record<string,string[]>, rates?:{date?:string}, total:number,
  records:{id:number,at:string,channel:string,status:string,product:string|null,campaign:string|null,revenue:number|null,profit:number|null,estimated_profit?:number|null}[] }
export type Touch = Record<string,string>
export type Detail = {id?:string, first?:Touch, last?:Touch, events?:Record<string,string>, quality:string, consent?:string,
  paid:boolean,currency:string, costs?:Numbers,net_amount?:number,profit?:number,excluded?:boolean}
export const costs = ['production','packaging','shipping','processing'] as const
export const siteKeys = ['host','country','property','measurement','container'] as const
export type Site = Partial<Record<typeof siteKeys[number],string>>
export type CostRule = Partial<Record<typeof costs[number] | 'product' | 'from' | 'percent' | 'currency',string>>
export type Profile = {sites:Site[], cost_rules?:CostRule[], select_brand?:boolean, connected:string[], currency?:string, collect_clicks:boolean, uploads:boolean,
  sync_daily?:boolean, enhanced?:boolean, meta_ready?:boolean, google_ready?:boolean, send_enabled?:boolean, google_ads?:string, meta?:string, login_account?:string,
  payment_received?:string, order_confirmed?:string, qualified_lead?:string, exclude_emails?:string[], exclude_google_costs?:string[]}

export const field = 'min-h-10 max-w-full rounded-lg border border-a-border bg-a-surface px-3 text-sm text-a-text focus-visible:outline-2 focus-visible:outline-a-accent'
export const action = 'min-h-10 rounded-full bg-a-accent px-4 text-sm font-semibold text-a-on-accent disabled:opacity-50 hover:bg-a-accent-deep'
export const ghost = 'min-h-10 rounded-full border border-a-border px-4 text-sm font-medium hover:bg-a-surface-2 disabled:opacity-50'
