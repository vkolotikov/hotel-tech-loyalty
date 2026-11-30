import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { Bot, BookOpen, Pencil } from 'lucide-react'
import { Card } from './Card'
import { Group, TipField } from './Field'
import { IconButton } from './IconButton'
import { InfoTip, Tipped } from './InfoTip'
import { Toggle } from './inputs'
import { Page } from './Page'
import { SectionNav, sectionAfter, stripScroll } from './SectionNav'
import { StatRow, StatTile } from './StatTile'
import { queued, staysFor } from './Toast'
import { tipLeft } from './tipLogic'

/**
 * The Time Planner's building blocks after the minimal-copy round (owner 2026-11-29: "minimize copy … no need
 * unnecessary descriptions … more icons … clean"): a sentence of explanation is an (i) — named for a screen reader,
 * shown on hover, focus and tap — and never a paragraph; an icon-only action carries its name.
 */
describe('the (i) that holds a sentence', () => {
  it('names its button with the sentence and keeps the bubble out of sight until asked', () => {
    const html = renderToStaticMarkup(<InfoTip text="What the page is for." />)
    expect(html).toMatch(/<button type="button" aria-label="What the page is for\."/)
    // The bubble is not read twice (the button's name says it), and shows by style alone: hover, focus within, tap.
    expect(html).toMatch(/<span aria-hidden="true" class="[^"]*\bhidden\b[^"]*group-hover\/tip:block group-focus-within\/tip:block[^"]*left-0">What the page is for\.<\/span>/)
    expect(renderToStaticMarkup(<InfoTip text="x" align="right" />)).toMatch(/group-focus-within\/tip:block right-0/)
  })

  it('lets anything explain itself the same way: focusable, the words read once, the bubble for the eye', () => {
    const html = renderToStaticMarkup(<Tipped as="li" data-badge="on_time" text="Finish five tasks on time" className="flex"><b>Right on time</b></Tipped>)
    expect(html).toMatch(/^<li data-badge="on_time" tabindex="0" class="group\/tip relative [^"]*flex">/)
    expect(html).toContain('<b>Right on time</b><span class="sr-only">Finish five tasks on time</span><span aria-hidden="true"')
  })

  it('keeps the bubble inside the page: from the button’s left edge, pushed back from either edge', () => {
    // Room enough: it starts where the button starts.
    expect(tipLeft({ left: 100, right: 120 }, 200, 1000)).toBe(0)
    // Near the right edge of a phone it is pushed left until it fits, 8 px from the edge.
    expect(tipLeft({ left: 300, right: 320 }, 288, 390)).toBe(390 - 288 - 8 - 300)
    // Aligned right it ends where the button ends, and is pushed right when that would leave the page.
    expect(tipLeft({ left: 500, right: 520 }, 200, 1000, 'right')).toBe(520 - 200 - 500)
    expect(tipLeft({ left: 20, right: 40 }, 200, 1000, 'right')).toBe(8 - 20)
    // Wider than the page: it keeps to the left gutter.
    expect(tipLeft({ left: 50, right: 70 }, 400, 390)).toBe(8 - 50)
  })
})

