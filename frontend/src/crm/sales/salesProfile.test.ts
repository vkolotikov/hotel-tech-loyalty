import { describe, expect, it } from 'vitest'
import {
  addFiles, asksBeforeDismissAll, captureMessageKey, countedKeys, dismissCalls, draftFields, editedFields, effectiveValue, emptyFills, fieldEvidence, fieldShape, fieldState, firstEmpty,
  hasSource, missingSuggestions, offeredSuggestions, pendingSuggestions, profileKeys, progress, refusedFields, rowsFor, saveBody, shareOffered, sharedChanges,
  shownKeys, startDraft, suggestionOpen, suggestionSummary, takenCalls, unsavedCount, validWebsite, websiteAddress, withFields, withShared, withoutSuggestion,
  type Capture, type CaptureData, type Profile,
} from './salesProfile'

const profile: Profile = {
  brand: { id: 1, name: 'Studio' }, steps: { company: ['name', 'website'], market: ['usp'], services: ['offerings', 'terms'] },
  fields: { name: 'Studio', usp: 'Reviewed offer', offerings: 'Engraving' },
  manual: { offerings: 'Engraving' }, inherited: { usp: 'Reviewed offer' }, sources: {}, revision: 0,
}

/** A fuller profile for the editor's rules: a goal, facts the chat may tell, a saved value with its sources. */
const studio: Profile = {
  brand: { id: 7, name: 'Copper Studio' },
  steps: { company: ['name', 'website', 'overview'], market: ['usp', 'markets'], services: ['offerings', 'terms', 'goal'] },
  fields: {}, revision: 4,
  manual: { offerings: 'Engraving', terms: '50 % in advance', goal: 'Book a call' },
  inherited: { usp: 'Hand made' }, defaults: { website: 'https://copper.example.org' },
  shareable: ['name', 'website', 'offerings', 'terms', 'markets'], shared_fields: ['offerings'],
  sources: { offerings: [{ type: 'website', title: 'Services', url: 'https://copper.example.org/services' }] },
}

const ready: Capture = {
  id: 'c-1', status: 'ready',
  fields: {
    terms: { value: '30 days net', sources: [{ type: 'attachment', title: 'terms.pdf' }] },
    offerings: { value: 'Engraving', sources: [] },
    markets: { value: 'Latvia, Estonia', sources: [] },
    goal: { value: 'Get the artwork', sources: [] },
    name: { value: 'Copper Studio SIA', sources: [] },
  },
}

describe('Our business setup', () => {
  it('fills blanks without replacing approved CRM or inherited values', () => {
    const suggestions = {
      usp: { value: 'Suggested pitch', sources: [] },
      offerings: { value: 'Suggested offer', sources: [] },
      terms: { value: 'One sample included', sources: [] },
    }
    expect(missingSuggestions(profile, profile.manual, suggestions)).toEqual({ terms: 'One sample included' })
    expect(effectiveValue(profile, { ...profile.manual, usp: '' }, 'usp')).toBe('Reviewed offer')
    expect(effectiveValue(profile, { ...profile.manual, usp: 'Manual override' }, 'usp')).toBe('Manual override')
    expect(missingSuggestions(profile, { offerings: '' }, suggestions)).toEqual({ offerings: 'Suggested offer', terms: 'One sample included' })
  })

  it('reuses brand records and submits only the fields a manager changed', () => {
    const current = { ...profile, defaults: { website: 'https://studio.example.org', overview: 'A copper studio' } }
    expect(effectiveValue(current, {}, 'website')).toBe('https://studio.example.org')
    expect(missingSuggestions(current, {}, { overview: { value: 'Older summary', sources: [] } })).toEqual({})
    expect(editedFields({ voice: ' Direct ', goal: '' }, { voice: 'Direct', goal: 'Old goal', terms: '10 minimum' })).toEqual({ goal: '' })
  })

  it('accepts a bare domain and checks URL schemes before capture', () => {
    expect(websiteAddress(' example.com ')).toBe('https://example.com')
    expect(websiteAddress('https://example.com/catalog')).toBe('https://example.com/catalog')
    expect(websiteAddress('')).toBe('')
    expect(validWebsite('ftp://example.com')).toBe(false)
    expect(validWebsite('https://login:secret@example.test')).toBe(false)
  })

  it('keeps the selected files when extra files exceed the upload limits', () => {
    const limits = { count: 2, each_bytes: 6, total_bytes: 8, extensions: ['pdf', 'txt'] }
    const first = new File(['abcde'], 'brief.PDF', { lastModified: 2 })
    const duplicate = new File(['abcde'], 'brief.PDF', { lastModified: 2 })
    const second = new File(['abcd'], 'terms.txt', { lastModified: 3 })
    expect(addFiles([first], [duplicate], limits)).toEqual({ files: [first] })
    expect(addFiles([first], [second], limits)).toEqual({ files: [first], error: 'file_total' })
    expect(addFiles([], [new File(['abc'], 'unknown.exe')], limits)).toEqual({ files: [], error: 'file_type' })
  })

  it('needs something to read before a capture, and words each of its refusals', () => {
    const none = { website: ' ', search: false, knowledge: true, name: 'Studio', files: [] }
    expect(hasSource(none, { answers: 0, documents: 0 })).toBe(false)
    expect(hasSource(none, { answers: 3, documents: 0 })).toBe(true)
    expect(hasSource({ ...none, knowledge: false }, { answers: 3, documents: 0 })).toBe(false)
    expect(hasSource({ ...none, search: true }, undefined)).toBe(true)
    expect(hasSource({ ...none, search: true, name: ' ' }, undefined)).toBe(false)
    expect(hasSource({ ...none, website: 'example.com' }, undefined)).toBe(true)
    expect(captureMessageKey('ai_budget_used_up')).toBe('crm.errors.ai_budget_used_up')
    expect(captureMessageKey('assistant_unavailable')).toBe('crm.sales.errors.assistant_unavailable')
    expect(captureMessageKey('capture_timed_out')).toBe('crm.wizard.errors.capture_timed_out')
  })
})

