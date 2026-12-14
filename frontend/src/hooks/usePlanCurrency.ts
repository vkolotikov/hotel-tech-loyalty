import { useState } from 'react'
import { planCurrency, type PlanCurrency } from '../pages/planPrices'

const KEY = 'hexatech.planCurrency'

export function usePlanCurrency() {
  const [currency, setCurrency] = useState<PlanCurrency>(() => {
    try { return planCurrency(localStorage.getItem(KEY)) } catch { return 'GBP' }
  })
  const selectCurrency = (next: PlanCurrency) => {
    setCurrency(next)
    try { localStorage.setItem(KEY, next) } catch { /* Still usable with site storage disabled. */ }
  }
  return { currency, selectCurrency }
}
