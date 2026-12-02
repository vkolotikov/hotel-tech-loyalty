import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { brandParam } from '../lib/brand'
import { EmailLessonsCard } from './EmailLessonsCard'
import type { Lessons } from './lessonLogic'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, args?: { used?: number; limit?: number }) => args?.limit ? `${key} ${args.used}/${args.limit}` : key }),
}))

function render(canEdit: boolean, lessons: Lessons['lessons']) {
  const client = new QueryClient()
  client.setQueryData<Lessons>(['crm', 'email-lessons', brandParam(), null], { brand: { id: 1, name: 'Studio' }, limit: 40, length: 240, lessons })
  return renderToStaticMarkup(<QueryClientProvider client={client}><MemoryRouter><EmailLessonsCard canEdit={canEdit} /></MemoryRouter></QueryClientProvider>)
}

const rows: Lessons['lessons'] = [
  { id: 2, text: 'Never list more than three open points.', source: 'manual', is_active: false, inquiry_id: null, created_at: null },
  { id: 1, text: 'Lead with the price and the production time.', source: 'comment', is_active: true, inquiry_id: 9, created_at: null },
]

describe('what the email writer has learned', () => {
  it('lists the rules with where each came from and how many are in use', () => {
    const html = render(true, rows)
    expect(html).toContain('crm.sales.lessons.title')
    expect(html).toContain('crm.sales.lessons.count 1/40')
    expect(html).toContain('Lead with the price and the production time.')
    expect(html).toContain('crm.sales.lessons.from_comment')
    expect(html).toContain('crm.sales.lessons.by_hand')
    // A manager switches a rule off, rewords it, removes it or adds one.
    expect(html.match(/role="switch"/g)).toHaveLength(2)
    expect(html).toContain('crm.sales.lessons.add')
    expect(html).toContain('aria-label="crm.common.delete"')
  })

  it('shows the list to staff without the controls', () => {
    const html = render(false, rows)
    expect(html).toContain('Never list more than three open points.')
    expect(html).not.toContain('role="switch"')
    expect(html).not.toContain('crm.sales.lessons.add')
    expect(html).not.toContain('crm.common.delete')
  })

  it('says how a first rule comes to be when there is none', () => {
    const html = render(true, [])
    expect(html).toContain('crm.sales.lessons.empty')
    expect(html).toContain('crm.sales.lessons.count 0/40')
  })
})
