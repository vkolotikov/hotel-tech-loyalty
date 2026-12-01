# HexaTech Time Planner — runbook

HexaTech Time Planner (`/time`) is the full admin's staff Planner (the "Time Management Platform") as its own
workspace beside the full admin, with AI on top: the AI plans a person's or the whole team's day from each person's
skills, knowledge, preferred work, shown experience, hours and capacity; reviews a day or a period; turns typed or
spoken notes into tasks; and the team's real time is clocked per task. The owner (2026-11-09): "We do before portals
for loyalty, crm and AI chat widget, booking and content planner. Now lets make a separate portal for time planner. Use
all data which we have before, style, settings, features etc., build a powerful AI powered … planner, additional
features AI plan and analyse employees day depends on employees knowledge etc., ai capture data, ai voice inputs in
planner and any other improvements to make it more effective."

It is a new shell over the same records as the full admin's Planner: `planner_tasks`, `planner_subtasks`,
`planner_templates`, `planner_day_notes`, the planner's `crm_settings` rows and the staff rows. Nothing is copied or
synchronised; a task moved in one is moved in the other.

## Who has it, and the ways in

- **Sold on its own** (owner 2026-11-09: "make it a module sold separately like CRM and also included in the enterprise
  plan"): the `time` module, billing product `time_planner`, in Lite, Standard and Pro at CRM's prices (49 / 85 / 149 €
  a month, 15 % less paid yearly), alone or with any one other module; its own sign-up `/time/register` and sign-in
  `/time/login`; Plan & products adds, changes or removes it. Every package carries `time_management` and they differ
  by team (`max_team_members` 3 / 10 / 25) and the month's AI allowance (5 / 15 / 40 USD). Packages, prices and the
  billing patch: `docs/plan-modules.md`. An organisation that bought it reaches `account` and `time` only (AccessMap
  product `time`: `admin/time*` and the staff Planner's own `admin/planner*`), lands on `/time` and has no full admin.
- **Every full customer has it** by default (`Organization::WORKSPACE_DEFAULTS['time']`); signing in still opens the
  full admin. An organisation on other modules (HexaTech Loyalty, Content, Appointments, CRM bought on their own) does
  not have it until it adds the Time Planner.
- **The plan decides as in the full admin**: everything but the bootstrap carries `feature:time_management`
  (the Enterprise plan's, and every Time Planner package's). Without it the bootstrap answers
  `features.time_management: false` and the workspace says the Time Planner is part of the Enterprise plan, with a way
  back.
- The full admin's menu shows **HexaTech Time Planner** in "Operations" beside Planner to everyone whose organisation has
  the workspace (`showsWorkspaceLink(user, 'time')`), locked like the Planner without `time_management`. "Full admin"
  in the workspace opens the full admin's Planner (`/planner`).
- **Switching** (an operator, in the application's environment):

  | To | Run |
  |---|---|
  | See the setting | `php artisan workspace:time <organisation id> --status` |
  | Switch it off for one organisation | `php artisan workspace:time <organisation id> --off` |
  | Switch it on, staff landing there after sign-in | `php artisan workspace:time <organisation id> --on --landing` |
  | List the organisations that differ from the default | `php artisan workspace:time --list` |

  Off deletes nothing: `admin/time/*` answers 403 `workspace_disabled` and `/time` says so with a way back; the full
  admin's Planner stays as it is. An organisation that bought the Time Planner cannot be switched off (it is its plan),
  and one on other modules cannot be switched on (it is not in its plan): the command says so.

## Who plans whose day (the planning mode)

The owner (2026-11-09): "for some companies all team can add to others, in some companies only each user can plan their
day, lets make 2 options which can be configured in settings of planner". One setting of the organisation,
`crm_settings.planner_planning_mode`, chosen by a manager in Settings → Who plans (`PUT time/settings/planner_planning_mode`,
audited `planner.planning_mode`):

| Mode | A staff member may | A manager |
|---|---|---|
| `team` (the default, the planner as it always was) | add a task to anyone's day, assign, move, clock and finish anyone's work, plan a colleague's or the team's day with the AI or the rules | the same |
| `own` | add, change, move, clock, finish and delete only their own tasks and the unassigned ones (the pool, the day's work nobody has; taking one is a claim, with the skills rule as before), give work only to themselves or nobody, plan only their own day | plans for anyone |

The rule is the server's, in one place (`App\Services\Time\PlanningMode`), asked by the full admin's own planner
endpoints (`PlannerController`: create, update, move, copy, complete, status, bulk, subtasks, delete — a series only the
occurrences one may change — and the full admin's auto-plan apply, which skips a colleague's task) and the workspace's
(`time/plan` scope, `plan/apply` `not_yours`, a task's clock, the review's actions, the capture, which leaves a named
colleague as a name only). A refusal is 403 `own_day_only` with a sentence the full admin shows as it is. Everyone still
sees the whole team's days. The bootstrap answers `settings.planning_mode` and, for this person, `staff.can.plan_team`;
the workspace hides what would be refused (`time/lib/rights.ts`): a colleague's task opens read-only (it can still be
copied to one's own day), the people lists are oneself, a drag onto a colleague's lane says why it cannot.

## How it reaches the server

The workspace's own endpoints live under `/api/v1/admin/time/`, behind the admin chain and `workspace:time`, all but
`bootstrap` also behind `feature:time_management`. AccessMap (product `time`, as `admin/planner*` since 2026-11-09):
`admin/time` staff / staff, `admin/time/people/{user}` staff / manager, `admin/time/settings` staff / manager.

| Endpoint | What | Who |
|---|---|---|
| `GET bootstrap` | organisation, venue zone and today, the plan's `time_management`, voice set up, the AI's state (`ready`, `not_configured`, `over`, `model_not_allowed`) and the month's allowance, the person and their rights (`TimeAccess::forBootstrap`), the planner's lists normalised (`PlannerCatalogue`: types, tasks, the day's window, the standard day), my counts | staff |
| `GET today` | My day: my board, what is next (running, else the next timed, else untimed), my signals (a manager also `unassigned`), my bucket and the pool my skills allow, this week, the day's note | staff |
| `GET day?date=&person=` | one day person by person (`DayBoard`): lanes, capacity, load, unassigned work, pool counts, signals, the note | staff |
| `GET week?start=&person=` | seven days, a cell per person per day with its tasks and load | staff |
| `GET backlog?scope=mine|pool|team` | the full admin's own `planner/backlog` decides the rows (the pool as the person's skills allow; `team` is a manager's), answered in the workspace's task shape | staff (team: manager) |
| `GET people` | the team (`Team`): profile, skills, preferred work, shown experience (`Experience`, 90 days), today's load | staff |
| `PUT people/{user}` | a person's planner profile: knowledge, hours, work days, break (`PlannerProfiles`) | manager |
| `GET insights?from=&to=&person=` | the period (`TimeInsights`, at most 92 days) and the one before | staff |
| `GET estimate?title=&task_group=&task_category=` | how long such a task usually takes: the median of finished ones, at least three | staff |
| `GET settings` | the planner's settings (the full admin's `crm_settings` rows, only the planner's keys: the day's hours, the standard day, types, tasks, preferences, the planning mode, recognition's two, whether characters are shown) | staff |
| `PUT settings/{key}` | one of them, in the full admin's shapes (lists as JSON text, the day's hours as `{start, end}`, the mode `team` or `own`, who sees the ranking as its word, the daily goal as a number, the characters `on` or `off`); `employees` and every other key are not written here (404) | manager |
| `GET recognition` | my points, daily goal, streak, badges and level, the week's ranking as far as the organisation lets me see it, the team's points against last week's, last week's winners (`Recognition`; only `mode` and `manager` when it is switched off); each person's character and what it wears (`Buddies`) | staff |
| `GET recognition/history` | the longer view, asked when a person opens it: this month's ranking and the past eight weeks' podiums, as far as the organisation lets me see places (`Recognition::history`) | staff |
| `GET thanks`, `POST thanks`, `DELETE thanks/{id}` | thanks between colleagues (2026-11-29): what I received and said today, saying one (`to`, `reason`, `note`), taking one of mine back on its day (`Thanks`) | staff, for oneself |
| `PUT week-email` | my own switch for last week in short by email on Mondays (`on`) | staff, for oneself |
| `PUT buddy` | my own character (`hexi`, `pip`, `miu`, `ember`, `nimbo`, `bolt`) or `none`, and what it wears (`gear`: an outfit my level unlocked, or `none`; a locked one is refused, 422 `locked`) — the only fields of a planner profile a person writes for themselves (`PlannerProfiles::chooseBuddy`); either alone is enough | staff, for oneself |
| `POST tasks/{id}/start|pause|finish` | the task's clock (`TaskClock`; in `own` mode only one's own or nobody's) | staff |
| `POST plan` | a day's plan: `scope` `me` (anyone), `person` or `team` (anyone in `team` mode, a manager in `own` mode); `include_pool`, `include_overdue`, `include_timed`, `use_ai`, `instruction`, `lang`. AI first when it can be asked, the rules otherwise (`source`, `ai_status`). Writes nothing. 20 a minute (`time-plan`) | staff |
| `POST plan/apply` | writes the lines a person kept (`PlanApplier`) | staff (others' days: the planning mode) |
| `POST review` | the AI's read of a `day` or a `period`, with checked actions. 20 a minute (`time-review`) | staff |
| `POST capture` | tasks from text or a voice note's text, matched to the team (writes nothing). 20 a minute (`time-capture`) | staff |
| `POST transcribe` | a voice note's text (`SpeechToText`, the inbox's own rule). 30 a minute (`time-voice`) | staff |

Everything else is the **full admin's own endpoints**, under their own rules: `planner/tasks*`, `planner/subtasks*`,
`planner/backlog`, `planner/tasks/{id}/claim|release`, `planner/templates*`, `planner/day-note`, `team/{id}` (a person's
skills, a manager's). The planner's settings go through the workspace's own `time/settings` (the same rows), so an
organisation that bought only the Time Planner never needs the CRM's settings area. The frontend may call only the areas
listed in `frontend/src/time/lib/api.ts` (`AREAS`: `time`, `planner`, `team`), always with a `brand_id` — the brand chosen in the
top bar, or `all` (`lib/brand.ts`, since 2026-12-01);
`time/tokens.test.ts` refuses any other path.

## The data the planner plans from

- **Skills** (`staff.planner_skills`, the full admin's): the task types a person may take from the pool; NULL = any,
  managers always any. Written only by the full admin's `PUT team/{id}` (the workspace's Team page calls it).
- **Planner profile** (`staff.planner_profile`, new, one writer `PlannerProfiles`): `knowledge` (what they know, in a
  manager's words — the AI reads it), `work_start` / `work_end`, `work_days` (1 = Monday … 7 = Sunday), `break_minutes`;
  since 2026-11-14 also what the AI is taught about the person: `job_title` (80), `level` (`trainee`, `junior`,
  `experienced`, `senior`, `lead`), `strengths` and `develop` (600 each).
- **What the AI is taught** (2026-11-14, `Knowledge`, `crm_settings` rows written only through `PUT time/settings/{key}`,
  a manager's): `planner_ai_context` `{about, rules, goals}` (how the team works, the rules plans keep, its goals; the
  business itself is the shared company profile since 2026-12-01), `planner_ai_company` `{use}` (which of its fields the AI reads);
  `planner_type_notes` per task type `{notes, typical_minutes, best_time}`; `planner_task_notes` per task key
  `{notes, typical_minutes}`. Saved cleaned (`Knowledge::clean*`: 5–720 minutes, best times `morning`, `midday`,
  `afternoon`, `evening`, `any`, empty entries dropped) and answered as objects.
- **What the planner learned** (2026-11-14, `Learning`, reads only): over the last 8 weeks (4, 12 or 26 on asking),
  per task type and per task the planned and the real median (real only with at least 3 clocked), the drift, the
  suggested length and the typical one written down, with advice (`few`, `longer`, `shorter`, `set_typical`, `ok`); per
  person finished, on time, completion, real against planned, and per type on time and speed against the team (the
  team's median real time over theirs), with `strengths` and `support`; per type who leads and who could use support.
  Comparing people is a manager's: a staff member is answered only their own row.
- **A task's length when it has none** (`Learning::size`): the manager's typical length (task, then type), else the
  learned suggestion, else 60 minutes. Every plan (day, week, assistant) sizes its candidates this way, and
  `time/estimate` answers the person's own finished work first (`basis: person`), then the typical length
  (`basis: typical`), then the team's.
- **Preferred work** (`crm_settings.planner_employee_prefs`, the full admin's "Employee skills", by name): types and
  tasks that fit a person's knowledge best — a soft preference.
- **Shown experience** (`Experience`): from the last 90 days of finished tasks, per type: how many, how many on time,
  how long they took (clocked time where there is some).
- **Hours**: the venue's day is `crm_settings.business_hours_profile` `{start, end}` (only an object is read; the
  workspace's Settings now writes it), else 09:00–18:00 (`WorkWindow`, which the full admin's auto-plan, free slots and
  staff suggestions read too). A person's capacity is their own hours less their break, else the venue's window less
  their break capped at the standard day (`planner_work_hours_per_day`, 8 when unset); 0 on a day off, and 0 for
  a name without an account (its hours are unknown, so it shows planned time without a load).
- **Clocked time** (`planner_tasks.started_at`, `actual_minutes`, new): Start, Pause, Finish; a task finished on any
  screen stops its clock (the model's saving hook); one run counts at most 12 hours; a copy starts untimed.

## How a day is planned

`DayPlanner` (the rules) and the AI (`PlannerAi::planDay`, Claude through one tool) plan the same candidates: the open
tasks of the day in scope (untimed, or all with `include_timed`), the day's unassigned work for a team plan, and when
asked the scope's overdue work (30 days) and the pool tasks their skills allow.

- The rules: high priority first, then the oldest due, then the longest. A task with an owner stays theirs; one without
  goes to who suits it best among those with an account who work that day and may take its type — preferred work, shown
  experience, free room, not a manager while someone else can; someone with room in their capacity first. Each task takes
  the earliest gap in its person's hours after what is timed, their break (around midday) and, today, now.
- The AI's lines are checked one by one against the same facts (a task in scope, a person in scope with an account who
  may take it, a start inside their hours, after now, clear of everything): a clash moves to the person's next free
  gap; anything else goes back to the rules. A name without an account (an outside cleaner) is never handed work.
- When the AI cannot be asked (`not_configured`, `over`, `model_not_allowed`) or fails, the rules plan and the answer
  says so. Nothing is written until `plan/apply`, which skips — never forces — a line whose task changed since
  (`seen`), is done, is someone else's for a person who plans only their own day, or is past the person's skills.

## The AI, and what it costs

- Every AI call is Claude (`services.anthropic.model`) answering through one tool, so the reply is data the server
  checks. The month's AI allowance and the plan's model list are asked before the provider (`PlannerAi::status`); spend
  is recorded in `ai_usage_logs` as `time_plan`, `time_review`, `time_capture` and, since 2026-11-14,
  `time_week_plan`, `time_assistant` (each round), `time_coach`, `time_draft`. A provider failure is logged with its
  text and answered as `ai_failed` in our words; the review and the capture refuse with `ai_budget_used_up`,
  `model_not_allowed`, `ai_unavailable`.
- The AI never writes: a plan is applied by a person, a capture's tasks are saved by a person (each checked first),
  a review's suggestions carry an action only when it names this day's task and a person on the team.
- Voice: `time/transcribe` is the inbox's own transcription (`gpt-4o-transcribe`, then `whisper-1`; no key = 503
  `transcription_unavailable`). The words go into a field or the AI capture for the person to read; a recording is
  never saved. At most two minutes a note.

## The AI assistant and coach (2026-11-14)

The owner: "an AI assistant which will help to plan the day or the week for our employees, analyse the data from the
previous weeks, suggest how long each task could be and who does better and worse … some education before AI about our
employees, the tasks, the roles, their knowledge … it could suggest a strategy and help fill the data … use the pool
and add tasks to employees by day". Four pieces, all behind the same gates as the rest of `admin/time/*`:

- **Plan the week** (`POST time/plan-week`, `WeekPlanner`, throttle 10/min): `scope` `me` or `team` (team only for who
  may plan for others, `PlanningMode`), `start` (any day of the week; days before today are left out, a week wholly
  past is `past_day`), and whether to share out the pool, give backlog work a day and bring in overdue work. The days'
  untimed work stays on its day; the pool, backlogs and overdue work go to a day and a person. The AI
  (`PlannerAi::planWeek`, spend `time_week_plan`) proposes `{task_id, date, person}`; each line is checked (the day is
  one of the week's, the person is in scope, works that day, may take the task's type, has room); what fails goes to
  the rules (a task with an owner stays theirs, an urgent one goes to the earliest day it fits, the rest to the day with
  most room; reasons `their_own`, `earliest_day`, `most_room`). Then each day is timed by `DayPlanner::merge` as a day
  plan is. The answer is grouped by day with each person's capacity and free time before the plan; nothing is written
  until `time/plan/apply`, whose lines may now carry their own `date` (never a past one). The Planner's week view shows
  "Plan the team's week with AI" / "Plan my week with AI"; the dialog offers this week (from today) or the next, the
  next first when two days or fewer are left.
- **The assistant** (`POST time/assistant`, `Assistant`, throttle 30/min, spend `time_assistant`, `/time/assistant`):
  a conversation (the last 12 messages, 4,000 characters each, kept in the browser's session only). Claude answers with
  read-only tools — `get_day`, `get_week`, `get_pool`, `get_people`, `get_learning` (a staff member's own figures
  only), `get_insights`, `find_tasks` — up to 6 rounds, the last without tools, and proposes changes through
  `propose_changes` (`create_task`, `assign`, `move`, `set_length`). Each change is checked against the asker's rights
  (`PlanningMode`, skills, past days, the task existing in this organisation) before it is shown; a refused one goes back
  to Claude with the reason. A shown change carries the full admin's own planner call (`POST planner/tasks`,
  `PATCH planner/tasks/{id}/move`, `PUT planner/tasks/{id}`), which the page sends when the person presses Apply —
  so the planner's own endpoints decide again.
- **The coach** (`/time/coach`, `GET time/coach?weeks=`, everyone; `POST time/coach/strategy` and `time/coach/draft`,
  a manager's, throttle 10/min each, spend `time_coach`, `time_draft`): readiness (`AiReadiness`: the business, house
  rules, type notes, people's titles or knowledge, skills, hours, 20 finished tasks, 30 % clocked — a score and a
  checklist with the way to each gap); the overview's figures (a staff member sees their own); the strategy (at most
  eight recommendations with impact and kind; a `fix` the server checked — a typical length for a type or task that
  exists, or a type added to a person who has a skills list — applied with one press through the setting's and the
  Team endpoint's own writers, read afresh first); task lengths planned against real with "Use <length>" (writes the
  typical length); people (who leads each type and who could use support; each person's figures by type); and, a
  manager's, **Teach the AI**: the business, every type's and task's note, typical length and best time, and the
  people's titles, knowledge, strengths and development. "Draft with AI" fills the form (business, types and tasks) or
  lists people's drafts to save one by one (`PUT time/people/{user}`, only what the AI wrote); nothing is saved until
  the manager saves, and a save changes only the rows touched, over the notes as they are now.
- **Everywhere the AI plans** — the day plan, the week plan, the assistant — it now reads the business, the type and
  task notes and the people's titles, levels, strengths and development (`AiFacts`), and every candidate is sized by
  `Learning::size`.
- **Renaming a task type** in Settings moves what the AI was taught about it (`planner_type_notes`) to the new name,
  read afresh after the types are saved, never over a note the new name already has (`settingsLogic.typeRenames`,
  `renamedNotes`). Tasks, templates and preferences keep the old name as before.

## How the AI's screens look and move (2026-11-28)

The owner: "review one more time our AI planner functionality, easy to use and modern … maybe add some modern,
animated features". Nothing on the server changed; the screens did.

- **The assistant** (`assistant/AssistantPage.tsx`, `Answer.tsx`, `useReveal.ts`): starter cards under the AI's orb; while
  it works the orb turns and the lines to come shimmer; a fresh answer writes itself out (a press shows it whole) —
  read as blocks first and cut after (`cutBlocks`), so a half-written line never shows markup — and a screen reader
  gets the whole answer once from the page's status line. Under an answer: what it looked at (the server's `used`,
  worded by `sourcesOf`), its changes as cards (applied one after another with "Applying 1 of 2…", each then with
  "Open the day"), a copy button, and follow-ups under the latest answer (`followUps`). The box grows with the text;
  the conversation stays at its end unless the person scrolled up; an answer that arrives after "New conversation" is
  dropped. A question in the address (`/time/assistant?q=…`) is asked at once and taken out of the address — Find's
  "Ask the AI: …" (always its last action) and My day's ask box (`ai/AskBox.tsx`) hand questions over that way. Beside
  the conversation: the readiness as a gauge, and **AI tools** — the day's and the week's plan, capture, review, the
  coach — so every AI function is one press from one place.
- **The plan dialogs** (`plan/PlanParts.tsx`, shared by the day's and the week's): while a plan is made, the orb and the
  three things a plan involves, each lit in its turn (a picture of the work, not a measure of it); then a summary
  (tasks, people, days, not planned, All / None), people with their load as bars (the week), lines that come in one by
  one, and a "not planned" list that folds after four.
- **The coach**: the readiness as a ring that fills, figures that count up, a skeleton while the strategy is written,
  Task lengths as two bars per row (planned in grey, real in the drift's colour, each against the longer of the two —
  `durationBars`), and in Teach the AI every field the AI drafted marked (violet edge, "AI draft") until it is edited
  or saved.
- **The review card and "Add with AI"** wait the same way (orb, shimmering lines) and bring their results in one by one.
- **The rules of the motion**: the classes are `time-*` in `theme/time.css` (keyframes named `time-*`); the frame's rule
  (`workspace.css`) stops every element's animation under `prefers-reduced-motion`, and the stylesheet's own block stops
  the ones on pseudo-elements (the orb's halo), which that rule cannot reach — `time/tokens.test.ts` checks both. Motion
  made in script asks `motionOk()` first (`lib/motion.ts`, with its arithmetic: `countAt`, `revealChars`,
  `revealDuration`, `barWidth`, `staggerDelay`). A counting figure (`ui/motion.tsx` `CountUp`) keeps the final figure as
  the page's own text and writes the count into React's own text node, so tests, screen readers and a device without
  motion get the figure itself. Checked in a browser with reduced motion: nothing turns, an answer is whole at once.

## Recognition: points, badges and the week's ranking (2026-11-28)

The owner: "add some animated stimulus to employees, like badges … when they finish important tasks, finish day minimum
tasks, do more than others, fill calendar … a week rating system … so they are interested to fill and do tasks."

**Nothing is stored.** `App\Services\Time\Recognition` reads the planner's own tasks (35 days back) each time it is
asked, so a task set back to not done takes its points with it and a day re-planned is judged as it now stands. Only
finished work is counted and shown: nobody's late or unfinished tasks appear to anyone. Days are the venue's.

- **Points for a finished task**, credited on the venue day it was finished (`completed_at`; a row from before that was
  recorded: its own day): 5, plus 1 per planned quarter of an hour (12 at most), plus 8 when high priority, 3 when
  finished on its day or earlier, 2 when timed with Start and Finish. The best 15 tasks of a day count, so a day of
  made-up small tasks buys little.
- **Points for a day** (its own tasks, by `task_date`): **the daily goal** +20 — `planner_daily_goal` tasks finished
  (3 unless a manager says otherwise, 1 to 20), or everything finished on a well-filled day, for work that comes in few
  long tasks; **a clean sweep** +25 — everything planned finished, on a day with at least the goal's number of tasks or
  a well-filled one; **a filled calendar** +10 — at least 60 % of the person's working time planned
  (`WorkWindow::capacityFor`, the rule the day board's capacity uses).
- **The streak**: days in a row with the daily goal met. A day without tasks is skipped (a weekend does not break it),
  and today does not break it until it is over.
- **Badges** (earned anew every week; `Recognition::BADGES`): Priority hero (3 high-priority tasks), Goal getter (the
  goal on 3 days), Clean sweep (once), Well planned (a filled calendar on 3 days), Right on time (5 or more finished,
  90 % on their day), Timekeeper (5 timed), On a roll and Unstoppable (a streak of 3 and 7), On the podium and Champion
  of the week (last week's top three and first place, for someone who earned something that week).
- **The week's ranking** (Monday to Sunday) of everyone with an account who has work that week, by points, then finished
  tasks, then name; equal points share a place. A name without an account is not ranked.

**Who sees the ranking** is the organisation's choice, `planner_recognition`, a manager's (Settings → Recognition, saved
through `PUT admin/time/settings/planner_recognition`, the change audited as `planner.recognition`):

| Choice | A staff member sees |
|---|---|
| `ranking` | the week's whole table |
| `podium` (**where nobody chose**) | the top three and their own place; `hidden` says how many are not shown |
| `own` | only their own points, goal, streak and badges — no place for anyone, and no badge that would tell one |
| `off` | nothing: no points, badges, ranking or celebrations, and Achievements leaves the menu |

A manager sees the whole table in every choice but `off`. The default is `podium` on purpose: the best are celebrated
and everyone knows their own place, but no organisation has its last places put before the whole team until a manager
decides so.

**The screens** (`frontend/src/time/wins/`; every figure is the server's, `wins/winsLogic.ts` only says what a screen
shows of it):

- **My day's band** (`ProgressBand`): the daily goal as a ring (a tick once met, a star for a clean sweep), what earns
  the next points ("2 more tasks to reach today's goal", "Finish the last task for a clean sweep"), today's and the
  week's points, the place, the streak (a flame), how full the calendar is, and the week as seven dots.
- **Achievements** (`/time/wins`, under My day in the menu; on a phone in the menu, since the top bar is full, and My
  day's band leads to it): my week (points counting up, place, streak, last week, each day as a bar, today's goal), the
  ranking with its podium (the winner in the middle, bars rising; my row marked), my badges (gold with a passing light
  once earned, the others with how far they have got), and how points are earned, in the server's own figures.
- **Celebrations** (`Celebration`, mounted once in the shell): after any write every read is asked again, and when two
  consecutive answers of `time/recognition` show something earned (`cheersBetween`: the same day, person and rules, and
  more points) a card says so — a new badge, taking the lead, a clean sweep, the daily goal, a well-planned day, an
  important task, the best one winning and the others named on it — with confetti for the big ones; a plain task shows
  a floating "+12 points". The first answer of a session is only the starting line, and points lost celebrate nothing.
  A screen reader hears it once from a status line that is always on the page. With reduced motion there is no confetti
  and the points stand still (`motionOk()`); the medal's light and the flame stop with everything else.
- **Settings → Recognition** (`settings/RecognitionSection.tsx`): the four choices and the daily goal (− / +), saved at
  once, read-only for staff.

Gold is `--time-gold` (with `--time-gold-hi` as its light, so a fill reads as gold on a white page too), silver and
bronze `--time-silver`, `--time-bronze`; `theme/timeContrast.test.ts` holds each to 3:1 on every surface and what is
written on them to 4.5:1.

### Buddies: the animated characters (2026-11-28)

The owner: "add maybe some animated characters as well … to make it even more interesting."

Six characters of our own drawing — **Hexi** (a hexagon in the organisation's accent), **Pip** (a sprout), **Miu** (a
cat), **Ember** (a flame) and, since the second release, **Nimbo** (a cloud) and **Bolt** (a robot) — on one SVG rig
(`wins/Buddy.tsx`: a body, two arms, two feet, a face). A character is only a picture: it decides nothing and earns
nothing. What it wears is the next section's.

- **Whose is which** is the server's (`App\Services\Time\Buddies`): a person's own choice, kept in
  `staff.planner_profile.buddy` and written only by `PlannerProfiles::chooseBuddy` through `PUT admin/time/buddy` (the
  one field of a profile a person writes for themselves, with the outfit beside it; a manager's save of the rest leaves
  both alone), or `none` for no character. Someone who never chose gets one of the first four by their account
  (`Buddies::GIVEN`), so a team is varied from the first day. The answer
  of `time/recognition` carries `me.buddy` (the one shown), `me.buddy_choice` (what was chosen, if anything) and a
  `buddy` on every row of the ranking the person may see.
- **Whether at all** is the organisation's: `planner_buddies`, `on` unless a manager switches it `off` in Settings →
  Recognition (through `PUT admin/time/settings/planner_buddies`); off, every `buddy` is null, `buddies` is false, and
  the workspace offers none. The workspace shows characters only where the answer says `buddies: true`.
- **The mood** is read from the same answer as the points (`wins/buddyLogic.ts` `moodOf`): asleep with nothing planned
  (eyes shut, "z z z"), ready before the first task (blinking, a wave now and then), busy once work is under way,
  proud with the daily goal met (arms up), a party when everything planned is done (hopping, sparkles). The week's
  leader wears a crown.
- **Where**: inside the daily goal's ring on My day and on Achievements (the count moves to a pill under the ring; on
  Achievements what the character "says" is the day's sentence in a speech bubble, opened by a call such as "Let's
  go!"); the team's characters on the podium (the winner crowned and celebrating) and beside the names in the ranking
  (still, so a list does not flicker); on the celebration card, holding the medal, and for the big moments as a cameo
  that comes up from the foot of the screen; and in the card **Your buddy** on Achievements, where a person picks.
- **Motion** is `time-buddy-*` in `theme/time.css`. Every keyframe starts and ends in the pose itself, so under reduced
  motion (the frame's rule) each character stands at rest in its mood; the cameo is not drawn at all then
  (`motionOk()`).

Colours: Hexi wears `--a-accent` (its face in `--a-accent-ink`, so it reads on a dark or a light brand colour), Pip
`--time-buddy-leaf`, Miu `--time-buddy-rose`, Ember `--time-buddy-flame`, each held to 3:1 on every surface by
`theme/timeContrast.test.ts`.

### Levels, outfits, the team's goal and the longer view (2026-11-28, the second release)

The owner: "great, let's develop this even more, do all next steps and improvements." Beside the week's race there is
now a long road, something the whole team wins together, and a past to look back on. **Still nothing is stored**: all
of it is read from the planner's tasks each time.

- **Levels** (`App\Services\Time\Levels`): a person's experience is every task they ever finished in the planner, by
  their account or — for a task that names none — by their name, as `Team::ownerKey` reads a task; one grouped count
  answers the whole team, and a day counts at most 15 (the points' own cap, so made-up small tasks buy no level; a task
  without a day counts on the day it was finished). `Levels::FLOORS` says where each of the 20 levels starts (0, 5, 15,
  30, 50, 80, 120, 170, 230, 300, …, 1750) and `Levels::TITLES` what a level is called (rookie from 1, regular from 3,
  pro from 5, expert from 8, master from 12, legend from 16). A level only grows with work done, never starts again
  with a new week, and a task set back to not done takes its experience with it. The answer carries `me.level`
  (`level`, `xp`, `floor`, `next`, `pct`, `title`) and a `level` on every row.
- **Outfits** (`Buddies::GEAR`, outfit → the level that unlocks it): a bow tie at 2, a cap at 3, shades at 5, headphones
  at 7, a top hat at 10, a cape at 13. A character wears the outfit its person chose among those their level has
  unlocked (`staff.planner_profile.gear`, written by the same `PlannerProfiles::chooseBuddy` through the same
  `PUT admin/time/buddy`, which takes `buddy`, `gear` or both), or — for someone who never chose — the newest one
  unlocked, so a level gained shows without anybody doing anything; `none` wears nothing. A locked outfit is refused
  (422 `locked`, with the level it takes), a request with one is refused whole, and a choice the level has fallen below
  waits until it is earned again. `me.gear` is what is worn, `me.gear_choice` what was chosen, `rules.gear` the list;
  every row carries its person's `gear`. Nobody without a character wears anything. The week's leader's crown takes the
  place of a cap, a top hat or headphones; the bow tie, the shades and the cape stay on.
- **Two more characters**, Nimbo the cloud and Bolt the robot, to choose from. Someone who never chose still gets one
  of the first four (`Buddies::GIVEN`), so nobody's character changed when these were drawn.
- **The team's week** (`team`: `points`, `last_week`): everyone's points together against last week's whole — the one
  goal the whole team shares, shown in every choice but `off`, because a sum names nobody. It is left out (null) for
  someone who is told no places while fewer than three people earned anything (`Recognition::TEAM_MIN`): a sum of two
  would tell the other's points. The workspace shows it over the week's ranking: "Team goal: beat last week — 1 269 of
  1 331 points together", gold once reached (`teamView`).
- **Who moved up** (`moved` on a row): the places a person gained since yesterday ended, read from the tasks as they
  stand now; never places lost, nothing on a Monday, nothing where no places are told.
- **Last week's winners** (`last_week_winners`, the first three, where places are told) and **last week in short**
  (`wins/WeekRecap.tsx`, on My day from Monday to Wednesday: what I earned and where I came, the winners, the team's
  whole, the way to the past weeks). Whether there is anything to tell is `recapOf`'s; closing it is kept on the device
  for that week (`localStorage` `time:recap-closed`), nothing else about it is kept anywhere.
- **The longer view**, `GET admin/time/recognition/history` (`Recognition::history`, reads only, asked when a person
  opens it): `month` — the ranking from the first of the month to today with `me`, `hidden` and the team's sum — and
  `weeks` — the eight weeks before this one, the newest first, each with its first three (`podium`), `me` and the
  team's sum; a week nobody earned anything in is left out. Each is shown as far as the organisation's choice allows:
  `ranking` everything, `podium` the first three and one's own place, `own` only one's own points (no podiums, no
  places, and no sum that fewer than three made); a manager everything. It reads up to 60 000 tasks one at a time.
- **On Achievements**: my level with the way to the next one and the outfit the next level that brings one will unlock
  (tried on by my own character, behind a lock); the card **Your buddy** with the six characters and, under them,
  **Its outfit** (the unlocked ones to pick, the others with their level; the server decides, the picker only does not
  offer what would be refused); the ranking card with three pills — this week, this month, past weeks — kept in the
  address (`?span=month|past`; offered only where the week's answer names `team`, so an older server shows the week
  alone); a level beside every name, an arrow with the places gained today; and the badge to go for next marked
  ("Next up": the nearest one something already counts towards).
- **Celebrations**: two more moments — a new level (it wins the card, names its title and what it unlocked, and my
  character already wears it) and the team reaching last week's whole (named with the moment that pushed it over, and
  celebrated for everyone who has the planner open, also without points of their own; once, in the week it happened).
  Someone who leads the week keeps the crown on in every celebration.

Outfits are drawn on the shared rig with a place for each character (`RIG` in `wins/Buddy.tsx`: a cat's hat sits small
between its ears, a flame's on its tip, headphones clear a robot's lamp). What sits on a body is dark with a light
hairline (a bow tie, shades); what shows against the page is coloured to stand off every surface in both themes — a cap
and a cape in `--time-buddy-rose` (`--time-buddy-sky` on the two warm bodies), a top hat in `--time-ai`, headphones in
`--a-text` — which `theme/timeContrast.test.ts` holds to 3:1. Nimbo wears `--time-buddy-sky`, Bolt `--time-silver`.

Left for later then: a summary by email, a daily goal of one's own per person and thanks from one colleague to another
(all three built the next day, below), and anything in the full admin's own Planner (which still shows none of this).

### Thanks, a goal of one's own, the best day and the Monday email (2026-11-29)

The owner: "let's do next steps or improvements" — the items the round before had left for later.

- **Thanks** (`App\Services\Time\Thanks`, table `planner_thanks`): one colleague says thank you to another — a reason
  out of `Thanks::REASONS` (`help`, `quality`, `speed`, `idea`, `teamwork`) and a note of up to 200 characters if they
  like. **It is the one thing of recognition that is kept**, because a person wrote it; and it is worth **no points**
  and moves nobody's place, so a thank-you cannot be traded for a rank. Rules, all the server's: only between people
  on the team list who have an account, never to oneself; three a venue day from one person at most, and one a day to
  the same colleague (the unique index `planner_thanks_once_a_day` says so last, the service first, under the sender's
  staff row lock); the sender can take one back on the day it was said, nobody else ever. A person sees what they
  received (the last 35 days, 20 at most) and what they said today; a manager sees no more than anyone. Switched off
  with recognition (`recognition_off`), the rows stay for the day it is switched on again. Three received in a week
  earn the **Team player** badge — read from the rows each time, so one taken back takes the badge with it.
  `GET time/thanks`, `POST time/thanks` (`to`, `reason`, `note`), `DELETE time/thanks/{id}`; the recognition answer
  carries `me.thanks`, the week's count.
- **A daily goal of one's own**: a manager may give a person their own goal in their planner profile (Team → the
  person → Daily goal; `planner_profile.daily_goal`, 1 to 20, through `PlannerProfiles::write`), for a part-timer or
  for work that comes in few long tasks. Recognition judges that person's goal, clean sweep, streak and badges by it
  (`Recognition::goalOf`); `me.today.goal` is the person's, `rules.daily_goal` stays the organisation's.
- **The best day** (`me.best_day`): the best day before today among the 35 days read, to beat. Nothing is kept: a task
  of that day set back takes the record with it. Achievements names it, and says when today has beaten it.
- **The Monday email** (`php artisan time:send-week-email`, scheduled hourly at :07): last week in short — the
  person's points and, where places are told, their place and the first three; the team's whole where it is told;
  their level and streak — to a person who switched it on themselves (`users.wants_time_week_email`, **off by
  default**; the switch is on Achievements, `PUT time/week-email`). It goes on the venue's Monday at 8, at most once a
  venue week (`time_week_email_last_sent_at`), only in an organisation that has the Time Planner and recognition on,
  and only when last week left something to tell. Every figure is `Recognition::for()`'s own answer for that person
  (`App\Services\Time\WeekEmail`), so it tells exactly what the organisation's choice lets them see; its words are the
  person's language (`lang/<locale>/time_week.php`). To try it for one person:
  `php artisan time:send-week-email --user=<user id> --force`.
- **On Achievements**: a **Thanks** card (what colleagues said, what I said today with a cross to take it back, how
  many are left) with **Say thanks** opening a panel — a colleague, a reason, a few words; the best day under last
  week's line; **Monday email** with my switch; and a tap on my character, which hops (nothing is sent or kept).
  Two more moments are celebrated: the best day yet (with confetti) and a colleague's thank-you (quietly, and also
  for someone whose own points did not move).

## Less copy, more icons (2026-11-29)

The owner: "minimize copy in planner, make it easier to use, more logical, no need unnecessary descriptions … more
icons, minimal copy, great modern clean user friendly design". Nothing on the server changed, no figure and no rule:
the screens say less and show the same. Visible words, counted in a browser the same way before and after over the
nineteen pages of the tour (text a person sees, not what is kept for a screen reader or folded away): **5,449 → 2,703,
half**. Achievements 657 → 238, Team & skills 745 → 327, the AI coach 279 → 99, the AI assistant 203 → 81, the Planner's
day 340 → 198, My day 281 → 184, Settings' sections 109–274 → 15–100.

- **A sentence of explanation is an (i).** `ui/InfoTip` is a small button named with the sentence (what a screen
  reader reads), with a bubble that shows on hover, on focus and at a tap; no script decides whether it shows — script
  only keeps the bubble inside the page (`ui/tipLogic.ts` `tipLeft`: on a phone an (i) beside a title sits near the
  right edge). `ui/Page`'s `line` and `ui/Card`'s `description` are that (i); a section tab's `caption` and a figure's
  `tip` are tooltips. What stays in sight beside a title is data: `Page`'s `fact` (the day shown, the period), a
  card's `hint` (a count, "2 / 11"), a figure's `hint` ("of 8 h"). `ui/InfoTip`'s `Tipped` gives the same bubble to
  anything that should explain itself when asked (a badge).
- **One row for a page's header** (`ui/Page`): the area's icon, the title (28–30 px, was 40; 24 px on a phone), the
  (i), the fact, the actions. The title keeps at least 16rem of the row: on a phone a button with words goes under
  it, an icon alone still fits beside it, and a name too long for one line (other languages) takes two, never an
  ellipsis. Checked in all five languages at 1440 and 390 px: nothing cut, no key shown, nothing over the edge.
- **Sections are one strip of tabs** (`ui/SectionNav`: icon, title, what waits there; it scrolls sideways on a phone),
  **figures are compact** (`ui/StatTile`, `StatRow`: the icon, the label over the figure, a fact beside it — half the
  height), and a long list of signals shows four and folds the rest (`ui/SignalList`, `lib/signals.ts`
  `splitSignals`; five show whole, since a press that opens one line is not worth it).
- **Icon-only actions carry their name** (`ui/IconButton`: `aria-label` and tooltip; `pressed` makes it a switch): a
  person's "Plan their day with AI" and "Edit", the Planner's "Show people who are off", a card's "+", the ways to the
  team planner, the backlog, the assistant and Recognition's settings. The AI's own buttons say what they plan ("Plan
  my day", "Plan the team"); "with AI" is their colour and wand, and their name for a pointer and a screen reader.
- **Forms explain themselves with (i)s** (`ui/Field.tsx`): `TipField` (the label names the control by its id; the (i)
  sits outside the label, so a press on it never lands on the control; `fact` for data such as "Ends at 10:30"),
  `Group` (a titled group of controls) and `Toggle`'s `tip`.
- **Achievements in three sections** (`?tab=`, rules in `wins/winsLogic.ts` `winsTabs`, `winsTab`): **My week** (the
  hero, the ranking, the badges, thanks), **Buddy** (the character and its outfit; only where one can be chosen) and
  **How it works** (how points are earned, the Monday email). The page is 1,384 px tall where it was 2,496. In the
  hero, last week and the best day are two chips; the team's goal is its points against last week's with its bar; a
  ranking row's points and finished tasks are figures. A badge is its medal, its name and how far it is — how to earn
  it shows when it is pointed at, focused or tapped — and the one to go for is named above them with what it takes.
- **Team & skills**: a person's card is six rows — icon, a short label (Hours, Days, Pool, Fits, Knows, History; the
  whole label is the tooltip and what is read out), the value — instead of six headed blocks; a row with nothing to
  say is not drawn; the work days are seven two-letter marks; the history by type opens at a press. 2,156 → 1,413 px.
- **My day and the Planner**: the day is the header's fact (the time is the pulse card's and the timeline's); the
  band of progress shows each figure as its icon and number (⭐ today's points, the streak, the level, 🏆 the week's
  points and place, the day planned), its sentence as the tooltip; a card with nothing in it ("Without a time") is not
  drawn; how the board works, the venue's zone and the standard day are the toolbar's (i) rather than two lines under
  the board; the pool is one row that leads to it.
- **The AI pages**: the assistant opens on its question and the starters (what it knows of is the page's (i)), its
  tools are icon rows, and the "Enter sends" line is the box's tooltip; the coach's sections come first and the weeks
  to learn from under them, its checklist says what is missing by name (what to write is the item's tooltip), and a
  strategy is one button until it is asked for. The plan and capture dialogs keep their options and say the rest in
  (i)s; the capture box shows an example as its placeholder.
- **Settings**: a section is a tab; an option card is its icon, its name and one line, the one in use ticked; hints
  are (i)s; Account is three rows that lead somewhere.

What was removed from the bundles is what is no longer said anywhere (the lines that only repeated a label); every
sentence that explains something is still there, in an (i) or a tooltip, in all five languages. 45 short strings are
new (the short labels, the tabs' names, the tooltips that replaced fragments).

## The day's calendar, worked by hand (2026-11-29)

The owner: "improve look of calendar itself and my day plan so it will be better design and more easier to add,
change, move tasks, increase or decrease timing by drag and drop … some fancy, modern easy to use way and also full
width". **Frontend only**: no server file, no migration, no rule changed — everything the calendar writes goes through
the full admin's own planner calls, which already took it.

**What it is.** One component, `plan/DayTimeline.tsx`, draws the day for the Planner (a lane per person) and for My
day (one lane, mine). It is its own scrolling view the whole width of the page: the names stay at the top and the
hours at the side while it scrolls, the lanes grow to fill the width (and scroll sideways only when there are more
people than fit), each person's load is a line under their name, the present time is a pill on the hours' side with
its line across, and it opens an hour before now. Three heights of an hour (44, 64, 92 px; the two buttons in its
corner) are kept on the device (`time:calendar-zoom`).

**What a hand does on it.**

| Gesture | What happens | The call |
|---|---|---|
| Drag a task | it lifts; a ghost follows the pointer with its new time, into another person's lane too | `PATCH planner/tasks/{id}/move` (`task_date`, `start_time`, and the person only when the lane changed) |
| Drag its lower or upper edge | it grows or shrinks in quarters under the pointer, its new times written on it | `PUT planner/tasks/{id}` (`start_time`, `end_time`, `duration_minutes` together, as the task form writes them) |
| Press an empty hour | the New task form opens for that day, hour and person; its length is left to the form (since 2026-11-30, see "A press opens the New task form" below) | the form's own `POST planner/tasks` |
| Draw on an empty hour | the same form, with the length drawn (downwards or upwards) | the same |
| A task's circle | done / not done | the planner's `toggle` |
| Drop a chip from a tray | a task without a time, or an overdue one (My day), gets that hour (and that person) | `move` |
| Alt + ↑ / ↓ on the task in focus | a quarter of an hour earlier or later | `move` |
| Alt + Shift + ↑ / ↓ | a quarter shorter or longer | `update` |
| A finger resting on a task (0.35 s) | picks it up; a shorter touch scrolls. The lower edge shows its grip without a hover | as a drag |
| Escape while dragging | lets go, nothing changes | — |

Everything snaps to a quarter of an hour; a task is never shorter than one; nothing leaves the hours drawn. A drag
held near the view's edge scrolls it. After a move or a new length a line at the foot says what was done ("Moved to
15:00", "Now 1 h 30 min: 14:00–15:30") with **Undo**, which puts the task back by the same call; the newest change is
the one Undo takes back. While a write is under way the task is drawn where it was put (not where the server still
has it), and returns if the server refuses.

**Who may.** Nothing new: `time/lib/rights.ts` from the bootstrap's `staff.can.plan_team`. Where everyone plans their
own day, a colleague's task has no edges and no tick and does not lift, their hours do not offer to add, and my task
dragged over their lane stays in mine. The server (`PlanningMode`) refuses whatever slips through, and the task goes
back.

**How it is built.**

- `plan/dragLogic.ts` — the arithmetic, pure and tested: where a block lands (`movedStart`), its length from an edge
  (`resizedEnd`, `resizedStart`), what a press or a draw makes (`pressed`, `drawn`), whose lane a point is over
  (`laneAt`), how the view follows a drag (`edgeScroll`), the keys (`keyStep`, `keyed`), the heights (`zoomOf`,
  `zoomStep`), which call a change makes and what is said (`writeOf`, `saidOf`, `undoable`), and where a task is drawn
  while its write is under way (`placeLanes`, `settle`).
- `plan/calendarGestures.ts` — one gesture at a time, followed on the window with pointer events (not HTML5 drag and
  drop, which gives no live position, no resize and nothing on a touch screen). It only listens, measures and reports.
- `plan/useCalendarWrites.ts` — the writes, for both pages: `move`, `update`, `create`, the sentence and Undo.
- `plan/TaskTray.tsx` — the chips that wait over the calendar (HTML5 draggable; the calendar takes the drop).
- `theme/time.css` — `time-cal*` (the cursors, the dashed slot being drawn, the ghost's lift, the grips) and
  `time-now-pill`. The grips are pseudo-elements without motion of their own; the ghost's lift is an element's
  animation, which the frame stops under reduced motion.

**The pages around it.** The Planner's day: the figures, the tray of what has no time, the calendar, then a row of
cards (worth a look, the AI review, the note and the pool). My day is wide now: quick add, the band of progress, the
figures, now / up next, two trays (without a time; overdue, each chip with "bring into today"), the calendar, then
the assistant with the briefing, heads-up, the pool, my week and the note as a row of cards. The week's grid keeps its
names and days in sight while it scrolls, marks today's column, and draws each task in its type's colour.

**With it** (the owner's "next steps or improvements"): Undo for what a hand changed; the keyboard's way to move and
resize; overdue work dragged straight onto an hour of today; and a figure's explanation (`ui/StatTile`'s `tip`) is a
bubble that a tap reaches on a phone, where it was a tooltip a phone never showed.

### How a task looks (2026-11-29, the same day)

The owner: "improve even more … tasks design and colours, make more modern, do not need rounded, maybe more rectangle,
or more apple clean design style … maybe also icons from tasks". **Frontend only.**

- **One look wherever a task is drawn** — the calendar's blocks, the chips of the trays, the week's grid. Since the
  owner's design of the same evening (see "The planner's own look" below) it is a card of glass: a wash of its type's
  colour that fades across it, that colour as its left edge and as its icon, a hairline of the colour around it,
  corners of 8 px, and its words in the page's own text colours (the title the text, the times the second text). The
  class is `time-task` (time.css); the colour reaches it as one variable, `--time-task`, set inline
  (`task/TaskGlyph.tsx` `taskTint`). The shares are the theme's — the wash 14 % fading to 6 % on the light page and
  16 % to 7 % on the dark, 22 % to 10 % / 11 % when the task is pointed at, focused or lifted, the icon 55 % / 80 %
  of the colour — and `theme/timeContrast.test.ts` holds the title and the times at 4.5:1 and the icon at 3:1 on
  both washes for every colour the settings offer (`COLOR_OPTIONS`) and for the grey of a task without a type.
- **Its icon**: `settings/settingsLogic.ts` `taskLookOf` — the icon of the task itself when it is one of the
  settings' tasks (a deep clean, a call), else its type's; always in the type's colour (a task without a type takes
  its own task's colour, and one that is neither the calm Custom look). On the calendar a running task shows its clock
  where the icon would be; a high-priority task wears a red flag after its title and a low one a green flag (a normal
  one none). The type's name is the block's tooltip, not a second line.
- **On the calendar** a card is the icon, the title and, from half an hour up, its times. Where the card has the
  room — 40 minutes or more at the usual height, with the lane to itself — the icon is 18 px and the ring that ticks
  it done a 28 px target; tasks that overlap, and short ones, keep the small icon and ring so a title still fits. The
  task in the hand keeps its look, with the stronger wash, a shadow and its colour as a ring.
- **Ticking and finished tasks** (the owner the same evening: "easier or larger option to mark done … show better
  which tasks done, no underlined … finished tasks as a stimul"): the mark is `ui/DoneMark` — an open ring that turns
  green and shows its tick as soon as it is pointed at or focused, and a filled green badge once the task is done. A
  finished card is **not faded and not struck through**: it keeps its type's edge and a breath of its colour and
  turns towards green (a green light across it, a green hairline, `time-task[data-done]`), its title whole. The task
  ticked a moment ago pops its badge and a green light runs across its card once (`time-done-sweep`; both stop under
  reduced motion). **A press shows at once**, ahead of the server's answer (`dragLogic.settleTicks` on the calendar,
  the same in a list's row): a slow answer never makes a tick feel ignored, and a press the server refuses goes back
  after eight seconds. The same badge marks a finished task in a tray's chip, in the week's grid and in a list's row
  (which turns green too). The shares (`--time-done-wash`, `-strong`) are pinned like the rest: title and times at
  4.5:1 on the green, the badge and its tick at 3:1.
- **In a list** (`task/TaskCard.tsx`: the pool, the backlog) a task is a flat row with corners of 8 px, its icon on a
  small square of its colour (`time-task-chip`) between the ring (a 32 px target) and the title.
- **Day / Week and the other choices of a view** (`ui/Tabs`) are one segmented control — a track with the chosen one
  filled — and the strip of a page's sections (`ui/SectionNav`) has squarer corners.

### The planner's own look (2026-11-29, from the owner's design)

The owner sent a picture of the Planner — deep navy with violet, a strip of figures, the calendar with the day's cards
beside it, a legend under it — and: "lets try to make in this style planner and colour scheme". **Frontend only.**

- **The colours.** The planner's palette (`TIME_SURFACES` in `workspace/theme/accent.ts`, the `[data-time]` tokens of
  time.css, pinned by `theme/timeContrast.test.ts`) is a deep navy with a violet cast in the dark theme and a cool
  near-white in the light. Its accent is **its own violet** (`TIME_ACCENT`, `#7c5cff`) for every organisation — the
  product's colour, like the AI's violet — and no longer the organisation's brand colour (`primary_color`), which
  every other workspace still wears. The "now" line and its pill are violet. To give the brand colour back, pass
  `data.accent` to `accentTokens` in `TimeShell.tsx` again.
- **The type.** Headings and figures are the text face, bold (`--a-font-display` is the text face under `[data-time]`,
  and `.font-a-display` is 700 there), where the other workspaces set them in the display serif.
- **The side panel** has a violet light at its foot, and the area a person is in is a violet pill (rules of time.css
  on the shared frame's `[data-rail]`; the frame itself is unchanged).
- **The Planner's day**: the figures are one strip (`ui/StatRow` `strip`) with a bar for what is done and for the
  team's load (`StatTile`'s `bar`); from 1280 px the calendar has a column beside it — the AI's review (with a violet
  light, `time-ai-feature`), worth a look, the day's note, the open pool — and below that width those cards go under
  it; under the calendar a legend (`plan/Legend.tsx`) names each type of the settings with its icon and the two
  priority flags. The calendar names the half hours beside the hours (from the usual height of an hour up), and a
  lane's head is the name over a short bar of the day's load with its figure.
- Nothing in the picture that the server does not answer was drawn: its "free slots" and "+8 % vs. last week" are not
  figures the planner has, and people's photographs are not kept (the lanes show initials).

## My day on one screen, the time picker and the menu's toggle (2026-11-30)

The owner, with three pictures of production: "1. modernize time pickup 2. make left side menu option to colapse 3. in
My day page improve layout, make it easier to manage, put planner in the center, some grids on the right, make it more
visual and easier to manage and see all kpi, tasks etc in one screen". **Frontend only.**

**My day's layout** (`today/TodayPage.tsx`). The page measures **itself**, not the window (`@container`, Tailwind's
container variants), so folding the menu away gives the day the room it frees:

| The page's own width | What it shows |
|---|---|
| under 60 rem (a phone, a narrow window) | one column, in reading order: what the day stands at, the calendar, the rest |
| 60 rem and more | the calendar in the centre, one column of cards (21 rem) on its right |
| 90 rem and more (about 1750 px of window with the menu open, 1570 px with it folded) | the cards as a grid 38 rem wide: the four figures in one row, the rest in two stacks |

- **What the day stands at** (`data-day-lead`, first beside the calendar): now at the venue as one line (the shared
  `PulseCard`'s `strip`), last week in short while the week is young, what is on or next with its Start, the band of
  progress (two rows now: the goal with what earns the next points, then the figures and the week's days), and the
  four figures as small tiles (`StatTile`'s `dense`: the icon beside the label, the figure, its bar under it — done
  of the day's tasks, and planned of the day's capacity; both the server's).
- **The day itself** (`data-day-main`, the centre): the quick add, what waits for an hour, and the calendar. Beside
  the cards it stays in sight while they scroll (`sticky`) and the calendar takes the window's height that is left,
  whatever waits over it (the column is as tall as the window allows and the calendar its `flex` remainder, through
  the `--day-cal-max` variable `DayTimeline`'s `maxHeight` reads).
- **The rest** (`data-day-more`): two stacks where the column is wide — heads-up with the AI's question box and
  briefing; my week with the day's note — each as tall as its own cards, then the pool across both.
- On a window of about 1900 × 980 everything but the pool's card is in the first screen once last week's recap is
  closed; on a laptop the calendar fills the window and the one column of cards scrolls beside it.

**The time picker** (`ui/TimeField.tsx`, rules in `ui/timePick.ts`). Every time of day in the planner — a task's
start (the form and the AI's drafts), a person's hours, the working day — is the planner's own field instead of the
browser's `<input type="time">`, which drew its list in the browser's colours and, by the browser's locale, in
twelve hours with AM and PM. The box takes a typed time in the usual ways ("930", "9:30", "14.30", "2pm") and the
arrow keys step it; under it a list offers the 24 hours as one grid (the working day's standing out) and the minutes
as another (every five, or every quarter where the field's step is one), so a time is two presses; "No time" clears a
field that may be empty. The list stays inside whatever clips it (the side panel, the window) and opens above the box
when there is only room there (`fitPop`). Always 24 hours, as the calendar writes them. `tokens.test.ts` refuses a
`type="time"` in the workspace.

**The menu's toggle** (`TimeShell.tsx`). Folding the side menu to its icons was only in the person's menu and in
Find; it is now a button at the start of the top bar (from 1024 px, where the side menu exists), which names what it
does and says whether the menu is open (`aria-expanded`). The choice is kept on the device as before (`time:look`).
The shared frame is unchanged: the button arrives through its `crumbs`.

### A press opens the New task form, and the date picker (2026-11-30, the same day)

The owner, with a picture of the browser's own calendar under the task form's Day: "when I click on calendar it will
open New task panel by default, not manually input, as mostly we will use type and task selection; also improve
calendar selection design". Frontend only.

**A press on the calendar.** Until now an empty hour pressed (or drawn on) put a small box on the calendar for a
title, and the whole form was a second press away (the sliders). Most tasks here are made from a type and one of its
tasks, which only the form offers, so the press now opens the form itself (`plan/DayTimeline.tsx`, `onCreate`): for
that day, that hour and that lane's person, with the types and their tasks at the top. A **press** hands over the
start only — the length is left empty, so the form offers what such a task usually takes and the server sizes one
saved without a length (`Learning::size()`), instead of a half hour nobody chose. A **drawn** slot hands over its
length too (`calendarGestures`' `onDraw(slot, drawn)`). The title box on the calendar, its "more options" and
`useCalendarWrites`' own create are gone: a new task has one writer in the workspace, the task form. Typing a task
for today in one line is still My day's box over the calendar.

**The date picker** (`ui/DateField.tsx`, rules in `ui/datePick.ts`). Every day chosen in the planner — a task's day,
the day a pool task is due by, a repeat's last day, the day a task is copied to, the AI's drafts, the Planner's own
day in its toolbar, the two ends of a period in Insights — is the planner's own field, in place of the browser's
`<input type="date">`, which drew its calendar in the browser's colours, wrote the day in the browser's habit
(11/30/2026) and started the week on the browser's day. The box is a button that says the day in words ("Mon, 30
Nov", with the year only when it is not this one); a press opens a month's page: six weeks from **Monday** (as the
planner's week), the chosen day filled in the accent, today ringed, the weekends and the days of the months beside it
quieter, a day that may not be chosen switched off (`min`, `max`). The month's title offers the year's twelve months
(the arrows then turn the year); under the days are Today and, where a day may be left out, "No day". From the
keyboard: the arrows move a day or a week, Home and End go to the week's ends, Page Up and Page Down turn a month
(with Shift, a year), Enter chooses, Escape closes the page and not the form around it. The page opens under its box,
kept inside whatever clips it, and above the box when there is only room there (`fitPop`, `ui/clip.ts`). `today` is
the venue's (`boot.venue.today`), never the browser's; every step is arithmetic on `YYYY-MM-DD` (`lib/dates.ts`).
In a toolbar it is a pill (`pill`). A field never sits inside a `<label>` (a press inside the page would count as a
press on the box): its name is `TipField`'s label by id, or an `aria-label`, which the field completes with the day.
In the task form, "No day" takes the hour with it, as the "No day yet" chip does. `tokens.test.ts` refuses a
`type="date"` (and `datetime-local`, `month`, `week`) in the workspace.

## The AI for any business, and the company profile every tool shares (2026-12-01)

The owner, with a picture of Teach the AI and its hotel examples: "Lets improve AI assistant and AI coach, check is it
works correctly … It will need to be universal for any industry not only hotels … we have a knowledge in CRM, AI
chatbot, content planner … so we fill all data once and then can use between tools, we can make some selections to use
same data or add new ones, and it could ask individual data to specific tool as well".

**One company profile.** A brand already had one profile shared between tools: `brands.crm_sales_profile`, written
only by `App\Services\Crm\SalesProfile`, with what HexaTech Content knows standing in where nobody typed, and the
fields a manager marked for customers read by the AI chatbot. The planner was the one tool that ignored it and asked
for "About the business" again. Now:

- `App\Services\Time\CompanyProfile` reads and writes that same profile for the planner (`GET|PUT admin/time/company`,
  a manager's, AccessMap key `admin/time/company`; no CRM area needed — an organisation may have bought the Time Planner
  alone). It shows the fields that describe the business (`FIELDS`: name, website, what it does, products and services,
  customers, markets, terms, what sets it apart, values) and leaves the selling-only ones to the CRM. A save sends only
  the fields changed, names the revision it read (409 `company_changed` when another tool saved meanwhile) and never
  touches which fields customers are told. Each save is on the audit record (`planner.company_profile`, field names
  only). Whose profile: the brand the request is for, else the organisation's main brand.
- **Selections**: `planner_ai_company` = `{use: [...]}` (a planner setting, written like the others through
  `PUT admin/time/settings/…`) says which of those fields the planner's AI reads; where nobody chose,
  `CompanyProfile::DEFAULT_USE` (what it does, offers, to whom, where, on what terms). The name always goes with the
  business; the website is never sent.
- **Only for the planner**: `planner_ai_context` keeps its three keys with a narrower meaning — `about` is *how the
  team works*, `rules` the rules plans must keep, `goals` what to aim for. What the business *is* belongs in the
  company profile.
- **Teach the AI** (`coach/CompanyCard.tsx`, `coach/KnowledgeSection.tsx`) opens with the company profile — the brand
  it is for, the other tools that read it, where each text comes from (typed, "From Content", "From the brand"),
  "Customers are told this" on a field the chatbot may quote, and a switch per paragraph for the planner's AI — then
  "For the planner only", the task types and tasks, and people. The profile saves on its own.

**One shape for every prompt.** `App\Services\Time\BusinessFacts::for()` is what the day plan, the week plan, the
assistant, the coach and the drafts are told: `business` = `{name, organisation?, kind?, company{…}, about, rules,
goals}` and, beside it, `type_notes` and `task_notes`. Before, the week plan's prompt said `business.rules` while the
facts held them at `business.business.rules`, the coach's facts nested the same way, and the day plan was sent the
knowledge without a word about it in its prompt. `kind` is the industry the organisation **chose**
(`explicit_industry`, in words: "real estate"), never the platform's default — an organisation that never chose was
"a hotel business" to the assistant. No prompt says "venue" or assumes a trade.

**What else was put right** while checking the assistant and the coach:

- A tool call the assistant's model wrote badly (a list where a day belongs) ended the person's turn with a server
  error; the model is now told the call could not be read and carries on (`PlannerAi::converse`).
- A turn that got no answer (the provider failed) left the question standing unanswered, and the next message went
  after it as a second question. The question now offers **Try again** (`AssistantPage`).
- **Draft with AI** for task types and tasks replaced notes and lengths a manager had set. The prompt now hands over
  what is set to be kept, and the form fills only what is empty (`withTypeDraft`, `withTaskDraft`); only rows a draft
  changed are marked to be read. The business draft writes what only the planner needs and is told not to repeat the
  company profile.
- **A day's note was unique across the whole platform** (`planner_day_notes.note_date`, from before organisations):
  the second organisation to write a note for a date was refused by the database. The index is now
  `(organization_id, note_date)` (migration `2026_12_01_100000`).
- Every example in the workspace that spoke of rooms, guests, check-ins or the front desk now speaks of no trade, in
  five languages (26 strings; the examples are a bakery's); English and Russian say "business" where they said
  "venue".

**Not in this release**: HexaTech Content does not read the shared profile back (it keeps its own, richer one, and
the shared profile reads *it*); the profile's AI capture from a website stays in the CRM.

## Brands in the planner (2026-12-01)

The owner: "Please make a brand selection on top, as some companies manage few brands and each of them have their
employees etc. We also manage FDS cards and Hexa Academy". Until this day nothing in the planner knew a brand: tasks,
people and settings were the organisation's, and every call said `brand_id=all`.

**What a brand is here.** With more than one brand, the top bar shows a switcher where the organisation's name stood
(`shell/BrandSwitcher.tsx`, `lib/brand.ts`; the choice is kept per device and named on every call; with one brand
nothing changes anywhere). "All brands" shows everything; a brand shows:

| | Under a brand | The rule |
|---|---|---|
| Tasks and templates | the brand's own, **and every one that has no brand** | `planner_tasks.brand_id`, `planner_templates.brand_id`; `PlannerTask` and `PlannerTemplate` use `BelongsToBrand` with `EVERY_BRAND_WHEN_EMPTY`: a task added while a brand is chosen is that brand's, one added under All brands (and everything from before) is every brand's |
| The day's note | the brand's own; under All brands the organisation's | `planner_day_notes.brand_id`, exact match (`PlannerController::dayNotes()`) |
| People | those whose planner profile names the brand, or names none | `staff.planner_profile.brands` (`PlannerProfiles`, a manager's, through `PUT admin/time/people/{user}`); `Team::people()` filters, and leaves out anyone the platform keeps to other brands (`brand_user`) |
| Task types, tasks, names without an account, what the AI is taught | the organisation's, or the brand's own | `App\Services\Time\PlannerSettings`: a brand **shares** the organisation's `crm_settings` rows (the default) or keeps **its own** set-up in `planner_brand_settings` (`BRAND_KEYS`); `PUT admin/time/brands/{brand}/setup` |
| The company profile | the brand's | it was the brand's already (`CompanyProfile`) |
| The working day, who plans, recognition, characters | the organisation's, for every brand | not in `BRAND_KEYS` |
| Levels, thanks | the person's, whatever brand is shown | `Levels` reads without the brand scope |

**Separating brands that were one planner.** An organisation that set the planner up before choosing brands has
everything "without a brand", so it shows under every brand. Three moves, all a manager's, separate it:

1. *People*: on a person's profile panel, the **Brands** chips (none = every brand). With a brand chosen, the Team
   page lists who is "not in this brand yet" with an **Add** button (`team/BrandControls.tsx`; the server sends them
   only then and only to a manager).
2. *Set-up*: Settings → **Brands** (`settings/BrandsSection.tsx`, there for a manager of several brands): **Shared** or
   **Its own** per brand. A brand that goes its own way starts from the organisation's set-up as it stands
   (`PlannerSettings::start`), so nothing is typed twice; sharing again keeps its own rows, unused, in case it returns.
3. *Work*: the same section counts the tasks and templates without a brand and gives them to one
   (`POST admin/time/brands/{brand}/adopt`, asked first: it is not undone with one press). What already has a brand
   is left alone.

Each of the three is on the audit record (`planner.brand_setup`, `planner.brand_adopt`; a profile save is not).

**Why the people are the planner's own list and not the platform's.** The platform's `brand_user` pivot is access
control for every tool: a person with rows there is refused the other brands in the CRM, the chats and Content, and
someone with exactly one is pinned to it. Assigning a person to a brand in the planner must not quietly take the CRM
away from them, so the planner keeps its own list — and still honours the pivot (someone kept to other brands is
never in this brand's team; someone kept to one brand opens the planner in it and is not offered All brands).

**Beside the workspace.** The full admin's own Planner uses the same models, so with a brand chosen in the full
admin's switcher its tasks, templates and day note are that brand's too (and what it adds there is that brand's). Its
task types stay the organisation's: a brand's own set-up is the workspace's. The CRM's day plan keeps showing the
organisation's planner assignments whatever brand it shows (`TeamDayPlan` reads without the brand scope).

## One Settings in the menu, and Help & guide (2026-12-01)

The owner: "improve bit menu, there are 2 settings, maybe need else some improvements to easier manage for users" and
"need to add well designed interactive easy to use help section, where users can understand more about and how
effectively use time planner". Frontend only.

**The menu** (`shell/nav.ts`). Daily work stands without a heading — My day, Planner, Backlog & pool — then three
groups instead of five: **Team** (Team & skills, Insights, Achievements, the last still gone when recognition is
off), **AI** (AI assistant, AI coach), **Set up** (Settings, Help & guide). The two "Settings" were the menu's
Settings area and the shared frame's quick preferences at the foot (theme, language, Full admin or the other
products), to which the planner also handed a link to the same page. The foot's menu is now named for what it holds —
**Appearance & language** — through two optional props of the shared `FrameFooter` (`settingsLabel`, `settingsIcon`;
every other workspace renders as before), and the planner no longer passes the duplicate link. The same went for
Help once Help & guide was an area of the menu: the frame's "Help & resources" at the foot would have been a second
Help (and, on a phone, the same link twice in one menu), so in the planner it is **Shortcuts & search** (`helpLabel`,
`helpIcon`, optional like the other two) and holds only the list of shortcuts and Find; the planner passes no `guide`.

**Help & guide** (`/time/help`, `time/help/`). One box at the top searches the guides (`?find=`, without regard to
case or accents) and, when the AI can be asked, hands the typed question to the assistant through its address. Four
sections, kept in `?tab=`:

- **Start here** — a manager's seven set-up steps, or a staff member's first things to try, with a progress figure
  and the next step marked. A step the planner can see for itself is ticked from the bootstrap and `usePeople()`
  (types, tasks, team, skills, first tasks); any other is ticked once it was opened from the page, kept only on the
  device (`time:help-tried`). No endpoint was added.
- **How to** — the guides, in five areas, three to five steps each, one open at a time (`?topic=`), each with a
  button to the page it speaks of (the assistant's guide hands over its own question). A manager's guides are not
  shown to a staff member; the Achievements guide only where recognition is on; the guide to brands only to a manager
  of several brands.
- **Work smarter** — eight habits that make the planner pay off, each with one button.
- **Shortcuts** — the keys and the calendar's gestures.

A guide never spells a button's name itself: its sentences carry `{{placeholders}}` filled from the bundles that name
the buttons (`HelpPage`'s `names`), marked `*…*` to stand out, so a guide says what the screen says in every
language. Every decision is pure in `help/helpLogic.ts`; the words are `time.help.…` (`help.<lang>.json`, 209 strings a
language), with their English fallbacks read from `help.en.json` through `help/words.ts`, never a second copy in code.

## The areas

| Area | Address | What it does |
|---|---|---|
| My day | `/time` | the calendar in the centre (quick add over it — type, With AI, Speak — and what waits for an hour as chips to drag onto it; drag to move, an edge to resize, press or draw an hour to add, tick to finish, Undo); beside it now at the venue, on now / up next with Start / Pause / Finish, the band of progress (daily goal, points, streak, place), the day's four figures with bars, heads-up, the assistant and AI briefing, my week, the day's note, from the pool (Take); "Plan my day with AI" |
| Achievements | `/time/wins` (`?tab=buddy|rules`, `?span=month|past`) | **My week**: my week's points, place and streak, each day as a bar, today's goal with my character, my level and what the next one unlocks; the ranking — this week's with the team's shared goal and the team's characters on its podium, this month's, the past weeks' podiums (each as far as the organisation shows it); my badges with the next one to go for; thanks. **Buddy**: the choice of a character and its outfit. **How it works**: how points are earned, the Monday email. A manager's way to Settings → Recognition. Not in the menu when recognition is off |
| Planner | `/time/plan` (`?date=`, `?view=week`, `?person=`, `?all=1`) | the day as one calendar the whole width, a lane per person (drag a task to another time or person, an edge to make it longer or shorter, press or draw an empty hour to open the New task form for it, tick to finish, drop untimed work on an hour, Undo; see "The day's calendar, worked by hand"), signals, AI review of the day, the day's note; the week as people × days (drag between cells; one press on a cell's empty space, or its "+ Add", adds a task for that person and day — always shown on a touch screen); "Plan the team with AI" (whoever may plan for others), "Plan my day with AI"; in the week view "Plan the team's week with AI", "Plan my week with AI" |
| Backlog & pool | `/time/backlog` (`?tab=mine|pool|team`) | my bucket, the open pool by horizon (take, plan for today or tomorrow), the team's buckets (manager) |
| Team & skills | `/time/team` | each person's hours, days, break, skills, preferred work, knowledge, shown experience and today's load; a manager edits the profile |
| AI assistant | `/time/assistant` (`?q=` asks at once) | ask about days, weeks, the pool and the team; an answer writes itself out, with what it looked at; proposed changes applied one by one or all at once, each with a way to its day; follow-ups; what the AI knows (a gauge) and every other AI tool; in the phone's top bar too |
| AI coach | `/time/coach` (`?tab=overview|durations|people|knowledge`, `?weeks=4|8|12|26`) | readiness, the period's figures, the AI strategy with one-press fixes, task lengths planned against real, people by type, Teach the AI (a manager's) |
| Insights | `/time/insights` (`?range=`, `?from=`, `?to=`, `?person=`, `?tab=`) | figures with the trend, people, work by type, weekday and hour, days, pool aging, signals, AI review of the period |
| Settings | `/time/settings` (`?tab=day|planning|recognition|types|tasks|templates|brands|account`) | the working day, who plans whose day (the planning mode), recognition (who sees the ranking, the daily goal, whether characters are shown), task types, tasks, templates (shared with the full admin) |
| Help & guide | `/time/help` (`?tab=start|how|smart|keys`, `?topic=`, `?find=`) | the first steps with what is already done, the guides step by step with a button to each page, the habits that make the planner pay off, the keys and gestures; a search over the guides, and the typed question handed to the AI assistant |

**The task form** (`task/TaskPanel.tsx`, 9 Nov round 3, the owner: "make something like we have before with icons, and
the tasks shown after type selection as a grid"): the full admin's drawer's pickers — the types as a grid of tiles with
their icons and colours (no type last, "Custom"), then the chosen type's tasks as a grid (a task tagged with types only
under those, an untagged one under every type), an amber dot on what fits the chosen person (their preferred work), the
templates as a list that opens above the types (`task/TaskPickers.tsx`, decisions in `task/taskFormLogic.ts`). Then the
title (focused; a task picked fills an empty one, never one the person typed; Enter adds), who, the day and the rest. "Add
& next" adds the task and keeps the panel open for the next one of the same day, person and type.

Find (⌘K / Ctrl K): add a task, add with AI, plan my day, plan the week (`/time/plan?view=week&ai=week`: the team's
week for whoever may plan for others, else mine), a person's day, the areas, and — for anything typed, three letters
or more — "Ask the AI: …", which opens the assistant with the question asked. Keys: N new task, A add with AI,
P Planner, B Backlog, ? shortcuts.

## Rules the code keeps (and the tests that keep them)

- **The gates**: every `admin/time/*` route carries `workspace:time`, every one but the bootstrap
  `feature:time_management` (`tests/Feature/TimeWorkspace/GateAndBootstrapTest.php`).
- **Reads write nothing; a plan writes nothing until applied** (`PlanTest`), a capture nothing (`CaptureReviewVoiceTest`).
- **The AI's lines are checked** (overlap moved, a person past their skills or without an account refused, unknown
  tasks dropped, before now moved) and the allowance stops it before the provider (`PlanTest`, `CaptureReviewVoiceTest`).
- **Another organisation's tasks never show or move** (`DayBoardTest`, `PlanTest`, `ClockAndInsightsTest`).
- **Days are the venue's** (Riga's 12:00 at 10:00 UTC; on-time judged in the venue's zone) (`DayBoardTest`,
  `ClockAndInsightsTest`).
- **The AI assistant** (2026-11-14): knowledge cleaned and saved by a manager only, learning and readiness figures,
  sizes, a staff member's own figures only (`KnowledgeLearningTest`); the week plan's checks, rules, reasons, dated apply
  and the planning mode (`WeekPlanTest`); the assistant's tools, checked proposals and refusals, the coach's strategy
  fixes and drafts (`AssistantCoachTest`); frontend `coach/coach.test.ts`, `coach/CoachPage.test.tsx`,
  `plan/plan.test.ts` (week lines, day load, which week).
- **The look and motion** (2026-11-28): `lib/motion.test.ts` (counts, reveals, bars, staggers), `assistant/Answer.test.tsx`
  (an answer's sources, changes, progress and follow-ups; the plan dialogs' parts; the gauge, the counting figure and the
  load bar), `coach/coach.test.ts` (`cutBlocks`, `sourcesOf`, `followUps`, `questionOf`, `applyProgress`,
  `durationBars`), `plan/plan.test.ts` (`planSummary`, `unplacedShown`), and the stylesheet's rules in `tokens.test.ts`.
- **Recognition** (2026-11-28): what a task and a day earn, late work, the day's cap, few long tasks, the streak, a
  task un-done, the venue's days, the ranking (shared places, this organisation only, accounts only), who sees it in
  each choice and a manager always, the badges, a manager's settings and their audit
  (`tests/Feature/TimeWorkspace/RecognitionTest.php`, on SQLite and PostgreSQL); frontend `wins/wins.test.ts` (the goal,
  the next step, badges, the podium, what is worth celebrating, the confetti, the area, the default words against the
  English bundle), `wins/WinsPage.test.tsx` (the band, the page in each choice, each celebration),
  `settings/SettingsPage.test.tsx`.
- **Buddies** (2026-11-28): the character by account for someone who never chose, a person's own choice and `none`,
  only an existing character and only for oneself, the rest of the profile kept and a manager's save keeping the
  choice, the organisation's switch (a manager's), another organisation untouched
  (`tests/Feature/TimeWorkspace/BuddiesTest.php`, on SQLite and PostgreSQL); frontend `wins/buddy.test.tsx` (which
  character, the mood of the day, the crown, each character in each mood as drawn), `wins/WinsPage.test.tsx` (the ring,
  the bubble, the podium and rows, the choice, the celebration's character and cameo), `settings/SettingsPage.test.tsx`.
- **Levels, outfits and the longer view** (2026-11-28, the second release): a level's floors and titles, experience by
  account or by name and this organisation's only, a task set back, the day's cap (`LevelsTest`); the two newer
  characters, the newest unlocked outfit worn until one is chosen, a locked one refused, a choice kept through a fallen
  level and a manager's save, nobody without a character dressed (`BuddiesTest`); the team's points and when a sum is
  not told, places gained and never lost, last week's winners, the month and the past weeks in each choice
  (`RecognitionTest`) — all on SQLite and PostgreSQL; frontend `wins/buddy.test.tsx` (every character in every outfit,
  the crown over a hat, `gearOptions`, `nextUnlock`, `gearInUse`), `wins/wins.test.ts` (`levelOf`, `teamView`,
  `recapOf`, `rankingTabs`, `pastWeeks`, the level's and the team's moments in `cheersBetween`), `wins/WinsPage.test.tsx`
  (the level strip, the picker's outfits, the team's strip, the month, the past weeks, the recap, the two new
  celebrations), `theme/timeContrast.test.ts` (what is worn against the page).
- **Thanks, a goal of one's own, the best day and the Monday email** (2026-11-29): a thank-you said and seen, the
  day's limit and the once-a-day rule with the index behind it, the venue's day, this team only, taking back, the Team
  player badge, recognition off (`ThanksTest`); a person's own goal and the best day (`RecognitionTest`); the email on
  the venue's Monday at 8 once a week, opt-in only, what each choice lets it tell, nothing to tell, the switch
  (`WeekEmailTest`) — on SQLite and PostgreSQL; frontend `wins/thanks.test.tsx` (the card, the panel, `noThanks`,
  `canSend`, `sayBody`), `wins/wins.test.ts` (`bestDay`, the two new moments, a changed goal), `wins/WinsPage.test.tsx`,
  `team/teamLogic.test.ts` (`ownGoal`).
- **The planning mode** on the full admin's planner endpoints and the workspace's, a manager's choice, `team` by default
  (`PlanningModeTest`, `SettingsTest`, `GateAndBootstrapTest`; frontend `time/lib/rights.test.ts`,
  `settings/SettingsPage.test.tsx`).
- **The module**: its own product, packages and access (`tests/Feature/AdminAccess/TimeModuleAccessTest.php`,
  `tests/Unit/Support/PlanModulesTest.php`, `tests/Feature/Auth/PlanModulesControllerTest.php`; frontend
  `pages/productSignup.test.ts`, `workspace/lib/landing.test.ts`).
- **Less copy, more icons** (2026-11-29): a page's sentence and a card's description are (i)s and never paragraphs, a
  tab's caption is its tooltip, a figure's fact stays beside it, an icon-only action is named, a labelled control's
  (i) sits outside its label, the bubble stays inside the page (`ui/ui.test.tsx`, `tipLeft`); no page uses the shared
  page header or a hint under a shared field (`time/tokens.test.ts`); Achievements' sections (`wins/wins.test.ts`
  `winsTabs`, `winsTab`; `wins/WinsPage.test.tsx`: the rules, the picker and the email each in their section, the
  badge that explains itself, the one to go for, the chips); signals that fold (`lib/lib.test.ts` `splitSignals`); My
  day, the Planner, Team, Settings, Insights (`today/TodayPage.test.tsx`, `team/TeamPage.test.tsx`,
  `settings/SettingsPage.test.tsx`, `insights/InsightsPage.test.tsx`).
- **The day's calendar by hand** (2026-11-29): every rule of a drag, a resize, a draw, the keys, the zoom, the call
  made, the sentence said and the override while a write is under way (`plan/dragLogic.test.ts`); the calendar's
  markup on both pages — one scrolling view, a block with its tick and its two edges, the keys said once, the trays
  before it — and a colleague's task without edges or a tick where everyone plans their own day
  (`today/TodayPage.test.tsx`); a figure's tip as a bubble and the line that offers Undo (`ui/ui.test.tsx` `queued`,
  `staysFor`). What a test that renders to a string cannot see — the gestures themselves — was checked in a browser.
- **How a task looks, and the planner's own look** (2026-11-29): a card's title and times at 4.5:1 and its icon at
  3:1 in every colour a venue can pick, both themes, both washes, and the palette equal to `TIME_SURFACES`
  (`theme/timeContrast.test.ts`); which icon and colour a task takes (`settings/settingsLogic.test.ts`
  `taskLookOf`); a card, a chip and a list row drawn from one variable with the icon and the flag, the strip of
  figures with its two bars, the day's column beside the calendar in its order, the legend, a lane's head, the half
  hours and the segmented control (`today/TodayPage.test.tsx`); the ring and the badge, a finished row and a
  finished chip without a strike (`ui/DoneMark.test.tsx`), and a finished card's contrast (`timeContrast.test.ts`).
- **The menu and Help & guide** (2026-12-01): the order and the groups, the area an address names, Help in Find
  (`shell`/`wins` tests, `find`); the foot's own name and icon without a second Settings, and every other workspace's
  foot unchanged (`workspace/shell/frameFooter.test.tsx`); which guides a reader is shown, the search, the first steps
  and what ticks them, the habits, the keys, and the page's markup for a manager and a staff member
  (`help/help.test.tsx`); every help key in all five bundles (`i18n/timeLocales.test.ts`).
- **Brands** (2026-12-01): the bootstrap's brands and the brand asked for, someone kept to one brand pinned and
  refused the other, a task that is a brand's or every brand's (and closed to the other brand), the brand's people
  with the offer to add the others, a brand's own set-up beside the organisation's (and back, and back again), what
  stays the organisation's, unbranded work given to a brand and nobody else's touched, a day's note per brand
  (`tests/Feature/TimeWorkspace/BrandTest.php`, on SQLite and PostgreSQL); the choice and its settling, the address
  that names it (`lib/brand.test.ts`); the Brands section's rules (`settings/settingsLogic.test.ts`); the switcher,
  the section and the Team controls as markup (`shell/BrandSwitcher.test.tsx`).
- **The AI for any business** (2026-12-01): the shared profile read and filled through its one writer (only the
  fields sent, the customers' fields untouched, a stale revision refused, the selling fields refused, on the audit
  record), the planner's choice of fields, what Content knows standing in, the business told to the assistant and the
  day plan in one shape with no default trade, a tool call that cannot be read answered, the business draft and its
  spend, a provider failure in our words, two organisations' notes for one day
  (`tests/Feature/TimeWorkspace/CompanyTest.php`, on SQLite and PostgreSQL); the profile's pure rules and drafts that
  fill only what is empty (`coach/coach.test.ts`); Teach the AI's markup (`coach/CoachPage.test.tsx`).
- **A press opens the form, the date picker** (2026-11-30): the month's six weeks from Monday, the months stepped
  without leaving the month landed in, where each key takes the day in focus, which days may be chosen and where the
  page opens, a day and a month written as dates in the person's language; the field's and the page's markup (the
  chosen day, today, the days outside the month, the days switched off, the one Tab stop, the twelve months)
  (`ui/datePick.test.tsx`); no browser date input anywhere (`tokens.test.ts`); Insights' period as two date fields
  (`insights/InsightsPage.test.tsx`).
- **My day on one screen, the time picker, the menu's toggle** (2026-11-30): what a typed time means, the minutes
  offered, the arrow keys, the working hours and where the list goes (`ui/timePick.test.tsx`, with the field's
  markup); no browser time input anywhere (`tokens.test.ts`, and `settings/SettingsPage.test.tsx` for the working
  day); My day's three parts in their order, their container classes and what each holds, and the dense figures
  (`today/TodayPage.test.tsx`, `ui/ui.test.tsx`).
- **Frontend**: only `a-*` and `time-*` classes, only the listed areas, nothing from another workspace
  (`time/tokens.test.ts`); every word in five languages (`time/i18n/timeLocales.test.ts`); palette pinned
  (`time/theme/timeContrast.test.ts`); decisions in pure functions with tests (`*Logic.ts`, `timeline.ts`).

## Changed beside the workspace

- `PlannerController::resolveWorkWindow` and `hhmmToMin` now call `App\Services\Time\WorkWindow` (the same rule, moved).
- `PlannerController::copyTask` leaves the clocked time out of a copy.
- `PlannerTask`'s saving hook stops a running clock when a task becomes done.
- `ChatInboxController::transcribe` calls `App\Services\Ai\SpeechToText` (the same rule and answers, moved).
- Migration `2026_11_09_100000_add_time_planner_columns` (three nullable columns).
- 2026-11-09, the module and the planning mode: AccessMap `admin/planner` and `admin/planner-presets` are product `time`
  (a full customer reaches every product as before); `PlannerController`'s writers ask `PlanningMode` (in `team` mode,
  the default, nothing changes for anyone).

- 2026-11-28, recognition: `DayBoard` asks `WorkWindow::capacityFor` for a person's working time (the same rule,
  moved, so recognition's "filled calendar" and the board's capacity cannot drift apart). The full admin's own Planner
  shows nothing of recognition.

## Known limits

- Recognition is read from the last 35 days of tasks on every request (20,000 rows at most, the newest first): a streak
  cannot be longer than that, and nothing is kept once a week is over except what the tasks themselves say (last
  week's place is worked out again each time).
- A celebration needs the page open: points earned while it was closed are simply there the next time, uncelebrated.
- The ranking counts people with an account; work given to a name without one earns nobody points.
- There are six characters and six outfits, drawn in the workspace's code; a new character is a kind in
  `Buddies::KINDS` with its drawing and its line of `RIG` in `wins/Buddy.tsx`, a new outfit a key of `Buddies::GEAR`
  with its drawing there and its name in the five bundles. A character has no memory: its mood is today's, read again
  with every answer.
- A level counts finished tasks, not their size or their points, and at most 15 of one day. Places gained "today" are
  worked out from the tasks as they stand now, so a task of an earlier day finished or set back today moves yesterday's
  places too. The past weeks go back eight weeks, and a week is judged as its tasks stand today.
- A thank-you cannot be edited, only taken back on its day; a manager cannot remove one (there is no moderation: the
  note is seen by its receiver alone). The Monday email goes to the address of the person's account and has no
  unsubscribe link of its own: it is switched off where it was switched on, on Achievements.
- An (i) and a tooltip need a pointer, the keyboard or a tap: a sentence in an (i) and a figure's `tip` show at a tap
  on a phone, but a plain tooltip (a tab's caption, an icon button's name, a figure that is a link) does not — a phone
  user reads the label and the icon, and a screen reader the name. Nothing a person needs in order to act is only in
  a plain tooltip.
- The calendar: a task from a tray dropped on an hour has no Undo (it had no place on the calendar to go back to; it
  is opened and its time cleared instead); Undo is offered for six seconds and only for the newest change. A task
  cannot be dragged to another day from the day's calendar (the week's grid does that), nor to "nobody" unless
  nobody's lane is drawn (it is, once a task with a time has nobody). On a touch screen only the lower edge resizes
  by an obvious grip; a very short task is drawn at least 22 pixels tall so it can still be held. The gestures
  themselves were checked in a real browser when they were built (44 checks, listed in the handoff of 29 November);
  that script is not in the repository, and the unit tests, which render to a string, cannot see a drag.
- The (i)'s bubble is drawn under its button and can run off the bottom of a short window (the page scrolls to it).
- Last week in short is closed per device: a person who closes it on a phone still sees it on a computer.
- The team's moment is celebrated only in a planner that is open when the answer arrives (within a few minutes of the
  task that did it); anyone who opens it later finds the strip gold and no celebration.

- The planning mode is chosen in the Time Planner's Settings only; the full admin's Settings → Planner does not show it
  (its Planner follows it, and says the server's sentence when a change is refused).

- The assistant's conversation lives in the browser's session (it is not kept on the server); a new tab starts afresh.
- Learning needs finished work, and real lengths need clocked work (3 per type or task); until then the planned length
  stands in and the coach says so.
- A week plan places at most 120 tasks (`WeekPlanner::MAX_TASKS`: the days' own untimed work first, then the pool,
  backlogs and overdue work, each read 300 at most).
- The full admin's own Planner does not show clocked time yet (its Stats count planned minutes as before).
- Planning reads at most 60 tasks per plan, a period at most 92 days, overdue work 30 days back.
- The AI and voice need the server's `ANTHROPIC_API_KEY` and `OPENAI_API_KEY`; without them the rules plan and the
  microphone is hidden.
