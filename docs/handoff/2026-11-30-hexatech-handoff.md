# HexaTech handoff — 30 November 2026 (Time Planner: My day on one screen, the time picker, the menu's toggle)

One round on this day, the seventh in a row on HexaTech Time Planner. The six of 29 November (thanks and the Monday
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
- **Dates are still the browser's own picker.** The request was the time; a date picker of our own would be the next
  step of the same kind.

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

- Dates are the browser's own picker (see the decisions above).
- The time list opens when its box is focused, so tabbing through a form opens and closes it on the way.
- On a laptop (about 1440 px) the cards beside the calendar are one column and taller than the window: they scroll
  while the calendar stays. Folding the menu does not reach the two-column grid at that width.
- The next hours' weather and the sun's times are not on My day any more (the other workspaces' first pages keep the
  large card).
- Everything left open in `2026-11-29-hexatech-handoff.md` still stands (no Undo for a task dropped from a tray, the
  full admin's own Planner unchanged, the accent is the planner's violet for every organisation, and so on).
