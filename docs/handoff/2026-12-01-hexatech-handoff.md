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

## A second session this day: CRM email drafts ("more broad than what we needed")

Branch `claude/kind-fermat-s737hn`, cut from main at `40c04fa`. Runbook: `docs/crm-workspace.md` "How an email is
planned and written (2026-12-01)". Rules: `CLAUDE.md`, CRM-workspace code rules, "Customer email drafts".

**The owner's request** (with a picture of a lead's AI tools → Response email): "I struggled in CRM portal AI email
response feature … Main goal is to generate responses, follow ups, new proposals with AI, regarding customer details,
previous communications etc, using our company style, best email practice, achieve our goals with communication … Now
it works, but emails not quite good enough, it is more broad than what we needed, review the system and provide
necessary improvements."

**What was found.** The pipeline was sound where it had been worked on most (commercial limits, price checks, quote
arithmetic, holds). The drafts were general for reasons upstream of the writing:

1. The search for company knowledge matches words. A request in another language, or in other terms than the
   library's, found little: on a synthetic German enquiry (price, delivery time, sample) it returned two of the six
   answers that mattered and nothing on production or shipping, so the draft could only say "we will tell you once
   production confirms".
2. The writer got five separate lists of messages and no statement of who owes the next message, how long the customer
   has waited or how many times we already wrote. Our own sent emails were labelled `other`.
3. Brand voice, email instructions, sales guidance, the preferred next step and the goal sat among sixteen "our
   business" fields beside the overview, values and proof; the instructions named none of them. The website chat's
   persona was sent too.
4. The instructions were five dense paragraphs, four of them about what must not be promised. Nothing said what a good
   email is, what it is for at this stage of the pipeline, or which follow-up this one is.

