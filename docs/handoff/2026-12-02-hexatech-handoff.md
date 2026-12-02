# HexaTech handoff — 2 December 2026 (accounts: invitations, sign-up, trial, payment and roles)

A review-and-fix day across two applications: this one (`hotel-tech-loyalty`) and billing (`hotel-tech-saas`). The
day's other work (CRM email drafts) is in `docs/crm-workspace.md`; Time Planner's state is
`2026-12-01-hexatech-handoff.md`. The deploy recipe is `docs/landing-page-builder.md` §6. Branch
`claude/ecstatic-albattani-khij7a` in both repositories. The code rules are `CLAUDE.md`'s "Accounts: invitations,
sign-up and the billing mirror".

## The owner's request

"I need check issues in my app … can you access to my Nightwatch … and check all issues, and fix them in loyalty and
saas app. Today I get issue when asign user to organization FDS cards, after activating url from email after filling
password in the url they show error and no activated account, try several times. 2. after registration user first
email not arrived, after resend email feature only then arrived. Maybe any other registration or trial failures
persist, need to deeply review and fix. Lets focus on registration, roles, payment and trial features and any issues
from Nightwatch."

## Nightwatch could not be read

The dashboard needs the owner's sign-in and `nightwatch.laravel.com` is not on this environment's network allowlist.
Nightwatch has an MCP server (`https://nightwatch.laravel.com/mcp`, OAuth: its docs are
`https://nightwatch.laravel.com/docs/mcp-server`); a cloud session cannot start that sign-in itself, so the owner adds
it as a connector in claude.ai and a later session reads the issues with it. **Everything below was found from the
code, the tests and production's own audit log, not from Nightwatch**; once it is readable, the open issue list should
be compared with this file.

## What happened on 2 December (from production's audit log)

Read through the admin API with the owner's audit token (`GET admin/team`, `GET admin/audit-logs`, nothing written):

| UTC | Event |
|---|---|
| 11:02:24 | a teammate was invited from Team (staff 68) |
| 11:04:23, 11:05:34, 11:08:28 | the invitation was sent again |
| 11:09:05 | role staff → manager |
| 11:09:07, 11:09:47 | sent again, twice |

Six emails in seven minutes, and **every resend issued a new code and deleted the one before**. So the link in each
email but the last was dead on arrival; the teammate opened an earlier one and was told "Invalid or expired code" on
every try (ten such tries also lock the address for an hour, the right code included). The account was still pending
that evening.

Why the first email was late is **not proven**: the invitation was sent inside the request by `Mail::raw`, a refused
connection was swallowed, and the Team page said "Invite sent" whatever happened. Either the transport refused it or
the recipient's server delayed it. Both are handled now (below); in Nightwatch or the Cloud log, the line to look for
at 11:02 is `Team invite email failed`.

A second fault sat beside it and would have hit any invitation sent from the billing application's super-admin
(Users, a company's team): its email links to `/activate?token=<64 characters>`, and since 27 November the page sent
every link to `auth/claim`, whose code must be six characters — "The code field must be 6 characters." on every try.

## What was changed here (two commits, `020c52b` and `0565285`)

**Invitations and activation**

- One code per invitation for as long as it lasts (`EmailVerificationCode::invitationFor`): a resend sends the same
  link and gives it its two days back; a new code only once none is live. An administrator's resend lifts the
  wrong-code lock.
- The invitation is `TeamInvitationMail` (queued, three tries, HTML and text). `invite` and `resend` answer
  `email_sent` and a sentence, and both Team screens show it.
- `/activate` tells its two links apart (`pages/activation.ts`): a six-digit code → `auth/claim`, billing's token →
  `auth/activate`. A dead link says what to do (ask for the invitation again; sign in if the password is set).
- `auth/activate`: a role's rights as sign-in gives them (it gave all four capabilities to every role), no exception
  text in the answer; `auth/claim` and `auth/activate` answer `workspaces` like sign-in.
- `/account/team` keeps "Send again" for someone whose invitation ran out before they signed in (they read "active").
- `AuditLog`: `user_id` names the causer. Some thirty writers passed it; it was dropped (not fillable, no column), so
  team and sign-in rows had no causer and read "System" — which is why the table above cannot say who pressed Resend.
- Trial start and a session from billing stamp `last_login_at`: owners stood under "Pending invitations".

**Sign-up**

- A second business of the same name: `Organization::freeSlug`. It failed with the raw SQL error of
  `organizations_slug_unique` after billing had registered it, and the retry made an organisation billing did not know.
- Column widths on PostgreSQL: `users.phone` 20 → 50, `staff.hotel_name` 100 → 191 (migration
  `2026_12_02_170000_widen_signup_columns`, catalogue only); a business name is at most 100 characters.
- Verification can no longer be skipped by posting to `auth/trial` directly (`mailIsDown()`).
- Billing is told the visitor's address in signed headers; its `trial_guard` refusal is said to the person. (Billing
  counted every sign-up against this server's address: the sixth of a day was refused, and the person got a trial with
  no billing record that could never be paid for.)
