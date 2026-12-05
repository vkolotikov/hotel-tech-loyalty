import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { Activate } from './Activate'
import { ACTIVATION_WORDS } from './activation'

vi.mock('../stores/authStore', () => ({ useAuthStore: () => ({ setAuth: vi.fn() }) }))
vi.mock('../lib/api', () => ({ api: { post: vi.fn() } }))

const page = (address: string) => renderToStaticMarkup(<MemoryRouter initialEntries={[address]}><Activate /></MemoryRouter>)

describe('the activation page', () => {
  it('opens the form for a teammate\'s invitation and names the address', () => {
    const html = page('/activate?email=ana%40example.test&code=048213')
    expect(html).toContain('Set a password to finish activating ana@example.test.')
    expect(html).toContain('Activate Account')
    expect(html).not.toContain('disabled=""')
    expect(html).not.toContain(ACTIVATION_WORDS.incomplete)
  })

  it('opens the form for billing\'s set-your-password link too', () => {
    const html = page(`/activate?token=${'t'.repeat(64)}&email=ana%40example.test`)
    expect(html).toContain('ana@example.test')
    expect(html).not.toContain('disabled=""')
    expect(html).not.toContain(ACTIVATION_WORDS.incomplete)
  })

  it('says so and keeps the form closed when the link lost its email or its code', () => {
    const html = page('/activate?email=ana%40example.test')
    expect(html).toContain(ACTIVATION_WORDS.incomplete)
    expect(html.match(/disabled=""/g)?.length).toBe(3)
  })
})
