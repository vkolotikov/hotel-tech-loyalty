# HexaTech handoff — 1 December 2026 (Time Planner: the AI for any business, brands, the menu and Help)

The owner's request of this day is six things in one message, on HexaTech Time Planner. They go out as three
releases, each tested and live before the next, and one task that needs the owner. This file is kept up to date as
each lands; the rounds before it (the calendar, the look, My day, the pickers) are in
`2026-11-30-hexatech-handoff.md` and `2026-11-29-hexatech-handoff.md`, and the set-up of a Linux container, the test
baselines and the local demo in `2026-11-28-hexatech-handoff.md`. The deploy recipe is `docs/landing-page-builder.md`
§6. Branch `ccr-e74852c3-mco7tm`. Runbook: `docs/time-planner-workspace.md`.

## The owner's request

With a picture of the AI coach's Teach the AI tab and its hotel examples:

1. "Lets improve AI assistant and AI coach, check is it works correctly and do all necessary improvements if needed."
2. "It will need to be universal for any industry not only hotels. So please improve Teach the AI fields. Maybe we can
   use our existing knowledge, so we have a knowledge in CRM, AI chatbot, content planner, need some better logic, so
   we fill all data once and then can use between tools, we can make some selections to use same data or add new
   ones, and it could ask individual data to specific tool as well which are important only on this tool."
3. "Can you please configure, fill these fields for us — Kolotikovs, HexaTech Time Planner — FDS Cards brand. I
   already add correct Task types and tasks, and employees, need help fill AI part."
4. "Please make a brand selection on top, as some companies manage few brands and each of them have their employees
   etc. We also manage FDS cards and Hexa Academy."
5. "Improve bit menu, there are 2 settings, maybe need else some improvements to easier manage for users."
6. "Need to add well designed interactive easy to use help section, where users can understand more about and how
   effectively use time planner."

## The plan, and where it stands

| Release | What | State |
|---|---|---|
| 9 | Items 1 and 2: the AI checked and put right, any business, the company profile shared between tools | **live** (be2328cb), see "Release 9" below |
| 10 | Item 4: a brand switcher; a brand's own tasks, people and set-up | built and checked, see "Release 10" below |
| 11 | Items 5 and 6: one Settings in the menu, the areas regrouped, the Help section | built and checked, goes out with release 10 |
| — | Item 3: FDS Cards' AI fields | waits for releases 9 and 10, and for the owner (see "Item 3") |

What the survey before the work found, which the later releases build on:

- **Nothing in the planner is per brand.** `planner_tasks`, `planner_templates`, `planner_day_notes`, `planner_thanks`,
  `staff` and `crm_settings` have no `brand_id`; every Time model is scoped by organisation only; `Team::people()` is
  every active staff member of the organisation plus the names of the `employees` setting. The only link between a
  person and a brand is the `brand_user` pivot (no rows = every brand), which `BrandMiddleware` already honours (a
  staff member with one brand is pinned to it; a brand that is not theirs is refused). The CRM's switcher
  (`crm/lib/brand.ts`, `crm/shell/BrandSwitcher.tsx`, `Crm\CrmBrands`) is the pattern to follow.
- **The full admin's request hook adds the brand someone last chose there** to any call without `brand_id`: once
  planner tasks carry a brand, the full admin's own Planner will be scoped by its brand switcher too. That is a change
  to a full-admin screen and is to be said to the owner when release 10 goes out.
