import { failureOf } from '../lib/api'
import { errorKey } from '../lib/errors'
import { lessonErrorKey } from './lessonLogic'

export type ReplyCounts = { sent: number; replied: number; rate: number | null }
export const PAIRS = [['short', 'long'], ['one_question', 'other'], ['repeat', 'first']] as const
export type Group = (typeof PAIRS)[number][number]
export type Suggestion = {
  id: string; scope: 'all' | 'reply' | 'follow_up' | 'proposal' | 'knowledge'
  text: string; evidence: ReplyCounts
}
export type Report = {
  status: 'ready'; id: string; started_at: string
  total: ReplyCounts; groups: Record<Group, ReplyCounts>; checked: number; contacts: number; skipped: number
  insufficient?: boolean; suggestions: Suggestion[]
}
export type Learning = {
  brand: { id: number; name: string }; connected: boolean; days: number; window: number; limit: number; length: number
  run: Report | { status: 'queued' | 'running' | 'failed'; error?: string; id: string; started_at: string } | null
}

export function running(run: Learning['run'] | undefined): boolean {
  return run?.status === 'queued' || run?.status === 'running'
}

export function reviewPayload(brand: number, run: string, item: Suggestion, action: 'approve' | 'dismiss', text?: string) {
  if (action === 'approve' && item.scope === 'knowledge') throw new Error('Knowledge requires a reviewed answer')
  return { review_brand: brand, run, suggestion: item.id, action, ...(action === 'approve' && text !== undefined ? { text: text.trim() } : {}) }
}

export function learningError(error: unknown): string {
  const code = typeof error === 'string' ? error : failureOf(error).code
  if (code === 'ai_budget_used_up') return 'crm.errors.ai_budget_used_up'
  if (['mailbox_changed', 'review_changed', 'timeout', 'unreadable', 'access_changed', 'assistant_unavailable', 'ai_failed'].includes(code)) {
    return `crm.learning.errors.${code}`
  }
  return typeof error === 'string' ? 'crm.learning.errors.ai_failed' : lessonErrorKey(error) ?? errorKey(error)
}
