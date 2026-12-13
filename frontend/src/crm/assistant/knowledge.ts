import { failureOf } from '../lib/api'
import type { Tone as PillTone } from '../ui/StatTile'
import { orNull, wholeNumber } from './lists'
import type { DocumentStatus, DraftFaq, KnowledgeCategory, KnowledgeControls, KnowledgeItem, KnowledgeList, UseIn } from './types'

/**
 * The knowledge the assistant answers from (KnowledgeBaseController): the answers' filter, the forms of an answer and
 * a category, an answer's four controls (its markets, its channel, the pin and its dates: what the form sends and what
 * a row says of them), the documents' states, and the AI's drafts from pasted text. Lengths are the controller's. Pure.
 */
export const KNOWLEDGE_LIMITS = {
  question: 500,
  answer: 5000,
  keyword: 50,
  category: 120,
  description: 1000,
  sourceMin: 50,
  sourceMax: 20000,
  importMax: 50,
  fileBytes: 10 * 1024 * 1024,
} as const

/**
 * The files the server reads (KnowledgeBaseController::uploadDocument, round 2: `.doc` is refused — nothing could read
 * its text): PDF with selectable text, Word's .docx, and plain text.
 */
export const DOCUMENT_TYPES = ['pdf', 'docx', 'txt'] as const

/** The file picker's filter, from the same list. */
export const DOCUMENT_ACCEPT = DOCUMENT_TYPES.map(ext => `.${ext}`).join(',')

/** A category filter as the answers' toolbar holds it: every answer, those without a category, or one category. */
export type CategoryFilter = number | 'none' | null

/** The `<select>` value of a category filter, and back. */
export function categoryFilterOf(value: string): CategoryFilter {
  if (value === '') return null
  if (value === 'none') return 'none'
  const n = Number(value)
  return Number.isInteger(n) && n > 0 ? n : null
}

export type AnswerFilter = { key: 'search' | 'category' | 'expired'; value: string }

/** The active filters of the answers' list, as removable chips: the search, then the category, then "expired only". */
export function activeFilters(search: string, category: CategoryFilter, categories: readonly KnowledgeCategory[], expiredOnly = false): AnswerFilter[] {
  const out: AnswerFilter[] = []
  if (search.trim()) out.push({ key: 'search', value: search.trim() })
  if (category === 'none') out.push({ key: 'category', value: '' })
  else if (typeof category === 'number') {
    const name = categories.find(c => c.id === category)?.name
    if (name) out.push({ key: 'category', value: name })
  }
  if (expiredOnly) out.push({ key: 'expired', value: '' })
  return out
}

/** Whether an answer's dates hold on the venue's day: the server's reading; an answer it gave none for has no dates. */
export function inItsDates(item: KnowledgeItem): boolean {
  return item.validity !== 'expired' && item.validity !== 'upcoming'
}

/** How many answers there are and how many are used: switched on, and inside their dates. */
export function itemCounts(items: readonly KnowledgeItem[]): { total: number; active: number } {
  return { total: items.length, active: items.filter(i => i.is_active && inItsDates(i)).length }
}

/** How many answers' last day has passed: what the "Expired" chip counts and shows. */
export function expiredCount(items: readonly KnowledgeItem[]): number {
  return items.filter(item => item.validity === 'expired').length
}

/** The answers a search, a category and "expired only" leave, in the server's order (priority, then use). */
export function filterItems(items: readonly KnowledgeItem[], search: string, categoryId: number | 'none' | null, expiredOnly = false): KnowledgeItem[] {
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return items.filter(item => {
    if (expiredOnly && item.validity !== 'expired') return false
    if (categoryId === 'none' && item.category_id !== null) return false
    if (typeof categoryId === 'number' && item.category_id !== categoryId) return false
    if (words.length === 0) return true
    const text = `${item.question} ${item.answer} ${(item.keywords ?? []).join(' ')}`.toLowerCase()
    return words.every(word => text.includes(word))
  })
}

/**
 * What `GET knowledge/items?controls=1` answers, read the same way whichever shape came: the answers with what
 * their form offers and the venue's day, or the plain list (the full admin's shape) with nothing to offer.
 */
