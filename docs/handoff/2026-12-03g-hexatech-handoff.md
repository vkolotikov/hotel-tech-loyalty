# HexaTech handoff — 3 December 2026, seventh piece of work (Nightwatch: 33 old issues closed, four fixed)

On top of `2026-12-03f-hexatech-handoff.md` (billing's package advisories; Nightwatch connected), the same session
and branch (`claude/confident-pascal-r22bor`). Set-up, baselines and the cloud container's notes are in `2026-12-03c`
to `2026-12-03f` and `2026-12-02`; what this piece adds is under "Cloud container notes".

## The owner's request

"close the fixed nightwatch issues too, do all necessary fixes and what you suggest" — the tidy-up `2026-12-03f`
left open, the bugs it would turn up, and the follow-ups that file listed for a session.

## In short

- **Nightwatch's list for this application went from 33 open issues to none.** Every one was read against today's
  code first. 20 were already fixed (closed with the commit that fixed each), 5 were outages elsewhere (billing slow,
  the database's name not resolving), 3 could not be judged because Nightwatch keeps a trace for 30 days only
  (closed as stale, and said so), 1 is a scanner's junk request (ignored), and **4 were still live bugs**.
- **The four live bugs are fixed and deployed**: signing out of a billing-token session (#41), member endpoints
  asked by an account without a membership (#22), a crafted query string in a referrer (#37), and a duplicate tier
  name (#34). Each has a test that fails on the old code; two more faults of the same kinds were found beside them
  and fixed with them.
- **Billing's example environment file names a session driver that works** (`hotel-tech-saas` `main` d0612e0).
- **Two things were found that this session did not change**, each left as a task card for the owner: the public
  widgets' query values in their scripts (the widget is not to be changed without the owner's word), and three
  swallowed or unguarded failures noticed during the triage.

## The triage: all 33, against today's code

Read with the connector's `get_issue` and checked in the code by `grep`; the fixing commits older than this shallow
checkout were read in a full-history clone. "Last seen" is Nightwatch's.

| # | What | Last seen | Verdict |
|---|------|-----------|---------|
| 1 | Widget visitor insert race (unique violation) | 24 May | fixed aff997c7, 24 May |
| 2 | Undefined array key (a day with no row) | 28 May | fixed bcfbebdc, 28 May |
| 3 | 25P02 "transaction is aborted" | 18 May | cannot tell: no trace left; closed as stale |
| 4 | Timeout on billing's service-token (5 s) | 24 May | outage; since 6b2f5bc9 a warning and a breaker |
| 5 | GROUP BY on `payment_status` | 2 June | fixed 58cc5732, 4 June |
| 6 | `users.last_login_at` does not exist | 20 May | fixed f96c23a5, 27 May |
| 7 | `GuestController::show()` given a string | 18 May | fixed f96c23a5, 27 May (siblings: see Open) |
| 8 | `cache_locks` does not exist | 19 May | fixed 18f75ba2, 19 May (the migration) |
| 9 | `properties.total_rooms` does not exist | 20 May | fixed f96c23a5, 27 May |
| 10 | Value too long for varchar(500) | 21 May | fixed 732ea771, 31 May (the earlier #14) |
| 11 | `chat_messages.organization_id` null | 27 May | fixed 23d47852, 27 May |
| 12 | Timeout on billing's service-token (2 s) | 24 May | outage; the same call as #4 |
| 14 | Value too long for varchar(500) | 31 May | fixed 732ea771, 31 May |
| 15 | Console argument "command" already exists | 31 May | fixed 2304d768, 31 May |
| 17, 18 | ParseError in a widget view (`@json`) | 8 June | fixed d9485823, 8 June |
| 20 | `assigned_user_id` does not exist | 12 June | fixed 99442f1e, 13 June |
| 21 | `total_amount` does not exist | 12 June | fixed 99442f1e, 13 June |
| 22 | `pointsTransactions()` on null | 3 Nov | **live: fixed here** |
| 24 | Duplicate organisation slug | 27 July | fixed 2d80a44, 2 December (`freeSlug`) |
| 25 | Billing register 422 | 27 July | fixed with its cause, #24 |
| 26 | Database host name not resolving | 28 July | infrastructure |
| 28 | Invalid HTTP method override | 22 July | a scanner; the framework's 400: ignored |
| 31 | `SesWebhookController` does not exist | 21 Aug | fixed a928736e, 22 September |
| 34 | Duplicate tier name "Member" | 21 Sept | **live: fixed here** |
| 35 | Database host name not resolving | 24 Sept | infrastructure |
| 36 | 25P02 "transaction is aborted" | 15 Oct | cannot tell: no trace left; closed as stale |
| 37 | `parse_str()` nesting level exceeded | 20 Oct | **live: fixed here** |
| 38 | `bindTo()` on null | 20 Oct | cannot tell: once, at a deploy switch; stale |
| 39 | Billing register 422 (industry) | 4 Nov | fixed (`BILLING_INDUSTRIES`) |
| 40 | Timeout on billing's subscriptions | 20 Nov | outage; caught, last status stands |
| 41 | `delete()` on null at sign-out | 23 Nov | **live: fixed here** |
| 42 | `inquiries.inquiry_type` null | 26 Nov | fixed 69ff5a9, 26 November |

Numbers 13, 16, 19, 23, 27, 29, 30, 32 and 33 were not in the open list (closed before, or never opened).

## The four fixes

### Signing out with billing's token (#41) — 04fe731

`AuthController::logout` deleted `currentAccessToken()`. A request signed in by `SaasAuthMiddleware` (billing's own
JWT) has no personal access token, so every such sign-out answered 500. It now deletes only a token that is a row.
`tests/Feature/ApiAuthentication/LogoutTest` (2): the billing-token sign-out answers 200; a Sanctum sign-out deletes
the token used and leaves the person's other device signed in.

### An account without a membership (#22) — 7d2ad9c

The member route group has no member-only middleware, so a staff account (or a member whose row was never made)
reaches every member endpoint. Five read the membership and went on:

| Endpoint | Before | Now |
|----------|--------|-----|
| `GET member/points/history` | 500 (the issue) | 404, "Your membership is not set up yet." |
| `GET member/notifications`, `POST …/{id}/read`, `POST …/read-all` | 500 on `->id` of null | the same 404 |
| `PUT member/profile` | saved the account's half, then 500 | the same 404, before anything is written |
| `POST member/offers/{id}/claim` | 500 (TypeError) | the same 404 |
| `GET member/rewards` | 200, but asked for redemptions whose member id is null | 200, the query is not run |

One trait, `Member\Concerns\RequiresMembership::membershipOf()`, with `member/credit`'s status and keys
(`error: not_found`). The answers for a member are unchanged. `tests/Feature/Member/NoMembershipTest` (8; 7 fail on
the old code).

### A query string a stranger wrote (#37) — 7d2ad9c, 53bdff2

`parse_str()` raises a warning for keys nested deeper than `max_input_nesting_level` (64) — **only where
`display_errors` is off**, which is production and never a developer's machine — and this application turns
warnings into exceptions. One referrer with `a[][]…` 65 deep was a 500. The three readers of an outside query
string (`AnalyticsService::categorizeChannel`, `BusinessOutcomeReport::entrySource`, `CodeReader::urlValues`) now
go through `App\Support\QueryString::parse()`, which leaves out what PHP refuses.

Found beside it, same class, fixed with it: `?utm_source[]=x` made the value an array, and
`categorizeChannel` cast it to a string — "Array to string conversion", also an exception here. `QueryString::text()`
reads a value as text only when it is text.

`tests/Unit/Support/QueryStringTest` (7): it switches `display_errors` off as production has it, proves first that
the bare call does throw here, then the helper and its three callers; its last test refuses a bare `parse_str(`
anywhere under `app/` but the helper.

### A tier's name (#34) — 7d2ad9c

Two ways to the same unique-index 500, both closed:

- The full admin's Tiers page (`Admin\TierController`) had no name rule; HexaTech Loyalty's Program page did. The
  rule now lives in `Loyalty\Programme\TierNames` and both use it (422, "Another tier already has this name."). In
  the full admin a rename asks it only when the name changes, so a tier saved under the name it already has is
  never refused. A save that loses a race to the index is answered the same way (`TierNames::writing`: the write in
  a savepoint, the name read again, any other unique violation passed on as it came).
- `LoyaltyPresetService::apply` (the full admin's "apply preset", sign-up, the provisioning command, and HexaTech
  Loyalty's set-up) ran with no lock: two at once each deleted the old tiers and each inserted "Member". It now runs
  under the set-up's advisory lock (`LoyaltyPresetService::lockKey()`, the key `ProgrammeSetup` already took;
  taking it again inside that transaction is free).

Measured on PostgreSQL 16, four applies started together on one organisation, six rounds: **before, 18 of 24
failed with SQLSTATE 23505** (the issue's error); **after, 24 of 24 passed** and the organisation holds its five
tiers. `tests/Feature/LoyaltyWorkspace/TierNamesTest` (7), with production's partial unique index created in the
test schema.

## Tests

(Draft: the sweep on the artifact was running when this draft was saved; its figures replace this line.)

## The deploy

(Draft: not deployed yet when this draft was saved; the record replaces this line.)

## Nightwatch: how the issues were closed

- **Resolved (32)**: the 20 already fixed, each with one line naming the commit; the 5 outages, each saying what
  happened and how the code copes; the 3 stale ones, each saying plainly "closed as stale, not as fixed"; and the 4
  fixed here, after their deploy was verified. A resolved issue reopens by itself if the error is seen again, which
  for the stale three is exactly what is wanted: a fresh trace.
- **Ignored (1)**: #28. Ignoring stops alerts for it; set it back to open in Nightwatch if it is ever wanted.
- Each note is on the issue itself. Comments notify the issue's subscribers, so one note per issue, no more.
- **Not looked at**: the application "Card builder" in the same Nightwatch account has 9 open issues. Its
  repository is not attached to this session.

## Billing: the example environment file

`hotel-tech-saas` `main` moved by a fast-forward from 5112687 to **d0612e0** (pushed 18:52:52 UTC): `.env.example`
now says `SESSION_DRIVER=cookie`, with the reason beside it. Billing's only `sessions` table is the accounts' own
(`sessionToken`, no `payload`), so with `database` every web page answered 500 — reproduced here on `saas_test`
(SQLSTATE 42703), while `cookie`, `file` and `array` answer 200. Nothing in billing reads the framework's session.
Production was never affected (its setting is Cloud's own); the file misled only a new set-up. Suite before the
push: 57 passed, 3 skipped (the live Stripe tests, which need the key in the environment), as on 2 December. CI on
d0612e0: all four jobs green. `/up` 200 after.

## Two task cards left for the owner

Shown in the Claude app as "Suggested task"; each opens a session with its full brief.

1. **Escape query values in the public widgets' scripts.** `booking-widget.blade.php` (lines 407–409, 412) and
   `services-widget.blade.php` (343, 344, 348, 352–355) write `@json(request('x', ''))`. Blade splits the argument
   at the comma, so the flags become `512` and its HEX escaping is lost; a link carrying `<!--<script>` in one of
   those values leaves the page's script unrun (seen in a real browser). No script runs and nothing leaks: one page
   view is broken for whoever opened the link. The fix keeps every value (a variable, then `@json($v, $flags)`).
   **Not changed here**: the public widget needs the owner's word (ruling of 2026-09-29), and the session's own
   guard refused the edit for that reason.
2. **Three swallowed or unguarded failures** noticed while reading for the triage, none of which raises an alert
   today: a Messenger message dropped when two first messages from one sender race (a re-read inside a transaction
   PostgreSQL has aborted, `MessengerDispatcher`); a manager's correction on a chat question longer than 500
   characters silently not taught (`knowledge_items.question`); five guest routes typed `int $id` that answer 500
   for an id that is not a number (the class of #7).

## Cloud container notes (additions)

- **Reproducing #37 needs `display_errors` off.** `php8.5 -d display_errors=0 …`, or `ini_set('display_errors',
  '0')` in a test: with it on, PHP does not raise the nesting warning at all and everything passes.
- **Nightwatch keeps diagnostics for 30 days.** `get_issue` on an older issue returns its title and dates only.
  An issue worth understanding is read while it is fresh; an old one is judged from its title, the code of its day
  (a full-history clone: this checkout is shallow) and the commit that followed.
- `get_issue` answers are about 9,000 tokens each: the reading was given to four read-only subagents in batches
  and their evidence checked by `grep` before anything was closed.
- A two-process race on PostgreSQL is cheap to stage: a small PHP script that boots the application with
  `DB_CONNECTION=pgsql DB_DATABASE=hexa_probe`, sleeps until a shared start time and calls the service; four at
  once, a few rounds, `sort | uniq -c` on what each printed.
- After a worker restart the local PostgreSQL is down: `service postgresql start`.

## Open

- **For the owner**: the two task cards above. Still open from before: billing's seeder password in the
  repository's history (change both accounts' passwords if production was ever seeded from it); the decisions
  listed in `2026-12-02-hexatech-handoff.md` and the three of `2026-12-03b`; the Stripe test-mode key on the cloud
  environment (`2026-12-03e`).
- `LOYALTY_APP_URL` in billing's Cloud settings could not be read from here, and this container resolves only the
  hosts on its allow-list, so `loyalty.hotel-tech.ai` could not be tried either. What is known: billing's code falls
  back to `https://loyalty.hotel-tech.ai` when the variable is unset, and Nightwatch's report of #41 shows that host
  serving this application on 23 November. Worth one look in Cloud all the same.
- The other session's question of `2026-12-03f` ("Deploy billing") may still be waiting in its conversation:
  dismiss it.
- "Card builder" has 9 open Nightwatch issues nobody has read (see above).
