/**
 * What a Set up tile says about its section (owner 2026-12-06, "logical easy understandable configuration"): a state's
 * dot, from the server's own answers. Pure, because the frontend tests render to a string; the words are the pages'.
 */
export type FactState = 'success' | 'pending' | 'neutral' | 'danger'

/** The month's AI spend: the server's percent of the allowance (none without a limit) and how it stands. */
export function usageFact(budget: { status: 'unlimited' | 'under' | 'warn' | 'over'; percent: number | null }): { percent: number | null; state: FactState } {
  const state: FactState = budget.status === 'over' ? 'danger' : budget.status === 'warn' ? 'pending' : budget.status === 'under' ? 'success' : 'neutral'
  return { percent: budget.status === 'unlimited' ? null : budget.percent ?? 0, state }
}

/** A thing that is on or off: on is green, off is grey. */
export function switchState(on: boolean): FactState {
  return on ? 'success' : 'neutral'
}

/** A list that should hold something: none yet waits for a person (amber), any is done. */
export function listState(count: number): FactState {
  return count > 0 ? 'success' : 'pending'
}
