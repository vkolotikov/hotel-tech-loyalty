# HexaTech CRM — runbook

## Sales lists

Leads, Deals and Contacts share searches by name, company, email and phone. In Deals, select a summary card to inspect its records. Export downloads the current filters and order across all pages. On a phone, use the labeled selector above the list to change follow-up period or fulfilment stage. People and Companies retain their individual searches when switching tabs. See the [sales workflow audit](crm-sales-audit-2026-11-27.md) for the changes and verification.

## Lead list

The Leads table shows the date each lead entered the CRM in the venue’s time zone. Select a column heading to order the filtered list, then select it again to reverse the order. On phones, the date appears on the card and the Sort menu controls the order.

## Team dashboard

Open **Team dashboard** from Today or Reports. Switch between the current calendar week (Monday onwards) and month in the venue’s time zone. **Overview** shows total leads and recorded value across all statuses, the current open pipeline, and wins in the selected period. The value breakdown shows the original currencies, conversion date and number of records with usable amounts. Won value uses the amounts currently recorded on deals with a dated win in the period.

The activity chart shows daily arrivals and first wins. Select a day or open the daily table for exact figures. Changes compare the elapsed part of the venue’s week or month with the same part of the previous one. The country chart groups the recorded contact country by lead, with period and all-time views. Missing and unrecognised countries have their own count.

Follow-up signals open the corresponding due lists. The email and urgent signals open the filtered priority queue. Counts use the same lead, currency and follow-up rules as the CRM lead list. Priorities and statistics respect the selected brand and staff access.

**Customers** shows up to four customers ranked by the recorded value of won deals in the reporting currency. It opens on **All time**, including older won deals without a dated win. Choose **This week** or **This month** for first recorded wins during the dashboard period. Explicitly linked companies collect their deals across contacts. Other customers appear under their individual contact records. A coverage note shows how many won deals have usable prices. Select a customer to open their record.

The three counters open distinct lead lists. **Leads needing action** uses ranked incoming questions, due work, delivery deadlines and new leads. The **Priority leads** list reserves room for the oldest customer still waiting at least seven days. An open new lead with no recorded contact stays on the list until someone reaches out or schedules its next step. **Waiting 7+ days for us** measures full days since the latest customer email on each unanswered thread. **No customer reply for 7+ days** identifies open leads whose latest sent email is at least seven days old. A newer recorded call, text or attributable WhatsApp exchange, outstanding incoming email, future scheduled task, or email opt-out clears that suggestion. The waiting lists span calendar periods. Select a row to open its message or lead.

**Day plan** combines dated CRM tasks for the selected brand with the organisation’s Time Planner assignments when that workspace is enabled. Each employee appears once. Expand a person to see their tasks and update a status. Use the date picker and **Add a task** to plan ahead. **Open full planner** opens that day for the whole team. Organisations using CRM alone add tasks through the usual CRM task form. Assignment controls follow the existing planner permissions.

The day-plan figures show leads today and this week, with the change in lead count against the same local time yesterday and last week. Deals won follows the selected reporting period. The priority list shows up to three distinct leads from the sales queue. Team progress counts completed assignments for the displayed day. Names show recorded work and status, including unassigned work and people with an empty plan.

**TV view** follows the venue’s current day and refreshes every minute. A fresh TV link opens Customers. It rotates every 30 seconds through Customers, the day plan in groups of four employees, Priority actions and Overview. Pause it to keep a view on screen. Interacting with a chart control or switching views manually pauses rotation. Reduced-motion settings turn off animations and automatic rotation. Open an action to go directly to its opportunity or message.

Leads received uses the lead creation date. Deals won counts each lead on its first recorded win. Older won records with no recorded date are listed under **How wins are counted**. Unanswered email threads is a current backlog across dates. The smaller figure counts the threads still waiting whose latest customer email came in during the selected period. A staff reply resolves its own thread. FDS Cards uses verified Zoho correspondence alongside direction-tagged CRM emails. Other brands use their logged correspondence.

The queue weighs waiting time, due follow-ups, first contact, delivery dates, account importance, known company and order size, and the relative value of open leads in the same currency. A background job on the AI queue reviews up to eight outstanding actions per batch using scoped customer messages, lead facts and reviewed or sourced business information. It can raise a buying decision or customer issue and lower a promotional email or acknowledgement. Its reason appears on the action. A CRM-based ranking is available immediately and while AI is unavailable. Billing uses the existing organisation allowance under `crm_team_priorities`.

HexaTech CRM (`/crm`) is the website's AI chat and the CRM in one staff workspace, beside the full admin: the chat
widget with its AI assistant, the live inbox and visitors, leads, the pipeline, contacts and tasks. The owner
(2026-11-07): "We make separate portals for loyalty, booking and content planner. Now I want to make a separate portal
for AI chat widget + CRM; it will be one portal which combines these 2 features, and will also be sold separately as a
module … with all existing features and maybe additional new features."

It is a new shell over the same records as the full admin's Engagement, Chat inbox, Chatbot, Leads, Deals and Customers
pages: `chat_conversations`, `chat_messages`, `visitors`, `knowledge_*`, `chatbot_behavior_configs`,
`chat_widget_configs`, `inquiries`, `pipelines`, `guests`, `tasks`. Nothing is copied or synchronised.

## Who has it, and the ways in

- **Every organisation has it** by default (`Organization::WORKSPACE_DEFAULTS['crm']`); signing in still opens the full
  admin. The full admin's menu shows **HexaTech CRM** in "CRM & Marketing" to staff of every organisation that has it
  (`showsWorkspaceLink(user, 'crm')`). "Full admin" in the workspace opens the Engagement hub (`/engagement`).
- **Sold on its own** as the `crm` module (`docs/plan-modules.md`): Lite / Standard / Pro at 49 / 85 / 149 € a month,
  15 % less a month paid yearly, from `/crm/register` (sign-in `/crm/login`). An organisation on modules lands on
  `/crm`, has no full admin, and reaches the account pages (Team, Plan & products) from the workspace's Settings menu.
