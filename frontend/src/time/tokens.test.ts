import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { AREAS } from './lib/api'

/**
 * HexaTech Time Planner's hard rules, enforced on the source (as Content's and Loyalty's sweeps):
 *  1. Only Atelier `a-*` colour classes (and the `time-*` classes theme/time.css defines). An admin class paints the
 *     workspace in the full admin's palette; a portal class reads variables that exist only under [data-portal].
 *  2. Only the API areas lib/api.ts lists: every `/v1/…` path here is `/v1/admin/<area>`, and every call goes through
 *     timeUrl, which names the brand chosen (`brand_id`: a brand, or `all`; lib/brand.ts since 2026-12-01).
 *  3. Nothing from the other workspaces: they share src/workspace, never each other.
 *  4. Every rule of the stylesheet is scoped under [data-time]; its keyframes are named time-*, and what moves on a
 *     pseudo-element stops under reduced motion (the frame's rule stops the elements).
 *  5. A sentence of explanation is an (i) (owner 2026-11-29, "minimize copy … no need unnecessary descriptions"): the
 *     page header is the workspace's own compact ui/Page (never the shared PageHeader, which prints its line), and a
 *     labelled control with an explanation is ui/Field's TipField (never the shared Field's `hint`, a line under it).
 *  6. A time of day is the planner's own ui/TimeField (owner 2026-11-30, "modernize time pickup"): never the browser's
 *     `<input type="time">`, which draws its list in the browser's colours and its hours in the browser's 12-hour habit.
 *     A day is ui/DateField the same way (owner 2026-11-30, "improve calendar selection design"): never
 *     `<input type="date">`, whose calendar is the browser's own, in its colours, its habit of writing a day and its week.
 */
const DIR = path.resolve(__dirname)

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir).flatMap(entry => {
    const full = path.join(dir, entry)
    if (fs.statSync(full).isDirectory()) return sourceFiles(full)
    return /\.(tsx?|css)$/.test(entry) && !/\.test\.tsx?$/.test(entry) ? [full] : []
  })
}

