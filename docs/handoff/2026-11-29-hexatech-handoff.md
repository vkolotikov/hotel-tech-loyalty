# HexaTech handoff — 29 November 2026 (Time Planner: thanks and the Monday email; less copy, more icons; the calendar by hand; how a task looks)

Six rounds on this day (the fifth gave the planner its own violet look from the owner's design, the sixth a larger
tick and a finished task that looks finished): the fifth on the Time Planner's recognition (below), after it a round over the whole
workspace's copy and layout ("The second round of the day"), then the day's calendar redone to be worked by hand
("The third round of the day"), and last the tasks themselves redrawn ("The fourth round of the day", further down,
which names what production is). The four before them (the AI's look and motion,
recognition, buddies, levels) are in `2026-11-28-hexatech-handoff.md`; set-up, test baselines and the deploy recipe
are as that file and `docs/landing-page-builder.md` §6 describe. Branch `ccr-e74852c3-mco7tm`. Runbook:
`docs/time-planner-workspace.md`, "Thanks, a goal of one's own, the best day and the Monday email (2026-11-29)"; the
code rules are a bullet of `CLAUDE.md`'s Time Planner section.

## The owner's request

"Lets do next steps or improvements" — after the levels round had named what it left for later: a summary by email, a
daily goal per person, thanks between colleagues, and the full admin's own Planner.

## What was built

- **Thanks between colleagues** (`App\Services\Time\Thanks`, new table `planner_thanks`): a colleague, a reason out
  of five, a few words if one likes. Kept as said and worth no points; three a day at most and one a day to the same
  colleague; the sender can take one back on its day. Three received in a week earn a new badge, Team player. On
  Achievements: a Thanks card and a panel to say one.
- **A daily goal of one's own**: a manager may give a person their own goal in their planner profile (Team → the
  person → Daily goal), for a part-timer or for work that comes in few long tasks; everyone else keeps the
  organisation's.
- **The best day**: the best day of the last five weeks, to beat — named on Achievements, and celebrated when today
  passes it. Read from the tasks, like everything but thanks.
- **The Monday email**: last week in short, to a person who switched it on themselves on Achievements — **off by
  default**, sent on the venue's Monday at 8, once a week, telling only what the organisation's choice lets that
  person see. `php artisan time:send-week-email`, scheduled hourly.
- **A hello to the character**: a tap on it makes it hop. Nothing is sent or kept.

## Decisions worth knowing

- A thank-you is stored, the first thing of recognition that is: a person wrote it, so it cannot be read from the
  tasks. Points, levels, badges and places are still read each time and nothing of them is kept.
- A thank-you is worth no points. With points it would be traded; without them it means what it says.
- Only the receiver reads a thank-you's note. A manager sees no more than anyone and cannot remove one.
- The email is each person's own choice, not the organisation's, and nobody gets one who did not ask: a release that
  starts sending mail to every staff member of every customer is not something to do unasked.
- The full admin's own Planner is still unchanged: its rule needs the owner's say-so for that screen in particular.

## Checks (this container, 29 November)

- **PHP**: `tests/Feature/TimeWorkspace/` **109 passed** (1,083 assertions) on SQLite and on PostgreSQL (the test
  database migrated first: the new migration runs clean) — new `ThanksTest` (7) and `WeekEmailTest` (5), two more in
  `RecognitionTest`; AdminAccess 95, Planner 59, CrmWorkspace 196; Larastan clean on the Time code, the command, the
  mailable and the model.
- **Frontend**: `tsc -b` clean; lint baseline passed (1,377 legacy, none new); **Vitest 505 files / 7,550 tests** (new
  `wins/thanks.test.tsx`; additions in `wins/wins.test.ts`, `wins/WinsPage.test.tsx`, `team/teamLogic.test.ts`); every
  word in five languages, the email's in `lang/<locale>/time_week.php`.
- **Real browser** (the Riga demo, migrated; 1440 Dark, 390 Light): a manager says thanks to a staff member (the panel
  will not send until a colleague and a reason are chosen); she finds it on her page with its note; she says three
  herself and is stopped at the day's limit, takes one back and has one more; the best day to beat under last week's
  line; a tap on her character (it hops, a heart floats up); the Monday email switched on; her manager gives her a
  goal of two in her profile and her ring and the rule's sentence follow. The email built for her from the demo's
  data, rendered (English and Russian) and sent through the log mailer by the command (`sent=1`), and not again
  without `--force`. No console error, failed request or sideways scroll at 390 px.

