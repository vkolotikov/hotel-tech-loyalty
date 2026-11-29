import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Ban, Check, EyeOff, Lock, Smile } from 'lucide-react'
import { timeApi } from '../lib/api'
import { errorText } from '../lib/errors'
import { useRefresh } from '../lib/queries'
import type { Recognition, RecognitionMe } from '../lib/types'
import { Card } from '../ui/Card'
import { InfoTip } from '../ui/InfoTip'
import { useToast } from '../ui/Toast'
import { Buddy } from './Buddy'
import { BUDDY_KINDS, NO_BUDDY, NO_GEAR, buddyOf, choiceOf, gearInUse, gearOptions, type BuddyChoice, type GearChoice } from './buddyLogic'
import { useLevelWords } from './useBadgeWords'
import { levelOf } from './winsLogic'
import { BUDDY_NAMES } from './words'

/**
 * The choice of a character and of what it wears (Buddies, 2026-11-28): the six there are and "no character", then the
 * outfits — the ones the person's level has unlocked to pick from, the others shown with the level that brings them.
 * What is in use is the server's answer (the person's own choice; until they choose, the character their account was
 * given and the newest outfit unlocked), and a press saves through the workspace's `time/buddy`, the only things of a
 * planner profile a person sets for themselves. Whether an outfit is unlocked is the server's to say (it refuses a
 * locked one); the picker only does not offer what it would refuse. Colleagues see the choice beside the person's
 * name, so the card says so.
 */
