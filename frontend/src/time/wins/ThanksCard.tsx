import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Heart, Send, X } from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { Field } from '../../workspace/ui/Field'
import { timeApi } from '../lib/api'
import { errorText } from '../lib/errors'
import { dayLabel } from '../lib/format'
import { useRefresh, useThanks } from '../lib/queries'
import type { ThanksAnswer, ThanksPerson } from '../lib/types'
import { Avatar } from '../ui/Avatar'
import { Card } from '../ui/Card'
import { TextArea } from '../ui/inputs'
import { SidePanel } from '../ui/SidePanel'
import { useToast } from '../ui/Toast'
import { Buddy } from './Buddy'
import { buddyOf } from './buddyLogic'
import { EMPTY_FORM, canSend, isReason, noThanks, reasonsOf, sayBody, type ThanksForm } from './thanksLogic'
import { REASON_WORDS } from './words'

/** A thank-you's reason in the person's language; one the bundles do not know yet (a newer server) by its own name. */
function useReasonWord(): (code: string) => string {
  const { t } = useTranslation()
  return code => t(`time.wins.thanks.reason.${code}`, isReason(code) ? REASON_WORDS[code] : code.replace(/_/g, ' '))
}

/** A colleague's face: their character where they have one to show, else their initials. */
function Face({ who, size = 30 }: { who: Pick<ThanksPerson, 'name' | 'buddy'>; size?: number }) {
  const kind = buddyOf(who.buddy)
  return kind ? <Buddy kind={kind} size={size} still /> : <Avatar name={who.name} size="sm" />
}

/**
 * Thanks between colleagues (2026-11-29, the owner: "let's do next steps or improvements"): what colleagues said to
 * me lately, what I said today (to take back while the day lasts), and the way to say one. A thank-you is worth no
 * points — it is said because it is meant — and three in a week earn the Team player badge. Who may thank whom and how
 * often is the server's (time/thanks); the card shows its answer and offers only what would be accepted.
 */
export function ThanksCard() {
  const thanks = useThanks()
  const [open, setOpen] = useState(false)
  if (!thanks.data) return null
  return (
    <>
      <ThanksView answer={thanks.data} onSay={() => setOpen(true)} />
      {open && <ThanksDialog answer={thanks.data} onClose={() => setOpen(false)} />}
    </>
  )
}

