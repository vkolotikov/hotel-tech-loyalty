import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Ban } from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { Dialog } from '../../workspace/ui/Dialog'
import { Field } from '../../workspace/ui/Field'
import { Notice } from '../../workspace/ui/Notice'
import { send } from '../lib/api'
import { errorText } from '../lib/errors'
import { TextArea } from '../ui/inputs'
import { useToast } from '../ui/Toast'
import { useLeadChanged } from '../leads/leadData'
import { cancelBody } from './dealLogic'

/**
 * Call a deal off (owner 2026-12-06): `PATCH deals/{id}/stage` with the step `cancelled` and the reason, which the server
 * writes on the lead's timeline. The lead stays won; the deal leaves the active list for Closed, and opens again from
 * its step.
 */
export function CancelDealDialog({ dealId, name, onClose }: { dealId: number; name: string; onClose: () => void }) {
  const { t } = useTranslation()
  const toast = useToast()
  const changed = useLeadChanged()
  const [note, setNote] = useState('')
  const cancel = useMutation({
    mutationFn: () => send('patch', `deals/${dealId}/stage`, cancelBody(note)),
    onSuccess: () => {
      changed()
      toast(t('crm.deals.cancelled_toast', 'Deal cancelled'))
      onClose()
    },
  })
  return (
    <Dialog title={t('crm.deals.cancel_title', 'Cancel the deal with {{name}}', { name })} onClose={onClose} busy={cancel.isPending}>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); cancel.mutate() }}>
        <p className="text-sm text-a-text-2">{t('crm.deals.cancel_line', 'It moves to Closed. You can open it again later.')}</p>
        {cancel.isError && <Notice tone="danger">{errorText(t, cancel.error)}</Notice>}
        <Field label={t('crm.deals.cancel_reason', 'Why (optional)')}>
          <TextArea rows={3} value={note} onChange={e => setNote(e.target.value)} maxLength={1000} placeholder={t('crm.deals.cancel_placeholder', 'What changed')} />
        </Field>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" type="button" onClick={onClose} disabled={cancel.isPending}>{t('crm.deals.keep', 'Keep the deal')}</Button>
          <Button variant="danger" type="submit" loading={cancel.isPending}><Ban size={15} aria-hidden />{t('crm.deals.cancel', 'Cancel the deal')}</Button>
        </div>
      </form>
    </Dialog>
  )
}
