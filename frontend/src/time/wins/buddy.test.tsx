import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import en from '../i18n/wins.en.json'
import type { RecognitionMe } from '../lib/types'
import { Buddy } from './Buddy'
import {
  BUDDY_KINDS, GEAR, MOODS, NO_BUDDY, NO_GEAR, buddiesOn, buddyOf, cheerMood, choiceOf, crowned, gearInUse, gearOf, gearOptions, lookOf, moodOf, nextUnlock,
  podiumBuddy, topGear, unlockedBetween,
} from './buddyLogic'
import { LEVEL_TITLES } from './winsLogic'
import { BUDDY_NAMES, BUDDY_SAYS, GEAR_WORDS, LEVEL_WORDS } from './words'

/** The server's list of outfits and the level that unlocks each (Buddies::GEAR). */
const GEAR_RULES = { points: {}, daily_goal: 3, planned_share: 60, day_task_cap: 15, gear: { bowtie: 2, cap: 3, shades: 5, headphones: 7, tophat: 10, cape: 13 } }

const today = (extra: Partial<RecognitionMe['today']> = {}): RecognitionMe['today'] => ({
  planned: 4, done: 0, goal: 3, goal_met: false, sweep: false, day_planned: false, planned_pct: 40, important_done: 0, points: 0, ...extra,
})

describe('which character, and whether any', () => {
  it('draws the six the server names and nothing it does not know', () => {
    expect(BUDDY_KINDS).toEqual(['hexi', 'pip', 'miu', 'ember', 'nimbo', 'bolt'])
    expect(BUDDY_KINDS.map(buddyOf)).toEqual(['hexi', 'pip', 'miu', 'ember', 'nimbo', 'bolt'])
    // None, nothing, and a character of a newer server this build cannot draw: no character.
    expect([buddyOf(null), buddyOf(undefined), buddyOf('none'), buddyOf('dragon'), buddyOf(7)]).toEqual([null, null, null, null, null])
  })

  it('reads a person’s own choice: a character, none, or nothing yet', () => {
    expect([choiceOf('miu'), choiceOf(NO_BUDDY), choiceOf(null), choiceOf('dragon')]).toEqual(['miu', 'none', null, null])
  })

  it('shows characters only where the answer says the organisation does', () => {
    expect([buddiesOn({ buddies: true }), buddiesOn({ buddies: false })]).toEqual([true, false])
    // An answer that does not say (an older server, while a release is under way): none, so nothing is offered that could not be saved.
    expect([buddiesOn({}), buddiesOn(undefined)]).toEqual([false, false])
    expect([lookOf({ buddies: true }, { buddy: 'pip' }), lookOf({ buddies: false }, { buddy: 'pip' }), lookOf({}, { buddy: 'pip' }), lookOf({ buddies: true }, { buddy: null }), lookOf({ buddies: true }, null)])
      .toEqual([{ kind: 'pip', gear: null }, null, null, null, null])
  })

  it('dresses a character in the outfit the answer names, and in nothing it cannot draw', () => {
    expect(lookOf({ buddies: true }, { buddy: 'bolt', gear: 'tophat' })).toEqual({ kind: 'bolt', gear: 'tophat' })
    expect(lookOf({ buddies: true }, { buddy: 'bolt', gear: 'jetpack' })).toEqual({ kind: 'bolt', gear: null })
    // An outfit without a character is nothing to draw.
    expect(lookOf({ buddies: true }, { buddy: null, gear: 'cap' })).toBeNull()
    expect(GEAR).toEqual(['bowtie', 'cap', 'shades', 'headphones', 'tophat', 'cape'])
    expect([gearOf('cape'), gearOf('none'), gearOf(null), gearOf('jetpack'), gearOf(3)]).toEqual(['cape', null, null, null, null])
    expect(GEAR.filter(topGear)).toEqual(['cap', 'headphones', 'tophat'])
    expect([topGear(null), topGear(undefined)]).toEqual([false, false])
  })
})

