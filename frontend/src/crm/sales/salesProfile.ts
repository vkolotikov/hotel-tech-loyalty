/**
 * A brand's business profile (the server's SalesProfile, `crm/sales-profile`) and the capture that suggests values for
 * it (`crm/sales-profile/capture`). Round 6 (owner 2026-12-05, "the logic how details are filled"): the profile is one
 * editor — every field in sight, a save from anywhere — and these are its decisions, pure, because the frontend tests
 * render to a string: a field's state, a group's progress, which suggestions wait, what a save sends.
 */
export const GROUPS = ['company', 'market', 'services'] as const
export type Group = (typeof GROUPS)[number]

export type Fields = Record<string, string>

export type Evidence = { type: 'website' | 'web' | 'attachment' | 'knowledge_answer' | 'knowledge_document'; title: string; url?: string }
export type Suggestion = { value: string; sources: Evidence[] }
export type Capture = {
  id: string
  status: 'queued' | 'running' | 'ready' | 'failed'
  fields?: Record<string, Suggestion>
  pages?: { title: string; url: string }[]
  warnings?: string[]
  error?: string | null
}
export type Limits = { count: number; each_bytes: number; total_bytes: number; extensions: string[] }
export type CaptureData = { capture: Capture | null; limits: Limits }
export type Sources = { website: string; search: boolean; knowledge?: boolean; name: string; files: File[] }

export type Profile = {
  brand: { id: number; name: string }
  steps: Record<Group, string[]>
  fields: Fields
  manual: Fields
  shareable?: string[]
  shared_fields?: string[]
  knowledge?: { answers: number; documents: number }
  inherited: Fields
  defaults?: Fields
  sources: Record<string, Evidence[]>
  revision: number
}

/**
 * What a person changed and has not saved: the fields they touched, which facts the website chat may tell, the
 * revision and the shared goal the editing started from (the server refuses a save over a newer one), the capture
 * a used suggestion came from (so the server keeps its sources) and the fields whose suggestion was taken (it stops
 * being offered, also when the person then words it their own way).
 */
export type Draft = { fields: Fields; revision: number; originalGoal: string; shared: string[]; captureId?: string; taken: string[] }

export const isCapturing = (capture: Capture | null | undefined) => capture?.status === 'queued' || capture?.status === 'running'

export function websiteAddress(input: string): string {
  const trimmed = input.trim()
  if (!trimmed) return ''
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
}

export function validWebsite(value: string): boolean {
  try {
    const address = new URL(value)
    return (address.protocol === 'https:' || address.protocol === 'http:') && Boolean(address.hostname)
      && !address.username && !address.password && !/\s/.test(value)
  } catch {
    return false
  }
}

export function effectiveValue(profile: Profile, draft: Fields, key: string): string {
  return draft[key]?.trim() || profile.inherited[key] || profile.defaults?.[key] || (key === 'name' ? profile.brand.name : '')
}

export function editedFields(edited: Fields, saved: Fields): Fields {
  return Object.fromEntries(Object.entries(edited).filter(([key, value]) => value.trim() !== (saved[key] ?? '')))
}

export function missingSuggestions(profile: Profile, draft: Fields, suggestions: Record<string, Suggestion>): Fields {
  return Object.fromEntries(Object.entries(suggestions)
    .filter(([key]) => !effectiveValue(profile, draft, key))
    .map(([key, finding]) => [key, finding.value]))
}

/* ── The editor ─────────────────────────────────────────────────────────────────────────────────────────────────── */

/** The editing as it starts: nothing changed, the saved choice of shared facts. */
export function startDraft(profile: Profile): Draft {
  return { fields: {}, revision: profile.revision, originalGoal: profile.manual.goal ?? '', shared: [...(profile.shared_fields ?? [])], taken: [] }
}

/**
 * The editing after fields were typed or a suggestion was used: `captureId` then names the capture it came from, and
 * those fields' suggestions count as taken.
 */
export function withFields(draft: Draft | null, profile: Profile, values: Fields, captureId?: string): Draft {
  const base = draft ?? startDraft(profile)
  return {
    ...base, fields: { ...base.fields, ...values }, captureId: captureId ?? base.captureId,
    taken: captureId ? [...new Set([...base.taken, ...Object.keys(values)])] : base.taken,
  }
}