- **Switching** (an operator, in the application's environment):

  | To | Run |
  |---|---|
  | See the setting | `php artisan workspace:crm <organisation id> --status` |
  | Switch it off for one organisation | `php artisan workspace:crm <organisation id> --off` |
  | Switch it on, staff landing there after sign-in | `php artisan workspace:crm <organisation id> --on --landing` |
  | List the organisations that differ from the default | `php artisan workspace:crm --list` |

  Off deletes nothing: `admin/crm/*` answers 403 `workspace_disabled` and `/crm` says so with a way back. Off hides only
  the workspace — the full admin's own inbox, chatbot and CRM pages stay as they are. An organisation that bought CRM
  on its own cannot be switched off (its plan is the workspace); one on modules without CRM cannot be switched on.

## How it reaches the server

The workspace's own reads live under `/api/v1/admin/crm/`, behind the admin chain and `workspace:crm`:

| Endpoint | What | Who |
|---|---|---|
| `GET bootstrap` | organisation, venue zone/today/currency, the plan's `chatbot`/`engagement` switches, the month's AI allowance (`status`, `percent`), the person and their rights (`CrmAccess::forBootstrap`), the widget's key, the counts beside Inbox/Leads/Tasks, setup progress | staff |
| `GET today` | what needs a person now (`App\Services\Crm\CrmToday`) | staff |
| `GET start` | the six setup steps, each done by the data (`CrmSetupProgress`) | staff |
| `GET bot-gaps` | the assistant's answers rated wrong and not yet taught (`BotGaps`) | staff (AccessMap product `chat`) |
| `POST conversations/{id}/draft` (`instruction?`) | an AI reply for a person to edit and send (`ReplyDrafter`); `feature:chatbot`, 20 a minute in its own bucket (`crm-draft`) | staff |
| `GET activity` (`type?`, `page`) | round 5: the team's recent CRM activity, who did what to which lead or contact (`Crm\CrmActivityFeed`; a line on a lead follows the lead's brand scope) | staff |
| `GET reports/{funnel,forecast,lost-reasons,sources,owners,companies}` | round 5: the sales reports (`App\Services\Crm\SalesReports`, which the full admin's `admin/reporting/*` and `analytics/inquiry-funnel` now call too); a company's reservation revenue only for an organisation that may reach bookings | the Analytics right (`can_view_analytics`; a manager always) |
| `GET/POST intake-tokens`, `DELETE intake-tokens/{id}` | round 5: lead-intake API tokens (`Crm\IntakeTokens`): the single ability `crm:lead-intake`, accepted by Sanctum only on `POST integrations/leads` (`CrmIntakeTokensServiceProvider`); the plain token answered once | manager |
| `GET/PUT mail-settings` | round 5: the sender name and reply-to template emails use (`Mail\SenderSettings`, the settings `mail_from_name` / `mail_reply_to`) | read staff; change an owner (`SettingRegistry::ownerOnly`, the full admin's rule) |
| `GET ai-usage` | round 5: this month's AI spend by venue day and by feature against the plan's allowance (`AiUsageService::monthByVenueDay()`) | manager |

Everything else the workspace shows is the **full admin's own chat and CRM endpoints**, under their own rules
(`AccessMap`: `admin/chat-inbox*`, `admin/visitors`, `admin/engagement`, `admin/chatbot*`, `admin/knowledge`,
`admin/popup-rules`, `admin/widget-config`, `admin/inquiries*`, `admin/deals`, `admin/pipelines`, `admin/guests`,
`admin/tasks`…). An organisation on the `crm` module reaches the `crm` and `chat` products for that reason
(`AccessMap::MODULE_PRODUCTS`). The frontend may call only the areas listed in `frontend/src/crm/lib/api.ts` (`AREAS`),
always with a `brand_id`: the brand chosen in the header's switcher, or `all` (`crm/lib/brand.ts`, since 2026-11-09);
`crm/tokens.test.ts` refuses any other path.

### Today's definitions (the full admin's own)

- a chat **waits** while its status is `waiting` (the visitor wrote while the assistant was paused for that chat);
  **open** chats are `active`/`waiting` with a message in the last 24 h;
- a lead is **open** while its status is neither `Confirmed` nor `Lost`; its follow-up is **due** on `next_task_due`
  (the venue's day, `VenueClock::today`) while `next_task_completed` is false, **overdue** before;
- **new leads** came in during the last 24 hours;
- **your tasks**: assigned to you, not completed, due by the end of the venue's day;
- the week: conversations a visitor wrote in, those the assistant closed with nobody assigned, those that left a lead.

### Setup steps (`GET start`)

`widget` (a visitor was seen or a chat started), `assistant` (behaviour saved), `knowledge` (5 active answers or a
processed document), `reply` (a person answered a chat), `pipeline` (a pipeline with stages), `team` (two active staff).

## The areas

| Area | Address | What it does (the full admin's endpoints it uses) |
|---|---|---|
| Today | `/crm` (`?need=chats|followups|tasks`) | `crm/today`, `crm/pulse`, `crm/activity`: the venue's clock (the pulse strip), "Needs you now" in three tabs (chats waiting, follow-ups, your tasks; five rows each, Show all), the team's activity, the figures that are not zero, new leads, the week's chat |
| Get started | `/crm/start` | `crm/start`: the six setup steps |
| Inbox | `/crm/inbox` (`?c=<conversation>`, `?status=waiting`, `?dtab=`) | `chat-inbox*`, `engagement/*`: a full-height list, thread and details; statuses as icons with counts, Priority and the intents (`engagement/feed`, `filter-counts`, with a range), Nobody assigned (`unassigned=1`); the thread (polled), take over / hand back, resolve (E) / archive / reopen, assign, capture as lead, rate an AI answer and teach the right one, translate, the AI brief, canned replies, upload, dictation, transcript, **Draft a reply with AI**; details in tabs (Contact, Lead, AI, Website), folded away on request; J / K move through the list |
| Visitors | `/crm/visitors` (`?v=<visitor>`, `?vtab=`) | `visitors*`, `engagement/feed`: on the site now, everyone, away, leads, hot leads, has contact, missed; a dense list with a live dot; a visitor in a panel (Overview, Chats, Pages); start a chat; delete |
| Leads | `/crm/leads` (`?view=list|board|team`, `?p=<pipeline>`, `?due=…`; the old `?new=1&guest=` still opens the form), a lead in its panel `?lead=<id>&rtab=` on any page, `/crm/leads/:id` | `inquiries*`, `guests`, `guests/facets`, `saved-views`, `crm-settings`, `email-templates*`, `crm-ai/capture-lead`, `tasks`: List, Board (drag or Move to) and Team (by owner); search, filters as chips, follow-up pills with counts, saved views shared with the full admin (page key `inquiries`), team-wide column choices and list custom fields; rows with the stage changed in place, AI signal, next step, owner, touches and a row menu, each opening the lead's panel; bulk stage / owner / priority / follow up / won / lost (each through its own `/won` or `/lost`, one reason, at most 100) / delete; Excel or CSV (`inquiries/export`); A lead from a message (every staff member, `RequireAiCapture`). A lead (round 5: one frame in the panel and on its page): stage, priority and age; Move to, Won, Lost, Send email, email / call / WhatsApp / SMS, AI brief, Proposal; tabs Overview (stage bar, value / owner / priority / next step edited in place, AI brief, contact, details, stay, custom fields), Deal (a won lead's step and payment), Activity (timeline, type filter, call length, voice note), Tasks, Emails (the mail history), Files, Chat; edit, add a task, open the contact, delete with what goes |
| Pipeline | `/crm/pipeline` | redirects: to `/crm/leads?view=board` (keeping `?p=`), `?tab=won` to `/crm/deals` |
| Deals | `/crm/deals` (`?filter=…`, `?deal=`, `?dsort=`, `?dpage=`) | `deals/*`, `crm-settings` (`deal_fields`), `inquiries`, `inquiries/{id}/won`, `crm-ai/capture-lead`, `tasks`: opens on the active deals, with an Active / Closed switch (Closed: completed, cancelled, a lead lost after its win); figures that open their step (none that is zero), search, payment and owner filters, step pills with counts (the step's own `payment_pending` figure), rows in the leads list's style (avatar, contact links, state, amount with what is still to pay, payment, the step as one compact menu over a slim bar, Next step with Add a task, a row menu: open, add a task, next step done, move on, mark completed, paid in full, open the contact, open it again, cancel), columns, Excel or CSV; a deal opens the lead's panel on its Deal tab (figures, steps, payment, the deal's tasks with Add a task, cancel or complete, open again); Add a deal by hand or From a message (the lead form in its deal mode: the lead, then the server's own `/won`) |
| Contacts | `/crm/contacts` (`?tab=companies|duplicates`), a contact `?contact=<id>` / a company `?company=<id>` in its panel on any page, `/crm/contacts/:id` | `guests*`, `corporate-accounts`, `custom-fields`: people with filters (company `co`, created dates on the venue's days, has email / phone, type, nationality, VIP, owner and the round 2 ones), saved views, bulk changes, Excel or CSV (`guests/export`); a contact (tabs Overview edited in place, Leads, Activity, Emails, Fields; tags in place; New lead over the contact `?create=lead&guest=`; merge a look-alike; delete); a company (Overview with the full admin's fields, the hotel-only rate fields for hotels; People, Leads, Fields); the organisation's custom fields on contacts and companies; duplicates and merge |
| Tasks | `/crm/tasks` | `tasks*`: mine / everyone; type; All open (by day), Overdue, Today, Upcoming, Done (by the day done) on the venue's days, opening where the work is when no tab is named (`openingTab`); a task opens in its form; add (`?create=task`), edit (with the organisation's task custom fields), complete, reopen, delete |
| AI assistant | `/crm/assistant` (`?tab=behaviour|knowledge|teach|try|popups`, `?part=`) | `chatbot-config/*` (with the model: `model`, `probe-model`; a model outside the plan is marked and cannot be picked), `chatbot-onboarding`, `knowledge/*`, `popup-rules`, `crm/bot-gaps`; long forms in parts (a left list on a wide screen, tabs on a phone) with one save bar |
| Chat widget | `/crm/widget` (`?tab=look|behaviour|install`, `?part=`) | `widget-config*`: the look in six parts with the preview kept in view, behaviour in four, the embed code |
| Insights | `/crm/insights` (`?tab=chat|pipeline|deals|reports`, `?days=7|30|90`, `?months=3|6|12`) | `chatbot/analytics` (with intent, weekday and length), `inquiries/*`, `pipelines`, `deals/analytics` (revenue and new deals by day, steps, payments, cycle time, stuck deals, best customers), `crm/reports/*` (funnel, forecast, lost reasons, sources, owners, companies; the tab only with the Analytics right) |
| Settings | `/crm/settings` (`?tab=canned|pipelines|forms|fields|templates|business|account`, `?template=<id>|new`; Business & email in parts, `?tab=business&part=profile|email|lessons|mailbox`, see "Round 6") | `chat-inbox-canned`, `pipelines`, `pipeline-stages`, `inquiry-lost-reasons*`, `lead-forms`, `custom-fields` (and `presets`, `apply-preset`), `email-templates*` (the editor: blocks or HTML, merge tags at the cursor, the server's preview; changes a manager's, `staff.can.manage_templates`); Team and Plan & products |
| Integrations | `/crm/integrations` (`?tab=leads|email|ai|channels`) | `crm/intake-tokens`, `crm/mail-settings`, `crm/ai-usage`, `integrations/messenger*`: lead-intake tokens and the guide; the sender name and reply-to; AI usage against the allowance; Messenger pages (connect, check, reconnect, test, disconnect). Staff see Email only (`staff.can.manage_integrations`) |

Left out on purpose (round 5 re-checked each against the full admin): chatbot fine-tuning (Training: no code reads the
model it makes), the voice agent (the widget's realtime session has no plan gate, allowance check or spend record yet —
an owner's decision first), the staff AI copilot (`crm-ai/chat`, behind `feature:admin_ai`, which no CRM package has —
a pricing decision), AI capture of a member, a company or a contact (`crm-ai/capture-member`, `-corporate`, `-guest`),
a contact's room reservations, bulk tagging (no endpoint), the field-layout manager (the CRM reads only the list and deal
columns, which it already switches; ordering exists in neither admin), the Leads property filter and the hotel-only
rate / room type / MICE fields on leads (Deals still shows a room type or an event a lead has), the stage groups (they
read hotel status names), Focus mode, the Planner's team buckets (`planner/*`; Leads has its own Team view), WhatsApp
as an inbox channel (no webhook or sending path exists), and the full admin's reviews, brands editor and global search
(product `admin`).

## New in HexaTech CRM (beyond the full admin)

- **Today**: one page of what needs a person — chats waiting, follow-ups due, your tasks, new leads, the open
  pipeline's value, and how the website chat went this week (share closed by the AI, leads from chat).
- **Get started**: six steps, each ticked by the data, each linking to where it is done.
- **Draft a reply with AI** in the inbox: written as the venue's assistant is set up (name, tone, length, rules), from
  the venue's knowledge (read without counting a use), never sent by itself; an optional instruction ("shorter",
  "offer Friday"). Refusals in our words: `ai_budget_used_up`, `model_not_allowed`, `nothing_to_answer`, `ai_failed`
  (the provider's text goes to the log only), 402 `feature_locked` without the plan's chatbot. Spend is recorded as
  feature `crm_draft` in `ai_usage_logs`.
- **Teach the assistant**: the answers a person rated wrong in the inbox and nobody corrected yet, with the visitor's
  question; a manager writes the right answer, saved through the inbox's own feedback endpoint
  (`chat-inbox/messages/{id}/feedback`, `apply_to_training`), the one writer of the "AI Corrections" knowledge. An answer
  leaves the list once any person's feedback on it was applied to training. A staff member's correction is not taught:
  the server keeps it as a suggestion (`suggested_answer`, `suggested_by`) for the manager's form (2026-11-08).
- **The AI allowance in view**: from 80 % of the month's allowance the frame says so; at 100 % it says the assistant
  hands every chat to the team and drafts stop.

## Round 2: the frame and the pages (2026-11-07)

- **Dark first**: a device that never chose starts Dark (`crm/lib/look.ts` passes `start` to the shared look engine);
  the palette is `CRM_SURFACES`, pinned by `crm/theme/crmContrast.test.ts`. Light stays one press away.
- **Grouped side panel** (`crm/shell/nav.ts`): Today; Conversations (Inbox, Visitors); Sales (Leads, Deals, Contacts,
  Tasks); Reports (Insights); Set up (AI assistant, Chat widget, Settings).
- **One page shape**: a header with the page's one main action, figure tiles (`StatTile`), then `SectionNav` cards
  for the page's main sections (kept in `?tab=`), a `Toolbar` with `FilterChip`s for a list, content in `Card`s with
  a description; `Tabs` pills only filter inside a list. Wide lists are tables with a header row and become cards on a
  phone; every page was checked at 1440, 390 and 360 px, Dark and Light.
- **Decisions in pure functions with tests** (`*Logic.ts`, `listLogic.ts`, `board.ts`, `dealLogic.ts`, `taskLogic.ts`,
  `insightsMath.ts`), because the frontend tests render to a string.

## Round 5: open, don't leave (2026-11-12)

The owner: "improve design, layout, interactions, user journey … implement all features which we have in our main
platform … minimize copy, more icons, nice flow, opening tabs, slides or popups … modern and effective".

- **Records in panels.** A lead, a contact or a company opens over the page it was chosen on, from any list, the board,
  Today, the inbox or Find (`?lead=`, `?contact=`, `?company=`, its tab `?rtab=`; rules `crm/lib/records.ts`, hook
  `useRecords`, host `RecordHost`). Back closes it; `[` and `]` step through the list the page registered
  (`useRecordList`). The panel and the record's own page draw one frame (`ui/RecordPanel`: header, actions, tabs).
- **New, on every page.** The header's New menu and the key N open a lead, a deal, a task, a contact, a company or a
  lead from a message in a panel over the page (`?create=lead|deal|capture|deal_capture|contact|company|task`, with
  `&guest=<id>` for a contact's lead; `CreateHost`, `shell/QuickCreate`); what was made opens in its panel.
- **Less copy, more icons.** A page's header is one row (its icon, the title, an (i) holding its sentence); a card's
  description is an (i) (`hint` keeps a short fact); figures are compact (`StatTile`, none that is zero first); a
  page's sections are one strip of icon tabs (`SectionNav`); icon-only actions are `IconButton` with a tooltip; long
  set-up forms are parts with a left list or tabs (`settings/formKit.tsx`). Visible words per page roughly halved (the
  tour's counts: Today 506 → 193, Deals 211 → 100, a lead 361 → 123, the widget's behaviour 688 → 45).
- **Alerts on every page** (`crm/alerts`): a chat starting to wait or a new hot lead gives a toast with Open, "(n)"
  before the tab's title and a dot on the favicon, and a desktop alert when switched on in the inbox's header. It reads
  `chat-inbox/stats` (and `engagement/kpis`) every 15 s while the tab is visible; nothing on first load.
- **Find** searches contacts, leads, companies and website chats.
- **From the main platform** (see the areas above): the email-template editor, custom-field presets and the AI model
  choice; the organisation's custom fields on contacts, companies and tasks; the full admin's contact filters and
  company fields; Excel exports; the Engagement hub's priority and intents in the inbox and Visitors; Deals analytics;
  the chat by intent, weekday and length; the sales reports; the team's activity; lead-intake tokens, the sender name
  and reply-to, AI usage and Messenger on the new Integrations page.
- **Shared with the full admin (changed for both):** the sales reports are one service (`Crm\SalesReports`; portable
  SQL, `SUM(CASE …)` instead of `FILTER`; `reporting/company-ltv` answers a fixed set of fields, empty sums last); a
  template's preview without a member renders with the member's tags empty (was a 404); a template sent from a lead or
  a contact carries the venue's name and reply-to (`MailIdentityService`; before, the platform's noreply address); a
  switch to a model outside the plan is refused (403 `model_not_allowed`; a model already saved stays savable);
  `guests` filters on the venue's days, "has email / phone" ignore empty values, `guest_type` is a facet, the company
  filter is portable; saving a contact or a company keeps the stored values of fields switched off
  (`CustomFieldService::keepUnlisted()`); AccessMap `admin/integrations` became `admin/integrations/messenger`
  (product `chat`, a manager's) — Messenger's routes were the only ones under it.
- **Fixed along the way:** the leads CSV was always empty (it called the JSON list); "Not assigned" on the board and
  the Team view sent an owner named `_nobody` (now `unassigned=1`).

## Rules the code keeps (and the tests that keep them)

- **One product of its own.** CRM's billing product is `crm_chat`; the full suite's `crm`/`chat` never make a module
  customer (`tests/Feature/AdminAccess/CrmModuleAccessTest.php`, `tests/Unit/Support/PlanModulesTest.php`).
- **The gate.** Every `admin/crm/*` route carries `workspace:crm` (`tests/Feature/CrmWorkspace/GateTest.php`).
- **Reads write nothing**; the draft writes only its spend (`DraftReplyTest`: no message, no knowledge use count).
- **The AI allowance stops before the provider is asked** (`DraftReplyTest`), as the widget does.
- **Another organisation's chats, leads, answers and tasks never show** (`TodayTest`, `BotGapsTest`, `DraftReplyTest`).
- **Days are the venue's** (`TodayTest`: a lead due today in Riga; a task due at 23:30 Riga is today's).
- **Frontend**: only `a-*` and `crm-*` classes, only the listed areas, nothing from another workspace
  (`crm/tokens.test.ts`); every word in five languages, one file per area (`crm/i18n/crmLocales.test.ts`).

## Server issues found while building it

Fixed in the first release: the full admin's Chat inbox "Transfer to agent" sent `agent_id` where the server takes
`user_id`, so every transfer answered 422 (`ChatInbox.tsx`).

Fixed on 2026-11-08 (each in the shared controller or service, so the full admin has the fix too; tests in
`tests/Feature/CrmWorkspace/`):

- **Teaching the assistant is a manager's.** `chat-inbox/messages/{id}/feedback`: a manager's (or platform admin's,
  `CrmAccess::isManager`) `apply_to_training` + `corrected_answer` teaches the "AI Corrections" knowledge; a staff
  member's is kept on their feedback row (`chat_message_feedback.suggested_answer`, migration
  `2026_11_08_100000`) and answered `applied_to_training: false, suggested: true`; a resend without `comment` keeps the
  comment. `bot-gaps` items carry `rated_by_id`, `suggested_answer`, `suggested_by` (`TeachTheAssistantTest`,
  `BotGapsTest`).
- **The public widget key can be rotated**: `POST widget-config/rotate-widget-key` (manager, `admin/widget-config`)
  gives the config a new uuid `widget_key`, forgets the old key's cached config and answers the config as
  `GET widget-config` does; `regenerate-key` (the private `api_key`) is unchanged (`WidgetKeyRotationTest`).
- **The AI helpers keep the allowance**: `chatbot-config/test-chat`, `suggest-keywords` and `knowledge/extract-faqs`
  answer 403 `ai_budget_used_up` before the provider is asked, record their spend (`chatbot_test`,
  `knowledge_keywords`, `knowledge_faqs`) and say a provider failure as 502 `ai_failed`, its text in the log only
  (`App\Exceptions\AiHelperRefused`; `ChatbotHelpersTest`).
- **Knowledge documents take no `.doc`** (no extractor): PDF, DOCX and TXT remain (`ChatbotHelpersTest`).
- **Task times are instants**: `TaskController` converts a `due_at` with an offset to UTC (one without keeps its
  digits); a lead's `next_task_due` is the venue's day of its next task, and `tasks?status=due_today` the venue's day.
  The full admin's task drawer (`TaskDrawer.tsx`) now sends the person's local date and time as an ISO instant
  (`TaskDueInstantTest`).
- **Leads**: `inquiries` sorts only by real columns (`total_value` and `ai_win_probability` added, the three missing
  ones gone); bulk `set_status` / `mark_won` / `mark_lost` move `pipeline_stage_id` too (one rule,
  `InquiryController::stageForStatus`, which `update`, `markWon` and `markLost` use); `POST inquiries` puts a new lead
  in the default pipeline at its status's stage, else the first open stage; the `task_due` filters, `kpis` and `today`
  use the venue's day (`LeadsAndDealsTest`).
- **Deals**: `deals/kpis` `total` counts deals only (`LeadsAndDealsTest`).
- **Guest tags**: a name is unique within the organisation (validation and the index: migration `2026_11_08_100100`
  replaces `guest_tags_name_unique` with `guest_tags_org_name_unique` on PostgreSQL), and `tag_ids.*` must be this
  organisation's (`ContactsTest`).
- **Contacts**: `PUT guests/{id}` clears a field sent as JSON `null` (columns that may be empty only; not `member_id`
  or `custom_data`), an empty string is still ignored; `guests` sorts by `full_name`, `last_activity_at`,
  `total_revenue` (and reads `stays_count` / `last_check_in` as `total_stays` / `last_stay_date`); `delete-impact`
  says the truth from the foreign keys — leads, reservations and timeline go with the contact (and the leads' tasks),
  the leads' chats stay unlinked, the member stays, a venue booking blocks the delete (`blocked`) (`ContactsTest`).
- **Chatbot analytics** count days, hours and weekdays on the venue's clock (`AT TIME ZONE`, `VenueClock::zone`);
  PostgreSQL SQL, so `ChatbotAnalyticsTest` runs there only (skipped on SQLite).
- **The inbox's figures match its list**: `chat-inbox/stats` counts only the chats `chat-inbox` lists by default
  (`ChatConversation::shownInInbox`, which CRM Today's chat figures use too); `resolved_today` is the venue's day
  (`ChatInboxTest`, `TodayTest`).
- **Transcripts** sign each team message with its own sender (`sender_user_id`) (`ChatInboxTest`).
- **Codes**: `chat-inbox/transcribe` 503 is `transcription_unavailable`; a failed brief carries `code: 'ai_failed'`
  beside its `error` sentence; guest-merge refusals carry `error` (`not_found`, `same_guest`,
  `different_organizations`, `different_members`, `merge_failed`) (`ChatInboxTest`, `ContactsTest`).
- The full admin's Corporate page read its paging from `data.meta`; it now reads the paginator's own `current_page`,
  `last_page`, `total` (`Corporate.tsx`).

- **Another organisation's ids are refused** wherever the CRM links records (`OwnRows::rule`): a lead's contact,
  company and property; a task's lead, contact and company; a contact's member; the lost reason on a lost lead; bulk
  and merge contact ids; an email template's member; a lead form's default property (`ForeignIdsTest`).
- The full admin's chatbot test page and inbox dictation toast the server's sentence (`message`), not its code.
- Deals' "overdue" is by the venue's day (`LeadsAndDealsTest`).
- **A thread shows the reader's own rating** of each AI answer (`chat-inbox/{id}`), else the newest anyone gave; before,
  whichever feedback row came last, so a person could see a colleague's rating as theirs (`ChatInboxTest`).
- **The AI capture keeps the allowance**: `crm-ai/capture-lead`, `-guest`, `-corporate`, `-member` answer 403
  `ai_budget_used_up` before the provider is asked (`ChatbotHelpersTest`). Since 2026-11-08 (owner: "add ai capture in
  leads and deals for any staff member") they are every staff member's wherever the CRM workspace is on, or the plan
  has `admin_ai` (`RequireAiCapture`, route middleware `ai.capture`); the rest of `crm-ai/*` (the staff copilot's chat
  and voice) keeps `feature:admin_ai`. The bootstrap's `features.ai_capture` is the middleware's own answer
  (`AiCaptureTest`, `BootstrapTest`).
- **The leads' created-date filters are the venue's days**: `inquiries?date_from=&date_to=` and the export, from the
  day's start to the next day's start in `VenueClock::zone` (before, UTC days, `date_to` ending 23:59:59); Insights'
  new-leads windows follow (`LeadsAndDealsTest`, `insightsMath.test.ts`).
- **A template sent to someone who is no member carries no member's details**: `email-templates/{id}/send` without
  `member_id` filled the member tags from the first active member it found, so a lead received another person's name,
  email, card number, points and referral code; it now leaves them empty (`EmailTemplate::renderWithoutMember`,
  `SendTemplateTest`). The CRM also refuses a template with member tags for a contact who is no member and names them.
- **Leads without a value or AI score sort last** in either direction, on PostgreSQL and SQLite (`LeadsAndDealsTest`).

Round 4 (2026-11-09; the owner, with a screenshot of the full admin's New task drawer: "improve design, logic and make
it easier to use, more structurized well organized… grids types and tasks… an option to select from which organization
we working and see data"; answered: one form for the CRM and the main app, and the brands inside the organisation):

- **One task form, in four steps**, for HexaTech CRM (`crm/tasks/TaskForm.tsx`) and the full admin's drawer
  (`components/TaskDrawer.tsx`), on one set of rules (`src/lib/taskForm.ts`, icons `src/lib/taskTypeIcons.ts`): What (the
  type grid in four groups — get in touch, meet, close the sale, other —; the title the type suggests, with the lead's
  name in the CRM; priority), When (quick days or the calendar, then a start time by part of the day or any other time,
  then how long, then how often — each on once the one before is set), Who and the lead, Notes; a summary in the footer.
  The CRM's times are the venue's clock, the full admin's the person's, as before (`TaskFormTest`-style render tests:
  `crm/tasks/TaskForm.test.tsx`, `components/TaskDrawer.test.tsx`; the rules: `lib/taskForm.test.ts`).
- **Priority, length and repeat are saved**: `tasks.priority`, `tasks.duration_minutes` (migration
  `2026_11_09_140000`) and `recurring_rule` {freq}, accepted by `TaskController` (a repeat needs a day). The full
  admin's drawer had sent all three inside `custom_data`, which keeps only an organisation's own custom fields
  (`CustomFieldService::validate`), so none was ever stored, and "Repeat" was never built. **Completing a repeating task
  adds the next one** on the venue's clock, one step on and ahead of now, once (`TaskController::nextOccurrence`,
  `TaskPlanTest`). Task rows in both show the end time, high priority and the repeat.
- **The full admin's drawer words exist in all five languages** (most had been English everywhere); the locale sweep
  (`i18n/localeCompleteness.test.ts`) now checks `taskDrawer.*` and `tasks.types.*`.
- **A brand switcher** in the CRM's header, where the organisation's name stood, shown with more than one brand: All
  brands, or one. The bootstrap lists the brands a person may work in (`App\Services\Crm\CrmBrands`, mirroring
  `BrandMiddleware`: a staff member assigned to brands sees only those and is not offered All brands) and the brand the
  request was scoped to (`brand_id`); the choice is kept per device and sent as `brand_id` on every call; a choice that
  is not the person's falls back to what the server allows (`BrandSwitchTest`, `crm/lib/brand.test.ts`).

Round 3 (2026-11-08, the owner: "Do as you suggest"), each with a test:

- **Bulk won closes each lead as `/won` does** (`InquiryController::closeAsWon`): the won stage, "Confirmed", the
  "Marked Won" line on the timeline, and a hotel's draft reservation for a lead with a property and dates; before, the
  bulk action left out the line and the reservation (`LeadsAndDealsTest`).
- **"Not assigned"**: `inquiries?unassigned=1` (and the export) lists the leads nobody owns; the Leads owner filter
  offers it (`LeadsAndDealsTest`, `leadLogic.test.ts`).
- **The Deals "Awaiting payment" pill counts its own step**: `deals/kpis` adds `payment_pending` (the step), beside
  `awaiting_payment` (deals not paid in full, unchanged); the CRM's pill and the full admin's use it
  (`LeadsAndDealsTest`, `dealLogic.test.ts`).
- **A failed capture answers our sentence**: `crm-ai/capture-*` and `extractionFailure` log the provider's text and
  answer `CrmAiController::CAPTURE_FAILED` or the extraction's own sentence (`AiCaptureTest`).
- **Every id a staff request names is this organisation's**: the last bare `exists:<table>,id` rules (members, tiers,
  benefits, segments, points lines, properties, services, masters, extras, review forms, guests, enquiries, companies,
  venues, knowledge categories, email templates) are `OwnRows::rule()`, tiers and benefits with `whereNull('deleted_at')`;
  the merge, a member's tier change and a campaign's recipients have no `exists` rule, because each reads the id again
  under the tenant scope and keeps its own refusal (404, `bad_tier`, `bad_recipients`). `OwnIdsTest` refuses a bare rule
  anywhere under `app/Http`.
- **The widget's cached config is shared**: `widget:config:<key>` lives in `SharedCache` (the database in production),
  so a save or a key rotation forgets it for every container at once, not only the one that took the save
  (`WidgetKeyRotationTest`).

Decided by the owner (2026-11-08):

- Any staff member may write any `crm-settings` key ("Yes it is ok, any can change"); AccessMap `admin/crm-settings`
  stays staff / staff.

Still open:

- Tasks the full admin saved before 2026-11-08 hold local digits stored as UTC and keep showing shifted by the
  offset; nothing in a row says which ones they are, so no migration can tell them from correct ones. Staff correct
  them by hand when they meet one.

## Known limits

- Round 5: alerts pause while the tab is hidden (they catch up when it is shown again); the hot-lead figure counts
  every visitor marked as a lead. `deals/analytics` still counts UTC days, and its cycle time is PostgreSQL SQL.
  Changing the sender name or reply-to is an owner's (the full admin's `SettingRegistry::ownerOnly`). The full
  admin's own API tokens still carry every ability (`*`); Messenger's `list-pages` hands page tokens to the browser
  (the full admin's design). A company has no page of its own (its panel only).
- After a widget key rotation the website's own snippet must be replaced (that is the point). Landing pages on our
  domain read the key per request (browsers may hold a page for `landing.cache_ttl`); every chat request looks the key
  up in the database and is refused at once.
- The knowledge search the draft uses (`KnowledgeService::searchRelevantItems`) is PostgreSQL SQL (`ILIKE`), as the
  widget's is; the SQLite test stands in for it, `scripts/test-pg.sh` runs the real one.
- Chatbot analytics (`ChatbotAnalyticsController`) is PostgreSQL SQL too (production's database); its test
  (`ChatbotAnalyticsTest`) runs under `scripts/test-pg.sh` only.
- Multi-brand organisations: in "All brands" the chatbot's behaviour and the widget's look are the default brand's, as
  in the full admin without a brand chosen; choose the brand in the switcher to set up another brand's assistant and
  widget. A record added while one brand is chosen is that brand's (the models' `BelongsToBrand`).
- A contact with two or more leads (an enquiry and the order the builder recorded for it, or two orders) shows no
  reply badge and no latest message on any of them, and is missing from "needs a reply", unless emails were logged in
  the CRM under one of them: the badges, the team's threads and the value read from a message show a thread only on
  the lead whose logged emails name its subject (`LeadProjectSubjects::forGuests`). The lead's own Messages tab lists
  the whole mailbox all the same, and since 2026-12-07 the lead assistant reads it too (`heldBackFrom`). Which lead a
  customer's unrecorded message should mark, and whether it may be counted on two, is not decided.
- A first email the team answered by writing a new one (not by replying) keeps **Needs reply** on the lead: the badge
  is the sync's mark on the last message of each thread as the mail bridge keys them, and that thread's last message
  is the customer's for good. The lead assistant reads past it once the customer has written back in our email
  (`CustomerCorrespondence::answeredElsewhere()`); the badge would need the bridge to say which thread answers which.
  Replying to the customer's own email, or logging the answer on the lead, avoids it.
- An out-of-office notice keeps **Needs reply** on its lead for the same reason: the sync has the notice's thread
  with the customer's word last. The lead assistant reads a notice as nobody's message (`CrmMail::automatic()`, by
  the heading at the start of its subject); the lists do not. A responder that answers under a plain "Re:" is not
  told from a person anywhere.
- A message nobody answered keeps **Needs reply** on its lead for good, also once the customer has come back after a
  silence of a month or more with something new that we answered: the lead assistant then answers within the new
  exchange (`CustomerCorrespondence::LEFT_BEHIND_DAYS`), the lists still count the old thread. A customer who comes
  back after such a silence to chase the old question in a new email is answered from that email and our reply to it.
- A subject a company's mail gateway tags ("[EXTERNAL]") is read as written, so the customer's replies to an email we
  began stand in a thread of their own: our first email is then "another thread" for what we quoted, and such a
  customer's first enquiry, answered by a new email of ours, is not passed over by `answeredElsewhere()`. One of the
  fifty mailboxes on file has the tag; reading it away made that one worse (the final check's third holdout).
- The language of a draft (`email_language`) is the writer's own word for it, usually a code ("lv") and once a name
  ("Latvian"): the server's own sentences (a fallback body or subject) are then written in English.
- Document passages (`KnowledgeService::excerpts()`, `SalesQuestionSearch`) are cut every 1,100 characters with 300 of
  the next: a figure at a passage's edge can be split. FDS Cards holds one document, kept as reference only, so no
  price is taken from it; a brand that prices from a document would need the passages cut at a line or a sentence.

## Lead-form automatic replies (16 November 2026)

Optional, off by default and enabled per form through the manager-only full-admin API. See
[lead-form automatic replies](lead-form-auto-replies.md) for configuration, expiry, explicit catch-up and delivery
states. The CRM workspace and full-admin form editor keep their existing UI. Consent, tenant/brand-owned templates,
durable deduplication, shared hourly budgets and permanent marketing opt-out are enforced by the server.

## WhatsApp history and AI Discovery

**Lead reply badges.** FDS Cards lead email is captured from the connected Zoho mailbox in the background.
WhatsApp receives messages through the connected business number. The lead list, pipeline and record show
**Needs reply** when the latest message in a matched conversation came from the customer. **Awaiting customer**
means the team's message is the latest in every matched thread for that channel. Select a badge in the lead header
to open the channel. Email history marks the latest message of each thread. Opening a draft leaves the badge in place.

The scheduler runs `crm:sync-lead-correspondence` every minute and checks up to 12 due contacts per run. A full pass
depends on the number of contacts and provider availability. Each contact's Zoho cursor resumes older pages in the
background. The CRM keeps reply metadata and hashed contact identifiers. Message content stays in the existing channel
history. Zoho's Sent folder or a successful delivery recorded by Zoho confirms outgoing email, including a reply moved to a project folder. A shared contact
needs an exclusive, logged project subject to put an email badge on an opportunity. WhatsApp uses the exact international
number on the record and the business number. Staff can review uncertain matches in Contacts DB.

**Refresh.** Use the header beside search to reload the current lists. On Leads and Deals the button also checks
the newest email headers and WhatsApp activity for up to 25 visible customers, once per brand and customer.
Use Refresh in an open lead or deal to check just that customer and reload the open history. This does not page
back through older mail or interrupt an active capture. If a provider is busy, the scheduler continues its normal checks.

**FDS Cards WhatsApp.** Open **Leads → WhatsApp** to search with an international number beginning with + or 00.
The same search is available on the WhatsApp tab of a lead or contact. Searching reads the captured conversation
without changing matches or saving a contact. **Review new lead** opens the normal form with the number and source
filled in. Choose an existing customer if appropriate. Nothing is created until the form is submitted.

For an existing record, **Messages → WhatsApp** reads both directions automatically by saved phone or mobile.
A CRM feed import or a Contacts DB link is no longer needed. Each request is authorized by the CRM for its own
guest and numbers through the private feed callback. Shared numbers, conflicting links and exclusions stay protected.
In **Integrations → Channels** the WhatsApp card reports the captured count and last event. Complete Meta Embedded
Signup in Contacts DB for the business number. History includes inbound messages, business-app echoes and imports
that the connection has received. Open original media in WhatsApp. Personal accounts and unsynced chats are unavailable.

Use **Review matches** in **Integrations → Channels** to open the Contacts DB queue directly. Search by the full
number or its last four digits. Only conversations containing captured messages count toward the review total.

**Customer website and country.** Contacts, leads and deals share the same editable customer details. A customer’s
own website in a message or signature takes precedence over a site inferred from their business email. Personal
mailboxes supply no website. A country-specific domain or a valid international phone number can fill Country.
Conflicting signals leave it blank. A later change of email or phone updates inferred values. Staff edits take
precedence. Existing contacts receive the same suggestions, with previously reviewed websites preserved.

**AI Discovery.** Open a lead or contact and select **AI Discovery**. The official website is prefilled from the
contact. Review the site or enter the company name, then press
**Research with AI**. Discovery queues a public-company search, then returns field-level sources, possible follow-up
services and questions to confirm. Staff choose which suggestions to use and save their edits to the shared contact
profile. **Proposal** reads the saved business profile together with the lead request. **Export profile** downloads
`customer_business_profile.v1` JSON for the customer portal handoff. The export contains saved business facts and
their sources. Proposal planning notes stay in the CRM.

The matching lead and contact routes share `BusinessProfile` and `guest_business_profiles`. Profile versions protect
concurrent edits. CRM discovery uses the `ai` worker queue and records its searches and model usage under `crm_discovery`.
Only the public company name, website and CRM language are sent for discovery.

## Lead AI assistant and our business

Open **AI tools** beside **Overview** on any lead or deal. Choose **Reply**, **Proposal** or **Follow-up**. **More tools** opens the AI brief and the sales and marketing strategies. The brief and proposal shortcuts also open their corresponding tools. Expand **Focus (optional)** to give the writer a specific instruction before generating.
The brief also refreshes the lead's intent, win estimate, going-cold risk and suggested next action.

Save a reviewed sales or marketing strategy with **Save strategy for drafts**. Both saved plans can inform later
proposal and response drafts. A new AI strategy leaves the reviewed plan in place until staff edit and save it.
Review the subject, message and verification notes before using an email draft. **Open in Activity** fills the
lead's activity form, and **Open in email** starts a compose window in the user's email client. Open the original
email from **Emails** to reply in its thread.

In **Settings → Business & email → Business profile**, managers can add the brand's offers, unique selling proposition, audiences, markets,
proof, terms, voice and guidance. A brand with Content Planner uses its existing profile, active audience and
voice information, and saved text snippets. The CRM values take precedence field by field. Clear a CRM value to
use the Planner's value again. The brand record supplies its name, website and description where both profiles have a blank.
The brand picker in setup opens each available brand separately. From **All brands**,
setup opens the default available brand or the brand of the lead that linked to it. A lead always uses its own brand.

The assistant takes recent lead activities, linked chat, the reviewed customer profile, and the current business
profile. FDS leads also use matched email and WhatsApp history when available. The result shows its coverage.
Generation sends a bounded context to OpenAI Responses, with storage disabled and without web tools. Jobs run
on the `ai` queue, using the organisation's AI allowance under `crm_sales_assistant`. The assistant stores the
latest generated result for each mode and the staff-reviewed strategies on the lead. It drafts emails for staff
review.

### Customer email drafts

Response email opens first in AI tools. A new draft uses the latest matched correspondence, current company knowledge and any saved strategy. A strategy is optional. The email appears above up to three actionable AI recommendations. The writer receives active knowledge answers, builder entries and document passages relevant to the request. Reviewed customer profile fields count saved Discovery fields. The ordinary contact details and the customer's messages also reach the writer. Chatbot conversation text supplies history only. A manager's saved knowledge answer or indexed company document can supply policy.

The assistant warns when newer matched correspondence has arrived since an email draft. The warning also covers earlier saved drafts from before per-channel timestamps were recorded. Checking for changes reads local correspondence metadata and never generates another email. Open the synced email link in Activity to read the originals. Logged activities keep their own timeline rows.

When a customer mentions supplied artwork, a missing file in CRM calls for checking the original mailbox. The writer resolves contradictions between its own recommendations and the email before returning it. On a complex enquiry the existing reviewer sees those recommendations. An open operational detail can stay in the staff notes. A substantive unsupported promise or price still needs correction or a hold. Optional suggestions alone use no rewrite. Generating a fresh email with unsaved edits asks whether to replace them.

Verified inbound email with explicit field labels can fill blank Product, Quantity, Deadline and Type of enquiry fields. The first three need an active matching field definition. Product choices must match configured options, quantities must be whole numbers and dates must be unambiguous ISO calendar dates. Conflicting entries stay blank. This happens on matched background email capture or when staff log an incoming email. Draft generation only reads the lead.

Under **AI assistant**, choose **Response email** to answer the buyer, **Proposal email** to make an offer or **Follow-up** to check whether to contact them again. The full admin’s **Draft proposal** uses the same writer. Emails use GPT-6.2 Sol with high reasoning at priority service. Sales and marketing strategies use GPT-6.2 Astra. Staff can draft an email immediately from the lead.

The writer reads the current customer message, relevant email and WhatsApp history, reviewed account facts and active brand knowledge. The CRM removes duplicate email copies and separates quoted earlier correspondence from the current message. An earlier team answer quoted back by the customer can establish what was discussed. Labelled credentials and token-bearing links are masked before the provider request.

For ordinary enquiries, retrieval ranks exact model references and searches active brand answers and indexed documents. For multi-part enquiries it searches individual topics locally, in one pass over the selected brand’s library to count term frequencies and a second to rank passages. Reseller searches can include public prices when the buyer explicitly asks about retail pricing. The saved result retains the source titles, matching identifiers and search scores for diagnosis.

**Focus** and **Comment for AI** accept opportunity-specific guidance. An authorised sales manager can supply prices, materials, facilities, production dates or delivery estimates. The writer can use those facts immediately. A binding agreement or policy takes precedence over a conflicting instruction. Guidance stays with the relevant draft and its revisions. Changing global company policy is a separate edit in **Settings → Business & email**.

A reply or proposal takes one short request that plans the knowledge search and one that writes the email; a follow-up takes the writing request alone. The writer answers confirmed points, offers relevant alternatives for the buyer to approve and keeps outstanding checks in up to three optional staff notes. An urgent reply leads with deadline feasibility and groups the practical options and next decision. A reply is as long as the questions need: one to three sentences for one question, about 100–150 words for a multi-part enquiry, 70–150 for proposals and 40–100 for follow-ups. The company's own email instructions override these lengths. The email ends before the signature.

The server checks explicit prices, commercial percentages and current quote terms. A concrete problem can receive one targeted correction. If that correction fails, the server removes the affected wording and returns the safe remainder. If it has no useful text left, it returns a short confirmation that the seller will check the details. Initial provider failures appear as technical errors and leave a previous draft available. Application logs record the failed stage, category and HTTP status without correspondence or provider response bodies.

Staff can edit the subject and body or enter a comment and choose **Revise this draft**. **Generate a fresh draft** starts again with the current lead and comment. Both actions reread current project data and brand knowledge. Only the customer-facing subject and body move into the composer. Sending remains a separate staff action.
For a response, the latest matched incoming email normally supplies the subject and request. Later corrections
in WhatsApp or chat can change the answer. Without a matched incoming email, the writer uses the newest incoming
WhatsApp text, visitor chat or recorded inbound activity, then the lead request. The writer looks for the customer's
greeting, vocabulary and level of detail in their own messages. With little evidence, it uses a neutral business tone.

The saved draft records which material the writer received and whether correspondence was available. The FDS
integration checks up to 100 captured email headers and selects up to 16 bodies: the incoming message, then up to
eight of our own messages in its thread (the quotation is among them), then the newest mail, the thread's start and
earlier customer wording. WhatsApp supplies up to 75 recent matched messages. Removed messages and
media without text or a caption are skipped. Other brands can use their own logged emails and linked chat.
Earlier logged email is restricted to the same contact and brand. When a contact has several opportunities, a unique
subject logged on this opportunity can link a captured email thread. Contact-only WhatsApp and unassigned visitor
chats are excluded from the current request. The lead’s own activities and linked conversations remain available.

**Follow-up** considers the customer's decision date, who owes the next action, previous outreach and task outcomes.
The result can recommend waiting, completing an internal action or stopping contact. A held result has no email body.
A lost opportunity or a recorded marketing refusal stops a sales follow-up. An address on the applicable suppression
list stops all three email modes. Staff can review the proposed email and its actionable recommendations.

**Draft anyway.** When Reply or Follow-up recommends **Wait before emailing**, use **Draft anyway** to prepare
an editable email for later review. Add an optional instruction under **Focus** first. The original timing advice
stays above the editor when revising the email. It is separate from the subject and body. **Recheck timing**
asks for a fresh assessment instead. Neither action sends or schedules an email or resets the reminder clock.
This option applies only to timing advice. It is unavailable for contact restrictions, declines, changed quotes
or an internal action. The queued writer checks the contact and terms again and can still stop on a refusal.

A manager opens **Approved quote for this opportunity** and selects a quantity, total price and currency. Quantity and total also accept a custom value. The total dropdown offers recorded amounts from this opportunity in the selected currency. A new approval covers the stated batch. The writer can use its exact per-unit equivalent where one exists. Earlier itemised quotes still carry their approved terms and inclusive expiry date in the organisation’s time zone. Changing an approved quote holds an existing draft for regeneration.
The lead's recorded commercial fields, intake reference, custom fields, task outcomes, file metadata and linked reservations in workspaces with booking access can also inform
a reply. This workflow reads existing CRM records. A file listing identifies received materials. Its contents and any
live amounts in an external invoicing or order system require separate verification.

After editing an email, a manager can select **Save reviewed wording**. The CRM keeps the original and reviewed text
for the most recently reviewed email of each type on this lead and uses it as a writing example in future drafts
for the same contact and opportunity. Update approved terms in the quote or **Settings → Business & email** when a
correction changes a fact. Copying, opening an email or composing an activity leaves delivery with the staff member.

### How an email is planned and written (2026-12-01)

Owner 2026-12-01: "emails not quite good enough, it is more broad than what we needed … using our company style, best
email practice, achieve our goals with communication". The drafts were general for four reasons, each put right in the
writer and none in the workspace:

- **One conversation, in order, with its state.** The writer was handed five separate lists (emails, WhatsApp, chat,
  activities, earlier emails) and had to work out for itself who said what last. `App\Services\Crm\EmailDraftBrief` now
  lays every captured message out as `conversation.timeline`, oldest first, each with its side: `customer`, `us`,
  `our_chat_assistant`, `internal` (a staff note or a logged call, never the customer's words) or `unknown`. An email
  addressed to the customer that they did not send is ours (`CrmMail::assistantHistory`: `to_customer`).
  `conversation.state` says who owes the next message, how many days the customer has waited, and how many messages we
  sent since they last wrote — from captured records only, which the writer is told. A new enquiry with no message yet
  waits from the day it was received (`lead.received_at`).
- **The company's style apart from its facts.** Brand voice, email writing instructions, sales and claims guidance, the
  preferred next step and the shared goal were five of sixteen fields of one "our business" list, beside the overview,
  values and proof. They are now `writing_style`, which the instructions name and put first; the facts stay in
  `our_business` and are used only where they answer this buyer. The website chat's persona is not sent; its rules are,
  marked as written for the chat. A manager's reviewed wording for this lead and our earlier emails in the thread are the
  examples of style (never of facts). The duplicate of the reviewed profile and the research source links are not sent.
- **A plan before the email.** For all three email kinds the provider fills `intent` (what the buyer needs now),
  `unanswered` (what the supplied facts cannot settle) and `next_step` (the one action asked for) before the subject and
  body, in schema order, and writes the email that carries out that plan. Staff see them under **Conversation
  assessment**; with open questions the section is open and says to add the missing facts in the comment and revise.
- **A search in the library's own words.** The local search matches words, so a request in another language, or in other
  terms than the library's, found nothing and the email could only be general. `App\Services\Crm\EmailSearchPlanner`
  asks the email model once, at low reasoning, for up to ten search phrases in English and in the language of the
  library's titles: what the customer asks, then the library titles an answer will need although nobody asked (a
  minimum order, payment terms, which files to send); `EmailQuestionPlan::searches()` looks them up first, and what a topic is (a sample, a reseller's
  price) is still read by the local patterns. The phrases are search terms only, never handed to the writer. Every
  failure means no phrases and the search as before. `CRM_EMAIL_SEARCH_PLANNER=false` switches the request off. What the
  enquiry form recorded (product, quantity) joins the search too.

The instructions are `App\Services\Crm\EmailDraftPrompt`: how to read the input, the plan, substance (every sentence a
fact asked for, an answer, a request or the next step; nothing that could go unchanged to another customer), the thread,
who may authorise terms, the commercial limits, style, and one task per kind. The commercial rules are the earlier ones,
word for word; `EmailPriceCheck` and `LeadQuote` enforce them whatever the instructions say, and they keep reading the
context as it was collected. A follow-up is told which one it is (`our_messages_since_customer_last_wrote`, the pipeline
stage): a short question first, another angle second, later whether to keep the project open. Staff asked for it, so
the buyer's silence is the reason to write and never by itself a reason to wait: **Wait before emailing** is for a later
date the buyer named, or a last message of ours under three days old. A reply to a
customer who waited more than three days says so in a few words. `lead.pipeline_stages_in_order` shows the step the
message should lead to. Briefs and strategies keep the context as it was.

Saved brand voice, email instructions and sales guidance reach the writer. Managers can edit them in **Settings → Business & email**.

Tests: `tests/Unit/Support/EmailDraftBriefTest.php` (the timeline, the state, style apart from facts, the limits kept in
the instructions) and `LeadAssistantTest` (the plan fields and their order, the search phrases, a failed search plan).
On 1 December the old and the new code were run with the production model on synthetic leads (the handoff of that day
has the drafts' differences); the writing on real correspondence is for the people who send it to judge.

### First drafts with manager instructions

The writer reads the lead’s matched correspondence automatically. A manager can enter directions under **Focus (optional)** before generating or open **Revise draft** under an existing email. The revision uses the subject and body currently in the editor.

A manager’s explicit batch total and quantity travel together in the pricing evidence. The server can divide that total exactly to give the unit equivalent for the quoted batch. A customer budget or a CRM deal value cannot supply it. Where an instructed reply or proposal drops that total, or drops a requested exact unit price, the writer gets one correction pass. Staff see a review note if the omission persists.

A staff-directed knowledge search looks up the questions still relevant to the current message. The writer identifies the confirmed answers before the open questions. Follow-ups receive the buyer’s message, our first answer and the most recent reminder in the same exchange when available. They distinguish a decision left with the buyer from work our team promised to do. A plain-subject automated receipt leaves the last human message and follow-up clock intact.

### The live audit of 1 December: money, the latest message, documents, the search

Seven drafts on four FDS Cards leads were read against their correspondence (owner, 2026-12-01). What each showed,
and what now holds. The cases are tests: `tests/Feature/CrmWorkspace/EmailAuditRegressionTest.php`.

**One currency per enquiry, settled before anything is written** (`App\Services\Crm\EmailPricing`). The writer was
handed `lead.currency`, which fell back to the organisation's own currency when the lead recorded none: a UK enquiry was
quoted in it, and an Australian customer we had quoted in AUD was asked about prices in it. The lead now names no money
at all. `pricing.currency` is settled with its reason (`currency_basis`), most binding first: the approved quote, a
manager's instruction, what we already quoted this customer (in the thread being answered before any other thread),
the customer's own words, a currency somebody chose on the lead, the customer's country when our prices exist in its
currency (the contact's country, else the address's country domain, else an unambiguous calling code), the lead's EUR
when it may be the intake's default, the only currency our prices are in, the organisation's currency when our prices
exist in it. Nothing settled means no amount in the draft and a note. `EmailPriceCheck` refuses an amount in another
currency, and the correction names the currency. The saved result records the currency and what settled it. The
candidates that lost are not sent to the writer.

**What we already quoted is kept, with what it was for** (`pricing.quoted_by_us`): the passages of our own emails,
WhatsApp messages and logged outgoing emails that state an amount, each with the lines around it, newest first, read
from every captured message before anything is shortened. Such a figure may be restated; with an approved quote on the
opportunity only the quote's figures may. The mailbox reader fetches our own messages in the reply's thread before
older mail, and a logged email is kept to 4,000 characters (a note to 1,500). A draft that states amounts and none of
the enquiry's own (a manager's, ours) carries the note that a list price has taken their place. A value or rate
recorded on the lead is the team's bookkeeping: it is under `pricing.crm_record_not_a_quotation` and supports no figure.

**The customer's latest unanswered email is the one to answer** (`CustomerCorrespondence::toAnswer`, used by the
mailbox reader and the draft alike). The sync marks the last message of each thread but runs behind the mailbox, so an
older marked thread could be answered instead of the message that had just arrived. The captured rows now decide: their
newest email that we have not answered in its thread, else their newest. `conversation.state.reply_is` says
`continuation` when we had written before it: a file sent, a correction or a confirmation is acknowledged with the next
step, and settled prices, quantities and terms are not reopened. The lead's first request is `lead.original_enquiry`,
named as that. **Open questions** list only what the message being answered leaves open.

**No payment hold on the writer's own word** (`App\Services\Crm\EmailTermsGuard`): a sentence that holds a payment,
promises a refund, cancels an order or waives a charge needs something behind it — a manager's instruction for this
enquiry, the brand's answers or terms, what we already wrote, or the customer raising it. Otherwise it is sent back
once by name and, if it returns, taken out with the rest of the email kept and a note for staff. It reads every draft
and every sentence, whatever the writer reported about itself, in five languages, and catches the plain cases.

**The checklist stays with staff.** The instruction to "say exactly what is missing and what settles it" (earlier the
same day) put the technical gap list into the customer's email. One sentence now names the open points together; who
checks what is for **Open questions** and the recommendations.

**A reply nobody needs, a follow-up somebody asked for.** Unchanged and now held by a test: Response email waits when we
already answered and the next move is the customer's; Follow-up writes unless the buyer named a later date or our last
message is under three days old.

**Documents.** A Word file was read by building the whole document, which failed on a logo saved as EMF or SVG ("Could
not be read"), dropped text inside content controls and read deleted tracked changes as text. `App\Support\DocxText`
reads the words from the file's own XML. The stored type no longer decides alone: the file's name settles what the
upload's guess left open. A document is now either current or **Background only** (history and marketing): a manager
switches it under **AI assistant → Knowledge → Documents** (`PUT knowledge/documents/{id}`, `reference_only`). A
background passage reaches the writer as `background_document`, supports no price, rate, lead time or promise
(`EmailPriceCheck` ignores it), and the website's assistant is told the same with the passage. A document that could not
be read before this release is background from the moment it becomes readable, until a manager says it is current.
After a deploy: press **Read again** on a document marked "Could not be read", open **What the assistant read**, and
decide which it is. The reviewed-text way stays: **Knowledge → Answers → Draft from a text** turns pasted text into
answers a manager approves one by one.

**The search.** One pooled search matched "cards" and "price" in every answer: an ordinary card enquiry was handed
reseller, membership and digital-profile answers. When the search plan names topics, each is looked up on its own and
weighed by how rare its words are in this library, and an answer about the reseller or referral programme is for a
buyer who asks about one. A message that continues a conversation is planned for what it asks, three phrases at most.

Not changed: the saved business profile and knowledge answers are read, never written, by all of this.

### What the writer is taught (2026-12-02)

Owner 2026-12-02: "learn from our revised emails, when I do Comment for the AI and regenerate". A manager's comment
on a draft can be kept as a rule for every later email of the brand.

- **How one is learned.** Under the comment box a manager sees **Remember this for future emails**, ticked unless they
  switched it off on that device. The request carries `learn`; `LeadAssistant::start()` keeps it on the run only for an
  email mode with a comment, and `LeadAssistantWriter` asks for a lesson only when the person who asked is a manager.
  The same call that writes the email then has one more field, `lesson`, and one more paragraph
  (`EmailDraftPrompt::lesson()`): restate the comment as one instruction of at most 30 words that would hold for any
  customer, or leave it empty when the comment is about this customer, this enquiry, a price, a term or a date. The
  writer sees the enquiry, which is how it tells a way of writing from a fact of one deal. No second call, no extra wait.
- **What is refused.** `App\Services\Crm\EmailLessons` is the table's one writer. `EmailLessons::refusal()` refuses a
  text with an amount, a percentage or a currency (`money`), a sentence the terms guard would stop (`terms`), an
  address, link or phone number (`contact`), fewer than 12 characters or more than 240. The same instruction said
  again (eight in ten of its words) is not kept twice, and a brand keeps 40 at most. A draft is never held up by what
  could not be learned from it: nothing is kept and nothing is said.
- **How it is used.** `LeadAssistantContext` hands the brand's active lessons, oldest first, as `email_lessons`;
  `EmailDraftBrief` puts them in `writing_style.lessons_from_corrections`; the instructions rank them after the
  company's own `email_instructions` and say a lesson never stands behind a price, a term or a promise. No check
  (`EmailPriceCheck`, `EmailTermsGuard`) reads a lesson. `coverage.lessons` is how many a draft was written with.
- **In sight, and taken back.** The draft that taught a rule shows it ("Remembered for future emails: …") with **Undo**
  for a manager; `LeadAssistant::data()` stops reporting it once it is removed or switched off. The whole list is in
  **AI assistant → Email replies → What the writer learned** (`?tab=email&part=lessons`, `sales/EmailLessonsCard.tsx`,
  `admin/crm/email-lessons`: everyone reads, a manager adds a rule by hand, rewords, switches off, removes).
- **Not learned from.** A staff member's comment, a comment without the tick, the email a manager edits by hand and
  approves (that stays an example for the same customer), and the full admin's proposal screen.
- **Learn from sent mail** (`?tab=email&part=learning`) lets managers review recurring patterns, response counts
  and questions for the knowledge base. Approved mailbox rules are limited to the indicated message type.
  See [Email settings and learning from sent mail](crm-email-settings.md) for the sampling limits, storage and controls.
- Cases include `tests/Feature/CrmWorkspace/EmailLessonsTest.php` and `EmailLearningTest.php`. The screens use
  `sales/lessonLogic.ts` and `sales/emailLearning.ts`.

### The second round of the audit (2026-12-02)

The live CRM was audited after the release above (five draft-only generations on real leads) and the release was
reviewed by calling its code directly. The fifteen faults found are in `docs/crm-email-codex-brief.md`; all are
changed here. Cases: `EmailAuditRegressionTest`, `EmailReviewFixesTest` (feature and unit).

- **A follow-up that is due is written.** Whether one is due is arithmetic: `EmailDraftBrief::state()` hands
  `conversation.state.follow_up` (`number`, and `due` once our last message is three days old and the customer owes
  the next one). The follow-up task reads it. A `wait` while one is due is asked again once with one added line; a
  second `wait` stands, because only the thread can hold a date the buyer named.
- **Our quotation is read in a long thread.** `CrmMail::assistantHistory()` reads up to eight of our own messages in
  the thread being answered before anything else is cut (16 bodies in all) and marks each row `same_thread`.
  `EmailPricing` settles from what we quoted in that thread first. A figure of ours in another thread and another
  currency (a saved builder order beside a hand-written quotation) comes back as `pricing.quoted_elsewhere`: never
  handed to the writer, and a note for staff (`check_other_quote`) when the draft states a price.
- **Whose message it is.** `CrmMail::direction()`: a reply to all from the customer's colleague is `other`, neither
  our quotation nor our answer (told apart by a sender the sync verified as ours and by the customer's own company
  domain; with neither to go on a message stays ours). `CustomerCorrespondence::toAnswer()` counts only a message of
  ours as the answer. Still missed: a colleague on a public mail domain when no address of ours is verified.
- **Money.** A code counts as written when a currency is settled ("all 3 sizes for €500" is not the lek; "500 eur"
  still is the euro). A long quotation keeps its opening lines and its last priced ones, whole lines only. A bare `$`
  in our own list is the house's dollar. A sentence naming the customer's budget or another supplier's price is not
  our quotation. EUR on a lead beside no value, rate or payment may be the intake's default: it gives way to the
  customer's country and still comes before the house currency (a lead from a market's own form carries it too).
  What we quoted stands after a quote record expired; a recorded payment may be acknowledged in its own currency.
  The payment record hands the writer a currency only beside a payment that was made.
- **The terms guard** reads sentence by sentence on both sides, takes out wording that says the opposite ("the
  deposit is non-refundable", "you do not pay until you have approved the proof", "Bericht erstatten"), reads a library
  answer with its question, and knows Spanish. `EmailTermsGuard::sentences()` returns every offending sentence.
- **The search.** The customer's own words set the bar: an alias adds at most a hit or two and never removes a direct
  match; "proof" is no word for a sample; a line with two topics keeps a hit for each; a payment topic has its alias.
  A buyer who names a programme is told about it. An answer is the resellers' by its title: one tagged "volume
  discount" among its keywords stays out of an ordinary buyer's draft.
- **Open points.** With more than three entries in `unanswered` the email names the two or three that decide the
  purchase and says the rest come with the next document. A draft longer than the company's own length that still
  lists them gets a note (`check_open_points`); code does not rewrite the email.
- **Mail times.** The bridge stores each message eight hours later than it was sent (proof in the brief). That is
  fixed in the bridge's own repository, not here; a message time later than now is logged once a run.

### The owner's facts, and a file the assistant cannot see (2026-12-02)

**The facts.** The owner answered what the audit found missing, and the answers are in the brand's own settings, not
in code: payment (bank transfer against an invoice, PayPal, card; always in advance), the sample prices (GBP 35 plus
UK VAT or EUR 35 for the pack, EUR 50 for one custom sample, shipping included), VAT (20% for UK deliveries, 0%
elsewhere), import charges and delivery (FDS pays them; free DHL or FedEx Express from London or Riga; usually one
working day in Europe, two to four elsewhere), the chip (NTAG213, others on request from 50 cards; every card tested),
a defect (the cards are produced again), a quotation's life (two weeks), currencies outside the list (quoted by
hand) and bespoke work (**the same price for any specification**: only the production time and the minimum change).
Five knowledge answers were added and five corrected; the profile's `terms`, `guidelines` and `markets` say the same.
Two places in code said otherwise and follow: the builder price rows' sentence (`FdsBuilderCatalog::cardTable()`) and
the instruction "never attach a retail or component price to a bespoke package", which now yields to a brand whose
own answers say the listed price applies.

**Attachments.** The mail bridge hands the CRM a message's subject, participants, time and text: nothing says that a
file came with it, and nothing of the file. A draft therefore asked for artwork the customer had just sent. Until the
bridge sends attachments, the customer's own words are read (`App\Services\Crm\EmailAttachmentHints`: "attached",
"im Anhang", "ci-joint", a file's name, a bare "here you are"; a footer's "this email and any attachments" is not
one). A customer's email that says so is marked in the timeline (`says_a_file_came_with_it`); when the message to
answer, or an email of theirs since our last message, says so, the writer gets `conversation.state.unseen_attachment`
(do not ask for the file again, do not say what it shows) and staff get the note `check_attachment`, with
`coverage.unseen_attachment`. It reads words: a file sent without a word about it is still not seen. Since the
same day's mailbox work (`docs/crm-mailboxes.md`, "The files a message came with") a bridge that names each message's
files makes that a fact: the names reach the timeline and the saved draft’s coverage, and the words are read only where the
bridge names none. No file's content is read yet; the bridge can serve it, and handing the readable ones (PDF,
images) to the writer is the next step.

**The order of the server's notes** is `LeadAssistantWriter::noted()`: the notes that a sentence was taken out or a
price needs checking come first, then the server's other notes, then the writer's own, three in all. The note that a
sentence was removed used to be added last and could be cut off by the writer's three.

### The market an enquiry belongs to (2026-12-05)

Found on the live Hexa Academy brand (a site in Latvia, a price list for its London courses only): the same kind of
enquiry settled in pounds when the search returned the UK price answers and in euros when it returned none, and the
pounds were another market's courses. Three changes, all in `EmailPricing`:

- **The price list as a whole.** `LeadAssistantContext` hands `pricing.listed_currencies`, the currencies of every
  current answer of the brand (`KnowledgeService::priceCurrencies()`), and `settle()` uses it in place of what one
  search returned. The retrieved answers still decide which figures may be stated.
- **The site an enquiry came through.** A lead's `external_source` ("website_form · example.lv") names the brand's own
  site; its country domain is the market (`siteCountry()`), used as the customer's country when their own record
  names none. A `.com` names no market.
- **No price for this market.** Nothing is stated, the basis is `no_price_for_this_market` and staff get the note
  `check_market`, in two cases: the enquiry came through the brand's own site for a market none of our prices are in;
  or we price in several currencies and the customer's is none of them (which of ours applies would be a guess: the
  owner quotes those by hand). A European customer outside the euro is quoted from a euro list when there is one
  (`customer_region`). A brand with one currency still quotes it to a customer from anywhere. A manager's comment
  or a quotation of ours settles the currency whatever the market. `EmailPriceCheck::supported()` refuses any amount
  while `pricing.market_conflict` stands; the writer is told only `pricing.no_price_for_this_market`, without a
  currency it could reach for.

