# HexaTech handoff — 3 December 2026 (a Nightwatch issue: a save that fails when a required field is emptied)

A short day on top of `2026-12-02-hexatech-handoff.md` (accounts, sign-up, trial, payment and roles; billing's fixes
still wait on its branch for the owner's go-ahead — read that file first). Branch `claude/ecstatic-albattani-khij7a`.
The deploy recipe is `docs/landing-page-builder.md` §6.

## The owner's request

The owner pasted a Nightwatch issue (the dashboard still cannot be read from a cloud session, see "Nightwatch"
below): `PUT /api/v1/admin/inquiries/{inquiry}` answered 500 eleven times on 26 November, 08:29–10:27 UTC, for
organisation 19, brand 23:

    SQLSTATE[23502]: Not null violation: null value in column "inquiry_type" of relation "inquiries"

## What it was

The lead form sent `inquiry_type: null` (the request body is 21 bytes: `{"inquiry_type":null}`). The rule accepts
null (`nullable|string|max:50`), the column did not, so the whole save failed.

**That error was fixed the same morning**: migration `2026_11_26_105000_allow_unset_inquiry_type` made the column
optional (shipped in 3f41530). Checked on production on 3 December through the admin API, read only: six leads have
no type now, which the old column could not hold, and the five leads of the failed requests were all saved later. The
Nightwatch issue can be marked resolved.

**The same weakness was still open for other fields.** The rules of a lead's update accept null for eight more
columns the table requires (`status`, `priority`, `num_rooms`, `num_adults`, `num_children`, `catering_required`,
`av_required`, `next_task_completed`), and the same request failed the same way — reproduced on PostgreSQL
(`null value in column "priority" …`). Probing the other daily forms against a real PostgreSQL database found it in
two more places: a **company** (`payment_terms`, `status`) and a **planner task** (`status`, `priority`,
`completed`). Contacts, CRM tasks and pipelines were fine.

## What was changed

- `App\Traits\KeepsRequiredColumns`: a model names the required columns a form may send empty in `REQUIRED`; on save
  a null for one of them keeps the row's value (a new row gets the table's own default) and the rest of the save goes
  through. Used by `Inquiry`, `CorporateAccount` and `PlannerTask`, so every writer is covered (both admins, the AI
  tools, lead forms, the widget).
- It is a list per model on purpose, not "every NOT NULL column": for some columns a null must stay a loud error
  (the trait's docblock gives the case).
- `scripts/required-columns-scan.py` lists the candidate rules of the same kind: **315** across the admin's
  controllers on 3 December. It is a heuristic (it matches columns by name), so a hit is a candidate, not a verdict.
  Confirmed and fixed: leads, companies, planner tasks. Confirmed fine: contacts, CRM tasks, pipelines. **The rest is
  unverified** — the controllers with the most hits are the chat widget's and chatbot's settings, reservations,
  booking rooms and extras, services and their extras, the knowledge base, pop-up rules, tiers and venues.

## Checks

- New: `tests/Feature/Models/KeepsRequiredColumnsTest` (5; the last runs on PostgreSQL's real tables) and two tests in
  `tests/Feature/CrmWorkspace/LeadsAndDealsTest`. The two lead tests fail on the code before the fix, on SQLite and
  on PostgreSQL.
- SQLite: CrmWorkspace 226, Crm 268, CrmTasks 18, Planner 59, TimeWorkspace 124, LeadForm 48, Models 11,
  ChatGptTools 44 — none failed. PostgreSQL (`scripts/test-pg.sh hexa_test`): CrmWorkspace 227, Planner 59,
  TimeWorkspace 124, Models 12, CrmTasks 18 — none failed.
- The application run on PostgreSQL and asked over HTTP: emptying each of those fields answered 500 before
  (a company's `payment_terms` and `status`, a planner task's `status`, `priority` and `completed`, a lead's eight)
  and 200 after, the stored value kept.
- The artifact's sweep and the deploy are in "Deploy" below.

## Nightwatch

`nightwatch.laravel.com` is on the environment's allowed hosts since 3 December (the owner added it), so its pages
answer. Its MCP endpoint (`https://nightwatch.laravel.com/mcp`) answers 401 without the owner's OAuth sign-in, and no
Nightwatch connector is among the account's connectors (Figma and Google Drive only), so a session still has no tools
for it. It is connected at `https://claude.ai/customize/connectors` (a custom connector with that URL), and read by
the next session that starts after. Until then the owner pastes an issue, as today.

## Open

- Billing (`hotel-tech-saas`): the fixes of 2 December wait on `claude/ecstatic-albattani-khij7a` for the owner's
  go-ahead to deploy (`2026-12-02-hexatech-handoff.md`, "What was changed in billing").
- The other candidate rules of `scripts/required-columns-scan.py` (above).
- CI's dependency audit on `main` (a `minimatch` advisory in the SPA's build tools), as on 2 December.
