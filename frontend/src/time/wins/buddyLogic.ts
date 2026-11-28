import type { PlaceRow, Recognition, RecognitionMe } from '../lib/types'
import type { Cheer } from './winsLogic'

/**
 * Buddies' decisions (2026-11-28, the owner: "add some animated characters"), pure because the page tests render to a
 * string. Which character a person has is the server's (App\Services\Time\Buddies: their choice, or one by their
 * account; none when they chose none or the organisation switched characters off) and so is what it wears (the
 * outfit their level unlocked); these only say what mood a character is in — read from the same answer as the points —
 * and where one is drawn.
 */

/** The characters the workspace can draw (the server's Buddies::KINDS). */
export const BUDDY_KINDS = ['hexi', 'pip', 'miu', 'ember', 'nimbo', 'bolt'] as const
export type BuddyKind = (typeof BUDDY_KINDS)[number]

/** What a character can wear (the server's Buddies::GEAR, which also says the level that unlocks each). */
export const GEAR = ['bowtie', 'cap', 'shades', 'headphones', 'tophat', 'cape'] as const
export type Gear = (typeof GEAR)[number]

/** A person's choice of no outfit. */
export const NO_GEAR = 'none'
export type GearChoice = Gear | typeof NO_GEAR

/** The outfit an answer names, or none: one this build cannot draw (a newer server's) is no outfit. */
export function gearOf(value: unknown): Gear | null {
  return (GEAR as readonly unknown[]).includes(value) ? (value as Gear) : null
}

/** Whether an outfit is worn on the head: the week's leader's crown takes its place. */
export function topGear(gear: Gear | null | undefined): boolean {
  return gear === 'cap' || gear === 'tophat' || gear === 'headphones'
}

/** A person's choice of no character. */
export const NO_BUDDY = 'none'
export type BuddyChoice = BuddyKind | typeof NO_BUDDY

/** The character an answer names, or none: a code this build cannot draw (a newer server's) is no character. */
export function buddyOf(value: unknown): BuddyKind | null {
  return (BUDDY_KINDS as readonly unknown[]).includes(value) ? (value as BuddyKind) : null
}

/** What the person chose themselves: a character, none, or nothing yet. */
export function choiceOf(value: unknown): BuddyChoice | null {
  return value === NO_BUDDY ? NO_BUDDY : buddyOf(value)
}

/**
 * Whether the organisation shows characters: only where the answer says so. An answer that does not say (an older
 * server, for the moment a release takes) shows none, so nothing is offered that could not be saved.
 */
export function buddiesOn(data: Pick<Recognition, 'buddies'> | undefined): boolean {
  return data?.buddies === true
}

/**
 * A character's mood, from the person's day: asleep with nothing planned, ready before the first task is done, busy
 * once work is under way, proud with the daily goal met, and a party when everything planned is done.
 */
export const MOODS = ['sleepy', 'ready', 'busy', 'proud', 'party'] as const
export type Mood = (typeof MOODS)[number]

export function moodOf(today: RecognitionMe['today']): Mood {
  if (today.planned === 0 && today.done === 0) return 'sleepy'
  if (today.sweep) return 'party'
  if (today.goal_met) return 'proud'
  return today.done > 0 ? 'busy' : 'ready'
}

/** The week's leader wears the crown: first place among more than one, where places are told. */
export function crowned(week: Pick<RecognitionMe['week'], 'rank' | 'of'>): boolean {
  return week.rank === 1 && (week.of ?? 0) > 1
}

/** A character as it is drawn for a person: which one, and what it wears. */
export interface Look { kind: BuddyKind; gear: Gear | null }

/**
 * The character of a person an answer names (me, a row of a ranking), where the organisation shows characters and the
 * person has one; with the outfit the answer says it wears.
 */
export function lookOf(data: Pick<Recognition, 'buddies'> | undefined, who: Pick<PlaceRow, 'buddy' | 'gear'> | null | undefined): Look | null {
  const kind = buddiesOn(data) ? buddyOf(who?.buddy) : null
  return kind ? { kind, gear: gearOf(who?.gear) } : null
}

/** On the podium the winner celebrates and wears the crown; the others are proud. */
export function podiumBuddy(data: Pick<Recognition, 'buddies'>, row: Pick<PlaceRow, 'buddy' | 'gear'>, step: 1 | 2 | 3): (Look & { mood: Mood; crown: boolean }) | null {
  const look = lookOf(data, row)
  return look ? { ...look, mood: step === 1 ? 'party' : 'proud', crown: step === 1 } : null
}

/** In a celebration the character parties for the big moments and is proud of the smaller ones. */
export function cheerMood(cheer: Pick<Cheer, 'big'>): Mood {
  return cheer.big ? 'party' : 'proud'
}

/* ─── Outfits ────────────────────────────────────────────────────── */

/** An outfit as the picker offers it: the level that unlocks it, and whether the person's level has. */
export interface GearOption { gear: Gear; level: number; unlocked: boolean }

/**
 * The outfits there are, in the order they unlock, from the server's own list (`rules.gear`: outfit → level). One this
 * build cannot draw is left out; without a list (an older answer) there are none to offer.
 */
export function gearOptions(rules: Recognition['rules'], level: number | undefined): GearOption[] {
  return Object.entries(rules?.gear ?? {})
    .flatMap(([code, from]) => {
      const gear = gearOf(code)
      return gear && typeof from === 'number' ? [{ gear, level: from, unlocked: (level ?? 1) >= from }] : []
    })
    .sort((a, b) => a.level - b.level)
}

/** The next outfit a level will bring, or none when everything is unlocked. */
export function nextUnlock(rules: Recognition['rules'], level: number | undefined): GearOption | null {
  return gearOptions(rules, level).find(option => !option.unlocked) ?? null
}

/** The outfits unlocked on the way from one level up to another. */
export function unlockedBetween(rules: Recognition['rules'], from: number, to: number): Gear[] {
  return gearOptions(rules, to).filter(option => option.level > from && option.level <= to).map(option => option.gear)
}

/**
 * The outfit in use, as the picker marks it: "none" when the person chose that, else what the answer shows worn (their
 * own choice, or the newest their level unlocked), or nothing yet.
 */
export function gearInUse(me: Pick<RecognitionMe, 'gear' | 'gear_choice'>): GearChoice | null {
  return me.gear_choice === NO_GEAR ? NO_GEAR : gearOf(me.gear)
}
