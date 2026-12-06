import type { KeyboardEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { LucideIcon } from 'lucide-react'
import { AlarmClock, CalendarClock, Check, CheckSquare, Loader2, MessageCircle, UserX } from 'lucide-react'
import { send } from '../lib/api'
import { errorText } from '../lib/errors'
import { count, dayLabel, money, timeAgo } from '../lib/format'
import { conversationPath } from '../lib/links'
import type { Today } from '../lib/types'
import { useRecords } from '../lib/useRecords'
import { Card } from '../ui/Card'
import { IconButton } from '../ui/IconButton'
import { Pill } from '../ui/Pill'
import { sectionAfter } from '../ui/SectionNav'
import { useToast } from '../ui/Toast'
import { TONE_CHIP, type Tone } from '../ui/tones'
import { nextStepWord, TASK_ICONS } from '../tasks/taskWords'
import { AllClear, Chip, Lines, MODULE, ROW, ShowAll } from './parts'
import { chatRows, followUpRows, needCounts, NEED_PARAM, NEED_TABS, needTabOf, NOW_ROWS, taskRows, venueClock, type NeedTab } from './todayLogic'

/** Where the hero's chips scroll to. */
export const NEEDS_ID = 'crm-needs'

type Done = { kind: 'follow_up' | 'task'; id: number }

/** Mark a follow-up or a task done from the home screen; it, the frame's counts and the area's lists read again. */
function useDone(): { done: (item: Done) => void; busy: string | null } {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const toast = useToast()
  const mutation = useMutation({
    // A lead's follow-up is completed as the full admin's lead insights complete it; a task through the Tasks endpoint.
    mutationFn: (item: Done) => item.kind === 'follow_up'
      ? send('post', `inquiries/${item.id}/complete-task`)
      : send('post', `tasks/${item.id}/complete`, {}),
    onSuccess: (_, item) => {
      toast(item.kind === 'follow_up' ? t('crm.today.done_follow_up', 'Follow-up marked done') : t('crm.today.done_task', 'Task marked done'))
      void qc.invalidateQueries({ queryKey: ['crm', 'today'] })
      void qc.invalidateQueries({ queryKey: ['crm', 'home'] })
      void qc.invalidateQueries({ queryKey: ['crm', 'bootstrap'] })
      void qc.invalidateQueries({ queryKey: ['crm', 'activity'] })
      void qc.invalidateQueries({ queryKey: ['crm', item.kind === 'follow_up' ? 'leads' : 'tasks'] })
    },
    onError: error => toast(errorText(t, error), 'danger'),
  })
  const busy = mutation.isPending && mutation.variables ? `${mutation.variables.kind}-${mutation.variables.id}` : null
  return { done: item => mutation.mutate(item), busy }
}

/** "Done" as an icon with its tooltip, named for what it completes. */
function DoneButton({ item, label, state }: { item: Done; label: string; state: ReturnType<typeof useDone> }) {
  const { t } = useTranslation()
  const working = state.busy === `${item.kind}-${item.id}`
  return (
    <IconButton icon={working ? Loader2 : Check} label={t('crm.today.mark_done', 'Mark “{{name}}” done', { name: label })}
      onClick={() => state.done(item)} disabled={state.busy !== null} className={`hover:text-a-st-confirmed ${working ? '[&>svg]:animate-spin' : ''}`} />
  )
}

/**
 * What needs a person now: three tabs with their counts, the first with work open unless the address names one. A task
 * is opened by the page (`onOpenTask`): its form is drawn outside this card, which sits in a sized container.
 */
export function NeedsNow({ data, lang, zone, currency, onOpenTask }: { data: Today; lang: string; zone: string; currency: string; onOpenTask: (id: number) => void }) {
  const { t } = useTranslation()
  const [search, setSearch] = useSearchParams()
  const counts = needCounts(data)
  const tab = needTabOf(search.get(NEED_PARAM), counts)
  const state = useDone()
  const choose = (next: NeedTab) => setSearch(prev => {
    const out = new URLSearchParams(prev)
    out.set(NEED_PARAM, next)
    return out
  }, { replace: true })
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const next = sectionAfter(NEED_TABS, tab, e.key)
    if (!next) return
    e.preventDefault()
    choose(next)
    document.getElementById(`crm-need-${next}`)?.focus()
  }
  const meta: Record<NeedTab, { icon: LucideIcon; label: string; tone: Tone }> = {
    chats: { icon: MessageCircle, label: t('crm.today.tab_chats', 'Chats waiting'), tone: 'pending' },
    follow_ups: { icon: CalendarClock, label: t('crm.today.tab_follow_ups', 'Follow-ups'), tone: data.leads.overdue > 0 ? 'danger' : 'pending' },
    tasks: { icon: CheckSquare, label: t('crm.today.tab_tasks', 'Your tasks'), tone: data.tasks.overdue > 0 ? 'danger' : 'pending' },
  }

  return (
    <Card title={t('crm.today.now_title', 'Needs you now')} icon={AlarmClock} tone={counts.chats + counts.follow_ups + counts.tasks > 0 ? 'pending' : 'success'} padded={false} fill className={MODULE}>
      <div role="tablist" aria-label={t('crm.today.now_title', 'Needs you now')} className="flex gap-1 overflow-x-auto border-b border-a-border px-2 py-1.5 [scrollbar-width:none]">
        {NEED_TABS.map(key => {
          const on = key === tab
          const { icon: Icon, label, tone } = meta[key]
          return (
            <button key={key} type="button" role="tab" id={`crm-need-${key}`} aria-selected={on} aria-controls="crm-need-panel" tabIndex={on ? 0 : -1}
              onClick={() => choose(key)} onKeyDown={onKey} title={label}
              className={`flex min-h-10 shrink-0 items-center gap-2 rounded-xl px-2.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-a-accent ${on ? 'bg-a-accent/15 text-a-text' : 'text-a-text-2 hover:bg-a-surface-2 hover:text-a-text'}`}>
              <Icon size={15} aria-hidden />
              {/* On a phone only the chosen tab spells its name; the others are their icon and count (name as tooltip). */}
              <span className={on ? 'whitespace-nowrap' : 'sr-only sm:not-sr-only sm:whitespace-nowrap'}>{label}</span>
              <span className={`min-w-6 rounded-full px-1.5 text-center text-xs font-semibold leading-5 ${counts[key] > 0 ? TONE_CHIP[tone] : 'bg-a-surface-2 text-a-text-2'}`}>{count(counts[key], lang)}</span>
            </button>
          )
        })}
      </div>
      <div id="crm-need-panel" role="tabpanel" aria-labelledby={`crm-need-${tab}`} className="flex min-h-0 flex-1 flex-col">
        {tab === 'chats' && <ChatList data={data} lang={lang} />}
        {tab === 'follow_ups' && <FollowUpList data={data} lang={lang} currency={currency} state={state} />}
        {tab === 'tasks' && <TaskRows data={data} lang={lang} zone={zone} state={state} onOpen={onOpenTask} />}
      </div>
    </Card>
  )
}

