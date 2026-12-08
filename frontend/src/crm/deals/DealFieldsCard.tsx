import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Pencil, SlidersHorizontal } from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { Dialog } from '../../workspace/ui/Dialog'
import { failureOf, send } from '../lib/api'
import { errorText } from '../lib/errors'
import { useDealFields, useLeadChanged } from '../leads/leadData'
import { activeFields, customErrors, missingCustom } from '../leads/leadLogic'
import type { LeadDetail } from '../leads/leadTypes'
import { CustomFieldInputs, CustomFieldsView } from '../leads/CustomFields'
import { Card } from '../ui/Card'
import { QueryState } from '../ui/QueryState'
import { useToast } from '../ui/Toast'

export function DealFieldsCard({ lead }: { lead: LeadDetail }) {
  const { t } = useTranslation()
  const schema = useDealFields()
  const fields = activeFields(schema.data)
  const changed = useLeadChanged()
  const toast = useToast()
  const [values, setValues] = useState<Record<string, unknown> | null>(null)
  const save = useMutation({
    mutationFn: () => send('patch', `deals/${lead.id}/fields`, { custom_data: values }),
    onSuccess: () => { changed(); setValues(null); toast(t('crm.common.saved', 'Saved')) },
  })
  const title = t('crm.deals.fields', 'Deal fields')
  return <QueryState loading={schema.isLoading} error={schema.error} onRetry={() => { void schema.refetch() }} rows={1}>
    {fields.length > 0 && <Card title={title} icon={SlidersHorizontal} action={<Button size="sm" variant="secondary" onClick={() => {
      save.reset()
      setValues({ ...lead.deal_custom_data })
    }}><Pencil size={14} />{t('crm.common.edit', 'Edit')}</Button>}>
      <CustomFieldsView fields={fields} values={lead.deal_custom_data} />
    </Card>}
    {values && <Dialog title={title} busy={save.isPending} onClose={() => setValues(null)}>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); save.mutate() }}>
        <CustomFieldInputs fields={fields} values={values} onChange={setValues} invalid={customErrors(failureOf(save.error).fields)} />
        {save.isError && <p role="alert" className="text-sm text-a-danger">{errorText(t, save.error)}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" disabled={save.isPending} onClick={() => setValues(null)}>{t('crm.common.cancel', 'Cancel')}</Button>
          <Button type="submit" disabled={missingCustom(fields, values).length > 0} loading={save.isPending}>{t('crm.common.save', 'Save')}</Button>
        </div>
      </form>
    </Dialog>}
  </QueryState>
}