## Deploy (29 Nov, 08:52 UTC)

- Production **33a37b3e** by the source-patch recipe on `origin/main` **20a1d6b2** (its CI green; nothing landed while
  the round was built): source patch **ab624a1c** — the merge-base `20a1d6b2` to the branch's **ea9547a9**, 60 files
  (18 added, 42 changed, none deleted: `frontend/src/time/**`; `Thanks`, `WeekEmail`, `Recognition`,
  `PlannerProfiles`, the workspace's controller; the command, the mailable and its template, `lang/*/time_week.php`;
  the `PlannerThanks` model and two casts on `User`; `routes/api.php` and `routes/console.php`; the tests; the
  runbook, `CLAUDE.md` and the handoffs). Parity: the artifact's source equals the branch tip, file for file. Fresh
  build **33a37b3e**.
- **One migration**, `2026_11_29_100000_add_planner_thanks_and_week_email` (a new table, two columns on `users` with
  defaults; nothing existing is changed). It ran clean on the PostgreSQL test database and on the demo's. On
  production it runs with the deploy; from outside only the endpoints can be seen answering (below), not the table.
- **On the artifact**: the scoped PHP sweep — **8,094 passed, none failed** (82 runs); every suite with the last
  release's counts but TimeWorkspace (109, fourteen more) and a few more assertions in AdminAccess (the new routes),
  CrmWorkspace and Loyalty (their scans read the new rules and migration); TimeWorkspace 109 again on PostgreSQL;
  `tsc -b` clean; lint baseline passed; **Vitest 505 files / 7,550 tests**; `npm run build`; the built SPA served by
  `php artisan serve`: the Thanks card, a thank-you said by the manager and found by the staff member with her badge
  at 1 of 3, the tap on the character, the email switched on, the goal field in a person's profile, the best day,
  the earlier rounds' pages; `php artisan schedule:list` names `time:send-week-email` at minute 7 of every hour.
- **Live by content** (08:56 UTC, three minutes after the push): `index-DcUxPBKM.js` → `TimeApp-Bc9WfvR2.js` →
  `WinsPage-HFK_scFM.js`; the planner's chunks hold `data-say-thanks`, the calls `time/thanks` and `time/week-email`,
  `data-best`, `data-own-goal` and `team_player`; `index-Bu48a0GS.css` holds `time-buddy-poke` and thirty `time-*`
  keyframes (twenty-nine before); `/time`, `/time/wins`, `/time/team`, `/time/settings`, `/time/assistant`,
  `/time/register` 200; `GET` and `POST api/v1/admin/time/thanks` and `PUT …/week-email` 401 without a login (`thanks`
  was 404 before the release); `hexa-academy` 200, its kit 64,577 bytes.