describe('the business profile editor', () => {
  it('marks each field: saved here, from Content Planner, from the brand, empty, or edited and not saved', () => {
    expect(fieldState(studio, null, 'offerings')).toBe('filled')
    expect(fieldState(studio, null, 'usp')).toBe('planner')
    expect(fieldState(studio, null, 'website')).toBe('brand')
    expect(fieldState(studio, null, 'name')).toBe('brand')
    expect(fieldState(studio, null, 'markets')).toBe('empty')
    const typed = withFields(null, studio, { markets: 'Latvia', offerings: 'Engraving ', usp: 'Our own pitch' })
    expect(fieldState(studio, typed, 'markets')).toBe('edited')
    // Typing the saved value back (spaces aside) is no change; a typed override of a Planner value is one.
    expect(fieldState(studio, typed, 'offerings')).toBe('filled')
    expect(fieldState(studio, typed, 'usp')).toBe('edited')
    // Clearing a CRM value is a change too: the field then reads the Planner's or the brand's again.
    expect(fieldState(studio, withFields(null, studio, { terms: '' }), 'terms')).toBe('edited')
    expect(fieldState(studio, withFields(null, studio, { usp: ' ' }), 'usp')).toBe('planner')
  })

  it('counts what the assistant can use, for the whole profile and for a group', () => {
    expect(profileKeys(studio)).toEqual(['name', 'website', 'overview', 'usp', 'markets', 'offerings', 'terms', 'goal'])
    expect(progress(studio, null, profileKeys(studio))).toEqual({ filled: 6, total: 8, percent: 75 })
    expect(progress(studio, null, studio.steps.market)).toEqual({ filled: 1, total: 2, percent: 50 })
    expect(progress(studio, withFields(null, studio, { markets: 'Latvia', terms: '' }), profileKeys(studio))).toEqual({ filled: 6, total: 8, percent: 75 })
    expect(progress(studio, null, [])).toEqual({ filled: 0, total: 0, percent: 0 })
    // The shared goal is the website chat's: it is drawn only with that feature.
    expect(shownKeys(studio, 'services', true)).toEqual(['offerings', 'terms', 'goal'])
    expect(shownKeys(studio, 'services', false)).toEqual(['offerings', 'terms'])
    // …and counted only with it: an organisation without the chat can reach "all filled" without a goal it never sees.
    expect(countedKeys(studio, true)).toEqual(profileKeys(studio))
    expect(countedKeys(studio, false)).toEqual(['name', 'website', 'overview', 'usp', 'markets', 'offerings', 'terms'])
    expect(progress(studio, null, countedKeys(studio, false)).total).toBe(7)
    // What is missing leads to the first field that holds nothing, in the editor's order; typing into it moves on.
    expect(firstEmpty(studio, null, countedKeys(studio, true))).toBe('overview')
    expect(firstEmpty(studio, withFields(null, studio, { overview: 'We engrave.' }), countedKeys(studio, true))).toBe('markets')
    const filledIn = Object.fromEntries(countedKeys(studio, true).map(key => [key, 'x']))
    expect(firstEmpty(studio, withFields(null, studio, filledIn), countedKeys(studio, true))).toBeNull()
    expect(firstEmpty(studio, null, [])).toBeNull()
  })

  it('offers a finished capture\'s suggestions to a manager only, and lists those still waiting in the profile\'s order', () => {
    expect(offeredSuggestions({ ...ready, status: 'running' }, true, true)).toEqual({})
    expect(offeredSuggestions(ready, false, true)).toEqual({})
    expect(offeredSuggestions(null, true, true)).toEqual({})
    expect(Object.keys(offeredSuggestions(ready, true, false))).not.toContain('goal')
    const offered = offeredSuggestions(ready, true, true)
    // Offerings already holds the suggested text, so it does not wait.
    expect(pendingSuggestions(studio, null, offered).map(([key]) => key)).toEqual(['name', 'markets', 'terms', 'goal'])
    // The same words with a space after them are the same words; what the brand's record already says does not wait either.
    expect(pendingSuggestions(studio, null, { offerings: { value: ' Engraving\n', sources: [] }, website: { value: 'https://copper.example.org', sources: [] } })).toEqual([])
    // Using one makes the field hold it: it stops waiting, and stays taken when the person then words it their own way.
    const used = withFields(null, studio, { terms: '30 days net' }, ready.id)
    expect(pendingSuggestions(studio, used, offered).map(([key]) => key)).toEqual(['name', 'markets', 'goal'])
    expect(used.captureId).toBe('c-1')
    expect(used.taken).toEqual(['terms'])
    const reworded = withFields(used, studio, { terms: '30 days net, ex works', markets: 'Latvia' })
    expect(pendingSuggestions(studio, reworded, offered).map(([key]) => key)).toEqual(['name', 'markets', 'goal'])
    // A later edit by hand keeps the capture the earlier suggestion came from, and takes nothing more.
    expect(reworded.captureId).toBe('c-1')
    expect(reworded.taken).toEqual(['terms'])
    // Typing alone takes no suggestion.
    expect(withFields(null, studio, { terms: 'Typed' }).taken).toEqual([])
  })

  it('fills only the fields that hold nothing, never a value a manager, Content Planner or the brand supplies', () => {
    const offered = offeredSuggestions(ready, true, true)
    expect(emptyFills(studio, null, offered)).toEqual({ markets: 'Latvia, Estonia' })
    expect(emptyFills(studio, withFields(null, studio, { markets: 'Typed' }), offered)).toEqual({})
    // A value cleared in this editing is empty again, and may be filled.
    expect(emptyFills(studio, withFields(null, studio, { terms: '' }), offered)).toEqual({ markets: 'Latvia, Estonia', terms: '30 days net' })
    // Filled once, they are taken: nothing is left to fill.
    const filled = withFields(null, studio, emptyFills(studio, null, offered), ready.id)
    expect(emptyFills(studio, filled, offered)).toEqual({})
    expect(filled.taken).toEqual(['markets'])
  })

  it('shows a suggestion open under an empty field and folded beside a filled one, and says so quietly when all are beside filled ones', () => {
    expect(suggestionOpen(studio, null, 'markets')).toBe(true)
    // Filled by a manager, by Content Planner or by the brand's own record: the suggestion is a chip, their text stays where it is.
    expect(suggestionOpen(studio, null, 'terms')).toBe(false)
    expect(suggestionOpen(studio, null, 'usp')).toBe(false)
    expect(suggestionOpen(studio, null, 'name')).toBe(false)
    expect(suggestionOpen(studio, withFields(null, studio, { terms: '' }), 'terms')).toBe(true)
    const offered = offeredSuggestions(ready, true, true)
    const pending = pendingSuggestions(studio, null, offered)
    expect(suggestionSummary(pending, emptyFills(studio, null, offered))).toBe('fill')
    // A profile whose every field is written: suggestions wait, none fills anything — one calm line, no call to act.
    const complete = { ...studio, manual: { ...studio.manual, markets: 'Latvia', overview: 'A copper studio' } }
    expect(suggestionSummary(pendingSuggestions(complete, null, offered), emptyFills(complete, null, offered))).toBe('quiet')
    expect(suggestionSummary([], {})).toBe('none')
  })

  it('sets suggestions aside on the server: one field, all at once, or one by one while a taken one is not saved', () => {
    expect(dismissCalls(ready, null, 'terms')).toEqual([{ capture_id: 'c-1', field: 'terms' }])
    expect(dismissCalls(ready, null, undefined, ['name', 'terms'])).toEqual([{ capture_id: 'c-1' }])
    expect(dismissCalls(ready, withFields(null, studio, { markets: 'Typed' }), undefined, ['name', 'terms'])).toEqual([{ capture_id: 'c-1' }])
    // A used suggestion waits for Save: the capture must stay for its sources, so the others go by name.
    const used = withFields(null, studio, { terms: '30 days net' }, ready.id)
    expect(dismissCalls(ready, used, undefined, ['name', 'markets'])).toEqual([{ capture_id: 'c-1', field: 'name' }, { capture_id: 'c-1', field: 'markets' }])
    // A newer capture is not the one the taken suggestion came from.
    expect(dismissCalls({ ...ready, id: 'c-2' }, used, undefined, ['name'])).toEqual([{ capture_id: 'c-2' }])
    expect(asksBeforeDismissAll(2)).toBe(false)
    expect(asksBeforeDismissAll(3)).toBe(true)
    expect(asksBeforeDismissAll(9)).toBe(true)
  })

  it('sets a taken suggestion aside once its field is saved, and only then', () => {
    const used = withFields(withFields(null, studio, { terms: '30 days net', markets: 'Latvia, Estonia' }, ready.id), studio, { terms: '50 % in advance' })
    const saved = saveBody(studio, used, true)
    // Terms was taken and then typed back to what is saved: it is not sent, so its suggestion stays.
    expect('body' in saved && takenCalls(used, saved.body)).toEqual([{ capture_id: 'c-1', field: 'markets' }])
    const typed = withFields(null, studio, { markets: 'Typed' })
    const body = saveBody(studio, typed, true)
    expect('body' in body && takenCalls(typed, body.body)).toEqual([])
  })

  it('takes a dismissed suggestion out of what the screen holds at once, by the server\'s own rule', () => {
    const limits = { count: 3, each_bytes: 1, total_bytes: 3, extensions: ['pdf'] }
    const data: CaptureData = { capture: ready, limits }
    const one = withoutSuggestion(data, { capture_id: 'c-1', field: 'terms' })
    expect(Object.keys(one?.capture?.fields ?? {})).toEqual(['offerings', 'markets', 'goal', 'name'])
    expect(one?.limits).toBe(limits)
    // Without a field, or with the last one, the capture itself is gone.
    expect(withoutSuggestion(data, { capture_id: 'c-1' })).toEqual({ capture: null, limits })
    const last: CaptureData = { capture: { ...ready, fields: { terms: ready.fields!.terms } }, limits }
    expect(withoutSuggestion(last, { capture_id: 'c-1', field: 'terms' })?.capture).toBeNull()
    // A failed capture's message goes with "all"; a field it never had changes nothing but an empty capture.
    expect(withoutSuggestion({ capture: { id: 'c-9', status: 'failed', error: 'capture_empty' }, limits }, { capture_id: 'c-9' })?.capture).toBeNull()
    // Another capture's id, or one still at work, is never touched.
    expect(withoutSuggestion(data, { capture_id: 'c-2', field: 'terms' })).toBe(data)
    const running: CaptureData = { capture: { ...ready, status: 'running' }, limits }
    expect(withoutSuggestion(running, { capture_id: 'c-1' })).toBe(running)
    expect(withoutSuggestion(undefined, { capture_id: 'c-1' })).toBeUndefined()
    // The answer's capture then drives the screen: with none left, nothing is offered.
    expect(offeredSuggestions(withoutSuggestion(data, { capture_id: 'c-1' })?.capture, true, true)).toEqual({})
  })

  it('lists a value\'s sources only while the field still holds that value', () => {
    expect(fieldEvidence(studio, null, 'offerings', null).map(source => source.title)).toEqual(['Services'])
    expect(fieldEvidence(studio, withFields(null, studio, { offerings: 'Engraving and casting' }), 'offerings', null)).toEqual([])
    expect(fieldEvidence(studio, null, 'terms', ready)).toEqual([])
    const used = withFields(null, studio, { terms: '30 days net' }, ready.id)
    expect(fieldEvidence(studio, used, 'terms', ready).map(source => source.title)).toEqual(['terms.pdf'])
    // Typed over, the suggestion's sources no longer stand behind it; another capture's never did.
    expect(fieldEvidence(studio, withFields(used, studio, { terms: '30 days net, ex works' }), 'terms', ready)).toEqual([])
    expect(fieldEvidence(studio, used, 'terms', { ...ready, id: 'c-2' })).toEqual([])
    expect(fieldEvidence(studio, null, 'markets', ready)).toEqual([])
  })

  it('offers "tell the website chat" on a shareable fact that holds something, with the chat feature', () => {
    expect(shareOffered(studio, null, 'offerings', true)).toBe(true)
    expect(shareOffered(studio, null, 'website', true)).toBe(true)
    expect(shareOffered(studio, null, 'markets', true)).toBe(false)
    expect(shareOffered(studio, withFields(null, studio, { markets: 'Latvia' }), 'markets', true)).toBe(true)
    expect(shareOffered(studio, null, 'usp', true)).toBe(false)
    expect(shareOffered(studio, null, 'offerings', false)).toBe(false)
    // A fact already shared keeps its switch even when its value was cleared, so it can be switched off.
    expect(shareOffered({ ...studio, shared_fields: ['markets'] }, null, 'markets', true)).toBe(true)
  })

  it('counts every changed field and every moved switch as unsaved', () => {
    expect(unsavedCount(studio, null)).toBe(0)
    expect(unsavedCount(studio, startDraft(studio))).toBe(0)
    const typed = withFields(null, studio, { markets: 'Latvia', offerings: 'Engraving' })
    expect(unsavedCount(studio, typed)).toBe(1)
    const switched = withShared(withShared(typed, studio, 'terms', true), studio, 'offerings', false)
    expect(switched.shared).toEqual(['terms'])
    expect(sharedChanges(switched.shared, studio.shared_fields ?? [])).toEqual(['terms', 'offerings'])
    expect(unsavedCount(studio, switched)).toBe(3)
    // Switched back, nothing of it is left to save.
    expect(unsavedCount(studio, withShared(withShared(null, studio, 'terms', true), studio, 'terms', false))).toBe(0)
    expect(draftFields(studio, typed).markets).toBe('Latvia')
    expect(draftFields(studio, null)).toEqual(studio.manual)
  })

  it('sends the brand, the revision it started from and only the changed fields', () => {
    const draft = withShared(withFields(null, studio, { markets: ' Latvia ', offerings: 'Engraving', website: 'copper.example.org/shop' }, 'c-1'), studio, 'terms', true)
    expect(saveBody(studio, draft, true)).toEqual({
      body: {
        profile_brand: 7, revision: 4, fields: { markets: ' Latvia ', website: 'https://copper.example.org/shop' }, capture_id: 'c-1',
        shared_fields: ['offerings', 'terms'], expected_goal: undefined,
      },
    })
    // Without the chat feature neither the shared facts nor the goal's guard are sent.
    const plain = saveBody(studio, draft, false)
    expect('body' in plain && plain.body.shared_fields).toBeUndefined()
    // A changed goal names the goal the editing started from, so the server can refuse a save over a newer one.
    const goal = saveBody({ ...studio, revision: 9 }, withFields(startDraft(studio), studio, { goal: 'Get the artwork' }), true)
    expect(goal).toEqual({ body: { profile_brand: 7, revision: 4, fields: { goal: 'Get the artwork' }, capture_id: undefined, shared_fields: ['offerings'], expected_goal: 'Book a call' } })
    // A cleared website is sent as empty; an address that is no public website is refused before anything is sent.
    const cleared = saveBody({ ...studio, manual: { ...studio.manual, website: 'https://old.example.org' } }, withFields(null, studio, { website: ' ' }), true)
    expect('body' in cleared && cleared.body.fields).toEqual({ website: '' })
    expect(saveBody(studio, withFields(null, studio, { website: 'ftp://copper.example.org' }), true)).toEqual({ refused: 'website' })
    expect(saveBody(studio, withFields(null, studio, { website: 'not a site' }), true)).toEqual({ refused: 'website' })
  })

  it('reads the fields a refused save names, and how each field is drawn', () => {
    expect(refusedFields({ 'fields.website': ['The website must be a URL.'], revision: ['x'] })).toEqual(['website'])
    expect(refusedFields(undefined)).toEqual([])
    expect(fieldShape('website')).toEqual({ input: true, url: true, hint: false, max: 2000 })
    expect(fieldShape('goal')).toEqual({ input: false, url: false, hint: true, max: 1000 })
    expect(fieldShape('offerings')).toEqual({ input: false, url: false, hint: false, max: 3000 })
    expect(rowsFor('')).toBe(3)
    expect(rowsFor('a\nb\nc\nd\ne')).toBe(5)
    expect(rowsFor('x'.repeat(64 * 6))).toBe(6)
    expect(rowsFor('x'.repeat(5000))).toBe(14)
  })
})
