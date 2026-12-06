import { describe, expect, it } from 'vitest'
import { listState, switchState, usageFact } from './setupFacts'

describe('setup facts', () => {
  it('reads the month\'s AI spend as the server answered it', () => {
    expect(usageFact({ status: 'under', percent: 12 })).toEqual({ percent: 12, state: 'success' })
    expect(usageFact({ status: 'warn', percent: 84 })).toEqual({ percent: 84, state: 'pending' })
    expect(usageFact({ status: 'over', percent: 103 })).toEqual({ percent: 103, state: 'danger' })
    expect(usageFact({ status: 'unlimited', percent: null })).toEqual({ percent: null, state: 'neutral' })
    expect(usageFact({ status: 'under', percent: null })).toEqual({ percent: 0, state: 'success' })
  })

  it('colours a switch and a list', () => {
    expect(switchState(true)).toBe('success')
    expect(switchState(false)).toBe('neutral')
    expect(listState(0)).toBe('pending')
    expect(listState(3)).toBe('success')
  })
})