describe('a page and a card say what they are for in an (i)', () => {
  it('draws the header as one row: the area’s icon, the title, the sentence as an (i), a fact that is data, the actions', () => {
    const html = renderToStaticMarkup(
      <Page icon={Bot} title="Planner" line="The team’s day as lanes of hours." fact="Sunday, November 29" actions={<button type="button">Plan</button>}><p>body</p></Page>,
    )
    expect(html).toMatch(/<h1 title="Planner" class="[^"]*text-2xl[^"]*sm:text-\[28px\][^"]*">Planner<\/h1>/)
    expect(html).toContain('aria-label="The team’s day as lanes of hours."')
    // The sentence is nowhere as a paragraph of its own; the fact is.
    expect(html).not.toMatch(/<p[^>]*>The team’s day as lanes of hours\.<\/p>/)
    expect(html).toMatch(/<p data-page-fact="" class="[^"]*">Sunday, November 29<\/p>/)
    expect(html).toContain('<button type="button">Plan</button>')
    expect(html).toContain('<p>body</p>')
    // A page without a sentence or a fact has neither.
    const bare = renderToStaticMarkup(<Page title="Settings"><p>body</p></Page>)
    expect(bare).not.toContain('aria-label=')
    expect(bare).not.toContain('data-page-fact')
  })

  it('puts a card’s description in an (i) beside its title, and a short fact after it', () => {
    const html = renderToStaticMarkup(<Card title="Without a time" description="Give them a time, or let the AI fit them in." hint={3} icon={BookOpen} tone="ai"><p>body</p></Card>)
    expect(html).toContain('aria-label="Give them a time, or let the AI fit them in."')
    expect(html).not.toMatch(/<p[^>]*>Give them a time/)
    expect(html).toMatch(/<span data-card-hint="" class="[^"]*">3<\/span>/)
    expect(html).toContain('<p>body</p>')
    // Zero is a fact too; nothing is none.
    expect(renderToStaticMarkup(<Card title="A" hint={0}>x</Card>)).toContain('data-card-hint')
    expect(renderToStaticMarkup(<Card title="A">x</Card>)).not.toContain('data-card-hint')
  })
})