- `send-code`'s 429 says `code_sent`; a password reset asked for twice keeps one code.

**Passwords**: a password set here is reported to billing and `login()` no longer falls back to billing for such an
account (the replaced password kept working and wrote itself back).

**Subscription**: PAST_DUE has three days of grace (`Billing\PaymentGrace`); a refusal from billing is not "trial
expired"; the local copy ends when billing says the subscription ended; a teammate billing does not know refreshes the
plan through an owner it does know; billing's refusal sentence reaches the Billing page.

## What was changed in billing (`hotel-tech-saas`, branch pushed, **not on its `main`**)

Commits `13a62ff` (source), `b61a62c` (its built SPA) and `0780342` (the rate limits) on
`claude/ecstatic-albattani-khij7a`, made on `main` 41fec6a. Its suite on PostgreSQL 16: **57 passed, 3 skipped** (the
three need `STRIPE_TEST_SECRET`); 24 before.

- **Every rate limit shared one counter per caller** (`throttle:N,1` with no name is keyed on host and address only),
  and the caller of most of them is this application's server, for every customer at once. Its routine
  `service-token` calls (one per admin screen) pushed the counter past 5 and 8 in any busy minute, and billing then
  answered 429 to a sign-up's `register` — this application started the trial without a billing record, which could
  never be paid for — and to an activation link's `reset-password`. Each limit now has its own counter. **This is the
  most likely cause of sign-ups that "worked" and then could not pay**, and it is live until billing is deployed.

- **Paying for another plan than the trial's** left the payment unrecorded: the webhook made a second subscription
  row, the partial unique index refused it, the handler answered 500 for ever. Now the Stripe subscription becomes the
  organisation's one subscription.
- **A trial that ended can be paid for** (it answered "No active subscription found"), charged from today; and
  choosing a plan after a trial goes to Checkout, **never to a second free trial** (they were unlimited).
- **No second Checkout** once a Stripe subscription is attached (409 `already_subscribed`).
- Bootstrap answers a PAST_DUE plan and `subscription_status`; every member may read the plan.
- Trial reminders and the payment-received mail are sent, not queued (billing has no `jobs` table and no worker, so
  they were never sent); the reminder's "days left" read 0.
- `register`: one transaction, case-insensitive address, the signed visitor address, `reason: trial_guard`.
- The access email: `inviteSent` only when the mail went out; a member without a password gets it when added to a
  company; sending again leaves earlier links working until one is used.
- An organisation's Team page really adds the colleague and sends the access email (it stored a row and sent nothing).
- `auth/service-set-password` (signed).
- Roles: an owner is made, unmade or removed only by an owner; the last owner stays; a role is the membership's of
  this moment, not the token's claim.
- Link hosts from config, not `env()` at run time; the seeder holds no password.

**To ship it** (the owner's go-ahead is needed: this application's standing "deploy when done" is not billing's):
fast-forward billing `main` to the branch and let Laravel Cloud deploy; no migration. Before it, with Stripe test keys
(`STRIPE_TEST_SECRET` in the environment, as `docs/2026-11-02-stripe-upgrade.md` of that repository describes), run
its three live tests. This application works against billing either way: everything billing now answers is optional
here.

## For the owner

1. **Billing's seeder held one literal password** for `info@hotel-tech.ai` (super admin) and `user@hotel-tech.ai`. It
   is gone from the file and still in the repository's history. If production was ever seeded from it, change both
   passwords.
2. **Billing's deploy** (above).
3. **The pending teammate of 2 December**: after this release, press Resend once; any of the emails that then arrive
   works.
4. **Decisions not taken here** (each changes who can do what, so they are the owner's):
   - A billing MANAGER becomes a local `manager` through the activation link and a `receptionist` through sign-in
     and single sign-on, and a billing session rewrites the local role on every request (so a role given on the Team
     page to someone who came from billing is undone). One mapping should be chosen.
   - The last-owner guard on the Team page counts a super-admin who never accepted their invitation.
   - A removed or switched-off staff member's tokens are not revoked (every admin route refuses them; `auth/me` and
     `auth/subscription` still answer).
   - Members' welcome and resend-welcome emails still issue a new code each time (the member's own page can ask for a
     new code, a teammate's cannot — which is why only the teammate's was changed).
   - Billing's `CORS_ALLOWED_ORIGINS` is still read with `env()` at run time (left alone: making it take effect could
     refuse an origin that works today).
   - The billing-token circuit breaker is one key per container, not per organisation: a slow answer for one
     organisation makes the Billing page of another say "could not connect" for up to a minute.

## Checks (this container)

- **PHP**, the branch: the scoped sweep on SQLite before the second commit — 82 scopes, **8,166 passed, 31 skipped, 0
  failed**; `tests/Feature/Auth` 105 passed / 6 skipped on SQLite and **111 passed on PostgreSQL**
  (`scripts/test-pg.sh hexa_test tests/Feature/Auth`), where the sign-up column widths were found; AdminAccess 95,
  Middleware 41, Internal 13, AuditLogModelTest 19 on PostgreSQL.