/** The editing after a fact was switched on or off for the website chat. */
export function withShared(draft: Draft | null, profile: Profile, key: string, on: boolean): Draft {
  const base = draft ?? startDraft(profile)
  const rest = base.shared.filter(item => item !== key)
  return { ...base, shared: on ? [...rest, key] : rest }
}

/** What the fields hold on screen: the saved CRM values under what was typed since. */
export function draftFields(profile: Profile, draft: Draft | null): Fields {
  return { ...profile.manual, ...draft?.fields }
}

/** The facts whose "tell the website chat" switch differs from what is saved. */
export function sharedChanges(shared: readonly string[], saved: readonly string[]): string[] {
  return [...shared.filter(key => !saved.includes(key)), ...saved.filter(key => !shared.includes(key))]
}

/** How many things wait for Save: each changed field and each switch that moved. Zero is "nothing to save". */
export function unsavedCount(profile: Profile, draft: Draft | null): number {
  if (!draft) return 0
  return Object.keys(editedFields(draft.fields, profile.manual)).length + sharedChanges(draft.shared, profile.shared_fields ?? []).length
}

export type FieldState = 'edited' | 'filled' | 'planner' | 'brand' | 'empty'

/**
 * A field's state mark: changed and not saved; holding the CRM's own value; empty here and so read from Content
 * Planner; empty here and read from the brand's own record (its name, address and description); or empty.
 */
export function fieldState(profile: Profile, draft: Draft | null, key: string): FieldState {
  if (draft && key in editedFields(draft.fields, profile.manual)) return 'edited'
  if (draftFields(profile, draft)[key]?.trim()) return 'filled'
  if (profile.inherited[key]) return 'planner'
  return profile.defaults?.[key] || (key === 'name' && profile.brand.name) ? 'brand' : 'empty'
}

/** Every field of the profile, in the groups' order. */
export function profileKeys(profile: Profile): string[] {
  return GROUPS.flatMap(group => profile.steps[group] ?? [])
}

/** A group's fields as shown: the shared conversation goal is the website chat's, and shows only with that feature. */
export function shownKeys(profile: Profile, group: Group, chatbot: boolean): string[] {
  return (profile.steps[group] ?? []).filter(key => key !== 'goal' || chatbot)
}

/** Every field the editor shows, in order: what "16/16" counts (an organisation without the chat has no goal to fill). */
export function countedKeys(profile: Profile, chatbot: boolean): string[] {
  return GROUPS.flatMap(group => shownKeys(profile, group, chatbot))
}

/** How many of the fields hold something the assistant can use (a CRM value, Content Planner's or the brand's own). */
export function progress(profile: Profile, draft: Draft | null, keys: readonly string[]): { filled: number; total: number; percent: number } {
  const fields = draftFields(profile, draft)
  const filled = keys.filter(key => Boolean(effectiveValue(profile, fields, key))).length
  return { filled, total: keys.length, percent: keys.length ? Math.round((filled / keys.length) * 100) : 0 }
}

/** The first field, in the editor's order, that holds nothing the assistant can use: where "what is missing" leads. */
export function firstEmpty(profile: Profile, draft: Draft | null, keys: readonly string[]): string | null {
  const fields = draftFields(profile, draft)
  return keys.find(key => !effectiveValue(profile, fields, key)) ?? null
}

/** The suggestions of a finished capture a person may use: none while it runs, none for a reader, no goal without the chat. */
export function offeredSuggestions(capture: Capture | null | undefined, canEdit: boolean, chatbot: boolean): Record<string, Suggestion> {
  if (!canEdit || capture?.status !== 'ready') return {}
  return Object.fromEntries(Object.entries(capture.fields ?? {}).filter(([key]) => chatbot || key !== 'goal'))
}

/**
 * The suggestions still waiting for a decision, in the profile's order: those that say something else than the field
 * holds now (the saved text, Content Planner's, or what was typed) and were not taken in this editing. One a manager
 * dismissed is no longer in the capture at all: that is the server's, for everyone.
 */
export function pendingSuggestions(profile: Profile, draft: Draft | null, suggestions: Record<string, Suggestion>): [string, Suggestion][] {
  const fields = draftFields(profile, draft)
  const order = profileKeys(profile)
  return Object.entries(suggestions)
    .filter(([key, suggestion]) => !draft?.taken.includes(key) && suggestion.value.trim() !== effectiveValue(profile, fields, key))
    .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
}