Also: the mailbox's state reaches the writer as `conversation.captured.our_mailbox_history` (it read
"email: not_connected" as "we have no address for this customer") beside `contact.email_address_on_record`; a file
the customer mentions is not said to have arrived or been looked at (the owner's own rule of 5 December: "say you
will check the file"); a date, quantity or budget the customer named is theirs until a message or record of ours
confirms it; what we quoted stands for the quantity and specification it was given for.

What a brand needs for this to help is its own market's prices in its knowledge answers: Hexa Academy holds none in
euros and no business profile beyond its goal, and its mailbox is not linked. (Since the same day a brand has its own
mailbox connection, `docs/crm-mailboxes.md`: linking Hexa Academy's is the mail bridge's release, its allow-list, and
then the Mailbox card in the brand's settings.)

### The brand's own switches, and control over each answer (2026-12-05)

The owner, the same day: "more control of knowledge, more settings, more instructions, style … some AI model and
high / extra high". Two things, each with its own runbook:

- **Email assistant settings**, one set a brand (`docs/crm-email-settings.md`; Settings → Business & email → Email
  assistant): the model, its effort (`low` to `xhigh`) and speed, length, tone, greeting, a fixed language, what may
  be said about prices, the days before a follow-up is due, how many open points an email names, a closing line,
  something always to mention and wording never to use. One reader and writer, `Crm\EmailSettings`; a brand that set
  nothing is written for exactly as before. The full admin's proposal screen, which waits inside a web request,
  keeps priority service and no effort above `high` (`EmailSettings::withinRequest()`).
- **Controls on a knowledge answer** (`docs/crm-knowledge-controls.md`; AI assistant → Knowledge, "Where and when
  it is used"): the markets it is for, emails or the website chat or both, "always include in emails", and its first
  and last day. One rule, `KnowledgeItem::usableFor()`, for every reader of answers; the enquiry's market is
  `EmailPricing::market()`. This is what lets one brand hold two markets' prices: Hexa Academy's London answers get
  `GB`, its Latvian ones `LV`.

### The final check before the assistant answers alone (2026-12-06 and 07)

The owner: "final check … almost 100% quality response, so I can in the future let AI respond to our emails". Done on
the live FDS Cards brand with draft-only generations, each read against its mailbox thread; nothing was sent and no
stage changed. Round one read 30 results on 28 leads. Round two repeated them after the changes (31 results), a
holdout took ten results on ten leads not looked at before, and three were asked a third time after a knowledge edit.
With all of that live, a second holdout took fourteen results on fourteen more leads nobody had looked at, and after
what it found was live, a third took ten on ten more: 62 of the brand's 100 newest leads in all. The mailboxes of
the other 38 were read and replayed at the end, and one of them was given a result (the last replay, under round
six below).

**What round one found, and what follows from it**

- **No price where one was asked for.** An enquiry for 1,000 metal cards in boxes was handed the digital-profile
  prices: the newest message ("and the boxes?") decided the search, and the product was named in the first one. The
  price lists of the product an enquiry names are now handed over whatever the newest message asks:
  `KnowledgeService::withPriceLists()` after the search and before the pinned answers, chosen by
  `Crm\PriceLists::about()` from what the form recorded, the lead as written up, what staff asked for and the
  customer's newest and first messages. A list is an answer with three amounts or more; five lists at most
  (`PriceLists::MOST`), 4,000 characters each and 10,000 together, kind `price_list_for_this_enquiry`. A reseller's
  question gets none (the partner answers are theirs). `EmailPriceCheck` reads them like any other answer.
- **Half a price.** The builder's lists had grown to 1,981 characters against a search limit of 2,000, and a cut
  inside "EUR 1403.00" leaves "EUR 14", which the price check, reading the same half, supports. Every text handed to
  the writer is cut by `App\Support\TextRoom::fit()`: at the end of a line where that keeps most of the room, else of
  a sentence, else of a word, and never after a figure or a currency.
- **A second answer to an answered message.** Asked for a reply on a lead whose customer we had answered a week
  before, the writer answered again, once with a price that contradicted the first. `conversation.state.reply_is`
  has a third value, `already_answered` (we wrote after the message to answer, in its own thread, and they have not
  written since): the dates' fact, worked out in `EmailDraftBrief::state()`. A reply then waits, and a follow-up is
  asked for as a follow-up. A lead written up from the mailbox after we had answered (`recordedFrom()`: its source
  says email or WhatsApp) no longer counts its own date as the customer's newest message.
- **Legal notices.** A confidentiality notice below a message is cut in the languages customers write in
  (`AssistantEmailText`), and no sentence of one is a hint that a file came (`EmailAttachmentHints`): a draft had the
  note about an unseen attachment for "this email and any attachments".
- **One lost draft.** A provider call that was not answered in time is asked once more, once in a run and on the
  queue only (`LeadAssistantWriter`).
- **Told to the writer** (`EmailDraftPrompt`, each beside the fact it rests on): what a price list for this enquiry
  is; a quantity between two listed ones is answered with the listed quantities on both sides and the builder's link,
  never a figure worked out in between; a price and a lead time that a source gives together belong together; a
  correction of our earlier words is the colleague's to make; a buyer who paid is not asked whether to go on.

**The builder's price lists** (`FdsBuilderCatalog`, written hourly by `php artisan crm:sync-fds-builder-prices`) say
more than the figures: each metal list carries its own service's production time from the builder's feed and which
service the builder selects by itself; packaging is priced in every currency the builder has; a quantity between two
tiers is answered as above; and the sentence about a custom shape at the listed price stands on the metal lists only
(plastic has one price list and no through-cut). The longest list is 1,958 characters. A feed without a usable
production time leaves the sentence out, and nothing else changes.

**What round two showed.** The same leads: every fault of round one was gone (prices stated from the right list with
each service's own time, three second replies now `wait`, the paid order treated as an order, no unprompted
correction). One draft took "1 working day" for the Priority service from the list where the others said "1–2
working days" from the brand's own answer; the brand's answer and profile now say which an email uses. The holdout
found the two faults below.

**A customer's second record.** An enquiry by email became an order through the builder, which made a second lead for
the same contact. From then on both records' assistants were handed an empty mailbox of twenty messages, and one
drafted a first answer ("how many cards are you planning to order?") to a customer who had paid. The cause: with
several opportunities a thread was shown only to the one whose logged emails name its subject
(`LeadProjectSubjects::forGuests`), and a team that answers from its mailbox logs none. The assistant now reads by
`LeadProjectSubjects::heldBackFrom()`: the threads **another** opportunity has on record are left out, and a thread
nobody recorded is the contact's own and is read by each of their opportunities' assistants, as it is for a contact
with one. `coverage.project_history_limited` still says the contact has several, and its sentence in the workspace
says what is left out. Unchanged, on purpose: website chats not linked to the lead, WhatsApp (the bridge knows a
contact, not an opportunity) and other logged emails stay out for such a contact; and the reply badges, the team's
threads and the value read from a message keep `forGuests`, because they count and a thread shown on two records
would be counted twice. So a contact with two records still shows **no reply badge** on either (see Known limits).

**The attachment note is a draft's.** "Look at the file in the mailbox before this goes out" stood on waits, which
send nothing, in the place of one of the writer's three notes. It is added to a draft only;
`coverage.unseen_attachment` is recorded whatever was decided.

**The second holdout: which message is the one to answer.** Fourteen results, no wrong price, no price beside
another service's time, the customer's language in every one (Latvian, French, English) and no second answer. One
draft was right in what it said and wrong in what it answered: the "message to answer" was the customer's first
email, nearly three weeks and eighteen messages old. The team had answered that email by writing a **new** one
("metal cards") instead of replying to it, and the conversation went on there, so the first email waits for a reply
in its own thread for good: the sync marks it, and the rule returned it once everything newer had an answer. The
writer was told `first_answer` about a customer we had been writing to for weeks, and what we had quoted in the real
conversation was "another thread". Of the forty mailboxes on file two more have the shape: on one the message to
answer was already the customer's five-week-old reply to a payment reminder (the writer waited all the same, from
its own reading), on the other it would have been the first enquiry as soon as the newest message had its answer.

- The rule is `CustomerCorrespondence::answeredElsewhere()`, read from the dates and narrowly: a message of the
  customer's is passed over when a thread that **we** began after it (its first message is ours and heads no reply:
  a "Re:" on the first message captured means the thread began where we cannot see) has a message of **theirs**
  since. That they took it up is what makes it the conversation. It is asked before the sync's mark is honoured.
- What stays as it was: a reminder nobody answered begins nothing, so what they asked still waits; a thread the
  customer began is theirs, and our answer there says nothing about a question in another thread of theirs (a file
  sent in a second email, two enquiries on one day). There the writer reads what we wrote since, as before.
- The choice is made once, on every message the mailbox listed, and carried on the row (`to_answer`):
  `toAnswer()` asked again of the sixteen messages whose bodies are read takes it from there, because an answer left
  unread among them would make its question look open. The sync's `needs_reply` is not handed on for a message
  answered this way (the timeline's `awaiting_our_reply`).
- A thread, for these decisions, is an exchange as a reader takes it: `CrmMail::conversationSubject()` also reads
  the reply and forward marks of other languages' mail programs ("Atb.:" from a Latvian Outlook, "Antw:", "Odp:",
  "Res:") and a count of the rounds ("Re[2]:"). `CrmMail::threadSubject()` is unchanged and stays the mail bridge's
  own key, mark for mark: what a lead has on record and the reply badges are compared with the bridge's
  `subject_key`, so that list changes only together with the bridge's. Whether we answered
  (`EmailDraftBrief::state()`), which thread is being answered (`same_thread`, what we quoted there) and what the
  customer quoted from us (`AssistantEmailText`) use the wider reading; whose thread a message is does not.
- Not changed: the reply badge. It is the sync's mark on the last message of each thread, so a lead whose first
  email was answered by a new one keeps "Needs reply" (Known limits).

**The third holdout: a mail program's own reply.** Ten results on ten more leads nobody had looked at, with all of
the above live: no wrong price, no price beside another service's time, the customer's language in each (Latvian,
Estonian, French, English), two stops and a wait that were right, and seven drafts right for a colleague to finish.
The wait was right for a reason the writer had to find by itself: the "message to answer" it was handed was an
**out-of-office notice**. Every message of the customer's had our answer, the notice stands in a thread of its own
("Automatic reply: …") which nobody answers, and so the rule returned it. Had the notice been the newest message
(their mail program answering our quotation a minute after it arrived), the dates would have said that the customer
wrote last, that they had been waiting for us since, and that no follow-up could be due.

- `CrmMail::automatic()` tells such a notice by the heading a mail program writes at the very start of the subject
  ("Automatic reply:", "Out of Office:", "Automatische Antwort:", "Réponse automatique :", "Automātiskā atbilde:",
  "Автоответ:" and their like: the list is `CrmMail::AUTOMATIC`), followed by a colon, a dash or nothing. A person's
  reply to a notice begins with their program's reply mark and is theirs.
- It is nobody's message. `CrmMail::direction()` answers `other` for it, whichever mailbox sent it, so it is never
  the message to answer, answers nothing of theirs, takes up no email of ours and is not counted in who owes the
  next message. Its row is marked `automatic` and carries no mark of the sync's; in the timeline it is
  `automatic_reply`, from `unknown`. The writer is told what that means, and that what the notice says about the
  person's return is a fact: a follow-up that would reach them before that day can wait.
- The sync's newest-message mark (`latest_correspondence`) is left out for email when it is that notice's
  (`LeadAssistantContext::verifiedLatest()`): the dates then come from the messages that were read, the newest of
  which always are.
- Not changed: the sync and the badges, which still show a notice's thread as waiting for a reply (Known limits). A
  responder that keeps the plain "Re:" cannot be told from a person by its subject: the writer reads it, as before.
- Replayed on the fifty mailboxes on file that hold messages: the message to answer changes on the one that has a
  notice and on no other. The lists on file held each mailbox's newest page only, and what stood next in line on
  that lead is round six, below.

The same holdout met a subject that a company's mail gateway had tagged (`RE: [EXTERNAL] new enquiries` in answer to
our `new enquiries`). Read as written, the customer's replies stand in a thread of their own beside our first
email. Reading the tag away was simulated on every mailbox on file and **not done**: on the one mailbox that has
it, our new email was about another matter, and the rule above would then have passed over a question of the
customer's that nobody had answered (Known limits).