const ADMIN_CLASS = /(?:^|[\s'"`{(])(?:hover:|focus:|focus-visible:|active:|disabled:|group-hover:|sm:|md:|lg:|xl:)*(?:bg|text|border|ring|divide|placeholder|from|to|via|outline|fill|stroke)-(?:dark-[a-z0-9]+|primary-\d{2,3}|t-primary|t-secondary|t-muted|white|black|accent|error|warning|info|gray-\d{2,3}|emerald-\d{2,3}|slate-\d{2,3}|blue-\d{2,3}|red-\d{2,3}|green-\d{2,3})(?:\/\d+)?(?=[\s'"`)}])/
const PORTAL_CLASS = /(?:^|[\s'"`{(])(?:[a-z-]+:)*(?:bg|text|border|ring|divide|placeholder|outline|rounded|shadow|font)-p-[a-z]/
const FOREIGN_WORKSPACE = /from\s+['"](?:\.\.\/)+(?:appointments|content|loyalty|portal|crm)\//
const RAW_API = /['"`]\/v1\//
// The workspace's own get( / send( from lib/api.ts, not a method of something else (searchParams.get('status')).
const API_CALL = /(?<![.\w])(?:get|send)(?:<[^>]*>)?\(\s*(?:'(?:post|put|patch|delete)'\s*,\s*)?[`'"]([a-z-]+)/g

describe('time workspace sweep', () => {
  const files = sourceFiles(DIR)

  it('actually scans the workspace (the folder is not empty)', () => {
    expect(files.length).toBeGreaterThan(20)
  })

  for (const file of files) {
    const rel = path.relative(DIR, file)
    const source = fs.readFileSync(file, 'utf8')
    const lines = source.split('\n')
    const hits = (re: RegExp) => lines.map((line, i) => (re.test(line) ? `${i + 1}: ${line.trim()}` : null)).filter((x): x is string => x !== null)

    it(`${rel} uses only a-* colours, calls only its areas and imports no other workspace`, () => {
      expect(hits(ADMIN_CLASS), `admin colour classes in ${rel}`).toEqual([])
      expect(hits(PORTAL_CLASS), `portal classes in ${rel}`).toEqual([])
      expect(hits(FOREIGN_WORKSPACE), `${rel} imports another workspace`).toEqual([])
      if (rel !== path.join('lib', 'api.ts')) expect(hits(RAW_API), `${rel} writes an API path; go through lib/api.ts`).toEqual([])
      const areas = [...source.matchAll(API_CALL)].map(m => m[1]).filter(area => !(AREAS as readonly string[]).includes(area))
      expect(areas, `${rel} calls an area HexaTech Time Planner does not list`).toEqual([])
    })
  }

  it('scopes every rule of its stylesheet under [data-time], names every keyframe time-*, and stops motion on pseudo-elements', () => {
    const raw = fs.readFileSync(path.join(DIR, 'theme/time.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    // Keyframes are not rules of the page: their names are the planner's own, and their steps are left out below.
    const keyframes = [...raw.matchAll(/@keyframes\s+([\w-]+)\s*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g)]
    expect(keyframes.length).toBeGreaterThan(4)
    for (const [, name] of keyframes) expect(name).toMatch(/^time-/)
    // A media query wraps rules; the rules inside are scoped like any other.
    const css = raw.replace(/@keyframes\s+[\w-]+\s*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '').replace(/@media[^{]+\{/g, '')
    const selectors = [...css.matchAll(/([^{}]+)\{/g)].map(m => m[1].trim()).filter(Boolean)
    expect(selectors.length).toBeGreaterThan(4)
    for (const selector of selectors) {
      for (const part of selector.split(',')) expect(part.trim(), selector).toMatch(/^\[data-time\]/)
    }
    // The frame stops every element's animation under reduced motion (workspace.css); a pseudo-element's is stopped here.
    const animatedPseudo = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(m => /::(before|after)/.test(m[1]) && /animation(-name)?\s*:(?!\s*none)/.test(m[2])).map(m => m[1].trim())
    const stopped = /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([^{}]*)\{\s*animation:\s*none;?\s*\}/.exec(raw)?.[1] ?? ''
    for (const selector of animatedPseudo.filter(sel => !/\[data-busy/.test(sel))) {
      for (const part of selector.split(',')) expect(stopped, `reduced motion stops ${part.trim()}`).toContain(part.trim())
    }
  })

  it('takes a time of day and a day through its own fields, never the browser’s time or date input', () => {
    const offenders = files.filter(file => /\.tsx$/.test(file)).flatMap(file => {
      const source = fs.readFileSync(file, 'utf8')
      return /type=["'](?:time|date|datetime-local|month|week)["']/.test(source) ? [path.relative(DIR, file)] : []
    })
    expect(offenders).toEqual([])
  })

  it('keeps explanations in (i)s: no shared page header, and no hint printed under a shared field', () => {
    const offenders = files.filter(file => /\.tsx$/.test(file)).flatMap(file => {
      const source = fs.readFileSync(file, 'utf8')
      const rel = path.relative(DIR, file)
      return [
        ...(/workspace\/ui\/PageHeader/.test(source) ? [`${rel}: imports the shared PageHeader`] : []),
        // `<Field label=… hint=…>` on the shared Field (TipField has no `hint`; its sentence is `tip`).
        ...[...source.matchAll(/<Field\b[^>]*?\bhint=/gs)].map(() => `${rel}: a hint under a shared Field`),
      ]
    })
    expect(offenders).toEqual([])
  })

  it('sets no text smaller than 12 px', () => {
    const small = files.flatMap(file => [...fs.readFileSync(file, 'utf8').matchAll(/text-\[(\d+(?:\.\d+)?)px\]/g)]
      .filter(m => Number(m[1]) < 12).map(m => `${path.relative(DIR, file)}: ${m[0]}`))
    expect(small).toEqual([])
  })
})