**What changed** (all in the writer; the commercial rules and the server's checks are as they were):

- `Crm\EmailDraftBrief`: one `conversation.timeline` with each message's side, `conversation.state`, `writing_style`
  apart from `our_business`, no chat persona, no duplicates.
- `Crm\EmailDraftPrompt`: the instructions in sections — reading the input, the plan, substance, the thread, who may
  authorise terms, commercial limits, style — and one task per kind. A late reply says so; a follow-up knows its number.
- The plan fields `intent`, `unanswered`, `next_step` for all three kinds, before the subject and body. Staff see them
  under Conversation assessment, open when something is unanswered, with the hint to add the facts and revise.
- `Crm\EmailSearchPlanner`: one short request before a reply or proposal for search phrases in the library's own words
  and the titles an answer needs; fail-open; `CRM_EMAIL_SEARCH_PLANNER=false` switches it off. It is a second paid
  request per reply or proposal (the email model at low reasoning, a few hundred tokens out).
- Pipeline steps and the day the enquiry was received reach the writer; the enquiry form's fields join the search.
- The workspace: the count of saved style fields under Sources used, a notice when none is saved, and the email
  instructions hint now says an email one was happy with can be pasted as an example of style.

**How it was checked.** `tests/Unit/Support/EmailDraftBriefTest.php` (4) and `LeadAssistantTest` (30, four of them
new); the whole PHP suite by `scripts/test-php.sh` on SQLite: 82 scopes, 8,117 passed, 31 skipped, 0 failed; PHPStan
clean on the nine changed PHP files; `npx tsc -b`, eslint on the changed files and the whole vitest suite (7,685) green.
Not run on PostgreSQL: the two new queries are a plain ordered read of `pipeline_stages` and of `knowledge_items`.

**With the real model.** The owner saved an OpenAI key on the cloud environment (a network secret for
`api.openai.com`; the proxy injects it, no variable holds it). The code of main and of this branch each wrote, with
GPT-6.2 Sol, for three synthetic leads of a made-up card maker with twelve knowledge answers in English:

- *A German first enquiry, answered six days late* (price, delivery time to Munich, a sample). Main found 2 knowledge
  answers and wrote "we are clarifying the production time with our workshop and checking the transit time
  separately". This branch found 7 (the search phrases worked with the real model) and wrote: an apology in a clause,
  production 7–10 working days after the proof, DHL Express 2–3 more, the sample pack and its price, the two nearest
  listed prices with an exact quote offered for 200, and one request (the vector file, proof within a working day).
  Open questions for staff: the exact price for 200, the shipping charge. With a manager's comment giving both, the
  next draft stated them and left nothing open.
- *A second follow-up* (answered 15 days ago, one reminder 8 days ago, no reply). Main and the first version of this
  branch both answered "wait: the next move is hers". The instructions now say that silence is the reason for a
  follow-up, and wait is for a later date the buyer named or a last message under three days old; the model then wrote
  47 words from a new angle ("your layout doesn't have to be final … could you send the layout you have so far?"). A
  lead whose buyer wrote "our partners meet on the 16th, I will come back after that" still gets "wait".
- *A proposal with a product limit* (40 NFC cards in metal; minimum 50; no hybrid price in the library). Both sound;
  this branch's opens on the requirement, says what is checked before the quote and lists three open questions for
  staff.

Before the key arrived the same requests went to a stand-in model (Claude Sonnet); that caught staff notes written in
the email's language and the answer counted as a follow-up, both put right in the instructions.

**Deployed** on 1 December by the source-patch recipe: a worktree from `origin/main` at `40c04fa`, the 29 files of
`git diff --name-status` applied (4 added, 25 changed, none deleted, no migration), parity empty against the branch
tip. On the artifact: `tests/Feature/CrmWorkspace`, `tests/Unit/Support`, `tests/Feature/Crm`, `tests/Unit/Chatbot`,
`tests/Feature/Chatbot`, `tests/Feature/Ai` — 900 passed, 1 skipped, 0 failed; `npx tsc -b`; vitest 7,685 passed; a
fresh build. The live check looks in the CRM bundle (`/spa/assets/CrmApp-*.js`) for `neutral business style`, a
sentence only this source has. Nothing to set in Laravel Cloud: the search plan is on unless
`CRM_EMAIL_SEARCH_PLANNER=false` is added. A lead tab left open across the deploy shows drafts made before it as they
were; a fresh draft uses the new writer.

**Set-up notes for the next session on a cloud container.** PHP 8.5 was built from the source tarball inside
`mirror.gcr.io/library/php:8.5-cli` (`dockerd` has to be started by hand; `docker create` + `docker cp
<id>:/usr/src/php.tar.xz`). `apt` reaches `archive.ubuntu.com` over plain HTTP only and hangs on
`security.ubuntu.com`: disable that source first. Composer's dist cache is filled from shallow fetches as the 31 October
notes say; `phpstan/phpstan` has no `source` in the lock and is fetched from `github.com/phpstan/phpstan` at its
`dist.reference`. Tests need a local `.env` with an `APP_KEY`.

**Left open**

- The owner's and the team's reading of the first drafts on real correspondence.
- Company style is only as good as what is saved: Settings → Our business → Brand voice, Sales and claims guidance,
  Email writing instructions (with a pasted example). With none saved a draft is neutral and now says so.
- A price our own earlier email quoted is not a source for the price check; restating it needs the approved quote or a
  manager's comment, as before.
- Wording a manager approved is an example for the same lead only. Using approved emails as the brand's examples for
  other customers would carry one customer's details into another's draft and was left alone.
- Briefs and strategies keep the earlier context and instructions.

## A third session this day: the live audit of the CRM email assistant

Same branch (`claude/kind-fermat-s737hn`), on top of the release above. Runbook: `docs/crm-workspace.md` "The live
audit of 1 December". The cases are `tests/Feature/CrmWorkspace/EmailAuditRegressionTest.php`.

**The owner's brief**, after reading seven live drafts on four FDS Cards leads: keep one editable email with a few
internal notes; no new stages, questionnaire or approval screen; find the demonstrated failure before changing code; no
cosmetic prompt expansion; at most three further live generations; no customer email sent, no lead stage changed.

**What this session could and could not see.** Neither the live CRM nor the seven outputs were reachable from the
cloud container (no sign-in to production, the Drive connector without permission). The findings were taken as the
owner wrote them and each was rebuilt as a case here. The saved FDS business profile and the eight updated knowledge
answers were not read and are not written by any of this: every change is in code, and the instructions gained no
FDS-specific words.

| Finding | Cause found | Change |
|---|---|---|
| 699 DroneLab: USD for a UK enquiry | `lead.currency` fell back to the organisation's currency and was handed to the writer as the lead's | `EmailPricing` settles one currency with its reason; the price check refuses another; the correction names it |
| 689 Lleggo: quotation reopened, USD asked for, payment hold | the same currency default; our own AUD quotation was no source for a figure; nothing said the message continued a conversation; the plan listed the whole thread's open points | `pricing.quoted_by_us`, `reply_is: continuation`, `toAnswer` (latest unanswered, not the sync's mark), `EmailTermsGuard`, open questions scoped to the message |
| 646 Re-En-Invest: checklist in the email | this morning's instruction "say exactly what is missing and what settles it" | one sentence names the open points; the list stays in the notes |
| 644 KinForge: reply waits, follow-up written | already right | held by a test |
| Document "Could not be read", zero passages | the Word reader built the whole document and failed on a vector logo; content controls dropped; deleted text read | `DocxText`; `reference_only` documents; failed ones become background when read |
| Unrelated answers in the context | one pooled search matching "cards" everywhere | per-topic search whenever topics are planned; programme answers for programme questions; three phrases for a continuation |