export function readList(data: KnowledgeItem[] | KnowledgeList | null | undefined): { items: KnowledgeItem[]; controls: KnowledgeControls | null; today: string | null } {
  if (Array.isArray(data)) return { items: data, controls: null, today: null }
  if (data && Array.isArray(data.items)) return { items: data.items, controls: data.controls ?? null, today: data.today ?? null }
  return { items: [], controls: null, today: null }
}

export interface ItemForm {
  question: string
  answer: string
  category_id: number | null
  keywords: string[]
  priority: string
  is_active: boolean
  /** The controls of 2026-12-05. Country codes; none is every market. */
  markets: string[]
  use_in: UseIn
  always_in_emails: boolean
  /** `YYYY-MM-DD` as the date box holds it, or empty for no first / last day. */
  valid_from: string
  valid_until: string
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const USES: readonly UseIn[] = ['all', 'email', 'chat']

export function itemForm(item?: KnowledgeItem | null, emailQuestion?: string): ItemForm {
  return {
    question: item?.question ?? emailQuestion ?? '',
    answer: item?.answer ?? '',
    category_id: item?.category_id ?? null,
    keywords: item?.keywords ?? [],
    priority: String(item?.priority ?? 0),
    is_active: item?.is_active ?? true,
    markets: cleanMarkets(item?.markets ?? []),
    use_in: !item && emailQuestion ? 'email' : USES.includes(item?.use_in as UseIn) ? (item?.use_in as UseIn) : 'all',
    always_in_emails: item?.always_in_emails === true,
    valid_from: DAY.test(item?.valid_from ?? '') ? String(item?.valid_from) : '',
    valid_until: DAY.test(item?.valid_until ?? '') ? String(item?.valid_until) : '',
  }
}

export type ItemProblem = 'question_required' | 'question_long' | 'answer_required' | 'answer_long' | 'dates_order'

export function itemProblems(form: ItemForm): ItemProblem[] {
  const out: ItemProblem[] = []
  if (!form.question.trim()) out.push('question_required')
  else if (form.question.trim().length > KNOWLEDGE_LIMITS.question) out.push('question_long')
  if (!form.answer.trim()) out.push('answer_required')
  else if (form.answer.trim().length > KNOWLEDGE_LIMITS.answer) out.push('answer_long')
  // Two days written the same way compare as text; the server refuses the same (valid_until before valid_from).
  if (DAY.test(form.valid_from) && DAY.test(form.valid_until) && form.valid_until < form.valid_from) out.push('dates_order')
  return out
}

/** The body of POST/PUT knowledge/items. */
export function itemPayload(form: ItemForm): Record<string, unknown> {
  return {
    question: form.question.trim(),
    answer: form.answer.trim(),
    category_id: form.category_id,
    keywords: form.keywords.map(k => k.trim().slice(0, KNOWLEDGE_LIMITS.keyword)).filter(Boolean),
    priority: wholeNumber(form.priority, 0, 1_000_000, 0),
    is_active: form.is_active,
  }
}

/**
 * The four controls of an answer, as POST/PUT knowledge/items takes them beside itemPayload(): the markets as codes
 * (none is every market), where it is used, the pin (never on an answer for the website chat alone: the server
 * refuses that pair) and the two days, each null when the box is empty.
 */
export function controlsPayload(form: ItemForm): Record<string, unknown> {
  return {
    markets: cleanMarkets(form.markets),
    use_in: form.use_in,
    always_in_emails: form.use_in !== 'chat' && form.always_in_emails,
    valid_from: DAY.test(form.valid_from) ? form.valid_from : null,
    valid_until: DAY.test(form.valid_until) ? form.valid_until : null,
  }
}

/** The form after "Use in" was chosen: an answer for the website chat alone cannot stay pinned to every email. */
export function withUseIn(form: ItemForm, next: UseIn): ItemForm {
  return { ...form, use_in: next, always_in_emails: next !== 'chat' && form.always_in_emails }
}

/** The choices of "Use in" the form shows: the three it has words for, less any the server no longer offers. */
export function useChoices(controls: KnowledgeControls | null): UseIn[] {
  const offered = controls?.use_in
  return Array.isArray(offered) && offered.length > 0 ? USES.filter(use => offered.includes(use)) : [...USES]
}

/** Country codes as the server keeps them: two letters, upper-case, each once, in the order given. */
export function cleanMarkets(codes: readonly unknown[]): string[] {
  const out: string[] = []
  for (const code of codes) {
    const clean = typeof code === 'string' ? code.trim().toUpperCase() : ''
    if (/^[A-Z]{2}$/.test(clean) && !out.includes(clean)) out.push(clean)
  }
  return out
}

/** How many markets one answer may name when the server did not say (KnowledgeItem::MARKETS_MAX). */
export const MARKETS_MAX = 40

/** A country's name in the person's language ("LV" → "Latvia", "Lettland"); the code itself where the browser has none. */
export function marketName(code: string, lang: string): string {
  return marketNamer(lang)(code)
}

function marketNamer(lang: string): (code: string) => string {
  let names: Intl.DisplayNames | null = null
  try {
    names = new Intl.DisplayNames([lang], { type: 'region' })
  } catch {
    names = null
  }
  return code => {
    try {
      return names?.of(code) ?? code
    } catch {
      return code
    }
  }
}

/** The countries the picker still offers: the server's list less the chosen ones, by name in the person's language. */
export function marketOptions(offered: readonly string[], chosen: readonly string[], lang: string): { code: string; name: string }[] {
  const name = marketNamer(lang)
  const taken = new Set(cleanMarkets(chosen))
  let compare = (a: string, b: string) => a.localeCompare(b)
  try {
    compare = new Intl.Collator(lang).compare
  } catch { /* the default order stands */ }
  return cleanMarkets(offered).filter(code => !taken.has(code)).map(code => ({ code, name: name(code) }))
    .sort((a, b) => compare(a.name, b.name) || a.code.localeCompare(b.code))
}

/** The chosen markets with one added: only a country the server offers, once, and never past the most it takes. */
export function addMarket(chosen: readonly string[], code: string, offered: readonly string[], max: number = MARKETS_MAX): string[] {
  const list = cleanMarkets(chosen)
  const [next] = cleanMarkets([code])
  if (!next || list.includes(next) || list.length >= max || !cleanMarkets(offered).includes(next)) return list
  return [...list, next]
}

/** An answer's markets in a pill: the first names, then how many more ("Latvia, Estonia +2"). */
export function marketsLabel(codes: readonly string[], lang: string, most = 2): string {
  const name = marketNamer(lang)
  const list = cleanMarkets(codes)
  const shown = list.slice(0, most).map(name).join(', ')
  return list.length > most ? `${shown} +${list.length - most}` : shown
}

/** A calendar day (`YYYY-MM-DD`) with its year, as the person's language writes it ("31 Dec 2026"): a date, never an instant. */
export function dayOf(ymd: string | null | undefined, lang: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd ?? '')
  if (!m) return ''
  const day = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  try {
    return new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(day)
  } catch {
    return `${m[1]}-${m[2]}-${m[3]}`
  }
}

