# HexaTech handoff — 29 November 2026 (Time Planner: thanks and the Monday email; then less copy, more icons)

Two rounds on this day: the fifth on the Time Planner's recognition (below), and after it a round over the whole
workspace's copy and layout ("The second round of the day", further down). The four before them (the AI's look and motion,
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

## Left open

- A plain tooltip (a figure's, a tab's, an icon button's name) does not show on a phone; only an (i) does, at a tap.
- The full admin's own Planner keeps its own look (it is not part of this workspace's round).
- The full admin's own Planner shows nothing of recognition (needs the owner's say-so for that screen).
- Nothing is pushed to a phone; the Monday email is the only message that leaves the planner.
- Thanks have no moderation and no history beyond the last 35 days on the page (the rows are kept).
- No prizes attached to points, no season longer than a month, no way for an organisation to add its own characters
  or outfits.
