import { describe, expect, it } from 'vitest'
import { priceAction, priceBody } from './dealPrice'
import { dealItem } from './dealLogic'

const deal = { total_value: '350.00', paid_amount: '100', deal_product: 'Foil cards' }

describe('Deal prices', () => {
  it('saves cents, the edited product and the old values on the same record', () => {
    expect(priceBody(deal, '  Gift cards ', '199,95', 'EUR')).toEqual({
      total_value: 199.95, currency: 'EUR', deal_product: 'Gift cards', previous_product: 'Foil cards', previous_value: 350,
    })
    expect(priceAction({ total_value: null, paid_amount: null })).toBe('crm.invoice.add_price')
    expect(priceBody({ total_value: null, paid_amount: null }, '', '', 'XXX')).toEqual({
      total_value: null, previous_value: null, previous_product: null, deal_product: null,
    })
  })

  it('rejects invalid numbers and totals smaller than money already received', () => {
    for (const bad of ['', '99.99', '1e5', '-500', '123.456', '10000000000']) expect(priceBody(deal, '', bad, 'GBP')).toBeNull()
    expect(priceBody(deal, '', '199', 'XXX')).toBeNull()
  })

  it('keeps verified payments intact while staff edit the product', () => {
    const invoice = { id: '18', number: 'X2', total: 350, paid: 350, currency: 'GBP', verified_at: '', balance: 0, applied: 350, sent: true, status: 'paid' as const,
      items: [{ name: 'Metal cards', quantity: 50, unit_price: 7, amount: 350 }] }
    for (const verified of [{ builder_paid_at: '2026-12-01' }, { qbo_invoice: invoice }]) {
      expect(priceAction({ ...deal, ...verified })).toBe('crm.invoice.edit_product')
      expect(priceBody({ ...deal, ...verified }, 'Box', '199', 'EUR')).toEqual({ deal_product: 'Box', previous_product: 'Foil cards' })
    }
    expect(dealItem({ ...deal, qbo_invoice: invoice })).toBe('Foil cards')
    expect(dealItem({ qbo_invoice: invoice, inquiry_type: 'general' })).toBe('Metal cards')
  })
})
