# HexaTech handoff — 30 November 2026 (Time Planner: My day on one screen, the time and date pickers, the menu's toggle)

Two rounds on this day, the seventh and the eighth in a row on HexaTech Time Planner (the eighth — a press on the
calendar opens the New task form, and the date picker — is its own section at the end; read it first for the newest
state). The seventh: The six of 29 November (thanks and the Monday
email; less copy, more icons; the calendar worked by hand; how a task looks; the planner's own navy-and-violet look
from the owner's design; a larger tick and finished tasks that look finished) are in
`2026-11-29-hexatech-handoff.md`, and the four before them in `2026-11-28-hexatech-handoff.md`, which also holds the
set-up of a Linux container, the test baselines and the local demo. The deploy recipe is
`docs/landing-page-builder.md` §6. Branch `ccr-e74852c3-mco7tm`. Runbook: `docs/time-planner-workspace.md`, "My day on
one screen, the time picker and the menu's toggle (2026-11-30)"; the code rule is a bullet of `CLAUDE.md`'s Time
Planner section.

## The owner's request

With three pictures of production (the browser's own time list with AM/PM in the task form, and My day at about
1900 × 980 in two screens' height): "1. modernize time pickup 2. make left side menu option to colapse 3. in My day
page improve layout, make it easier to manage, put planner in the center, some grids on the right, make it more visual
and easier to manage and see all kpi, tasks etc in one screen".

## What was built

**Frontend only**: no server file, no migration, no figure and no rule changed.

- **My day on one screen** (`time/today/TodayPage.tsx`). The calendar is the page's centre and the day's figures and
  cards a grid on its right. The page lays itself out on its own width (`@container`), in three parts in reading
  order: what the day stands at (now at the venue as one line, last week in short, on now / up next, the band of
  progress, the four figures as small tiles with bars), the day itself (quick add, what waits for an hour, the
  calendar — sticky, and as tall as the window leaves), and the rest (heads-up with the AI's box and briefing; my week
  with the note; the pool). Under 60 rem of page it is one column; from 60 rem the cards are one column beside the
  calendar; from 90 rem a grid 38 rem wide. At about 1900 × 980 everything but the pool's card is in the first screen
  once last week's recap is closed.
- **The time picker** (`time/ui/TimeField.tsx`, rules in `time/ui/timePick.ts`): the planner's own field for every
  time of day (a task's start in the form and in the AI's drafts, a person's hours, the working day). A typed time in
  the usual ways, the arrow keys, and a list of the 24 hours (the working day's standing out) and the minutes; always
  24 hours. The browser's `<input type="time">` is gone from the workspace and `time/tokens.test.ts` refuses it.
- **The menu's toggle** (`time/TimeShell.tsx`): a button at the start of the top bar folds the side menu to its icons
  and opens it again. The ability was there (the person's menu, Find) but not in sight. The shared frame is unchanged.
- Beside them: `StatTile`'s `dense` and `StatRow`'s `columns`; the band of progress in two rows (it stands in a
  column now); the day's note two lines tall. 6 strings new in five languages.

## Decisions worth knowing

- **The page measures itself, not the window.** With the menu folded the same window gives the page 180 px more, and
  the grid of cards arrives at a narrower window. Columns of My day are therefore `@[60rem]:` / `@[90rem]:` classes,
  never `lg:` / `xl:`.
- **Now at the venue is one line on My day** (the shared `PulseCard`'s `strip`): the large sky card took a fifth of
  the first screen. The next hours' weather and the sun's times are no longer on My day; the line keeps the clock, the
  date, the place and the weather now.
- **The calendar is no longer the page's whole width on My day** (it was since the round of 29 November): one lane
  does not need 1,600 px, and the owner asked for the cards beside it. The Planner's day keeps its own layout.
- **Dates were still the browser's own picker** when this round went out; the eighth round (below) replaced it.

## Checks (this container, 30 November)

- **Frontend**: `tsc -b` clean; lint baseline passed (1,377 legacy, none new); **Vitest 509 files / 7,628 tests**
  (508 / 7,613 before). New: `time/ui/timePick.test.tsx` (what a typed time means, the minutes
  offered, the arrow keys, the working hours, where the list goes, the field's markup); a sweep rule against a
  browser time input; My day's three parts, their container classes and what each holds; the dense figures.
- **Real browser** (the Riga demo): **45 checks** of this round — the picker in the task form (opens inside the
  window, 24 hours and no AM/PM, the working hours standing out, an hour then minutes, "930" and "2pm" typed, a
  non-time put back, the arrow keys, Escape, "No time", the task saved with the time picked) and in Settings
  (quarters, cannot be emptied) and on a phone; the menu's toggle (in sight, folds to 76 px, the page takes the room,
  kept on the device, opens again); My day at 1900 × 980 (the calendar in the centre and ending at the foot of the
  window, the four figures in one row, now / next / the goal / the figures and the heads-up, week, briefing and note
  in the first screen, the calendar in sight while the cards scroll), at 1440 × 900 (one column of cards, the figures
  two across), at 1600 wide with the menu folded (the two-column grid), on a phone (reading order, nothing over the
  edge); German, Spanish, French and Russian wide and on a phone; the light theme. The earlier rounds' checks pass on
  the new layout: the calendar by hand 52, less copy 40 + 13, the calendar pages in four languages.
- **PHP**: untouched; the scoped sweep ran on the deploy artifact as the recipe asks.

## Deploy (30 Nov, 11:33 UTC)

- Production **a66c6492** by the source-patch recipe on `origin/main` **103e9b13** (its CI green; nothing landed while
  the round was built): source patch **3b49f295** — the merge-base `103e9b13` to the branch's **40f88793**, 25 files
  (4 added, 21 changed, none deleted: `frontend/src/time/**`, and the runbook, `CLAUDE.md` and this handoff). Parity:
  the artifact's source equals the branch tip, file for file. Fresh build **a66c6492**. **No migration, no server
  file.**
- **On the artifact**: the scoped PHP sweep — **8,094 passed, none failed** (82 runs), every run's line the same as
  the last release's; `tsc -b` clean; lint baseline passed; **Vitest 509 files / 7,628 tests** (508 / 7,613 before);
  `npm run build`; the built SPA served by `php artisan serve` passed this round's 45 browser checks, the 52 of the
  calendar by hand and the earlier 40 + 13.
- **Live by content** (11:37 UTC, under four minutes after the push): `index-xY0afo3M.js` → `TimeApp-C_glSQo6.js`,
  which holds `data-rail-toggle`; `TodayPage-2UIO0dkG.js` holds `data-day-lead` and `data-day-more`,
  `TimeField-0c8LPWNb.js` `data-time-pop` and `data-time-field`, and no chunk of the planner holds a browser time
  input; `index-CT8MyNX3.css` holds the container rules of My day (`@container (width>=40rem)`, `>=60rem`,
  `>=90rem`), the calendar's height variable (`--day-cal-max`) and the same thirty-two `time-*` keyframes; `/time`,
  `/time/plan`, `/time/plan?view=week`, `/time/wins`, `/time/team`, `/time/settings`, `/time/assistant`,
  `/time/coach`, `/time/register` 200; `api/v1/admin/time/bootstrap`, `…/time/today`, `api/v1/admin/planner/tasks`
  401 without a login; `hexa-academy` 200, its kit 64,577 bytes.
- The branch was brought up to main again by a merge (its tree main's own), so the **next source-patch baseline** is
  `git merge-base origin/main HEAD` = `a66c6492`.
- CI on a66c6492: https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/46410397180 — **green** (11:56 UTC,
  the whole run, all eight checks: the three SQLite shards, PostgreSQL 18, Larastan, the SPA on Node 24 and 26, the
  dependency audit). The GitHub MCP tools were retired for this organisation during the session: CI is read with
  `gh api repos/vkolotikov/hotel-tech-loyalty/commits/<sha>/check-runs`.

## What the owner does by hand

Nothing.

## Left open

- ~~Dates are the browser's own picker~~ — done in the eighth round, below.
- The time list opens when its box is focused, so tabbing through a form opens and closes it on the way.
- On a laptop (about 1440 px) the cards beside the calendar are one column and taller than the window: they scroll
  while the calendar stays. Folding the menu does not reach the two-column grid at that width.
- The next hours' weather and the sun's times are not on My day any more (the other workspaces' first pages keep the
  large card).
- Everything left open in `2026-11-29-hexatech-handoff.md` still stands (no Undo for a task dropped from a tray, the
  full admin's own Planner unchanged, the accent is the planner's violet for every organisation, and so on).

---

## Round 8, the same day: a press on the calendar opens the New task form, and the date picker

### The owner's request

With a picture of the browser's own calendar under the task form's Day: "lets make when I click on calendar it will
open New task panel by default not manualy input, as mostly we will use type and task selection also improve calendar
selection design".

### What was built

**Frontend only**: no server file, no migration, no figure and no rule changed.

- **A press on the calendar opens the New task form** (`time/plan/DayTimeline.tsx`), for that day, hour and person,
  with the types and their tasks at the top. A press hands over the start only (the form offers what such a task
  usually takes; the server sizes one saved without a length); a drawn slot hands over its length too. The title box
  on the calendar, its "more options" button and `useCalendarWrites`' own create are gone; 4 strings left the five
  bundles. My day's one-line box over the calendar stays for typing a task quickly.
- **The date picker** (`time/ui/DateField.tsx`, rules in `time/ui/datePick.ts`): the planner's own field for every
  day (a task's day, due-by, a repeat's last day, copy to a day, the AI's drafts, the Planner's toolbar, Insights'
  period). The box says the day in words; a press opens a month's page from Monday in the planner's look — the chosen
  day filled, today ringed, the year's months one press away, Today and "No day" under it — with the whole keyboard.
  The browser's `<input type="date">` is gone from the workspace and `time/tokens.test.ts` refuses it. 7 strings new
  in five languages.

### Decisions worth knowing

- **A press leaves the length empty.** It used to make half an hour. With the form open the half hour would have
  hidden the form's own offer ("usually takes about 45 min"), which is the better guess once a task is picked.
- **Weeks start on Monday in every language**, as the planner's own week does (the browser's picker followed the
  browser, Sunday first in the owner's picture).
- **The box is a button, not a text box**: a day is not typed. A typed day reads differently by country (11/30 or
  30/11); the keys on the month's page are the fast way instead.
- **In the task form the month's page opens upward** over the type tiles when the form is at its top: the Day field
  sits low in the form and the page goes where there is room.

### Checks (this container, 30 November)

- **Frontend**: `tsc -b` clean; lint baseline passed (1,377 legacy, none new); **Vitest 510 files / 7,642 tests**
  (509 / 7,628 before). New: `time/ui/datePick.test.tsx` (11 tests); the sweep rule against a browser date input.
- **Real browser** (the Riga demo): **37 checks** of the date picker — in the task form (opens inside the window, six
  weeks from Monday, the chosen day in the planner's violet, the focus on it, the arrows, Page Down, Enter, the
  months' arrows, the year's twelve months and its arrows, a day of another year said with its year, Today, Escape
  closing the page and not the form, a press elsewhere, "No day" taking the hour with it, a repeat's "until" with the
  earlier days switched off, the task and its three repeats saved on the days picked), at the foot of an open task
  (the page opens above its box), in the Planner's toolbar (a pill, no "No day", a day pressed shows that day), in
  Insights (the period's start moved), the light theme, German, Spanish, French and Russian (the month and weekdays
  in the language, from Monday, nothing cut), and a phone (fits the width, a day large enough for a finger, a tap
  chooses). The calendar by hand: **54 checks** (52 before; a drawn slot opens the form with the day, start, length
  and person and the form makes the task; a press opens it at that hour with the length empty; Escape makes nothing;
  the same on My day for oneself). The earlier rounds' 45 + 40 + 13 pass on the new form.
- **PHP**: untouched; the scoped sweep ran on the deploy artifact as the recipe asks.

### Deploy (30 Nov, 14:51 UTC)

- Production **b9e430ec** by the source-patch recipe on `origin/main` **a66c6492** (its CI green; nothing landed while
  the round was built): source patch **4b2dcbac** — the merge-base `a66c6492` to the branch's **e44ddd40**, 28 files
  (4 added, 24 changed, none deleted: `frontend/src/time/**`, and the runbook, `CLAUDE.md` and this handoff). Parity:
  the artifact's source equals the branch tip, file for file. Fresh build **b9e430ec**. **No migration, no server
  file.**
- **On the artifact**: the scoped PHP sweep — **8,094 passed, none failed** (82 runs), every run's line the same as
  the last release's; `tsc -b` clean; lint baseline passed; **Vitest 510 files / 7,642 tests**; `npm run build`; the
  built SPA served by `php artisan serve` passed the date picker's 37 browser checks, the calendar's 54 and the
  earlier 45 + 40 + 13.
- **Live by content** (14:55 UTC, four minutes after the push): `index-B44-7KdA.js` → `TimeApp-PN4zzHpr.js`;
  `DateField-Do6Jp5Ij.js` holds `data-date-pop`; no chunk of the planner holds a browser date input or the
  calendar's title box (`data-draft`); `index-BsUudVCL.css` holds the same thirty-two `time-*` keyframes; `/time`,
  `/time/plan`, `/time/plan?view=week`, `/time/wins`, `/time/team`, `/time/settings`, `/time/insights`,
  `/time/assistant`, `/time/coach`, `/time/register` 200; `api/v1/admin/time/bootstrap`, `…/time/today`,
  `api/v1/admin/planner/tasks` 401 without a login; `hexa-academy` 200, its kit 64,577 bytes.
- The branch was brought up to main again by a merge (its tree main's own), so the **next source-patch baseline** is
  `git merge-base origin/main HEAD` = `b9e430ec`.
- CI on b9e430ec: https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/46443581691 — **green** (15:07 UTC,
  the whole run, all eight checks: the three SQLite shards, PostgreSQL 18, Larastan, the SPA on Node 24 and 26, the
  dependency audit).

### What the owner does by hand

Nothing.

### Left open

- A day cannot be typed into the box (see the decisions above).
- The month's page shows no sign of how full a day is; the server has no figure per day for it.
- Everything still left open above and in `2026-11-29-hexatech-handoff.md` stands, except the browser's date picker.
