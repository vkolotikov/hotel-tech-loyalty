import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import type { TFunction } from 'i18next'
import { Mailbox as MailboxIcon, Unplug } from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { Notice } from '../../workspace/ui/Notice'
import { get, params, send } from '../lib/api'
import { brandParam } from '../lib/brand'
import { errorText } from '../lib/errors'
import { dateTime } from '../lib/format'
import { TipField } from '../settings/formKit'
import { Card } from '../ui/Card'
import { Confirm } from '../ui/Confirm'
import { QueryState } from '../ui/QueryState'
import { Select, Toggle } from '../ui/inputs'
import { useToast } from '../ui/Toast'
import { choices, connectionErrorKey, defaultAddress, draftOf, isDirty, payload, stateOf, type ConnectionState, type Draft, type MailConnection } from './mailConnectionLogic'

/**
 * The mailbox a brand's customer email is read from (Settings, Business profile; the server's MailConnections).
 * Everyone sees whether one is connected, which, and when it last synced; a manager picks one of the mailboxes the
 * mail service offers, switches it off or disconnects it. An organisation that may not use the mail service is told
 * that in one sentence. `zone` is the venue's, for the time of the last sync.
 */
export function MailConnectionCard({ canEdit, zone }: { canEdit: boolean; zone: string }) {
  const { t } = useTranslation()
  const [search] = useSearchParams()
  const brand = brandParam()
  const requested = Number(search.get('for_brand'))
  const target = brand === 'all' && Number.isSafeInteger(requested) && requested > 0 ? requested : null
  const scope = params({ for_brand: target })
  const queryKey = ['crm', 'mail-connection', brand, target] as const
  const query = useQuery({ queryKey, queryFn: () => get<MailConnection>(`crm/mail-connection${scope}`) })
  const answer = query.data
  const state = answer ? stateOf(answer) : null

  return (
    <Card title={t('crm.mail.connection.title')} description={t('crm.mail.connection.description')} icon={MailboxIcon} tone="accent"
      hint={state && state !== 'unavailable' ? stateWord(t, state) : undefined} className="mt-4">
      <QueryState loading={query.isLoading} error={answer ? null : query.error} rows={2} onRetry={() => void query.refetch()}>
        {answer && (state === 'unavailable'
          ? <p className="text-sm text-a-text-2">{t('crm.mail.connection.unavailable')}</p>
          : <ConnectionForm key={answer.brand.id} answer={answer} canEdit={canEdit} zone={zone} scope={scope} queryKey={queryKey} />)}
      </QueryState>
    </Card>
  )
}

function stateWord(t: TFunction, state: Exclude<ConnectionState, 'unavailable'>): string {
  if (state === 'connected') return t('crm.mail.connection.state.connected')
  return state === 'off' ? t('crm.mail.connection.state.off') : t('crm.mail.connection.state.none')
}

function ConnectionForm({ answer, canEdit, zone, scope, queryKey }: { answer: MailConnection; canEdit: boolean; zone: string; scope: string; queryKey: readonly unknown[] }) {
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

  return (
    <div className="space-y-3">
      <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
        {connection
          ? <span className="min-w-0 break-all font-medium text-a-text">{connection.address ?? name(connection.mailbox ?? '')}</span>
          : <span className="text-a-text-2">{t('crm.mail.connection.none_line')}</span>}
        {when && <span className="text-xs text-a-text-2">{t('crm.mail.connection.last_sync', { when })}</span>}
      </p>
      {connection?.offered === false && <Notice tone="warning">{t('crm.mail.connection.not_offered')}</Notice>}
      {canEdit
        ? <form className="space-y-3 border-t border-a-border pt-3" onSubmit={submit}>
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
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" loading={save.isPending} disabled={busy || !dirty}>{connection ? t('crm.common.save') : t('crm.mail.connection.connect')}</Button>
            {connection && <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => setAsking(true)}>
              <Unplug size={15} aria-hidden />{t('crm.mail.connection.disconnect')}
            </Button>}
          </div>
        </form>
        : <p className="text-xs text-a-text-2">{t('crm.mail.connection.read_only')}</p>}
      {failure && <Notice tone="danger">{t(connectionErrorKey(failure) ?? '', errorText(t, failure))}</Notice>}
      {asking && <Confirm title={t('crm.mail.connection.disconnect_title')} confirm={t('crm.mail.connection.disconnect')} busy={remove.isPending}
        onConfirm={() => remove.mutate()} onClose={() => setAsking(false)}>{t('crm.mail.connection.disconnect_line')}</Confirm>}
    </div>
  )
}