**Round six: an exchange the customer left behind.** The notice's rule was checked on production on the lead that
has one, and the message to answer was not the one the replay had named. The replay ran on the lists on file, which
held the newest page of each mailbox (25 messages); the assistant reads up to four (`CrmMail::HEADER_PAGES`), and
five of the fifty mailboxes are longer than a page. With the notice out of the way, the next message in line on
that lead was a reply of the customer's from **twenty months** before, in a thread nobody had answered, beside an
order they began this autumn and we answered message for message. The draft answered the old message, with the
writer's own note to check whether that was still worth doing. One other mailbox had had the shape all along: its
message to answer was a four-month-old acknowledgement from an earlier order, and the writer had decided from the
newer conversation by itself, both times.

- The rule is in `CustomerCorrespondence::toAnswer()`: the message to answer is looked for in the customer's
  **current exchange** only. Going back from their newest message, the search ends at their first silence of
  `CustomerCorrespondence::LEFT_BEHIND_DAYS` (30) or more. By then every message of theirs after the silence has our
  answer; what lies before it is an exchange they left behind and came back from, and their newest message stands
  (`conversation.state.reply_is: already_answered`).
- Why a number. By its shape "an old question, then a new conversation" is "a question in one email and a file in
  another" (what stays as it was, above): only the time between the two tells them apart. On the mailboxes on file,
  read as the assistant reads them: where the older message was rightly the one to answer, the customer's next
  message elsewhere came 1.6 and 12 days after it; where it was not, 63 and 562 days. The silence is the
  customer's own, so an email of ours in between (a reminder) shortens nothing.