/** "Fill the empty ones": the waiting suggestions for fields that hold nothing at all. A filled field is never touched. */
export function emptyFills(profile: Profile, draft: Draft | null, suggestions: Record<string, Suggestion>): Fields {
  return missingSuggestions(profile, draftFields(profile, draft), Object.fromEntries(pendingSuggestions(profile, draft, suggestions)))
}

/**
 * How a waiting suggestion is first shown: open under a field that holds nothing (it is the way to fill it), folded
 * into a small chip beside a field somebody already filled — a manager's own text is never pushed down by the AI's.
 */
export function suggestionOpen(profile: Profile, draft: Draft | null, key: string): boolean {
  return !effectiveValue(profile, draftFields(profile, draft), key)
}

/**
 * How loudly the waiting suggestions are announced: `fill` while one of them would fill an empty field (the band with
 * "Fill the empty ones"), `quiet` when every one sits beside a field that is filled (one calm line: the profile is
 * complete, the suggestions are a second opinion), `none` without any.
 */
export function suggestionSummary(pending: readonly (readonly [string, Suggestion])[], fills: Fields): 'none' | 'fill' | 'quiet' {
  return pending.length === 0 ? 'none' : Object.keys(fills).length > 0 ? 'fill' : 'quiet'
}

/* ── Setting suggestions aside (DELETE crm/sales-profile/capture: a manager's, for everyone) ────────────────────────── */

export type DismissBody = { capture_id: string; field?: string }

/** "Dismiss all" asks first from this many suggestions on. */
export const DISMISS_ALL_ASKS = 3
export const asksBeforeDismissAll = (count: number) => count >= DISMISS_ALL_ASKS

/**
 * The calls that set suggestions aside: one field's; or all of the capture's in one call (also a failed capture's
 * message). While a taken suggestion is not saved yet, "all" names the waiting fields one by one instead, so the
 * capture stays for the save to keep that suggestion's sources.
 */
export function dismissCalls(capture: Capture, draft: Draft | null, field?: string, waiting: readonly string[] = []): DismissBody[] {
  if (field) return [{ capture_id: capture.id, field }]
  if (draft?.captureId === capture.id && draft.taken.length > 0) return waiting.map(key => ({ capture_id: capture.id, field: key }))
  return [{ capture_id: capture.id }]
}

/** After a save: the taken suggestions that were saved are set aside too (they were used; nobody is offered them again). */
export function takenCalls(draft: Draft, body: SaveBody): DismissBody[] {
  const id = draft.captureId
  return id ? draft.taken.filter(key => key in body.fields).map(field => ({ capture_id: id, field })) : []
}

/**
 * What the capture's cache holds while a dismissal is on its way — the server's own rule, so the screen need not wait:
 * only a finished capture with that id is touched, one field's suggestion goes, and without a field or with the last
 * one the capture itself is gone. The server's answer then replaces it; a refusal puts the old one back.
 */
export function withoutSuggestion(data: CaptureData | undefined, call: DismissBody): CaptureData | undefined {
  const capture = data?.capture
  if (!data || !capture || capture.id !== call.capture_id || isCapturing(capture)) return data
  const left = call.field === undefined ? {} : Object.fromEntries(Object.entries(capture.fields ?? {}).filter(([key]) => key !== call.field))
  return { ...data, capture: Object.keys(left).length === 0 ? null : { ...capture, fields: left } }
}

/**
 * Where a field's value comes from, to list under it: the suggestion's sources while the field holds a used
 * suggestion, the saved sources while it holds the saved value, nothing once somebody typed over either.
 */
export function fieldEvidence(profile: Profile, draft: Draft | null, key: string, capture: Capture | null | undefined): Evidence[] {
  const value = draftFields(profile, draft)[key]?.trim() ?? ''
  if (!value) return []
  const suggestion = capture?.status === 'ready' && draft?.captureId === capture.id ? capture.fields?.[key] : undefined
  if (suggestion && suggestion.value === value && draft && key in draft.fields) return suggestion.sources
  return value === profile.manual[key] ? profile.sources[key] ?? [] : []
}

