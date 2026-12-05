# HexaTech handoff — 3 December 2026, second session (the rest of the required-columns scan)

The same day's second session, on top of `2026-12-03-hexatech-handoff.md` (the Nightwatch issue: a lead's save that
failed when a required field was emptied) and `2026-12-02-hexatech-handoff.md` (accounts, sign-up, trial, payment and
roles; billing's fixes still wait on its branch for the owner's go-ahead). Branch `claude/confident-pascal-r22bor`.
The deploy recipe is `docs/landing-page-builder.md` §6.

## The owner's request

Finish what the morning left open: every rule `scripts/required-columns-scan.py` lists — a rule that accepts null
for a column PostgreSQL requires — confirmed on PostgreSQL, the confirmed faults fixed with a test, the rest named as
fine or left with a reason. "Done when: every hit of the scan is either confirmed fine, fixed with a test, or listed
in the handoff with the reason it was left."

## What was found

All **315** rules were sent `{"<field>": null}` over HTTP, to the application running on a PostgreSQL database built
from every migration (the method is under "How the probe was made"). The answers, rule by rule, with the answer
before and after the fix, are in **`docs/required-columns-probe-2026-12-03.md`**.

| Answer | Rules |
|---|---|
| 500, `SQLSTATE[23502]` (the fault) | **135** |
| 200, 201 or 422 (fine as it was) | 169 |
| another 500 (not a null: an undefined array key) | 1 |
| not run, judged by reading | 10 |

The 135 are in 22 models. Where they were (rules that failed / rules scanned in that controller):

- **The chat widget's settings** 25/25 and **the assistant's behaviour and model** 15/15 — every colour, select,
  switch and number of those three forms. A cleared colour box or a select set back to nothing failed the whole save.
- **Reservations** 15/15, **booking rooms** 13/15, **venues and their bookings** 8/8, **properties** 2/5.
- **The knowledge base** 13/13, **pop-up rules** 11/11.
- **Tiers** 9/10, **benefits** 2/4, the full admin's **rewards** 1/1 and **offers** 2/2 (`applies_to`).
- **Service categories** 5/5 and **service staff** 5/7; **custom fields** 3/3, **email templates** 2/3, a **lead
  form**'s default source 1/3, a **guest tag**'s colour 1/13.
- **A member's language**, in both admins (`PUT admin/members/{id}`, `PUT admin/loyalty/members/{id}`). The
  member's own profile (`PUT member/profile`, the app's settings screen) had the same fault and is not in the scan:
  its controller never names the `User` model.

Fine as they were, among the controllers the morning named as unverified: booking extras, service extras, services
and the voice agent (fixed in their controllers in release 6, `EmptyRequiredFieldsTest`), guests, leads, companies,
planner tasks and templates, CRM tasks, the loyalty workspace's campaigns, push, SMS, places, rewards and offers,
appointments, service bookings, reviews, team, sign-up.

## What was changed

**A field a person may leave empty, whose column has a default: the model keeps it** (`App\Traits\KeepsRequiredColumns`,
the model's `REQUIRED`; an existing row keeps its value, a new row gets the table's default, the rest of the form is
saved). 121 of the 135 rules, 22 models:

| Model | `REQUIRED` |
|---|---|
| `ChatWidgetConfig` | the 25 required settings of the widget's look and behaviour (every one but `widget_key`, `api_key`) |
| `ChatbotBehaviorConfig` | `assistant_name`, `sales_style`, `tone`, `reply_length`, `language`, `is_active` |
| `ChatbotModelConfig` | `provider`, `model_name`, `temperature`, `top_p`, `max_tokens`, `frequency_penalty`, `presence_penalty`, `reasoning_effort`, `verbosity` |
| `BookingRoom` | `max_guests`, `bedrooms`, `inventory_count`, `sort_order`, `is_active` |
| `ServiceCategory`, `ServiceMaster` | `sort_order`, `is_active` |
| `KnowledgeCategory` | `priority`, `sort_order`, `is_active` |
| `KnowledgeItem` | `priority`, `is_active` |
| `PopupRule` | `is_active`, `url_match_type`, `visitor_type`, `priority` |
| `LoyaltyTier` | `color_hex`, `icon`, `qualification_window`, `grace_period_days`, `sort_order` |
| `BenefitDefinition` | `sort_order` |
| `Reward`, `SpecialOffer` | `applies_to` |
| `Property` | `timezone`, `currency` |
| `Venue` | `is_active` |
| `VenueBooking` | `catering_required`, `av_required`, `status` |
| `Reservation` | `num_rooms`, `num_adults`, `num_children`, `meal_plan`, `payment_status`, `status`, `task_completed` |
| `GuestTag` | `color` |
| `CustomField` | `required`, `is_active`, `show_in_list` |
| `LeadForm` | `default_source` |
| `EmailTemplate` | `category` |
| `User` | `language` |

