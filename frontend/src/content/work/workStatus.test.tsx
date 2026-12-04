import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import en from '../i18n/content.en.json'
import { WorkStatus } from './WorkStatus'
import type { useContentWork } from './useContentWork'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, fallback?: string) => (typeof fallback === 'string' ? fallback : key), i18n: { language: 'en' } }),
}))

type State = ReturnType<typeof useContentWork>

/** A picture's work as the server answers it once it has failed with this code. */
function failed(error: string): State {
  return {
    work: { id: 9, action: 'image', status: 'failed', post_id: 5, started_at: null, finished_at: null, error, result: null, can_cancel: false },
    action: 'image', error: null, starting: false, busy: false, uncertain: false, rejected: false, canRetry: true,
    start: async () => {}, reconnect: async () => {}, retry: async () => {}, cancel: async () => {},
  } as unknown as State
}
const shown = (error: string) => renderToStaticMarkup(<WorkStatus state={failed(error)} />)

// Nightwatch #43 (2026-12-04): a picture that was not made says which kind of failure it was.
describe('WorkStatus after a picture that was not made', () => {
  it('says each kind in its own sentence', () => {
    const words = en.ai.error as Record<string, string>
    for (const code of ['image_refused', 'image_timeout', 'image_busy', 'image_provider', 'image_setup']) {
      expect(shown(code), code).toContain(words[code])
    }
    expect(shown('something_new')).toContain(words.unknown)
  })

  it('offers "Try again" where the same request could end differently, and not after a refused description or a set-up fault', () => {
    for (const code of ['ai_failed', 'image_timeout', 'image_busy', 'image_provider']) expect(shown(code), code).toContain('Try again')
    for (const code of ['image_refused', 'image_setup', 'ai_model_unpriced']) expect(shown(code), code).not.toContain('>Try again<')
  })
})
