/** An open pipeline valued in one reporting currency using a single reference-rate date. */
export interface OpenLeadValue {
  currency: string
  amount: string | null
  converted: boolean
  rate_date: string | null
  missing_currency: number
  missing_rate: number
  groups: { currency: string; amount: string | null; count: number; included: boolean }[]
}

/** What `GET /v1/admin/crm/bootstrap` answers (App\Http\Controllers\Api\V1\Admin\Crm\WorkspaceController). */
export interface Bootstrap {
  name: string
  organization: { id: number; name: string; industry: string }
  accent: string | null
  venue: { timezone: string; today: string; currency: string; lead_currency?: string; lead_currencies?: string[] }
  /** What the plan holds; `ai_capture` is the AI capture of a lead or a deal from pasted text (`crm-ai/capture-*`), every staff member's (RequireAiCapture). */
  features: { chatbot: boolean; engagement: boolean; ai_capture: boolean; whatsapp_brand_id?: number | null }
  ai: { status: 'unlimited' | 'under' | 'warn' | 'over'; percent: number | null }
  staff: {
    id: number
    name: string
    role: string | null
    can: {
      manage_bot: boolean
      manage_widget: boolean
      manage_pipelines: boolean
      manage_canned: boolean
      manage_team: boolean
      delete_records: boolean
      /** Round 5: making and changing email templates (a manager's). */
      manage_templates?: boolean
      /** Round 5: the Integrations page (a manager's). */
      manage_integrations?: boolean
      /** Round 5: Insights → Reports (a manager, or staff with the Analytics right). */
      view_analytics?: boolean
    }
  }
  widget: { key: string; active: boolean } | null
  counts: { chats_waiting: number; leads_new: number; tasks_due: number }
  setup: { done: number; total: number; complete: boolean }
  /** The brands this person may work in (CrmBrands), whether "All brands" is theirs, and the brand this answer is for. */
  brands?: CrmBrand[]
  all_brands?: boolean
  brand_id?: number | null
}

export interface CrmBrand { id: number; name: string; is_default: boolean; color: string | null; logo: string | null }

export interface TodayChat {
  id: number
  name: string | null
  email: string | null
  channel: string
  intent: string | null
  assigned_to: { id: number; name: string } | null
  last_at: string | null
  excerpt: string | null
}

export interface TodayFollowUp {
  id: number
  name: string | null
  company: string | null
  status: string
  value: number | null
  task_type: string | null
  task_note: string | null
  due: string | null
  overdue: boolean
}

export interface TodayNewLead {
  id: number
  name: string | null
  company: string | null
  status: string
  source: string | null
  value: number | null
  created_at: string | null
}

export interface TodayTask {
  id: number
  type: string | null
  title: string
  due_at: string | null
  overdue: boolean
  inquiry_id: number | null
  guest_id: number | null
  contact: string | null
}

/** What `GET /v1/admin/crm/today` answers (App\Services\Crm\CrmToday). */
export interface Today {
  today: string
  chats: { waiting: number; open: number; unassigned: number; list: TodayChat[] }
  leads: { open: number; new: number; due_today: number; overdue: number; follow_ups: TodayFollowUp[]; new_list: TodayNewLead[] }
  tasks: { due_today: number; overdue: number; list: TodayTask[] }
  pipeline: { open_count: number; open_value: number; valuation?: OpenLeadValue }
  week: { conversations: number; ai_resolved: number; leads_from_chat: number }
}

/** A figure of the chosen period beside the same figure of the period straight before it. */
export interface HomePair { now: number; before: number }

/** One thing worth telling on the home screen; each code carries its own numbers (CrmHome's docblock). */
export type HomeHighlight =
  | { code: 'wins_week'; count: number; lead: { id: number; name: string | null } | null }
  | { code: 'today_vs_usual'; today: number; usual: number; weekday: number; weeks: number }
  | { code: 'record_day'; date: string; count: number; is_today: boolean }
  | { code: 'top_source'; source: string; count: number; total: number; share: number }
  | { code: 'busiest_weekday'; weekday: number; count: number; total: number; weeks: number }
  | { code: 'stale_leads'; count: number; days: number }

/** What `GET /v1/admin/crm/home` answers (App\Services\Crm\CrmHome): the home screen's figures, the venue's days. */
export interface Home {
  days: number
  from: string
  to: string
  before: { from: string; to: string }
  series: { dates: string[]; leads: number[]; won: number[]; lost: number[]; chats: number[] }
  totals: { leads: HomePair; won: HomePair; lost: HomePair; chats: HomePair; ai_resolved: HomePair; leads_from_chat: HomePair }
  won_value: { now: OpenLeadValue; before: OpenLeadValue }
  my_day: { done: number; due: number }
  since: { at: string; leads: number; chats: number; won: number } | null
  highlights: HomeHighlight[]
  /** The period's new leads by source: the named ones with the most leads, every other lead as `other`. Not answered by an older server. */
  sources?: { total: number; rows: { source: string; count: number }[]; other: number }
  /** New leads by weekday (the first is Monday) over `weeks` whole weeks ending today; `today` is the venue's ISO weekday. */
  weekdays?: { weeks: number; today: number; counts: number[] }
}

export type SetupStepKey ='widget' | 'assistant' | 'knowledge' | 'reply' | 'pipeline' | 'team'

/** What `GET /v1/admin/crm/start` answers (App\Services\Crm\CrmSetupProgress). */
export interface SetupProgress {
  steps: { key: SetupStepKey; done: boolean }[]
  done: number
  total: number
  complete: boolean
}

/** One answer of the assistant rated wrong and not yet taught (App\Services\Crm\BotGaps). */
export interface BotGap {
  message_id: number
  conversation_id: number
  visitor: string | null
  question: string | null
  answer: string
  comment: string | null
  rated_by: string | null
  rated_at: string | null
  ratings: number
  teachable: boolean
  /** Round 2: who rated it (to resend their own comment), and a right answer a staff member suggested for a manager. */
  rated_by_id?: number | null
  suggested_answer?: string | null
  suggested_by?: string | null
}
