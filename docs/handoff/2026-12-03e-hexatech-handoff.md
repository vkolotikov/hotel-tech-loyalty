# HexaTech handoff — 3 December 2026, fifth piece of work (billing's fixes deployed; the Nightwatch connector)

On top of `2026-12-03d-hexatech-handoff.md` (the `minimatch` advisory), the same session and branch
(`claude/confident-pascal-r22bor`). What billing's fixes are is in `2026-12-02-hexatech-handoff.md`, "What was changed
in billing"; this file is the record of their deploy. Set-up, test baselines and the cloud container's notes are in
`2026-12-03c`, `2026-12-03d` and `2026-12-02`; what this piece adds is under "Cloud container notes".

## The owner's request

"deploy the billing fixes too and help me conect nightwatch" — the go-ahead the handoff of 2 December waited for (the
standing "deploy when done" is this application's, not billing's), and the connector `2026-12-03d` left open.

## In short

- **Billing is deployed.** `vkolotikov/hotel-tech-saas` `main` moved by a fast-forward from 41fec6a to **0780342**
  (the three commits of `claude/ecstatic-albattani-khij7a`), pushed 13:31 UTC, live 13:32:54. No migration.
- Before it: billing's suite on PostgreSQL **60 passed, none skipped** — the 57 of 2 December and the three live
  Stripe checks, run against Stripe **test mode**. Its SPA job passes, and a fresh build is the committed one.
- After it: the live site serves the new SPA and the new endpoint; this application's production still reads its
  plan from billing. Billing's CI is green except its dependency audit, red on advisories its lock already had.
- **Nightwatch** cannot be connected from inside a session: the owner adds it once as a connector (steps below).
- No code of this application changed. This repository gets this file and the pointer in `CLAUDE.md`.

## Billing's deploy

### What was checked before the push

| Check | Result |
|---|---|
| The branch against `main` | 41fec6a is an ancestor of 0780342: a fast-forward, 24 files, no migration |
| Suite on PostgreSQL 16, no Stripe key (as on 2 December) | 57 passed, 3 skipped |
| The three live Stripe tests (`--filter test_live`), test mode | 3 passed, 16 assertions |
| The whole suite with them, on a fresh database | **60 passed, 384 assertions, none skipped** |
| SPA, Node 24: `npm ci`, `npx tsc -b`, `npm run lint` | clean; "67 legacy diagnostics remain", none new |
| SPA production build (`.env.build`, as CI builds it) | identical to the committed `public/spa`, byte for byte |
| `config:cache`, `route:cache`, `view:cache`, `optimize:clear` | all succeed (the routes changed) |

The three live tests are the ones `docs/2026-11-02-stripe-upgrade.md` of that repository asks for before a change to
the payment path: a Checkout Session through `POST /api/billing/activate`; a real test-mode subscription paid with
`pm_card_visa`, its subscription and paid invoice delivered to the webhook as signed events, then cancelled; and a
billing-portal session (configured in the test account, so it ran and was not skipped).