describe('sections, figures and actions', () => {
  it('moves between sections with the arrow keys, Home and End, round the ends', () => {
    const keys = ['week', 'buddy', 'rules'] as const
    expect(sectionAfter(keys, 'week', 'ArrowRight')).toBe('buddy')
    expect(sectionAfter(keys, 'rules', 'ArrowRight')).toBe('week')
    expect(sectionAfter(keys, 'week', 'ArrowLeft')).toBe('rules')
    expect(sectionAfter(keys, 'buddy', 'End')).toBe('rules')
    expect(sectionAfter(keys, 'buddy', 'Home')).toBe('week')
    expect(sectionAfter(keys, 'buddy', 'a')).toBeNull()
  })

  it('draws the sections as one strip of tabs: icon, title, what waits there; the caption is the tooltip', () => {
    const html = renderToStaticMarkup(
      <SectionNav label="Sections" idPrefix="s" panelId="p" value="pool" onChange={() => {}} sections={[
        { key: 'mine', icon: Bot, title: 'My bucket', caption: 'Yours, to plan when it suits' },
        { key: 'pool', icon: BookOpen, title: 'Open pool', badge: 2, tone: 'progress' },
      ]} />,
    )
    expect(html).toContain('role="tablist"')
    expect(html.match(/role="tab"/g)?.length).toBe(2)
    expect(html).toMatch(/id="s-pool" aria-selected="true" aria-controls="p" tabindex="0" data-section="pool"/)
    expect(html).toMatch(/id="s-mine" aria-selected="false" aria-controls="p" tabindex="-1" data-section="mine" title="Yours, to plan when it suits"/)
    // The caption is not a line under the title.
    expect(html).not.toMatch(/>Yours, to plan when it suits</)
    expect(html).toContain('>2</span>')
    // One row that scrolls sideways on a phone rather than wrapping.
    expect(html).toMatch(/role="tablist" aria-label="Sections" class="relative flex gap-1 overflow-x-auto/)
  })

  it('brings the chosen tab into sight by moving the strip alone', () => {
    const view = { scroll: 0, width: 340 }
    // In sight: nothing moves.
    expect(stripScroll({ left: 0, width: 120 }, view)).toBeNull()
    expect(stripScroll({ left: 200, width: 140 }, view)).toBeNull()
    // Past the right edge (Settings' last section on a phone): the strip moves until the tab ends 8 px from the edge.
    expect(stripScroll({ left: 700, width: 110 }, view)).toBe(700 + 110 - 340 + 8)
    // Left of what is shown: back to it, never before the start.
    expect(stripScroll({ left: 120, width: 100 }, { scroll: 400, width: 340 })).toBe(112)
    expect(stripScroll({ left: 4, width: 100 }, { scroll: 400, width: 340 })).toBe(0)
  })

  it('shows a figure with its label over it, a fact beside it, and what it counts as the tooltip', () => {
    const html = renderToStaticMarkup(<MemoryRouter><StatRow count={4} label="Today in figures"><StatTile label="Overdue" value={3} hint="2 late" tip="Open tasks from the last 30 days" icon={Bot} tone="danger" /></StatRow></MemoryRouter>)
    expect(html).toMatch(/role="group" aria-label="Today in figures" class="grid gap-2 grid-cols-2[^"]*lg:grid-cols-4"/)
    // What it counts is a bubble over the tile — on hover, focus and tap, so a phone reaches it — and is read out.
    expect(html).toMatch(/<div data-stat-tip="" tabindex="0" class="group\/tip relative [^"]*block[^"]*">/)
    expect(html).toContain('<span class="sr-only">Open tasks from the last 30 days</span>')
    expect(html).not.toContain('title="Open tasks from the last 30 days"')
    // A figure with nothing to explain is not a stop for the keyboard.
    expect(renderToStaticMarkup(<StatTile label="Tasks" value={4} />)).toMatch(/^<div class="block[^"]*">/)
    expect(html).toMatch(/<p class="line-clamp-2[^"]*" title="Overdue">Overdue<\/p>/)
    expect(html).toMatch(/<span class="shrink-0 font-a-display text-2xl[^"]*">3<\/span><span class="[^"]*">2 late<\/span>/)
    // A figure that leads somewhere is a link; without a fact there is none.
    const link = renderToStaticMarkup(<MemoryRouter><StatTile label="In the pool" value={2} to="/time/backlog" /></MemoryRouter>)
    expect(link).toMatch(/^<a class="block[^"]*" href="\/time\/backlog"/)
    expect(link).not.toContain('text-xs leading-snug text-a-text-2')
  })

  it('names an icon-only action for the pointer and the screen reader; a switch says whether it is on', () => {
    const html = renderToStaticMarkup(<MemoryRouter><IconButton icon={Pencil} label="Edit Anna’s profile" /><IconButton icon={Bot} label="Ask the assistant" to="/time/assistant" tone="ai" /><IconButton icon={Bot} label="Show people who are off" pressed /></MemoryRouter>)
    expect(html).toMatch(/<button type="button" aria-label="Edit Anna’s profile" title="Edit Anna’s profile" class="[^"]*h-9 w-9[^"]*">/)
    expect(html).toMatch(/<a aria-label="Ask the assistant" title="Ask the assistant" class="[^"]*time-ai-text[^"]*" href="\/time\/assistant"/)
    expect(html).toMatch(/aria-label="Show people who are off" title="Show people who are off" aria-pressed="true" class="[^"]*bg-a-accent\/15/)
    // Every icon is decoration: the name is the button's.
    expect((html.match(/aria-hidden="true"/g) ?? []).length).toBe(3)
  })
})

