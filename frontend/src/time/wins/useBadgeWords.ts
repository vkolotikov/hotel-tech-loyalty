import { useTranslation } from 'react-i18next'
import type { Recognition } from '../lib/types'
import { gearOf } from './buddyLogic'
import { isBadgeCode, isLevelTitle, type Cheers } from './winsLogic'
import { BADGE_WORDS, CHEER_WORDS, GEAR_WORDS, LEVEL_WORDS } from './words'

/**
 * A badge's name and what it takes, in the person's language; `rules` fills the figures a hint names (the server's
 * shares). A code the bundles do not know yet (a newer server) is shown by its own name, without a hint.
 */
export function useBadgeWords(rules: Recognition['rules']): { name: (code: string) => string; hint: (code: string, need: number) => string } {
  const { t } = useTranslation()
  return {
    name: code => t(`time.wins.badge.${code}`, isBadgeCode(code) ? BADGE_WORDS[code].title : code.replace(/_/g, ' ')),
    hint: (code, need) => (isBadgeCode(code)
      ? t(`time.wins.badge_hint.${code}`, BADGE_WORDS[code].hint, { need, share: code === 'on_time' ? (rules?.on_time_share ?? 90) : (rules?.planned_share ?? 60) })
      : ''),
  }
}

/** A level's title and an outfit's name, in the person's language; a code the bundles do not know is shown as it is. */
export function useLevelWords(): { title: (code: string) => string; gear: (code: string) => string } {
  const { t } = useTranslation()
  return {
    title: code => t(`time.wins.level.title.${code}`, isLevelTitle(code) ? LEVEL_WORDS[code] : code.replace(/_/g, ' ')),
    gear: code => {
      const gear = gearOf(code)
      return t(`time.wins.gear.name.${code}`, gear ? GEAR_WORDS[gear] : code.replace(/_/g, ' '))
    },
  }
}

/** A celebration in words: what was earned, one line about it, what else came with it, and the points it brought. */
export interface CheerText { title: string; line: string; also: string[]; gained: string }

export function useCheerText(rules: Recognition['rules']): (cheers: Cheers) => CheerText {
  const { t } = useTranslation()
  const words = useBadgeWords(rules)
  const levels = useLevelWords()
  return cheers => {
    // A moment that brought no points of the person's own (the team's) shows none.
    const gained = cheers.points > 0 ? t('time.wins.plus_points', '+{{count}} points', { count: cheers.points }) : ''
    const main = cheers.main
    if (!main) return { title: gained, line: '', also: [], gained }
    const vars = { badge: words.name(main.badge ?? ''), of: cheers.of ?? '', level: main.level ?? '', name: levels.title(main.title ?? ''), count: cheers.team ?? 0 }
    const unlocked = (main.gear ?? []).map(levels.gear)
    return {
      title: t(`time.wins.cheer.${main.kind}`, CHEER_WORDS[main.kind].title, vars),
      // A level that unlocked something says what the character can now wear.
      line: main.kind === 'level' && unlocked.length > 0
        ? t('time.wins.cheer_line.level_gear', 'New for your buddy: {{gear}}.', { gear: unlocked.join(', ') })
        : t(`time.wins.cheer_line.${main.kind}`, CHEER_WORDS[main.kind].line, vars),
      // The other moments by their own titles ("You lead the week!"); two are enough for a card.
      also: cheers.also.filter(kind => kind !== 'badge').slice(0, 2).map(kind => t(`time.wins.cheer.${kind}`, CHEER_WORDS[kind].title, vars)),
      gained,
    }
  }
}
