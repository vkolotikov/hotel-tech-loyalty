import type { DealRow } from './dealLogic'
import { amount } from '../leads/leadLogic'

type Priced = Pick<DealRow, 'total_value' | 'paid_amount' | 'deal_product' | 'builder_paid_at' | 'qbo_invoice'>

export function fixedPrice(deal: Pick<Priced, 'builder_paid_at' | 'qbo_invoice'>) {
  return !!deal.builder_paid_at || deal.qbo_invoice?.status === 'paid'
}

export function priceAction(deal: Priced) {
  if (fixedPrice(deal)) return 'crm.invoice.edit_product'
  return amount(deal.total_value) === null ? 'crm.invoice.add_price' : 'crm.invoice.edit_price'
}

/** Send the original values too so an old dialog cannot silently undo a newer edit or an import. */
export function priceBody(deal: Priced, product: string, value: string, currency: string) {
  const item = { deal_product: product.trim() || null, previous_product: deal.deal_product ?? null }
  if (fixedPrice(deal)) return item
  const clean = value.trim().replace(',', '.')
  if (clean && !/^\d{1,10}(?:\.\d{1,2})?$/.test(clean)) return null
  const total = clean ? Number(clean) : null
  if ((total ?? 0) < (amount(deal.paid_amount) ?? 0) || (total !== null && currency === 'XXX')) return null
  return { ...item, total_value: total, previous_value: amount(deal.total_value), ...(currency === 'XXX' ? {} : { currency }) }
}
