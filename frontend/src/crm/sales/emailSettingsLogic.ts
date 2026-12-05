import { findModel } from '../../lib/aiModels'
import { failureOf } from '../lib/api'

/**
 * A brand's email-assistant settings (the server's EmailSettings, `crm/email-settings`; owner 2026-12-05: "more
 * control … more settings, more instructions, style … some AI model and high / extra high"). What each setting does,
 * what may be chosen and every limit are the server's: the answer carries them. The screens only decide what to offer,
 * what to send and which sentence to show, here, because the frontend tests render to a string.
 */
export const EFFORTS = ['low', 'medium', 'high', 'xhigh'] as const
export const SPEEDS = ['fast', 'standard'] as const
export const LENGTHS = ['as_instructed', 'brief', 'standard', 'detailed'] as const
export const FORMALITIES = ['as_customer', 'formal', 'neutral', 'friendly'] as const
export const GREETINGS = ['as_customer', 'first_name', 'title_surname'] as const
export const PRICE_POLICIES = ['state_supported', 'link_only', 'manager_only'] as const
/** The customer's own language, or one fixed language for every email (named by the browser, not by a bundle). */
export const CUSTOMER_LANGUAGE = 'customer'

export type Effort = (typeof EFFORTS)[number]
export type Speed = (typeof SPEEDS)[number]
export type Length = (typeof LENGTHS)[number]
export type Formality = (typeof FORMALITIES)[number]
export type Greeting = (typeof GREETINGS)[number]
export type PricePolicy = (typeof PRICE_POLICIES)[number]

export type EmailSettings = {
  model: string
  effort: Effort
  speed: Speed
  length: Length
  formality: Formality
  greeting: Greeting
  language: string
  price_policy: PricePolicy
  follow_up_after_days: number
  open_points_named: number
  closing_line: string
  always_mention: string
  never_say: string[]
}

/** A model the brand may choose, with the price of a million tokens in US dollars (the server's price table). */
export type ModelChoice = { id: string; input: number; output: number }

export type EmailSettingsLimits = {
  follow_up_after_days: [number, number]
  open_points_named: [number, number]
  closing_line: number
  always_mention: number
  never_say: number
  phrase: number
}

/** What GET and PUT crm/email-settings answer. */
export type EmailSettingsAnswer = {
  brand: { id: number; name: string }
  settings: EmailSettings
  defaults: EmailSettings
  options: {
    models: ModelChoice[]
    efforts: string[]
    speeds: string[]
    lengths: Record<string, [number, number] | null>
    formalities: string[]
    greetings: string[]
    languages: string[]
    price_policies: string[]
  }
  limits: EmailSettingsLimits
}

const KEYS = ['model', 'effort', 'speed', 'length', 'formality', 'greeting', 'language', 'price_policy', 'follow_up_after_days',
  'open_points_named', 'closing_line', 'always_mention', 'never_say'] as const satisfies readonly (keyof EmailSettings)[]

function same(a: unknown, b: unknown): boolean {
  return Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((value, index) => value === b[index]) : a === b
}

