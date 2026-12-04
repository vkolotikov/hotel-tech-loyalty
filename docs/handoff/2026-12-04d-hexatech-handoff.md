# HexaTech handoff — 4 December 2026, fourth piece (ids in every route's address; the stay widget's two findings)

On top of `2026-12-04c-hexatech-handoff.md` and the two before it. Same session and branch as `2026-12-04c`
(`claude/confident-pascal-r22bor`). Set-up, baselines and the cloud container's notes are in `2026-12-03c` to
`2026-12-04c`; what this piece adds is under "Cloud container notes".

## The owner's request

"fix the 208 admin routes too, and deploy, do all fixes what you can do so we can finish this stage." — after being
shown what the three sessions of the morning had left open.

## In short

- **An id in the address is now checked in one place, for every route.** `2026-12-04b` counted 208 admin routes that
  answered a malformed id with a 500 and said two hundred guarded routes would be the wrong fix. One middleware asks
  each route which pieces of its address its own code takes as a record's id, and answers 404 before anything is
  looked up. It covers 431 pieces of address on 422 routes: the admin's, the members', the public ones. See §1.
- **The stay widget's two findings of `2026-12-04` are closed**: a quote in a prefilled value stays inside its
  field, and a list where a name is expected reads as not given. This is a change to the public stay widget, made on
  the owner's word above; nothing about a booking changes. See §2.
- **The contact page's own id check** follows the same rule (`7.5` no longer reads contact 7). See §1.
- **Card builder**: its package advisories were cleared in its own repository. Its record is there, as before.
- One deploy. See "The deploy".

## 1. A record's id in the address

### What was wrong

A route such as `GET inquiries/{id}/activities` hands `{id}` to a controller typed `int`, or looks a model up by
it. For anything that is not a whole number:

- `undefined`, `abc`, `null` — what a page sends when it builds an address from a value that is not there yet — is
  a TypeError at the controller: a 500. From a model binding it is a 404 on SQLite and, on PostgreSQL, "invalid
  input syntax for type bigint" (22P02): a 500 that no test had shown.