/** Whether a field offers "also tell the website chat": a fact visitors may be told that holds something, or is shared already. */
export function shareOffered(profile: Profile, draft: Draft | null, key: string, chatbot: boolean): boolean {
  if (!chatbot || !(profile.shareable ?? []).includes(key)) return false
  const shared = draft?.shared ?? profile.shared_fields ?? []
  return shared.includes(key) || Boolean(effectiveValue(profile, draftFields(profile, draft), key))
}

export type SaveBody = {
  profile_brand: number
  revision: number
  fields: Fields
  capture_id?: string
  shared_fields?: string[]
  expected_goal?: string
}

/**
 * The body of PUT crm/sales-profile: the brand, the revision the editing started from, ONLY the fields that changed
 * (a website as a full address), the capture a used suggestion came from, the shared facts when the chat feature is
 * on, and the goal the editing started from when the goal changed. A website that is no public address is refused
 * here, before anything is sent, and named so the screen can mark it.
 */
export function saveBody(profile: Profile, draft: Draft, chatbot: boolean): { body: SaveBody } | { refused: 'website' } {
  const changes = editedFields(draft.fields, profile.manual)
  const website = changes.website === undefined ? undefined : websiteAddress(changes.website)
  if (website && !validWebsite(website)) return { refused: 'website' }
  const fields = website === undefined ? changes : { ...changes, website }
  return {
    body: {
      profile_brand: profile.brand.id, revision: draft.revision, fields, capture_id: draft.captureId,
      shared_fields: chatbot ? draft.shared : undefined,
      expected_goal: 'goal' in fields ? draft.originalGoal : undefined,
    },
  }
}

/** The fields a refused save names (`fields.website` in the server's validation answer), for the screen to mark. */
export function refusedFields(errors: Record<string, unknown> | undefined): string[] {
  return Object.keys(errors ?? {}).filter(key => key.startsWith('fields.')).map(key => key.slice('fields.'.length))
}

/** How a field is drawn: a one-line box for a name and an address, a taller text area for the long descriptions. */
export function fieldShape(key: string): { input: boolean; url: boolean; hint: boolean; max: number } {
  return { input: key === 'name' || key === 'website', url: key === 'website', hint: key === 'goal' || key === 'email_instructions', max: key === 'website' ? 2000 : key === 'goal' ? 1000 : 3000 }
}

/**
 * A text area's height in lines, so a value is read without scrolling a three-line box: its lines as they would wrap
 * at about `width` characters, between three and fourteen (the stylesheet lets a browser that can size a box to its
 * content do so; this is what every other browser shows).
 */
export function rowsFor(value: string, width = 64): number {
  const lines = value.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / width)), 0)
  return Math.min(14, Math.max(3, lines))
}

/* ── The capture's sources ──────────────────────────────────────────────────────────────────────────────────────── */

export function fileKey(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`
}

export function addFiles(current: File[], incoming: File[], limits: Limits):
  { files: File[]; error?: 'file_type' | 'file_size' | 'file_count' | 'file_total' } {
  const selected = [...current]
  const keys = new Set(current.map(fileKey))
  for (const file of incoming) {
    if (keys.has(fileKey(file))) continue
    if (!limits.extensions.includes(file.name.split('.').pop()?.toLowerCase() ?? '')) return { files: current, error: 'file_type' }
    if (!file.size || file.size > limits.each_bytes) return { files: current, error: 'file_size' }
    selected.push(file)
    keys.add(fileKey(file))
  }
  if (selected.length > limits.count) return { files: current, error: 'file_count' }
  if (selected.reduce((size, file) => size + file.size, 0) > limits.total_bytes) return { files: current, error: 'file_total' }
  return { files: selected }
}

/** Whether a capture has anything to read: an address, a file, a company to search for, or the chatbot's knowledge. */
export function hasSource(sources: Sources, knowledge: Profile['knowledge']): boolean {
  const known = Boolean(knowledge && (knowledge.answers || knowledge.documents))
  return Boolean(sources.website.trim() || sources.files.length || (sources.search && sources.name.trim()) || (known && sources.knowledge))
}

/** Which sentence a failed or warned capture gets: the shared errors', the sales assistant's, or the capture's own. */
export function captureMessageKey(code: string): string {
  if (code === 'ai_budget_used_up' || code === 'ai_failed') return `crm.errors.${code}`
  if (code === 'assistant_unavailable') return 'crm.sales.errors.assistant_unavailable'
  return `crm.wizard.errors.${code}`
}
