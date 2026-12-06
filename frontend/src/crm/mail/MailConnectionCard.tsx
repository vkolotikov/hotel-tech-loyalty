import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Mailbox as MailboxIcon, MailCheck, MailMinus, MailQuestion, RefreshCw, Unplug, type LucideIcon } from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { Notice } from '../../workspace/ui/Notice'
import { get, send } from '../lib/api'
import { errorText } from '../lib/errors'
import { dateTime } from '../lib/format'
import { useSettingsScope } from '../sales/profileQueries'
import { TipField } from '../settings/formKit'
import { ReadOnlyNote } from '../settings/parts'
import { Card } from '../ui/Card'
import { Confirm } from '../ui/Confirm'
import { QueryState } from '../ui/QueryState'
import { Select, Toggle } from '../ui/inputs'
import { useToast } from '../ui/Toast'
import { TONE_CHIP, type Tone } from '../ui/tones'
import { choices, connectionErrorKey, defaultAddress, draftOf, isDirty, payload, stateOf, type ConnectionState, type Draft, type MailConnection } from './mailConnectionLogic'

/** The brand's mailbox connection, under one key for the part that shows it and the section's list that marks its state. */
// eslint-disable-next-line react-refresh/only-export-components
export function useMailConnection() {
  const { brand, target, scope } = useSettingsScope()
  const queryKey = ['crm', 'mail-connection', brand, target] as const
  return { scope, queryKey, query: useQuery({ queryKey, queryFn: () => get<MailConnection>(`crm/mail-connection${scope}`) }) }
}

type Shown = Exclude<ConnectionState, 'unavailable'>
const STATE_LOOK: Record<Shown, { icon: LucideIcon; tone: Tone; dot: string }> = {
  connected: { icon: MailCheck, tone: 'success', dot: 'bg-a-st-confirmed' },
  off: { icon: MailMinus, tone: 'pending', dot: 'bg-a-st-pending' },
  none: { icon: MailQuestion, tone: 'neutral', dot: 'bg-a-text-2/50' },
}

/**
 * The mailbox a brand's customer email is read from (Settings, Business & email, `?part=mailbox`; the server's
 * MailConnections). Everyone sees whether one is connected, which, and when it last synced — round 6: as one status
 * header, the first thing read; a manager picks one of the mailboxes the mail service offers, switches it off or
 * disconnects it. An organisation that may not use the mail service is told that in one sentence. `zone` is the
 * venue's, for the time of the last sync.
 */
export function MailConnectionCard({ canEdit, zone }: { canEdit: boolean; zone: string }) {
  const { t } = useTranslation()
  const { scope, queryKey, query } = useMailConnection()
  const answer = query.data
  const state = answer ? stateOf(answer) : null

  return (
    <Card title={t('crm.mail.connection.title')} description={t('crm.mail.connection.description')} icon={MailboxIcon} tone="progress">
      <QueryState loading={query.isLoading} error={answer ? null : query.error} rows={2} onRetry={() => void query.refetch()}>
        {answer && (state === 'unavailable' || state === null
          ? <p className="max-w-2xl text-sm leading-relaxed text-a-text-2">{t('crm.mail.connection.unavailable')}</p>
          : <ConnectionForm key={answer.brand.id} answer={answer} state={state} canEdit={canEdit} zone={zone} scope={scope} queryKey={queryKey} />)}
      </QueryState>
    </Card>
  )
}

