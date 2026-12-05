# HexaTech handoff — 3 December 2026, sixth piece of work (billing's package advisories; Nightwatch connected)

On top of `2026-12-03e-hexatech-handoff.md` (billing's fixes deployed), the same session and branch
(`claude/confident-pascal-r22bor`). Set-up, baselines and the cloud container's notes are in `2026-12-03c`,
`2026-12-03d`, `2026-12-03e` and `2026-12-02`; what this piece adds is under "Cloud container notes".

## The owner's request

"fix the billing advisories too and deploy, also I add nightwatch" — the red "Dependency audit" job `2026-12-03e` left
open on billing's `main`, and the connector whose steps it gave.

## In short

- **Billing's audit is green and the upgrade is live.** `vkolotikov/hotel-tech-saas` `main` moved by a fast-forward
  from 0780342 to **5112687**, pushed 15:18 UTC, live 15:19:37. Two lock files, no application code, no migration,
  no rebuilt SPA. CI on it: **all four jobs green**, the audit's every step among them.
- **The fix was written by another session**, started from the task card of `2026-12-03e`: "Clear billing's package
  advisories and deploy" (session `session_01AxwcUuKVkg6ujnBuQCwoXH`, branch `claude/peaceful-tesla-e731xe`). It had
  pushed its branch, had green CI on it, and was waiting on its question to the owner when the owner asked here. This
  session did not write a second fix: it **checked that commit independently and deployed exactly it**, and told
  the other session so. Its pending question can be dismissed; pressing "Deploy now" there would push nothing new.
- **One behaviour changes, for the better: whose address a request has.** A forged `X-Forwarded-For` that reached
  billing was believed on 13.39.0 and is not on 13.45.0. Read on production before and after: one counter per
  caller address both times, and the edge never passed a forged header on. This file's first version drew a wrong
  side-conclusion from the same readings (rate limits "per container"); it is corrected below.
- **Nightwatch is connected**: the connector is named "Laravel MCP" and its tools are loaded in this session. Billing
  has no open issue; this application has none seen since 26 November.

## What changed in billing

`composer.lock`, five packages (the references equal Packagist's and those of this application's lock, which has run
all five in production since this morning or longer):

| Package | From | To | Why |
|---|---|---|---|
| `laravel/framework` | 13.39.0 | 13.45.0 | CVE-2026-142611 (medium), CVE-2026-128083 (low) |
| `symfony/http-kernel` | 8.1.11 | 8.1.12 | CVE-2026-133743 |
| `symfony/mailer` | 8.1.10 | 8.1.12 | CVE-2026-133751, CVE-2026-133755 |
| `symfony/routing` | 8.1.11 | 8.1.12 | CVE-2026-133746, CVE-2026-133754 |
| `symfony/http-foundation` | 8.1.11 | 8.1.12 | required by http-kernel's fix |

`frontend/package-lock.json`, two packages only ESLint uses: `cross-spawn` 7.0.6 → 7.1.2 (GHSA-ghv9-86vm-4v8m) and
`minimatch` 11.0.5 → 11.0.10 (the three advisories of `2026-12-03d`; the same archive, the same integrity).

## What this session checked on 5112687 before the push

| Check | Result |
|---|---|
| The commit against `main` | a fast-forward of 0780342; the two lock files and nothing else |
| `composer.lock`'s diff | the five packages above; `plugin-api-version` and every other entry untouched |
| `composer validate`, `composer audit --locked` | valid; **no advisories** |
| Suite on PostgreSQL 16, no Stripe key (as CI) | 57 passed, 3 skipped |
| The whole suite with the live Stripe checks, test mode (`livemode: false` read first) | **60 passed** |
| Suite on SQLite (CI's second run) | 2 passed, 58 skipped, as before |
| `config:cache`, `route:cache`, `view:cache`, `optimize:clear` | all succeed |
| `npm ci` on Node 24; `npm audit --omit=dev --audit-level=low`; `npm audit --audit-level=high` | 0 and 0 |
| `npx tsc -b`, `npm run lint` | clean; "67 legacy diagnostics remain", none new |
| SPA production build | identical to the committed `public/spa`, byte for byte: no build to commit |
| `cross-spawn`: registry integrity; both versions read | equal; Windows `cmd.exe` escaping only, no install script |

**One assertion fewer is counted** on 13.45.0 (367 against 368; with Stripe 383 against 384). Found by comparing both
versions' JUnit files test by test: it is `ModulePlansTest::test_stripe_sync_prices_only_the_named_plans_and_
publishes_them`, the one test that uses `expectsOutputToContain`. The check itself still bites: with a text the
command never prints, the test fails on 13.45.0 ("Output does not contain …"). The framework counts it differently;
nothing is tested less.

**The packages' own changes**, read from both versions side by side (the old and the new `vendor` folders of the five
packages, and the framework's tags 13.39.0, 13.40.0 and 13.45.0):

- `symfony/mailer` (two files): a connection that must use TLS is refused when the server answers `EHLO` with an
  error and no TLS is in use; `STARTTLS` is refused when the server sent data before the handshake; the message id
  is read more strictly. Only a broken or hostile mail server meets any of it.
- `symfony/http-foundation`, `http-kernel`, `routing`: sub-request headers (Laravel makes no sub-requests),
  redirects that begin `//`, embedded IPv4 addresses, HTTP dates, URL generation with `.` segments. Billing's routes
  have no host patterns and its code no signed URL.
- The framework, 13.40.0 → 13.45.0, is the table of `2026-12-03c-hexatech-handoff.md`; of it billing's 12 kinds of
  rule (`string`, `required`, `in`, `nullable`, `email`, `max`, `min`, `unique`, `exists`, `sometimes`, `date`,
  `different`) meet two lines: `email` refuses an address over 254 characters, and `exists`/`unique` compare
  as text (the suite passes). 13.39.0 → 13.40.0 (48 files) is additions and small fixes: middleware insert helpers,
  connection and scheduler methods, the Concurrency fix of the second advisory, Cloud's own log handler, cursor
  pagination over unions, a collection as a query value, PostgreSQL index names in a schema, a rollback on a lost
  connection. Billing uses none of the new methods; the fixes are on paths its suite runs.

## The one behaviour that changes: whose address a request has

Billing names no trusted proxies. On Laravel Cloud the framework then trusts `'*'` by itself
(`Illuminate\Http\Middleware\TrustProxies`, `laravel_cloud()`), and what `'*'` means is the line the two versions
differ in: 13.39.0 trusts every address (`0.0.0.0/0`, so the first entry of `X-Forwarded-For` is the caller — one a
visitor could write), 13.45.0 trusts the address that called the application and no further. Billing's rate limits,
its audit rows and its trial guard read `$request->ip()`. The worry is the reverse case of `CLAUDE.md`'s rule: were
there a second proxy between Laravel Cloud's and the visitor, every visitor would now share its address.

What says there is none:

- This application made the same move this morning on the same platform, and its own audit log holds the same
  public address, never a Cloudflare or private one, under both meanings (`2026-12-03c`, "The visitor's address").
- Both live sites answer through the same edge (`server: cloudflare`, the same injected script), so billing's chain
  is this application's chain.
- Billing's own counters (`X-RateLimit-Remaining` on `POST /api/auth/service-lookup` with an empty body, which
  validation refuses; limit 60), each read with the caller's address beside it — the edge's own `cdn-cgi/trace`
  on the same connection:

  | When | Addresses this network left by | What each address's counter did |
  |---|---|---|
  | Before, 13:53 UTC (the other session) | 12 in 14 readings | each began at 59; the one seen three times: 59 58 57 |
  | After, 15:21 UTC (the other session) | 15 in 24 readings | each alone: 59 58 57; 58 57 56; 55 54 53 |
  | After, 15:26 UTC (this session) | 10 in 16 readings | 59 58 57 56; three more 59 58; six seen once, at 59 |

  One caller address, one counter, before and after: on 13.45.0 billing tells callers apart by their public
  address as it did on 13.39.0. Had it begun to see one shared proxy address, every address would be counting down
  the same counter.
- A forged `X-Forwarded-For` on one connection (none, forged A, forged B, none, forged A) counts straight down one
  counter: 56 55 54 53 52 before; after, five in a row on each of three connections (the other session's
  readings). The edge does not hand a visitor's own header to the application, so the old meaning was not
  exploitable through it as far as can be seen from here.

What the two versions do with a header that does reach the application, measured by the other session with
billing's own `bootstrap/app.php` under Cloud's setting (not re-run here; it agrees with the two versions'
`TrustProxies` as read here):

| `X-Forwarded-For` reaching the application | 13.39.0 | 13.45.0 |
|---|---|---|
| the visitor | the visitor | the visitor |
| a forged entry, then the visitor | **the forged entry** | the visitor |
| the visitor, then a second proxy | the visitor | **the second proxy** |

Ten sign-ins, each with a new forged first entry: never limited on 13.39.0, limited after the eighth on 13.45.0.
Seven unsigned sign-ups the same way: seven trials on 13.39.0, the trial guard after the fifth on 13.45.0. So the
upgrade closes a hole the code has had at least since billing took 13.39.0 on 1 November (its lock's history),
and that the edge was already covering. Sign-ups this application sends are untouched: billing takes their signed
address.

What this cannot show: billing's own rows (`ipAddress` in its audit log) cannot be read from here, and every reading
came from one network's addresses. **If billing's audit log ever shows one address for everybody, or sign-in
answers 429 to ordinary use, this is where to look**; the remedy would be to name the second proxy's networks in
billing's `bootstrap/app.php`, never to widen the trust to every address.

**Corrected the same afternoon.** This file's first version (on `main` from 15:24 to the next deploy) read the
counters without the address beside them, saw about twenty within a minute, and said billing counts its rate
limits per container. That was wrong. This container leaves through a pool of addresses; each has its one
counter, which goes down by one every time the address returns. Nothing says the counters are split between
billing's containers, and nothing about them needs changing.

## What the other session measured beyond this (not re-run here)

The session that wrote the commit compared the old lock with the new one more widely than the suite does:

- 121 requests served from the production caches on PostgreSQL (pages, router corners, the public API, a real
  sign-up and sign-in, token-protected reads and writes, the forgot-password limit): 118 answers identical. The
  three that differ: an address of 300 characters at `auth/token` is now 422 instead of 401, and one of 262 at
  `invitations` gets a second sentence (the `email` rule's 254); a body sent as `Application/JSON` is now read
  (`isJson()` ignores case from 13.45.0, seen in the tags here), so 422 "required" became 401.
- Every email billing sends, nine messages through the array mailer: byte-identical on both versions.
- Migrations from an empty PostgreSQL database: 21, the schema dump and the inserted rows identical.
- Reach of the advisories in billing's own code: no wildcard validation rule, no use of Concurrency, no Symfony
  URL generator or sub-request; `symfony/mailer`'s (TLS with a hostile server in the path) is the one with a real
  path, the SMTP transport.

Checked here afterwards, against the old lock in a scratch folder (`--dry-run`):

| Command (each with `--with-dependencies --minimal-changes`) | Result |
|---|---|
| the four packages the audit names, `symfony/http-foundation` not named | 3 updates: `http-kernel` stays 8.1.11 |
| `http-foundation` named without a version | 8.2.0, `http-kernel` 8.1.13, one package installed |
| every package with its version (`laravel/framework:13.45.0`, the four Symfony ones `:8.1.12`) | the 5 updates |

`http-kernel`'s fix requires `http-foundation` 8.1.12, which `--minimal-changes` will not move unasked. The rule in
`CLAUDE.md` now says so, and that CI's audit job stops at its first failing step (the Composer step hid `minimatch`
in this application on 3 December and `cross-spawn` in billing).

## The push and what production answered

- Before, read only (15:18:17 UTC): a 255-character email address sent to `POST /api/auth/service-set-password`
  without a signature answers **403 "Invalid service signature"** — 13.39.0's `email` rule lets it through to the
  signature check. On 13.45.0 the rule refuses it first. Checked on both versions here before it was used; neither
  answer writes anything.
- `git push origin 5112687:main` at **15:18:18 UTC** (`0780342..5112687`), a fast-forward; `main` had not moved.
- Polled every twenty seconds: 403 until 15:19:18, **422 from 15:19:37** — the new framework is what answers. `/up`
  200 throughout, never an error.
- After, by content: `/` names the same `index-DNyT9hu8.js` and `index-teqaEvEc.css`, both the committed files byte
  for byte; `/api/billing/plans` 200 and identical to this morning's answer; a normal address without a signature
  403; `token`, `register`, `forgot-password`, `reset-password`, `service-token`, `service-lookup`,
  `service-verify-password` with an empty body 422 with their limits (8, 8, 5, 5, 60, 60, 60); subscriptions
  without a token 401; an unknown path 404.
- This application's production, read only: `api/v1/auth/subscription` 200 (ACTIVE, the plan read from billing),
  `api/v1/modules` 200.
- **CI on 5112687** (https://github.com/vkolotikov/hotel-tech-saas/actions/runs/47136941040): "Dependency audit",
  "PHP 8.5 on PostgreSQL 18", "SPA on Node 24" and "SPA on Node 26" — **all green**. The audit's four steps pass:
  the two Composer ones and both npm ones.
- No write was sent to production.

## This repository's own deploys (documentation only)

- **First**, `main` 1d7eef3 → b341be5 at 15:24:47 UTC: `CLAUDE.md` (the pointer), `2026-12-03e` (its record of the
  earlier documentation deploy) and this file's first version. By the source-patch recipe; the deploy commit's tree
  equals the branch's. CI does not run on a documentation-only push and no test reads `docs/` or `CLAUDE.md`.
  Production polled every half minute from 15:25:02 to 15:34:40: 19 of 19 readings `/up` 200, `api/v1/modules`
  200, `/login` naming `index-C0FgVaeF.js` and `index-MVhQs2gw.css`.
- **Second**, `main` b341be5 → 6c6f209 at 15:35:37 UTC: the correction above, the two finished items struck from
  `2026-12-03e`'s Open list, and the package rule's two new sentences in `CLAUDE.md`. The same recipe and parity;
  `main`'s copy of this file read back equal to the branch's. Polled from 15:35:47 to 15:45:26: 19 of 19 readings
  as before. (This record was written after that push; `main` carries it from the next deploy.)
- After both: billing `/up` 200; Nightwatch shows no open issue for billing and nothing newer than 26 November for
  this application. The deploy worktree is removed and `main` is merged into the branch.

## Nightwatch

- Connected by the owner as the connector **"Laravel MCP"** (`https://nightwatch.laravel.com/mcp`); a session
  started after it was added has its tools (`list_applications`, `list_environments`, `list_issues`, `get_issue`,
  `get_execution_timeline`, and the two that write: `update_issue`, `add_issue_comment`).
- The applications it reaches: **Loyalty app** (this application), **SAAS app** (billing) and Card builder.
- Read today, after both of billing's deploys: **SAAS app has no open issue.** **Loyalty app** has more than 25 open,
  the newest last seen on **26 November** — #42, the `inquiry_type` NOT NULL violation that began the required-
  columns work (fixed since). Nothing has been seen since any of today's five deploys of this application.
- Nothing was written there. A comment notifies an issue's subscribers and a resolved issue reopens itself if it
  happens again, so a session changes an issue only when the owner asks. Most of the open ones are months old and
  fixed long ago; closing them is a tidy-up the owner can ask for.

## Cloud container notes (additions)

- **Two versions of a Composer package side by side**: copy the package's folder out of `vendor`, `git checkout
  <old commit> -- composer.lock`, `composer install`, copy again, then back (`git checkout <new commit> --
  composer.lock`, `composer install`); `diff -rq` the copies. Composer's cache names its archives by a hash, not by
  the reference, so they cannot be picked out of it by hand.
- **Which framework answers on billing's live site**: the long-address check above (403 on 13.39.0, 422 from
  13.45.0). It tells nothing once both sides are past 13.45.0; the next upgrade needs its own.
- **Reading a rate-limit counter there**: `X-RateLimit-Remaining` on `POST /api/auth/service-lookup` with `{}`
  (422, limit 60), with the address beside it: `curl -D - <site>/cdn-cgi/trace --next -D - -o /dev/null -X POST
  <site>/api/auth/service-lookup …` on one connection gives `ip=` and then the counter. This container leaves
  through a pool of addresses; without the address the pool looks like many counters (the mistake corrected above).
- **Composer for billing**: `composer` on PATH runs PHP 8.3, which billing's `php ^8.4` refuses:
  `php8.5 "$(command -v composer)" …`. A dry run against an older lock: copy `composer.json` and that commit's
  `composer.lock` into a scratch folder and add `--dry-run --no-scripts --no-plugins`.
- **Another session on the same job**: `list_sessions` and the repository's branches show it. Check before writing
  a fix that a task card may already have started; deploy its commit rather than a second one, and tell it.

## Open

- The other session's question ("Deploy billing") was never answered and may still be waiting in its conversation:
  dismiss it; `main` already carries its commit, and that session has said so to the owner itself.
- **For the owner, still open from before**: billing's seeder password in the repository's history (change both
  accounts' passwords if production was ever seeded from it); `LOYALTY_APP_URL` in billing's Cloud settings, now
  that the trial reminders really go out (`2026-12-03e`); the decisions listed in `2026-12-02-hexatech-handoff.md`
  and the three of `2026-12-03b`.
- Billing's `.env.example` says `SESSION_DRIVER=database`, but its only `sessions` table is the old NextAuth one
  (`sessionToken`, no `payload`): the other session saw every web page answer 500 with that setting, on both
  versions. Production answers 200, so Cloud's setting is another driver; the example file is what needs the fix.
- Nightwatch's old open issues: a tidy-up on request.
- The Stripe test-mode key stays on the cloud environment (`2026-12-03e`); remove it there if it is not wanted.