The payment-path changes were read before the push, against the description of 2 December:
`StripeWebhookController::handleSubscriptionCreated` (the Stripe subscription becomes the organisation's one live
subscription, whatever plan the trial was on), `SubscriptionController` (`refuseSecondStripeSubscription`, one free
trial, an ended trial can be paid for, one place that makes a Checkout Session), `OrgRole` (the role is the
membership's of this moment), `routes/api.php` (a name on each rate limit; the plan readable by every member) and
`config/services.php` (link hosts through config, with the same defaults as before).

### How the Stripe tests were run here

- The key is a network secret of the cloud environment for `api.stripe.com`, entered by the owner in the secure
  form: this session never saw it and no variable holds it. Before anything ran, `GET https://api.stripe.com/v1/balance`
  answered 200 with **`livemode: false`** — a test-mode key. Nothing touched live Stripe.
- The tests read `STRIPE_TEST_SECRET` and refuse anything that does not start `sk_test_`, so they were given a
  placeholder in that form; the session's proxy puts the real key on each request.
- stripe-php verifies against its own CA file, which does not know the session proxy's CA. The run used a PHPUnit
  bootstrap file kept outside the repository (`require vendor/autoload.php`, then
  `\Stripe\Stripe::setCABundlePath('/root/.ccr/ca-bundle.crt')`); verification stays on. Nothing in billing's
  repository was changed for it.
- What the tests leave behind is in the **test** account only: prices and products named "Billing upgrade check
  (test mode)" and their customers; the subscription they make is cancelled by the test itself.

### The push and what production answered

- Read only, before (13:30 UTC): `https://saas.hotel-tech.ai/` names `spa/assets/index-DmVJsuSk.js` (`main`'s
  committed build); `POST /api/auth/service-set-password` answers 404 (the route did not exist); `/up` 200.
- `git push origin 0780342:main` at **13:31:17 UTC** (`41fec6a..0780342`), a fast-forward.
- Polled every twenty seconds: the old release answered until 13:32:32, the new one from **13:32:54**, never an error
  between.
- After, by content:
  - `/` names `index-DNyT9hu8.js` and `index-teqaEvEc.css`; both load and are the committed files, byte for byte
    (728,411 and 21,427 bytes).
  - `POST /api/auth/service-set-password`: an empty body 422 with the limit 60; a well-formed body without a
    signature **403 "Invalid service signature"**. Nothing is written by either.
  - `auth/token`, `forgot-password`, `reset-password`, `service-token`, `service-lookup` with an empty body: 422
    with their limits (8, 5, 5, 60, 60). `GET /api/billing/subscriptions` without a token: 401.
  - `/api/billing/plans` 200, the same answer as before the deploy to the byte; `/up` 200.
  - This application's production (`app.hexa-tech.uk`), read only at 13:33: `api/v1/auth/subscription` 200 (ACTIVE,
    the plan read from billing), `api/v1/modules` 200, `/login` 200.
- **CI on 0780342** (https://github.com/vkolotikov/hotel-tech-saas/actions/runs/47116576199): "PHP 8.5 on
  PostgreSQL 18", "SPA on Node 24" and "SPA on Node 26" **green**; "Dependency audit" **red** at "PHP packages have no
  known advisories". That is the lock as it already stood on `main` (the branch does not touch `composer.lock`); CI
  last ran there on 9 November, before these advisories were published. See "Open".

### What changes for customers from now

All of it is the list of 2 December; the parts someone will notice:

- **Trial reminder emails are really sent**, from the next hourly run of `subscriptions:trial-reminders`, once each
  per trial, with the right number of days left. Until today they were queued into a table that does not exist and
  never sent. The payment-received email likewise.
- A sign-up no longer loses its billing record to a 429, and an activation link's password reset is no longer
  refused in a busy minute (each rate limit counts its own endpoint).
- Paying for another plan than the trial's is recorded; an ended trial can be paid for; choosing a plan after a
  trial goes to Checkout, not to another free trial; a second Checkout for a subscription that already has a card is
  refused with a sentence (409 `already_subscribed`).
- A manager or staff member of a paying organisation is no longer told the trial expired; a removed or demoted
  person loses their billing rights at once, not at the token's end.

### What could not be checked from here

- **The rate-limit counters on the live site.** Requests from this container are counted as a new caller each time
  (two calls to one endpoint both answered "remaining 7"), so neither the old shared counter nor the new separate
  ones can be seen from here. The fix is covered by billing's own tests and by the end-to-end run of 2 December.
- A payment with a real card and a webhook delivered by Stripe itself in production: test mode only was used, on
  purpose.
- Where the emails' links lead. They use `LOYALTY_APP_URL` from billing's Cloud settings, else
  `https://loyalty.hotel-tech.ai` (the default before and after). This container may not reach that address, so
  whether it serves the application was not checked — worth one look by the owner now that the reminders go out.

## Nightwatch

- Nightwatch's MCP server is `https://nightwatch.laravel.com/mcp`. It signs in with OAuth only (a browser sign-in
  to the Nightwatch account; it registers its own client, PKCE, scope `mcp:use`). A cloud session cannot do that
  sign-in, and there is no API token to save on the environment instead.
- The account's connectors today are Figma and Google Drive; Nightwatch is not among them, and it was not found in
  the connector directory's search.
- **The owner's steps**: open https://claude.ai/customize/connectors, add a custom connector with the address
  `https://nightwatch.laravel.com/mcp`, sign in to Nightwatch in the window that opens and allow the access, then
  start a **new** session (connectors are read when a session starts).