- The branch was brought up to main again by a merge (its tree main's own), so the **next source-patch baseline** is
  `git merge-base origin/main HEAD` = `33a37b3e`.
- CI on 33a37b3e: https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/46244637877 — **green** (09:09 UTC, the
  whole run: the SQLite shards, PostgreSQL 18 with every migration, Larastan, the SPA on both Nodes, the audit).

## What the owner does by hand

Nothing. The scheduler picks the new command up with the deploy. Each person switches the Monday email on for
themselves on Achievements; a manager gives a person their own daily goal on Team.

## The second round of the day: less copy, more icons

The owner: "Can we try to minimize copy in planner, make it easier to use more logical, no need unnecessary
descriptions etc. more icons minimal copy great modern clean user friendly design". Runbook:
`docs/time-planner-workspace.md`, "Less copy, more icons (2026-11-29)"; the code rule is a bullet of `CLAUDE.md`'s Time
Planner section. **Frontend only**: no server file, no migration, no figure and no rule changed.

### What changed

- **A sentence of explanation is an (i)** (`time/ui/InfoTip`): a page's `line`, a card's `description`, a field's and
  a switch's hint. Named with the sentence for a screen reader; shown on hover, on focus and at a tap; kept inside the
  page on a phone (`ui/tipLogic.ts`). What stays in sight beside a title is data (the day shown, a count).
- **One row for a page's header** with the area's icon (`ui/Page`); **sections as one strip of tabs**
  (`ui/SectionNav`); **compact figures** (`ui/StatTile`, `StatRow`); **icon-only actions with their names**
  (`ui/IconButton`); a long list of signals folds after four (`ui/SignalList`).
- **Achievements in three sections** — My week, Buddy, How it works (`?tab=`) — half as tall; badges as medals that
  say how they are earned when pointed at, focused or tapped, the one to go for named above them.
- **Team & skills**: a person's card is six icon rows instead of six headed blocks; edit and "plan their day" are icons.
- **My day, the Planner, Backlog, Insights, the AI assistant and coach, Settings and the plan, capture and task
  dialogs**: descriptions into (i)s, fragments into tooltips, empty cards gone, footnotes into the toolbar's (i).

### Measured

Visible words over the nineteen pages of the tour, counted the same way before and after in a browser (text a person
sees): **5,449 → 2,703 (−50 %)**. Achievements 657 → 238 (2,496 → 1,384 px tall), Team & skills 745 → 327 (2,156 →
1,413 px), AI coach 279 → 99, AI assistant 203 → 81, the Planner's day 340 → 198, My day 281 → 184, Backlog 120 → 56,
Insights 376 → 270, Settings' sections 109–274 → 15–100.

### Checks (this container, 29 November)

- **Frontend**: `tsc -b` clean; lint baseline passed (1,377 legacy, none new); **Vitest 506 files / 7,575 tests**
  (505 / 7,550 before): new `time/ui/ui.test.tsx` (the (i), the page, the card, the tabs, the figures, the icon
  button, the fields), a sweep rule in `time/tokens.test.ts` (no shared page header, no hint under a shared field),
  `winsTabs` / `winsTab`, `splitSignals`, `stripScroll`, and the page tests brought to the new layout. Every word in
  five languages: 45 short strings new, the strings no longer said anywhere removed from all five.
- **Real browser** (the Riga demo): 40 checks of the tooltips, tabs, folds and icon actions (wide dark as a manager;
  a phone at 390 px, light, by touch; a staff member with reduced motion; wide light) and 13 of the plan, capture and
  task dialogs and the tab strip on a phone — all pass; no console error, failed request or sideways scroll. The
  trimmed pages opened in German, Spanish, French and Russian at 1440 and 390 px: nothing cut, no key shown, nothing
  over the edge (two fixes came of it: a short label for a person's hours row, and page titles that take two lines
  on a phone).
- **PHP**: untouched; the scoped sweep ran on the deploy artifact as the recipe asks.

### Deploy (29 Nov, 11:08 UTC)

- Production **f2834478** by the source-patch recipe on `origin/main` **33a37b3e** (its CI green; nothing landed while
  the round was built): source patch **e6a73e32** — the merge-base `33a37b3e` to the branch's **650455da**, 105 files
  (6 added, 99 changed, none deleted: `frontend/src/time/**`, and the runbook, `CLAUDE.md` and this handoff). Parity:
  the artifact's source equals the branch tip, file for file. Fresh build **f2834478**. **No migration, no server
  file.**
- **On the artifact**: the scoped PHP sweep — **8,094 passed, none failed** (82 runs), every suite with the last
  release's counts and assertions (nothing on the server changed); `tsc -b` clean; lint baseline passed; **Vitest 506
  files / 7,575 tests**; `npm run build`; the built SPA served by `php artisan serve` passed the same 40 + 13 browser
  checks as the working tree (the tooltips, tabs, folds, icon actions, dialogs, a phone, a staff member).
- **Live by content** (11:12 UTC, under four minutes after the push; the same at 13:11): `index-Dagncmuz.js` →
  `TimeApp-DS7GsRE-.js`; `WinsPage-iBcAfdbr.js` holds `data-next-badge` and `data-last-week`,
  `PlanPage-DeymQCL7.js` `data-show-off` and `data-pool-link`, `TeamPage-B_OyvcCZ.js` `data-every-day`,
  `SignalList-G0LcMom_.js` `data-signals`, `Page-DdyrFhTK.js` `data-page-fact`, `InfoTip-BgiodjWB.js` the (i);
  `index-E69neX8T.css` holds the (i)'s hover rule and the same thirty `time-*` keyframes; `/time`, `/time/wins`,
  `/time/wins?tab=rules`, `/time/team`, `/time/plan`, `/time/settings`, `/time/assistant`, `/time/coach`,
  `/time/register` 200; `api/v1/admin/time/bootstrap`, `…/recognition`, `…/thanks` 401 without a login;
  `hexa-academy` 200, its kit 64,577 bytes.
- The branch was brought up to main again by a merge (its tree main's own), so the **next source-patch baseline** is
  `git merge-base origin/main HEAD` = `f2834478`.
- CI on f2834478: https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/46255779500 — **green** (11:25 UTC,
  the whole run: the SQLite shards, PostgreSQL 18 with every migration, Larastan, the SPA on both Nodes, the audit).

Nothing for the owner to do by hand: the change is what the screens say and show.

## The third round of the day: the calendar, worked by hand

The owner: "1. Lets do next steps or improvements, 2. and lets improve look of calendar itself and my day plan so it
will be better design and more easier to add, change, move tasks, increase or decrease timing by drag and drop etc.
some fancy, modern easy to use way and also full width please". Runbook: `docs/time-planner-workspace.md`, "The day's
calendar, worked by hand (2026-11-29)" (the table of gestures and the calls they make); the code rule is a bullet of
`CLAUDE.md`'s Time Planner section. **Frontend only**: no server file, no migration, no rule changed — the full
admin's own `planner/tasks` calls already took everything the calendar now writes.

### What changed

- **One calendar for the Planner and My day** (`plan/DayTimeline.tsx`, rewritten): its own scrolling view the whole
  width, names and hours kept in sight, lanes that fill the width, each person's load a line under their name, the
  present time a pill with its line, opening an hour before now, three heights of an hour kept on the device.
- **By hand**: drag a task to another time or person (a ghost follows with the new time); drag its lower or upper
  edge to make it longer or shorter; press an empty hour, or draw a length on it, and type the title in place (the
  sliders open the whole form); tick a task done; drop a chip from a tray onto an hour; Alt + arrows move, with Shift
  resize; a finger resting on a task picks it up; Escape lets go. Quarters of an hour throughout.
- **Undo**: a move or a new length is said in a line with Undo, which puts the task back by the same call.
- **My day is wide**, the calendar its centre: what has no time and what is overdue wait over it as chips (an overdue
  one goes onto an hour of today by a drag, or into today as it is by its button), the rest is a row of cards under
  it. **The Planner's day** is laid out the same way. **The week's grid** keeps names and days in sight, marks today
  and draws tasks in their type's colour.
- **A figure's explanation reaches a phone**: `ui/StatTile`'s `tip` is a bubble on hover, focus and tap (it was a
  tooltip a phone never showed — the first item of the last round's "left open").
- New files: `plan/dragLogic.ts` (+ test), `plan/calendarGestures.ts`, `plan/useCalendarWrites.ts`,
  `plan/TaskTray.tsx`. 25 strings new in five languages, 5 no longer said removed.

### Checks (this container, 29 November)

- **Frontend**: `tsc -b` clean; lint baseline passed (1,377 legacy, none new); **Vitest 507 files / 7,600 tests**
  (506 / 7,575 before): new
  `plan/dragLogic.test.ts` (16: every rule of a drag, a resize, a draw, the keys, the zoom, the call and the sentence,
  the override while a write is under way), the page tests for the calendar's markup on both pages and for a
  colleague's task where everyone plans their own day, the figure's bubble, the Undo line's rules.
- **Real browser** (the Riga demo, a seeded day of 19 tasks): **44 checks** of the calendar by hand — a manager on
  the Planner (move in time with the ghost and the toast, Undo; to another person, Undo; longer by the lower edge,
  Undo; earlier by the upper edge; Escape; a press that opens; Alt + Down, Alt + Shift + Down; draw 13:00–14:30 and
  type a title; a press for half an hour; Escape; "more options" into the form; tick; a tray chip onto 16:30; zoom
  kept; names sticky), My day (move, Undo, an overdue task onto 18:00 today, a title typed on 12:00), a staff member
  where everyone plans their own day, light theme (a colleague's task has no edges and does not move; mine dragged
  over a colleague stays mine; their hours offer no add), a phone at 390 px by touch (long-press moves a task; the
  lower grip shows), reduced motion (the ghost does not animate) — all pass, each write confirmed from the API, no
  console error, failed request or sideways scroll. The last round's 40 + 13 checks pass on the new layout. German,
  Spanish, French and Russian at 1440 and 390 px on My day, the Planner's day and week: nothing over the edge, no key
  shown; a figure tapped on a phone shows its bubble inside the screen.
- **PHP**: untouched; the scoped sweep ran on the deploy artifact as the recipe asks.

### Deploy (29 Nov, 14:12 UTC)

- Production **bc327b06** by the source-patch recipe on `origin/main` **f2834478** (its CI green; nothing landed while
  the round was built): source patch **39b41e33** — the merge-base `f2834478` to the branch's **f5dd0ae3**, 31 files
  (5 added, 26 changed, none deleted: `frontend/src/time/**`, and the runbook, `CLAUDE.md` and this handoff). Parity:
  the artifact's source equals the branch tip, file for file. Fresh build **bc327b06**. **No migration, no server
  file.**
- **On the artifact**: the scoped PHP sweep — **8,094 passed, none failed** (82 runs), every run's line the same as
  the last release's (nothing on the server changed); `tsc -b` clean; lint baseline passed; **Vitest 507 files /
  7,600 tests**; `npm run build`; the built SPA served by `php artisan serve` passed the 44 checks of the calendar by
  hand and the last round's 40 + 13.
- **Live by content** (14:16 UTC, under four minutes after the push): `index-CZdsqytE.js` → `TimeApp-D4h_yBAW.js`;
  `useCalendarWrites-BdafM-B2.js` (the calendar's chunk) holds `data-ghost`, `data-handle`, `data-draft` and
  `data-tray`, `TodayPage-DWZ3RIId.js` `data-to-today`, `PlanPage-D7HJdReW.js` `data-week-grid` and `data-pool-link`,
  `StatTile-E5FBM1ja.js` `data-stat-tip`; `index-BUWn9JYG.css` holds `time-cal-ghost`, `time-cal-handle` and
  `time-now-pill` and thirty-one `time-*` keyframes (the ghost's lift is the new one); `/time`, `/time/plan`,
  `/time/plan?view=week`, `/time/wins`, `/time/team`, `/time/settings`, `/time/assistant`, `/time/coach`,
  `/time/register` 200; `api/v1/admin/time/bootstrap`, `…/time/today`, `api/v1/admin/planner/tasks` 401 without a
  login; `hexa-academy` 200, its kit 64,577 bytes.
- The branch was brought up to main again by a merge (its tree main's own), so the **next source-patch baseline** is
  `git merge-base origin/main HEAD` = `bc327b06`.
- CI on bc327b06: https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/46271553560 — **green** (14:28 UTC, the
  whole run).

Nothing for the owner to do by hand: the change is what the calendar looks like and what a hand can do on it.


## The fourth round of the day: how a task looks

The owner: "Improve even more tabs - tasks design and colours, make more modern, do not need rounded maybe more
rectangle, or more apple clean design style, colors or smth. Maybe also icons from tasks or smth". Runbook:
`docs/time-planner-workspace.md`, "How a task looks (2026-11-29, the same day)"; the code rule is a bullet of
`CLAUDE.md`'s Time Planner section. **Frontend only**: no server file, no migration, no word added or removed.

### What changed

- **A task is a flat block** in a wash of its type's colour, with that colour as its left edge and as its words —
  no outline, no shadow, corners of 5 px — on the calendar, in the trays' chips and in the week's grid (one class,
  `time-task`, one variable, `--time-task`). The words are held at 4.5:1 on the wash in both themes for every colour
  the settings offer.
- **Every task shows an icon**: its own task's when it is one of the settings' tasks, else its type's
  (`settingsLogic.taskLookOf`). The type's name moved from the block's second line to its tooltip; the tick moved to
  the block's top-right corner.
- **A task in a list** (the pool, the backlog) is a flat row with its icon on a square of its colour.
- **Day / Week and the other view choices** are a segmented control; the strip of a page's sections is squarer.

### Checks (this container, 29 November)

- **Frontend**: `tsc -b` clean; lint baseline passed (1,377 legacy, none new); **Vitest 507 files / 7,605 tests**
  (7,600 before): the contrast
  of a task's words on its two washes over the fifteen colours and the grey, in both themes; `taskLookOf`; the flat
  block, chip and row and the segmented control in the page tests.
- **Real browser** (the Riga demo): the 44 checks of the calendar by hand, the earlier 40 + 13, and German, Spanish,
  French and Russian at 1440 and 390 px — all pass on the new look; looked at in both themes on My day, the
  Planner's day and week and the pool.
- **PHP**: untouched; the scoped sweep ran on the deploy artifact as the recipe asks.

### Deploy (29 Nov, 14:54 UTC)

- Production **39b64b0a** by the source-patch recipe on `origin/main` **bc327b06** (its CI green; nothing landed while
  the round was built): source patch **7308ffcb** — the merge-base `bc327b06` to the branch's **0620927c**, 15 files
  (1 added, 14 changed, none deleted: `frontend/src/time/**`, and the runbook, `CLAUDE.md` and this handoff). Parity:
  the artifact's source equals the branch tip, file for file. Fresh build **39b64b0a**. **No migration, no server
  file.**
- **On the artifact**: the scoped PHP sweep — **8,094 passed, none failed** (82 runs), every run's line the same as
  the last release's; `tsc -b` clean; lint baseline passed; **Vitest 507 files / 7,605 tests** (7,600 before);
  `npm run build`; the built SPA served by `php artisan serve` passed the 44 checks of the calendar by hand and the
  earlier 40 + 13.
- **Live by content** (14:57 UTC, under four minutes after the push): `index-DucBSx0p.js` → `TimeApp-CpuyS1z1.js`;
  `TaskCard-BahiWoTU.js` holds `data-task-icon` and `time-task-chip`, `Tabs-YIy4HlRp.js` `data-segmented`,
  `useCalendarWrites-B6qWBHoj.js` (the calendar's chunk) `data-ghost`; `index-BW1vpnqM.css` holds `time-task-chip`,
  the shares `--time-task-wash: 16% / 24%` and `--time-task-ink: 44% / 55%`, no `time-block` any more, and the same
  thirty-one `time-*` keyframes; `/time`, `/time/plan`, `/time/plan?view=week`, `/time/wins`, `/time/team`,
  `/time/settings`, `/time/assistant`, `/time/coach`, `/time/register` 200; `api/v1/admin/time/bootstrap`,
  `…/time/today`, `api/v1/admin/planner/tasks` 401 without a login; `hexa-academy` 200, its kit 64,577 bytes.
- The branch was brought up to main again by a merge (its tree main's own), so the **next source-patch baseline** is
  `git merge-base origin/main HEAD` = `39b64b0a`.
- CI on 39b64b0a: https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/46275377310 — **green** (15:13 UTC, the
  whole run).

Nothing for the owner to do by hand.

## The fifth round of the day: the planner's own look, from the owner's design

The owner sent a picture of the Planner (deep navy with violet) and: "lets try to make in this style planner and colour
scheme etc." Runbook: `docs/time-planner-workspace.md`, "The planner's own look (2026-11-29, from the owner's design)"
and the rewritten first bullet of "How a task looks"; `CLAUDE.md`'s Time Planner section says the same in its first
bullet and in "How a task looks". **Frontend only**: no server file, no migration.

### What changed

- **Colours**: the planner's palette is deep navy with a violet cast (dark) and a cool near-white (light); its accent
  is its own violet (`TIME_ACCENT`) for every organisation, no longer the organisation's brand colour. Headings and
  figures are the text face, bold. The side panel has a violet light and the current area is a violet pill.
- **The Planner's day** follows the picture: one strip of figures with bars for done and for load; the calendar with
  a column beside it from 1280 px (AI review, worth a look, note, pool); a legend of the types and the priority
  flags under it; half hours named; a lane's head with its load bar; the "now" line violet.
- **A task** is a card of glass: a fading wash of its type's colour, the colour as edge and icon, the words in the
  page's text colours, corners of 8 px; a high or low priority is a flag after the title.
- **Left out on purpose**: the picture's "free slots" and "+8 % vs. last week" (the server has no such figures) and
  people's photographs (not kept); its extra menu entries (Team schedule, Resources, Projects, Automations) are areas
  the planner does not have.
- One shared file changed beside the workspace: `frontend/src/workspace/theme/accent.ts` (`TIME_SURFACES`, the new
  `TIME_ACCENT`); the other workspaces' palettes and the frame are untouched. 3 strings new in five languages.

### Checks (this container, 29 November)

- **Frontend**: `tsc -b` clean; lint baseline passed (1,377 legacy, none new); **Vitest 507 files / 7,606 tests**
  (7,605 before): the palette against `TIME_SURFACES` and every text pair in it, a card's title, times and icon over
  the fifteen colours and the grey in both themes, and the page tests for the strip, the column, the legend, the
  lane's head, the half hours and the flags.
- **Real browser** (the Riga demo): 46 checks of the calendar by hand (the 44, and that the calendar and its column
  fill the width, the figures are one strip and violet is the accent), the earlier 40 + 13, and German, Spanish,
  French and Russian at 1440 and 390 px — all pass; every page of the tour opened without an error or a sideways
  scroll; looked at in both themes.
- **PHP**: untouched; the scoped sweep ran on the deploy artifact as the recipe asks.

### Deploy (29 Nov, 16:30 UTC)

- Production **efc10893** by the source-patch recipe on `origin/main` **39b64b0a** (its CI green; nothing landed while
  the round was built): source patch **1e7601da** — the merge-base `39b64b0a` to the branch's **aedcc2d3**, 20 files
  (1 added, 19 changed, none deleted: `frontend/src/time/**`, `frontend/src/workspace/theme/accent.ts`, and the
  runbook, `CLAUDE.md` and this handoff). Parity: the artifact's source equals the branch tip, file for file. Fresh
  build **efc10893**. **No migration, no server file.**
- **On the artifact**: the scoped PHP sweep — **8,094 passed, none failed** (82 runs), every run's line the same as
  the last release's; `tsc -b` clean; lint baseline passed; **Vitest 507 files / 7,606 tests**; `npm run build`; the
  built SPA served by `php artisan serve` passed the 46 checks of the calendar by hand and the earlier 40 + 13.
- **Live by content** (16:33 UTC, under four minutes after the push): `index-BJAuXIbV.js` → `TimeApp-C9Xv2GZq.js`;
  `useCalendarWrites-BDXiZZuP.js` (the calendar's chunk) holds `data-half`, `data-ghost` and `data-task-icon`,
  `StatTile-I9piR65h.js` `data-stat-strip`, `TaskCard-BhJrlaGn.js` `time-task-chip`, `Tabs-YIy4HlRp.js`
  `data-segmented`; `index-D6WsCTiT.css` holds `time-ai-feature`, the strip's rules and the shares
  `--time-task-wash: 14% / 16%`, `--time-task-wash-2: 6% / 7%`, `--time-task-ink: 55% / 80%`, and the same thirty-one
  `time-*` keyframes; `/time`, `/time/plan`, `/time/plan?view=week`, `/time/wins`, `/time/team`, `/time/settings`,
  `/time/assistant`, `/time/coach`, `/time/register` 200; `api/v1/admin/time/bootstrap`, `…/time/today`,
  `api/v1/admin/planner/tasks` 401 without a login; `hexa-academy` 200, its kit 64,577 bytes.
- The branch was brought up to main again by a merge (its tree main's own), so the **next source-patch baseline** is
  `git merge-base origin/main HEAD` = `efc10893`.
- CI on efc10893: https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/46284371508 — **green** (16:46 UTC, the
  whole run).

Nothing for the owner to do by hand.

## The sixth round of the day: ticking a task, and how a finished one looks

The owner, with a picture of production: "make easier or larger option to mark done tasks, and show better which tasks
done, no underlined, make it better design so finished tasks as a stimul and it shows nicely finished, larger icons on
tasks in callendar". Runbook: "How a task looks", the bullets "On the calendar" and "Ticking and finished tasks".
**Frontend only.**

### What changed

- **The tick is larger and says what it does**: a 20 px ring in a 28 px target on a roomy card (32 px in a list's
  row), which turns green and shows its tick when pointed at or focused (`ui/DoneMark`).
- **A finished task is celebrated, not crossed out**: no strike, no fade. Its card keeps its type's edge and turns
  towards green with a filled green badge; the task just ticked pops its badge and a green light runs across the
  card once. The same badge marks finished tasks in the trays' chips, the week's grid and the lists' rows.
- **Larger icons on the calendar**: 18 px where a card has the room (40 minutes or more, the lane to itself), 14 px on
  short or overlapping cards so the title still fits.
- An hour's name is left out where the present time's pill would cover it.
- **A press shows at once**, ahead of the server's answer. This came of the first release build: its browser check
  found the green light missing when the server took longer than 0.3 s, so that build was not deployed, the tick was
  made to show at once (`dragLogic.settleTicks`, tested; the same in a list's row) and the artifact rebuilt.

### Checks (this container, 29 November)

- **Frontend**: `tsc -b` clean; lint baseline passed (1,377 legacy, none new); **Vitest 508 files / 7,613 tests**
  (507 / 7,606 before): new
  `ui/DoneMark.test.tsx` (the ring and the badge, a finished row and chip without a strike), a finished card's
  contrast and the ring's in `timeContrast.test.ts`, and the calendar's markup in the page tests.
- **Real browser** (the Riga demo): 52 checks of the calendar by hand — the 46, and the ring's size, the larger icon,
  the tick offered in green on hover, the press shown at once while the server is held back 1.5 s, the finished card
  whole and unstruck with its badge, the light across the card just finished — the earlier 40 + 13, and four languages at two widths: all pass. Looked at in both themes.
- **PHP**: untouched; the scoped sweep ran on the deploy artifact as the recipe asks.

### Deploy (29 Nov, 18:06 UTC)

- Production **103e9b13** by the source-patch recipe on `origin/main` **efc10893** (its CI green; nothing landed while
  the round was built): source patch **4ebe494c** — the merge-base `efc10893` to the branch's **3ffa9795**, 14 files
  (`frontend/src/time/**`, and the runbook, `CLAUDE.md` and this handoff). Parity: the artifact's source equals the
  branch tip, file for file. Fresh build **103e9b13**. **No migration, no server file.**
- **A first artifact was built and not deployed** (from the branch's `7033a1f5`): everything passed on it but one
  browser check — the light across a card just finished was missing when the server answered after the check's
  0.3 s, because the tick waited for the answer. The tick was made to show at once, and the artifact was rebuilt from
  `origin/main` with the new tip and every check run again on it.
- **On the artifact**: the scoped PHP sweep — **8,094 passed, none failed** (82 runs), every run's line the same as
  the last release's; `tsc -b` clean; lint baseline passed; **Vitest 508 files / 7,613 tests** (507 / 7,606 before);
  `npm run build`; the built SPA served by `php artisan serve` passed the 52 checks of the calendar by hand (the
  press shown at once with the server held back 1.5 s among them) and the earlier 40 + 13.
- **Live by content** (18:10 UTC, under four minutes after the push): `index-BueIqpDy.js` → `TimeApp-CTbZt3fQ.js`;
  `TaskCard-BFzl6uOP.js` holds `data-done-mark`, `useCalendarWrites-BSe-JInN.js` (the calendar's chunk) `data-fresh`;
  `index-BMtZ5Yjb.css` holds `time-done-badge`, `time-done-sweep`, the shares `--time-done-wash: 13% / 16%`, no
  strike on a task's title any more, and thirty-two `time-*` keyframes (the light across a finished card is the new
  one); `/time`, `/time/plan`, `/time/plan?view=week`, `/time/wins`, `/time/team`, `/time/settings`,
  `/time/assistant`, `/time/coach`, `/time/register` 200; `api/v1/admin/time/bootstrap`, `…/time/today`,
  `api/v1/admin/planner/tasks` 401 without a login; `hexa-academy` 200, its kit 64,577 bytes.
- The branch was brought up to main again by a merge (its tree main's own), so the **next source-patch baseline** is
  `git merge-base origin/main HEAD` = `103e9b13`.
- CI on 103e9b13: https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/46293345987 — **green** (18:28 UTC, the
  whole run).

Nothing for the owner to do by hand.

## Left open

- A plain tooltip (a tab's caption, an icon button's name) does not show on a phone; an (i) and a figure's tip do, at a tap.
- The calendar: no Undo for a task dropped from a tray; no drag to another day from the day's calendar (the week's
  grid does that); the gestures are covered by a browser check run in the session, not by a test in the repository.
- The full admin's own Planner keeps its own look (it is not part of this workspace's round).
- The full admin's own Planner shows nothing of recognition (needs the owner's say-so for that screen).
- Nothing is pushed to a phone; the Monday email is the only message that leaves the planner.
- Thanks have no moderation and no history beyond the last 35 days on the page (the rows are kept).
- No prizes attached to points, no season longer than a month, no way for an organisation to add its own characters
  or outfits.
