import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { brandParam } from '../lib/brand'
import { EmailSettingsCard } from './EmailSettingsCard'
import type { EmailSettings, EmailSettingsAnswer } from './emailSettingsLogic'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, args?: Record<string, unknown> | string) => args && typeof args === 'object' ? `${key} ${Object.values(args).join('/')}` : key,
    i18n: { language: 'en' },
  }),
}))

const defaults: EmailSettings = {
  model: 'gpt-6.2-sol', effort: 'high', speed: 'fast', length: 'as_instructed', formality: 'as_customer', greeting: 'as_customer', language: 'customer',
  price_policy: 'state_supported', follow_up_after_days: 3, open_points_named: 3, closing_line: '', always_mention: '', never_say: [],
}

function answer(settings: Partial<EmailSettings> = {}): EmailSettingsAnswer {
  return {
    brand: { id: 1, name: 'Studio' }, settings: { ...defaults, ...settings }, defaults,
    options: {
      models: [{ id: 'gpt-6.2-sol', input: 2, output: 10 }, { id: 'gpt-5.6-luna', input: 0.2, output: 1.2 }, { id: 'gpt-6.2-astra', input: 8, output: 40 }],
      efforts: ['low', 'medium', 'high', 'xhigh'], speeds: ['fast', 'standard'],
      lengths: { as_instructed: null, brief: [60, 120], standard: [120, 220], detailed: [220, 350] },
      formalities: ['as_customer', 'formal', 'neutral', 'friendly'], greetings: ['as_customer', 'first_name', 'title_surname'],
      languages: ['customer', 'en', 'de', 'lv'], price_policies: ['state_supported', 'link_only', 'manager_only'],
    },
    limits: { follow_up_after_days: [2, 14], open_points_named: [1, 3], closing_line: 160, always_mention: 300, never_say: 10, phrase: 60 },
  }
}

function render(canEdit: boolean, settings: Partial<EmailSettings> = {}) {
  const client = new QueryClient()
  client.setQueryData<EmailSettingsAnswer>(['crm', 'email-settings', brandParam(), null], answer(settings))
  return renderToStaticMarkup(<QueryClientProvider client={client}><MemoryRouter><EmailSettingsCard canEdit={canEdit} /></MemoryRouter></QueryClientProvider>)
}

/** The option a setting shows as chosen: a list's selected option, or the ticked card of a group of choices. */
function chosen(html: string, label: string): string | undefined {
  const name = label.replace(/[.]/g, '\\.')
  const list = new RegExp(`<label for="([^"]+)"[^>]*>${name}</label>`).exec(html)?.[1]
  if (list) {
    const select = new RegExp(`<select[^>]*id="${list}"[^>]*>(.*?)</select>`, 's').exec(html)?.[1]
    return select ? /<option[^>]*value="([^"]*)"[^>]*selected=""/.exec(select)?.[1] : undefined
  }
  const group = choices(html, label)
  const ticked = group ? /<input[^>]*\bchecked=""[^>]*>/.exec(group)?.[0] : undefined
  return ticked ? /\bvalue="([^"]*)"/.exec(ticked)?.[1] : undefined
}

/** A group of choices (round 6: every option in sight), by the name it is labelled with. */
function choices(html: string, label: string): string | undefined {
  const id = new RegExp(`<span id="([^"]+)"[^>]*>${label.replace(/[.]/g, '\\.')}</span>`).exec(html)?.[1]
  return id ? new RegExp(`<div role="radiogroup" aria-labelledby="${id}"[^>]*>(.*?)</div>`, 's').exec(html)?.[1] : undefined
}

/** One choice of a group: its card. */
function choice(html: string, label: string, value: string): string | undefined {
  return new RegExp(`<label data-choice="${value}"[^>]*>.*?</label>`, 's').exec(choices(html, label) ?? '')?.[0]
}

