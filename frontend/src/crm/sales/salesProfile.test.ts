import { describe, expect, it } from 'vitest'
import {
  addFiles, captureMessageKey, draftFields, editedFields, effectiveValue, emptyFills, fieldEvidence, fieldShape, fieldState, hasSource, missingSuggestions,
  offeredSuggestions, pendingSuggestions, profileKeys, progress, readDismissed, refusedFields, rowsFor, saveBody, shareOffered, sharedChanges, shownKeys,
  startDraft, unsavedCount, validWebsite, websiteAddress, withFields, withShared, writeDismissed, type Capture, type Profile,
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
  })

  it('offers a finished capture\'s suggestions to a manager only, and lists those still waiting in the profile\'s order', () => {
    expect(offeredSuggestions({ ...ready, status: 'running' }, true, true)).toEqual({})
    expect(offeredSuggestions(ready, false, true)).toEqual({})
    expect(offeredSuggestions(null, true, true)).toEqual({})
    expect(Object.keys(offeredSuggestions(ready, true, false))).not.toContain('goal')
    const offered = offeredSuggestions(ready, true, true)
    // Offerings already holds the suggested text, so it does not wait.
    expect(pendingSuggestions(studio, null, offered).map(([key]) => key)).toEqual(['name', 'markets', 'terms', 'goal'])
    expect(pendingSuggestions(studio, null, offered, ['terms', 'goal']).map(([key]) => key)).toEqual(['name', 'markets'])
    // Using one makes the field hold it: it stops waiting.
    const used = withFields(null, studio, { terms: '30 days net' }, ready.id)
    expect(pendingSuggestions(studio, used, offered).map(([key]) => key)).toEqual(['name', 'markets', 'goal'])
    expect(used.captureId).toBe('c-1')
    // A later edit by hand keeps the capture the earlier suggestion came from.
    expect(withFields(used, studio, { markets: 'Latvia' }).captureId).toBe('c-1')
  })

  it('fills only the fields that hold nothing, never a value a manager, Content Planner or the brand supplies', () => {
    const offered = offeredSuggestions(ready, true, true)
    expect(emptyFills(studio, null, offered)).toEqual({ markets: 'Latvia, Estonia' })
    expect(emptyFills(studio, null, offered, ['markets'])).toEqual({})
    expect(emptyFills(studio, withFields(null, studio, { markets: 'Typed' }), offered)).toEqual({})
    // A value cleared in this editing is empty again, and may be filled.
    expect(emptyFills(studio, withFields(null, studio, { terms: '' }), offered)).toEqual({ markets: 'Latvia, Estonia', terms: '30 days net' })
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

  it('remembers dismissed suggestions for their own capture only', () => {
    const kept = writeDismissed('c-1', ['terms', 'terms', 'goal'])
    expect(readDismissed(kept, 'c-1')).toEqual(['terms', 'goal'])
    expect(readDismissed(kept, 'c-2')).toEqual([])
    expect(readDismissed(kept, undefined)).toEqual([])
    expect(readDismissed('not json', 'c-1')).toEqual([])
    expect(readDismissed(null, 'c-1')).toEqual([])
  })
})