- What stays as it was: a message with nothing of theirs after it is never left behind, however old it is (whether
  an old message should still be answered is the owner's question, below); an unanswered message of the current
  exchange is found before the silence is reached; rows without dates say nothing about a silence.
- The old message keeps the sync's mark, and its `awaiting_our_reply` in the timeline when its body is among those
  read: nobody answered it, and the writer may say so. It is only not the message to answer. The reply badge and
  "needs a reply" are the sync's, and unchanged (Known limits).
- Replayed on the lists as the assistant reads them (four pages for the five long mailboxes): the message to answer
  changes on those two mailboxes and on no other, and each of the two with a second email keeps its message. **A
  replay of this rule reads a mailbox as the assistant does, never its first page alone.**
- **The last replay**, once the check was closed. The mailboxes of the 38 leads no round had sampled were read as
  the assistant reads them, which put 96 of the brand's 100 newest leads on file. Of the 38, seven mailboxes are
  empty and fourteen hold our own emails alone; in each of the seventeen with a message of the customer's, the one
  to answer is their newest and has our answer after it in its thread. On the 96 the notice's rule changes the one
  mailbox and this rule the two, as above, and the only mailboxes whose message to answer is not simply the
  customer's newest, or stands unanswered beside a later email of ours, are four that a round had read. One result
  was generated, on the lead this replay had first misread (a wait, and right). It corrected the replay too: until
  then a row was "ours" by our own domains, so a colleague's reply from another address had counted as the
  customer's on two mailboxes, and a third gap this section named (2.8 days) was one of those, not a customer's
  second email. **A replay tells whose message a row is as `CrmMail::direction()` does, from the customer's
  address.**

**What changed in the brand's own knowledge** (FDS Cards' settings through the admin API, not code; the sentences
before and after are in `docs/handoff/2026-12-07-hexatech-handoff.md`): the answer "How long does production take?"
and the profile's guidance give the production time by service (Priority 1–2 working days, Standard 5–7), say that a
price is stated only with its own service's time, that an email says 1–2 working days where the builder's list names
one, and that both services are quoted, Priority first, when the customer named no date or budget that decides it;
the bespoke answer no longer says "instead of 1–2"; and the three "use the builder" price answers are for the website
chat alone, because an email now states the price from the lists.