export function ThanksView({ answer, onSay }: { answer: ThanksAnswer; onSay: () => void }) {
  const { t, i18n } = useTranslation()
  const toast = useToast()
  const refresh = useRefresh()
  const reason = useReasonWord()
  const received = answer.received ?? []
  const given = answer.given ?? []
  const blocked = noThanks(answer)
  const back = useMutation({
    mutationFn: (id: number) => timeApi.takeBackThanks(id),
    onSuccess: () => { refresh(); toast(t('time.wins.thanks.taken_back', 'Taken back')) },
    onError: error => { refresh(); toast(errorText(t, error), 'danger') },
  })
  const someone = t('time.wins.thanks.someone', 'A colleague')
  const leftWords = t('time.wins.thanks.left', 'You can say {{count}} more today.', { count: answer.left ?? 0 })

  return (
    <Card title={t('time.wins.thanks.title', 'Thanks')} icon={Heart} tone="gold"
      description={t('time.wins.thanks.line', 'Say thank you to a colleague. It is worth no points: it is said because it is meant.')}
      action={(
        <Button size="sm" onClick={onSay} disabled={blocked !== null} data-say-thanks="" title={blocked === null ? leftWords : undefined}>
          <Heart size={14} aria-hidden />{t('time.wins.thanks.say', 'Say thanks')}
        </Button>
      )}>
      {received.length === 0 ? (
        <p className="text-sm text-a-text-2" title={t('time.wins.thanks.none', 'Nobody has thanked you in the last weeks yet. Be the first to thank a colleague.')}>{t('time.wins.thanks.none_short', 'No thanks yet. Be the first to say one.')}</p>
      ) : (
        <ul className="space-y-2.5" aria-label={t('time.wins.thanks.received', 'Thanks you received')}>
          {received.map(row => (
            <li key={row.id} data-thanks={row.id} className="flex items-start gap-3">
              {row.from ? <Face who={row.from} /> : <Avatar name="?" size="sm" />}
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  <span className="font-semibold text-a-text">{row.from?.name ?? someone}</span>
                  <span className="rounded-full px-2 py-0.5 text-xs font-semibold time-gold-soft">{reason(row.reason)}</span>
                  <span className="text-xs text-a-text-2">{dayLabel(row.on, i18n.language)}</span>
                </p>
                {row.note && <p className="mt-0.5 text-sm text-a-text">{row.note}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}

      {given.length > 0 && (
        <div className="mt-4 border-t border-a-border pt-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-a-text-2">{t('time.wins.thanks.given', 'You said today')}</h3>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {given.map(row => (
              <li key={row.id} data-given={row.id} className="inline-flex items-center gap-1.5 rounded-full border border-a-border bg-a-surface py-0.5 pl-2.5 pr-0.5 text-xs">
                <span className="font-semibold text-a-text">{row.to?.name ?? someone}</span>
                <span className="text-a-text-2">{reason(row.reason)}</span>
                <button type="button" disabled={back.isPending} onClick={() => back.mutate(row.id)} title={t('time.wins.thanks.take_back', 'Take back')}
                  aria-label={t('time.wins.thanks.take_back_to', 'Take back the thanks to {{name}}', { name: row.to?.name ?? someone })}
                  className="grid h-6 w-6 place-items-center rounded-full text-a-text-2 hover:bg-a-surface-2 hover:text-a-text">
                  <X size={13} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {/* Why the button is off is said; how many are left is the button's tooltip (and read out). */}
      <p className={blocked === null ? 'sr-only' : 'mt-3 text-xs text-a-text-2'} data-thanks-left={answer.left ?? 0}>
        {blocked === 'limit' ? t('time.wins.thanks.limit', 'You have said thanks {{limit}} times today. More tomorrow.', { limit: answer.limit ?? 3 })
          : blocked === 'everyone' ? t('time.wins.thanks.everyone', 'You have thanked everyone today.')
            : blocked === 'nobody' ? t('time.wins.thanks.nobody', 'There is no colleague with an account to thank yet.')
              : leftWords}
      </p>
    </Card>
  )
}

/** Saying thanks: to whom, what for, and a few words if one likes. */
export function ThanksDialog({ answer, onClose }: { answer: ThanksAnswer; onClose: () => void }) {
  const { t } = useTranslation()
  const toast = useToast()
  const refresh = useRefresh()
  const reason = useReasonWord()
  const [form, setForm] = useState<ThanksForm>(EMPTY_FORM)
  const max = answer.note_max ?? 200
  const say = useMutation({
    mutationFn: () => timeApi.sayThanks(sayBody(form)),
    onSuccess: () => { refresh(); toast(t('time.wins.thanks.said', 'Thanks said')); onClose() },
    onError: error => { refresh(); toast(errorText(t, error), 'danger') },
  })
  const choice = (on: boolean, off = false) => `inline-flex min-h-10 items-center gap-2 rounded-full border px-3 text-sm transition-colors disabled:cursor-default ${on ? 'border-a-accent bg-a-accent/12 font-semibold text-a-text' : off ? 'border-dashed border-a-border text-a-text-2 opacity-60' : 'border-a-border bg-a-surface text-a-text-2 hover:text-a-text'}`

  return (
    <SidePanel title={t('time.wins.thanks.say', 'Say thanks')} onClose={onClose}
      footer={(
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t('time.common.cancel', 'Cancel')}</Button>
          <Button onClick={() => say.mutate()} disabled={!canSend(form, answer) || say.isPending}><Send size={15} aria-hidden />{t('time.wins.thanks.send', 'Send thanks')}</Button>
        </div>
      )}>
      <div className="space-y-5">
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-a-text">{t('time.wins.thanks.to', 'To whom')}</legend>
          <div role="radiogroup" aria-label={t('time.wins.thanks.to', 'To whom')} className="flex flex-wrap gap-1.5">
            {(answer.people ?? []).map(person => (
              <button key={person.user_id} type="button" role="radio" aria-checked={form.to === person.user_id} data-to={person.user_id} disabled={person.thanked}
                title={person.thanked ? t('time.wins.thanks.thanked', 'Thanked today') : undefined}
                onClick={() => setForm(f => ({ ...f, to: person.user_id }))} className={choice(form.to === person.user_id, person.thanked)}>
                <Face who={person} size={24} />{person.name}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-a-text">{t('time.wins.thanks.for', 'What for')}</legend>
          <div role="radiogroup" aria-label={t('time.wins.thanks.for', 'What for')} className="flex flex-wrap gap-1.5">
            {reasonsOf(answer).map(code => (
              <button key={code} type="button" role="radio" aria-checked={form.reason === code} data-reason={code}
                onClick={() => setForm(f => ({ ...f, reason: code }))} className={choice(form.reason === code)}>
                {reason(code)}
              </button>
            ))}
          </div>
        </fieldset>
        <Field label={t('time.wins.thanks.note', 'A few words (if you like)')}>
          <TextArea rows={3} value={form.note} maxLength={max} onChange={e => setForm(f => ({ ...f, note: e.target.value }))}
            placeholder={t('time.wins.thanks.note_placeholder', 'Thanks for covering my shift on Tuesday…')} />
        </Field>
        <p className="text-xs text-a-text-2">{t('time.wins.thanks.dialog_note', 'Only your colleague sees it. You can take it back until the day ends.')}</p>
      </div>
    </SidePanel>
  )
}