Each list holds exactly the columns that failed, nothing added "while there".

**A value that cannot be empty: the rule refuses it** (`filled` in place of `nullable`, so the answer is a 422 with
"The … field must have a value." instead of a 500). 14 rules:

- a name on update: a booking room, a service category, a service staff member, a knowledge category, a pop-up rule;
- a knowledge answer's `question` and `answer`; a pop-up rule's `trigger_type` and `message`;
- a reservation's `property_id`, `check_in`, `check_out`;
- **a room's price** (`base_price`, on create and on update). It has a default (0) and could have been kept like the
  rest; it is refused instead because it is money: an emptied price is said, never read as "free" on a new room.

**Beside them**

- `MemberDetails::update` treats a language sent empty as not sent, so the audit (`member_updated`) names only what
  was written. `User::REQUIRED` covers every other writer of an account, the member's own profile among them.
- `ReviewController@sendInvitation` read `$data['form_id']` when the request named no such key: "Undefined array key"
  and a 500. It answers 422 "No form specified and no default form exists." now. Found by the probe, not a null fault.
- `scripts/required-columns-scan.py` also reads `app/Services` and `app/Http/Requests` and the array form
  `['sometimes', 'nullable', …]`. It prints **306** rules now (315 − the 14 rules changed + 5 it could not see
  before). Those 306 are the checked set: **a new line is a new candidate**. The five new ones are fine: a brand's
  colour and a content post's title name the wrong table (their own columns take a null), two are the Posts
  screen's filters, one is the loyalty workspace's offer (`applies_to`, read as "all" before the save).
- `CLAUDE.md`, "Admin API rules": the rule in one paragraph (keep, or refuse with `filled`; never an identifier, a
  token, money or ownership in a list).

Nothing under `/api/v1/booking/*` or `/api/v1/services/*` was changed, no portal or money rule, no migration, no
frontend file.

## Three decisions the owner may want another way

Each is one line to change; the tests name them.

1. **A room's empty price is refused (422).** Release 6 chose the other way for extras (`BookingExtraController`,
   `ServiceExtraController`: an emptied price keeps the stored one, a new extra without a price costs 0). The task's
   word for this job was "never list … money", so rooms follow that. The admin's room form never sends an empty
   price (it sends 0), so nobody meets the sentence there.