**Before a draft could go out with nobody reading it.** The measure of this check: of 41 results in round two and the
holdout, 38 were right as decided (a draft a colleague would send as written or after the one check its note names, a
wait, a stop or an internal action); one stated the shorter production time, and two came from the second record.
All three are fixed and were generated again. That is one brand, one week of leads and one reader. An automatic send
is not built, and would need a gate that every one of these holds: the decision is `draft`; the server added no note
(price, terms, market, attachment, never-say, open points); `coverage.unseen_attachment` is not set; `unanswered` is
empty; and the draft promises nothing a person has to do first ("I'll check and come back to you" is right for a
colleague to send and wrong for a machine). The last is not a field yet: it is the writer's `next_step` in words.

The second holdout says how much such a gate would let through today. Two of its fourteen results were waits. Of
the twelve drafts, eleven named something still open (`unanswered`) or a file nobody had seen, so the gate holds
them: they are right for a colleague, who supplies the tracking number, draws the proof or works out the quotation
by hand, and wrong for a machine. The twelfth, a follow-up, carried the writer's own note to check a payment first.
In this mailbox most open messages wait for a fact only a person has, so answering alone can begin only with the
complete answers (a price from the lists, a production time, how to order). Two more conditions came out of it:
`conversation.state.reply_is` is not `already_answered` (then only what our last message promised may be written),
and the message to answer is not old. Three drafts answered a message 26 days old on leads the team had most likely
dealt with since, outside the mailbox: right by the record, and the record was stale.
`conversation.state.customer_waiting_days` is the number; what is too old is the owner's to say.

The third holdout agrees and adds one. Of its ten results three were stops or waits. Of the seven drafts, five named
something still open (`unanswered`), one of them in answer to a message four months old on a lead marked won, with
the writer's own note to check first. The other two had `unanswered` empty and were held by the note of a file
nobody had seen, and one of those is why `unanswered` and the server's notes are not enough: "I'll check the file
you sent and get back to you", a promise and nothing else, with two notes of the writer's saying what to verify.
Until what a draft promises is a field, the gate reads **every** note, the writer's as well as the server's: a draft
with any note is a colleague's.

### Lead navigation and FDS Cards pricing

**Open value** on Leads, Today and Insights shows one total. FDS Cards and its organisation's all-brand view report in euros. Other brands use the venue
currency. Expand **Currency breakdown** to see the original amounts and the European Central Bank reference date.
The approximation sign marks a converted total. A missing rate excludes only the affected amounts. A recent cached
rate can be used for up to seven days after publication.

**Missing currency** opens the affected open leads for the selected brand. Open a lead, choose **Set currency**, select the
currency recorded in its quote and save. The dashboard then includes the amount when a rate is available. Older FDS
leads with an amount and no currency stay out of the estimate until their currency is confirmed.

The header on every tab shows the lead’s current pipeline stage or the deal’s fulfilment step, alongside any email or WhatsApp reply status. Select the current lead stage to open its picker, including the won and lost actions. The progress segments let staff choose a working stage or deal step. A contact’s header shows its lifecycle and a company’s shows its status.

Both the lead panel and full page have five sections. **Overview** includes activity and the deal once won. **Messages**
opens email history and offers WhatsApp or website chat when available. **Tasks** and **Files** open directly.
**AI tools** includes the assistant and customer research. The arrow beside **Send email** lists the contact's available
channels. **Stage** includes moving the lead and marking it won or lost. The **…** menu includes editing, adding a
task and drafting a proposal. Links to individual views continue to open the corresponding section.

In the FDS Cards brand, open **AI assistant → Knowledge** and search for **FDS builder prices**. The same answers
supply visitor chat, CRM replies and proposals. Hourly at minute 17, `crm:sync-fds-builder-prices` reads the public
metal and digital builder, the plastic card builder, school lunch cards and engraved pens. Only the configured FDS
organization and brand receive these rows. A complete refresh updates existing source entries, preserves staff
deactivations and removes withdrawn offers. Prices older than 48 hours drop out of AI retrieval until the next
successful refresh. The business profile's AI capture leaves these changing prices in the live knowledge library.

Business card tables give the net total for a listed quantity, service and currency. Each metal table says its own
service's production time and which service the builder selects by itself (since 2026-12-07). Packaging is separate,
in every currency of the builder, and digital plans are recurring per profile. For an unlisted quantity the tables
name the listed quantities on both sides and the builder gives the exact figure; an approved quote stands for
bespoke specifications. Each answer links to its own builder.

### Business profile setup

**Settings → Business & email → Business profile** is one editor with every field in sight, in three groups:
**Company**, **Market** and **Sales** (since round 6, 2026-12-05; until then it was a five-step wizard — how the screen
works is "Round 6" at the end of this runbook). A manager types into a field, or opens **Fill with AI** and chooses
what the AI may read before **Capture with AI**. Existing active chatbot answers and indexed documents
can supply suggestions on their own or alongside a website, public search or uploaded PDF, Word, Excel, PowerPoint,
CSV, Markdown and text files. Website capture follows the site's sitemap and links on successive pages. It reads up
to 24 public pages, respects robots rules and lists the pages it read. An unreadable or very thin site can use indexed
results from its own domain. GPT-6.2 Astra runs with high reasoning for both extraction and research.

A suggestion shows the proposed value and the page or file it came from, under the field it is for. **Fill empty
fields** respects existing CRM and Content Planner values. Use individual suggestions or edit any field, then **Save**.
Staff can read the saved profile. The assistant uses the current reviewed profile for strategies and email drafts.
Captured fields are reviewed snapshots and keep their references until edited. Active chatbot answers and relevant
document passages are retrieved afresh for each draft, including when the business profile is empty.

**Sales → Shared conversation goal** writes the same goal used in **AI assistant → Behaviour**. **Email writing
instructions** guide proposals and email responses. Each field a visitor may be told carries its own switch, **Also
tell the website chat** (what was the wizard's "Company facts for the public chatbot" list). Selected facts follow the
current profile and Content Planner values. Internal style instructions stay in the CRM. **AI assistant → Knowledge**
links to the same editor and offers a brand picker. A new draft records the number of answers and documents supplied.

The manager-only `sales-profile/capture` endpoint starts work on the `ai` queue for the selected brand. Public research
receives only the public business identity. Document extraction uses a tool-free request. Uploaded input is encrypted
until claimed and is cleared on claim, failure, or expiry. The app keeps the findings and their references. Metered use
appears under `crm_sales_capture`. Reported update conflicts retain the existing profile until the manager reloads it.

## Round 6: the home screen (owner 2026-12-05)

The owner: "need much modern, animated, interesting, interactive valuable home screen of crm, full width, make
something what makes users open it more often to see nice design and some animations or smth., KPI and usefull info.
Some modules can be like in main app home screen or smth."

The page keeps its address (`/crm`), its name in the menu (Today) and everything it did: the three tabs of "Needs you
now" with their done ticks and the task's form, the team's activity a page at a time, the new leads, the set-up banner.
Around them it gained a hero, the period's figures, what is live, the pipeline's stages, a chart and the highlights.

### The modules, in reading order

| Module | File (`frontend/src/crm/today/`) | Its read | What it shows |
| --- | --- | --- | --- |
| Hero | `Hero.tsx` | `crm/today`, `crm/home`, `crm/pulse` | The day and a clock that ticks in the pulse's zone (the venue's; its place's where the venue named none), the greeting (the page's `h1`), "since your last visit", the state of the day as three chips, the ring of your own day, Add a lead, Add a task, Team dashboard; the place and the weather when the pulse knows them |
| Your numbers | `KpiStrip.tsx` | `crm/home` | Six tiles for 7, 30 or 90 days (`?days=`, 30 when absent): New leads, Won, Win rate, Won value, Website chats, Closed by the AI |
| Needs you now | `NeedsNow.tsx` | `crm/today` | As before: chats waiting, follow-ups, your tasks (`?need=`) |
| Live now | `LiveNow.tsx` | `crm/today`, `visitors?status=online` | On the website now (only where the plan has live visitors and the read answered), chats waiting, chats with nobody, new leads of 24 hours, open leads; every row is a link to its list |
| Open pipeline | `LiveNow.tsx` (`PipelineCard`) | `crm/today`, `pipelines` | What the open leads are worth (`OpenValueTile` over the server's valuation) and the default pipeline's open stages as bars with their counts |
| Momentum | `Momentum.tsx` | `crm/home` | The period day by day: Leads, Won and lost, or Chats (`?chart=`) |
| Highlights | `Highlights.tsx` | `crm/home` | What the server found worth telling, one card at a time |
| Team activity, New leads, the chat's week | `Feeds.tsx` | `crm/activity`, `crm/today` | As before; the AI's share of the week's chats is a ring |

`TodayPage.tsx` only reads and places them. Each module has its own loading shape and its own failed state
(`parts.tsx` `ModuleState`): a quiet mark, one sentence and "Try again" in the middle of the module's room. When
`crm/home` fails, "Your numbers" (inside a dashed frame, with the period still to choose), Momentum (without its views)
and Highlights each say so, and "Needs you now" with the rest of today's read stands; and the other way round.
`crm/today` is read again every minute and `crm/home` every five; a period chosen keeps the figures on screen while the
next ones arrive.

**A page one release ahead of its server.** While a release goes out a browser can hold the new page against a server
that does not answer `crm/home` yet (a 404). That is the same failed state, said as "This could not be loaded just
now." (`crm.today.not_loaded`): `homeLogic.saidAsNotLoaded` gives that sentence to a read that is missing or broke,
because "it may have been deleted" is a record's sentence, and keeps the sentences a person can act on (no connection,
no right, too many requests, a plan without it). The state is a polite `status`, never an alert: three modules read one
endpoint and fail together.