- `7.5` reaches an `int` argument as 7 (PHP's deprecation notice is logged nowhere) and the route acts on record 7.
- Twenty digits pass a `[0-9]+` constraint (`whereNumber`) and are still not an `int`: a 500 on the 199 pieces of
  address that carry such a constraint.

Counted by reflection over the route list, the way the framework hands the pieces over (by position, after
injected classes; a model by its argument's name):

| | to an `int` | to a model's numeric key |
| --- | --- | --- |
| Admin, no constraint, no guard | 177 | 34 |
| Admin, `[0-9]+` constraint (twenty digits still a 500) | 180 | 12 |
| Admin, guarded on 4 December by `ValidateCrmRecordId` | 7 | 2 |
| Members' and public API, no constraint | 13 | — |
| Members' and public API, and two pages, `[0-9]+` constraint | 7 | — |

The 13 include the email open pixel (`track/open/{recipient}`), the public review form and the members' own
rewards, offers, benefits, bookings, chat and notifications.

### The fix

`App\Http\Middleware\ValidateRecordIds`, appended to the `api` and `web` groups and placed in the priority list
straight before `SubstituteBindings` (after sign-in and the organisation, so somebody not signed in still gets 401;
after the rate limiter too, so a stream of bad ids is still limited).

- **Which pieces are ids** is `App\Support\RouteIds\IdParameters::of($route)`: the names of the address's pieces
  that reach an argument typed `int` (also `?int`), or a model bound by its numeric primary key. It does not copy
  the framework's rules for placing the pieces: it runs the framework's own `ResolvesRouteDependencies` with a
  container that makes nothing, over stand-ins, and reads where each piece landed. A piece that reaches a `string`,
  an untyped or a union-typed argument, or a model looked up by another column (`{post:slug}`), is left alone.
  An optional piece the address did not give is not asked about.
- **What can be an id** is `App\Support\RecordId::fits()`: digits only, more than zero, no larger than a bigint.
  It is the check `ValidateCrmRecordId` had, moved to one place; that middleware now calls it.
- **The answer** is 404 `{"message": "Invalid record ID."}` for an API address, a plain 404 for a page.
- `ValidateCrmRecordId` stays on its nine routes: `CrmUpdateRouteIdTest` pins them and the two guards agree.
- `GET guests/{guest}` (the contact page) takes its id untyped and checked it with `is_numeric`, so `7.5` read
  contact 7 and `1e3` contact 1000. It now asks `RecordId::fits` and keeps its own sentence ("Invalid guest ID.").

Nothing a browser sends today changes: a whole number that fits is passed through untouched, and whether it names
a record of this organisation is still each controller's own answer.

### One route outside it

`preview/{page}` on the landing host is in neither group. It is a signed address (nobody but this application can
write one) with a `[0-9]+` constraint, and the landing routes are left as they are. The test names it as the one
exception and fails if a second route with an id appears outside both groups.

### Tests

`tests/Feature/Routing/RecordIdsInAddressTest` (7 tests, 3,287 assertions on SQLite):

- what can name a record (`RecordId::fits`);
- the mapping against the framework itself: seventeen synthetic routes (closures and a controller; the id first,
  last, between injected classes, beside a `string`, under another name than the argument's, optional, nullable,
  a model by key and by another column), each really dispatched, so what an argument received is the framework's
  doing and what was refused is the guard's;
- every registered route, by a count that does not depend on those positions (as many ids as the signature has
  `int` arguments, and every model bound by its key), with the guard on the route, after sign-in and before the
  bindings;
- every one of those routes over HTTP, signed in, with twenty digits and with `undefined` in each id's place:
  404 in the guard's words (or the router's own 404/405 where a constraint refuses first), over 800 requests;
- the five routes `2026-12-04b` sampled on PostgreSQL and two more, ten bad ids each, and no lookup by id reaches
  the tables; an id with a fraction neither deletes nor reads, and the real id answers as before;
- 401 before the id is looked at; the public pixel and the public review form are guarded.

Five of the seven fail without the two `appendToGroup` lines. On PostgreSQL the same file passes; with the guard
unwired there, the sweep's first failure is the email pixel's TypeError.

## 2. The stay widget

The public stay widget (`resources/views/booking-widget.blade.php`), two changes, both to what the page does with
`prefill_name`, `prefill_email` and `prefill_phone` from its own address:

- **A quote stays inside its field.** The widget's `esc()` writes text and quoted attributes alike, and left both
  kinds of quote as they were. It now writes them as `&quot;` and `&#39;`, which a browser reads back as the same
  characters: every value shows and is sent exactly as before.
- **A list is not a name.** `?prefill_name[]=x` handed the script an array and it stopped at `.trim`. A list for
  any of the three now reads as not given.

Seen in Chromium against a local server, old view and new, with the page's own `renderDetails()`:

| | Old | New |
| --- | --- | --- |
| A value with quotes in the details form | the field's value cut at the quote | the whole value, in the field |
| `?prefill_name[]=x` | the script stops | the form opens, the three fields empty |
| An ordinary name, email and phone | as given | as given, the same |

`tests/Feature/Security/WidgetQueryValueScriptTest` (+2, 11 in all): a list for each of the three reads as `""`;
the escape names both quotes. The services widget is not touched (its own escape always covered quotes, and its
script survives a list). No request, response, stored column, price, Smoobu payload or email of a booking changes,
and no test named "widget" in `BookingEngineConfirmTest` was edited.

## Sweeps

On the deploy artifact (`main` 0a921a8 plus the change list), PHP 8.5.13:

- **SQLite**, 83 scopes: **8,248 passed, 46 skipped, none failed**.
- **PostgreSQL 16**, a database built from every migration: **8,276 tests, 38 failed, all 38 on the known list**
  (`tests/pgsql-known-failures.txt`, compared by `scripts/pg-known-failures.py`).
- **Larastan**: no errors.
- Three files changed after those two sweeps had started (two return types Larastan asked for in `IdParameters`,
  the contact page's check, and one more case in the test). The scopes they touch were run again on the final
  files, on both databases: Routing, Crm, CrmWorkspace, Security, AdminAccess (625 tests on each; SQLite also
  Documentation and `tests/Unit/Support`), none failed; and Larastan again.
- No frontend source changed: no `tsc`, Vitest or build, and no built SPA in the deploy.

## The deploy

By the source-patch recipe (`docs/landing-page-builder.md` §6).

- **Artifact**: a worktree from `origin/main` 0a921a8 with the change list checked out from the branch: seven
  files of the application (`bootstrap/app.php`, `ValidateRecordIds`, `ValidateCrmRecordId`, `RecordId`,
  `RouteIds/IdParameters`, `RouteIds/Slot`, `GuestController`), the stay widget's view, the two test files,
  `CLAUDE.md` (the rule under "Admin API rules", rewritten; the newest handoff's name) and the two handoffs
  (`2026-12-04c` with the lines its own deploy left on the branch, and this file). No migration. Parity: the
  artifact's tree is the branch's, file for file.
- **Before the push**: the account's sessions listed (none working on this), the newest `claude/*` branches read
  (this one only since 13:23 UTC), `main` fetched once more: still 0a921a8.
- **Push**: `deploy/record-ids` → `main` 0a921a8 → 3691d95 at **15:06:32 UTC**.
- **CI** on 3691d95: all eight jobs green at 15:26 UTC (the dependency audit, Larastan, the three SQLite shards,
  PostgreSQL 18 with only known failures, the SPA on Node 24 and 26).
- **Production through the rollout**: 20 of 20 readings, every half minute from 15:06:48 to 15:17:06 UTC: `/up`
  200, `api/v1/modules` 200, `/login` 200 naming the same two SPA files (`index-C0FgVaeF.js`,
  `index-MVhQs2gw.css`). The email pixel with a word for its id answered 500 six times, then 404 from 15:10:03 on.
- **By content, after it** (15:17 UTC): `brands/abc`, `inquiries/undefined/activities`, a twenty-digit brand id and
  the public review form with `undefined` each answer 404 "Invalid record ID."; a real brand's id answers 200 as
  before; the contact route guarded in the morning still answers 404. The stay widget's page carries the new
  escape, and a list for the name reaches its script as `""`.
- **Readings with the admin token**: eight, all reads (two before the push: `brands/abc`, 500, and
  `guests/1.5/activities`, 404; six after: the three bad ids above, the brand list, one brand, and the contact
  route). The 500s these readings caused before the rollout became Nightwatch #44 and #45, both closed with a
  comment saying whose they were.
- (These lines were written after the push; `main` carries them from the next deploy.)

## Found and not changed

- The members' and the staff apps read these routes with whole-number ids of their own making; nothing they send
  changes. An app that sent `undefined` got a 500 before and gets a 404 now.
- `2026-12-04b`'s last item stands: the feedback endpoint takes a corrected answer of 10,000 characters and the
  knowledge base's form 5,000.
- The services widget reads a list for its preset values as it did (it survives one).
- Nightwatch #43 (4 December, 10:05 to 10:12 UTC, three occurrences, one person): the content planner's picture
  for a post failed three times. The job ran 30 seconds each time and the code allows the provider 90, so it was
  the provider's own refusal or error, not a time limit here; its words are in the failed row of
  `content_planner_ai_generations` (`error_message`), which a session cannot read. Left open.

## Cloud container notes (additions)

- After a restart of the container PostgreSQL is down and the earlier shell's connection settings are gone:
  `pg_ctlcluster 16 main start`, a role of one's own with a new local password kept in a file under the scratchpad
  (mode 600, never printed), `migrate --force` into a template database, `createdb -T` for each run.
- Blade's compiled views are told apart by time: after `git stash` of a view, `php artisan view:clear` and still
  check that the page shows the version meant, before trusting a before-and-after reading in a browser.
- The stay widget's script is one closed function: a browser check of one of its steps needs either the whole walk
  or the page served with its functions handed out (Playwright's `page.route`, adding one line before the
  script's end). The second is what was done here, and it is said so above.
- Three heavy jobs at once (two sweeps and another repository's suite) take about three times as long as one.

## After the deploy: the owner's answers (4 December, 15:30 UTC)

"I deployed Card builder, check it, do all remaining steps", with three answers:

- **Card builder is deployed and checked.** What was read is in that repository's
  `docs/package-advisories-2026-12-04.md` ("After the owner's deploy"); its Nightwatch list is empty.
- **The admin API token for `app.hexa-tech.uk` stays on the cloud environment** ("leave it in claudie"): the owner
  wants sessions to keep reading production with it. It is not an open item any more. It reads and it can write:
  a session uses it for reads, says in its handoff how many and of what, and writes nothing with it unless the
  owner asks for that write.
- **The Stripe test-mode key stays on the cloud environment** as well, "for future improvements". Test mode only,
  as before (`2026-12-03e`).
- **Billing's seeder password: closed.** The owner asked for a guide, got it in the session's message, and said
  the same day that it is done. It is not an open item any more: a later handoff does not carry it, and a
  session that reads of it in an older handoff (`2026-12-03e` to `2026-12-04`) reads history.

These lines, and the deploy's record above, went to `main` by a second push of this file alone (documentation
only: no CI by the workflow's own rule; production read through its rollout, and the reading reported in the
session's message, not here).

## Open

- Nightwatch #43 (above, "Found and not changed"): the owner started the task card as its own session, "Make a
  failed content-planner picture say why" (4 December, 15:54 UTC), and asked this session for the same job
  minutes later. One job, one session: that session has it and ships it, this one wrote nothing for it and told
  it so. Its handoff is the record.
- Still the owner's, unchanged: the decisions of `2026-12-02` and `2026-12-03b`, and `LOYALTY_APP_URL` in
  billing's Cloud settings (`2026-12-03g`, "Open").