- What a session can then do: list the applications, browse issues, read an exception's stack trace and
  occurrences — and also change an issue's status and add comments, which Nightwatch records in the issue's history
  under the owner's name. The connector's settings on claude.ai say which of those need asking first.
- Both applications already report to Nightwatch (`laravel/nightwatch` is in both locks); nothing in either
  repository changes for the connector.

## This repository's own deploy (documentation only)

- By the source-patch recipe on `origin/main` **1c431d4**: three files, one added, two changed — this file, the
  pointer in `CLAUDE.md`, and the whole copy of `2026-12-03d-hexatech-handoff.md` (its record after the push).
  Parity: the artifact's tree equals the branch tip. No code, no migration, no built file; no test reads these
  files, so none was run, and CI does not run for a push of documentation alone (`paths-ignore`).
- Production **1d7eef3**, pushed 13:36:35 UTC (`1c431d4..1d7eef3`).
- Production, read only, every half minute from 13:36 to 13:45, nineteen readings: `/login` names
  `index-C0FgVaeF.js` and `index-MVhQs2gw.css` as before, `/up` 200, `api/v1/auth/me` 200 — never an error through
  Cloud's build. No write was sent to production.
- The branch was brought up to main by a merge; the trees are the same. **The next source patch's baseline is
  `origin/main` 1d7eef3.** The copy of this file `main` holds ends before this section.

## Cloud container notes (additions)

- **The environment "HexaTech"** now allows `saas.hotel-tech.ai` (billing's live address, for read-only checks) and
  holds a network secret for `api.stripe.com`: a Stripe **test-mode** key, put on requests by the proxy. Every
  session on this environment can therefore call Stripe's test mode; the owner can remove the secret in the
  environment's settings if that is not wanted. Check `livemode` on `GET /v1/balance` before relying on it.
- **Billing in the container**: attach `vkolotikov/hotel-tech-saas`, clone, fill Composer's cache with
  `scripts/prefill-composer-cache.py` of this repository and `composer install`, `cp .env.example .env`,
  `php artisan key:generate`. Its tests take CI's variables in the environment (`APP_ENV=testing`,
  `CACHE_STORE=array`, `SESSION_DRIVER=array`, `QUEUE_CONNECTION=sync`, `MAIL_MAILER=array`) and, for PostgreSQL,
  `DB_CONNECTION=pgsql` with a migrated database; on SQLite nearly all of them skip (58 of 60). Unlike this
  application, billing's whole suite runs in one go (`php artisan test`, about half a minute).
- **PostgreSQL after a restart of the session's worker**: the cluster is down; `service postgresql start`. The
  databases are still there.
- **stripe-php through the session's proxy**: the bootstrap file described above.

## Open

- **Billing's package advisories** (its "Dependency audit" job is red on `main`): `laravel/framework` 13.39.0
  (CVE-2026-142611, medium, fixed in 13.43.0; CVE-2026-128083, low, fixed in 13.40.0), `symfony/http-kernel` 8.1.11,
  `symfony/mailer` 8.1.10 and `symfony/routing` (five advisories, fixed in 8.1.12). The same job this application
  had this morning (`2026-12-03c`): `composer update <package> --with-dependencies --minimal-changes`, the diff
  between the tags read, and the note on `trustProxies` checked against billing's `bootstrap/app.php` (it sets
  none today). Not done here: it was not asked, and it is its own deploy.
- **Nightwatch**: the owner's steps above; then a new session can read the issues.
- **For the owner, from 2 December and still open**: billing's seeder held one literal password for two accounts
  (gone from the file, still in the repository's history) — if production was ever seeded from it, change both
  passwords. And the decisions listed there (role mapping, the last-owner guard, token revocation, members' welcome
  codes, `CORS_ALLOWED_ORIGINS`, the circuit breaker).
- `LOYALTY_APP_URL` in billing's Cloud settings (above): one look.
- If billing's log ever says "organisation already had another Stripe subscription — cancel the older one in
  Stripe", do that in Stripe: the newer one is followed, the older one still charges.
- The three decisions of `2026-12-03b-hexatech-handoff.md`, and the tracked build's file names (`2026-12-03d`), as
  they stood.
