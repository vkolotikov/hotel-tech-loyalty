# HexaTech handoff — 3 December 2026, third session (the framework advisory in CI's dependency audit)

The same day's third session, on top of `2026-12-03b-hexatech-handoff.md` (the rest of the required-columns scan)
and `2026-12-02-hexatech-handoff.md` (accounts; billing's fixes still wait on its branch for the owner's go-ahead).
Branch `claude/bold-allen-gusgu7`. The deploy recipe is `docs/landing-page-builder.md` §6.

## The request

CI's "Dependency audit" job fails on `main` (69ff5a9, 0ea2df1, and 2a308d3 after them) at its step "PHP packages have no known advisories"
(`composer audit --locked`): `laravel/framework` v13.40.0, advisory `PKSA-nbbk-znnv-3y2b` / `CVE-2026-142611` /
[GHSA-cq3g-fj94-c8p3](https://github.com/advisories/GHSA-cq3g-fj94-c8p3), "Laravel: Empty array key validation
bypass", medium, affected `<12.73.0 | >=13.0.0,<13.43.0`. Read it, upgrade, test, deploy, and look again at the
`minimatch` finding that step used to hide.

## In short

- `composer.lock` moves **one package**: `laravel/framework` v13.40.0 → **v13.45.0** (the newest 13.x, 1 December).
  Nothing else in the lock changed. `composer audit --locked` is clean.
- **Deployed**: `main` **cd47104**, pushed 11:08 UTC, live by content at 11:12. CI's own audit step passes on it.
- **Production was not open to this bypass on 13.40.0.** The corrected code has been in the 13.x line since before
  13.30; the advisory's range is wider than the code. It was open, in a narrow form, until 29 October (13.4.0).
- The release that fixes the audit also changes what `trustProxies(at: '*')` means, back to what it meant when the
  line was written. That one matters here (rate limits, audit addresses) and is checked below.
- SQLite and Larastan are at their baselines. PostgreSQL has no new failure: 38 failed, all listed — the morning's
  37 and one listed test that depends on the database's row order; CI's run on `main` before this upgrade has the
  same 38 ("Checks").
- **The `minimatch` finding is still there**, so the audit job now fails one step later ("SPA build tools have no
  high or critical advisories"). It is a lock-only fix in `frontend`; not done here, because it was not asked.

## What the advisory is

A wildcard rule (`items.*`) was never applied to an element whose key is the empty string — a JSON body such as
`{"items": {"": {...}}}`. The rule parser matched an empty segment (`[^\.]*`), but two other places did not
(`[^\.]+`): `ValidationData::extractValuesForWildcards()`, which gathers the elements a rule on `items.*` is run
for, and `Validator::getExplicitKeys()`, which fills the `*` of a parameter such as `required_if:users.*.role,admin`.
So the element was never gathered and rules on it were skipped in silence. CVSS 5.4 (network, low complexity, a
signed-in caller), CWE-186. The fix is those two `+` turned into `*` (12.x:
[laravel/framework#62409](https://github.com/laravel/framework/pull/62409), a backport of 13.x commit `f9c010a`),
released as 12.73.0 and counted for 13.x from 13.43.0.

## Was this application exposed

**Not on the version production runs.** Three things say so.

1. **The source at the tags** (`git fetch --depth 1` of each tag from `github.com/laravel/framework`):

   | Tag | the two patterns | production ran it |
   |---|---|---|
   | v13.0.0, v13.4.0, v13.19.0, v13.20.0 | `[^\.]+` (open) | 13.4.0 until 29 October |
   | v13.30.0, v13.39.0, v13.40.0 … v13.45.0 | `[^\.]*` (corrected) | 13.39.0 from 29 October, 13.40.0 from 13 November |

   The 13.x fix landed between 13.20 and 13.30; the advisory dates 13.x from the release the 12.x backport was
   merged up into. The audit reads the advisory's range, so it fails on 13.40.0 all the same.

2. **The validator itself, on three versions** (a script outside the repository: the application's own `vendor`
   with the framework's directory swapped for the tag's tree; eleven forged inputs, each with a rule that must refuse
   it):

   | An element under the key `""` | 13.4.0 | 13.40.0 | 13.45.0 |
   |---|---|---|---|
   | an id as a number, wrong (`ids.*` with `integer`, `in`) | refused | refused | refused |
   | a leaf below the wildcard, wrong (`extras.*.quantity` `min:1`, `extras.*.id` required, `services.*.id` `in`) | refused | refused | refused |
   | **an array where the element belongs** (`ids.*` `integer`; `logs.*` `string`; `items.*` `array:name`) | **accepted** | refused | refused |
   | **a wildcard in a parameter** (`required_if:users.*.role,admin`) | **accepted** | refused | refused |
   | **`Rule::forEach` on `items.*`** | **accepted** | refused | refused |
   | two equal values, one under `""` (`distinct`) | refused | refused | refused (names both) |

   The script tells a fixed version from an open one (13.4.0 accepts exactly the advisory's cases), and 13.40.0
   answers as 13.45.0 does in every case but the last line's wording.

3. **Real endpoints, on 13.40.0 and on 13.45.0**: `PUT admin/service-masters/{id}` with
   `{"service_ids": {"": <another organisation's service>}}` and `PUT admin/services/{id}` with
   `{"master_ids": {"": <another organisation's team member>}}` answer 422 "The selected … is invalid" on both, and
   no link is written.

**This application's wildcard rules**: about 165 in 60 files (`grep -rnE "\.\*(\.[a-zA-Z_*.]+)?['\"]\s*=>" app`) —
69 on the element itself (`ids.*`), the rest on a leaf below it (`extras.*.quantity`); 25 of them hold an id to this
organisation (`OwnRows::rule`, a scoped `exists`, an `in` of own tiers). No rule uses a wildcard inside a parameter
and none uses `Rule::forEach`. 15 are on public or member endpoints (the widgets' `extras.*`, `unit_ids.*`, Apple
Wallet's `logs.*`).

**Until 29 October (13.4.0)** the narrow form was open: an array sent where one element of a list belongs, under the
key `""`, passed a rule on `x.*`. An id sent as a number was refused even then, and so was every rule on a leaf, so
no other organisation's row could be linked that way; what got through was a value of the wrong shape, which the
code behind those rules casts or fails on. Nothing was looked for in the data: there is no sign it was ever tried.

So the upgrade is for the audit, and for what else 13.41–13.45 fix; it does not close a hole that was open today.

## What was changed

- `composer.lock`: `laravel/framework` v13.40.0 → v13.45.0. One package, 22 lines (version, references, its own
  `require`/`conflict`/`suggest` lists, the two times). `composer.json` is unchanged (`^13.0`).
- `CLAUDE.md`: the pointer to this handoff, and two rules under "Git and deploy" (a package upgrade moves only what
  it was asked to; what `trustProxies(at: '*')` means).
- This handoff. **No application code, no migration, no frontend file, no test.**

**How the lock was made** (to repeat it):

- `composer update laravel/framework --with-dependencies` **as written moves 54 packages** for this one advisory:
  every Symfony component to 8.2.0 (a new minor), `brick/math` 0.14 → 1.0, `guzzlehttp/uri-template` 1 → 2,
  `nesbot/carbon`, `monolog`, `league/*`, the polyfills, two packages added and one removed. None of it is needed:
  13.45.0's only new requirement is `league/uri ^7.6` and the lock holds 7.8.1.
- With **`--minimal-changes`** added, the same command moves the framework alone. That is the lock that shipped.
- The container's Composer (2.8.12) is older than the one that wrote the lock (`"plugin-api-version": "2.11.0"`):
  it strips the `published-time` of all 73 entries that carry one and rewrites the version at the foot — 239 changed
  lines for one package. `getcomposer.org` is refused here; Composer 2.11.3 comes out of its image instead (under
  "Cloud container notes").

## What else 13.41–13.45 change, read from the diff of the tags

142 files of the framework differ between v13.40.0 and v13.45.0. Those this application touches:

| Change | Here |
|---|---|
| `trustProxies(at: '*')` trusts only the calling proxy again (#62702, a revert of #60726) | `bootstrap/app.php` uses it; the next section |
| `email` refuses an address over 254 characters (RFC 5321) | about 500 rules name `email`, most with `max:255`: one character stricter |
| `exists`/`unique` built with `Rule::…->where()` keep every condition on one column and compare values as text; the presence verifier compares integers and booleans as text | `OwnRows::rule()` and its `->where('is_active', true)`, `->whereNull('deleted_at')`: the suites on both databases pass |
| `not_regex` fails when the pattern cannot be run (it used to pass) | one rule, a sender's name (`IntegrationsController`) |
| `distinct` rewritten (grouped comparison, the element under `""` counted) | 17 rules; the content check under "Deploy" uses it |
| `not_in`, `doesnt_contain`, `gt`/`lt` on huge exponents, `numeric` with a vertical tab, `decimal` | stricter in corners no form reaches |
| `dimensions` no longer waves an SVG through | no rule uses `dimensions` |
| A guarded attribute is matched in its studly form too (`is-admin` for `is_admin`) | 8 models guard named columns (`['id']`): nothing changes for a real column name |
| A file replaces a blank input of the same name in `Request::all()` | the upload tests answer as before |
| A signed URL reads `expires` from the raw query string as well | the landing preview link (`landing.preview`); its tests pass |
| `trans_choice` tolerates spaces around the range | 9 uses in the kits, none with such spaces |
| Tests: every database connection is closed when a test ends | the suites pass on both databases |
| `laravel/horizon <5.47.0` is a conflict | Horizon is not installed |

The changelog has no entry for 13.41.0 and an empty one for 13.42.0; 13.43.0 lists 76 changes, 13.44.1 none of its
own, 13.45.0 lists 34 (GitHub's release page; the changelog file at the tag stops at 13.43.0). Advisories usually follow a release by a week or two (this one: fixed 17 November, published
23 November, in the audit from 3 December), which is the reason to take 13.45.0 and not stop at 13.43.0.

## The visitor's address: `trustProxies(at: '*')`

`bootstrap/app.php` trusts `'*'` so that per-address rate limits (8 a minute on sign-in, 5 on a forgotten password)
are a visitor's own and not one bucket for the whole site — its comment tells of the day everyone was locked out.

What `'*'` has meant, and what the application then takes as the visitor's address (a test with a route that
answers `$request->ip()`, the proxy at 10.0.0.5, run on 13.40.0 and on 13.45.0):

| `X-Forwarded-For` reaching the application | 13.4.0 and 13.45.0 (the calling proxy only) | 13.20 – 13.44 (every address) |
|---|---|---|
| `visitor` | visitor | visitor |
| `forged, visitor` | visitor | **forged** |
| `visitor, second proxy` | **second proxy** | visitor |

So from 29 October until this deploy a visitor who could get an `X-Forwarded-For` of their own as far as the
application chose the address it saw — its rate-limit bucket, the address in the audit log, the one told to billing
at sign-up. Laravel calls it "IP spoofing for apps using the wildcard, including the Laravel Cloud, Forge and Vapor
defaults" and 13.45.0 takes it back. From this container a forged header changed nothing in production (the same
rate-limit bucket, counted down request by request); whether the container's proxy or Laravel Cloud's edge dropped
it cannot be told from here.

The cost of the change would be the third line: with a second proxy in the chain every visitor would again share one
address. **Production's own audit log says there is none**, as far as it can be said before a deploy
(`GET admin/audit-logs`, read only, every row of the organisation the session's credential reaches, addresses
classed as Cloudflare's published ranges, private, or other public):

| Period | Framework, `'*'` | Rows with an address | Cloudflare or private | Distinct |
|---|---|---|---|---|
| 1 June – 11 August | 13.4.0, no trust line yet | 1,761 | 0 | 5 |
| 13 August – 28 October | 13.4.0, the calling proxy only | 726 | **0** | 1 |
| 30 October – 3 December | 13.39–13.40, every address | 173 | 0 | 1 |

The line was added on 12 August with the framework at 13.4.0, so it was written, and worked for ten weeks, under
the meaning 13.45.0 restores; in those weeks every address recorded is the same public one as before and after.
`bootstrap/app.php` therefore stays as it is. After the deploy this is looked at again (under "Deploy").

## Checks

- `composer validate --no-check-publish --no-check-all`: valid. **`composer audit --locked`: no advisories.**
- SQLite, the scoped sweep (`scripts/test-php.sh`, 82 runs): **8,196 passed, 45 skipped, none failed** — the
  baseline of this morning.
- PostgreSQL 16 (`scripts/test-pg.sh hexa_test`, 81 runs): **8,223 tests, 8,176 passed, 9 skipped, 38 failed — every
  one on `tests/pgsql-known-failures.txt`** (`scripts/pg-known-failures.py` answers 0: none new). That is all 38
  lines of the list, **one more than this morning's 37**: `MemberImportEndpointsTest::test_preview_reports_what_a_
  commit_would_do_and_keeps_a_pending_batch`, the one listed test whose answer depends on the database (it prints the
  tiers of `LoyaltyTier::all()`, which has no order: "Gold, Platinum, Silver" here, "Silver, Gold, Platinum"
  expected; CI's PostgreSQL 18 passed it on 0ea2df1). Run alone on a fresh copy of the database it fails the same way
  on **13.40.0 and on 13.45.0**, so it is not the upgrade — and **CI's own run on `main` 2a308d3, still on 13.40.0,
  answers the same line**: "8223 tests ran on PostgreSQL; 38 failed; 38 are known to fail there". The first 39 runs
  were on 0ea2df1 with the new lock, the other 42 (from `LoyaltyWorkspace` on) on 2a308d3 with it.
- CI's separate step, `tests/Feature/LeadIntakeApiTest.php` on its own empty `hexa_leadintake_test`: 6 of 6.
- The two tests that send nulls and empty values through the admin forms, on PostgreSQL:
  `tests/Feature/Admin/EmptiedFormFieldsTest` 11 of 11, `tests/Feature/Admin/EmptyRequiredFieldsTest` 3 of 3.
- Larastan (`vendor/bin/phpstan analyse --no-progress`): no errors.
- The probes above: the validator on three versions, two endpoints on two, the visitor's address on two.

## The dependency audit after this

The job's steps, run here on the new lock:

| Step | Result |
|---|---|
| `composer.json` and `composer.lock` agree | passes |
| PHP packages have no known advisories | **passes** |
| SPA production packages (`frontend`, `npm audit --omit=dev --audit-level=low`) | passes, 0 |
| **SPA build tools (`frontend`, `npm audit --audit-level=high`)** | **fails: `minimatch`, 1 high** |
| Root build tools (`npm audit --audit-level=high`) | passes, 0 |

`minimatch` 11.0.5 (the range 7.4.0 – 11.0.7): GHSA-cf2h-pxjq-68xw, GHSA-c859-jr93-m5j4, GHSA-hqmv-qgp3-jx75 — the
three the handoff of 2 December named. It comes through `eslint` (`@eslint/config-array`) and `typescript-eslint`
(`@typescript-eslint/typescript-estree`): the lint step, not the Vite build, and no production package.
`frontend/package.json` already overrides it to `^11.0.5`, which admits the fixed 11.0.8 (the newest is 11.0.10);
only the lock holds it at 11.0.5. `cd frontend && npm audit fix` is a change to `frontend/package-lock.json` alone.
**Not done here**: the request was to look again. Until it is done the job is red at that step.

## Main moved during this session: the other red job on 0ea2df1

On `main` 0ea2df1 the "PHP 8.5 on PostgreSQL 18" job failed too
(https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/47078817908): one new failure,
`LoyaltyWorkspace\MembersTest::test_the_list_holds_this_organisations_active_members_newest_first_with_the_figures`
(a `GROUP BY` with no order, compared in order). The morning's session fixed it while this one was testing:
**`main` is now 2a308d3** ("The members' figures answer the tiers in the order of their ids", one line in
`MemberDirectory::figures`; `2026-12-03b-hexatech-handoff.md`, "CI on 0ea2df1, and the follow-up it needed"). This
branch was fast-forwarded onto it before anything was committed, so the deploy below is a patch on 2a308d3. What
ran before the fast-forward is named under "Checks".

The same CI job said `MemberImportEndpointsTest::test_preview_reports_what_a_commit_would_do_and_keeps_a_pending_
batch` now passes on PostgreSQL 18. It still fails here on PostgreSQL 16, so it stays on the list.

## Deploy (3 December)

- By the source-patch recipe on `origin/main` **2a308d3** (fetched again before the push): **three files, one added,
  two changed, none deleted** — `composer.lock`, `CLAUDE.md`, this file; parity: the artifact's tree equals the
  branch tip, file for file (the whole tree). **No application code, no migration and no frontend file**, so no build
  of the SPA was committed; Cloud installs the framework from the lock.
- **On the artifact** (`vendor` hard-linked from the tested tree; `php artisan --version` 13.45.0): `composer
  validate` valid, **`composer audit --locked` clean**; the scoped PHP sweep on SQLite — **8,196 passed, 45 skipped,
  none failed** (82 runs); Larastan no errors; on PostgreSQL the suites that validate most (Admin 128 with both
  empty-field tests, AdminAccess 95, Auth 111, Booking 642, CrmWorkspace 227, LoyaltyWorkspace 758, Models 16,
  Settings 151, Stripe 66 and 7 skipped — none failed; the member-import preview passed this time, on a database
  with other rows in it, which is the order it depends on). `php artisan optimize` builds the config, event, route and
  view caches (1,135 routes; 262 migrations ran, none pending); served from those caches on PostgreSQL: `/up`, `/`,
  `/login`, `/register`, `/crm`, `/loyalty`, `/time`, `/account/team`, `/activate` 200, `api/v1/modules` 200, a wrong
  password 422, a staff endpoint without a token 401, an unknown path 404, nothing in the log.
- **One red run on the way, explained before the push**: Booking first ran on a database that had already run
  `LoyaltyWorkspace`, and 16 `AwardStayPointsTest` cases failed ("4 is identical to 0"). They count every
  organisation's points lines, and `RewardCancellationConcurrencyTest` commits its fixture and leaves 4 lines
  behind (8 after two runs; the template holds none). On a fresh copy of the database: 642 of 642. CI runs Booking
  before `LoyaltyWorkspace` on a new database, so it does not meet this.
- Production before the push, read only (10:44 UTC): `sites.hexa-tech.uk/hexa-academy` 200 with no `rp-` marker;
  `POST api/v1/admin/loyalty/program/boosts/confirm-times?brand_id=all` with `{"ids":{"":0,"a":0}}` (two ids that
  are nobody's, so nothing can change) answers 422 with `ids.a`: "The selected ids.a is invalid." — 13.40.0's
  answer. On 13.45.0 the rewritten `distinct` answers "The ids.a field has a duplicate value." first, which is the
  content check after the push. `GET api/v1/modules?_=<n>` counts one rate-limit bucket down, 59, 58, 57.
- Production **cd47104**, pushed 11:08 UTC. **Live by content at 11:12:00**, under four minutes later: the same
  request answers `ids.a`: "The ids.a field has a duplicate value." — 13.45.0's answer (asked every 30 seconds:
  13.40.0's answer until 11:11:29, never a 5xx in between). Nothing could be changed by it. Read only, 200: `/up`,
  `/`, `/login`, `/register`, `/crm`, `/loyalty`, `/time`, `/account/team`, `/activate`; with the session's
  credential `admin/tiers`, `admin/members`, `admin/loyalty/members`, `admin/loyalty/start`, `admin/crm/bootstrap`,
  `admin/time/bootstrap`, `admin/team`, `admin/audit-logs`, `admin/booking-rooms`, `admin/service-masters`,
  `admin/inquiries`, `auth/modules`, `admin/dashboard/kpis`; `hexa-academy` 200 with no `rp-` marker. No write was
  sent to production.
- **The visitor's address after the deploy: still the visitor's own.** A guest's rate-limit bucket is keyed by the
  address the application sees, and this container's requests leave from several addresses, one at a time. 45
  times in a row: Cloudflare's own `https://app.hexa-tech.uk/cdn-cgi/trace` (the address the edge sees), then
  `GET api/v1/modules?_=<n>` (`X-RateLimit-Remaining`). The address changed four times and **the counter started a
  new bucket at each of the four**, went back to the old bucket's count when the old address came back, and
  otherwise counted down by one (26 steps in a row on one address); its one other restart was a bucket's sixty
  seconds running out. Six requests from another network in the same minute left this container's count
  untouched, and a forged `X-Forwarded-For` changed nothing, as before the deploy. Had the application been seeing
  a proxy's address, the count would not have followed this container's. The audit log has no row since
  2 December 11:09 UTC (nobody has acted since the deploy); its next one is the last word (under "Open").
- **CI on cd47104** (https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/47092965433): the three SQLite
  shards, Larastan and the SPA on Node 24 and 26 green. **Dependency audit: "PHP packages have no known advisories"
  passes**; the job is red at its next step but one, "SPA build tools have no high or critical advisories"
  (`minimatch`, above). **PostgreSQL 18 green**: "8223 tests ran on PostgreSQL; 38 failed; 38 are known to fail
  there" — the line it gave for 2a308d3 before the upgrade, and the one found here on PostgreSQL 16 — and the
  lead-intake suite passes on its own database.
- The branch was brought up to main by a merge; the trees were the same. The copy of this file `main` holds is the
  one from before the push.

## Cloud container notes (additions to those of 2 December)

- **Composer**: `docker pull mirror.gcr.io/library/composer:2.11`, then `docker cp <container>:/usr/bin/composer
  composer.phar` and `php8.5 composer.phar …`. Use it for anything that writes `composer.lock`; the installed 2.8.12
  is fine for `install` and `audit`. `scripts/prefill-composer-cache.py` is run again after an update (it fetched
  the one new package), before `install`.
- **PHP**: the `php:8.5-cli` image now holds 8.5.13; `scripts/build-php85.sh` built it in four minutes.
- **PostgreSQL**: `pg_ctlcluster 16 main start`, a role and `createdb`, `migrate --force` into a template database
  (262 migrations, 201 tables), then `createdb -T` a copy per run. By the container's clock the SQLite sweep takes
  about twelve minutes and the PostgreSQL one about twice that: **run it in one piece on `hexa_test`**. Splitting it
  over copies to save time cost more than it saved here. A copy's name must **end** in `_test`
  (`RewardCancellationConcurrencyTest` and three Content fixtures refuse any other, though `test-pg.sh` accepts a
  name that only contains "test"), and two runners must never share one database: the refund journal writes on a
  connection of its own, outside the test's transaction, and two `RefundEventsOnceTest` cases then fail on its
  unique index. Both happened here on `hexa_test_b` and `hexa_test_c`; those runs were thrown away and repeated.
  And a database is good for **one** run: `LoyaltyWorkspace` leaves committed rows (above, under "Deploy"), so
  `dropdb` and `createdb -T` again before running a suite a second time.
- **Serving the application locally**: `.env.example` names `SESSION_DRIVER=database` and no migration creates
  `sessions`, so every page answers 500 until the server is started with `SESSION_DRIVER=file` (the API answers
  either way).
- **The clone is shallow** (50 commits): the history of a file and an old `composer.lock` are read through
  `gh api repos/vkolotikov/hotel-tech-loyalty/commits?path=…` and `…/contents/composer.lock?ref=<commit>`.
- Framework tags are fetched one by one (`git fetch --depth 1 https://github.com/laravel/framework.git
  refs/tags/v13.45.0:refs/tags/v13.45.0`) and compared with `git diff <tag> <tag> -- src`; `laravel.com` and
  `cloud.laravel.com` are refused.
- Production's rate-limit headers are only readable on an answer Cloudflare did not cache: `GET api/v1/modules?_=<n>`
  (`Cf-Cache-Status: BYPASS`), not `apps/{app}/version` (cached five minutes). **A cloud session's requests leave
  from a pool of addresses** (17 in 30 requests to an echo service; towards production one is kept for a while,
  then changed), so a guest counter read from here restarts whenever the address does. Read
  `https://app.hexa-tech.uk/cdn-cgi/trace` beside it to know which address a request had.

## Open

- **`minimatch` in `frontend`'s lock** (above): one command, and the audit job is green.
- **The audit log's next row**: the first staff action after 3 December 11:12 UTC should carry that person's own
  public address (`GET admin/audit-logs?per_page=5`), not one of Cloudflare's and not a private one. The rate-limit
  test above says it will; this is the direct reading.
- `RewardCancellationConcurrencyTest` leaves 4 committed points lines (and its member) in the PostgreSQL test
  database each time it runs. CI does not meet it; a second run on the same database does (under "Deploy").
- Billing (`hotel-tech-saas`): the fixes of 2 December wait on `claude/ecstatic-albattani-khij7a` for the owner's
  go-ahead to deploy.
- The three decisions of `2026-12-03b-hexatech-handoff.md`, if the owner wants one the other way.
- Nightwatch: still no connector in a cloud session.
