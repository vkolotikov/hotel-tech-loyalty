import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { GraduationCap, Pencil, Plus, Trash2 } from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { Notice } from '../../workspace/ui/Notice'
import { get, params, send } from '../lib/api'
import { brandParam } from '../lib/brand'
import { errorText } from '../lib/errors'
import { Card } from '../ui/Card'
import { IconButton } from '../ui/IconButton'
import { Pill } from '../ui/Pill'
import { QueryState } from '../ui/QueryState'
import { Toggle } from '../ui/inputs'
import { SALES_FIELD } from './assistantData'
import { addRefusal, inUse, lessonErrorKey, type Lesson, type Lessons } from './lessonLogic'

/**
 * What the email writer has learned from a manager's comments on drafts (Settings, Business profile). Everyone
 * reads the list; a manager adds a rule by hand, rewords one, switches it off or removes it. Every email draft
 * of the brand is written with the rules in use.
 */
export function EmailLessonsCard({ canEdit }: { canEdit: boolean }) {
  const { t } = useTranslation()
  const [search] = useSearchParams()
  const brand = brandParam()
  const requested = Number(search.get('for_brand'))
  const target = brand === 'all' && Number.isSafeInteger(requested) && requested > 0 ? requested : null
  const scope = params({ for_brand: target })
  const queryKey = ['crm', 'email-lessons', brand, target] as const
  const cache = useQueryClient()
  const query = useQuery({ queryKey, queryFn: () => get<Lessons>(`crm/email-lessons${scope}`) })
  const [text, setText] = useState('')
  const [editing, setEditing] = useState<{ id: number; text: string } | null>(null)
  const done = (next: Lessons) => cache.setQueryData(queryKey, next)
  const add = useMutation({
    mutationFn: () => send<Lessons>('post', `crm/email-lessons${scope}`, { text: text.trim() }),
    onSuccess: next => { done(next); setText('') },
  })
  const change = useMutation({
    mutationFn: ({ id, ...body }: { id: number; text?: string; is_active?: boolean }) => send<Lessons>('put', `crm/email-lessons/${id}${scope}`, body),
    onSuccess: next => { done(next); setEditing(null) },
  })
  const remove = useMutation({ mutationFn: (id: number) => send<Lessons>('delete', `crm/email-lessons/${id}${scope}`), onSuccess: done })
  const list = query.data
  const failure = add.error ?? change.error ?? remove.error
  const refusal = list ? addRefusal(text, list) : 'short'
  const busy = add.isPending || change.isPending || remove.isPending
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!refusal) add.mutate()
  }

  return (
    <Card title={t('crm.sales.lessons.title')} description={t('crm.sales.lessons.description')} icon={GraduationCap} tone="ai"
      hint={list ? t('crm.sales.lessons.count', { used: inUse(list), limit: list.limit }) : undefined} className="mt-4">
      <QueryState loading={query.isLoading} error={list ? null : query.error} rows={2} onRetry={() => void query.refetch()}>
        {list && <div className="space-y-3">
          {list.lessons.length === 0 && <p className="text-sm text-a-text-2">{t('crm.sales.lessons.empty')}</p>}
          {list.lessons.length > 0 && <ul className="divide-y divide-a-border">
            {list.lessons.map(lesson => <li key={lesson.id} className="flex flex-wrap items-start gap-3 py-2.5">
              {editing?.id === lesson.id
                ? <form className="min-w-0 flex-1 space-y-2" onSubmit={event => { event.preventDefault(); change.mutate({ id: lesson.id, text: editing.text.trim() }) }}>
                  <textarea className={SALES_FIELD} rows={2} maxLength={list.length} value={editing.text} aria-label={t('crm.sales.lessons.rule')}
                    onChange={event => setEditing({ id: lesson.id, text: event.target.value })} />
                  <div className="flex gap-2">
                    <Button type="submit" size="sm" loading={change.isPending} disabled={editing.text.trim().length < 12}>{t('crm.common.save')}</Button>
                    <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(null)}>{t('crm.common.cancel')}</Button>
                  </div>
                </form>
                : <LessonLine lesson={lesson} />}
              {canEdit && editing?.id !== lesson.id && <div className="flex shrink-0 items-center gap-1">
                <Toggle label={t('crm.sales.lessons.in_use')} checked={lesson.is_active} disabled={busy}
                  onChange={on => change.mutate({ id: lesson.id, is_active: on })} />
                <IconButton icon={Pencil} label={t('crm.common.edit')} size="sm" disabled={busy} onClick={() => setEditing({ id: lesson.id, text: lesson.text })} />
                <IconButton icon={Trash2} label={t('crm.common.delete')} size="sm" tone="danger" disabled={busy} onClick={() => remove.mutate(lesson.id)} />
              </div>}
            </li>)}
          </ul>}
          {canEdit && <form className="flex flex-wrap items-end gap-2 border-t border-a-border pt-3" onSubmit={submit}>
            <label className="min-w-0 flex-1 space-y-1 text-sm font-medium text-a-text">
              <span>{t('crm.sales.lessons.add')}</span>
              <input className={SALES_FIELD} value={text} maxLength={list.length} disabled={busy || refusal === 'full'}
                placeholder={t('crm.sales.lessons.add_placeholder')} onChange={event => setText(event.target.value)} />
            </label>
            <Button type="submit" size="sm" loading={add.isPending} disabled={busy || refusal !== null}><Plus size={15} aria-hidden />{t('crm.common.add')}</Button>
          </form>}
          {canEdit && refusal === 'full' && <Notice tone="warning">{t('crm.sales.lessons.errors.full')}</Notice>}
          {failure && <Notice tone="danger">{t(lessonErrorKey(failure) ?? '', errorText(t, failure))}</Notice>}
        </div>}
      </QueryState>
    </Card>
  )
}

function LessonLine({ lesson }: { lesson: Lesson }) {
  const { t } = useTranslation()
  return (
    <div className={`min-w-0 flex-1 space-y-1 ${lesson.is_active ? '' : 'opacity-60'}`}>
      <p className="text-sm text-a-text">{lesson.text}</p>
      <Pill tone={lesson.source === 'comment' ? 'ai' : 'neutral'}>{lesson.source === 'comment' ? t('crm.sales.lessons.from_comment') : t('crm.sales.lessons.by_hand')}</Pill>
    </div>
  )
}