function ChatList({ data, lang }: { data: Today; lang: string }) {
  const { t } = useTranslation()
  const rows = chatRows(data).slice(0, NOW_ROWS)
  if (rows.length === 0) return <AllClear title={t('crm.today.clear_chats', 'Nobody is waiting')} />
  return (
    <>
      <ul className="divide-y divide-a-border">
        {rows.map(chat => (
          <li key={chat.id} className="flex">
            <Link to={conversationPath(chat.id)} className={ROW}>
              <Chip icon={MessageCircle} tone="pending" />
              <Lines title={chat.name ?? chat.email ?? t('crm.common.visitor', 'Visitor')} line={chat.excerpt} />
              {!chat.assigned_to && <span title={t('crm.today.nobody', 'Nobody assigned')} className="shrink-0 text-a-danger"><UserX size={15} aria-hidden /><span className="sr-only">{t('crm.today.nobody', 'Nobody assigned')}</span></span>}
              <span className="shrink-0 text-xs tabular-nums text-a-text-2">{timeAgo(chat.last_at, lang)}</span>
            </Link>
          </li>
        ))}
      </ul>
      <ShowAll to="/crm/inbox?status=waiting" total={data.chats.waiting} shown={rows.length} />
    </>
  )
}

function FollowUpList({ data, lang, currency, state }: { data: Today; lang: string; currency: string; state: ReturnType<typeof useDone> }) {
  const { t } = useTranslation()
  const records = useRecords()
  const rows = followUpRows(data).slice(0, NOW_ROWS)
  if (rows.length === 0) return <AllClear title={t('crm.today.clear_follow_ups', 'No follow-up due')} />
  return (
    <>
      <ul className="divide-y divide-a-border">
        {rows.map(lead => {
          const title = `${lead.name ?? t('crm.common.no_name', 'No name')}${lead.company ? ` · ${lead.company}` : ''}`
          return (
            <li key={lead.id} className="flex items-center pr-2">
              <Link to={records.href('lead', lead.id)} className={ROW}>
                <Chip icon={CalendarClock} tone={lead.overdue ? 'danger' : 'pending'} />
                <Lines title={title} line={lead.task_note ?? nextStepWord(t, lead.task_type) ?? lead.status} />
                {lead.value !== null && <span className="hidden shrink-0 text-xs tabular-nums text-a-text-2 sm:inline">{money(lead.value, currency, lang)}</span>}
                <Pill tone={lead.overdue ? 'danger' : 'pending'}>{lead.overdue ? dayLabel(lead.due, lang) : t('crm.today.due_today', 'Today')}</Pill>
              </Link>
              <DoneButton item={{ kind: 'follow_up', id: lead.id }} label={title} state={state} />
            </li>
          )
        })}
      </ul>
      <ShowAll to="/crm/leads?due=1" total={data.leads.due_today + data.leads.overdue} shown={rows.length} />
    </>
  )
}