- New tests: `tests/Feature/Auth/TeamInvitationTest` (8), `BillingActivationTest` (6), `TrialSignupTest` (12),
  `PaymentGraceTest` (6), `PasswordAuthorityTest` (4), two in `Settings/AuditLogModelTest`;
  `frontend/src/pages/activation.test.ts`, `Activate.test.tsx`, additions in `AccountTeam.test.tsx` and
  `productSignup.test.ts`. `TeamInvitationTest` fails five ways on the code before the fix.
- **Frontend**: `tsc -b` clean; lint passed (1,375 legacy, two fewer); `src/pages` 37 files / 592 tests.
- The artifact's own sweep, the build, the browser run and the deploy are in "Deploy" below.

## Deploy (2 December, 20:31 UTC)

- Production **9a18160** by the source-patch recipe on `origin/main` **564982d** (nothing landed while the release
  was built): source patch **2d80a44** — 40 files, 16 added, 24 changed, none deleted; parity: the artifact's source
  equals the branch tip, file for file. Fresh build **9a18160**. **One migration**
  (`2026_12_02_170000_widen_signup_columns`: two varchar columns widened on PostgreSQL, no row touched).
- **On the artifact**: the scoped PHP sweep — **8,188 passed, 31 skipped, none failed** (82 runs); Larastan no errors;
  `tsc -b` clean; lint passed (1,375 legacy, none new); **Vitest 517 files / 7,711 tests**; `npm run build`.
- **Both applications run together** (this artifact's built SPA on 8000, billing's branch on 8100, PostgreSQL, the
  real `database` queue, every email read from the log): **29 checks**. A sign-up with its emailed code, registered
  at billing with the visitor's address; a second business of the same name; an invitation sent six times with one
  code, and **the first email's link activating the account in a real browser** after five resends; a dead link's
  sentence; a used invitation refused; the audit log naming who resent; `/account/team`; billing's 64-character link
  reaching `auth/activate` (the first link, after a second was sent), the colleague a manager, the other link retired;
  two reset emails with one code, and after the reset the old password refused by both applications. Screenshots at
  1440 were looked at: the activation page, the dead-link message, the teammate's dashboard, the Team list. That run
  is what found billing's shared rate-limit counter (above).
- **Live by content** (20:35 UTC, four minutes after the push): `index-C0FgVaeF.js` holds `/v1/auth/activate`, the
  dead-link sentence and "No code has been sent yet"; `POST api/v1/auth/trial` with only a 101-character business name
  answers the new `hotel_name` rule (nothing else was sent, so nothing could be created); `/`, `/login`, `/register`,
  `/account/team`, `/time`, `/crm`, `/loyalty` 200; `api/v1/admin/team` 200 with the day's invitation still open
  until 4 December 11:09 UTC (its code unchanged: **the last email of that morning works as it is**); `hexa-academy`
  200 with no `rp-` marker.
- CI on 9a18160: https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/46964261274 — Larastan, both SPA jobs
  and SQLite shards 1 and 2 green when this was written, shard 3 and PostgreSQL still running. **The dependency audit
  fails as it did on the two commits before**: `minimatch` in the SPA's build tools (GHSA-cf2h-pxjq-68xw,
  GHSA-c859-jr93-m5j4, GHSA-hqmv-qgp3-jx75; `npm audit --omit=dev` is clean). Not touched here.
- The branch was brought up to main by a merge (`8776af1`): its source equals main's. The **next source-patch
  baseline** is `git merge-base origin/main HEAD` = `9a18160`.

## Cloud container notes (new)

The container had neither PHP 8.5 nor `vendor`. What worked, now scripted:

- **PHP 8.5**: `scripts/build-php85.sh` builds it from the source tarball inside the `php:8.5-cli` image (the ondrej
  PPA and php.net are refused; `mirror.gcr.io` and Ubuntu's archive are not), with gd/webp, intl, zip, pdo_pgsql — about
  ten minutes, `/usr/local/bin/php8.5`.
- **Composer**: `scripts/prefill-composer-cache.py` fills Composer's cache from depth-1 git fetches (148 packages, a
  minute), then `php8.5 $(which composer) install` takes seconds and leaves no `.git` folders.
- **PostgreSQL 16** is installed: `pg_ctlcluster 16 main start`; it stops when the session's worker restarts.
- `php artisan serve` drops environment variables that are also in `.env` unless run with `--no-reload`.
- Both applications run side by side for an end-to-end pass: billing on 8100 (`JWT_SECRET` = this application's
  `SAAS_JWT_SECRET`, `LOYALTY_APP_URL` = this application's address, `MAIL_MAILER=log LOG_LEVEL=debug`), this one on
  8000 with `SAAS_API_URL=http://127.0.0.1:8100/api`.