function ConnectionForm({ answer, state, canEdit, zone, scope, queryKey }: {
  answer: MailConnection; state: Shown; canEdit: boolean; zone: string; scope: string; queryKey: readonly unknown[]
}) {
  const { t, i18n } = useTranslation()
  const toast = useToast()
  const cache = useQueryClient()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [asking, setAsking] = useState(false)
  const form = draft ?? draftOf(answer)
  const done = (next: MailConnection) => {
    cache.setQueryData(queryKey, next)
    setDraft(null)
  }
  const save = useMutation({
    mutationFn: () => send<MailConnection>('put', `crm/mail-connection${scope}`, payload(form)),
    onSuccess: next => { done(next); toast(t('crm.mail.connection.saved')) },
  })
  const remove = useMutation({
    mutationFn: () => send<MailConnection>('put', `crm/mail-connection${scope}`, { remove: true }),
    onSuccess: next => { done(next); setAsking(false); toast(t('crm.mail.connection.removed')) },
  })
  const connection = answer.connection
  const when = dateTime(connection?.last_synced_at, i18n.language, zone)
  const failure = save.error ?? remove.error
  const busy = save.isPending || remove.isPending
  const dirty = isDirty(form, answer)
  const usual = defaultAddress(answer)
  // The default mailbox is named by its address where the mail service says which it is.
  const name = (address: string) => address !== '' ? address
    : usual ? t('crm.mail.connection.default_mailbox_named', { address: usual }) : t('crm.mail.connection.default_mailbox')
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (canEdit && dirty) save.mutate()
  }
  const { icon: StateIcon, tone, dot } = STATE_LOOK[state]

  return (
    <div className="max-w-3xl space-y-4">
      <div data-mail-state={state} className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-a-border bg-a-surface-2/50 p-3.5">
        <span aria-hidden className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${TONE_CHIP[tone]}`}><StateIcon size={20} /></span>
        {/* A name breaks between its words; only an address too long for the line breaks inside itself. */}
        <div className="min-w-0 flex-[1_1_11rem] space-y-0.5">
          {connection
            ? <span className="block min-w-0 [overflow-wrap:anywhere] text-base font-semibold text-a-text">{connection.address ?? name(connection.mailbox ?? '')}</span>
            : <span className="block text-sm text-a-text-2">{t('crm.mail.connection.none_line')}</span>}
          {when && <span className="flex items-center gap-1.5 text-xs text-a-text-2"><RefreshCw size={12} aria-hidden className="shrink-0" />{t('crm.mail.connection.last_sync', { when })}</span>}
        </div>
        <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${TONE_CHIP[tone]}`}>
          <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${dot}`} />{t(`crm.mail.connection.state.${state}`)}
        </span>
      </div>
      {connection?.offered === false && <Notice tone="warning">{t('crm.mail.connection.not_offered')}</Notice>}
      {canEdit
        ? <form className="space-y-3" onSubmit={submit}>
          <div className="max-w-md">
            <TipField label={t('crm.mail.connection.choose')} tip={t('crm.mail.connection.choose_tip')}>
              {id => <Select id={id} value={form.mailbox} disabled={busy} onChange={event => setDraft({ ...form, mailbox: event.target.value })}>
                {choices(answer).map(choice => <option key={choice.value} value={choice.value}>
                  {choice.offered ? name(choice.value) : t('crm.mail.connection.not_offered_mark', { address: choice.value })}
                </option>)}
              </Select>}
            </TipField>
          </div>
          {!answer.mailboxes_listed && <p className="text-xs text-a-text-2">{t('crm.mail.connection.list_unavailable')}</p>}
          <Toggle label={t('crm.mail.connection.active')} checked={form.is_active} disabled={busy} onChange={on => setDraft({ ...form, is_active: on })} />
          <div className="flex flex-wrap gap-2 border-t border-a-border pt-3">
            <Button type="submit" size="sm" loading={save.isPending} disabled={busy || !dirty}>{connection ? t('crm.common.save') : t('crm.mail.connection.connect')}</Button>
            {connection && <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => setAsking(true)}>
              <Unplug size={15} aria-hidden />{t('crm.mail.connection.disconnect')}
            </Button>}
          </div>
        </form>
        : <ReadOnlyNote>{t('crm.mail.connection.read_only')}</ReadOnlyNote>}
      {failure && <Notice tone="danger">{t(connectionErrorKey(failure) ?? '', errorText(t, failure))}</Notice>}
      {asking && <Confirm title={t('crm.mail.connection.disconnect_title')} confirm={t('crm.mail.connection.disconnect')} busy={remove.isPending}
        onConfirm={() => remove.mutate()} onClose={() => setAsking(false)}>{t('crm.mail.connection.disconnect_line')}</Confirm>}
    </div>
  )
}
