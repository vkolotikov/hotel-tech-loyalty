import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CRM_SURFACES, accentTokens, contrast } from '../../workspace/theme/accent'

/**
 * The home screen's stylesheet (round 6, 2026-12-05): every rule under [data-crm], every keyframe its own, nothing that
 * moves on a pseudo-element or without end left running for a device that asked for less motion — and the hero's two
 * lines of text at 4.5:1 on the strongest glow the aurora can make, for every brand colour the palette test knows.
 */
const css = readFileSync(new URL('./home.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const crm = readFileSync(new URL('../theme/crm.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const workspace = readFileSync(new URL('../../workspace/theme/workspace.css', import.meta.url), 'utf8')

/** The stylesheet's rules outside @keyframes, each with its selector and whether a reduced-motion block holds it. */
function rules(source: string): { selector: string; body: string; reduce: boolean }[] {
  const out: { selector: string; body: string; reduce: boolean }[] = []
  const walk = (text: string, reduce: boolean) => {
    let i = 0
    while (i < text.length) {
      const open = text.indexOf('{', i)
      if (open < 0) break
      let depth = 1
      let close = open + 1
      while (close < text.length && depth > 0) {
        if (text[close] === '{') depth++
        if (text[close] === '}') depth--
        close++
      }
      const head = text.slice(i, open).trim()
      const body = text.slice(open + 1, close - 1)
      if (head.startsWith('@media')) walk(body, reduce || /prefers-reduced-motion:\s*reduce/.test(head))
      else if (!head.startsWith('@keyframes')) out.push({ selector: head, body, reduce })
      i = close
    }
  }
  walk(source, false)
  return out
}

const all = rules(css)
const keyframes = [...css.matchAll(/@keyframes\s+([\w-]+)/g)].map(m => m[1])

describe('the home screen’s stylesheet', () => {
  it('scopes every rule under [data-crm]', () => {
    expect(all.length).toBeGreaterThan(40)
    for (const { selector } of all) for (const part of selector.split(',')) expect(part.trim(), selector).toMatch(/^\[data-crm\]/)
  })

  it('names every keyframe crm-home-*, and animates only with those', () => {
    expect(keyframes.length).toBeGreaterThan(8)
    for (const name of keyframes) expect(name).toMatch(/^crm-home-/)
    for (const { selector, body } of all) {
      for (const m of body.matchAll(/animation:\s*([\w-]+)/g)) {
        if (m[1] !== 'none') expect(keyframes, `${selector} animates with ${m[1]}`).toContain(m[1])
      }
    }
  })

  it('rests what the frame’s rule cannot stop: pseudo-elements, and what would never end', () => {
    const rested = all.filter(r => r.reduce && /animation:\s*none\s*!important|display:\s*none/.test(r.body)).flatMap(r => r.selector.split(',').map(s => s.trim()))
    const moving = all.filter(r => !r.reduce && /animation:\s*crm-home-/.test(r.body))
    const needs = moving.filter(r => /::(before|after)/.test(r.selector) || /\binfinite\b/.test(r.body))
    expect(needs.length).toBeGreaterThan(3)
    for (const { selector } of needs) {
      for (const part of selector.split(',').map(s => s.trim())) {
        // A rule for one child, or one tone, of a class rests with the class.
        const base = part.replace(/:nth-child\([^)]*\)/g, '').replace(/\[data-tone="[^"]*"\]/g, '')
        expect(rested, part).toContain(base)
      }
    }
  })
})

function block(source: string, selector: string): Record<string, string> {
  const start = source.indexOf(`${selector} {`)
  if (start < 0) return {}
  const body = source.slice(start, source.indexOf('}', start))
  return Object.fromEntries([...body.matchAll(/--((?:a|crm)-[a-z0-9-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]))
}
const tokens = (theme: 'light' | 'dark'): Record<string, string> => theme === 'light'
  ? { ...block(workspace, '[data-workspace]'), ...block(crm, '[data-crm]'), ...block(css, '[data-crm]') }
  : {
    ...block(workspace, '[data-workspace]'), ...block(workspace, '[data-workspace][data-theme="dark"]'), ...block(crm, '[data-crm]'),
    ...block(crm, '[data-crm][data-theme="dark"]'), ...block(css, '[data-crm]'), ...block(css, '[data-crm][data-theme="dark"]'),
  }
const rgb = (value: string) => value.split(/\s+/).map(Number)
const hex = (c: number[]) => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')
const unhex = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
const over = (ground: number[], paint: number[], alpha: number) => ground.map((v, i) => v + (paint[i] - v) * alpha)
const BRANDS = ['#3b82f6', '#1e3a8a', '#0f766e', '#f5c518', '#e11d48', '#ffffff', '#000000']

describe('the hero’s words on its aurora', () => {
  for (const theme of ['light', 'dark'] as const) {
    const t = tokens(theme)
    const glow = Number(t['crm-home-glow'])
    const glowAi = Number(t['crm-home-glow-ai'])

    it(`keeps both glows a number between 0 and 1 in ${theme}`, () => {
      for (const g of [glow, glowAi]) {
        expect(g).toBeGreaterThan(0)
        expect(g).toBeLessThan(1)
      }
    })

    it(`reads at 4.5:1 where every light of the aurora overlaps, for each brand colour, in ${theme}`, () => {
      for (const brand of BRANDS) {
        const accent = unhex(accentTokens(brand, theme, CRM_SURFACES[theme]).accent)
        // The three lights at their strongest, one over the other: the accent, the AI's violet, the fainter accent.
        const ground = over(over(over(rgb(t['a-surface']), accent, glow), rgb(t['crm-ai']), glowAi), accent, glow * 0.4)
        expect(contrast(hex(rgb(t['a-text'])), hex(ground)), `${brand}: text`).toBeGreaterThanOrEqual(4.5)
        expect(contrast(hex(rgb(t['crm-home-soft'])), hex(ground)), `${brand}: second line`).toBeGreaterThanOrEqual(4.5)
      }
    })

    it(`keeps the second line readable on the plain surfaces too, in ${theme}`, () => {
      for (const surface of ['a-surface', 'a-surface-2', 'a-canvas']) expect(contrast(hex(rgb(t['crm-home-soft'])), hex(rgb(t[surface])))).toBeGreaterThanOrEqual(4.5)
    })
  }
})
