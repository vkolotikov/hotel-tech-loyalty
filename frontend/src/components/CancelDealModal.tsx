import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import toast from 'react-hot-toast'
import { Ban, X } from 'lucide-react'
import { api } from '../lib/api'
import { serverMessage } from '../lib/serverMessage'
import { cancelBody } from '../crm/deals/dealLogic'

/**
 * Call a deal off from the full admin's Deals page (owner 2026-12-06, the CRM's own rule): `PATCH deals/{id}/stage` with
 * the step `cancelled` and the reason, which the server writes on the lead's timeline. The lead stays won; the deal moves
 * to Closed and can be opened again at any working step.
 */
export function CancelDealModal({ dealId, name, onClose, onDone }: { dealId: number; name: string; onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation()
  const [note, setNote] = useState('')
  const cancel = useMutation({
    mutationFn: () => api.patch(`/v1/admin/deals/${dealId}/stage`, cancelBody(note)),
    onSuccess: () => {
      toast.success(t('deals.toasts.cancelled', 'Deal cancelled'))
      onDone()
    },
    onError: (e: unknown) => toast.error(serverMessage(e) || t('deals.toasts.stage_failed', 'Failed to update stage')),
  })
  const close = () => { if (!cancel.isPending) onClose() }
  return (
    <div className="fixed inset-0 z-100 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="cancel-deal-title">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-xs" onClick={close} />
      <form
        className="relative w-full max-w-md rounded-xl border border-red-500/30 bg-dark-surface shadow-2xl shadow-red-500/10"
        onSubmit={e => { e.preventDefault(); cancel.mutate() }}
      >
        <div className="flex items-start gap-3 px-5 pt-5 pb-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-500/15 ring-1 ring-red-500/30">
            <Ban className="h-5 w-5 text-red-400" aria-hidden="true" />
          </div>
          <div className="flex-1 pt-1">
            <h2 id="cancel-deal-title" className="text-base font-semibold text-white">
              {t('deals.cancel.title', { name, defaultValue: 'Cancel the deal with {{name}}' })}
            </h2>
            <p className="mt-1 text-sm text-gray-400">{t('deals.cancel.line', 'It moves to Closed. You can open it again later.')}</p>
          </div>
          <button type="button" onClick={close} disabled={cancel.isPending} aria-label={t('deals.cancel.close', 'Close')}
            className="rounded-lg p-1 text-gray-500 transition hover:bg-white/5 hover:text-gray-300 disabled:opacity-40">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="px-5 pb-4">
          <label htmlFor="cancel-deal-note" className="block text-xs font-semibold text-gray-400 mb-1.5">{t('deals.cancel.reason', 'Why (optional)')}</label>
          <textarea id="cancel-deal-note" rows={3} maxLength={1000} value={note} onChange={e => setNote(e.target.value)}
            placeholder={t('deals.cancel.placeholder', 'What changed')}
            className="w-full rounded-lg border border-dark-border bg-dark-bg px-3 py-2 text-sm text-white placeholder:text-gray-600 focus:border-primary-500 focus:outline-hidden" />
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-dark-border px-5 py-3">
          <button type="button" onClick={close} disabled={cancel.isPending}
            className="rounded-lg border border-dark-border px-3 py-2 text-sm font-medium text-gray-300 hover:text-white disabled:opacity-50">
            {t('deals.cancel.keep', 'Keep the deal')}
          </button>
          <button type="submit" disabled={cancel.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-on-fill hover:bg-red-500 disabled:opacity-50">
            <Ban size={14} aria-hidden /> {t('deals.cancel.confirm', 'Cancel the deal')}
          </button>
        </div>
      </form>
    </div>
  )
}