describe('the outfits a level unlocks', () => {
  it('lists them in the order they unlock, from the server’s own list, each open or locked at the person’s level', () => {
    expect(gearOptions(GEAR_RULES, 4)).toEqual([
      { gear: 'bowtie', level: 2, unlocked: true }, { gear: 'cap', level: 3, unlocked: true }, { gear: 'shades', level: 5, unlocked: false },
      { gear: 'headphones', level: 7, unlocked: false }, { gear: 'tophat', level: 10, unlocked: false }, { gear: 'cape', level: 13, unlocked: false },
    ])
    expect(gearOptions(GEAR_RULES, 1).filter(option => option.unlocked)).toEqual([])
    expect(gearOptions(GEAR_RULES, undefined).filter(option => option.unlocked)).toEqual([])
    expect(gearOptions(GEAR_RULES, 20).every(option => option.unlocked)).toBe(true)
    // The server's order and levels, not a copy here: another list is read as it is, and what cannot be drawn is left out.
    expect(gearOptions({ ...GEAR_RULES, gear: { cape: 2, jetpack: 3, bowtie: 9 } }, 5)).toEqual([{ gear: 'cape', level: 2, unlocked: true }, { gear: 'bowtie', level: 9, unlocked: false }])
    // An answer without the list (an older server): nothing to offer.
    expect(gearOptions({ points: {}, daily_goal: 3, planned_share: 60, day_task_cap: 15 }, 9)).toEqual([])
    expect(gearOptions(undefined, 9)).toEqual([])
  })

  it('names the next one a level will bring, and what a step up unlocked', () => {
    expect(nextUnlock(GEAR_RULES, 1)).toEqual({ gear: 'bowtie', level: 2, unlocked: false })
    expect(nextUnlock(GEAR_RULES, 5)?.gear).toBe('headphones')
    expect(nextUnlock(GEAR_RULES, 13)).toBeNull()
    expect(unlockedBetween(GEAR_RULES, 1, 2)).toEqual(['bowtie'])
    expect(unlockedBetween(GEAR_RULES, 3, 4)).toEqual([])
    // Two levels at once bring both.
    expect(unlockedBetween(GEAR_RULES, 1, 3)).toEqual(['bowtie', 'cap'])
  })

  it('marks in the picker what is worn: the person’s choice of nothing, else what the answer shows', () => {
    expect(gearInUse({ gear: 'cap', gear_choice: null })).toBe('cap')
    expect(gearInUse({ gear: 'bowtie', gear_choice: 'bowtie' })).toBe('bowtie')
    expect(gearInUse({ gear: null, gear_choice: NO_GEAR })).toBe('none')
    // Level 1, never chose: nothing yet.
    expect(gearInUse({ gear: null, gear_choice: null })).toBeNull()
    expect(gearInUse({})).toBeNull()
  })
})

describe('a character’s mood follows the day', () => {
  it('sleeps with nothing planned, is ready before the first task, busy after it, proud at the goal, and parties at a clean sweep', () => {
    expect(moodOf(today({ planned: 0 }))).toBe('sleepy')
    expect(moodOf(today())).toBe('ready')
    expect(moodOf(today({ done: 1 }))).toBe('busy')
    expect(moodOf(today({ done: 3, goal_met: true }))).toBe('proud')
    expect(moodOf(today({ done: 4, goal_met: true, sweep: true }))).toBe('party')
    // Work finished on a day with nothing planned for it (an overdue task done today): awake and busy.
    expect(moodOf(today({ planned: 0, done: 1 }))).toBe('busy')
    expect(MOODS).toEqual(['sleepy', 'ready', 'busy', 'proud', 'party'])
  })

  it('crowns the week’s leader among more than one, where places are told', () => {
    expect(crowned({ rank: 1, of: 5 })).toBe(true)
    expect([crowned({ rank: 2, of: 5 }), crowned({ rank: 1, of: 1 }), crowned({ rank: null, of: null }), crowned({ rank: 1, of: null })]).toEqual([false, false, false, false])
  })

  it('puts the winner on the podium crowned and celebrating, the others proud, and nobody without a character', () => {
    const on = { buddies: true }
    expect(podiumBuddy(on, { buddy: 'pip' }, 1)).toEqual({ kind: 'pip', gear: null, mood: 'party', crown: true })
    expect(podiumBuddy(on, { buddy: 'miu', gear: 'cape' }, 2)).toEqual({ kind: 'miu', gear: 'cape', mood: 'proud', crown: false })
    expect(podiumBuddy(on, { buddy: 'ember' }, 3)).toEqual({ kind: 'ember', gear: null, mood: 'proud', crown: false })
    expect([podiumBuddy(on, { buddy: null }, 1), podiumBuddy(on, {}, 2), podiumBuddy(on, { buddy: 'dragon' }, 1), podiumBuddy({ buddies: false }, { buddy: 'pip' }, 1)]).toEqual([null, null, null, null])
  })

  it('parties for the big moments of a celebration and is proud of the smaller ones', () => {
    expect([cheerMood({ big: true }), cheerMood({ big: false })]).toEqual(['party', 'proud'])
  })
})