- **FDS Cards is brand 23 of organisation 19** in production (`App\Services\Integrations\FdsBuilderKnowledge`, slug
  `kolotikovs-z4Qx`): metal, NFC and plastic business cards, digital card profiles, school lunch cards and engraved
  pens, sold through `builder.fds-cards.co.uk` (its price lists are synced into the chatbot's knowledge).
- **The two Settings**: the menu's Settings area (`/time/settings`) and the shared frame's quick preferences at the
  foot (theme, language, Full admin), which the planner also hands a link to the same page.

## Release 9: the AI for any business, and the company profile every tool shares

Server and frontend, one migration.

- **One company profile.** A brand already had a profile shared by the CRM, the AI chatbot and Content
  (`brands.crm_sales_profile`, one writer `Crm\SalesProfile`). The planner now reads and fills that same profile
  (`App\Services\Time\CompanyProfile`, `GET|PUT admin/time/company`, a manager's) instead of asking for "About the
  business" again; a manager chooses per field whether the planner's AI reads it (`planner_ai_company`); and
  "For the planner only" keeps what no other tool needs: how the team works, the rules for plans, the goals.
- **One shape for every prompt** (`App\Services\Time\BusinessFacts`): the day plan, the week plan, the assistant, the
  coach and the drafts are told the business the same way, with the paths their prompts name; the trade is the one
  the organisation chose, never the platform's default ("a hotel business" for everyone who never chose).
- **Put right while checking**: a badly written tool call no longer ends the assistant's turn with a server error; a
  turn that got no answer offers Try again; an AI draft no longer replaces notes and lengths a manager set; a day's
  note is one per organisation (it was unique across the whole platform — a live bug for the second organisation to
  write a note for a date).
- **No trade in the words**: 26 strings that spoke of rooms, guests, check-ins or the front desk are neutral in five
  languages; 50 new strings for the company profile; English and Russian say "business" for "venue".

### Decisions worth knowing

- **The shared profile was not invented, it was found.** The CRM's "sales profile" is already the brand's profile for
  three tools; a fourth store would have been the opposite of "fill once". Editing it from the planner changes what
  the CRM's lead assistant reads and, for a field marked for customers, what the chatbot may quote — the card says so
  on that field ("Customers are told this").
- **The planner never changes what customers are told** (`shared_fields`) nor the selling-only fields (goal, voice,
  email instructions): those stay the CRM's.
- **Content does not read the shared profile back.** It keeps its own richer brand profile, which the shared one
  reads where nobody typed. Filling the profile in the planner therefore reaches the CRM and the chatbot, not Content.
- **`planner_ai_context.about` kept its key and narrowed its meaning** (how the team works). What organisations wrote
  there before stays and is still sent to the AI; no data was moved.

### Checks (this container, 1 December)

- **PHP**: `tests/Feature/TimeWorkspace/` 118 passed (109 before; `CompanyTest.php` is new, 9 tests),
  `tests/Feature/AdminAccess/` 95, `tests/Feature/Planner/` 59; on **PostgreSQL** (`scripts/test-pg.sh hexa_test`)
  TimeWorkspace 118 and Planner 59 pass, and the migration ran on both local databases.
- **Frontend**: `tsc -b` clean; lint clean on `src/time`; **Vitest `src/time` 31 files / 591 tests** (588 before).
- **Real browser** (the Riga demo, the AI's stand-in): **21 checks** — the company profile leading Teach the AI with
  its brand and the tools that share it, the seven switches, save through the shared writer (only the changed
  field, the revision, the choice of fields), a website without `http` refused in words, the planner's own part in
  no trade's words, a draft that fills the form and saves nothing, the assistant answering, a failed turn offering
  Try again and sending the same conversation once, the plan dialog's example, German, Spanish, French (light) and
  Russian, and a phone.

### Deploy (1 Dec, 10:27 UTC)

- Production **be2328cb** by the source-patch recipe on `origin/main` **b9e430ec** (its CI green; nothing landed while
  the release was built): source patch **de13f34e** — the merge-base `b9e430ec` to the branch's **bc84aac5**, 89 files
  (7 added, 82 changed, none deleted: `app/Services/Time/**`, the Time controllers, `routes/api.php`, `AccessMap`,
  one migration, `frontend/src/time/**`, tests, the runbook, `CLAUDE.md`, the handoffs). Parity: the artifact's source
  equals the branch tip, file for file. Fresh build **be2328cb**. **One migration**
  (`2026_12_01_100000_planner_day_notes_unique_per_organisation`: an index, no rows touched).
- **On the artifact**: the scoped PHP sweep — **8,103 passed, none failed** (82 runs; 8,094 before: the 9 new tests of
  `CompanyTest`; the other runs' lines the same, but for more assertions where a test walks the routes); `tsc -b`
  clean; lint baseline passed (1,377 legacy, none new); **Vitest 510 files / 7,645 tests**; `npm run build`; the built
  SPA served by `php artisan serve` passed this release's 21 browser checks, the calendar's 54, the date picker's 37
  and the earlier 45 + 40 + 13.
- **Live by content** (10:31 UTC, four minutes after the push): `api/v1/admin/time/company` answers 401 without a
  login (404 before: the route is there); `index-6qwg6jpG.js` → `TimeApp-B9KMmItS.js`; `CoachPage-Dw5STbKN.js` holds
  the company profile card (`data-company-use`); no chunk of the planner holds a hotel example any more; the same
  thirty-two `time-*` keyframes; `/time`, `/time/plan`, `/time/coach`, `/time/coach?tab=knowledge`, `/time/assistant`,
  `/time/team`, `/time/settings`, `/time/insights`, `/time/wins`, `/time/register` 200; the planner's endpoints 401
  without a login; `hexa-academy` 200, its kit 64,577 bytes.
- The branch was brought up to main by a merge. Six files conflicted (both sides had changed the same lines since
  `b9e430ec`: main with release 9, the branch with release 9 and release 10's work on top); each was resolved to the
  branch's text, and the result was checked: the source equals the branch's tip before the merge, the built files
  equal main's. The **next source-patch baseline** is `git merge-base origin/main HEAD` = `be2328cb`.
- CI on be2328cb: https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/46626826112 — seven of eight checks
  green (the three SQLite shards, PostgreSQL 18, Larastan, the SPA on Node 24 and 26); **the dependency audit failed**,
  not on anything this release changed: an advisory published that day against `cross-spawn` 7.0.0–7.0.6
  (GHSA-ghv9-86vm-4v8m, command injection on Windows when spawning batch files), which only the linter depends on
  (`npm audit --omit=dev` is clean: nothing shipped to browsers). The lockfile moves it to 7.1.2 in the next release.

## Release 10: brands in the planner

Server and frontend, one migration. The runbook's "Brands in the planner" has the rules; in short:

- **A switcher in the top bar** where the organisation's name stood, once there is more than one brand: All brands, or
  one. With one brand nothing shows and nothing changes.
- **A brand's work**: a task or template added under a brand is that brand's; everything from before, and what is
  added under All brands, has no brand and shows under every brand. A day's note is per brand.
- **A brand's people**: the planner's own list on each person's profile (Brands chips; none = every brand); the Team
  page of a brand offers "not in this brand yet → Add".
- **A brand's set-up**: Settings → Brands — each brand shares the organisation's task types, tasks and AI notes, or
  keeps its own (starting from the organisation's). The working day, who plans and recognition stay the organisation's.
- **Work without a brand** is counted there and can be given to a brand (asked first).

### Decisions worth knowing

- **Nothing disappears on the day this goes out.** Existing tasks have no brand, so every brand shows them; existing
  people are in every brand; every brand shares the set-up. Separation is three deliberate moves by a manager.
- **People are the planner's own list, not the platform's brand access list** (`brand_user`): assigning someone to a
  brand in the planner must not take the CRM or the chats of the other brands away from them. The access list is
  still honoured.
- **The full admin's own Planner is scoped by the full admin's brand switcher from now on** (the same models): with
  a brand chosen there, it shows that brand's tasks and what has no brand, and what it adds is that brand's. This is
  a change to a full-admin screen that the owner did not ask for in so many words; it follows from brands existing
  and is said to the owner in the report.
- **The CRM's day plan is unchanged**: it keeps showing the organisation's planner assignments under any brand.

### Checks (this container, 1 December)

- **PHP**: `tests/Feature/TimeWorkspace/` 124 passed (118 before; `BrandTest.php` is new, 6 tests),
  `tests/Feature/AdminAccess/` 95, `tests/Feature/Planner/` 59, `tests/Feature/CrmWorkspace/` 196.
- **Frontend**: `tsc -b` clean; **Vitest `src/time` 33 files / 606 tests** (31 / 591 before).
- **Real browser** (the Riga demo with a second brand): **24 checks** — the switcher and its list, a brand named on
  every planner call, a brand's own task hidden from the other brand while unbranded work shows in both, the choice
  kept on the device, a person's brands on the profile, leaving a brand's team and being offered back, "Add", the
  Brands section, a brand going its own way from the organisation's types and changing only its own, the brand's
  company profile on Teach the AI, unbranded work counted, the confirmation naming brand and counts, Cancel, German
  and Russian, a phone.

### Found while the artifact was being checked

The CRM's day plan (`Crm\TeamDayPlan`) drew its lanes from `Team::people()`, which release 10 narrows to the chosen
brand's people: under a brand it would have lost the lanes of everybody else, although its tasks are read without the
brand scope on purpose. The first artifact run was stopped for it. `Team::everyone()` now gives the organisation's
whole team whatever brand is shown; `TeamDayPlan` and `Team::ownerKey()` (a name is the same person in any brand's
view) use it, and `BrandTest` asks the CRM's day plan under another brand for a lane it must keep.

### Deploy of releases 10 and 11 together (1 Dec, 11:38 UTC)

- Source patch `e9d2f99a` on main `be2328cb` (72 files: 20 added, 52 changed, none deleted; the feature branch's tip
  `32dba330`), parity confirmed file by file and by `git diff --cached --quiet`; build `2318bbfa`.
- **Artifact checks**: `tsc -b` clean; lint baseline 1,377 (none new); **Vitest 513 files / 7,683 tests**; **PHP, one
  scoped run per suite: 82 runs, 8,109 passed, 31 skipped, none failed** (8,103 on release 9: the six brand tests);
  the Time and Planner suites also on PostgreSQL (124 and 59). **Real browser on the served artifact: 269 checks** —
  brands 24, Help and the menu 35, the AI for any business 21, the calendar by hand 54, the date field 37, My day and
  the time field 45, less copy 40, its dialogs 13.
- Pushed `be2328cb..2318bbfa` at 11:38:33 UTC; **live by content at 11:42:26 UTC** (`scratchpad/live-r10.sh`):
  `api/v1/admin/time/brands` answers 401 without a login (it was 404), the brand switcher is in the served `TimeApp`
  chunk, the Brands section in `SettingsPage`, Help & guide in `HelpPage`; `/time/help`, `/time/settings?tab=brands`
  and the other planner pages answer 200; the landing kit and the Hexa Academy site answer as before.
- The migration `2026_12_01_110000_add_brands_to_the_planner` ran with the deploy (nullable `brand_id` on
  `planner_tasks`, `planner_templates`, `planner_day_notes`; the table `planner_brand_settings`). Nothing was
  back-filled: existing rows have no brand.
- Main merged back into the feature branch (`e934633f`), cleanly this time (merged before anything new was committed):
  source equal to the pre-merge tip, built files equal to main's. The **next source-patch baseline** is
  `git merge-base origin/main HEAD` = `2318bbfa`.
- CI on 2318bbfa: https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/46638406372 — the three SQLite
  shards, the SPA on Node 24 and 26 and the dependency audit green (the `cross-spawn` patch closed the advisory);
  **Larastan ("new findings only") failed, and this release caused it**: two findings on
  `app/Services/Time/PlannerProfiles.php:127`, because the annotated shapes of `of()` and `write()` did not name the
  new `brands` field the code returns and accepts. Types only — nothing behaves differently, and every test passes —
  but main was red. Reproduced here (`php8.5 -d memory_limit=4G vendor/bin/phpstan analyse`: the same two lines),
  fixed by declaring the field in both shapes (`[OK] No errors`), shipped with the follow-up below. PostgreSQL 18 was
  finished green afterwards: seven of eight, the eighth fixed by the follow-up.
- **The artifact's checks now run Larastan too** (`vendor/bin/phpstan analyse --no-progress` in the deploy worktree,
  after the build and before the PHP sweep): the recipe ran everything CI runs except this, which is how a red check
  reached main. Keep it in every artifact script.

## Release 11: one Settings in the menu, and Help & guide

Frontend only, built in a parallel worktree by a second agent while release 10 was built here, then merged and
checked together. The runbook's "One Settings in the menu, and Help & guide" has the rules.

- **The menu**: My day, Planner and Backlog & pool without a heading, then Team, AI and Set up (three headings where
  there were five). The foot's "Settings" — the shared frame's quick preferences — is "Appearance & language" in the
  planner, and no longer links to the Settings page a second time.
- **Help & guide** (`/time/help`): a search over the guides with "Ask the AI" beside it; Start here (set-up steps with
  live ticks and a progress figure, different for a manager and a staff member); How to (19 guides in five areas, one
  open at a time, each with a button to the page); Work smarter (eight habits); Shortcuts (keys and gestures). 209
  strings a language, in five languages.
- **The lockfile**: `cross-spawn` 7.0.6 → 7.1.2 (see release 9's CI).

### Decisions worth knowing

- **The shared frame got two optional props** (`settingsLabel`, `settingsIcon`) rather than a planner-only footer: the
  other workspaces pass neither and render as before (their shell tests are untouched and green).
- **Start here adds no endpoint.** What the planner can see is ticked from what every page already loads; a step it
  cannot see (the AI was taught, a plan was made with the AI, a staff member's own first steps) is ticked once opened
  from the page, on that device only. It is a guide, not a record.
- **A guide quotes the screen.** Button and tab names in the steps come from the bundles that name them, so a renamed
  button renames itself in Help in all five languages.

### Checks (this container, 1 December)

- **Frontend, releases 10 and 11 together**: `tsc -b` clean; lint baseline passed (1,377 legacy, none new, with the
  patched `cross-spawn`); `npm audit --audit-level=high` and `--omit=dev --audit-level=low` both clean; **Vitest 513
  files / 7,683 tests** (510 / 7,645 before).
- **Real browser**: Help and the menu **35 checks** (the order and headings, a single Settings, the foot, Start here's
  ticks, guides opening one at a time, Try it and Back, the search, the habits, the shortcuts, Find, a staff member in
  the light theme, 1024 px, a phone, four languages); brands 24; the AI for any business 21; the calendar by hand 54.

### After the deploy: one Help in the menu too

Seen on the artifact's screenshots: "Help & guide" in the menu stood right above the frame's "Help & resources" at the
foot, and on a phone the same link was in one menu twice — the owner's "there are 2 settings" over again. In the
planner the foot's menu is now **Shortcuts & search** (two more optional props of the shared `FrameFooter`,
`helpLabel` and `helpIcon`; the other workspaces pass neither) and holds only the list of shortcuts and Find; the
planner passes no `guide`. Checked: `tsc -b`, Vitest for `src/time` and `src/workspace` (59 files / 1,020 tests), the
Help browser check (36 of 36) and a phone, the foot and German by `scratchpad/foot-phone.cjs`.

### Deploy of the follow-up (1 Dec, 12:09 UTC)

- Source patch `27a869c3` on main `2318bbfa` (13 files: the foot's name and the planner's words in five languages,
  the shared `FrameFooter` and its test, `PlannerProfiles`' two annotated shapes — Larastan's findings, see the CI
  note above — the runbook, CLAUDE.md, this handoff), parity confirmed; build `40c04fa3`. The first artifact run was
  stopped to take the Larastan fix in.
- **Artifact checks**: `tsc -b` clean; lint baseline 1,377; **Vitest 513 files / 7,684 tests**; **Larastan
  `[OK] No errors`** (the first artifact to run it); **PHP: 82 runs, 8,109 passed, 31 skipped, none failed**, the
  same line for line as the release before. **Real browser on the served artifact: 270 checks and the foot's five** —
  brands 24, Help and the menu 36, the AI for any business 21, the calendar 54, the date field 37, My day 45, less
  copy 40, its dialogs 13; a phone's menu holds Help & guide once, the foot reads "Appearance & language · Shortcuts
  & search" (German too) and its Keyboard shortcuts opens the sheet.
- Pushed `2318bbfa..40c04fa3` at 12:09:51 UTC; **live by content at 12:13:35 UTC** (`scratchpad/live-r11b.sh`: the
  served `TimeApp` chunk holds "Shortcuts & search"; the planner's pages and `/loyalty`, `/content`, `/crm` answer
  200; the planner's endpoints 401 without a login).
- Main merged back into the feature branch (`0b1bf2dd`), cleanly: source equal to the pre-merge tip, built files
  equal to main's. The **next source-patch baseline** is `git merge-base origin/main HEAD` = `40c04fa3`.
- CI on 40c04fa3: https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/46643417678 — **all eight checks
  green** (the three SQLite shards, PostgreSQL 18, Larastan, the SPA on Node 24 and 26, the dependency audit). Main is
  green again after the two red runs of the day (the audit on `be2328cb`, Larastan on `2318bbfa`).

## Item 3: FDS Cards' AI fields

Not done yet, and not possible from this container as asked: there is no access to production's data (the task
types, tasks and employees the owner added are only there, and this container holds no sign-in to the live
application). Put to the owner in the report of 1 December; the routes, in the order offered:

1. **In the product, a few minutes**: choose FDS Cards in the top bar, AI coach → Teach the AI. The company card
   already shows what the CRM and Content know about the brand (the shared profile); the three **Draft with AI**
   buttons (the planner's own notes; task types and tasks; people) read the real types, tasks, team and history, fill
   only what is empty, and a manager reads and saves. The AI never saves on its own, by rule.
2. **Written here from the owner's screens**: pictures of Settings → Task types and Tasks and of Team & skills, and a
   few lines on how the team works; the texts come back ready to paste.
3. **Done here end to end**: a manager's sign-in for `app.hexa-tech.uk` given through the secure credential form
   (`request_credential`; never pasted into the chat), with which this container reads the planner's set-up and
   writes the notes through the planner's own endpoints (`scratchpad/fds/read.sh` reads; only what is empty is
   filled). The only token the admin API takes is the staff sign-in itself (`auth_token` in the browser's storage;
   integration tokens reach only `POST integrations/leads`), so it is the owner's whole sign-in: sign out in that
   browser afterwards (it revokes the token) and remove the secret from the environment. **While such a secret is
   stored, every request from this environment to the live site is signed in** — the live checks that expect 401
   without a login will read 200 or 403 instead.

Whether FDS Cards should keep its own set-up (Settings → Brands → Its own) before the notes are written is the
owner's: with a shared set-up, what the AI is taught is also Hexa Academy's.

## What the owner does by hand

Nothing for release 9.

## Left open

- Content does not read the shared company profile (see the decisions above).
- Teach the AI's form does not re-read after another manager saved; a reload shows it.
- The assistant's conversation still lives in the browser's session.
- Everything left open in `2026-11-30-hexatech-handoff.md` still stands.