**Three live generations** (GPT-6.2 Sol, reconstructions with an organisation currency of USD and a price list in GBP,
EUR and USD): a UK first enquiry came back at "£249.00 excluding VAT and shipping", 78 words, the transit time named
as still to confirm; an artwork resend after an AUD quotation came back as 32 words acknowledging the PDF and naming
the proof as next, with no price, no currency and no payment in the email or the notes; a German order with a
manager's EUR 1,637 came back with the price, "ohne QR-Code", no sample, the known chip facts and one sentence for the
three open technical points, which were listed for staff. The deployed code handed the writer `lead.currency: USD` for
the first two. The artwork case still loaded ten answers; the search plan for a continuation was narrowed afterwards
and checked by tests only (the three runs were used).

**Checked.** The whole PHP suite on SQLite (`scripts/test-php.sh`: 82 scopes, 8,125 passed, 31 skipped, 0 failed); the
whole frontend suite (7,686), `npx tsc -b`, eslint on the changed files; PHPStan on the changed PHP files; on
PostgreSQL 16 a database from every migration (the new one last) and the assistant, audit, builder-knowledge and
chatbot test files (48 passed). One fixture of this morning's test gave `pipelines` no `slug`, which only
PostgreSQL refused: put right.

**Deployed** on 1 December by the source-patch recipe: a worktree from `origin/main` at `16ad426`, the 46 source files of
`git diff --name-status` (5 added, 41 changed, none deleted; the built folders left out and rebuilt), parity empty
against the branch tip. One migration, `2026_12_01_150000_add_reference_only_to_knowledge_documents`: a column with a
default, and documents marked "Could not be read" become background. On the artifact: `tests/Feature/CrmWorkspace`,
`tests/Unit/Support`, `tests/Feature/Crm`, `tests/Unit/Chatbot`, `tests/Feature/Chatbot`, `tests/Feature/Ai`,
`tests/Feature/AdminAccess` — 1,003 passed, 1 skipped, 0 failed; `npx tsc -b`; vitest 7,686; a fresh build. The live
check looks in the CRM bundle for `The currency is not established`, a sentence only this source has. Nothing to set
in Laravel Cloud.

**Left open, and missing business facts**

- Whether `FDS-Cards-full-info.docx` reads now was not seen: press **Read again**, look at **What the assistant
  read**. It stays **Background only** until a manager switches it.
- The country a UK or Australian lead is recognised by is the contact's country field, else the address's country
  domain, else the calling code. A lead with none of these and prices in several currencies gets no amount and a note.
- FDS's prices in AUD and USD: the builder rows carry GBP and EUR. A customer in another currency is priced only from
  an approved quote, a manager's comment or our own earlier quotation.
- A shipping time to the UK and outside the EU, and which chip and read range apply to which card, were the open
  points in the live runs: they are knowledge answers to add, not code.
- The terms guard reads words in five languages and catches the plain cases only.

## A fourth session this day: the live CRM audited after the release