/** A line as the server keeps it: one line, no stray spaces. */
function tidy(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/**
 * The body of PUT crm/email-settings: only the settings that differ from what the server holds, because the server
 * changes only the settings a request names (another manager's change to another switch is kept).
 */
export function changes(form: EmailSettings, saved: EmailSettings): Partial<EmailSettings> {
  const next = { ...form, closing_line: tidy(form.closing_line), always_mention: tidy(form.always_mention) }
  return Object.fromEntries(KEYS.filter(key => !same(next[key], saved[key])).map(key => [key, next[key]])) as Partial<EmailSettings>
}

export function isDirty(form: EmailSettings, saved: EmailSettings): boolean {
  return Object.keys(changes(form, saved)).length > 0
}

/** How many settings are not at their default, for the card's count. */
export function changedFromDefault(settings: EmailSettings, defaults: EmailSettings): number {
  return KEYS.filter(key => !same(settings[key], defaults[key])).length
}

/** The options to offer: the server's, in its order, limited to those this screen has words for. */
export function offered<T extends string>(known: readonly T[], served: readonly string[] | undefined): T[] {
  const list = (served ?? []).filter((code): code is T => (known as readonly string[]).includes(code))
  return list.length ? list : [...known]
}

export type SettingsProblem = 'follow_up_after_days' | 'open_points_named' | 'closing_line' | 'always_mention' | 'never_say'

/** The fields the server would refuse as they stand (its limits, from the answer). */
export function problems(form: EmailSettings, limits: EmailSettingsLimits): SettingsProblem[] {
  const within = (value: number, [min, max]: [number, number]) => Number.isInteger(value) && value >= min && value <= max
  const out: SettingsProblem[] = []
  if (!within(form.follow_up_after_days, limits.follow_up_after_days)) out.push('follow_up_after_days')
  if (!within(form.open_points_named, limits.open_points_named)) out.push('open_points_named')
  if (tidy(form.closing_line).length > limits.closing_line) out.push('closing_line')
  if (tidy(form.always_mention).length > limits.always_mention) out.push('always_mention')
  if (form.never_say.length > limits.never_say || form.never_say.some(phrase => phrase.length < 2 || phrase.length > limits.phrase)) out.push('never_say')
  return out
}

export type PhraseRefusal = 'short' | 'long' | 'full' | 'known'

/** A phrase as it is kept: one line, without the quotation marks somebody typed around it. */
export function tidyPhrase(text: string): string {
  return tidy(text).replace(/^["'“”„«»\s]+|["'“”„«»\s]+$/g, '')
}

/** Why a phrase cannot be added to "never say" yet, or null. */
export function phraseRefusal(list: readonly string[], text: string, limits: Pick<EmailSettingsLimits, 'never_say' | 'phrase'>): PhraseRefusal | null {
  const phrase = tidyPhrase(text)
  if (list.length >= limits.never_say) return 'full'
  if (phrase.length < 2) return 'short'
  if (phrase.length > limits.phrase) return 'long'
  return list.some(other => other.toLowerCase() === phrase.toLowerCase()) ? 'known' : null
}

export function addPhrase(list: readonly string[], text: string, limits: Pick<EmailSettingsLimits, 'never_say' | 'phrase'>): string[] {
  return phraseRefusal(list, text, limits) ? [...list] : [...list, tidyPhrase(text)]
}

export function removePhrase(list: readonly string[], phrase: string): string[] {
  return list.filter(other => other !== phrase)
}

/**
 * A model's name: the chat picker's own label where its registry lists the model (lib/aiModels.ts), else the id read
 * as a name ("gpt-6.2-sol" is "GPT-6.2 Sol").
 */
export function modelLabel(id: string): string {
  const listed = findModel(id)?.label
  if (listed) return listed
  return id.split('-').map((part, index) => index === 0 ? part.toUpperCase() : /^\d/.test(part) ? part : part.charAt(0).toUpperCase() + part.slice(1))
    .join('-').replace(/-(?=[A-Z][a-z])/g, ' ')
}

/**
 * What a model costs beside the default one, as a factor of the price of its tokens (in and out together), rounded
 * as it is said: "4", "1.2", "0.1". Null for the default itself, an unknown price, or a difference under a tenth.
 */
export function costFactor(model: ModelChoice, base: ModelChoice | undefined): string | null {
  if (!base || model.id === base.id) return null
  const [mine, theirs] = [model.input + model.output, base.input + base.output]
  if (!(mine > 0) || !(theirs > 0)) return null
  const factor = mine / theirs
  if (Math.abs(factor - 1) < 0.1) return null
  return factor >= 10 ? String(Math.round(factor)) : String(Math.round(factor * 10) / 10)
}

export type ModelOption = { id: string; name: string; isDefault: boolean; factor: string | null }

/**
 * The models to offer, as the server lists them (the plan's, the default first): each with its name, whether it is
 * the default, and what it costs beside the default. A model the form holds that is no longer offered is listed too,
 * so the list always shows what is chosen.
 */
export function modelOptions(models: readonly ModelChoice[], defaultId: string, chosen: string): ModelOption[] {
  const base = models.find(model => model.id === defaultId)
  const listed = models.map(model => ({ id: model.id, name: modelLabel(model.id), isDefault: model.id === defaultId, factor: costFactor(model, base) }))
  return listed.some(model => model.id === chosen) ? listed : [...listed, { id: chosen, name: modelLabel(chosen), isDefault: chosen === defaultId, factor: null }]
}

/** Every whole number of a limit, for a list to choose from: [2, 14] is 2, 3 … 14. Nothing for a limit that is no range. */
export function range(limit: readonly [number, number] | undefined): number[] {
  if (!limit || !Number.isInteger(limit[0]) || !Number.isInteger(limit[1]) || limit[1] < limit[0] || limit[1] - limit[0] > 60) return []
  return Array.from({ length: limit[1] - limit[0] + 1 }, (_, index) => limit[0] + index)
}

/** A language's name in the reader's own language ("German", "Deutsch"); the code itself where the browser has no name. */
export function languageName(code: string, locale: string): string {
  try {
    const name = new Intl.DisplayNames([locale], { type: 'language' }).of(code)
    return name && name !== code ? name.charAt(0).toUpperCase() + name.slice(1) : code.toUpperCase()
  } catch {
    return code.toUpperCase()
  }
}

/** The server's refusals of a settings change that have a sentence of their own; null for any other failure. */
export function settingsErrorKey(error: unknown): string | null {
  const { code } = failureOf(error)
  if (code === 'model_not_allowed') return 'crm.sales.email_settings.errors.not_in_plan'
  if (code === 'email_setting_money') return 'crm.sales.email_settings.errors.money'
  if (code === 'email_setting_terms') return 'crm.sales.email_settings.errors.terms'
  return null
}

/**
 * Which model wrote a draft and how hard it thought, for "Sources used". Null for a draft from before this was
 * recorded; an effort this screen has no word for is left unsaid, never guessed.
 */
export function writtenBy(coverage: { model?: string | null; effort?: string | null }): { model: string; effort: Effort | null } | null {
  if (!coverage.model) return null
  const effort = (EFFORTS as readonly string[]).includes(coverage.effort ?? '') ? (coverage.effort as Effort) : null
  return { model: modelLabel(coverage.model), effort }
}
