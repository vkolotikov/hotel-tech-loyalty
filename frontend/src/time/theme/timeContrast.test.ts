import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { COLOR_OPTIONS } from '../../lib/plannerMeta'
import { TIME_SURFACES, accentTokens, contrast } from '../../workspace/theme/accent'

/**
 * HexaTech Time Planner's palette (2026-11-09, Dark by default): equal to TIME_SURFACES (the accent is worked out on it);
 * every text pair at 4.5:1 or better; the shared status tones, the danger tone and the AI's violet read on every surface
 * and on their own 12 % tints, in both themes; the now line and the load bars stand off the surfaces (3:1, a mark); the
 * accent's text reads for brand colours venues pick, and its ink on the accent by the shared 3:1 rule for bold labels.
 */
const css = readFileSync(new URL('./time.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const workspace = readFileSync(new URL('../../workspace/theme/workspace.css', import.meta.url), 'utf8')

function block(source: string, selector: string): Record<string, number[]> {
  const start = source.indexOf(`${selector} {`)
  if (start < 0) return {}
  const body = source.slice(start, source.indexOf('}', start))
  const vars: Record<string, number[]> = {}
  for (const m of body.matchAll(/--((?:a|time)-[a-z0-9-]+):\s*(\d+) (\d+) (\d+);/g)) vars[m[1]] = [Number(m[2]), Number(m[3]), Number(m[4])]
  return vars
}
/** A share the stylesheet gives a theme (`--time-task-wash: 16%`), as a fraction; the dark block's value over the light's. */
function share(theme: 'light' | 'dark', name: string): number {
  const read = (selector: string) => {
    const start = css.indexOf(`${selector} {`)
    const m = new RegExp(`--${name}:\\s*(\\d+)%`).exec(css.slice(start, css.indexOf('}', start)))
    return m ? Number(m[1]) / 100 : null
  }
  return (theme === 'dark' ? read('[data-time][data-theme="dark"]') : null) ?? read('[data-time]') ?? NaN
}
const rgbOf = (colour: string) => [1, 3, 5].map(i => parseInt(colour.slice(i, i + 2), 16))

const tokens = (theme: 'light' | 'dark'): Record<string, number[]> => theme === 'light'
  ? { ...block(workspace, '[data-workspace]'), ...block(css, '[data-time]') }
  : { ...block(workspace, '[data-workspace]'), ...block(workspace, '[data-workspace][data-theme="dark"]'), ...block(css, '[data-time]'), ...block(css, '[data-time][data-theme="dark"]') }
const hex = (c: number[]) => '#' + c.map(v => v.toString(16).padStart(2, '0')).join('')
const mix = (a: number[], b: number[], t: number) => a.map((v, i) => Math.round(v + (b[i] - v) * t))
const ratio = (a: number[], b: number[]) => contrast(hex(a), hex(b))

const PAIRS: [string, string][] = [
  ['a-text', 'a-canvas'], ['a-text', 'a-surface'], ['a-text', 'a-surface-2'],
  ['a-text-2', 'a-canvas'], ['a-text-2', 'a-surface'], ['a-text-2', 'a-surface-2'],
  ['a-side-text', 'a-side'], ['a-side-text', 'a-side-2'], ['a-side-text-2', 'a-side'], ['a-side-text-2', 'a-side-2'],
]
const SURFACES = ['a-canvas', 'a-surface', 'a-surface-2']
// 2026-11-28, recognition: gold as text (on gold's own tint), and the medals' gold, silver and bronze as marks.
const TONES = ['a-danger', 'a-st-pending', 'a-st-confirmed', 'a-st-progress', 'a-st-completed', 'a-st-cancelled', 'time-ai-text', 'time-gold-text']
const MARKS = ['time-now', 'time-load-ok', 'time-load-high', 'time-load-over', 'time-gold', 'time-silver', 'time-bronze', 'time-buddy-leaf', 'time-buddy-rose', 'time-buddy-flame', 'time-buddy-sky']
const BRANDS = ['#3b82f6', '#1e3a8a', '#0f766e', '#f5c518', '#e11d48', '#ffffff', '#000000']

for (const theme of ['light', 'dark'] as const) {
  describe(`time palette — ${theme}`, () => {
    const t = tokens(theme)

    it('is the palette TIME_SURFACES holds', () => {
      const s = TIME_SURFACES[theme]
      expect([hex(t['a-canvas']), hex(t['a-surface']), hex(t['a-surface-2']), hex(t['a-side'])]).toEqual([s.canvas, s.surface, s.surface2, s.side])
    })

    for (const [fg, bg] of PAIRS) {
      it(`--${fg} on --${bg} is at least 4.5:1`, () => {
        expect(ratio(t[fg], t[bg])).toBeGreaterThanOrEqual(4.5)
      })
    }

    for (const tone of TONES) {
      it(`--${tone} reads on every surface and on its own 12 % tint`, () => {
        const ink = tone === 'time-ai-text' ? t['time-ai'] : tone === 'time-gold-text' ? t['time-gold'] : t[tone]
        for (const surface of SURFACES) {
          expect(ratio(t[tone], t[surface]), `${tone} on ${surface}`).toBeGreaterThanOrEqual(4.5)
          expect(ratio(t[tone], mix(t[surface], ink, 0.12)), `${tone} on its tint over ${surface}`).toBeGreaterThanOrEqual(4.5)
        }
      })
    }

    for (const mark of MARKS) {
      it(`--${mark} stands off every surface (3:1, a mark beside text)`, () => {
        for (const surface of SURFACES) expect(ratio(t[mark], t[surface]), `${mark} on ${surface}`).toBeGreaterThanOrEqual(3)
      })
    }

    it('the ink on a medal reads on its fill (4.5:1: a place is written small)', () => {
      // A gold fill runs from its light to the gold: small text sits on it ("+12 points", a place), so both ends count.
      expect(ratio(t['time-gold-ink'], t['time-gold']), 'ink on gold').toBeGreaterThanOrEqual(4.5)
      expect(ratio(t['time-gold-ink'], t['time-gold-hi']), 'ink on the light of gold').toBeGreaterThanOrEqual(4.5)
      expect(ratio(t['a-surface'], t['time-silver']), 'surface on silver').toBeGreaterThanOrEqual(4.5)
      expect(ratio(t['a-surface'], t['time-bronze']), 'surface on bronze').toBeGreaterThanOrEqual(4.5)
    })

    it('a character’s face reads on its body (3:1: a mouth and closed eyes are lines, not text)', () => {
      // Nimbo wears the sky, Bolt the medals' silver.
      for (const body of ['time-buddy-leaf', 'time-buddy-rose', 'time-buddy-flame', 'time-buddy-sky', 'time-silver']) {
        expect(ratio(t['time-gold-ink'], t[body]), `the face on ${body}`).toBeGreaterThanOrEqual(3)
      }
    })

    it('what a character wears stands off the page behind it (3:1): a cap and a cape, a top hat, headphones', () => {
      // A cap and a cape are rose, or sky on the two warm bodies; a top hat is the AI's violet; headphones the text's colour.
      for (const gear of ['time-buddy-rose', 'time-buddy-sky', 'time-ai', 'a-text']) {
        for (const surface of SURFACES) expect(ratio(t[gear], t[surface]), `${gear} on ${surface}`).toBeGreaterThanOrEqual(3)
      }
      // Against a body it is the hue and the outfit's dark edge that tell them apart, which a luminance ratio does not
      // measure: the stylesheet gives the two warm bodies the sky instead of the rose for that.
    })

    it('a task’s title, time and icon read on its card, plain and pointed at or lifted, in every colour a venue can pick', () => {
      // time.css: the card is the type's colour mixed into the surface (most at its start, least at its end); the title
      // is the page's text and the time its second text; the icon is the colour mixed into the text.
      const wash = share(theme, 'time-task-wash'), strong = share(theme, 'time-task-strong'), ink = share(theme, 'time-task-ink')
      expect(wash).toBeGreaterThan(0.1)
      expect(strong).toBeGreaterThan(wash)
      // The card fades: its far end carries less of the colour than its start, in both states.
      expect(share(theme, 'time-task-wash-2')).toBeLessThan(wash)
      expect(share(theme, 'time-task-strong-2')).toBeLessThan(strong)
      // The colours the settings offer, and the grey of a task without a type (the stylesheet's fallback).
      for (const colour of [...COLOR_OPTIONS.map(rgbOf), t['a-text-2']]) {
        const icon = mix(t['a-text'], colour, ink)
        // The strongest wash is the hardest ground; the fainter end and the plain state only read better.
        for (const fill of [wash, strong]) {
          const card = mix(t['a-surface'], colour, fill)
          expect(ratio(t['a-text'], card), `title on ${hex(colour)} at ${fill}`).toBeGreaterThanOrEqual(4.5)
          expect(ratio(t['a-text-2'], card), `time on ${hex(colour)} at ${fill}`).toBeGreaterThanOrEqual(4.5)
          expect(ratio(icon, card), `icon on ${hex(colour)} at ${fill}`).toBeGreaterThanOrEqual(3)
        }
        // The edge is the colour itself: a mark that stands off the card beside it.
        expect(ratio(colour, mix(t['a-surface'], colour, wash)), `${hex(colour)} edge`).toBeGreaterThanOrEqual(1.5)
      }
    })

    it('a finished task reads on its green light, and its badge’s tick on the badge', () => {
      // time.css: a finished card runs from a breath of its type's colour to the "done" green mixed into the surface
      // (more when it is pointed at); the badge is the green itself with its tick in the surface's colour.
      const done = share(theme, 'time-done-wash'), strong = share(theme, 'time-done-strong')
      expect(done).toBeGreaterThan(0.1)
      expect(strong).toBeGreaterThan(done)
      for (const fill of [done, strong]) {
        const card = mix(t['a-surface'], t['a-st-confirmed'], fill)
        expect(ratio(t['a-text'], card), `title at ${fill}`).toBeGreaterThanOrEqual(4.5)
        expect(ratio(t['a-text-2'], card), `time at ${fill}`).toBeGreaterThanOrEqual(4.5)
      }
      // The badge stands off every card it sits on, and its tick off the badge (marks: 3:1).
      expect(ratio(t['a-surface'], t['a-st-confirmed']), 'tick on badge').toBeGreaterThanOrEqual(3)
      expect(ratio(t['a-st-confirmed'], mix(t['a-surface'], t['a-st-confirmed'], strong)), 'badge on a finished card').toBeGreaterThanOrEqual(3)
      // The open ring is the second text colour: a mark on the strongest wash of any type.
      for (const colour of COLOR_OPTIONS.map(rgbOf)) {
        expect(ratio(t['a-text-2'], mix(t['a-surface'], colour, share(theme, 'time-task-strong'))), `ring on ${hex(colour)}`).toBeGreaterThanOrEqual(3)
      }
    })

    it('works the accent out so its text reads on the surfaces, and its ink on the accent by the 3:1 rule of bold labels', () => {
      for (const brand of BRANDS) {
        const a = accentTokens(brand, theme, TIME_SURFACES[theme])
        expect(contrast(a.text, TIME_SURFACES[theme].surface), `${brand} text`).toBeGreaterThanOrEqual(4.5)
        expect(contrast(a.ink, a.accent), `${brand} ink`).toBeGreaterThanOrEqual(3)
      }
    })
  })
}
