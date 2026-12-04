# HexaTech handoff — 4 December 2026, fifth piece (the owner's answers to the open decisions)

On top of `2026-12-04d-hexatech-handoff.md`. The decisions that `2026-12-02-hexatech-handoff.md` ("Decisions not
taken here") and `2026-12-03b-hexatech-handoff.md` ("Three decisions the owner may want another way") left with the
owner were put to the owner as questions with a recommendation each. The answer: "yes to all, do what you suggest
as the best option, do them and deploy". This file is what that became.

## In short

| Question (2 December) | Answer | What changed |
| --- | --- | --- |
| Billing's role differs by door and is rewritten on every request | One mapping, set once | `Auth\BillingRole` |
| The last-owner guard counts an owner who never accepted | Only those who signed in | `TeamController` |
| A switched-off teammate's tokens stay | Remove them | `TeamController::endSessions` |
| A member's welcome resend issues a new code | Keep one code | `MemberEnrolment::codeFor` |
| Billing's `CORS_ALLOWED_ORIGINS` read with `env()` | Leave it (the recommendation) | nothing |
| The billing-token breaker is one key per container | Per organisation | `SaasBilling::getSaasToken` |

The three of 3 December (a room's emptied price is refused; an emptied `applies_to` keeps what it had; a tier's
emptied grace days and window keep theirs) stay as they are: that was the recommendation, and nothing changed.

## 1. What a role in billing means here

Billing has four roles: OWNER, ADMIN, MANAGER, STAFF. Three doors let somebody billing knows into an organisation
here, and each had its own copy of the translation:

| Door | Before | Now |
| --- | --- | --- |
| A session from billing (`SaasAuthMiddleware`) | MANAGER → receptionist; rewritten on every request | `BillingRole` |
| Sign-in with a password billing confirmed | MANAGER → receptionist | `BillingRole` |
| Billing's activation link (`activateAccount`) | MANAGER → manager | `BillingRole` |

`BillingRole::local()`: OWNER is `super_admin`, ADMIN and MANAGER are `manager`, anything else — an empty role, a
word billing does not have — is `receptionist`. `BillingRole::rights()` is one set of rights for a row made on
arrival: everyone awards points; redeeming, offers and analytics are a manager's. (The session door used to give a
new receptionist the right to redeem and not to award; the other two the reverse. It is now the reverse everywhere,
which is also what the Team page gives an invited teammate. Rows that exist are not touched.)

**Set once.** The middleware used to compare the staff row with billing's role on every request and write billing's
over it. So a role given on the Team page to somebody who came from billing lasted until their next click, and a
session that named no role made its owner a receptionist. It now does two things only: makes the staff row when
there is none (the first seed is best-effort), and raises billing's OWNER to `super_admin` when their row says less.
That second one is kept on purpose: the person who pays must never meet "contact your admin" in their own
organisation. Everything else is the Team page's.

What follows from "set once", so nobody is surprised: somebody lowered in billing (ADMIN to STAFF) keeps their role
here until the Team page changes it; and billing's OWNER cannot be lowered on the Team page for longer than their
next session from billing — ownership is moved in billing.

## 2. The last owner

`TeamController` refused to demote or switch off "the only active super-admin" by counting active super-admin rows.
A super-admin who was invited and never accepted counted, so the one owner who could sign in could step down and
leave the organisation to nobody. The count is now active super-admins who have signed in (`last_login_at`), and
whoever is asking (they are plainly signed in, whatever their stamp says). When an invited owner is the reason, the
refusal says so: "Another super-admin has been invited but has not signed in yet."

Read while testing: the switch-off guard can only ever be met by the person asking — whoever switches another owner
off is an owner and stays behind — so the move this protects is an owner stepping down.

One thing to know: an owner who has only ever come in by a session from billing, and not since 2 December (when
such a session began to stamp `last_login_at`), has no stamp until their next visit. Until then they do not count,
and another owner cannot step down: the guard errs on the side of keeping an owner.

## 3. Switched off means signed out

`TeamController::endSessions`, inside the switch-off's transaction: the teammate's Sanctum tokens are removed (the
browser, the staff app on a phone), and so is an invitation they have not accepted yet — the claim answers with a
token, so an open invitation would have signed them in after the switch-off. The audit row of `team.deactivate`
carries `tokens_removed` and `invitations_ended`. After reactivation, Resend makes a new invitation.

Two limits, both as before and both written in the method's docblock:

- A session that comes from billing (its JWT) is billing's to end: the person is removed there as well. Every admin
  route still refuses a switched-off teammate whichever way they come.
- An old account with an active staff row in another organisation keeps its tokens (staff accounts are one per
  organisation since 2026-05, so this is old data only).

There is no "remove" for a teammate in this application: switching off is the one writer of `staff.is_active =
false` (looked for: nothing else writes it). A new way to switch somebody off or remove them calls `endSessions`.

## 4. A member's welcome keeps one code

`MemberEnrolment::resendWelcome` (the full admin's `members/{id}/resend-welcome` and the workspace's
`members/{id}/welcome`) issued a new code each time and removed the one before, so every welcome email but the
last held a dead link — the fault a teammate's invitation had until 2 December. It now goes through
`EmailVerificationCode::invitationFor`: the live code again with its 48 hours back, a new one only when none is
live. A resend also lifts the wrong-code lock on the address (`AccountRecovery::forgive`), as the Team page's does.
The workspace's sentence no longer promises "a new code" (five locales, `loyalty.membership.page.welcome_sent`).

Left alone: the welcome a booking sends (`BookingEngineService`, `ReservationController`, `ServicePublicController`)
— each fires once per member (`welcomed_at`), and the first two are the booking path the owner's ruling keeps as it
is.