describe('a form explains itself with (i)s', () => {
  it('labels the control by its id, and keeps the (i) outside the label so a press on it never lands on the control', () => {
    const html = renderToStaticMarkup(<TipField label="Until" tip="At most 90 times." fact="Ends at 10:30">{id => <input id={id} />}</TipField>)
    const id = /<label for="([^"]+)"/.exec(html)?.[1]
    expect(id).toBeTruthy()
    expect(html).toContain(`<input id="${id}"/>`)
    expect(html).toMatch(/<\/label><span[^>]*><button type="button" aria-label="At most 90 times\."/)
    expect(html).toMatch(/<span class="ml-auto[^"]*">Ends at 10:30<\/span>/)
  })

  it('does the same for a switch and for a group of controls', () => {
    const toggle = renderToStaticMarkup(<Toggle label="Plan with AI" tip="Off: the rules plan." checked onChange={() => {}} />)
    expect(toggle).toMatch(/<label[^>]*><input type="checkbox" role="switch" class="peer sr-only" checked=""\/>/)
    expect(toggle).toMatch(/<\/label><span[^>]*><button type="button" aria-label="Off: the rules plan\."/)
    // No (i) without a sentence.
    expect(renderToStaticMarkup(<Toggle label="Plan with AI" checked={false} onChange={() => {}} />)).not.toContain('<button')
    const group = renderToStaticMarkup(<Group title="Break" tip="Kept free in the middle of their day."><i>choices</i></Group>)
    const titleId = /role="group" aria-labelledby="([^"]+)"/.exec(group)?.[1]
    expect(group).toContain(`<p id="${titleId}" class="text-sm font-semibold text-a-text">Break</p>`)
    expect(group).toContain('aria-label="Kept free in the middle of their day."')
    expect(group).toContain('<i>choices</i>')
  })
})

describe('figures in a tight column', () => {
  it('draws a dense tile as its icon beside the label, the figure, and its bar under it', () => {
    const html = renderToStaticMarkup(<StatRow count={4} columns="grid-cols-2 @[90rem]:grid-cols-4" label="Today in figures">
      <StatTile dense label="Done today" value="2/8" hint="25 %" bar={{ pct: 25, state: 'ok' }} icon={Bot} tone="success" />
      <StatTile dense label="Overdue" value={4} icon={Bot} tone="danger" />
    </StatRow>)
    // The columns are the caller's own (the page's width, not the window's).
    expect(html).toMatch(/^<div role="group" aria-label="Today in figures" class="grid gap-2 grid-cols-2 @\[90rem\]:grid-cols-4">/)
    expect(html).not.toContain('lg:grid-cols-4')
    // No icon chip: a small icon in the tone's colour before the label; the figure a size smaller.
    expect(html).toMatch(/<p class="flex min-w-0 items-center gap-1.5 text-xs[^"]*" title="Done today"><svg[^>]*class="[^"]*shrink-0 text-a-st-confirmed"/)
    expect(html).not.toContain('h-9 w-9')
    expect(html).toMatch(/<span class="shrink-0 font-a-display text-xl leading-7 text-a-text">2\/8<\/span><span class="min-w-0 truncate text-xs text-a-text-2">25 %<\/span>/)
    expect(html).toMatch(/data-stat-bar="25" class="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-a-surface-2"><span class="block h-full rounded-full time-load-ok" style="width:25%">/)
    // A figure without a bar keeps the bar's line empty, so the row stands level.
    expect(html).toMatch(/<span aria-hidden="true" class="mt-1.5 block h-1.5 overflow-hidden rounded-full "><\/span>/)
  })
})

describe('a line that says what happened', () => {
  it('keeps the last two with the new one, and only one that offers something to press', () => {
    const undo = { label: 'Undo', run: () => {} }
    type Line = { id: number; action?: { label: string; run: () => void } }
    const a: Line = { id: 1 }, b: Line = { id: 2 }, c: Line = { id: 3 }
    expect(queued<Line>([a, b, c], { id: 4 }).map(t => t.id)).toEqual([2, 3, 4])
    // A new Undo replaces the earlier one: the last change is the one to put back.
    expect(queued<Line>([a, { id: 2, action: undo }], { id: 3, action: undo }).map(t => t.id)).toEqual([1, 3])
    // A plain line leaves an Undo standing.
    expect(queued<Line>([{ id: 1, action: undo }], { id: 2 }).map(t => t.id)).toEqual([1, 2])
  })

  it('stays longer when it warns or offers something to press', () => {
    expect(staysFor({ tone: 'success' })).toBe(3500)
    expect(staysFor({ tone: 'danger' })).toBe(6000)
    expect(staysFor({ tone: 'success', action: { label: 'Undo', run: () => {} } })).toBe(6000)
  })
})
