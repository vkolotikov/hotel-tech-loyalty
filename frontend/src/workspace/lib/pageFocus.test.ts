import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { focusPage } from './pageFocus'

const body = { tag: 'body' }
function page() {
  const calls: unknown[] = []
  return { calls, focus: (options?: FocusOptions) => { calls.push(options) } }
}

describe('focusPage: the keyboard starts again from the page after a route change', () => {
  it('hands the focus to the page without scrolling to it', () => {
    const main = page()
    expect(focusPage(main, { activeElement: body, body })).toBe(true)
    // Without this the browser scrolls a tall <main> to the window's top: HexaTech Content opened 110 px down, its
    // top bar and the trial notice out of sight (found 2026-12-04).
    expect(main.calls).toEqual([{ preventScroll: true }])
  })

  it('leaves the focus where something still holds it', () => {
    const main = page()
    expect(focusPage(main, { activeElement: { tag: 'a' }, body })).toBe(false)
    expect(main.calls).toEqual([])
  })

  it('does nothing without a page or a document', () => {
    expect(focusPage(null, { activeElement: body, body })).toBe(false)
    expect(focusPage(page(), undefined)).toBe(false)
  })
})

/** Every source file under src, tests left out. */
function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) sources(path, out)
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path)
  }
  return out
}

describe('the frames share one way of doing it', () => {
  const src = join(__dirname, '..', '..')
  const files = sources(src).map(path => ({ path: relative(src, path).replace(/\\/g, '/'), text: readFileSync(path, 'utf8') }))

  it('no frame keeps its own copy of the effect', () => {
    const copies = files.filter(file => /activeElement === document\.body\)\s*main\.current\?\.focus\(/.test(file.text))
    expect(copies.map(file => file.path)).toEqual([])
  })

  it('the five workspace frames use the shared hook', () => {
    const users = files.filter(file => file.text.includes('usePageFocus(main, pathname)')).map(file => file.path).sort()
    expect(users).toEqual([
      'appointments/AppointmentsShell.tsx',
      'content/ContentShell.tsx',
      'crm/CrmShell.tsx',
      'loyalty/LoyaltyShell.tsx',
      'time/TimeShell.tsx',
    ])
  })
})