describe('the characters as they are drawn', () => {
  const draw = (props: Parameters<typeof Buddy>[0]) => renderToStaticMarkup(<Buddy {...props} />)

  it('draws every character in every mood as decoration, with its kind and mood for the stylesheet', () => {
    for (const kind of BUDDY_KINDS) {
      for (const mood of MOODS) {
        const html = draw({ kind, mood, size: 64 })
        expect(html).toMatch(new RegExp(`^<svg viewBox="0 0 120 120" width="64" height="64" aria-hidden="true" focusable="false" data-kind="${kind}" data-mood="${mood}" class="time-buddy shrink-0 "`))
        // One body, two arms, two feet, and no words of its own.
        expect((html.match(/time-buddy-arm-[lr]/g) ?? []).length).toBe(2)
        expect((html.match(/class="time-buddy-foot"/g) ?? []).length).toBe(2)
        expect(html.replace(/<[^>]+>/g, '')).toBe('')
      }
    }
  })

  it('closes the eyes asleep, opens them awake, and laughs at a party', () => {
    const asleep = draw({ kind: 'pip', mood: 'sleepy' })
    expect(asleep).toContain('class="time-buddy-zzz"')
    expect(asleep).not.toContain('class="time-buddy-eyes"')
    expect(asleep).not.toContain('class="time-buddy-sparks"')
    for (const mood of ['ready', 'busy', 'proud'] as const) {
      const awake = draw({ kind: 'pip', mood })
      expect(awake).toContain('class="time-buddy-eyes"')
      expect(awake).not.toContain('class="time-buddy-zzz"')
    }
    const party = draw({ kind: 'pip', mood: 'party' })
    expect(party).toContain('class="time-buddy-sparks"')
    expect(party).toContain('class="time-buddy-tongue"')
    expect(party).not.toContain('class="time-buddy-eyes"')
    // Each mood has a mouth of its own.
    expect(new Set(MOODS.map(mood => draw({ kind: 'hexi', mood }).match(/<g transform="translate\(0 0\)">(.*?)<\/g>(?:<g transform|<\/g>)/)?.[1])).size).toBe(MOODS.length)
  })

  it('gives each character what is its own: an antenna, a sprout, ears and a tail, a flame’s heart', () => {
    expect(draw({ kind: 'hexi' })).toContain('class="time-buddy-bulb"')
    expect((draw({ kind: 'pip' }).match(/class="time-buddy-leaf"/g) ?? []).length).toBe(2)
    const miu = draw({ kind: 'miu' })
    expect(miu).toContain('time-buddy-tail')
    expect(miu).toContain('class="time-buddy-whisker"')
    expect((miu.match(/class="time-buddy-inner"/g) ?? []).length).toBe(2)
    expect(draw({ kind: 'ember' })).toContain('class="time-buddy-glow"')
    // A cloud of five puffs on a base; a robot with a screen for its face, a lamp on its head and two ear knobs.
    const nimbo = draw({ kind: 'nimbo' })
    expect(nimbo).toMatch(/<g class="time-buddy-skin">(<circle [^>]*><\/circle>){5}<rect [^>]*><\/rect><\/g>/)
    const bolt = draw({ kind: 'bolt' })
    expect(bolt).toContain('class="time-buddy-panel"')
    expect(bolt).toContain('class="time-buddy-bulb time-buddy-lamp"')
    expect((bolt.match(/class="time-buddy-bulb"/g) ?? []).length).toBe(2)
    // A different body for each.
    expect(new Set(BUDDY_KINDS.map(kind => draw({ kind }).match(/<(polygon|circle|rect|path|g) class="time-buddy-skin[^>]*>/g)?.join(''))).size).toBe(6)
  })

  it('dresses a character in its outfit, as decoration without words, on every character', () => {
    for (const kind of BUDDY_KINDS) {
      for (const gear of GEAR) {
        const html = draw({ kind, gear })
        expect(html, `${kind} ${gear}`).toMatch(new RegExp(`^<svg [^>]*data-kind="${kind}" data-mood="ready" data-gear="${gear}" class`))
        expect((html.match(new RegExp(`<g data-gear="${gear}"`, 'g')) ?? []).length, `${kind} ${gear}`).toBe(1)
        expect(html.replace(/<[^>]+>/g, '')).toBe('')
        // No number that failed to work out in a drawing's coordinates.
        expect(html).not.toMatch(/NaN|undefined|Infinity/)
      }
      expect(draw({ kind })).not.toContain('data-gear')
      expect(draw({ kind, gear: null })).not.toContain('time-gear-')
    }
  })

  it('puts a hat in place of what sits on top, keeps it under headphones, and lets shades cover the eyes', () => {
    for (const hat of ['cap', 'tophat'] as const) {
      expect(draw({ kind: 'hexi', gear: hat })).not.toContain('class="time-buddy-bulb"')
      expect(draw({ kind: 'pip', gear: hat })).not.toContain('class="time-buddy-leaf"')
      expect(draw({ kind: 'bolt', gear: hat })).not.toContain('time-buddy-lamp')
      // A cat keeps its ears beside a small hat, a robot its ear knobs.
      expect(draw({ kind: 'miu', gear: hat })).toContain('class="time-buddy-inner"')
      expect((draw({ kind: 'bolt', gear: hat }).match(/class="time-buddy-bulb"/g) ?? []).length).toBe(2)
    }
    expect(draw({ kind: 'hexi', gear: 'headphones' })).toContain('class="time-buddy-bulb"')
    expect(draw({ kind: 'bolt', gear: 'headphones' })).toContain('time-buddy-lamp')
    // Headphones sit where a robot's ear knobs are.
    expect(draw({ kind: 'bolt', gear: 'headphones' })).not.toContain('class="time-buddy-bulb"')
    // Shades are drawn after the eyes, inside the face (so they sit as low as the face does).
    expect(draw({ kind: 'ember', gear: 'shades' })).toMatch(/<g transform="translate\(0 5\)">.*class="time-buddy-eyes".*<g data-gear="shades">/)
    // The cape is behind everything else of the character.
    expect(draw({ kind: 'pip', gear: 'cape' })).toMatch(/<g class="time-buddy-all"><g data-gear="cape" class="time-gear-flow">/)
  })

  it('gives the head to the crown: the leader’s hat or headphones wait, the rest stays on', () => {
    for (const gear of ['cap', 'tophat', 'headphones'] as const) {
      const html = draw({ kind: 'nimbo', gear, crown: true })
      expect(html).toContain('class="time-buddy-crown"')
      expect(html).not.toContain('data-gear')
    }
    for (const gear of ['bowtie', 'shades', 'cape'] as const) {
      const html = draw({ kind: 'nimbo', gear, crown: true })
      expect(html).toContain('class="time-buddy-crown"')
      expect(html).toContain(`<g data-gear="${gear}"`)
    }
  })

  it('crowns the leader in place of what sits on top, and stands still in a list', () => {
    const crowned = draw({ kind: 'hexi', mood: 'party', crown: true })
    expect(crowned).toContain('data-crown="true"')
    expect(crowned).toContain('class="time-buddy-crown"')
    expect(crowned).not.toContain('class="time-buddy-bulb"')
    expect(draw({ kind: 'pip', crown: true })).not.toContain('class="time-buddy-leaf"')
    // A cat keeps its ears under the crown.
    expect(draw({ kind: 'miu', crown: true })).toContain('class="time-buddy-inner"')
    expect(draw({ kind: 'hexi' })).not.toContain('time-buddy-crown')
    expect(draw({ kind: 'hexi' })).not.toContain('data-crown')
    expect(draw({ kind: 'ember', still: true })).toContain('data-still="true"')
    expect(draw({ kind: 'ember' })).not.toContain('data-still')
    expect(draw({ kind: 'ember', size: 148, className: 'time-buddy-peek' })).toContain('class="time-buddy shrink-0 time-buddy-peek"')
  })
})

describe('the characters’ default words are the English bundle’s', () => {
  it('for every name and every call', () => {
    for (const kind of BUDDY_KINDS) expect(BUDDY_NAMES[kind]).toBe((en.buddy.name as Record<string, string>)[kind])
    for (const mood of MOODS) expect(BUDDY_SAYS[mood]).toBe((en.buddy.say as Record<string, string>)[mood])
  })

  it('for every outfit and every level’s title', () => {
    for (const gear of GEAR) expect(GEAR_WORDS[gear]).toBe((en.gear.name as Record<string, string>)[gear])
    for (const title of LEVEL_TITLES) expect(LEVEL_WORDS[title]).toBe((en.level.title as Record<string, string>)[title])
    expect(Object.keys(en.gear.name).sort()).toEqual([...GEAR].sort())
    expect(Object.keys(en.level.title).sort()).toEqual([...LEVEL_TITLES].sort())
  })
})