## 5. The billing-token breaker

`SaasBilling::getSaasToken` stops asking billing for a minute after a call fails to connect, and for three seconds
while one is on its way. Both marks were one pair for the whole container, so one organisation's slow call made the
Billing page of every other organisation on that container say "could not connect". Each organisation now has its
own pair (`saas_token_unhealthy:<id>`, `saas_token_inflight:<id>`). The price, known and accepted: with billing
really down, each organisation waits for one two-second call a minute instead of the container for one.

## Not changed: billing's `CORS_ALLOWED_ORIGINS`

The recommendation was to leave it, and it is left: it lives in the billing application, and making the Cloud value
take effect could refuse an origin that works today. It is worth doing only together with adding a new address.

## Checks

- **New tests**: `tests/Feature/Auth/TeamAccessDecisionsTest` (26: the mapping word by word, each door, a Team
  role surviving two sessions from billing, a session without a role, billing's owner raised, the owner stepping
  down, the sign-out with a real token refused afterwards, the open invitation, the account active elsewhere) —
  **ten fail on the code before**. `PaymentGraceTest` has the breaker (one organisation timing out, another still
  answered; fails before). `Admin/MemberAdminEndpointsTest`: the resend test said "replaces the open code" and now
  says it keeps it, with two beside it (a run-out code is replaced; the lock is lifted).
- **Two older tests stood on the old rule** and were corrected, not loosened: `AdminAccess/OwnerInvariantTest` and
  `Auth/PlatformConcurrencyTest` each made "another owner" with no sign-in. The first now shows both halves (an
  invited owner is not enough, one who signed in is); the second's racing owners have signed in.
- **Why only PostgreSQL showed those two**: the SQLite test schema's `staff` had no `last_login_at`, and SQLite
  reads a quoted name it does not know as a piece of text — "is not null" was then always true, so the guard
  counted everybody and the tests passed on a rule they never ran. `tests/Concerns/MakesAdminCaller` now gives the
  column, so SQLite runs the real rule.
- **On the artifact** (the deploy worktree: `origin/main` plus the change list, equal to the branch file for file):
  SQLite, the whole scoped sweep — **83 scopes, 8,277 passed, 46 skipped, none failed**; Larastan no errors (one
  baseline line renamed with the method it names, `newCode` → `codeFor`); `tsc -b` clean; lint passed (1,375
  legacy, none new); **Vitest 517 files / 7,711 tests**; `npm run build`.
- **PostgreSQL** (`scripts/test-pg.sh` on a database cloned from a fresh build of every migration): **8,305 tests,
  38 failed, all 38 on the known list** (`scripts/pg-known-failures.py`). The sweep began before the two fixtures
  were corrected and named them as its only two new failures; their two scopes (`AdminAccess`, `Auth`) were then
  run again whole on a fresh database: 95 and 138 passed.
- No migration. No route added or changed: the admin access map is untouched.

## The deploy (4 December, 16:42 UTC)

- Production **34a2a9a** by the source-patch recipe on `origin/main` **a18fad3** (nothing landed while it was
  built; `git fetch origin main` straight before the push): source patch **51bfad3** — 23 files, 3 added, 20
  changed, none deleted; parity: the artifact's source equals the branch tip, file for file. Fresh build
  **34a2a9a** (565 files: every chunk renamed, as a fresh build here always does). No migration.
- Before it, the account's sessions and the newest `claude/*` branches were listed: one other session at work, on
  Nightwatch #43, told twice which files this deploy touches and that `main` moved.
- **Live by content** (16:46 UTC, under four minutes after the push): `/login` names `index-CebXtg_v.js` (the bundle
  before, `index-C0FgVaeF.js`, answers 404); the Loyalty workspace's chunk holds "with the code to set a password"
  and no longer "with a new code"; `/up`, `api/v1/modules`, `/login`, `/loyalty`, `/account/team`, `/crm`, `/time`
  200; `api/v1/admin/team` 200. Read through the rollout: 200 at every reading.
- **What could not be read**: none of the five server changes shows in a read — each is met by a write (a role
  changed, a teammate switched off, a welcome resent) and a session writes nothing in production. The bundle Cloud
  built from the same commit is the evidence that 34a2a9a is what runs.
- One read with the admin API token (`api/v1/admin/team`); everything else was public.
- CI on 34a2a9a: https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/47378948595 — all eight checks
  green (the three SQLite shards, PostgreSQL 18 with only known failures, Larastan, the dependency audit, the SPA
  on Node 24 and 26).
- The branch was brought up to `main` by a merge: its source equals main's. The next source-patch baseline is
  `34a2a9a`.

## Nightwatch #43 (the content planner's picture)

Not this session's: the owner started the task card as its own session ("Make a failed content-planner picture say
why", 4 December 15:54 UTC) and asked this one for the same job minutes later. One job, one session: that session
has it, was told so, and was told which files this deploy touches. Its handoff is the record.

## Open

- **For the owner**: the pending teammate of 2 December — press Resend once (`2026-12-02`, item 3), if not done.
- **For the owner**: `LOYALTY_APP_URL` in billing's Cloud settings — one look (`2026-12-03g`, "Open"). It sets the
  link in three emails billing sends; unset, they lead to `loyalty.hotel-tech.ai`. Billing's own "open Loyalty"
  button has a separate build-time setting, `VITE_LOYALTY_APP_URL`: change both or neither.
- Billing's `CORS_ALLOWED_ORIGINS` (above): only when an address is added.
- A switched-off teammate who arrives with a billing session still gets an answer from `auth/me` and
  `auth/subscription` (no admin route). Ending that is billing's membership, or a check in those two endpoints.
- Nothing else is carried from `2026-12-04d`: its other open lines were the owner's decisions, answered here.