**Nothing in a list** is `parts.tsx` `AllClear`: its mark and a short word in the middle of the card's room, and the
one thing to do about it where there is one (no new leads today offers "Add a lead").

**Layout.** The page is `Page`'s new `bare` and `wide` (no header of its own: the hero holds the heading) and lays
itself out on its own width with container queries (`TodayPage.tsx` `LAYOUT`), so the side panel never has to be
counted: one column on a phone; from 44rem the small cards in pairs; from 62rem two columns, the wide one changing
sides so that cards of like height share a row; from 94rem three. The order in the page is the reading order at every
width. Cards in one row are equally tall through `Card`'s new `fill`. A dialog (the task's form) is drawn outside the
sized container: an element with a container type holds `position: fixed` descendants inside itself. For the same
reason a card lifts under the pointer by `top`, never by a transform.

**The pipeline's stages** come from `pipelines` (the list Insights' "Where your leads are" reads, open to every staff
member), not from `crm/reports/funnel`: that report's stages are fixed and cumulative, and it needs the analytics
right.

### `GET /v1/admin/crm/home`

`App\Services\Crm\CrmHome` through `WorkspaceController::home()`, behind `workspace:crm` under the AccessMap key
`admin/crm`. It only reads, under the request's organisation and brand. `days` is 7, 30 or 90 (30 when absent; any
other value is refused with a 422, and the page only ever sends one of the three); `since` is an instant: one that
does not parse is ignored, and one older than 30 days counts from 30 days ago.

```json
{
  "days": 30, "from": "2026-11-06", "to": "2026-12-05",
  "before": { "from": "2026-10-07", "to": "2026-11-05" },
  "series": { "dates": ["2026-11-06", "2026-11-07"], "leads": [4, 0], "won": [0, 0], "lost": [0, 0], "chats": [19, 9] },
  "totals": {
    "leads": { "now": 87, "before": 78 }, "won": { "now": 13, "before": 7 }, "lost": { "now": 7, "before": 9 },
    "chats": { "now": 433, "before": 466 }, "ai_resolved": { "now": 188, "before": 207 },
    "leads_from_chat": { "now": 29, "before": 45 }
  },
  "won_value": {
    "now": { "currency": "EUR", "amount": "51048.28", "rate_date": "2026-12-04", "converted": true,
             "missing_currency": 0, "missing_rate": 0, "groups": [{ "currency": "EUR", "amount": "42600", "count": 10, "included": true }] },
    "before": { "currency": "EUR", "amount": "28049.00", "rate_date": "2026-12-04", "converted": false,
                "missing_currency": 0, "missing_rate": 0, "groups": [] }
  },
  "my_day": { "done": 3, "due": 1 },
  "since": { "at": "2026-12-05T18:32:16+00:00", "leads": 1, "chats": 5, "won": 1 },
  "highlights": [{ "code": "wins_week", "count": 6, "lead": { "id": 231, "name": "A lead's name" } }]
}
```

(`series` has one entry per day of the period, shortened here to two; `since` is `null` without a usable instant;
`amount` is `null` when leads were won and none of them could be valued, `"0.00"` when none was won.)

No figure is new; each follows a definition the CRM already has, so the home screen, Today, Insights and the Team
dashboard agree:

- the **period** is the venue's today and the `days - 1` days before it, **before** the same number of days straight
  before that; a day is the venue's calendar day (every instant is put on the venue's clock in PHP);
- a **lead** counts on the day it came in; it is **won** at its first "Marked Won" line of the timeline
  (`TeamPerformance::firstWins`, the Team dashboard's clock) and **lost** on the day it last changed while `Lost`;
- a **chat** is a conversation a visitor wrote in, on the day it started; **closed by the AI** is such a chat now
  resolved with nobody assigned; **leads from chat** are conversations that left a lead;
- **won value** is `OpenLeadValue::summary()` over the leads won in the period: one reporting currency, the leads
  without a currency or a rate counted apart, never a sum of raw amounts. There is no amount per day;
- **my day** is the asker's tasks completed during the venue's day, and those still due before its end (today's and
  overdue alike);
- **since** counts the leads that came in, the chats that started and the leads won after that instant; `null` when
  no usable instant was sent.

What the workspace works out from two of the server's counts, and nothing else: a tile's change against the period
before (`insightsMath` `countChange`, `rateChange`), the win rate (won of won and lost) and the AI's share of the
chats. The won value is compared only when both valuations are whole and in one currency (`homeLogic.valueChange`);
otherwise the tile says nothing about its change.

### The highlights

A highlight is in the answer only when its figures can carry it; the workspace words it (`highlight.<code>.*` in the
five `today.<lang>.json`) and leads to where the figure lives (`homeLogic.highlightTo`).

| Code | In the answer when | Fields | Leads to |
| --- | --- | --- | --- |
| `wins_week` | a lead was won in the venue's last 7 days | `count`, `lead` (the latest: `id`, `name`) | that lead's panel, else Deals |
| `today_vs_usual` | the same weekday of the last 8 weeks brought 4 leads or more together | `today`, `usual` (one decimal), `weekday`, `weeks` | Leads |
| `record_day` | one day of the period stands alone at the top with 3 leads or more | `date`, `count`, `is_today` | Leads |
| `top_source` | the period has 5 leads or more and one named source is strictly ahead | `source`, `count`, `total`, `share` | Leads of that source (`?source=`) |
| `busiest_weekday` | `days` is 30 or 90, the whole weeks ending today (4 or 12) hold 10 leads or more and one weekday is strictly ahead | `weekday` (1 Monday … 7 Sunday), `count`, `total`, `weeks` | Insights, the pipeline tab |
| `stale_leads` | an open lead was not changed for 14 days | `count`, `days` | Insights, the pipeline tab |

A day that is not over is never called slow: `today_vs_usual` says "already ahead" or "the day is not over"
(`homeLogic.usualWord`). The cards take turns every 7 seconds (`ROTATE_MS`), never for a device that asked for less
motion and not while a pointer is over them or the focus is inside; the dots and the arrows always work.

### Since your last visit

The device keeps `crm:home-seen` (`{ since, last }`, every read and write in a try: a device that keeps nothing simply
has nothing to compare with). Opening the page within 30 minutes of the last look continues the same sitting and keeps
its `since`; later a new sitting starts, whose `since` is that last look (`homeLogic.visit`). The page sends `since`
with `crm/home` and writes `last` when it opens and each time the figures are read again. The line is shown only when
that visit is at least an hour old and something came in (`sinceLine`). Nothing of it is stored on the server.

### Motion

- The arithmetic is `crm/lib/motion.ts` (`motionOk`, `easeOut`, `countAt`, `staggerDelay`, pure and tested), the
  components `crm/ui/motion.tsx`: `CountUp` (800 ms, the finished figure is always the element's own text), `Ring`,
  `GrowBar`, `LiveDot`, `Rise` (the shared `animate-a-rise` with a delay per card).
- Every rule and keyframe of the page is in `crm/today/home.css`, under `[data-crm]`, named `crm-home-*`
  (`homeStyles.test.ts` holds both). The frame's rule stops every element's animation under reduced motion; the
  stylesheet's own block stops the ones on pseudo-elements and the aurora, and takes the highlights' timer away.
- Motion made in script (counting up, the highlights taking turns, a smooth scroll to "Needs you now") asks
  `motionOk()` first. Under reduced motion every figure, bar, ring and line stands in its final state.
- The hero's text holds 4.5:1 over the worst overlap of the aurora's three lights, for a set of brand colours in both
  themes (`homeStyles.test.ts`): change `--crm-home-glow` or the third light's share there and in the test together.
- The hero's clock, day and greeting are read in the **pulse's** zone (`homeLogic.clockZone`), not the bootstrap's.
  The two differ for an organisation that named no zone: the bootstrap answers UTC (`VenueClock`, which the tasks and
  the page's figures count their days by), while the pulse reads the clock by its place's own zone (`VenuePulse`,
  `timezone_source`), as every other dashboard's clock does. Found on production the day the page went out: "08:45 AM"
  stood beside "Riga" at 10:45 in Riga. Until the pulse has answered or failed for the first time the digits wait
  (`pulseLoading`: `isLoading` and not yet `isFetched`, so a later refresh never hides them); a pulse that cannot be
  read leaves the bootstrap's zone. An organisation's days and task times follow its own zone only once it names one
  (Settings of the organisation): that is the owner's setting, not this page's.
- The weather beside the clock is the shared drawing (`components/WeatherIcon`), made for a dark sky. On the light
  panel `home.css` gives its pale parts (a cloud, snow, the moon, fog, rain) the second line's ink and its warm ones the
  palette's amber; the shared stylesheet and the other dashboards are untouched.
- A figure of the page is `parts.tsx` `FIGURE` with its size in pixels (`text-[24px]`, never `text-2xl`): the full
  admin's mood typography still reaches the named sizes from `text-xl` up inside this workspace (`index.css`'s mood
  rules exclude Appointments, Content and Loyalty, not the CRM) and would set some figures in another face.

### Adding a figure or a highlight

A KPI tile: the count (and its series, when it has days) in `CrmHome` with a test in
`tests/Feature/CrmWorkspace/HomeTest.php`; its type in `crm/lib/types.ts` `Home`; a key in `homeLogic.KPI_KEYS` and
its line in `kpiTiles()` (unit, change, series or the aside under the figure, where it leads) with its test; its icon
and tone in `KpiStrip.tsx` `META` and its label in all five bundles (`kpi.<key>`). Six tiles fill the grid at every
width: a seventh needs the grid looked at again. Money goes through `OpenLeadValue::summary()` on the server and the
valuation's own fields on the page, never a raw sum.

A highlight: a method in `CrmHome` that answers `null` unless its figures carry it (the thresholds are constants
there), with its test; its shape in `HomeHighlight`; its code in `homeLogic.HIGHLIGHT_CODES` and its address in
`highlightTo()`; its icon and tone in `Highlights.tsx` `LOOK`, its words in the `switch` of `Slide` and in all five
bundles. An answer with a code the page has no words for is left out (`highlightsOf`), so the server may ship first.

### Tests

`tests/Feature/CrmWorkspace/HomeTest.php` (the endpoint, on SQLite and PostgreSQL); `crm/today/homeLogic.test.ts`,
`crm/lib/motion.test.ts`, `crm/today/homeStyles.test.ts`, `crm/today/TodayPage.test.tsx`; `crmLocales.test.ts` holds
the five bundles together and `tokens.test.ts` the workspace's classes and paths.

### Colour, two more graphs and less copy (owner 2026-12-06)

The owner, looking at the live page: "can we try to make more colorful or animated home screen of crm, more icons,
graphs, minimal copy".

- **Seven hues** in `today/home.css` (`--crm-hue-<name>` a fill for a drawing, `--crm-hue-<name>-ink` for words: blue,
  green, pink, amber, cyan, violet, rose, each for Light and Dark). An element names its hue with `data-hue` and what
  is inside draws in it: a figure's tile (`crm-home-tile`: a wash of the hue, its border, a filled icon
  `crm-home-icon`, its line), a row's chip (`crm-home-chip`), a bar (`GrowBar tone="hue"`), an arc, a column.
  `Card`'s `hue` gives a module a filled icon and a line of its colour along the top. Which thing takes which hue is
  `homeLogic` (`KPI_HUE`, `LIVE_HUE`, `activityHue`, `hueAt` for a list of like things); the chart's series take the
  same hues (leads blue, won green, lost rose, chats cyan). `homeStyles.test.ts` holds every fill at 3:1 on a card,
  the icon on it at 3:1, every ink at 4.5:1 on the surfaces, on its chip and on a tile's wash: change a value and the
  test decides.
- **Lead sources** and **Busiest days** (`today/Graphs.tsx`), from two new parts of `GET crm/home`: `sources`
  (`total`, the five named sources with the most leads, `other` — the smaller ones and the leads that name none) and
  `weekdays` (`counts` Monday first over `weeks` whole weeks ending today, `today`). The ring's arcs and the columns'
  heights are a share of the server's counts (`sourceArcs`, `weekdayBars`); both are optional in the answer's type, so
  a page that meets an older server draws an empty ring and no columns.
- **Less copy**: the team's activity is one line a row, its kind said by a coloured icon (named for a pointer and a
  screen reader); the two new cards say their sentence in the (i).
- **Motion**: arcs are drawn in their turn (`crm-home-arc`), columns rise (`crm-home-col`), a tile's icon pops in and
  tilts under the pointer; all of it elements' own animations, which the frame's rule stops for reduced motion.
- **Layout**: from 62rem highlights, sources and weekdays share a row; from 94rem sources, weekdays and the chat's
  week do, with the activity and the new leads below.

## Round 6: Settings and the business profile editor (owner 2026-12-05)

The owner: "Improv design of settings and logic how details filled, make full width easier to understand for users,
modernize." A frontend round: no PHP, no route and no API contract changed. The one new call is the server's own
`DELETE crm/sales-profile/capture` (below), which the workspace only uses.

### Where things are

> Since 6 December the business profile, the email assistant and its rules are the AI assistant's page and the
> mailbox Integrations'; every section takes the page's width (`MEASURE` is gone). See "Set up, sorted by what it
> configures" below; the editors themselves are as described here.

- **Settings is the page's whole width** (`<Page wide>`), its seven sections still `?tab=`. How wide a section is on
  a wide screen is `MEASURE` in `settings/SettingsPage.tsx`: the business section takes all of it; a list (canned
  replies, lead forms, custom fields, templates, account) keeps the 72rem it was drawn for, from the same left edge;
  the pipelines take the width from 1800 pixels, where "Why leads are lost" stands beside them. Nothing is a table
  or an input stretched from one edge of a 2000-pixel screen to the other. A new section gets its line there.
- The section that was "Business profile" is **Business & email** (`?tab=business`) in four parts, kept in `?part=`
  (`settings/BusinessSection.tsx` over `SectionedForm`; the names are `BUSINESS_PARTS` in `settings/lists.ts`):

  | Part | Address | Beside its name |
  |---|---|---|
  | Business profile | `?tab=business` (`part=profile` is the default and is left out) | filled of all, "16/16" |
  | Email assistant | `?tab=business&part=email` | "Default", or how many settings differ from the default |
  | What the writer learned | `?tab=business&part=lessons` | how many rules |
  | Mailbox | `?tab=business&part=mailbox` | a dot: green connected, amber switched off, grey none (`mailboxMark`) |

  The figures are the parts' own reads, shared through the query cache (`sales/profileQueries.ts`); a part without an
  answer yet shows no figure. `&for_brand=<brand id>` opens a brand's set-up from **All brands**, as before.
- A link from elsewhere names the part: `businessLink(part, brand)` (the lead's assistant to the profile and to the
  rules, the knowledge page to the profile). Never write the address by hand.

### The business profile is an editor

`sales/ProfileEditor.tsx` (the screen), `ProfileField.tsx` (one field), `ProfileSources.tsx` (what Fill with AI may
read), `profileParts.tsx` (the ring, the bars, the marks, the list of sources); every decision is pure in
`sales/salesProfile.ts`. The five-step wizard and its files are gone.

- **Every field in sight**, in three cards: Company, Market, Sales — each with its own "4/4" and a bar. Two stacks
  beside each other from 66rem of the editor's own width, four columns from 94rem (`@container`, never `lg:`/`xl:`).
  A summary band on top holds the ring ("16 of 16 fields filled"), the brand, **Open chatbot knowledge** and
  **Fill with AI**; while a field is empty it offers **First empty field**, which scrolls to it.
- **What is counted** is what is shown: `countedKeys()` leaves the shared goal out for an organisation without the
  chat, so its profile can still reach "all filled". A field read from Content Planner or the brand's own record
  counts as filled and says where it comes from (`fieldState`: edited, filled, planner, brand, empty).
- **A field** carries its state mark, an (i) with what it is for, the pages or files its value came from, its own
  **Also tell the website chat** switch where a visitor may be told it (`shareOffered`), **Use Content Planner
  value** where the CRM's own text stands over the Planner's, and a text area as tall as what it holds. A refused
  value is marked, said in a sentence and scrolled to.