/** What an answer's row says about its controls, in the order the pills stand. */
export type AnswerMark = 'markets' | 'email_only' | 'chat_only' | 'pinned' | 'expired' | 'upcoming'

/**
 * The marks of an answer's row: its markets, the one channel it is kept for, the pin (only where an email can read
 * it), and how its dates stand on the venue's day — the server's `validity`, never worked out here.
 */
export function answerMarks(item: KnowledgeItem): AnswerMark[] {
  const out: AnswerMark[] = []
  if (cleanMarkets(item.markets ?? []).length > 0) out.push('markets')
  if (item.use_in === 'email') out.push('email_only')
  if (item.use_in === 'chat') out.push('chat_only')
  if (item.always_in_emails === true && item.use_in !== 'chat') out.push('pinned')
  if (item.validity === 'expired') out.push('expired')
  if (item.validity === 'upcoming') out.push('upcoming')
  return out
}

export interface CategoryForm { name: string; description: string; priority: string; is_active: boolean }

export function categoryForm(category?: KnowledgeCategory | null): CategoryForm {
  return {
    name: category?.name ?? '',
    description: category?.description ?? '',
    priority: String(category?.priority ?? 0),
    is_active: category?.is_active ?? true,
  }
}

export function categoryValid(form: CategoryForm): boolean {
  const name = form.name.trim()
  return name.length > 0 && name.length <= KNOWLEDGE_LIMITS.category && form.description.trim().length <= KNOWLEDGE_LIMITS.description
}

