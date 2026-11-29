# HexaTech handoff — 28 November 2026 (Time Planner: the AI's look and motion; recognition; buddies; levels)

Four rounds on this day: the AI's look and motion (below, deployed at midday), **recognition** — points, badges and
the week's ranking — **buddies**, the animated characters, and **levels, outfits, the team's goal and the longer
view**, at the end of this file.

Previous state for the Time Planner: `2026-11-14-hexatech-handoff.md` (the AI assistant, deployed). Other sessions'
handoffs run to `2026-11-27-hexatech-handoff.md` (CRM, dashboards, booking). Branch `ccr-e74852c3-mco7tm`. Runbook:
`docs/time-planner-workspace.md`, section "How the AI's screens look and move (2026-11-28)".

## The owner's request

"I want you to review one more time our ai planner functionality, easy to use and modern easy to use design, maybe add
some modern, animated features etc." Standing word: deploy when done.

## The branch was brought up to main first

Main had moved 147 commits since the Time Planner's last deploy (CRM dashboards, booking, the shared frame). The branch's
own work was already on main (source-patch deploys), so it was brought up to main by a **merge** — `0477021b`, whose tree
is main `fefe2ca1` plus the 14 Nov handoff's two post-deploy notes (a force-push that would have restarted the branch
was refused, rightly; the automatic merge had duplicated the Time Planner's route block in `routes/api.php`, and main's
version of that file was taken). So from this round on: **the source-patch baseline is the merge-base with main**
(`git merge-base origin/main HEAD`), and the change list is `git diff --name-only <that> HEAD`. The earlier baselines
(`bc410bd`, `3ca87339`, `7f2dc364`) are history. After the merge: `composer install` (with `php8.5`; plain `composer`
runs PHP 8.3 and refuses main's lock) and `npm install` in `frontend/`; the demo database took main's 22 new migrations.

## What was reviewed and built (frontend only; no server change)

Every AI surface was looked at in a real browser on current main. They worked but were static: waiting was a spinner,
answers arrived at once, figures were plain text, and the AI's functions were spread over five places.

- **The assistant**: starter cards under an animated orb; a thinking state (orb turning, lines shimmering); a fresh
  answer writes itself out; under it what the AI looked at, the proposed changes as cards (applied one after another,
  each then with "Open the day"), copy, and follow-ups; a box that grows; a gauge for what the AI knows; an **AI tools**
  list (plan my day, plan the week, add with AI, review, coach) so everything is one press away.
- **Ask from anywhere**: Find's "Ask the AI: …" for anything typed, and an ask box on My day; both open the assistant
  with the question asked (`?q=`).
- **Plan dialogs** (day and week, now sharing `plan/PlanParts.tsx`): an animated planning view, a summary with All /
  None, load bars per person (week), lines appearing one by one, a folding "not planned" list.
- **The coach**: readiness as a filling ring, counting figures, a skeleton while the strategy is written, Task lengths as
  planned-against-real bars, AI-drafted fields marked in Teach the AI.
- **Review card and "Add with AI"**: the same waiting and arriving motion.
- **Motion rules**: `time-*` classes and keyframes in `theme/time.css`; everything stops under reduced motion (the
  frame's rule for elements, the stylesheet's own block for pseudo-elements, `motionOk()` for script).

## Checks (this container, 28 November)

- `tsc -b` clean; lint baseline passed (1,377 legacy, none new); **Vitest 501 files / 7,385 tests** passed (new:
  `lib/motion.test.ts`, `assistant/Answer.test.tsx`, additions in `coach/coach.test.ts`, `plan/plan.test.ts`,
  `coach/CoachPage.test.tsx`, `tokens.test.ts`, `timeLocales.test.ts`); every new word in five languages.
- **Real browser** on a freshly seeded Riga demo with the local stand-in for the AI service (now with a delay, so the
  waiting states can be seen, and answers for the day plan, the review and capture): manager and staff, 1440 Dark and
  390 Light. The assistant from empty to applied (2 changes saved, 2 "Open the day" links), Find and My day handing a
  question over, both plan dialogs (waiting, result, All / None), the coach (ring, strategy waiting and result, bars,
  drafted fields), the review card and capture. No console error, failed request or sideways scroll. With **reduced
  motion**: the orb's halo is `animation: none`, the ring's fill is instant, an answer is whole at once (no caret).
- Found and fixed by eye: the start screen's glow showed its box's edge; on a phone the empty conversation opened
  scrolled to its end (the orb out of sight) and the box to write in was below the fold; a change card's icon sat alone
  on its own line at 390 px; the Task lengths bars were too short.

## Deploy (28 Nov, 12:44 UTC)

- Production **a41f0deb** by the source-patch recipe on `origin/main` **fefe2ca1** (its CI green; nothing landed while
  the round was built): source patch **313f375a** — the merge-base `fefe2ca1` to the branch's **2bcb6191**, 66 files (9
  added, 57 changed, none deleted: `frontend/src/time/**`, the runbook, `CLAUDE.md`, this handoff and the 14 Nov
  handoff's two post-deploy notes). Parity: the artifact's source equals the branch tip, file for file. Fresh build
  **a41f0deb**. No server file changed.
- **On the artifact**: TimeWorkspace 63, AdminAccess 95, Unit/Support 221, Planner 59 passed; `tsc -b` clean; lint
  baseline passed (1,377 legacy, none new); **Vitest 501 files / 7,385 tests**; `npm run build`; the built SPA served by
  `php artisan serve` renders the assistant, the coach, Task lengths, the week plan from Find's address and My day's ask
  box, with the orb and the ring animating (`time-spin`, `time-ring`) and all ten `time-*` keyframes in the built CSS.
- **Live by content** (12:48 UTC): `index-CGXgnBFS.js` → `TimeApp-0CkLeFyJ.js` ("Ask the AI: ") →
  `AssistantPage-CuT_-U61.js` ("Looked at", "AI tools"); `index-BrZwK6Dt.css` holds `time-orb` and the ten keyframes;
  `/time`, `/time/assistant`, `/time/coach`, `/time/plan`, `/time/register` 200; `api/v1/admin/time/assistant` 401
  without a login; `hexa-academy` 200, its kit 64,577 bytes.
- CI on a41f0deb: https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/46146185463 — **green**.
- **Follow-up the same hour** (13:04 UTC), found on the released screens at 1440 px: in Task lengths the suggested
  length, "Written down" and the "Use …" buttons broke onto two lines (the new bars took two fifths of the table). The
  bars take a third and figures and buttons never wrap; checked at 1440 and 1280 in English and German (no wrapped
  button, rows one height) and at 390 (the table scrolls inside its card). Production **c1244823** on a41f0deb: source
  patch **e6ff512a** (2bcb6191..0782469a: `coach/CoachSections.tsx` and this handoff), artifact source equal to the
  branch tip, `tsc -b`, lint, Vitest 501 files / 7,385 tests, build, the built pages rendered. Live by content (13:08
  UTC): `index-kQF8dwSG.js` → `TimeApp-_pCvoYW_.js` → `CoachPage-DROhttim.js` (`min-w-[56rem]`, the bars' `w-1/3`).
  CI on c1244823: https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/46147810476 — **green**.
- **Next source-patch baseline**: `git merge-base origin/main HEAD` (the branch contains main since the merge).

## Second round: recognition (points, badges, the week's ranking)

### The owner's request

"Lets add some animated stimulus to employees, like badges or something else interesting when they finish important
tasks, finish day minimum tasks, do more than others, fill calendar etc. make same week rating system or smth. Make it
interesting so they are interested to fill and do tasks."

### What was built

Runbook: `docs/time-planner-workspace.md`, "Recognition: points, badges and the week's ranking (2026-11-28)"; the code
rules are a bullet of `CLAUDE.md`'s Time Planner section.

- **Server** (`App\Services\Time\Recognition`, `GET admin/time/recognition`, two settings through the workspace's own
  `PUT admin/time/settings/…`): points for a finished task (length, high priority, on time, timed) and for a day (the
  daily goal, a clean sweep, a filled calendar), the streak, ten badges, the week's ranking. **Nothing is stored**: it
  is read from the planner's tasks each time, so a task set back takes its points with it. No migration.
- **My day**: a band with the daily goal as a ring, what earns the next points, today's and the week's points, the
  place, the streak, the calendar's fill and the week as seven dots.
- **Achievements** (`/time/wins`, new in the menu under My day): my week, each day as a bar, the ranking with a podium,
  my badges with their progress, how points are earned.
- **Celebrations**: a card (with confetti for the big moments) when the server's next answer shows something earned —
  a new badge, taking the lead, a clean sweep, the daily goal, a well-planned day, an important task — and a floating
  "+N points" for a plain task. Nothing on the first answer of a session, nothing for points lost; no confetti with
  reduced motion.
- **Settings → Recognition** (a manager's): who sees the ranking, and the daily goal.

### Decisions worth knowing

- **Where nobody chose, staff see the top three and their own place** (`podium`), not the whole table: the best are
  celebrated and everyone knows where they stand, but no organisation gets its last places shown to the whole team by a
  deploy. A manager opens the whole table (or closes it further, or switches recognition off) in Settings →
  Recognition; a manager always sees the whole table.
- Only finished work is counted and shown; nobody's late or unfinished tasks appear to anyone.
- The daily goal is 3 finished tasks unless a manager changes it (1 to 20); a day of few long tasks reaches it by
  finishing everything on a well-filled day.
- Achievements is in the phone's menu, not its top bar (the bar is full at 360 px); My day's band leads to it.
- The gold of the light theme is a fill from a light gold to a deep one (`--time-gold-hi` → `--time-gold`), so a medal
  reads as gold on a white page and still stands 3:1 off it.

### Checks (this container, 28 November)

- **PHP**: `RecognitionTest` 11 tests / 112 assertions; `tests/Feature/TimeWorkspace/` 74 passed on SQLite and on
  PostgreSQL (`scripts/test-pg.sh hexa_test`); Larastan clean on the changed files.
- **Frontend**: `tsc -b` clean; lint baseline passed (1,377 legacy, none new); **Vitest 503 files / 7,449 tests**
  (new: `wins/wins.test.ts`, `wins/WinsPage.test.tsx`; additions in `settings/SettingsPage.test.tsx`,
  `lib/rights.test.ts`, `theme/timeContrast.test.ts`, `i18n/timeLocales.test.ts`); every word in five languages.
- **Real browser** (the Riga demo, five people with a week of finished work; 1440 Dark and Light, 390 Light and Dark):
  the band, Achievements and Settings → Recognition; a staff member finishing her day through the page — "+11 points",
  "New badge: Priority hero" (with "Important task done" named on it), "Daily goal reached!" with a five-day streak,
  "New badge: Right on time" with "You lead the week!" named on it, "Clean sweep!" — each with the server's own
  points; the lead and the well-planned day as cards of their own from crafted answers; points lost celebrate
  nothing. The manager switching each choice in Settings and the staff member's pages following: the top three and
  "and 2 more colleagues", the private note without any place and without the two place badges (a manager still seeing
  all five), switched off (Achievements out of both menus, no band, the page saying so), and the daily goal up and
  back. With **reduced motion**: the card without confetti, the points standing still, the medal's light stopped. No
  console error, failed request or sideways scroll at 390 px.
- Found and fixed on the way: the ink on gold was 4.42:1 in the light theme (now 4.85:1, and the palette test holds it
  to 4.5:1); the light theme's flat gold read as brown; the ranking card had half a screen of empty space beside the
  badges (the rules moved under it); a row of the ranking counted fewer badges than the person's own page (last week's
  places are now counted in both); a lead that came together with a badge was not said (the card now names what else
  came with it); the goal's ring read "5/3" once more was done than the goal names (a tick now).

### Deploy (28 Nov, 14:34 UTC)

- Production **2051b621** by the source-patch recipe on `origin/main` **c1244823** (its CI green; nothing landed while
  the round was built): source patch **74d979c2** — the merge-base `c1244823` to the branch's **1d9797cc**, 55 files (18
  added, 37 changed, none deleted: `frontend/src/time/**`, six server files — `Recognition`, `WorkWindow`, `DayBoard`,
  the workspace's `WorkspaceController` and `SettingsController`, `routes/api.php` — `RecognitionTest`, the runbook,
  `CLAUDE.md` and this handoff). Parity: the artifact's source equals the branch tip, file for file. Fresh build
  **2051b621**. No migration.
- **On the artifact**: the scoped PHP sweep — every `tests/Feature/*` and `tests/Unit/*` directory and file, one run
  each — **8,059 passed, none failed** (the usual skips: Auth 6, Booking 6, Content 3, CrmWorkspace 1, Dashboard 1,
  LoyaltyWorkspace 1, Stripe 7, `LeadIntakeApiTest` 6), with TimeWorkspace 74, AdminAccess 95, Planner 59, Security
  11, Unit/Support 221; TimeWorkspace 74 again on PostgreSQL; `tsc -b` clean; lint baseline passed (1,377 legacy, none
  new); **Vitest 503 files / 7,450 tests**; `npm run build`; the built SPA served by `php artisan serve` shows the
  band, a real celebration from the built bundle (the points floating, a badge card with 44 pieces of confetti
  falling and the medal's light passing), Achievements in the default choice (the top three and "and 2 more
  colleagues" for staff, all five for the manager), Settings → Recognition, and the earlier rounds' pages.
- **Live by content** (14:38 UTC, three minutes after the push): `index-aqnBN5Mw.js` → `TimeApp-DiVmk98O.js` ("See
  achievements": the celebration in the shell) → `WinsPage-B7UvrOMP.js` ("It starts again every week", "How points are
  earned"); `SettingsPage-BjGTBjj3.js` holds `planner_recognition`; `index-B_q5Q-xt.css` holds `time-confetti`,
  `time-gold-hi` and fifteen `time-*` keyframes (ten before); `/time`, `/time/wins`, `/time/settings`,
  `/time/assistant`, `/time/register` 200; `api/v1/admin/time/recognition` 401 without a login (404 before the
  release); `hexa-academy` 200, its kit 64,577 bytes.
- CI on 2051b621: https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/46155360540 — **green** (14:50 UTC).
- The branch was brought up to main again by a merge (`968e6acb`, its tree main's own), so the **next source-patch
  baseline** is `git merge-base origin/main HEAD` = `2051b621`.

## Third round: buddies (the animated characters)

### The owner's request

"Lets add maybe some animated characters as well or smth to make it even more interesting."

### What was built

Runbook: `docs/time-planner-workspace.md`, "Buddies: the animated characters (2026-11-28)"; the code rules are a
bullet of `CLAUDE.md`'s Time Planner section.

- **Four characters of our own drawing** on one SVG rig (`frontend/src/time/wins/Buddy.tsx`): Hexi (a hexagon in the
  organisation's colour), Pip (a sprout), Miu (a cat) and Ember (a flame). Each has five moods read from the person's
  day — asleep with nothing planned, ready, busy, proud at the daily goal, a party when everything is done — and the
  week's leader wears a crown.
- **Where they are**: inside the daily goal's ring on My day and on Achievements (there the day's sentence is what
  the character says, in a speech bubble); the team's characters on the podium and beside the names in the ranking; on
  the celebration card holding the medal, and for the big moments coming up from the foot of the screen; a card
  **Your buddy** on Achievements where each person picks one, or none.
- **Server** (`App\Services\Time\Buddies`): a person's choice is `staff.planner_profile.buddy`, written only through
  `PUT admin/time/buddy` (`PlannerProfiles::chooseBuddy`, the one field of a profile a person writes for themselves;
  a manager's save of the rest keeps it); someone who never chose is given one by their account, so a team is varied
  from the first day. Recognition answers each person's character. No migration.
- **The organisation's switch**: Settings → Recognition → Animated characters (`planner_buddies`, on unless a manager
  switches it off): off, nobody is shown or offered a character; points and badges stay as they are.

### Decisions worth knowing

- Everyone has a character from the first day (by their account) rather than an empty place until they choose; a
  person who wants none picks "No character", and a manager can switch them off for the whole organisation.
- A person's choice is kept on the server with their profile, so colleagues see it and it follows them to every
  device. It is not audited (it changes what nobody may see or do).
- The characters are decoration: nothing is read out for them, and what a mood means is always said in words too.
- The workspace shows characters only where the server's answer says so, so nothing is offered that could not be
  saved while a release is under way.

### Checks (this container, 28 November)

- **PHP**: `BuddiesTest` 6 tests / 70 assertions; `tests/Feature/TimeWorkspace/` 80 passed on SQLite and on
  PostgreSQL; AdminAccess 95 (the new route has its key), Planner 59; Larastan clean on `app/Services/Time` and the
  workspace's controllers.
- **Frontend**: `tsc -b` clean; lint baseline passed (1,377 legacy, none new); **Vitest 504 files / 7,481 tests**
  (new: `wins/buddy.test.tsx`; additions in `wins/WinsPage.test.tsx`, `settings/SettingsPage.test.tsx`,
  `lib/rights.test.ts`, `theme/timeContrast.test.ts`, `i18n/timeLocales.test.ts`); every word in five languages.
- **Real browser** (the Riga demo; 1440 Dark and Light, 390 Light): every character in every mood on a sheet, large
  and small (the blink, the wave and the hop caught in the act); My day's ring and Achievements with the team's
  chosen characters; a staff member choosing Hexi (the ring, her row and the card follow, and choosing celebrates
  nothing); finishing her day — the character on each card holding its medal, crowned when she took the lead, and the
  cameo coming up and going; the manager's switch off (no character, no choice, no bubble, initials on the podium)
  and on again; with **reduced motion** the characters at rest in their pose, no cameo, no confetti. No console error,
  failed request or sideways scroll at 390 px.
- Found and fixed on the way: a manager's save of a person's profile would have dropped their character (the profile
  is rebuilt from its known fields; `buddy` is now one of them, pinned by a test); the cat's first name read as "whale"
  to a Russian speaker (it is Miu); the ranking showed characters even where the answer said the organisation shows
  none.

### Deploy (28 Nov, 18:15 UTC)

- Production **fcce8e4a** by the source-patch recipe on `origin/main` **2051b621** (its CI green; nothing landed while
  the round was built): source patch **96a7c1cd** — the merge-base `2051b621` to the branch's **672cf80d**, 39 files (6
  added, 33 changed, none deleted: `frontend/src/time/**`, five server files — `Buddies`, `PlannerProfiles`,
  `Recognition`, the workspace's `WorkspaceController` and `SettingsController` — `routes/api.php`, `BuddiesTest`, the
  runbook, `CLAUDE.md` and this handoff). Parity: the artifact's source equals the branch tip, file for file. Fresh
  build **fcce8e4a**. No migration.
- **On the artifact**: the scoped PHP sweep — **8,065 passed, none failed** (the usual skips), every suite but
  TimeWorkspace (80) and AdminAccess (95, more assertions for the new route) with the last release's counts;
  TimeWorkspace 80 again on PostgreSQL; `tsc -b` clean; lint baseline passed (1,377 legacy, none new); **Vitest 504
  files / 7,481 tests**; `npm run build`; the built SPA served by `php artisan serve` shows the character in the ring
  bobbing and blinking in the organisation's colour, the bubble, the team's characters on the podium (the winner
  hopping under the crown), a choice saved from the built bundle, a celebration with the character on the card, the
  cameo coming up and 44 pieces of confetti, the manager's switch, and the earlier rounds' pages.
- **Live by content** (18:18 UTC, three minutes after the push): `index-7ViqIwac.js` → `TimeApp-C0_XKgRp.js` (the
  celebration's `data-cameo`) → `WinsPage-BKtuA4NA.js` ("Your buddy", `time-bubble`), the rig in
  `winsLogic-wB85kM9A.js`, the save call `time/buddy` in `tasks-z4wpR_3c.js`; `SettingsPage-C1aBsDDy.js` holds
  `planner_buddies`; `index-5zsG0N6r.css` holds `time-buddy-peek`, `time-bubble`, `time-buddy-leaf` and twenty-eight
  `time-*` keyframes (fifteen before); `/time`, `/time/wins`, `/time/settings`, `/time/assistant`, `/time/register`
  200; `PUT api/v1/admin/time/buddy` 401 without a login; `hexa-academy` 200, its kit 64,577 bytes.
- CI on fcce8e4a: https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/46174876371 — **green** (18:34 UTC; all
  eight jobs: the three SQLite shards, PostgreSQL 18, Larastan, the SPA on Node 24 and 26, the dependency audit).
- The branch was brought up to main again by a merge (`efa30095`, its tree main's own), so the **next source-patch
  baseline** is `git merge-base origin/main HEAD` = `fcce8e4a`.

## Fourth round: levels, outfits, the team's goal and the longer view

### The owner's request

"Great, lets develope even more this, do all next steps and improvements."

### What was built

Runbook: `docs/time-planner-workspace.md`, "Levels, outfits, the team's goal and the longer view (2026-11-28, the
second release)"; the code rules are a bullet of `CLAUDE.md`'s Time Planner section. The round took the items the
third round had left open (a hall of fame, a monthly ranking, outfits and levels, more characters) and the ones that
make the week's race worth a second look. **Still nothing is stored, and there is no migration.**

- **Levels** (`App\Services\Time\Levels`): every task a person ever finished is experience (a day counting at most
  15); twenty levels with six titles, from Rookie to Legend. A level only grows with work done and never starts again
  with a new week. It is on Achievements with the way to the next one, on My day's band, and beside every name in the
  ranking.
- **Outfits** (`Buddies::GEAR`): a bow tie at level 2, a cap at 3, shades at 5, headphones at 7, a top hat at 10, a
  cape at 13. A character wears the newest one its person's level unlocked, until the person picks another of theirs
  (or nothing) under **Its outfit** on Achievements; locked ones are shown with their level, and the server refuses
  one that is not unlocked. The week's leader's crown takes the place of a hat or headphones.
- **Two more characters**: Nimbo the cloud and Bolt the robot. Nobody's character changed: only the first four are
  given to someone who never chose.
- **The team's goal**: everyone's points together against last week's whole, over the week's ranking ("Team goal:
  beat last week — 1 269 of 1 331 points together. 62 to go."), gold once reached, and celebrated for everyone.
- **This month and the past weeks**: the ranking card has three pills — this week, this month, past weeks (the last
  eight, each with its first three, the team's whole and my own place) — through a new read-only
  `GET admin/time/recognition/history`, under the organisation's same choice of who sees what.
- **Who moved up**: an arrow with the places a person gained today (never places lost).
- **Last week in short**: on My day from Monday to Wednesday — what I earned and where I came, the winners, the team's
  whole — closed with a cross for that week.
- **The badge to go for next** is marked "Next up", and two more moments are celebrated: a new level (with what it
  unlocked, already worn) and the team reaching its goal.

### Decisions worth knowing

- A level counts finished tasks, one each, at most fifteen a day — not points — so it cannot be bought with one long
  task or a day of made-up small ones, and it means the same thing in every organisation.
- An outfit is worn without anybody choosing it (the newest unlocked), so a level gained is seen at once; a person's
  own choice then stays until they change it.
- The team's sum is told to everyone, also where places are private — except to someone who is told no places while
  fewer than three people earned anything, because a sum of two would tell the other's points.
- Only places gained are told. Nobody is shown an arrow down.
- The team's moment is celebrated in every open planner, also for someone whose own points did not move: it is the
  one thing here that is won together.
- Left for later on purpose: a summary by email or push, a daily goal per person, thanks between colleagues, and the
  full admin's own Planner (which still shows none of this).

### Checks (this container, 28 November)

- **PHP**: `tests/Feature/TimeWorkspace/` **95 passed** (892 assertions) on SQLite and on PostgreSQL — new
  `LevelsTest` (4), `BuddiesTest` 12 (6 new), `RecognitionTest` 16 (5 new); AdminAccess 95 (the new route sits under
  the workspace's key), Planner 59; Larastan clean on `app/Services/Time` and the workspace's controllers.
- **Frontend**: `tsc -b` clean; lint baseline passed (1,377 legacy, none new); **Vitest 504 files / 7,532 tests**
  (51 more: `wins/buddy.test.tsx`, `wins/wins.test.ts`, `wins/WinsPage.test.tsx`, `theme/timeContrast.test.ts`); every
  word in five languages.
- **Real browser** (the Riga demo with eight weeks of past work; 1440 Dark and Light, 390 Dark and Light): every
  character in every outfit on a sheet, in both themes, large and small; Achievements with the level, the picker's
  outfits (three across on a phone), the team's goal at 95 %, levels and outfits on the podium and in the rows; the
  month and the past weeks, also by their address; a staff member dressing her character (the ring, her row and the
  podium follow), switching to Bolt and back, a locked outfit not pressable and refused by the server (422 `locked`);
  finishing her day — "+11 points", then **Level 7** with "New for your buddy: Headphones" already worn, the daily
  goal with "Team goal reached!", a badge with taking the lead (the crown in place of the headphones), the clean
  sweep — and afterwards the arrow "up 1" on her row and the team's strip gold; last week in short on a Monday,
  closed, still closed after a reload, and its way to the past weeks; a manager seeing the whole table; **reduced
  motion** (nothing of an outfit moves). No console error, failed request or sideways scroll at 390 px.
- Found and fixed on the way: outfits drawn dark vanished against the dark page (a hat now has a colour that stands
  off every surface, which a test holds); a first cape read as a skirt (it now flows to one side); a leader lost the
  crown on celebrations after the one that took the lead; the picker made a phone's page very long (three across now).

### Deploy (28 Nov, 21:40 UTC)

- Production **20a1d6b2** by the source-patch recipe on `origin/main` **fcce8e4a** (its CI green; nothing landed while
  the round was built): source patch **2f97c72d** — the merge-base `fcce8e4a` to the branch's **4b54546f**, 46 files (3
  added, 43 changed, none deleted: `frontend/src/time/**`, five server files — `Levels` (new), `Buddies`,
  `PlannerProfiles`, `Recognition`, the workspace's `WorkspaceController` — `routes/api.php`, `LevelsTest` (new),
  `BuddiesTest`, `RecognitionTest`, the runbook, `CLAUDE.md` and this handoff). Parity: the artifact's source equals
  the branch tip, file for file. Fresh build **20a1d6b2**. No migration.
- **On the artifact**: the scoped PHP sweep — **8,080 passed, none failed** (82 runs, the usual 31 skips); every suite
  with the last release's counts but TimeWorkspace (95, fifteen more), AdminAccess (95, five more assertions for the
  new route) and CrmWorkspace (one more assertion: the scan of request rules reads one more rule); TimeWorkspace 95
  again on PostgreSQL; `tsc -b` clean; lint baseline passed (1,377 legacy, none new); **Vitest 504 files / 7,532
  tests**; `npm run build`; the built SPA served by `php artisan serve` shows the level with what the next one
  unlocks, the seven-tile picker with its outfits (three locked), the team's strip, levels in the rows, the month and
  the past weeks from the built bundle (five weeks of the demo), a cap saved, the level-up celebration with the
  character, the cameo and 44 pieces of confetti, the manager's whole table, and the earlier rounds' pages.
- **Live by content** (checked 21:49 UTC; Cloud builds its own bundle, so the names differ from the committed build's):
  `index-DrTIwb35.js` → `TimeApp-DjNix7sX.js` → `WinsPage-fzwPn-sD.js` ("Its outfit", "Past weeks", `data-team`,
  `data-level`), `TodayPage-CcrZTT0G.js` (`data-recap`), the call `time/recognition/history`, the outfits' rig and
  `nimbo` in the planner's chunks; `index-BTLQhbPG.css` holds `time-gear-cap`, `time-buddy-sky`, the cape's keyframes
  and twenty-nine `time-*` keyframes (twenty-eight before); `/time`, `/time/wins`, `/time/wins?span=past`,
  `/time/settings`, `/time/assistant`, `/time/register` 200; `GET api/v1/admin/time/recognition/history` 401 without a
  login (404 before the release), `PUT …/buddy` 401; `hexa-academy` 200, its kit 64,577 bytes.
- The branch was brought up to main again by a merge (`dbde3f46`, its tree main's own), so the **next source-patch
  baseline** is `git merge-base origin/main HEAD` = `20a1d6b2`.
- CI on 20a1d6b2: https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/46192818179 — **green** (22:04 UTC; all
  eight jobs: the three SQLite shards, PostgreSQL 18, Larastan, the SPA on Node 24 and 26, the dependency audit).

## What the owner does by hand

Nothing. To open the whole ranking to the team, to change the daily goal, or to switch the characters off: Time
Planner → Settings → Recognition. Each person picks their own character and its outfit on Achievements.

## Left open

- The assistant's answer is written out by the page after it arrives whole; streaming it from the server as the AI
  writes would need a streaming endpoint (not built).
- The full admin's own Planner is unchanged (no motion there, and nothing of recognition).
- Recognition keeps nothing beyond what the tasks say (the fourth round's month and past weeks are read from them,
  eight weeks back): no prizes attached to points, no season longer than a month, no award that outlives its task.
  Each would need something stored (and a decision on what a task un-done does to it).
- A celebration needs the page open; nothing is pushed to a phone or sent by email when a colleague takes the lead,
  a week ends or the team reaches its goal.
- There are six characters and six outfits and no way for an organisation to add its own; a daily goal is the
  organisation's, not a person's; colleagues cannot thank each other. Each is a decision first, then a drawing or a
  rule.
