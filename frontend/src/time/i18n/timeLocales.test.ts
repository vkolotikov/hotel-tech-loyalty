import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { KNOWN_ERRORS } from '../lib/errors'
import { SIGNAL_CODES } from '../lib/signals'
import { REASONS, SKIPPED, UNPLACED } from '../plan/planLogic'
import { SOURCES } from '../assistant/assistantLogic'
import { READINESS } from '../coach/coachLogic'
import { GUIDE_AREAS, HANDS, HELP_TABS, IN_FIELDS, ON_CALENDAR, START_IDS, TIPS, TOPICS, stepKeys } from '../help/helpLogic'
import { BUDDY_KINDS, GEAR, MOODS } from '../wins/buddyLogic'
import { REASONS as THANKS_REASONS } from '../wins/thanksLogic'
import { BADGE_CODES, CHEER_KINDS, LEVEL_TITLES, MODES, RULE_CODES } from '../wins/winsLogic'
import { timeBundles, LANGS } from './index'

/**
 * Every word HexaTech Time Planner asks for is there in all five languages: each `t('time.…')` the sources call resolves
 * in every bundle as index.ts registers them, every area file has the same keys in all five, and the keys the code
 * builds (the areas' names, signals, plan reasons, priorities, statuses, repeats, AI states, refusals) are there too.
 */
const DIR = path.resolve(__dirname, '..')
const I18N = path.resolve(__dirname)

function sources(dir: string): string[] {
  return fs.readdirSync(dir).flatMap(entry => {
    const full = path.join(dir, entry)
    if (fs.statSync(full).isDirectory()) return sources(full)
    return /\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry) ? [full] : []
  })
}

function readAt(json: unknown, dotted: string): unknown {
  return dotted.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' && part in (node as object) ? (node as Record<string, unknown>)[part] : undefined), json)
}

function leaves(node: unknown, prefix = ''): string[] {
  if (!node || typeof node !== 'object') return [prefix]
  return Object.entries(node as Record<string, unknown>).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k))
}