export function categoryPayload(form: CategoryForm): Record<string, unknown> {
  return {
    name: form.name.trim(),
    description: orNull(form.description),
    priority: wholeNumber(form.priority, 0, 1_000_000, 0),
    is_active: form.is_active,
  }
}

/** A document's state as a pill's tone. */
export const DOCUMENT_TONE: Record<DocumentStatus, PillTone> = {
  pending: 'pending',
  processing: 'progress',
  completed: 'success',
  failed: 'danger',
}

/** Whether the server refused an upload for the file itself (a 422 on `file`: its type or its size). */
export function uploadRefused(error: unknown): boolean {
  const failure = failureOf(error)
  return failure.code === 'invalid' && !!failure.fields?.file
}

/** Why a chosen file would be refused before it is sent: its type or its size (10 MB). */
export function fileProblem(file: { name: string; size: number }): 'type' | 'size' | null {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  if (!(DOCUMENT_TYPES as readonly string[]).includes(ext)) return 'type'
  if (file.size > KNOWLEDGE_LIMITS.fileBytes) return 'size'
  return null
}

/** A file's size in the person's language: "820 KB", "2.4 MB". */
export function fileSize(bytes: number | null | undefined, lang: string): string {
  if (!bytes || bytes <= 0) return ''
  const units = ['byte', 'kilobyte', 'megabyte'] as const
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++ }
  try {
    return new Intl.NumberFormat(lang, { style: 'unit', unit: units[unit], unitDisplay: 'short', maximumFractionDigits: unit === 0 ? 0 : 1 }).format(value)
  } catch {
    return `${value.toFixed(unit === 0 ? 0 : 1)} ${['B', 'KB', 'MB'][unit]}`
  }
}

/** A draft as the review list holds it: ticked to import or not. */
export interface ReviewDraft extends DraftFaq { picked: boolean }

/** The AI's drafts, all ticked, keywords as the server takes them. */
export function reviewDrafts(items: readonly Partial<DraftFaq>[] | undefined): ReviewDraft[] {
  return (items ?? [])
    .filter(item => typeof item.question === 'string' && typeof item.answer === 'string')
    .map(item => ({
      question: String(item.question).slice(0, KNOWLEDGE_LIMITS.question),
      answer: String(item.answer).slice(0, KNOWLEDGE_LIMITS.answer),
      keywords: (item.keywords ?? []).map(k => String(k).trim().slice(0, KNOWLEDGE_LIMITS.keyword)).filter(Boolean),
      picked: true,
    }))
}

/** The ticked drafts with a question and an answer, at most 50 (bulk-import-faqs' limit). */
export function pickedDrafts(drafts: readonly ReviewDraft[]): DraftFaq[] {
  return drafts
    .filter(d => d.picked && d.question.trim() && d.answer.trim())
    .slice(0, KNOWLEDGE_LIMITS.importMax)
    .map(d => ({ question: d.question.trim(), answer: d.answer.trim(), keywords: d.keywords }))
}

/** The body of POST knowledge/bulk-import-faqs (no category: the server files them under "AI Generated"). */
export function importPayload(drafts: readonly ReviewDraft[], categoryId: number | null): Record<string, unknown> {
  return { category_id: categoryId, items: pickedDrafts(drafts) }
}

/** Whether a pasted text is long enough, and not too long, to draft from. */
export function sourceUsable(text: string): boolean {
  const n = text.trim().length
  return n >= KNOWLEDGE_LIMITS.sourceMin && n <= KNOWLEDGE_LIMITS.sourceMax
}