function TaskRows({ data, lang, zone, state, onOpen }: { data: Today; lang: string; zone: string; state: ReturnType<typeof useDone>; onOpen: (id: number) => void }) {
  const { t } = useTranslation()
  const rows = taskRows(data, zone).slice(0, NOW_ROWS)
  if (rows.length === 0) return <AllClear title={t('crm.today.clear_tasks', 'No task due')} />
  return (
    <>
      <ul className="divide-y divide-a-border">
        {rows.map(({ task, time }) => {
          const Icon = (task.type ? TASK_ICONS[task.type as keyof typeof TASK_ICONS] : null) ?? CheckSquare
          const day = task.due_at ? venueClock(new Date(task.due_at), zone).date : null
          const when = task.overdue ? [dayLabel(day, lang), time].filter(Boolean).join(', ') : (time ?? t('crm.today.due_today', 'Today'))
          return (
            <li key={task.id} className="flex items-center pr-2">
              <button type="button" onClick={() => onOpen(task.id)} data-task-open={task.id} className={ROW}
                aria-label={t('crm.today.open_task', 'Open the task “{{name}}”', { name: task.title })}>
                <Chip icon={Icon} tone={task.overdue ? 'danger' : 'progress'} />
                <Lines title={task.title} line={task.contact} />
                <Pill tone={task.overdue ? 'danger' : time ? 'progress' : 'pending'}>{when}</Pill>
              </button>
              <DoneButton item={{ kind: 'task', id: task.id }} label={task.title} state={state} />
            </li>
          )
        })}
      </ul>
      <ShowAll to="/crm/tasks" total={data.tasks.due_today + data.tasks.overdue} shown={rows.length} />
    </>
  )
}