No code changed. The owner asked for an audit of the open CRM (FDS Cards: organisation 19, brand 23) after the
release above: the business profile, the AI settings, the knowledge answers, the company document and up to five
draft-only generations on real enquiries, with settings improved where justified and a brief for Codex only if code
still needs work. It does: `docs/crm-email-codex-brief.md` holds fifteen items with their causes,
expected behaviour and cases. Start there.

**How the live CRM was reached.** The cloud session has no browser control and no attached computer. The owner made
an admin API token (Settings → Integrations → API tokens) and saved it as a network secret of the cloud environment
for `app.hexa-tech.uk`; every read and the few writes below went through the admin API with it. It can be revoked on
that page when the audit is closed.

**What was read.** The saved profile (16 fields filled by hand, revision 11: sound, and already saying which currency
goes with which market), the chat assistant's behaviour and model, all 71 knowledge answers (the builder rows carry
GBP, EUR and USD and were checked on 1 December), the document (`FDS-Cards-full-info.docx` now reads: 19 passages,
18,796 characters, background only — right, since it holds an old EUR price table and "next day" promises), and the
threads of five leads.

**Five live drafts, nothing sent** (server start to finish: 22.5 s, 17.0 s, 22.5 s, 12.6 s, 8.9 s):

| Lead | Mode | Result |
|---|---|---|
| 699 DroneLab | reply | Right. 131 words, pounds from what we had quoted, the sample's limits, the 50-card minimum, 20–25 working days, the thicknesses, one next step. No price for the bespoke run: none is recorded |
| 689 Lleggo | reply | Right. 35 words acknowledging the file. The currency behind it settled GBP from an automated order email because the staff's AUD quotation was not among the emails read (brief, item 2) |
| 646 RE-EN-INVEST | reply | Better, not finished. 225 words (297 before), EUR 1,637, no QR, no sample; two sentences still list about twelve open points (item 4) |
| 673 1. FC Kaiserslautern | reply | Correct and too cautious. German, 36 words: "I will check whether we can invoice". The library's answers on payment and samples were not found (item 3) and no answer states the payment methods |
| 648 ROYA Activewear | follow-up | Wrong. `wait`, "no additional follow-up was requested", five days after our last message (item 1) |