2. **`applies_to` sent empty keeps what the reward or offer has** (a new one gets the table's "all"). The loyalty
   workspace reads an empty one as "all" before it saves, on update too. The full admin's store already did; its
   update now keeps, which never widens an offer by accident.
3. **A tier's grace days and window sent empty keep their values** (a new tier gets 90 days, `rolling_12`), like its
   colour and icon.

## What was left, and why

- **Ten rules not run** (each in the record's table with its reason): three `transcribe` endpoints (an audio file and
  the speech provider; `language` is a hint, never stored), the content workspace's `quick-setup` (a paid AI call;
  blank values are filtered before the save), `chatbot/message` (an AI call; `session_id ?? Str::uuid()`), three
  reads (`tasks` and loyalty `events` filters, the planner's `estimate`), the portal's quote rules
  (`(int) ($data['party_size'] ?? 1)`), and the public `services/payment-intent` (answered 400 here: online payment
  is off locally; the size is read as `?? 1`, and the public widget is not to change).
- **What the scan cannot see** (its docblock says so): a rule in a file that never names the model, a rule built
  from a variable (`$text = ['sometimes', 'nullable', …]`), and a null a controller writes by itself. Looked at by
  hand for the two places most likely to hide one: every rule in the application that takes a null `language`,
  `user_type` or `wants_*` (the `users` table — only the member's own profile, fixed), and the content workspace's
  `ContentRules` (its required columns use `sometimes` without `nullable`: a null is refused there). Not swept
  beyond that.
- The record is of 3 December's code: a rule added later is the scan's new line.

## Checks

- **The probe, before and after**: 353 requests before (the scan's rules, and 30 more fields of the widget's and the assistant's forms
  that the scan had not listed), 135 answered 500 with 23502. After the fix the same requests: **none answered 5xx**; the 135 answer
  200/201 (121) or 422 (14). Kept values read back over HTTP and in the database (the widget's colours, the
  assistant's tone and token limit, a member's language with the audit naming only the other field, the member's
  own profile).
- New: `tests/Feature/Admin/EmptiedFormFieldsTest` (11, PostgreSQL only: the confirmed faults replayed over HTTP by
  area — kept values, the table's defaults on a new row, the fourteen refusals, the invitation). Extended:
  `tests/Feature/Models/KeepsRequiredColumnsTest` (5 → 9: every confirmed model names its columns; no list names an
  identifier, a token, a price or a name; on PostgreSQL every listed column of every model is required **and has a
  default**; every confirmed model's real table through new-with-nulls, own values, nulls again). Both fail on the
  code before the fix (14 of their 20 tests on PostgreSQL).
- SQLite, the scoped sweep (`scripts/test-php.sh`, 82 runs): **8,196 passed, 45 skipped, none failed**.
- PostgreSQL (`scripts/test-pg.sh hexa_test`, 82 runs): **8,223 tests, 8,177 passed, 9 skipped, 37 failed — every one
  on `tests/pgsql-known-failures.txt`** (`scripts/pg-known-failures.py` answers 0: none new).
- Larastan: no errors.

A note for the next run on PostgreSQL: export only `DB_HOST`, `DB_PORT`, `DB_USERNAME` and `DB_PASSWORD` for
`scripts/test-pg.sh`, as its header says. Exporting the whole `.env` (`set -a; . ./.env`) also exports `APP_ENV`,
which phpunit.xml does not force back to `testing`, and `RewardCancellationConcurrencyTest` then fails its own guard
("may only commit in an isolated test database") — a failure of the invocation, seen here once, not of the code.

## How the probe was made (to repeat it for a new line of the scan)

- A copy of the test database (`createdb -T hexa_test hexa_probe`), one organisation with a default brand, one
  staff account whose address is in `PLATFORM_ADMIN_EMAILS` (so every area's own access rule is out of the way) with
  a Sanctum token, the organisation's `plan_features` holding `{"brands": true}` for the brand endpoints.
- `DB_CONNECTION=pgsql DB_DATABASE=hexa_probe php artisan serve --no-reload`, with `APP_DEBUG=true` so the answer
  carries the SQLSTATE, `MAIL_MAILER=log`, array cache and session, and **`SAAS_API_URL` and `SAAS_PLATFORM_URL`
  pointed at an address nothing listens on** (`http://127.0.0.1:9`): the sign-up probes otherwise call billing's
  real address (the proxy refused the one call that tried; nothing reached billing).
- For each rule: create the row through the API, then send only `{"<field>": null}` to its update (and to its create
  with the rest of a valid body). 500 with "null value in column" is the fault; 200, 201 and 422 are fine. A member
  needs a tier first; a bookable appointment needs a service staff member with the service and a week of hours.
- No AI or speech endpoint was called (`api.openai.com` answers from this container: a probe there would spend).

## Deploy (3 December)

- By the source-patch recipe on `origin/main` **69ff5a9** (nothing landed while the release was built): **36 files, 3
  added, 33 changed, none deleted**; parity: the artifact's tree equals the branch tip, file for file (the whole
  tree, not only the listed paths). **No migration and no frontend file**, so no build of the SPA was committed
  (Cloud builds it itself, from an unchanged source).
- **On the artifact**: the scoped PHP sweep on SQLite — **8,196 passed, 45 skipped, none failed** (82 runs); on
  PostgreSQL the touched suites (Models 16, Admin 128, CrmWorkspace 227, Knowledge 24, Chatbot 48, Reviews 10,
  LoyaltyWorkspace 758 — none failed); Larastan no errors; the artifact's own application run on PostgreSQL and
  probed again: 318 requests, none answered 5xx.
- Production before the push, read only: `sites.hexa-tech.uk/hexa-academy` 200 with no `rp-` marker;
  `POST api/v1/admin/booking-rooms` with only `{"base_price": null}` (no name, so nothing can be created) answered
  422 naming `name` alone — the new rule names `base_price` too, which is the content check after the push.
- Production **0ea2df1**, pushed 09:43 UTC. **Live by content** at 09:46, three minutes later: the same request
  (`POST api/v1/admin/booking-rooms` with only `{"base_price": null}`) answers 422 naming `name` **and**
  `base_price` ("The base price field must have a value.") — the new rule; nothing could be created and the list of
  rooms is still empty. Read only, 200: `/`, `/login`, `/register`, `/crm`, `/loyalty`, `/time`, `/account/team`;
  the admin's lists of every model that got a list (`booking-rooms`, `widget-config`, `chatbot-config/behavior`,
  `chatbot-config/model`, `tiers`, `members`, `reservations`, `knowledge/items`, `popup-rules`,
  `service-categories`, `service-masters`, `properties`, `venues`, `benefits`, `rewards`, `offers`, `custom-fields`,
  `lead-forms`, `email-templates`, `guests/tags`); `hexa-academy` 200 with no `rp-` marker. No write was sent to
  production.
- The branch was brought up to main by a merge (`e249a74`); the trees were the same.

### CI on 0ea2df1, and the follow-up it needed

https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/47078817908 — the three SQLite shards, Larastan and
the SPA on Node 24 and 26 green. Two jobs red:

- **PostgreSQL 18: one new failure**, `LoyaltyWorkspace\MembersTest::test_the_list_holds_this_organisations_active_
  members_newest_first_with_the_figures`. The members' figures count each tier's members with a `GROUP BY` and no
  order, and the test compares the answer's order. The new tests of this job run before it and moved the ids the test
  database hands out; with those ids PostgreSQL 18's hash aggregate answered the two tiers the other way round. It
  passed here on PostgreSQL 16 (which sorted) and was reproduced by making it hash
  (`PGOPTIONS='-c enable_sort=off -c enable_indexscan=off -c enable_bitmapscan=off'` with the tiers' ids CI had).
  **Fixed in `MemberDirectory::figures`: `orderBy('tier_id')`** — the answer has a defined order (production
  answered its four tiers as 719, 721, 722, 720 before). One line, shipped as a second source patch (below).
- **Dependency audit: a new advisory, not the one the handoffs name.** `composer audit --locked` fails on
  `laravel/framework` — "Laravel: Empty array key validation bypass", CVE-2026-142611,
  https://github.com/advisories/GHSA-cq3g-fj94-c8p3, medium, affected `>=13.0.0,<13.43.0`, reported 3 December
  00:16 UTC. `composer.lock` holds **v13.40.0**, so production is on an affected version. It already failed the
  morning's run on 69ff5a9; the `minimatch` step comes later in the job and no longer runs. **Not touched here** (a
  framework upgrade is its own job with its own sweep) — see "Open".

### The follow-up deploy (the figures' order)

- By the same recipe on `origin/main` **0ea2df1**: `app/Services/Loyalty/MemberDirectory.php` and this file; parity
  with the branch tip over the whole tree. No migration, no frontend file.
- **On the artifact**: the scoped PHP sweep on SQLite — **8,196 passed, 45 skipped, none failed** (82 runs); on
  PostgreSQL LoyaltyWorkspace 758, Loyalty, Unit/Loyalty 92, Admin 128, Models 16 and Member — nothing failed that
  is not on `tests/pgsql-known-failures.txt`; Larastan no errors; and the test CI failed on, run under the
  conditions that reproduced it (the hash aggregate, the tiers' sequence at 102796, 102800 and 102811): passed each
  time.
- Production **2a308d3**, pushed 10:31 UTC. **Live by content** at 10:35: `GET
  api/v1/admin/loyalty/members?brand_id=all&per_page=1` answered `figures.tiers` as 719, 721, 722, 720 before the
  push and through the build, and as **719, 720, 721, 722** from 10:35 on (the four tiers' counts still add up to
  the active members). Read only, 200: `/`, `/login`, `/register`, `/crm`, `/loyalty`, `/time`, `/account/team`,
  the workspace's members and start, the admin's members, tiers, rooms, reservations, widget and chatbot settings;
  `hexa-academy` 200 with no `rp-` marker in the page or its kit stylesheet. No write was sent to production.
- **CI on 2a308d3** (https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/47086882615): **PostgreSQL 18
  green** (only known failures), the three SQLite shards, Larastan and the SPA on Node 24 and 26 green. The
  dependency audit is red on the `laravel/framework` advisory alone ("PHP packages have no known advisories"; the
  later steps are skipped) — see "Open".
- The branch was brought up to main by a merge (`c0f44a0`); the trees are the same. **The next source patch's
  baseline is `origin/main` 2a308d3**, the merge-base of the branch.
- The copy of this file `main` holds ends before these lines (they were written after the push); the branch's is
  the whole one.

## Open

- Billing (`hotel-tech-saas`): the fixes of 2 December wait on `claude/ecstatic-albattani-khij7a` for the owner's
  go-ahead to deploy (`2026-12-02-hexatech-handoff.md`, "What was changed in billing").
- The three decisions above, if the owner wants one the other way.
- **`laravel/framework` 13.40.0 is under a new advisory** (an empty-array-key validation bypass, fixed in 13.43.0;
  "CI on 0ea2df1" above). It fails CI's dependency audit on every commit until the framework is upgraded: upgrade,
  the whole sweep on both databases, deploy. Offered to the owner as a task of its own on 3 December.
- CI's dependency audit, the `minimatch` advisory in the SPA's build tools (2 December): its step no longer runs
  while Composer's fails first; look again after the upgrade.
- Nightwatch: still no connector in a cloud session (`2026-12-03-hexatech-handoff.md`, "Nightwatch"); the owner
  pastes an issue, or connects it at `https://claude.ai/customize/connectors`.
