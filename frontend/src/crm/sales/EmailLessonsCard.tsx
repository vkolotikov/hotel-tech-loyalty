import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { GraduationCap, MailSearch, MessageSquareQuote, PenLine, Pencil, Plus, Trash2 } from 'lucide-react'
import { Button } from '../../workspace/ui/Button'
import { Notice } from '../../workspace/ui/Notice'
import { send } from '../lib/api'
import { errorText } from '../lib/errors'
import { Card } from '../ui/Card'
import { IconButton } from '../ui/IconButton'
import { QueryState } from '../ui/QueryState'
import { Toggle } from '../ui/inputs'
import { TONE_CHIP } from '../ui/tones'
import { SALES_FIELD } from './assistantData'
import { addRefusal, inUse, lessonErrorKey, type Lesson, type Lessons } from './lessonLogic'
import { useEmailLessons } from './profileQueries'

/**
 * What the email writer has learned from a manager's comments on drafts (Settings, Business & email,
 * `?part=lessons`). Everyone reads the list; a manager adds a rule by hand, rewords one, switches it off or removes
 * it. Every email draft of the brand is written with the rules in use. Round 6: the box that adds a rule stands
 * first, and the rules are rows — two beside each other where the part is wide — each marked with where it came from.
 */
export function EmailLessonsCard({ canEdit }: { canEdit: boolean }) {
  const { t } = useTranslation()
  const { scope, queryKey, query } = useEmailLessons()
  const cache = useQueryClient()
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
    <Card title={t('crm.sales.lessons.title')} description={t('crm.learning.rules_tip')} icon={GraduationCap} tone="pending"
      hint={list ? t('crm.sales.lessons.count', { used: inUse(list), limit: list.limit }) : undefined}>
      <QueryState loading={query.isLoading} error={list ? null : query.error} rows={2} onRetry={() => void query.refetch()}>
        {list && <div className="@container space-y-4">
          {canEdit && <form className="flex flex-wrap items-end gap-2 rounded-xl border border-dashed border-a-border bg-a-surface-2/40 p-3" onSubmit={submit}>
            <label className="min-w-[14rem] flex-1 space-y-1 text-xs font-medium text-a-text-2">
              <span>{t('crm.sales.lessons.add')}</span>
              <input className={SALES_FIELD} value={text} maxLength={list.length} disabled={busy || refusal === 'full'}
                placeholder={t('crm.sales.lessons.add_placeholder')} onChange={event => setText(event.target.value)} />
            </label>
            <Button type="submit" size="sm" className="min-h-9" loading={add.isPending} disabled={busy || refusal !== null}><Plus size={15} aria-hidden />{t('crm.common.add')}</Button>
          </form>}
          {canEdit && refusal === 'full' && <Notice tone="warning">{t('crm.sales.lessons.errors.full')}</Notice>}
          {failure && <Notice tone="danger">{t(lessonErrorKey(failure) ?? '', errorText(t, failure))}</Notice>}
          {list.lessons.length === 0 && (
            <div className="flex flex-col items-center gap-2.5 px-4 py-8 text-center">
              <span aria-hidden className={`grid h-11 w-11 place-items-center rounded-2xl ${TONE_CHIP.pending}`}><GraduationCap size={20} /></span>
              <p className="max-w-md text-sm leading-relaxed text-a-text-2">{t('crm.sales.lessons.empty')}</p>
            </div>
          )}
          {list.lessons.length > 0 && <ul className="grid gap-2 @[72rem]:grid-cols-2">
            {list.lessons.map(lesson => <li key={lesson.id} data-lesson={lesson.is_active ? 'on' : 'off'}
              className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-2 rounded-xl border border-a-border bg-a-surface p-3">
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
              {canEdit && editing?.id !== lesson.id && <div className="ml-auto flex shrink-0 items-center gap-1">
                <Toggle label={t('crm.sales.lessons.in_use')} checked={lesson.is_active} disabled={busy}
                  onChange={on => change.mutate({ id: lesson.id, is_active: on })} />
                <IconButton icon={Pencil} label={t('crm.common.edit')} size="sm" disabled={busy} onClick={() => setEditing({ id: lesson.id, text: lesson.text })} />
                <IconButton icon={Trash2} label={t('crm.common.delete')} size="sm" tone="danger" disabled={busy} onClick={() => remove.mutate(lesson.id)} />
              </div>}
            </li>)}
          </ul>}
        </div>}
      </QueryState>
    </Card>
  )
}

/** A rule and where it came from: a manager's comment on a draft (the AI's violet) or added by hand. */
function LessonLine({ lesson }: { lesson: Lesson }) {
  const { t } = useTranslation()
  const learned = lesson.source !== 'manual'
  const Icon = lesson.source === 'mailbox' ? MailSearch : learned ? MessageSquareQuote : PenLine
  return (
    <div className={`flex min-w-[14rem] flex-1 items-start gap-2.5 ${lesson.is_active ? '' : 'opacity-60'}`}>
      <span aria-hidden className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg ${TONE_CHIP[learned ? 'ai' : 'neutral']}`}><Icon size={14} /></span>
      <div className="min-w-0 space-y-0.5">
        <p className="text-sm leading-relaxed text-a-text">{lesson.text}</p>
        <p className="text-xs text-a-text-2">{lesson.source === 'mailbox'
          ? t('crm.learning.source', { scope: t(`crm.learning.scope.${lesson.applies_to ?? 'all'}`) })
          : learned ? t('crm.sales.lessons.from_comment') : t('crm.sales.lessons.by_hand')}</p>
      </div>
    </div>
  )
}