const files = Object.fromEntries(fs.readdirSync(I18N).filter(f => f.endsWith('.json')).map(f => [`./${f}`, JSON.parse(fs.readFileSync(path.join(I18N, f), 'utf8'))]))
const bundles = timeBundles(files)
const used = [...new Set(sources(DIR).flatMap(file => [...fs.readFileSync(file, 'utf8').matchAll(/\bt\(\s*['"`](time\.[a-zA-Z0-9_.]+)['"`]/g)].map(m => m[1])))].sort()
const built = [
  ...['today', 'wins', 'plan', 'backlog', 'team', 'insights', 'settings', 'assistant', 'coach', 'help'].map(a => `time.nav.${a}`),
  // Recognition (2026-11-28): the words its codes pick — badges, celebrations, the ways to earn, who sees the ranking.
  ...BADGE_CODES.flatMap(code => [`time.wins.badge.${code}`, `time.wins.badge_hint.${code}`]),
  ...CHEER_KINDS.flatMap(kind => [`time.wins.cheer.${kind}`, `time.wins.cheer_line.${kind}`]),
  ...RULE_CODES.map(code => `time.wins.rule.${code}`),
  ...MODES.flatMap(mode => [`time.settings.recognition.mode.${mode}`, `time.settings.recognition.mode_line.${mode}`]),
  // Buddies (2026-11-28): the characters' names and what each calls out in its mood.
  ...BUDDY_KINDS.map(kind => `time.wins.buddy.name.${kind}`),
  ...MOODS.map(mood => `time.wins.buddy.say.${mood}`),
  // Levels and outfits (2026-11-28, the second release): a level's title, an outfit's name, a level's own line.
  ...LEVEL_TITLES.map(title => `time.wins.level.title.${title}`),
  ...GEAR.map(gear => `time.wins.gear.name.${gear}`),
  'time.wins.cheer_line.level_gear',
  // Thanks (2026-11-29): what a thank-you is for.
  ...THANKS_REASONS.map(reason => `time.wins.thanks.reason.${reason}`),
  ...['team', 'ai', 'setup'].map(g => `time.nav.groups.${g}`),
  // Help & guide (2026-12-01): its sections, the first steps, every guide with its steps, the habits, the keys.
  ...HELP_TABS.flatMap(tab => [`time.help.tab.${tab}`, `time.help.caption.${tab}`]),
  ...START_IDS.flatMap(id => [`time.help.start.step.${id}.title`, `time.help.start.step.${id}.line`]),
  ...GUIDE_AREAS.map(area => `time.help.area.${area}`),
  ...TOPICS.flatMap(topic => [`time.help.topic.${topic.id}.title`, `time.help.topic.${topic.id}.keys`, ...stepKeys(topic).map(key => `time.help.${key}`), ...(topic.ask ? [`time.help.topic.${topic.id}.ask`] : [])]),
  ...TIPS.flatMap(tip => [`time.help.smart.${tip.id}.title`, `time.help.smart.${tip.id}.line`]),
  ...[...ON_CALENDAR, ...IN_FIELDS].map(row => `time.help.keys.row.${row.id}`),
  ...HANDS.map(id => `time.help.hand.${id}`),
  ...['start.title_manager', 'start.title_staff', 'start.line_manager', 'start.line_staff', 'start.progress', 'start.progress_label', 'start.done', 'start.next', 'start.open', 'start.all_done',
    'how.none', 'how.manager', 'how.steps', 'how.try', 'open_page', 'keys.everywhere', 'keys.calendar', 'keys.fields', 'keys.hands', 'keys.or'].map(key => `time.help.${key}`),
  // The AI assistant and coach (2026-11-14): the words their codes pick.
  ...['plan_tomorrow_team', 'fill_week', 'best_at', 'last_week', 'longer_than_planned', 'plan_my_day', 'pool_for_me', 'my_week'].map(k => `time.assistant.suggest.${k}`),
  ...READINESS.flatMap(code => [`time.coach.item.${code}`, `time.coach.item_hint.${code}`]),
  // The assistant's and the plan dialogs' motion round (2026-11-28): sources, follow-ups, the steps of a plan.
  ...SOURCES.map(source => `time.assistant.source.${source}`),
  ...['why', 'other', 'plan_it'].flatMap(k => [`time.assistant.follow.${k}`, `time.assistant.follow_ask.${k}`]),
  ...['day_read', 'day_match', 'day_time', 'week_read', 'week_match', 'week_time'].map(k => `time.plan.phase.${k}`),
  ...['low', 'mid', 'high'].map(s => `time.coach.state.${s}`),
  ...['high', 'medium', 'low'].map(s => `time.coach.impact.${s}`),
  ...['duration', 'training', 'cross_skill', 'schedule', 'recognition', 'process', 'data'].map(k => `time.coach.kind.${k}`),
  ...['few', 'longer', 'shorter', 'set_typical', 'ok'].map(k => `time.coach.advice.${k}`),
  ...['morning', 'midday', 'afternoon', 'evening', 'any'].map(k => `time.coach.best.${k}`),
  ...['trainee', 'junior', 'experienced', 'senior', 'lead'].map(k => `time.team.levels.${k}`),
  ...SIGNAL_CODES.map(code => `time.signals.${code}`),
  ...REASONS.map(r => `time.plan.reason.${r}`),
  ...UNPLACED.map(r => `time.plan.unplaced.${r}`),
  ...SKIPPED.map(r => `time.plan.skipped.${r}`),
  ...['high', 'normal', 'low'].map(p => `time.priority.${p}`),
  ...['todo', 'in_progress', 'blocked', 'done'].map(p => `time.status.${p}`),
  ...['none', 'daily', 'weekly', 'monthly'].map(p => `time.repeat.${p}`),
  ...['ready', 'not_configured', 'over', 'model_not_allowed', 'unknown'].map(p => `time.ai_state.${p}`),
  ...KNOWN_ERRORS.map(code => `time.errors.${code}`),
  'time.errors.unknown',
]

describe('HexaTech Time Planner words', () => {
  it('finds the calls (the scan is not empty)', () => {
    expect(used.length).toBeGreaterThan(80)
    expect(used).toContain('time.today.plan')
  })

  for (const lang of LANGS) {
    it(`every key the code asks for is in ${lang}`, () => {
      const missing = [...used, ...built].filter(key => typeof readAt({ time: bundles[lang] }, key) !== 'string')
      expect(missing, `${lang} lacks`).toEqual([])
    })
  }

  it('every area file has the same keys in all five languages, and no empty word', () => {
    const areas = [...new Set(Object.keys(files).map(f => /\.\/([a-z]+)\.[a-z]{2}\.json$/.exec(f)?.[1]).filter((a): a is string => !!a))]
    // A language's plural forms (i18next: `_one`, `_few`, `_many`…) are its own: Russian needs more than English, and a
    // count-neutral wording ("Лидов: 3") needs none. Each must sit beside the key it is a form of.
    // A key is a plural form only beside its own key (`rated_many` alone is an ordinary key).
    const PLURAL = /_(zero|one|two|few|many|other)$/
    const base = (words: unknown) => leaves(words).filter(key => !(PLURAL.test(key) && readAt(words, key.replace(PLURAL, '')) !== undefined)).sort()
    for (const area of areas) {
      const english = base(files[`./${area}.en.json`])
      for (const lang of LANGS) {
        const words = files[`./${area}.${lang}.json`]
        expect(words, `${area}.${lang}.json exists`).toBeDefined()
        expect(base(words), `${area}.${lang}.json keys`).toEqual(english)
        const empty = leaves(words).filter(key => String(readAt(words, key) ?? '').trim() === '')
        expect(empty, `${area}.${lang}.json empty words`).toEqual([])
      }
    }
  })

  it('keeps the placeholders of every English word in each translation', () => {
    const holes = (s: unknown) => [...String(s).matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map(m => m[1]).sort()
    for (const file of Object.keys(files).filter(f => f.endsWith('.en.json'))) {
      // A plural form may leave the count out ("1 lead"); the other placeholders it keeps are checked with its key.
      for (const key of leaves(files[file]).filter(k => !(/_(zero|one|two|few|many|other)$/.test(k) && readAt(files[file], k.replace(/_(zero|one|two|few|many|other)$/, '')) !== undefined))) {
        for (const lang of LANGS) {
          const other = files[file.replace('.en.json', `.${lang}.json`)]
          expect(holes(readAt(other, key)), `${file} ${key} in ${lang}`).toEqual(holes(readAt(files[file], key)))
        }
      }
    }
  })
})