- **Saving.** Nothing is saved until **Save** in the sticky bar (`settings/parts.tsx` `SaveBar`: "2 unsaved changes ·
  Discard · Save"; it appears only while something is unsaved). `saveBody()` sends the brand, the revision the editing
  started from and **only the fields that changed**, the capture a used suggestion came from, the shared facts when
  the chat is on and `expected_goal` when the goal changed. A website that is no public address is refused before
  anything is sent. `409 sales_profile_changed` keeps what was typed and offers **Reload**.
- **A typed value is never lost silently** (`settings/unsaved.tsx`): an editor reports its unsaved state
  (`useUnsaved`), and another section, another part, another brand or a link away asks first (`useLeaveGuard`); the
  browser asks before the tab is closed. The email assistant's settings use the same bar and the same guard.
- **Read-only** for someone who may not edit (`can.manage_integrations`): the same fields, disabled, no Fill with AI,
  no suggestions, a line saying a manager can change them.

### How a suggestion gets into a field

- **Fill with AI** opens a panel over the page with the sources (the saved website or another address, public search,
  the chatbot's knowledge, files) and **Capture with AI**. While it reads, a band says so and the editor stays usable.
- A suggestion **never changes a field by itself**. It waits under its field: open under a field that holds nothing,
  folded into a small **AI suggestion** chip beside a field somebody already filled (`suggestionOpen`). **Use** puts
  it into the field as an unsaved edit like any typing; **Fill empty fields** does that for the empty ones only
  (`emptyFills`). A filled field is touched only by the button on that field.
- A suggestion that says what the field already holds is not shown, nor one taken in this editing
  (`pendingSuggestions`). How loudly the rest are announced is `suggestionSummary`: a band with **Fill empty fields**
  while one would fill an empty field; one quiet line ("9 suggestions ready to review") beside a profile that is
  already written. **Review suggestions** shows only the fields one waits under.
- **Dismiss is the server's, for everyone**: `DELETE crm/sales-profile/capture` with `{capture_id, field}` sets one
  suggestion aside, without `field` all of them (and a failed capture's message); a manager's action, hidden like
  Fill with AI. It answers the capture as the GET does, which replaces the cache; nothing is kept on the device.
  **Dismiss all** asks first from three on (`asksBeforeDismissAll`). After a save, the suggestions that were used
  and saved are set aside the same way (`takenCalls`), so nobody is offered them again; while one is used and not
  yet saved, "all" names the others one by one, so the capture stays for the save to keep that suggestion's sources
  (`dismissCalls`). The screen shows the result at once by the server's own rule (`withoutSuggestion`) and puts it
  back with a sentence when the server refuses.

### The email assistant, the rules and the mailbox

- **Email assistant** (`sales/EmailSettingsCard.tsx`; rules unchanged in `emailSettingsLogic.ts`): four cards in two
  stacks. A setting with up to five choices shows them all as option cards (radios underneath), each with one line on
  what it does and a **Default** badge on the default; the numbers are a segmented row; the long lists (model,
  language, follow-up days) stay selects. The top line says "Default settings" or "Changed from the default: N" with
  **Reset to defaults**, which only fills the form — Save sends it. Details: `docs/crm-email-settings.md`.
- **What the writer learned** and **Mailbox** are their own parts with the behaviour they had.

### Look and motion

- Settings' own rules are `settings/settings.css`, every one under `[data-crm]`, classes and keyframes named
  `crm-set-*`: the ring and the bars grow when a part opens, the capture's band sweeps. The frame's rule ends every
  element's animation under reduced motion; the sweep, which never ends, has its own block there.
- An explanation is an (i); what stays in sight is a state, a figure or a button. The part list and the section strip
  scroll the open one into view where they do not fit (a phone, a narrow window).

### Adding to it

- **A profile field** is the server's (`steps` of `GET crm/sales-profile` name the fields of each group). The screen
  needs its words in all five `sales.<lang>.json` (its name `profile.fields.<key>` and its (i) `profile.use.<key>`)
  and, for a one-line or a hinted field, its line in `fieldShape()`.
- **An email setting** follows `docs/crm-email-settings.md`; on the screen a short list becomes option cards by
  giving each option its `<list>_hint.<option>` line in all five bundles.
- **A part** is a name in `BUSINESS_PARTS`, its row in `BusinessSection.tsx` and, when it holds a form, `useUnsaved`.

Tests: `sales/salesProfile.test.ts` (states, progress, suggestions, the save's body, the dismiss calls),
`sales/ProfileEditor.test.tsx`, `settings/BusinessParts.test.tsx` (the parts, the links, the guard, the save bar,
the stylesheet), `sales/EmailSettingsCard.test.tsx`, `settings/SettingsPage.test.tsx`; `i18n/crmLocales.test.ts`
holds the five bundles together and `tokens.test.ts` the classes, the text sizes and the API paths.

## QuickBooks Online invoices for FDS Cards

Open **Overview** or **Deal** and choose **Scan QuickBooks**. The CRM uses the saved guest email and the Contacts bridge. The initial list comes from the company snapshot that Contacts refreshes twice an hour. A scan asks Contacts for current invoices and payment allocations for the identified customer. A profile email sees that customer's invoices. A billing-only email sees invoices addressed to it. When Contacts already has QuickBooks customer links, the email and those links must agree. Resolve ambiguous or missing assignments in Contacts. The existing `php artisan integrations:index-invoice-emails` command refreshes the company index there.

**Use invoice** opens the products, quantities, unit prices, currency, total and balance for review. **Use price and products** verifies the customer, number, invoice ID, price and currency again, then saves the link and imports the total and named items. **Enter invoice number** also works for a known number. Existing lead or deal custom fields keyed as invoice number, invoice no, QuickBooks invoice number or QBO invoice number are recognized. Conflicts require an explicit number. One invoice can belong to one CRM record. Unlinking stops the sync and restores any prior manual payment, keeping the deal and imported details. No QuickBooks writes are made.

The scheduler checks up to 25 due links every five minutes, oldest check first. Open cards refresh automatically. A temporary outage retains the dated last verified figures. A verified full cash allocation on a positive invoice with zero balance updates the price and payment and wins the open lead. Open, partially settled, credit-only and void invoices never trigger this. Payment filters and the unpaid count use the linked status unless Builder has confirmed payment. A later void or reopened invoice removes the mirrored payment. The customer having paid another invoice never changes the current deal.

## Deal products and payments (14 December 2026)

Use the price or **Add price** on a Deals row or the **Deal** tab to set a price, currency and product. Saved payments set the minimum price. A confirmed Builder or QuickBooks payment fixes the price and currency, while staff can edit the product name. Deal value and invoice totals remain separate when an open invoice is linked without importing it.

Builder sends structured payment data to the existing intake route on a new order or a retry with the same order ID. The FDS Cards organization, brand, order ID, saved email, amount and currency are checked. A full V2 refund marks the payment refunded. Builder confirmation takes precedence over invoice data. Repeated notifications leave progress alone. Payment moves an open lead to Won and starts work after the payment step. A completed, cancelled or lost record stays closed. No booking or outbound mail is created by this transition.

## Configuring Deals (8 December 2026)

In **Settings → Pipelines → Deals**, managers can add, rename, reorder and remove working steps. A step keeps its key when its name or position changes. A step used by a deal in any of the organisation's brands must be retained until those deals move. Completion and cancellation keep their existing meanings. The editor checks the version it opened before saving. The same ordered steps drive the CRM list, deal card, reports and the full admin's deal actions.

**Settings → Custom fields → Deals** defines the fields collected when adding a deal and edited on its Deal tab. The definitions use the existing custom-fields editor. Values live in `inquiries.deal_custom_data`, so a lead and a deal can have different values under the same field name. Converting an existing lead to won can still be done immediately. Its deal fields can be filled in afterwards. Deactivated fields keep their saved values.

On **Deals**, Columns controls the team's table and phone cards. A manager can also toggle custom fields there or open either settings editor. Filters lets anyone hide rows by working step, including deals that have yet to start. Sort offers both directions for name, amount, due date, owner and date added. Click a sortable column heading to change its direction. Row filters and sort travel in the list URL and apply to exports across all pages. The deal card opens with the current step, its position and the action to advance.

Select individual deals by checkbox, or select the current page. Choose a working step, mark the selected deals completed, or assign or clear their owner, then press **Apply**. Closed deals can be reassigned. Changing the list view clears the selection. If any selected record is no longer eligible, the list refreshes and the batch makes no changes. Completion records appear on each deal’s timeline.

## Deals: active and closed, tasks, cancelling (owner 2026-12-06)

The owner asked: "lets improve deals, modernize and make something similar like leads list and details view. lets add
add task option. And when deal canceled or finished, dont show it in main screen, in main screan lets focus only on
active deals".

- **Active and closed are the server's.** `Crm\DealListQuery::active()` is a deal whose step is neither `completed` nor
  `cancelled` and whose lead was not marked Lost after its win; `closed()` is the rest, `cancelled()` the step
  `cancelled` or the lost lead. `deals?focus=active|closed|cancelled` filter by them; `overdue`, `high_value` and
  `unpaid` count active deals only, and so do `deals/analytics`' payments and stuck deals and `deals/kpis`' step
  counts. `deals/kpis` adds `closed.count` and `cancelled.count` (optional: the page draws no count without them).
- **The page opens on the active deals** (`dealLogic.ts`: `NO_DEAL_VIEW.filter = 'active'`, an old `?filter=all` reads
  as active, `active` is left out of the address). The Active / Closed switch picks which pills show (`scopePills`):
  the working steps, overdue, high value and unpaid under Active; completed, cancelled and completed this month under
  Closed. A working step's pill sends `stage` with `focus=active`.
- **Cancelling a deal** is the step `cancelled` through the existing `PATCH deals/{id}/stage`, with an optional `note`
  (at most 1000 characters). The lead stays won. Completing, cancelling and opening again from either write one line
  on the lead's timeline (`status_change`, metadata `kind` `deal_completed` / `deal_cancelled` / `deal_reopened`, the
  note in its body); a move between working steps writes none, as before. A cancelled deal opens again at any working
  step; a lead lost after its win is the lead's to change (its pill is only a word).
- **What a deal allows** is `dealActions()` and its state `dealState()` (pure, tested): "Move on" never jumps to
  completed (Mark completed does that), paid in full only with a value still to pay.
- **Tasks on a deal**: the row's Next step cell, the row menu and the panel's Deal tab add a task through the one task
  form (`TaskForm` with the lead). The Deal tab lists up to five open tasks and links to the Tasks tab.
- **The full admin's Deals page follows the same rules** (owner 2026-12-06, "also update the full admin deals page the
  same way"; `frontend/src/pages/Deals.tsx`). It opens on the active deals, has the Active / Closed switch with the
  server's counts, a search, and a working "…" menu on every row: open, add a task (the full admin's `TaskDrawer`), next
  step done, move on, mark completed, paid in full, open the customer, open it again, cancel. Its step menu adds Cancel
  the deal, and a cancelled deal offers its steps to open it again (`CancelDealModal` asks for the reason). A row
  without a next step offers Add a task; the expanded row ends with the deal's actions. Its decisions are
  `pages/dealsAdmin.ts` (pure, tested) over the CRM's own `crm/deals/dealLogic.ts`, so both admins decide alike.
  - The view lives in `?view=` (the Deals hub's tiles land on it; an old `all` reads as active). The hub gains a Closed
    tile, and its "Awaiting payment" tile counts the step it opens.
  - Export sends the list as shown (`inquiries/export?list=deals` with the view and the search); before, it exported
    every confirmed lead.
  - A next step's day is read on the calendar (`dueWord`, `formatDayKey`), never parsed as an instant.
  - Its words are `deals.*` in all five `i18n/locales/<lang>/common.json`, which the locale test now scans. They had
    been English in every language.
  - The disabled Import button is gone.
  - The full admin's analytics name the `cancelled` step in its chart.
- Tests: `LeadsAndDealsTest::test_a_cancelled_or_lost_deal_leaves_the_active_list_and_its_figures`,
  `dealLogic.test.ts` ("active and closed deals"), `DealsPage.test.tsx`; for the full admin, `pages/dealsAdmin.test.ts`
  and `pages/Deals.test.tsx`.

## Set up, sorted by what it configures (owner 2026-12-06)

The owner: "lets improve design and logic in our crm, now some mesh in setup part, settings where AI widget mix with
crm settings, AI assistant, chat widget etc, need to make better logic and better design. 2. all pages need to be full
width, minimize copy, more icons and logical easy understandable configuration." A frontend round: no PHP, no route,
no API contract and no stored value changed; every section reads and writes the endpoints it did before.

### What was mixed

Two sections were called **Behaviour** (the AI's persona on one page, the widget's hours and contact form on the
other); the pop-ups that open the widget were on the AI's page; the email writer and the business profile the chat
answers from were under Settings; the AI's spend under Integrations; the mailbox under Settings and the email sender
under Integrations; the lead forms under Settings and the lead API under Integrations; the foot of the menu had a
second "Settings" (the look and the language).

### Where everything is now

| Page | Sections (`?tab=`, first is the default) | Rights (the server's, mirrored) |
|---|---|---|
| **AI assistant** `/crm/assistant` — what the AI knows and writes | `business` Business profile · `knowledge` Knowledge · `chat` Chat replies · `email` Email replies (`part=settings` / `learning` / `lessons`) · `teach` Answers to fix · `try` Try it · `usage` Usage | Chat sections use `manage_bot` and the plan's chatbot. Profile, email and usage use `manage_integrations`. |
| **Website chat** `/crm/widget` (was "Chat widget") — what a visitor meets | `look` · `conversation` (was Behaviour) · `popups` (from the AI's page) · `install` | `manage_widget`; pop-ups `manage_bot` and the chatbot |
| **Integrations** `/crm/integrations` — what connects to the outside | `mailbox` (from Settings) · `email` Email sender · `channels` · `forms` Lead forms (from Settings) · `leads` Lead API | staff see mailbox and sender read only, and work the lead forms; channels and tokens are a manager's |
| **Settings** `/crm/settings` — how the CRM itself works | `pipelines` · `fields` · `canned` · `templates` · `account` | as before |

The foot's panel is named **Appearance & language**, as in the Time Planner, and no longer links to Settings.

Every address written before the move still works: `shell/setupMoves.ts` (`movedSetupAddress`, pure, tested) names
where it leads now, keeping `part`, `for_brand` and a section's own open item, and `CrmApp` replaces the address
before the page draws. A link from elsewhere still goes through `businessLink(part, brand)`, which names the new
places. A section that moves again gets its line in `setupMoves.ts` and its test.

### How it looks

- **Every CRM page takes the screen's width** (`ui/Page`; `wide` is kept and changes nothing).
- A Set up page's sections are **tiles** (`SectionNav board`): on a wide screen a row across the page's width, each
  with its icon, its name and its state in a few words with a dot (green done or on, amber waiting for someone,
  grey off, red over the limit): "16 of 16 filled", "Answers: 207", "Answering visitors", "Changed: 1 · Rules: 5",
  "Connected", "Active: 29", "Pipelines: 1". On a phone the same strip as ever. What a section is for is the tile's
  tooltip, not a sentence. The states are the sections' own reads, shared through the query cache, so opening a page
  asks nothing a section would not; the dot's colour is `ui/setupFacts.ts` (pure, tested).
- An unsaved edit on the AI assistant's page or Integrations is asked about before another section takes its place,
  as on Settings (`settings/unsaved.tsx`).

### Tests

`shell/setupMoves.test.ts`, `ui/setupFacts.test.ts`, `assistant/AssistantPage.test.tsx`, `settings/BusinessParts.test.tsx`
(the profile, the email writer and the mailbox in their new places, the links, the guard), `widget/WidgetPage.test.tsx`
(pop-ups), `integrations/IntegrationsPage.test.tsx` (usage on the AI's page), `settings/SettingsPage.test.tsx`.


## Creating a lead or deal from email

Select **From email** on Leads or Deals, paste the customer’s email address and choose a conversation in the selected brand’s mailbox. Review the customer details and summary in the usual creation form. A matching contact is selected automatically. Empty contact details can be edited before saving. To add a summary to an existing record, open its actions, choose **Summarize email conversation**, and save the draft in Activity.

See the [mailbox runbook](crm-mailboxes.md#finding-a-conversation-from-leads-or-deals) for search scope and coverage.