**Settings changed on the live brand** (each a single field, the earlier values kept in the session's notes):

- The chat assistant's identity. It read "the AI assistant for Kolotikovs, a services company … book a discovery call
  … never promise a final price", against a brand that publishes its prices. It now names FDS Cards, what it makes,
  and when a price may be given. The website chat and the inbox's reply drafter read it; the email writer does not.
- Search keywords on six knowledge answers that had none (samples, prepayment, the start of production, the order
  process, production time, delivery), in English with the German, French and Spanish words customers use. Checked
  offline against the live library first: the samples answer is now found for a sample question.

Left as the owner set them: the chat's sales style "Proactive" (stored as `aggressive`) beside "never pushy" in its
custom instructions, the organisation's currency (USD for a London company; the code no longer falls back to it), and
the wording of every knowledge answer.

**Found on the way.** The mail bridge stores every message eight hours later than it was sent (brief, item 5); the
bridge is not in this repository. None of the eight leads looked at has an approved quote saved, which is the one
place a negotiated price and its currency are pinned.

**Missing business facts** (the writer says "to be confirmed" because nothing is recorded): whether a customer may pay
by invoice and after delivery; the sample prices staff quote by hand; a guide price for through-cut and other bespoke
work; the NFC construction and whether every card is read-tested; VAT and import charges by destination; the dispatch
location and carrier; how long a quotation holds, payment stages and defect terms; prices in AUD.

## 2 December: the audit's fifteen fixes, and a writer that learns from a manager's comments

Same branch (`claude/kind-fermat-s737hn`). The owner's two asks: "anything else what need to be done to improve email
responses, what you can do and deploy", and "some option so system learn from our revised emails, when I do Comment
for the AI and regenerate". Runbook: `docs/crm-workspace.md` "What the writer is taught" and "The second round of the
audit"; rules: the last two bullets of CLAUDE.md's CRM section.

**What the writer is taught.** Under the comment on a draft a manager sees "Remember this for future emails" (ticked
unless switched off on that device). The call that writes the email restates the comment as one instruction for any
customer, or nothing when the comment is about this deal; `Crm\EmailLessons` keeps it (`crm_email_lessons`, 40 a
brand) and every later draft of the brand is handed it as `writing_style.lessons_from_corrections`. A text with an
amount, a currency, a payment term or an address is refused, and no price or terms check reads a lesson. The draft
that taught a rule shows it with Undo; the list is in Settings → Business profile (`admin/crm/email-lessons`: everyone
reads, a manager changes). One migration, `2026_12_02_120000_create_crm_email_lessons` (a new table, nothing altered).

**The fifteen items of `docs/crm-email-codex-brief.md`** are all changed. Items 1, 4, 5 (the guard) and 6 in the main
checkout; items 2, 3 and 7 to 15 by a second agent in its own worktree, reviewed line by line and merged, with three
corrections on top that the real data called for: a lead's EUR beside no value stays weak evidence (the Spanish and
German site forms send it, and without it such a lead fell to the house's USD); a reseller answer is the resellers' by
its title (the live one carries "volume discount" among its keywords and reached an ordinary buyer's draft); the
payment record hands on a currency only beside a payment that was made.

**Checked.** The whole PHP suite on SQLite (`scripts/test-php.sh`: 82 scopes, 8,147 passed, 31 skipped, 0 failed); the
whole frontend suite (515 files, 7,696 passed), `npx tsc -b`, eslint on the changed files; PHPStan on every changed PHP
file; on PostgreSQL 16 the new migration and the five email test files (60 passed). The search fix was also run
offline against the 71 live answers: "payment by invoice for the sample pack" now finds the sample, prepayment and
production-start answers, where it found the proofing answer alone. The screens were checked by render tests, not by
eye: this container has no sign-in to the live SPA.

**Deployed** on 2 December by the source-patch recipe from `origin/main` at `f6ecd11`: the source files of
`git diff --name-status` (built folders left out and rebuilt), parity empty against the branch tip, the CRM, support,
access, chatbot and AI suites and the frontend suite on the artifact, a fresh build. The live check looks in the CRM
bundle for `Remember this for future emails`. Nothing to set in Laravel Cloud.

**Left open**

- The mail bridge (`contacts.hexa-tech.uk`, probably the `hexa-contacts` repository) stores every message eight hours
  late. This session could not attach that repository. Until it is fixed, day counts in a draft's state run up to
  eight hours short and a `CRM mail times are ahead of the clock` line appears in the log on each run.
- A colleague of the customer on a public mail domain, replying to all, is still read as ours when no address of ours
  is verified by the sync (`CrmMail::direction()`).
- Learning is from a manager's comment only. The email a manager edits by hand and approves is still an example for
  that customer alone; taking a rule from such an edit would go through `EmailLessons::learn()`.
- The business facts the writer still lacks are listed at the end of `docs/crm-email-codex-brief.md`; they are answers
  for the owner to give, then knowledge answers to add.

### Later on 2 December: the owner's facts, and attachments

The owner answered the eight questions. **In the live settings** (FDS Cards, through the admin API; earlier values
kept in the session's notes): knowledge answers 96, 97, 100, 104 and 717 corrected, five added (721 How can I pay, 722
bespoke at the same price, 723 the NFC chip and testing, 724 a defect, 725 a quotation's two weeks), and the profile's
`terms`, `guidelines` and `markets` brought into line (revision 12). One inference to confirm with the owner: "the same
price for any specification" was written as "no separate setup or tooling charge".

**In code**: the builder price rows no longer say bespoke work needs its own quote (the live rows change at the next
builder sync); the prompt's ban on a list price for a bespoke package yields to a brand that says the listed price
applies; `Crm\EmailAttachmentHints` reads a customer's words for a file that came with their message
(`conversation.state.unseen_attachment`, the staff note `check_attachment`); the server's notes are ordered by
`LeadAssistantWriter::noted()`.

**Attachments are not read.** The mail bridge sends no attachment data at all (checked on a live message that carried
a file: a row has id, participants, time and subject, its content a body). Listing and reading them starts in the
bridge's repository (`hexa-contacts`, not attached to this session).