describe('the email assistant card', () => {
  it('shows a brand that set nothing its defaults, each marked as the default', () => {
    const html = render(true)
    expect(html).toContain('crm.sales.email_settings.title')
    expect(html).toContain('crm.sales.email_settings.all_default')
    expect(html).not.toContain('crm.sales.email_settings.changed')
    expect(chosen(html, 'crm.sales.email_settings.model_label')).toBe('gpt-6.2-sol')
    expect(chosen(html, 'crm.sales.email_settings.effort_label')).toBe('high')
    expect(chosen(html, 'crm.sales.email_settings.speed_label')).toBe('fast')
    expect(chosen(html, 'crm.sales.email_settings.follow_up_label')).toBe('3')
    expect(chosen(html, 'crm.sales.email_settings.open_points_label')).toBe('3')
    // The plan's models with what each costs beside the default, the server's lengths with their words.
    expect(html).toContain('crm.sales.email_settings.default_mark GPT-6.2 Sol')
    expect(html).toContain('crm.sales.email_settings.model_cost GPT-6.2 Astra/4')
    expect(html).toContain('crm.sales.email_settings.model_cost GPT-5.6 Luna/0.1')
    expect(html).toContain('crm.sales.email_settings.length.brief 60/120')
    expect(html).toContain('>German</option>')
    expect(html).toContain('>Latvian</option>')
    // Every effort and speed is in sight with its one line; the one a brand that set nothing gets carries the badge.
    expect(html.match(/crm\.sales\.email_settings\.(?:effort|speed)_hint\./g)).toHaveLength(6)
    expect(choice(html, 'crm.sales.email_settings.effort_label', 'high')).toContain('crm.sales.email_settings.effort_hint.high')
    expect(choice(html, 'crm.sales.email_settings.effort_label', 'high')).toContain('crm.sales.email_settings.default_badge')
    expect(choice(html, 'crm.sales.email_settings.effort_label', 'high')).toContain('data-on="true"')
    expect(choice(html, 'crm.sales.email_settings.effort_label', 'low')).not.toContain('crm.sales.email_settings.default_badge')
    expect(choice(html, 'crm.sales.email_settings.effort_label', 'low')).not.toContain('data-on')
    // A setting with a handful of choices shows each with what it means (the length's with the server's words).
    for (const [label, values] of Object.entries({
      length: ['as_instructed', 'brief', 'standard', 'detailed'], formality: ['as_customer', 'formal', 'neutral', 'friendly'],
      greeting: ['as_customer', 'first_name', 'title_surname'], price_policy: ['state_supported', 'link_only', 'manager_only'],
    })) {
      for (const value of values) expect(choice(html, `crm.sales.email_settings.${label}_label`, value), `${label} ${value}`).toContain(`crm.sales.email_settings.${label}_hint.${value}`)
      expect(chosen(html, `crm.sales.email_settings.${label}_label`)).toBe(values[0])
    }
    expect(html).toContain('crm.sales.email_settings.length_hint.brief 60/120')
    // The cards stand by their count, on their own group's width: three as a list until three fit, four as two pairs
    // until four fit — never a row with a hole in it.
    const row = (label: string) => new RegExp(`<span id="([^"]+)"[^>]*>crm\\.sales\\.email_settings\\.${label}_label</span>`).exec(html)?.[1]
    const columns = (label: string) => new RegExp(`<div role="radiogroup" aria-labelledby="${row(label)}" class="([^"]*)"`).exec(html)?.[1] ?? ''
    expect(columns('speed')).toContain('grid-cols-2')
    expect(columns('greeting')).toContain('grid-cols-1 @[36rem]:grid-cols-3')
    expect(columns('price_policy')).toContain('grid-cols-1 @[36rem]:grid-cols-3')
    expect(columns('effort')).toContain('grid-cols-2 @[46rem]:grid-cols-4')
    expect(columns('length')).toContain('grid-cols-2 @[46rem]:grid-cols-4')
    // Nothing differs from the defaults: nothing to put back, nothing to save.
    expect(html).toContain('data-settings-state="default"')
    expect(html).not.toContain('crm.sales.email_settings.reset')
    expect(html).not.toContain('data-save-bar')
  })

  it('shows what a brand chose, and lets a manager change it', () => {
    const html = render(true, { model: 'gpt-6.2-astra', effort: 'xhigh', speed: 'standard', length: 'brief', language: 'de', price_policy: 'link_only',
      follow_up_after_days: 5, open_points_named: 1, closing_line: 'Looking forward to your reply.', never_say: ['unfortunately', 'cheap'] })
    expect(html).toContain('crm.sales.email_settings.changed 10')
    expect(chosen(html, 'crm.sales.email_settings.model_label')).toBe('gpt-6.2-astra')
    expect(chosen(html, 'crm.sales.email_settings.effort_label')).toBe('xhigh')
    expect(chosen(html, 'crm.sales.email_settings.speed_label')).toBe('standard')
    expect(chosen(html, 'crm.sales.email_settings.length_label')).toBe('brief')
    expect(chosen(html, 'crm.sales.email_settings.language_label')).toBe('de')
    expect(chosen(html, 'crm.sales.email_settings.price_policy_label')).toBe('link_only')
    expect(chosen(html, 'crm.sales.email_settings.follow_up_label')).toBe('5')
    expect(html).toContain('crm.sales.email_settings.effort_hint.xhigh')
    expect(html).toContain('crm.sales.email_settings.speed_hint.standard')
    expect(html).toContain('value="Looking forward to your reply."')
    expect(html).toContain('crm.sales.email_settings.never_count 2/10')
    expect(html).toContain('aria-label="crm.sales.email_settings.never_remove unfortunately"')
    expect(html).toContain('crm.sales.email_settings.never_placeholder')
    expect(chosen(html, 'crm.sales.email_settings.open_points_label')).toBe('1')
    // The settings differ from the defaults, so they can be put back; nothing is edited yet, so there is no save bar.
    expect(html).toContain('data-settings-state="changed"')
    expect(html).toContain('crm.sales.email_settings.reset')
    expect(html).not.toContain('data-save-bar')
    expect(html).not.toContain('crm.common.save')
    expect(html).not.toContain('crm.sales.email_settings.read_only')
    expect(html).not.toMatch(/<fieldset[^>]*disabled/)
  })

  it('shows staff the same settings without a way to change them', () => {
    const html = render(false, { effort: 'low', never_say: ['unfortunately'] })
    expect(html).toMatch(/<fieldset[^>]*disabled=""/)
    expect(chosen(html, 'crm.sales.email_settings.effort_label')).toBe('low')
    expect(html).toContain('unfortunately')
    expect(html).toContain('crm.sales.email_settings.read_only')
    for (const control of ['crm.common.save', 'crm.sales.email_settings.reset', 'crm.sales.email_settings.never_remove', 'crm.sales.email_settings.never_placeholder', 'crm.common.add']) {
      expect(html).not.toContain(control)
    }
    expect(render(false)).toContain('crm.common.none')
  })

  it('is its own part of Email replies on the AI assistant\'s page, for a manager who manages integrations to edit', () => {
    const section = fs.readFileSync(path.resolve(__dirname, '../assistant/EmailRepliesTab.tsx'), 'utf8')
    expect(section).toMatch(/\{part === 'settings' && <EmailSettingsCard canEdit=\{canEdit\} \/>\}/)
    const page = fs.readFileSync(path.resolve(__dirname, '../assistant/AssistantPage.tsx'), 'utf8')
    expect(page).toMatch(/<EmailRepliesTab canEdit=\{can\.manage_integrations === true\}/)
  })
})