export function BuddyPicker({ me, rules }: { me: RecognitionMe; rules?: Recognition['rules'] }) {
  const { t } = useTranslation()
  const toast = useToast()
  const refresh = useRefresh()
  const words = useLevelWords()
  // "None" is in use when the person chose it; otherwise whichever character the answer shows.
  const saved: BuddyChoice | null = choiceOf(me.buddy_choice) === NO_BUDDY ? NO_BUDDY : buddyOf(me.buddy)
  const savedGear = gearInUse(me)
  // The choice just sent stays marked until the reloaded answer says the same (no flash of the old one).
  const [sent, setSent] = useState<BuddyChoice | null>(null)
  const [sentGear, setSentGear] = useState<GearChoice | null>(null)
  if (sent !== null && sent === saved) setSent(null)
  if (sentGear !== null && sentGear === savedGear) setSentGear(null)
  const current = sent ?? saved
  const wearing = sentGear ?? savedGear

  const save = useMutation({
    mutationFn: (choice: { buddy?: BuddyChoice; gear?: GearChoice }) => timeApi.chooseBuddy(choice),
    onSuccess: () => { refresh(); toast(t('time.common.saved', 'Saved')) },
    onError: error => { setSent(null); setSentGear(null); refresh(); toast(errorText(t, error), 'danger') },
  })
  const choose = (choice: BuddyChoice) => { if (choice !== current) { setSent(choice); save.mutate({ buddy: choice }) } }
  const wear = (choice: GearChoice) => { if (choice !== wearing) { setSentGear(choice); save.mutate({ gear: choice }) } }
  const option = (on: boolean, locked = false) => `relative flex min-w-0 flex-col items-center gap-1 rounded-2xl border p-2 text-center transition-colors sm:p-3 focus-visible:outline-2 focus-visible:outline-a-accent disabled:cursor-default ${on ? 'border-a-accent bg-a-accent/12' : locked ? 'border-dashed border-a-border bg-a-surface' : 'border-a-border bg-a-surface hover:border-a-text-2/40'}`
  const mark = <span className="absolute right-2 top-2 inline-flex items-center gap-0.5 rounded-full bg-a-accent px-1.5 py-0.5 text-xs font-semibold text-a-accent-ink"><Check size={11} aria-hidden />{t('time.wins.buddy.yours', 'Yours')}</span>
  // Three across on a phone (a drawing shrinks to its tile), four on a tablet, all seven in a row on a wide screen.
  const grid = 'grid grid-cols-3 gap-2 sm:grid-cols-4 sm:gap-3 xl:grid-cols-7'
  const fit = 'h-auto max-w-full'

  // The outfits are tried on by the character in use; someone without one has nothing to dress.
  const model = current !== null && current !== NO_BUDDY ? current : null
  const level = levelOf(me)
  const outfits = model ? gearOptions(rules, level?.level) : []
  // In the character's own preview it wears what is in use (the crown is the week's, not the picker's).
  const worn = wearing !== null && wearing !== NO_GEAR ? wearing : null

  return (
    <Card title={t('time.wins.buddy.pick_title', 'Your buddy')} icon={Smile} tone="gold"
      description={t('time.wins.buddy.pick_line', 'Pick the character that keeps you company. Your colleagues see it beside your name.')}>
      <div role="radiogroup" aria-label={t('time.wins.buddy.pick_title', 'Your buddy')} className={grid}>
        {BUDDY_KINDS.map(kind => {
          const on = current === kind
          return (
            <button key={kind} type="button" role="radio" aria-checked={on} data-buddy={kind} disabled={save.isPending} onClick={() => choose(kind)} className={option(on)}>
              {on && mark}
              {/* The one in use is lively and dressed; the others wait until they are picked. */}
              <Buddy kind={kind} mood={on ? 'proud' : 'ready'} gear={on ? worn : null} still={!on} size={84} className={fit} />
              <span className="text-sm font-semibold text-a-text">{t(`time.wins.buddy.name.${kind}`, BUDDY_NAMES[kind])}</span>
            </button>
          )
        })}
        <button type="button" role="radio" aria-checked={current === NO_BUDDY} data-buddy={NO_BUDDY} disabled={save.isPending} onClick={() => choose(NO_BUDDY)} className={option(current === NO_BUDDY)}>
          {current === NO_BUDDY && mark}
          <span aria-hidden className="grid aspect-square w-full max-w-[84px] place-items-center rounded-full bg-a-surface-2 text-a-text-2"><EyeOff size={28} /></span>
          <span className="text-sm font-semibold text-a-text">{t('time.wins.buddy.none', 'No character')}</span>
        </button>
      </div>

      {model && outfits.length > 0 && (
        <div data-outfits="" className="mt-5 border-t border-a-border pt-4">
          <div className="flex items-center gap-1.5">
            <h3 className="text-sm font-semibold text-a-text">{t('time.wins.gear.title', 'Its outfit')}</h3>
            <InfoTip text={level
              ? t('time.wins.gear.line', 'Your level unlocks outfits. You are at level {{level}}.', { level: level.level })
              : t('time.wins.gear.line_plain', 'Your level unlocks outfits.')} />
          </div>
          <div role="radiogroup" aria-label={t('time.wins.gear.title', 'Its outfit')} className={`mt-3 ${grid}`}>
            {outfits.map(outfit => {
              const on = wearing === outfit.gear
              const name = words.gear(outfit.gear)
              return (
                <button key={outfit.gear} type="button" role="radio" aria-checked={on} data-gear={outfit.gear} data-locked={outfit.unlocked ? undefined : 'true'}
                  disabled={save.isPending || !outfit.unlocked} onClick={() => wear(outfit.gear)} className={option(on, !outfit.unlocked)}>
                  {on && mark}
                  <span aria-hidden className={outfit.unlocked ? '' : 'opacity-45'}><Buddy kind={model} gear={outfit.gear} still size={64} className={fit} /></span>
                  <span className={`text-sm font-semibold ${outfit.unlocked ? 'text-a-text' : 'text-a-text-2'}`}>{name}</span>
                  {!outfit.unlocked && (
                    <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-a-text-2"><Lock size={11} aria-hidden />{t('time.wins.level.n', 'Level {{level}}', { level: outfit.level })}</span>
                  )}
                </button>
              )
            })}
            <button type="button" role="radio" aria-checked={wearing === NO_GEAR} data-gear={NO_GEAR} disabled={save.isPending} onClick={() => wear(NO_GEAR)} className={option(wearing === NO_GEAR)}>
              {wearing === NO_GEAR && mark}
              <span aria-hidden className="grid aspect-square w-full max-w-16 place-items-center rounded-full bg-a-surface-2 text-a-text-2"><Ban size={24} /></span>
              <span className="text-sm font-semibold text-a-text">{t('time.wins.gear.none', 'Nothing')}</span>
            </button>
          </div>
        </div>
      )}
    </Card>
  )
}
