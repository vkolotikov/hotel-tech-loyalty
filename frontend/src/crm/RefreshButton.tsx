import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { refreshCrm } from './lib/refresh'
import { useToast } from './ui/Toast'

const mutationKey = ['crm', 'refresh-leads']

export function RefreshButton({ lead }: { lead?: number }) {
  const { t } = useTranslation()
  const toast = useToast()
  const client = useQueryClient()
  const busy = useIsMutating({ mutationKey }) > 0
  const update = useMutation({
    mutationKey,
    mutationFn: () => refreshCrm(client, lead),
    onSuccess: ({ checked, partial }) => {
      if (partial) toast(t('crm.refresh.partial'), 'info')
      else toast(checked > 1 ? t('crm.refresh.checked', { total: checked }) : t('crm.refresh.done'), 'success')
    },
    onError: () => toast(t('crm.refresh.partial'), 'danger'),
  })
  const label = t(busy ? 'crm.refresh.loading' : lead ? 'crm.refresh.lead' : 'crm.refresh.title')
  return (
    <button type="button" aria-label={label} title={label} aria-busy={busy} disabled={busy} onClick={() => update.mutate()}
      className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-xl border border-a-border bg-a-surface px-2.5 text-sm font-medium text-a-text shadow-a-sm hover:bg-a-surface-2 focus-visible:outline-2 focus-visible:outline-a-accent disabled:opacity-60">
      <RefreshCw size={16} aria-hidden className={busy ? 'motion-safe:animate-spin' : ''} />
      {!lead && <span className="hidden xl:inline">{t('crm.integrations.refresh', 'Refresh')}</span>}
    </button>
  )
}
