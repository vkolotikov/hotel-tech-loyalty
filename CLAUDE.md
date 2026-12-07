# HexaTech (standalone `Hexa-Tech` repo) — instructions for Claude Code

Multi-tenant Laravel 13 + React (Vite, TypeScript) SaaS with four sub-brands. Production deploys from
`hotel-tech-loyalty:main` on Laravel Cloud. Landing-page builder docs: `docs/landing-page-builder.md`
(read it before touching anything under `app/Landing`, `resources/views/landing`, `public/landing`,
`frontend/src/pages/landing`).

Starting a new session, or on another device or agent: the current state, set-up, test baselines, deploy steps and
open items are in the newest file of `docs/handoff/` (now `docs/handoff/2026-12-07-hexatech-handoff.md`). Update it,
or add the next dated one, at the end of a session.

## Environment (hard rules, each one has bitten before)

- PHP: always the PHP 8.5 build in WAMP, `/c/wamp64/bin/php/php8.5.<patch>/php.exe` (owner 2026-11-01: the
  workstation runs 8.5, like production; `ls /c/wamp64/bin/php` names the folder; 8.5.12 or newer). The `php` on PATH
  is 8.3 and silently breaks JSON request bodies in tests.
- NEVER run a bare `php artisan test` — it segfaults. Scope every run:
  `artisan test tests/Feature/Landing/`, `tests/Unit/Landing/`, `tests/Unit/Support/` (and the other suites
  by directory). Run in the foreground and read the `Tests:` summary line yourself.
- `php artisan view:clear` after every Blade change before testing.
- Frontend: `cd frontend && npx tsc -b && npx vitest run` (the whole suite passes since 2026-10-22; a failure is new).
  Run `npm install` after pulling; the build model commits `frontend/dist` + `public/spa`
  (`npm run build` → `scripts/postbuild.mjs`).
- Windows shell: Git Bash for POSIX scripts, PowerShell 5.1 otherwise. Prefer the Edit tool over
  `python -c`/`sed` for file changes (CRLF and cp1252 hazards). Bash heredocs mangle long markdown —
  use the Write tool for documents.
- Disk on `C:` fills up fast from other tools on this machine; report `ENOSPC` instead of deleting things.
- Never junction `vendor` into a git worktree (PHPUnit then tests the wrong tree); remove junctions with
  `cmd /c rmdir` before `git worktree remove`.
- On a Linux machine (Claude Code on the web) the same rules hold with `php8.5` as the pinned PHP, `cp -al` for
  `vendor` in a deploy worktree, and a local PostgreSQL for the `scripts/test-pg.sh` checks; set-up in the handoff.

## Git and deploy

- Work on a feature branch. Never push a feature branch to `main`; never commit or push the feature branch's
  built `frontend/dist`/`public/spa`.
- Merging to `main` IS a production deploy (migrations run with `--force`, the SPA is rebuilt by Cloud).
  Use the source-patch recipe in `docs/landing-page-builder.md` §6: separate worktree from `origin/main`,
  apply the change list including deletions, tests on the artifact, fresh build, push, verify by content.
- The owner's standing word (2026-10-26): "deploy always after job done, no need to ask each time". When a job
  is finished and verified, deploy it by that recipe without asking, then report what went out. The recipe's
  checks still decide: a failing test, a parity difference or a failed content check stops the deploy.
- Commit messages end with `Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>` (or the current
  model's name).
- One job, one session (2026-12-04: two task cards were started as sessions while a third session was asked for the
  same two jobs, and three wrote the same fixes). Before starting a job a task card describes, and again before a
  deploy, list the account's sessions and the repository's newest `claude/*` branches. The session already on the
  job ships it; the other says so (a message between sessions) and stops. `git fetch origin main` straight before
  the push is the last guard: a `main` that moved means read what came in before anything else.
- A package upgrade moves what it was asked to move (2026-12-03): `composer update <package> --with-dependencies
  --minimal-changes` — without the last flag one framework advisory moved 54 packages, Symfony to a new minor among
  them — written by a Composer no older than the lock's own (`plugin-api-version` at its foot; an older one strips
  every `published-time`). Read the diff between the two tags, not only the release notes, before it ships.
  A fix that requires a companion package names that one too, each with its version (billing 2026-12-03:
  `symfony/http-kernel:8.1.12` needs `symfony/http-foundation:8.1.12`): unnamed, the advisory stays; named without
  a version, it jumps a minor. CI's audit job stops at its first failing step: after fixing one, run every step.
  For npm (2026-12-03, `minimatch`): `npm ci`, then `npm audit fix` on CI's Node (24), never `--force`; the diff is the
  lock alone. Whether the change reaches what ships is shown by a control build — the same machine, both locks, compared
  byte for byte — and when it does not, no rebuilt SPA is committed.
- `trustProxies(at: '*')` in `bootstrap/app.php` means "the proxy that called us, and no further" (framework 13.4.0,
  and again from 13.45.0; 13.20–13.44 trusted every address, so a visitor could name their own). Never widen it to
  every address; a second proxy in front of Laravel Cloud's would be named by its own networks.
- `feature/landing-phase-3c` carries unshipped non-landing work (37 source files of email deliverability
  and staff-capability changes; see `docs/landing-page-builder.md` §8). Do not let it ride a landing
  deploy: build deploy file lists from landing paths, never from `git log origin/main..HEAD`.

## Admin API rules

- Every staff endpoint is decided by `App\Support\AdminAccess\AccessMap` (middleware `admin.access`). A new route
  under `/v1/admin` needs a map key with its read rule, change rule and product, mirroring the menu's gate for its
  page; `tests/Feature/AdminAccess/AccessMapTest.php` and `AdminAccessWiringTest.php` fail otherwise.
- Organisations on modules reach only `account` and the products of the modules they bought — the Appointments plan
  `appointments`, Loyalty alone `loyalty`, Content alone `content`, CRM alone `crm` and `chat`
  (`AccessMap::productsFor`, `MODULE_PRODUCTS`; runbooks: `docs/appointments-workspace.md`, `docs/plan-modules.md`,
  `docs/crm-workspace.md`).
- A route parameter that names a model (`{inquiry}`, `{pipeline}`…) is resolved after `SaasAuthMiddleware` and
  `TenantMiddleware` (`bootstrap/app.php` priority list), so its lookup runs under the organisation's `TenantScope`;
  before 2026-11-01 every such admin route answered 404. `RouteBindingTenantTest` pins the order.
- An id a staff request names is validated with `OwnRows::rule('<table>')` (this organisation's rows; tiers and
  benefits add `->whereNull('deleted_at')`), never a bare `exists:<table>,id`, which takes another organisation's row;
  `tests/Feature/CrmWorkspace/OwnIdsTest.php` refuses a bare rule anywhere under `app/Http` (2026-11-08).

- A rule that accepts null (`nullable`) for a column the table requires fails the whole save with a 500 on PostgreSQL
  when a form empties the field (Nightwatch 2026-11-26: a lead's type; 2026-12-03: 135 of the scan's 315 rules, each
  in `docs/required-columns-probe-2026-12-03.md`). A field a person may leave empty, whose column has a default, is
  named in its model's `REQUIRED` (`App\Traits\KeepsRequiredColumns`: empty keeps the row's value, a new row gets the
  table's default) — a list per model on purpose, never every NOT NULL column, and never an identifier, a token, money
  or ownership. One that cannot be empty (a name, a text, a price, a property, a date) is refused by its rule instead:
  `filled` on an update, `required` on a create, never `nullable` — a 422 with a sentence.
  `scripts/required-columns-scan.py` now prints the checked set (306): a new line is a new candidate, confirmed by
  sending the null on PostgreSQL and replayed in `tests/Feature/Admin/EmptiedFormFieldsTest`;
  `tests/Feature/Models/KeepsRequiredColumnsTest` holds every list against the migrated schema.
- A query string somebody else wrote (a referrer, a landing address, a link on a card) is read with
  `App\Support\QueryString` (`parse`, `text`), never a bare `parse_str()` nor a `(string)` cast of one of its values:
  PHP warns about a deeply nested key only where `display_errors` is off — production — and every warning here is an
  exception (Nightwatch #37, 2026-12-03). `tests/Unit/Support/QueryStringTest` refuses a bare call under `app/`.
- A value handed to Blade's `@json` has no comma inside it: take it into a variable first, then `@json($value)` or
  `@json($value, $flags)`. Blade splits the argument at commas, so `@json(request('x', ''))` silently loses the HEX
  escaping (2026-12-04: a link with `<!--<script>` left the public widgets' script unrun) and an inline array no
  longer compiles (Nightwatch #17, #18). `tests/Feature/Security/WidgetQueryValueScriptTest` refuses one in any view.
  Flags given by hand for a value a visitor wrote keep `JSON_PARTIAL_OUTPUT_ON_ERROR`: without it bytes that are not
  UTF-8 write nothing, and the page's script does not parse.
- An insert that may lose a race to another request (a unique index decides) runs in its own `DB::transaction` — a
  savepoint — before the winner's row is read again (`TierNames::writing`, `MessengerDispatcher::insertOrWinner`,
  2026-12-04): on PostgreSQL a refused statement aborts the transaction around it and the re-read fails with
  SQLSTATE 25P02. SQLite never aborts, so only PostgreSQL shows it; stage the race with real processes
  (`docs/handoff/2026-12-04b-hexatech-handoff.md`). Answer every unique index the insert can meet, not only the one
  somebody caught, and pass on a violation the re-read does not explain.
- An id in the address is checked in one place (2026-12-04): `ValidateRecordIds`, in the `api` and `web` groups and
  sorted before route bindings (`bootstrap/app.php`), asks each route which pieces of its address reach an argument
  typed `int` or a model's numeric key (`App\Support\RouteIds\IdParameters`, by the framework's own placing) and
  answers 404 "Invalid record ID." for whatever `RecordId::fits` refuses — `undefined`, `7.5`, zero, twenty digits —
  before anything is looked up. Before, each was a 500 (a TypeError; from a binding, 22P02 on PostgreSQL only) and
  `7.5` acted on record 7. So: type an id `int` or bind its model and it is guarded; an untyped or `string` argument
  is its controller's own to check. A route outside both groups gets the guard by hand, or says why not, in
  `tests/Feature/Routing/RecordIdsInAddressTest`. Not `whereNumber` for this: it answers 405 where another verb
  shares the address, and twenty digits still pass. `ValidateCrmRecordId` stays on the contact routes and the lead
  update (`CrmUpdateRouteIdTest` lists them); it is the same check, named route by route.
- A class the container makes takes no optional constructor argument of a class the container has bound (2026-12-04,
  Nightwatch #43): the container fills it. `ImageGenerationService` had `?ClientContract $client = null` as a test's way
  in, got the OpenAI package's shared client with its 30 seconds, and never built its own (90 seconds on the queue): a
  picture that took longer failed. A test's stand-in goes in by a method (`withClient()`) or by an interface nothing
  binds, and a test makes the service through the container and reads what it was handed (`ImageFailureReportTest`).
- A provider's failure that is reported says its kind in the report's own sentence — the exception's class, the HTTP
  status, the provider's type and code — because an error report shows the outer exception and one log line, never the
  `previous` (#43 read "Image generation failed. Please try again." three times). No provider sentence in it (it
  changes with every request and would split one fault into many issues): that goes, shortened and cleaned of keys,
  addresses and what the person wrote, into one log line beside it. What the person did and can change (a description
  the provider's rules refuse) is answered in a sentence and not reported. For a picture all of it is
  `ContentPlanner\ImageFailure` (`docs/content-workspace.md`, "A picture that was not made says why").

## Accounts: invitations, sign-up and the billing mirror (owner 2026-12-02, `docs/handoff/2026-12-02-hexatech-handoff.md`)

- A teammate's invitation keeps ONE code for as long as it lasts (`EmailVerificationCode::invitationFor`): a resend
  sends the same link again and gives it its two days back, never a new code while one is live (five resends in seven
  minutes once left every email but the last with a dead link). An administrator's resend lifts the wrong-code lock
  (`AccountRecovery::forgive`). The mail is `TeamInvitationMail` (queued, three tries); `invite` and `resend` answer
  `email_sent`, and both Team screens say so (`pages/accountTeam.ts` `emailWentOut`).
- `/activate` is reached by two emails, told apart in `pages/activation.ts` (pure, tested): a six-digit code goes to
  `auth/claim`, billing's long token to `auth/activate`. Never send one to the other's endpoint. Every answer that signs
  a staff member in (`login`, `claim`, `activate`, `trial`) carries `workspaces` and stamps `staff.last_login_at`.
- `AuditLog`: writers name the person as `user_id`; the model turns it into the causer (there is no such column).
- Sign-up (`auth/trial`): an email is verified unless verification cannot be had (`mailIsDown()`: no real transport, or
  this application just failed to send that address its code) — never "no code was requested". The organisation's slug
  is `Organization::freeSlug`. What billing is told of the visitor is `SaasBilling::signupHeaders` (signed); billing's
  `reason: trial_guard` refusal is said to the person, never worked around with a local trial. A value the form allows
  must fit every column it is copied into on PostgreSQL (`scripts/test-pg.sh hexa_test tests/Feature/Auth`).
- A password set here (reset, accepted invitation) is this account's password: it is reported to billing
  (`SaasBilling::reportPassword`) and `login()` does not fall back to billing for such an account.
- The local copy of the subscription: every writer of it calls `SaasBilling::noteLateOrEnded` after its own `if ($sub)`.
  PAST_DUE has `Billing\PaymentGrace::DAYS` days from its first sight (never Stripe's period end, which has already
  moved on); the "trial ran out" flip is for trials only; a refusal from billing (403, 429, 5xx) is never read as
  "expired" — what was last mirrored stands. A teammate billing does not know gets the organisation's token through an
  owner it does know (`SaasBilling::getSaasToken`); who may pay is still the route's admin access rule.
- The billing application (`vkolotikov/hotel-tech-saas`, deploys from its `main`) answers `subscription_status`, a
  PAST_DUE plan, `reason` codes and `auth/service-set-password` since its release of the same day; this application
  must keep working against a billing that does not (every one of those is optional here).
- What a role in billing means here is `App\Services\Auth\BillingRole`, for every door (a session from billing,
  sign-in with a password billing confirmed, the activation link): OWNER is `super_admin`, ADMIN and MANAGER are
  `manager`, anything else `receptionist`, with one set of rights. It is set when somebody arrives; after that the
  Team page decides (owner 2026-12-04). A session from billing writes a missing staff row and raises billing's OWNER
  back to `super_admin`, nothing else: never reconcile a role from billing on a request again.
- Team (owner 2026-12-04): the last-owner guard counts active super-admins who have signed in (`last_login_at`) and
  whoever is asking, never one who was only invited. Switching a teammate off signs them out
  (`TeamController::endSessions`: their tokens and open invitation, in the same transaction); a new way to switch
  somebody off or remove them calls it too. A session that comes from billing is billing's to end. A member's welcome
  keeps one code as a teammate's invitation does (`MemberEnrolment::codeFor`), and a resend lifts the wrong-code lock.
  The billing-token breaker's two keys are each organisation's own (`SaasBilling::getSaasToken`).

## Full admin menu and dashboards (2026-11-09, `docs/dashboards.md`)

- The menu's decisions are `components/navMenu.ts` (pure, tested). An item that moves to another group keeps a `home`
  naming the group it came from: hidden groups, a staff member's allowed groups and the industry's hidden groups are
  asked about the `home`, never silently about the new group. The Workspaces launcher (`layout: 'apps'`) is a container
  only the organisation can hide whole. A page that offers the menu's ways in reads `useVisibleMenu()`, never a copy.
- Group accents live in `theme/navAccents.ts`; a new one gets its line in `GLASS_NAV_ACCENT_TEXT` and
  `LIGHT_NAV_ACCENT_TEXT`. Dashboard colours go through `theme/dashboardPalette.ts` (`ink()`, `fill()`), whose written-out
  `hx()` calls keep `hxColours.ts` registering them.
- Every figure on a dashboard is the server's (`dashboard/trends`, `dashboard/kpis`…); the venue's clock, place, weather
  and currency are `App\Services\Dashboard\VenuePulse` only, reached by each interface at its own `…/pulse` (a workspace
  calls only its own area). Times are the venue's zone, never the browser's; a dashboard never fails because the weather
  is unknown. The dashboard stays free of chart libraries (it is the first page after sign-in): its charts are
  `pages/dashboard/charts.tsx`, and every motion stops for reduced motion.

## Landing-page code rules

- One source of truth: the server serves the section catalogue; the editor derives from it. No mirrored
  lists in TypeScript. New leaf = catalogue entry + label in all five locales.
- Blade: `{{ }}` only. No inline styles or scripts (CSP). Kit stylesheets ship verbatim; only our appended
  block after the author's CSS may change, and the per-template test proves it.
- Images have one writer (the media endpoints). Local dev never writes to the production bucket:
  `MEDIA_DISK=public`, `DO_SPACES_*` commented out.
- Booking is gated on capability (`PageContent::bookingMode()`), not on industry.
- Verify page work with your eyes first (real browser screenshot at 1440 against the author's original),
  tests second.

## Member-portal code rules

- `frontend/src/portal/` uses only `p-*` tokens and member endpoints; every string is `t('portal.…')` in all five
  locales; new API lives under `member/portal/*` and the mobile app's member endpoints keep their shapes. Read
  `docs/member-portal.md` before touching it.
- Prices are computed server-side at quote, payment-intent and confirm; the client never sends a total. Coupons
  are explicit (never applied without the member choosing them); automatic tier benefits are scoped by
  `applies_to`.
- A payment intent pays for exactly one booking of one slot; a hold is released on every failed confirm but
  never when a booking already carries the intent.
- Booking-flow decisions (which sentence, which step to bounce back to, whether to clear the coupon or the
  slot) live in pure functions — `frontend/src/portal/pages/book/steps.ts`, `payOutcome.ts` — because the
  frontend tests render to a string and cannot run effects or handlers.
- Error sentences come from `bookErrorKey()` / `bookErrorFallback()` in `frontend/src/portal/lib/portalApi.ts`;
  never keep a second, local copy of them.

### Member portal — stays and cancellation (phase 3)

- Booking journey review (owner 2026-11-13, `docs/booking-journey.md`) authorises the public widget's checkout,
  accessibility and payment-recovery improvements. New public holds save contact details before payment and carry
  `widget_checkout_version = 2`; their webhook recovery uses the one booking writer. Never infer success from bank
  return parameters, create another intent while the earlier outcome is unknown, or accept client totals. Forrest's
  promo activation is scoped to its verified public booking identifier; dates and published campaigns remain explicit.
- Stay promotions (owner 2026-11-13, `docs/booking-promotions.md`): the main portal's public widget and member stays
  accept an explicit promo code behind the per-organisation `booking_promotions_enabled` switch (off by default).
  Campaigns discount accommodation only; extras stay at full price. Booking windows and occupied-night restrictions
  are separate. Preserve the accepted campaign snapshot and allocations through Stripe and the one booking writer;
  never re-evaluate an accepted campaign during its hold. Venues with the switch off and old member holds retain
  their previous pricing rules. Read the runbook before changing this pricing path.
- **The public booking widget must not change** (owner's ruling, 2026-09-29): `/api/v1/booking/*` and
  `/api/v1/services/*` keep their requests, responses, stored columns, prices, Smoobu payload and emails
  for a booking without a member. The tests named "widget" in `tests/Feature/Booking/BookingEngineConfirmTest.php`
  pin this; a change that needs one of them edited is a change to the widget, not to be made without asking.
- A stay has one writer, `BookingEngineService::confirm()`. The portal reaches it through `PortalStayHooks`
  (`StayConfirmHooks`); it never writes a mirror itself. Three separate things keep the public widget away
  from a member-priced hold — do not conflate them, and do not "fix" one by copying another: `confirm()`
  refuses a hold whose payload names a member when no hooks are passed, which protects the public
  `/booking/confirm`; the public `/booking/payment-intent` has its own check on
  `$hold->payload_json['member_id']` and answers as an unknown hold; the `payment_intent.succeeded` webhook's
  orphan recovery never calls `confirm()` at all — it writes a `booking_mirror` row itself and finds the hold
  by metadata key `hold_token`, which a portal intent's metadata never carries (only `portal_hold_token`), so
  it simply never sees a portal payment. Never add `hold_token` to a portal intent's metadata.
- One lock helper, `App\Support\AdvisoryLock`, for every string-keyed advisory lock (`AdvisoryLockOnlyTest`
  pins it structurally). Order: room/slot advisory lock → `pi:`. A BOOKING row (`booking_mirror`,
  `service_bookings`, `booking_holds`) is never locked (`lockForUpdate`) while `pi:` is held — it is always
  locked first: stay confirm takes `room:{org}:{unit}`, then the hold row, then `pi:`; service confirm takes
  the slot lock (`svc:{service}` / `svcm:{master}`), then `pi:`; `MemberCancellation` takes the booking row,
  then `pi:`; the capture cron's main sweep takes the booking row(s) of the intent (id order), then `pi:` —
  its stale-authorisation path takes no lock at all, relying on conditional writes instead;
  `PortalPaymentIntentGuard` (`release()`, `check()`, `releaseOrphan()`) takes only `pi:` and only reads
  booking rows, never locks one. This is not a rule that `pi:` is the last lock taken of any kind: rows of
  OTHER tables may be locked after it, inside the same transaction — a coupon row (`CouponResolver`,
  consumed in the confirm's hook) and, in `cancelService()`/`cancelStay()`, the points/member rows
  (`LoyaltyService::reverseTransaction()`) are both locked after `pi:`. The rule for a coder: never take a
  booking-row lock while `pi:` is already held.
- Money rules: one PaymentIntent pays for exactly one booking; a cancellation returns the money first and
  cancels the booking second — a payment that cannot be returned leaves the booking standing (502
  `refund_failed`), never a booking cancelled with the money still out. PORTAL code must never cancel a
  PaymentIntent a booking already carries, or one whose metadata names another member or organisation: a
  failed portal confirm, `PortalPaymentIntentGuard` and the orphan sweeper all check `carried()`/ownership
  before touching an intent. (The capture job and `MemberCancellation` cancel a carried intent by design,
  for a booking that is being cancelled; the public stay rescue follows the rule in the next bullet.)
- The public stay confirm's failure rescue (`BookingPublicController::rescuePaymentIntentOnConfirmFailure()`)
  acts only on a payment whose metadata carries this request's own `hold_token` and that no booking carries;
  everything else it refuses and audits (`booking.confirm.pi_rescue_refused`). Never widen it. Every payment
  this application creates must carry a mark that says whose it is — `hold_token` for the public stay
  widget, `kind` for the others (`portal_…`, `service_booking`) — so that no failure path can mistake one
  payment for another. The rest of the public booking flow stays as it is. Details:
  `docs/member-portal.md` "The public confirm's payment rescue".
- One payment pays for one service booking, and the database says so last: the partial unique index
  `service_bookings_org_pi_unique` is the last line of defence, the application checks first
  (`PortalPaymentIntentGuard::assertUnused()` in the portal, the pre-check before the insert in the public
  services confirm). Answer a unique violation by the rule that was broken (the violated columns, or a
  re-read for the payment), never by "any unique violation".
- Every artisan command written in documentation starts with `php artisan` and uses a placeholder that
  cannot be mistaken for a value (`--org=<organisation id>`, never `--org=N`); an operator types it as written.
- The portal decides nothing about money on the client: `can_cancel`, `cancel_deadline`, `paid_online`, every
  total and every cancellation outcome are the server's, read from the booking DTO
  (`App\Services\Portal\MemberBookingQuery`) or the cancel response, never computed in the frontend.
- Portal frontend rules apply to the stay and cancellation UI too: only `p-*` classes and the portal `ui/*`
  primitives, every string translated in all five `portal.<lang>.json` files.
- Never convert a stored appointment time (it is the venue's wall clock, not UTC, however its `+00:00`
  suffix reads). Portal code that turns one into an instant or takes one from the client goes through
  `App\Services\Portal\AppointmentClock`, never a bare `Carbon`/`DateTime` parse. The shared scheduler,
  the public widget and the admin SPA stay exactly as they are — untouched by this rule.
- The venue's time zone comes from `PortalBootstrap::timezone()` only; never read `organizations.timezone`
  or `hotel_timezone` directly in portal code.
- Release 4: the public services confirm accepts only this booking's own payment (`assertPaysThisBooking()`: kind,
  organisation, service, start, amount, the venue's Stripe currency) — owner-approved widget change R4-2, as is extras
  pricing by type in `BookingEngineService::extraUnits()` (R4-3); nothing else in the widget changed. Release 5 (R5-6, owner 2026-10-23): a failed
  widget booking records the hold in its submission row and leaves staff an enquiry; failures found under the lock are
  written after the rollback (`logComboFailures()`), and a used hold or a member's hold leaves no enquiry. A widget stay
  becomes a member's only at award time, through `BookingPointsService::certainMemberForStay()` (one member, linked
  guest, same email, active, verified address). Never write one PaymentIntent on several `booking_mirror` rows: the
  partial unique index `booking_mirror_org_pi_unique` refuses it on PostgreSQL. Release 5: a combination's lead room
  carries the intent and the other rooms are reached through `booking_group_id` — every path that finds rows by an
  intent goes through `App\Services\Booking\GroupPayment` (`rows()`, `payer()`, `allocateRefund()`), never a bare
  `where('stripe_payment_intent_id', …)->first()` that would leave the other rooms behind. A portal payment-intent never calls Stripe under a room or slot lock the
  confirms take: a stay's takes its hold row then `pi:`, an appointment's a member-scoped `psi:` key then `pi:`; an
  earlier intent is reused or released only through `PortalPaymentIntentGuard::reuseOrRelease()`, and nothing new is
  made beside one whose fate is unknown. State shared across requests lives in `SharedCache` (production's default
  cache is each container's own files). The pay-at-venue grant is offered only when Stripe is unreachable
  (`PayAtVenueFallback::isStripeUnreachable()`) and pays for one booking; the return endpoint
  (`member/portal/payments/{pi}`) only reads.
- Release 6 (`docs/superpowers/specs/2026-10-23-loyalty-release-6-design.md`, "all remaining improvements", owner
  2026-10-23): a stay's refunds are written only under the payment's refund lock (`refund:{payer}`, in `SharedCache`) —
  `applyRefund()` around its Stripe call and stamp, `recordStripeRefund()` for the `charge.refunded` webhook, which
  records only Stripe's cumulative `amount_refunded` beyond what the rooms hold; no time window. Stripe's figure counts
  refunds only, so what a lost dispute took is kept apart in `dispute_lost_amount` and left out of every such compare
  (`recordLostDispute()`, one transaction for all rooms; the booking itself is staff's). A refund Stripe hands back
  (`StripeService::wasReplayed()`, or an id already recorded) records nothing new beyond Stripe's own total; a refund
  that times out is `RefundOutcomeUnknown`, never "failed". Every Stripe call made under a lock goes through
  `StripeService::underLock()` (5 s / 15 s). The widget's stay confirm takes every room's lock (ascending), then the
  hold row, and re-reads its payment there before Smoobu; a payment it cannot check leaves staff the enquiry and
  runs the rescue. The rescue alerts staff only for a payment Stripe could read in the venue's account. Currency is
  the venue's, never a literal EUR; zero-decimal amounts go through `toSmallestUnit()`/`fromSmallestUnit()`.
- Runbook: `docs/member-portal.md` (`## Stays (phase 3)`, `## Cancellation (phase 3)`,
  `## The public confirm's payment rescue`, `## After a deploy`, `## When money looks wrong`,
  `## Known limits`) — read it before touching stays, cancellation or the public confirm's failure handling.

## Loyalty-workspace code rules

- `frontend/src/loyalty/` uses only `a-*` and `l-*` classes and only `/v1/admin/loyalty/…` (every call names
  `brand_id=all`); every string is `t('loyalty.…')` in all five locales. Read `docs/loyalty-workspace.md` first.
- Who may do what is `App\Services\Loyalty\LoyaltyAccess` on the server (the full admin's own flags; reversing a line
  is a manager's). Points are written only by `LoyaltyService`; a redemption's fulfil and cancel only by
  `App\Services\Loyalty\RedemptionActions`, which the full admin's `RewardAdminController` calls too.
- Every id a request names must be this organisation's; option lists come from the server (`LoyaltyForms`), never a
  copy in TypeScript. New SQL runs on PostgreSQL and the tests' SQLite (no `ILIKE`, no `FILTER`).
- The full admin's loyalty screens stay as they are (owner, 2026-10-21); the shared frame pieces in
  `frontend/src/workspace/` serve Content and Loyalty both, so a change there is checked against both.
- Release 2 (`docs/superpowers/specs/2026-10-21-loyalty-release-2-design.md`): a member is added, edited, given a tier,
  switched off or deleted only through `App\Services\Loyalty\Members\*`, which the full admin's controllers call too.
  A new table with a member column goes into `MemberMergeService::MEMBER_COLUMNS` (or `KEPT_COLUMNS`, with the reason);
  `MemberMergeServiceTest` scans the migrations and fails otherwise.
- A campaign starts only through `Campaigns\CampaignStart` (one conditional update, the confirmed count, the counted
  members) and sends only through the shared `SendEmailCampaignChunk`; a segment rule is checked by
  `Campaigns\SegmentRules` (never "everyone" by accident); a body is blocks rendered and escaped on the server.
- Wallet settings have one writer, `WalletSettings`; a certificate, key or password is never answered, logged or
  audited. A picture's old file is deleted only when it is this organisation's own (`Loyalty\App\OwnMedia`); the
  frontend shows stored pictures through `mediaUrl()`.
- Release 3 (`docs/superpowers/specs/2026-10-22-loyalty-release-3-design.md`): nothing that must survive a deploy goes on
  the local disk (Laravel Cloud keeps neither it between deploys nor one disk across replicas) — wallet files and an
  import's file live in the database. A `push_notifications` row is written only by `NotificationService::keep()` and
  means "kept for the member's inbox". Email campaigns and push messages record each member in their deliveries table
  before sending (at most once); tags are filled only by `App\Services\Email\CampaignTags`, escaped in the body.
  A zone name read from settings goes through `App\Support\TimeZones` (via `PortalBootstrap::namedZone()`).
- Release 4 (`docs/superpowers/specs/2026-10-22-loyalty-release-4-design.md`): an SMS goes only through the venue's own
  Twilio rows (`App\Services\Sms\TwilioSms`, never the platform's `TWILIO_*` values), only to a member with
  `sms_consent`, recorded in `sms_campaign_deliveries` before the send; the Auth Token is never answered, logged or
  audited. A scheduled email, push or SMS starts only through its own start service's conditional update
  (`php artisan loyalty:send-scheduled`). Boost times are the venue's wall clock on both sides (`LoyaltyForms::instant`),
  and every boost save stamps `times_venue_at`. Test fixtures never look like real credentials (GitHub push protection
  refuses an `AC` + 32-hex Twilio SID). SQLite test schemas lack production's unique and partial indexes: a new write
  to a table with one gets a test that creates that index, or a check on PostgreSQL.
- Release 5 (`docs/superpowers/specs/2026-10-23-loyalty-release-5-design.md`): a scanned or typed code is read only by
  `App\Services\Loyalty\Cards\CodeReader` through `CardLookup` (the full admin's `scan/qr` too); an NFC card is linked
  or switched off only by `App\Services\Loyalty\Cards\NfcCards` (`nfc_cards.uid` is unique across all organisations).
  Release 6: enrolment, the full admin's NFC and scan endpoints link cards through `NfcCards` too; a card never
  replaces a member's QR token. Campaigns and offers created with no brand are every brand's (owner 2026-10-25):
  their models declare `EVERY_BRAND_WHEN_EMPTY`, so `BelongsToBrand` fills in no default and `BrandScope` shows them
  in every brand's view; every other brand-scoped model keeps the default-brand fill-in.
- Release 7 (`docs/superpowers/specs/2026-10-25-loyalty-release-7-design.md`, owner 2026-10-25): a venue's loyalty
  options are read and written only through `App\Services\Loyalty\Programme\ProgrammeOptions` (its keys and defaults;
  a new reader of an option key reads it there). A visit's effects — stamp, cashback, referral, tier counters — run
  only through `Loyalty\Visits\VisitRecorder`, each in its own transaction and idempotent by the visit's reference
  (a desk request's is its `scan_events` row); a booking's visit counts only from the venue day the option was
  switched on (`ProgrammeOptions::countsVisitOn()`), and a full refund takes it back with points on or off. Stamps are
  written only by `Loyalty\Stamps\StampCards`, credit only by `Loyalty\Credit\CreditLedger`: every credit line under
  the member row lock, in integer cents, its `balance_after` equal to `credit_balance` after every write, never below
  zero, spent at the desk only (online payments and the public widget never touch credit). A free reward is issued
  only by `RedemptionActions::issueFree()`.
- Release 8 (`docs/superpowers/specs/2026-10-25-loyalty-release-8-design.md`, owner 2026-10-25, every industry): who
  gets in at a place or an event is decided only by `Loyalty\Access\AccessDecision` (reads only; erased, off,
  expired, place off, tier, then the event's window, room and sign-up — the order is the spec's); places are written
  only by `Access\AccessPlaces`, a membership's end date only by `Members\MembershipValidity` (a plain `Y-m-d`, never
  through the model's date cast), events only by `Events\*` (`EventCheckIn` takes the member row lock, then the event
  row lock). A scan never stores the raw code. Event times are the venue's wall clock, stored as written, never
  converted. Tiers are judged by the programme's `tier_progress_by` (points, visits — one per member per venue day —
  or spend), never by the member column `tier_qualification_model`; progress comes from
  `LoyaltyService::tierProgress()`.
- Ways to earn (owner 2026-10-26, `docs/loyalty-workspace.md` "Ways to earn, tabs and checks"): what the page warns
  about is decided only by `Loyalty\Programme\ProgrammeAdvice` (reads only; a new check is a code there with its words
  in all five bundles), never computed in the workspace, and so is each check's one-press `fix` (options the server
  has; saved as sent, it clears its own check); the earn rate is its own card (`earn_rate`) because
  `points_per_currency` serves bookings and the desk alike. Owner 2026-11-17: `spend_points_enabled` (default true)
  switches spending points off without losing the saved rate or stopping visits, stamps, credit or bonuses. Tier
  progression remains a programme rule, shown without a disabled earning checkbox. A template's indexed stamp reward
  is resolved only by ProgrammeSetup on Apply; existing members, tiers and catalogue rows stay in place. No `#…` link in the workspace (`<base href="/">` sends it
  to the site root); jump within a page with a button that scrolls.
- Release 10 (owner 2026-10-26, from the owner's Figma; `docs/loyalty-workspace.md` "Release 10, the frame"): a page's
  sections are `loyalty/ui/SectionCards` (filters stay pills), an empty list is a `GetStarted` panel holding the one
  action (hide the header's add button while it shows), figures are `FigureTiles`; colour only through the families
  (`data-hue`, `.l-hue-*`, each tone with its `--l-hue-*-bg` fill — a new family gets both and a line in
  `loyaltyContrast.test.ts`). Loyalty's palette is `LOYALTY_SURFACES` (the drafts' navy); Content keeps `NAVY_SURFACES`.
  Spanish strings address staff as usted. What a programme still lacks is the server's: the setup steps are
  `Loyalty\Setup\SetupProgress` (`GET start`), Program's checks `Loyalty\Programme\TierAdvice` (reads only, like
  ProgrammeAdvice); the workspace only places and words them.
- Release 11 (owner 2026-10-26, rename and delete; `docs/loyalty-workspace.md` "Release 11"): tiers and benefits are
  soft-deleted (`deleted_at`), only by `Loyalty\Programme\TierRemoval` / `BenefitRemoval`, each previewed first
  (`GET …/removal`); a tier's members move only through `Members\TierHolders`; history reads a deleted one
  `withTrashed()`. Never empty a tier list that means "every tier" when empty (boosts, offers: switch it off) nor a
  segment's tier rule (leave it, refused at send). An unscoped tier or benefit query drops only `TenantScope`
  (`withoutGlobalScope(TenantScope::class)`), never `withoutGlobalScopes()`, unless it means to see deleted rows; a form
  naming one adds `->whereNull('deleted_at')` to its exists rule. A test schema creating `loyalty_tiers` or
  `benefit_definitions` gives them `softDeletes()`.
- Release 9 (owner 2026-10-25, review and redesign; `docs/loyalty-workspace.md` "Release 9"): a tier move's direction is
  `LoyaltyService::compareOnLadder()` (the measure's floors, then points floors, then `sort_order`; level is no move);
  soft landing steps down the measure's own ladder; a move never writes `tier_effective_until` (it is the grace clock,
  started by the first dip, stopped by qualifying again); progress never names an invitation-only tier and every points
  summary goes through `tierProgress()`; the active tiers are read per request (`LoyaltyTier::cachedActiveForCurrentOrg`),
  never from the cache; `php artisan loyalty:assess-tiers` (nightly) re-assesses grace ended, "keep until" ended and,
  on a windowed programme, every tier — only through `assessTier()`. At an event the membership is judged on the day
  it begins (door and sign-up alike). A deleted
  member's standing sign-ups are released by `EventSignUp::releaseAll()`. A scan that got no answer is sent again with
  its own key (`scanMath.keyFor`), never a fresh one. Every fact once per screen; a verdict names the member once.
- Security review (owner 2026-11-04, `docs/loyalty-workspace.md` "Security review before the public launch"): a
  membership's account is its organisation's own member account (`Loyalty\Members\OwnAccount`) — a guest is linked
  only to one (`users` has no tenant scope; never look an account up by email alone), and every writer of a member's
  account (details, erasure, merge) refuses or detaches another's; `php artisan loyalty:foreign-accounts` lists old
  links, `--detach` repairs them (a migration of 2026-11-05 did it once on deploy, audited `member.account_detached`).
  An AI tool that writes asks the person's own rights (`LoyaltyAccess` for points, a manager for settings) and never
  answers a secret setting (`SettingRegistry::SECRET_KEYS`). A member endpoint never
  matches on a member id that may be null; a switched-off member's own spend and earn requests are refused
  (`MemberStatus::assertActive()`).
- Nightwatch round (owner 2026-12-03, `docs/handoff/2026-12-03g-hexatech-handoff.md`): the member route group has no
  member-only middleware, so an endpoint that needs a membership takes it from
  `Member\Concerns\RequiresMembership::membershipOf()` — a 404 in a sentence, before anything is written — never
  `$request->user()->loyaltyMember` read and then used. A tier's name is refused by `Loyalty\Programme\TierNames` in
  both admins (the write through `TierNames::writing`), and every apply of a preset runs under the set-up's advisory
  lock (`LoyaltyPresetService::lockKey()`): a new caller of `LoyaltyPresetService::apply` needs nothing more.
- Testing against PostgreSQL (the SQLite schemas miss NOT NULL columns and indexes production has): build a database
  from every migration, then run a test file with `DB_CONNECTION=pgsql DB_DATABASE=<that database>` (and its host and
  credentials) in the environment — phpunit.xml's `<env>` entries are not forced, and the schema traits skip tables
  that exist. Release 5 found two live bugs this way (member erasure and self-deletion wrote NULL into
  `loyalty_members.qr_code_token`). `scripts/test-pg.sh <test database> [paths…]` runs the suites there (release 6);
  the few tests that still fail on PostgreSQL on purpose are listed in `docs/loyalty-workspace.md` — a new failure
  there is new. New test data gives production's NOT NULL columns and never a state the real schema refuses.
  A test that commits (two real connections) takes every row out itself — the old tables have no cascading key to
  the organisation — and ends with the leftover check of `RewardCancellationConcurrencyTest` (2026-12-03: rows it
  left failed 16 Booking tests on a reused database; a clean one is `CREATE DATABASE … TEMPLATE` of a fresh build).

## Modules: workspaces sold on their own

- HexaTech Loyalty and Content each in three packages (Lite, Standard at 85 €, Pro), 15 % less a month paid yearly
  (owner 2026-11-02), HexaTech Appointments the same way since 2026-11-04 (49/85/149 €, its own sign-up page,
  packages by `max_booking_staff`), HexaTech CRM since 2026-11-07 (49/85/149 €, `/crm/register`, packages by team
  and the AI allowance) and HexaTech Time Planner since 2026-11-09 (49/85/149 €, `/time/register`, packages by team and
  the AI allowance, every one with `time_management`; Enterprise keeps it as before); billing sells each product alone
  and every pair, never three (runbook `docs/plan-modules.md`). HexaTech CRM's billing product is `crm_chat`, never the full suite's `crm` or `chat`:
  `fromProducts` reads a list of module products only as an organisation on modules, so naming those would turn
  Starter and Growth into module customers; the Time Planner's is `time_planner`. Two products' AI allowances add up
  (`ai_monthly_cost_cents`). Every
  product's trial starts on Standard, monthly. What an organisation bought is `Organization::planModules()` only
  (null = full customer), each module's package `planTiers()`; "is this area off" is `holdsModule()` /
  `lacksModule()`, never a new reading of products or the plan slug. Module knowledge (products, packages, slugs,
  fallback prices and features) lives in `App\Support\PlanModules`, and the billing migrations
  `2026_11_02_130000_add_module_packages`, `2026_11_04_120000_add_appointments_packages`,
  `2026_11_07_120000_add_crm_packages` and `2026_11_09_120000_add_time_planner_packages` mirror it: a change to one is a
  change to both.
- Prices are billing's: the SPA shows only what `GET /v1/modules` or `GET /v1/auth/modules` answer, never a price of
  its own. A plan changes only through `PlanModulesController` (add, package, remove; billing `change-plan`), never by
  sending an amount, and a card-paid subscription moves only to a plan with its own Stripe price for its interval.
- A page an organisation on modules needs outside its workspaces lives under `/account/*` (outside the workspaces and
  the subscription check): Plan & products (`auth/modules`) and Team (the full admin's `admin/team`), both AccessMap
  product `account`. A package change never leaves an organisation holding more members or active staff than the new
  package allows (`over_limit`).
- From trial to subscription (owner 2026-12-04, "easy, logical to get trial and make a subscription … make packages
  visible"; `docs/plan-modules.md` "From trial to subscription"): the packages are one component wherever they are
  shown (`pages/PackageCards.tsx`, rules in `pages/productPackages.ts`), and a card's price is the server's — the
  catalogue's row, or a product's `tiers` of `GET /v1/auth/modules`; a plan's total is its `choices` row. Paying names
  packages and a period (`modules/activate {interval, packages}`), never an amount, and a trial whose card is saved
  is not paid for twice (`card_on_file`: `PlanModulesController::cardOnFile()`, kept by `Billing\TrialCard`). What a
  workspace says about an open trial is the sign-in answer's `workspaces.<name>.trial_end`
  (`Organization::openTrialEnd()`), drawn only through `useTrialNotice()`: by the shared frame and by Loyalty's own
  (`loyalty/overview/OverviewShell`). A workspace with a frame of its own draws it too — check each of the five in a
  browser, not the shared frame alone — and says about a plan that is not active where it is started again (Plan &
  products), never "no access" nor "contact HexaTech". `/billing` of an organisation on modules is Plan & products;
  `/tools` lists the five from the catalogue alone. A word used on `/account/*` or a public page comes from
  `common.json`: the workspaces' bundle is not loaded outside a workspace.

## CRM-workspace code rules

- HexaTech CRM (`frontend/src/crm/`, owner 2026-11-07: the AI chat widget and the CRM in one workspace, sold as the
  `crm` module). Read `docs/crm-workspace.md` first. It uses only `a-*` classes and the `crm-*` classes of
  `crm/theme/crm.css`; every string is `t('crm.…')` in all five locales, one bundle per area
  (`crm/i18n/<area>.<lang>.json`, registered under `crm.<area>` by the glob in `crm/i18n/index.ts`).
- Every call goes through `crm/lib/api.ts` (`get`, `send`, `crmApi`), only to the areas its `AREAS` lists, always with
  a `brand_id` — the brand chosen in the header's switcher, or `all` (`crm/lib/brand.ts`; what each brand shows is the
  server's `BrandMiddleware`, the brands offered `Crm\CrmBrands`); `crm/tokens.test.ts` refuses a raw `/v1/` path and
  any other area. The workspace's own reads are
  `admin/crm/*` (`App\Http\Controllers\Api\V1\Admin\Crm\*`, `App\Services\Crm\*`, behind `workspace:crm`);
  everything else is the full admin's own chat and CRM endpoints under their AccessMap rules — a new rule goes into
  the shared controller or service, never into a copy in the workspace. Rights for hiding controls come from the
  bootstrap's `staff.can` (`CrmAccess`), which only mirrors those rules.
- The AI never sends anything: a drafted reply (`ReplyDrafter`) goes into the box for a person; its spend is recorded
  (`crm_draft`), the month's allowance stops it before the provider is asked, and a provider failure is said in our
  words. Teaching the assistant writes only through the inbox's feedback endpoint (`apply_to_training`); a knowledge
  item's question is at most `KnowledgeItem::QUESTION_LENGTH` (the column's, and the knowledge base's forms'): a
  writer that takes one from a longer text cuts it. A channel's `handleIncoming` answers NULL for a duplicate
  delivery, never the other delivery's row — the webhook has the assistant answer whatever it is handed.
- Chat and task times are instants, shown in the venue's zone (`boot.venue.timezone`); a lead's `next_task_due` is a
  calendar day (`dayLabel`), never `new Date('YYYY-MM-DD')`. Today's figures use the full admin's definitions
  (`CrmToday`'s docblock); the workspace never computes a figure of its own.
- Decisions (filters, which actions a status allows, payloads, validation) live in pure functions with tests, because
  the frontend tests render to a string.
- Round 2 (owner 2026-11-07, "modernise … structured sections … dark theme as a default"): Dark is where a device that
  never chose starts (`crm/lib/look.ts` passes `start` to the shared look engine; the other workspaces still start
  Light); the palette is `CRM_SURFACES`, pinned by `crm/theme/crmContrast.test.ts` (a new colour gets its pair there).
  The side panel is in groups (`crm/shell/nav.ts`: Conversations, Sales, Reports, Set up; the shared frame's
  `WorkspaceNavItem.section`). A page's main sections are `crm/ui/SectionNav` (kept in `?tab=`), a list's controls a
  `Toolbar` with `FilterChip`s, content in `Card`s with a description; `Tabs` pills only filter inside a list.
- Round 3 (owner 2026-11-08, "add ai capture in leads and deals for any staff member"): the AI capture
  (`crm-ai/capture-*`) is behind `ai.capture` (`RequireAiCapture`: the CRM workspace on, or `admin_ai`), not
  `feature:admin_ai`, which keeps the rest of `crm-ai/*`; the bootstrap's `features.ai_capture` is that middleware's
  answer. A deal is added through the lead form's deal mode (the lead, then the server's own `inquiries/{id}/won`), and
  every close as won — one or bulk — goes through `InquiryController::closeAsWon()`. The widget's cached config
  (`widget:config:<key>`) lives in `SharedCache`.
- Round 4 (owner 2026-11-09): one task form for the CRM and the full admin's drawer — its rules in `src/lib/taskForm.ts`
  (pure, tested), each screen in its own palette and bundle. A task's priority, length and repeat are its own fields
  (`priority`, `duration_minutes`, `recurring_rule`), never `custom_data`, which keeps only the organisation's custom
  fields; the next task of a repeating one is made only by `TaskController::nextOccurrence()` on completion.
- Round 5 (owner 2026-11-12, "minimize copy, more icons … opening tabs, slides or popups … all features of the main
  platform"; `docs/crm-workspace.md` "Round 5"): a lead, a contact or a company opens in its panel over the page through
  `useRecords()` (`?lead=`, `?contact=`, `?company=`, `?rtab=`; rules in `crm/lib/records.ts`), never by leaving the list,
  and a record's page draws the same `ui/RecordPanel` frame; something new opens through `?create=` (`CreateHost`, the
  header's New, N), never a page's own form state. A list registers its ids with `useRecordList`. A page's sentence is
  `Page`'s `line` and a card's `description` (both (i) tooltips), never a visible paragraph; icon-only actions are
  `IconButton`/menus with a `title`. Lead-intake tokens carry only `crm:lead-intake` and Sanctum accepts them only on
  `POST integrations/leads` (`CrmIntakeTokensServiceProvider`, registered in `bootstrap/providers.php` —
  `AppServiceProvider` is not loaded); the sales reports are one service, `Crm\SalesReports`, for both admins; a
  company's booking revenue is shown only to an organisation that may reach bookings. Alerts (`crm/alerts`) are mounted
  once in the shell.
- Customer email drafts (owner 2026-12-01, "more broad than what we needed"; `docs/crm-workspace.md` "How an email is
  planned and written"): what the email writer is handed is `Crm\EmailDraftBrief` (one `conversation.timeline` with its
  `state`, `writing_style` apart from `our_business`), what it is told `Crm\EmailDraftPrompt`; the plan fields (`intent`,
  `unanswered`, `next_step`) stay before `subject` and `body` in the schema. A new source of style goes into
  `writing_style`, a new fact about the thread into the timeline or its state, never a new top-level list. The server's
  checks (`EmailPriceCheck`, `LeadQuote`) read the context as collected: keep the keys they read where they are. The
  search phrases of `Crm\EmailSearchPlanner` are search terms only, never sent to the writer, and every failure there
  means the local search alone.
- The audit of 2026-12-01 (`docs/crm-workspace.md` "The live audit of 1 December"; its cases are
  `EmailAuditRegressionTest`): money has one place, `Crm\EmailPricing` — the enquiry's one currency with its reason,
  what we already quoted, the lead's recorded value as bookkeeping. Never hand the writer the lead's or the
  organisation's currency, a candidate that lost, or a CRM value as a price; a new source of a price goes into
  `EmailPricing::settle` and `EmailPriceCheck` together. The message to answer is `CustomerCorrespondence::toAnswer`
  (their latest unanswered), never the sync's mark alone. A sentence that changes payment or agreed terms passes
  `Crm\EmailTermsGuard`. A document is current or `reference_only` (background: never the source of a price or a
  promise, in the CRM and in the chat); Word files are read by `App\Support\DocxText`. A fix to what a draft says starts
  with what the writer was handed: change the instructions only together with the context or the check they rest on.
- What the writer is taught (owner 2026-12-02, "learn from our revised emails"; `docs/crm-workspace.md` "What the writer
  is taught"): a manager's comment on a draft is kept as a rule only when they asked (`learn`, the tick under the
  comment), restated by the writer in the same call (`EmailDraftPrompt::lesson()`) and written only by
  `Crm\EmailLessons` (`crm_email_lessons`, 40 a brand). A lesson says how to write, never what to charge or promise:
  `EmailLessons::refusal()` refuses money, terms and contact details, and no check reads a lesson as support. A new
  source of learning (an approved edit, an inbox reply) goes through `EmailLessons::learn()` and its refusals; lessons
  reach the writer only as `writing_style.lessons_from_corrections`. Whether a follow-up is due is
  `conversation.state.follow_up` (arithmetic in `EmailDraftBrief::state()`), never the writer's reading of the dates;
  the terms guard reads every draft and every sentence, whatever the writer reported about itself.
- The second round of the audit (2026-12-02, `docs/crm-workspace.md`; cases `EmailReviewFixesTest`): what we quoted in
  the thread being answered settles the currency before any other thread (`same_thread` from
  `CrmMail::assistantHistory()`, which reads our own messages in that thread first); a figure of ours elsewhere in
  another currency is `pricing.quoted_elsewhere`, for a staff note and never for the writer. A message is ours, the
  customer's or `other` by `CrmMail::direction()`, and only a message of ours answers theirs. EUR on a lead beside no
  money is weak evidence (after the customer's country, before the house currency), never none. An answer is the
  resellers' by its title, not by a keyword. In the search the customer's own words set the bar; an alias only adds.
- Attachments and the brand's facts (owner 2026-12-02, `docs/crm-workspace.md` "The owner's facts, and a file the
  assistant cannot see"): the mail bridge hands over no attachment and no word of one, so `Crm\EmailAttachmentHints`
  reads the customer's own words; the writer gets `conversation.state.unseen_attachment` and staff the note
  `check_attachment` — never treat a hint as knowledge of the file. Reading files starts in the bridge. The server's
  notes are placed only by `LeadAssistantWriter::noted()` (a removed sentence or a price first, then the server's
  others, then the writer's). What FDS charges, promises and pays (VAT, import charges, bespoke at the listed price,
  payment in advance) is the brand's saved answers and profile: change it there, never in a prompt.
- The market an enquiry belongs to (2026-12-05, `docs/crm-workspace.md`): the currencies we price in are the brand's
  whole price list (`pricing.listed_currencies`), never what one search returned; the brand's own site an enquiry came
  through names its market (`EmailPricing::siteCountry()`). When that market, or the customer's currency beside a list
  of several, is none of ours, no amount is stated (`no_price_for_this_market`, the note `check_market`): never fall
  back to the house currency or another market's list there. A brand with one currency quotes it to anyone. The
  mailbox's state (`captured.our_mailbox_history`) says nothing about the customer's address
  (`contact.email_address_on_record`).
- A brand's mailbox (2026-12-05, `docs/crm-mailboxes.md`): which mailbox a brand's customer email is read from is its
  row in `crm_mail_connections`, written and judged only by `Crm\MailConnections` (`active`, `activeIn`, `everyActive`,
  `usable`); every read of `CrmMail` is handed the connection of the record's own brand, and with none it answers "not
  connected" — never another brand's mailbox, never a constant. The bridge is one owner's mailboxes behind one token:
  only `crm_mail.bridge_organizations` (`CRM_MAIL_BRIDGE_ORGANIZATIONS`) may hold a connection, and a named mailbox
  must be one the bridge listed. What the bridge is sent beyond the first contract (`brand`, `mailbox`, `mailboxes`)
  and what it answers (`attachments`: file names only, never content) is optional on both sides. The bridge checks a
  contact itself: the contacts feed keeps its one brand and takes none from a request, and a contact of another
  connected brand is answered for only by `Integrations\MailIdentityController` (an id and an address, nothing else).
  WhatsApp stays `CrmWhatsApp::BRAND`'s.
- The email assistant's settings (owner 2026-12-05, "more settings, more instructions, style … AI model and high /
  extra high"; `docs/crm-email-settings.md`): a brand's switches are `crm_email_settings`, read and written only by
  `Crm\EmailSettings` (`forWriter`, `save`; only what differs from `DEFAULTS` is stored, and with nothing stored the
  provider request is the same to the byte — `EmailSettingsTest` holds that). Every setting acts in one place: model,
  effort and speed in the request (an effort the provider refuses or that uses up the output is asked once more at
  the default, never a lost draft); style as sentences in `writing_style.email_settings` (`words()`); the price policy
  in `EmailPriceCheck::supported()` through `pricing.policy`, never by instruction alone; the closing line and the
  `never_say` check on the finished draft. A new setting gets its default, its `fits()` rule, its one place and its
  words in all five bundles; a line that states an amount or changes terms is refused (`refusal()`), as a lesson is.
  A draft answered inside a web request (the full admin's proposal screen) goes through `withinRequest()`.
- Controls on a knowledge answer (owner 2026-12-05, "more control of knowledge"; `docs/crm-knowledge-controls.md`):
  `markets`, `use_in`, `always_in_emails`, `valid_from` / `valid_until` on `knowledge_items`, all optional. Whether an
  answer may be used is `KnowledgeItem::usableFor()` alone (channel, market, the venue's day): a new reader of
  answers goes through it by a `KnowledgeService` method, never `knowledge_items` with its own conditions. An answer
  that names markets reaches a reader that knows no market only as the labelled last resort. The market of an email
  is `EmailPricing::market()`; pinned answers are `KnowledgeService::withPinned()` (five, by priority) and are read
  by the price and terms checks like any other answer. The forms take each control only when sent, so the full
  admin's knowledge page and `FdsBuilderKnowledge` leave them as they are.
- The final check (owner 2026-12-06, "almost 100% quality response, so I can in the future let AI response to our
  emails"; `docs/crm-workspace.md` "The final check before the assistant answers alone"): a text handed to the writer
  is cut only by `App\Support\TextRoom::fit()` — the end of a line, a sentence or a word, never inside a figure (half
  a price is another price, and the price check reads the same half). The price lists of the product an enquiry names
  reach the writer through `KnowledgeService::withPriceLists()` (`Crm\PriceLists::about()`) whatever the search
  returned. Whether the message to answer already has our answer is `conversation.state.reply_is: already_answered`,
  the dates' fact from `EmailDraftBrief::state()`, never the writer's reading. The builder's lists
  (`FdsBuilderCatalog`) carry each service's production time: a price is stated with its own service's time, and what
  an email says about either service is the brand's answers and profile. For a contact with several leads the
  assistant's mailbox is read by `LeadProjectSubjects::heldBackFrom()` (a thread another lead has on record is left
  out; one nobody recorded is the contact's, and each lead's assistant reads it) — never "only what this lead
  logged", which empties the mailbox of a team that answers outside the CRM; what counts (reply badges, the team's
  threads, a value read from a message) keeps `forGuests`. The note about an unseen attachment is a draft's only.
  Nothing is sent by the assistant, and a gate for sending without a reader is not built: the runbook lists what it
  would have to check.
- The message to answer (2026-12-07, the final check's second holdout; `docs/crm-workspace.md` "The second holdout:
  which message is the one to answer"): it is chosen once, by `CustomerCorrespondence::toAnswer()` on every message
  the mailbox listed, and carried on its row (`to_answer`); whoever holds only the sixteen messages that were read
  asks `toAnswer()` and never works it out from them again. An answer stands in the message's own thread. The one
  other place is a new email of ours the customer then wrote back in (`answeredElsewhere()`: the thread's first
  message is ours, later than theirs, heads no reply, and they have written in it since) — never widen it to "we
  wrote later somewhere": a reminder answers nothing, and our answer in a thread the customer began says nothing
  about what they asked in another. A subject is read in two ways that are never mixed: `CrmMail::threadSubject()`
  is the mail bridge's own key, mark for mark (the reply badges, what a lead has on record, whose thread a message
  is: change it only together with the bridge's `subject_key`), and `CrmMail::conversationSubject()` is the wider
  reading (other languages' reply marks, "Atb.:", a count of the rounds) for what the assistant decides — whether we
  answered, which thread is being answered, what the customer quoted from us. An out-of-office notice is nobody's
  message (the third holdout): `CrmMail::automatic()` tells it by the heading at the very start of its subject
  (`CrmMail::AUTOMATIC`; a new language's heading goes there, never a reading of the body), `direction()` answers
  `other` for it whichever mailbox sent it, its row is marked `automatic` (the timeline's `automatic_reply`) without
  the sync's reply mark, and the sync's newest-message mark is left out when it is the notice's
  (`LeadAssistantContext::verifiedLatest()`). Never count one as the customer's word or as our answer. A gateway's
  tag in a subject ("[EXTERNAL]") is read as written on purpose: `docs/crm-workspace.md`, Known limits. The message
  to answer is looked for in the customer's current exchange only (round six): going back from their newest message
  the search ends at their first silence of `CustomerCorrespondence::LEFT_BEHIND_DAYS` — a reply nobody answered
  twenty months before was the one to answer beside a new order answered message for message. The silence is theirs,
  never ours, and it is no limit on the age of a message with nothing of theirs after it. A replay of any of these
  rules reads a mailbox as the assistant does (`CrmMail::HEADER_PAGES` pages of its list), never its first page
  alone: the replay that missed this held one page. It tells whose message a row is as `CrmMail::direction()` does,
  from the customer's address, never from our own domains: to a replay that did, a colleague's reply from another
  address was the customer's.
- Round 6, the home screen (owner 2026-12-05, "modern, animated … full width … KPI and useful info";
  `docs/crm-workspace.md` "Round 6: the home screen"): Today (`/crm`) is modules in `crm/today/` that `TodayPage.tsx`
  only reads and places, each with its own loading and failure state — `crm/home` failing never takes "Needs you now"
  with it. The period's figures are `GET crm/home` (`Crm\CrmHome`, reads only): every figure follows a definition the
  CRM already has (Today, Insights, `TeamPerformance::firstWins`, `OpenLeadValue::summary`), a day is the venue's, and
  a highlight is answered only when its figures can carry it. A new figure or highlight goes there with its
  condition, never worked out in the page, which derives only a change, a share and a rate from two of the server's
  counts. The page lays itself out on its own width (`@container`, never `lg:`/`xl:`); its rules and keyframes are
  `crm/today/home.css` (`crm-home-*`, under `[data-crm]`); motion made in script asks `motionOk()` (`crm/lib/motion.ts`,
  `crm/ui/motion.tsx`) and a figure that counts up keeps the finished figure as its own text. "Since your last visit"
  is the device's (`crm:home-seen`): nothing of it is stored on the server. Colour (owner 2026-12-06, "more colorful … more
  icons, graphs, minimal copy"): seven hues in `home.css` (`--crm-hue-*`, a fill and an ink each, per theme) taken by
  `data-hue` — which thing takes which is `homeLogic` (`KPI_HUE`, `LIVE_HUE`, `activityHue`, `hueAt`), never a colour
  written in a component; `homeStyles.test.ts` decides a changed value. The ring of sources and the weekday columns
  (`today/Graphs.tsx`) draw `crm/home`'s `sources` and `weekdays`.
- Round 6, Settings (owner 2026-12-05, "design of settings and logic how details filled … full width"; the runbook's
  "Round 6: Settings and the business profile editor"): the business profile is one editor (`sales/ProfileEditor.tsx`,
  every decision pure in `sales/salesProfile.ts`): nothing is saved until Save, which sends only the fields that
  changed with the revision they started from; a form reports its unsaved state (`useUnsaved`) and leaving asks first
  (`useLeaveGuard`). A suggestion never changes a field by itself, and setting one aside is the server's, for everyone
  (`DELETE crm/sales-profile/capture`, `SalesProfileCapture::dismiss`: only the run the manager saw, never one still at
  work) — never kept on the device.
- Set up, sorted by what it configures (owner 2026-12-06, "settings where AI widget mix with crm settings … all pages
  full width, minimize copy, more icons"; the runbook's "Set up, sorted by what it configures"): the AI assistant's page
  is everything the AI knows and writes (business profile, knowledge, chat replies, email replies, answers to fix, try
  it, usage), the website chat everything a visitor meets (look, conversation, pop-ups, install), Integrations what
  connects to the outside (mailbox, sender, channels, lead forms, lead API), Settings how the CRM works (pipelines,
  fields, canned replies, templates, account). A new setting goes to the page of what it configures; a section that
  moves keeps its old address through `shell/setupMoves.ts`, and a link from elsewhere names its place through
  `businessLink()`. Every page is full width (`ui/Page`); a Set up page's sections are `SectionNav board` tiles whose
  state is the section's own cached read (colour `ui/setupFacts.ts`), never a figure of the page's own.
- Deals, active and closed (owner 2026-12-06, "when deal canceled or finished, dont show it in main screen";
  `docs/crm-workspace.md` "Deals: active and closed, tasks, cancelling"): which deal is active, closed or cancelled is
  `Crm\DealListQuery::active()` / `closed()` / `cancelled()` only (a lead lost after its win counts as cancelled), for the
  list, its figures and the analytics alike; a new deal figure or filter of working deals goes through `active()`. A deal
  is called off by the step `cancelled` through `PATCH deals/{id}/stage` (with an optional `note`); completing, cancelling
  and opening again write the lead's timeline line there, never in the workspace. The page opens on active deals; what a
  deal allows is `dealActions()` / `dealState()` (pure). The full admin's Deals page (`pages/Deals.tsx`, owner the same
  day: "also update the full admin deals page the same way") decides through `pages/dealsAdmin.ts` over those same
  functions, never a copy; its view is `?view=`, its words `deals.*` in all five `common.json`.

## Time-Planner-workspace code rules

- HexaTech Time Planner (`frontend/src/time/`, owner 2026-11-09: the full admin's staff Planner as its own workspace with
  AI planning, review, capture and voice). Read `docs/time-planner-workspace.md` first. It uses only `a-*` classes and the
  `time-*` classes of `time/theme/time.css`; every string is `t('time.…')` in all five locales, one bundle per area
  (`time/i18n/<area>.<lang>.json`); Dark is where a device that never chose starts; the palette is `TIME_SURFACES` and
  the accent the planner's own violet, `TIME_ACCENT`, for every organisation (owner's design 2026-11-29; the runbook's
  "The planner's own look") — not the venue's brand colour; headings are the text face, bold.
- Every call goes through `time/lib/api.ts`, only to its `AREAS` (`time`, `planner`, `team`), always with a
  `brand_id` (the brand chosen in the top bar, or `all`: `time/lib/brand.ts`). Tasks, subtasks, the backlog, templates and day notes are written only by the full admin's own
  `planner/*` endpoints; the planner's settings only through the workspace's `time/settings` (the same `crm_settings`
  rows, only the planner's keys, a manager's change — never `crm-settings`, which a Time-only organisation cannot
  reach); a person's skills only by `team/{id}`; a planner profile only by `PlannerProfiles`; a task's clock only by
  `TaskClock` (and PlannerTask's saving hook, which stops it on done). The work window is
  `App\Services\Time\WorkWindow`, which the full admin's planner endpoints read too.
- `admin/time/*` is behind `workspace:time`, and all but the bootstrap behind `feature:time_management`. Since
  2026-11-09 it is also sold as the `time` module (billing product `time_planner`, every package with `time_management`);
  AccessMap product `time` covers `admin/time*` and `admin/planner*`. A new route needs its AccessMap key.
- Who may put work on whose day is the organisation's planning mode (owner 2026-11-09), decided only by
  `App\Services\Time\PlanningMode` on the server: `team` (the default, as before) or `own` (a staff member changes only
  their own and unassigned tasks and gives work only to themselves; managers always may). Every writer of a planner task
  — the full admin's `PlannerController` and the workspace's plan, apply, clock, review and capture — asks it; a new one
  asks it too. The setting `planner_planning_mode` is written only by `PUT admin/time/settings/…` (a manager's,
  audited). The workspace only hides what it would refuse (`time/lib/rights.ts`, from `staff.can.plan_team`).
- The AI never writes: a plan (`DayPlanner::merge`) is checked line by line against the day's facts and applied only by
  a person (`PlanApplier`, which skips what changed); capture drafts are saved by a person; a review's action must name
  the day's task and a team member. The rules plan whenever the AI cannot be asked. Spend is `time_plan`,
  `time_review`, `time_capture`; the allowance is asked first. A name without an account is never handed work by a plan.
- The AI assistant (owner 2026-11-14; `docs/time-planner-workspace.md` "The AI assistant and coach"): what the AI is
  taught is `App\Services\Time\Knowledge` (`planner_ai_context`, `planner_type_notes`, `planner_task_notes`, written only
  through `PUT time/settings/{key}`, cleaned, a manager's) and the profile's `job_title`, `level`, `strengths`,
  `develop` (`PlannerProfiles`); what it learned is `Learning` (reads only; comparing people is a manager's — a staff
  member gets only their own row, in the coach and in the assistant's `get_learning`); a task without a length is sized
  only by `Learning::size()` (typical, learned, 60). A week plan is `WeekPlanner` (AI lines checked, the rules place the
  rest, `DayPlanner::merge` times each day) and is applied by a person through `time/plan/apply` (dated lines, never a
  past day). The assistant's tools only read; a change it proposes is checked by `Assistant` against the asker's rights
  and carries the full admin's own planner call, sent only when the person presses Apply. A coach fix or an AI draft is
  written by the setting's, the profile's or the Team endpoint's own writer, over the rows as they are now. Spend is
  `time_week_plan`, `time_assistant`, `time_coach`, `time_draft`.
- The AI for any business (owner 2026-12-01, "universal for any industry … fill all data once and then use between
  tools"; the runbook's "The AI for any business"): what the business **is** is the brand's one shared company profile
  (`brands.crm_sales_profile`), read and written for the planner only through `App\Services\Time\CompanyProfile` over
  its one writer `Crm\SalesProfile` (`admin/time/company`, a manager's; only the fields sent, never which fields
  customers are told) — never a second "about the business" in the planner. `planner_ai_company` `{use}` chooses which
  of its fields the planner's AI reads; `planner_ai_context` is what only the planner needs (`about` = how the team
  works, `rules`, `goals`). Every prompt gets the business from `BusinessFacts::for()` in one shape (`business`,
  `type_notes`, `task_notes`) — a new prompt reads it there and names the paths it uses; `kind` is the industry the
  organisation chose (`explicit_industry`), never `resolved_industry`'s default. No prompt, placeholder or example
  assumes a trade (no hotel, rooms, guests, venue). A draft fills what is empty and never replaces what a manager set.
- Brands (owner 2026-12-01, "a brand selection on top … each of them have their employees"; the runbook's "Brands in
  the planner"): a task or a template is a brand's or, with no brand, every brand's (`BelongsToBrand` with
  `EVERY_BRAND_WHEN_EMPTY` on `PlannerTask` / `PlannerTemplate` — never fill a default brand, never write `brand_id`
  from a request; a new planner table that a brand should own does the same). A brand's people are the planner's own
  list (`staff.planner_profile.brands`, `PlannerProfiles`, `Team::people()`), never the platform's `brand_user` pivot,
  which is access control and is only honoured. A planner setting a brand may own (`PlannerSettings::BRAND_KEYS`: types,
  tasks, preferences, names, what the AI is taught) is read and written only through `App\Services\Time\PlannerSettings`
  — the organisation's `crm_settings`, or the brand's `planner_brand_settings` once it keeps its own set-up; everything
  else (the working day, the planning mode, recognition) is the organisation's. Levels and thanks are the person's
  across brands (read without the brand scope). With one brand nothing shows and nothing changes.
- The menu and Help & guide (owner 2026-12-01, "there are 2 settings … a well designed interactive easy to use help
  section"; the runbook's "One Settings in the menu, and Help & guide"): the menu is `shell/nav.ts` — daily work without
  a heading, then Team, AI, Set up; the foot's quick preferences are named through `FrameFooter`'s optional
  `settingsLabel` / `settingsIcon` (its shortcuts and Find through `helpLabel` / `helpIcon`), and the planner passes
  neither a `settings` link nor a `guide` there (Settings and Help & guide are areas of the menu).
  Help is `time/help/`: every decision pure in `helpLogic.ts`; a guide is one line of `TOPICS` (area, steps, whose it is,
  where "Try it" leads) with its `topic.<id>.title`, `.keys` and `.s1…sN` in all five `help.<lang>.json` and its icon in
  `HelpPage`'s `TOPIC_ICONS`; a step never spells a button's name but uses a `{{placeholder}}` from `HelpPage`'s `names`
  (the bundle that names the button), marked `*…*`. Start here ticks a step from the bootstrap and `usePeople()` where
  the planner can tell, else once opened from the page (the device's `time:help-tried`): no endpoint for it. A feature
  that changes what a person does gets its guide, or its step, in the same change.
- Look and motion (owner 2026-11-28, "modern, animated"; `docs/time-planner-workspace.md` "How the AI's screens look
  and move"): what moves is a `time-*` class of `time/theme/time.css` (keyframes named `time-*`) or the shared `animate-a-*`;
  the frame's rule stops every element's animation under reduced motion and time.css's own block stops the ones on
  pseudo-elements (`tokens.test.ts` checks both); motion made in script asks `motionOk()` and its arithmetic is
  `time/lib/motion.ts`. A figure that counts (`ui/motion.tsx` `CountUp`) keeps the final figure as the page's own text;
  a fresh answer writes itself out only through `useReveal` over blocks read whole (`cutBlocks`), and a screen reader
  gets it once from the status line. The plan dialogs share `plan/PlanParts.tsx`; a waiting view pictures the work and
  never claims a step is done. A question reaches the assistant through its address (`?q=`), never a second way.
- Recognition (owner 2026-11-28, "badges … a week rating system"; `docs/time-planner-workspace.md` "Recognition"):
  points, the daily goal, the streak, badges and the week's ranking are read from the planner's tasks every time by
  `App\Services\Time\Recognition` and **nothing is stored** — never add an awards table or a counter (a task set back
  must take its points with it). Only finished work is counted and shown; nobody's late or unfinished work is shown to
  anyone. Who sees the ranking is the organisation's `planner_recognition` (`ranking`, `podium` — where nobody chose —
  `own`, `off`), the daily goal `planner_daily_goal`, both written only by `PUT admin/time/settings/…` (a manager's, the
  choice audited); the server leaves out what a person may not see, the workspace never hides rows it was sent. The
  workspace has no points of its own: every figure and rule is the answer's (`time/recognition`, its `rules`), and
  `wins/winsLogic.ts` only says what a screen shows and what changed between two answers (`cheersBetween`: the same day,
  person and rules, and more points — the first answer and points lost celebrate nothing). A new badge is a code in
  `Recognition::BADGES` with its words in all five `wins.<lang>.json` and `wins/words.ts`; confetti and the floating
  points ask `motionOk()`. The full admin's own Planner shows none of it.
- Buddies (owner 2026-11-28, "animated characters"; `docs/time-planner-workspace.md` "Buddies"): whose character is
  which is the server's (`App\Services\Time\Buddies`: a person's own choice in `staff.planner_profile.buddy`, written
  only by `PlannerProfiles::chooseBuddy` through `PUT admin/time/buddy` — with `gear`, the only fields of a profile a
  person writes for themselves, which a manager's save must keep — or one of `Buddies::GIVEN` by their account (a newly
  drawn kind is never given, so nobody's character changes), or none), and whether any are shown is the
  organisation's `planner_buddies` (a manager's, through the workspace's settings). The workspace draws a character only
  where the answer says `buddies: true` and names one it can draw (`buddyLogic.ts` `buddiesOn`, `buddyOf`), and reads its
  mood from the same answer as the points (`moodOf`); a character is a picture, never a rule, and is decoration
  (`aria-hidden`) — what a mood means is said in words beside it. They are our own drawings on one rig
  (`wins/Buddy.tsx`): never trace or imitate an existing character. Their motion is `time-buddy-*` keyframes that start
  and end in the pose itself (so reduced motion rests each in its mood); in a list a character is `still`.
- Levels, outfits and the longer view (owner 2026-11-28, "develop this even more"; `docs/time-planner-workspace.md`
  "Levels, outfits, the team's goal and the longer view"): a level is every task a person ever finished, read by
  `App\Services\Time\Levels` each time (a day counting at most 15) and **never stored**, like the points; what a level
  unlocks is `Buddies::GEAR`, and what a character wears is the server's (`Buddies::worn`: the person's choice among the
  unlocked, else the newest unlocked) — a locked outfit is refused by the server, the picker only does not offer it.
  The team's points together (`team`) are told to someone who sees no places only when at least `Recognition::TEAM_MIN`
  people earned them (a sum of two tells the other's points); a row's `moved` is places gained, never lost. The month
  and the past weeks are `Recognition::history` (`GET admin/time/recognition/history`), under the same choice of who
  sees what as the week; a new view of recognition goes through `visible()` and `row()` there, never its own filter.
  The workspace's rules for all of it are pure (`teamView`, `recapOf`, `rankingTabs`, `gearOptions`, `lookOf`); a new
  outfit is a key of `Buddies::GEAR`, a drawing with its place per character (`RIG` in `wins/Buddy.tsx`) and its name
  in all five bundles; the only thing kept on a device is the week whose recap was closed (`time:recap-closed`).
- Thanks and the Monday email (owner 2026-11-29, "next steps"; `docs/time-planner-workspace.md` "Thanks, a goal of
  one's own, the best day and the Monday email"): a thank-you (`planner_thanks`) is the one thing of recognition that
  is kept, written and taken back only by `App\Services\Time\Thanks`, and worth **no points** — never let it move a
  place or a level; its badge is read from the rows like every other. One a day from one person to another is the
  table's unique index (answer its violation as `thanked_today`). A person's own daily goal is
  `planner_profile.daily_goal` (a manager's, through `PlannerProfiles::write`), read only through
  `Recognition::goalOf`. The Monday email is opt-in per person (`users.wants_time_week_email`, off by default), built
  only from `Recognition::for()`'s own answer for that person (`WeekEmail`) so it never tells more than the page, and
  sent only by `php artisan time:send-week-email`; its words are `lang/<locale>/time_week.php` in all five.
- Less copy, more icons (owner 2026-11-29, "minimize copy … no need unnecessary descriptions … more icons … clean";
  `docs/time-planner-workspace.md` "Less copy, more icons"): a page's sentence is `ui/Page`'s `line` and a card's
  `description`, both (i)s (`ui/InfoTip`: named with the sentence, shown on hover, focus and tap), never a visible
  paragraph; what stays beside a title is data (`fact`, a card's or a figure's `hint`). A labelled control's
  explanation is `ui/Field`'s `TipField` / `Group` or `Toggle`'s `tip` (the (i) outside the label), never the shared
  `Field`'s `hint` nor the shared `PageHeader` (`tokens.test.ts` refuses both). Icon-only actions are `ui/IconButton`
  with their name; a page's sections are `ui/SectionNav` kept in `?tab=` (Achievements: `winsTabs`); figures are
  `ui/StatTile`s in a `StatRow` (what a figure counts is its `tip`); signals go through `ui/SignalList`. A sentence
  moved into an (i) stays in all five bundles; one a person needs in order to act stays in sight.
- The day's calendar (owner 2026-11-29, "easier to add, change, move tasks … drag and drop … full width";
  `docs/time-planner-workspace.md` "The day's calendar, worked by hand"): one component, `plan/DayTimeline.tsx`, for the
  Planner and My day, its own scrolling view the page's whole width. What a hand does is arithmetic in
  `plan/dragLogic.ts` (pure, tested: quarters, the shortest task, the hours drawn, the keys, which call a change makes);
  `plan/calendarGestures.ts` only listens (pointer events on the window, one gesture at a time — never HTML5 drag and
  drop for a task on the calendar; the trays' chips use it to be dropped on it). Every write is `plan/useCalendarWrites`
  through the full admin's own planner calls — `move` for a time or a person, `update` with start, end and length
  together for a new length, the person sent only when the lane changed — and says what it did with Undo. A page hides
  what `time/lib/rights.ts` would refuse (no edges, no tick, no add on a colleague's lane); a new gesture gets its rule in
  `dragLogic` and its row in the runbook's table. The calendar's classes are `time-cal*`; a grip is a pseudo-element
  without motion of its own.
- How a task looks (owner 2026-11-29, "apple clean … icons from tasks", then the owner's own design; the runbook's
  "How a task looks" and "The planner's own look"): wherever a task is drawn it is the `time-task` class (a list row's
  icon square: `time-task-chip`) with its colour handed over as `--time-task` (`task/TaskGlyph.tsx` `taskTint`) —
  never an inline background, border or text colour. Which colour and icon is `settingsLogic.taskLookOf` (the type's
  colour, the task's own icon else the type's) through `useTaskLook()`; a high or a low priority is a flag after the
  title. A task is ticked through `ui/DoneMark` (a ring that offers its tick, a filled green badge when done) and a
  finished task is never faded or struck through: its card turns towards green (`time-task[data-done]`) with the title
  whole (owner 2026-11-29, "no underlined … finished tasks as a stimul"). The wash and icon shares are time.css's per theme, and `timeContrast.test.ts` holds the title and times at
  4.5:1 and the icon at 3:1 for every `COLOR_OPTIONS` colour — change a share there and the test decides. A choice
  between views is `ui/Tabs` (a segmented control); a row of figures as one strip is `StatRow`'s `strip`, a figure's
  progress `StatTile`'s `bar` (the server's figure, never one worked out for the bar). A design's figure the server
  does not answer is left out, not invented.
- My day, the time field and the menu (owner 2026-11-30, "put planner in the center, some grids on the right … see all
  kpi, tasks etc in one screen … modernize time pickup … menu option to collapse"; the runbook's "My day on one
  screen"): My day lays itself out on **its own width** (`@container` and the `@[60rem]:` / `@[90rem]:` variants, never
  `lg:`/`xl:` for its columns), in three parts in reading order — `data-day-lead`, `data-day-main` (the calendar,
  sticky, as tall as the window leaves through `--day-cal-max`), `data-day-more`; a figure in a tight column is
  `StatTile`'s `dense`. A time of day is `ui/TimeField` (rules in `ui/timePick.ts`: typed times, 24 hours, the working
  hours standing out), never `<input type="time">` (`tokens.test.ts` refuses it). The menu's toggle is TimeShell's own
  button in the top bar through the frame's `crumbs`; the shared frame is not changed for it.
- A press on the calendar and the date field (owner 2026-11-30, "open New task panel by default, not manually input …
  improve calendar selection design"; the runbook's "A press opens the New task form, and the date picker"): an empty
  hour pressed or drawn on opens the task form (`DayTimeline`'s `onCreate`: a press hands over the start, a drawn slot
  its length too) — the workspace has one writer of a new task, the form, and the calendar no title box of its own. A
  day is `ui/DateField` (rules in `ui/datePick.ts`: weeks from Monday, the venue's `today`, arithmetic on
  `YYYY-MM-DD`), never `<input type="date">` (`tokens.test.ts` refuses it), and never inside a `<label>` (name it by
  `TipField`'s id or an `aria-label`).
- Days and times are the venue's wall clock (`task_date` + `start_time`, `VenueClock`); the frontend's day arithmetic is
  `time/lib/dates.ts`, never `new Date('YYYY-MM-DD')`. Figures (load, capacity, on time, accuracy, signals) are the
  server's (`DayBoard`, `TimeInsights`); the workspace only words and draws them. Decisions live in pure functions with
  tests (`*Logic.ts`, `plan/timeline.ts`).

## Appointments-workspace code rules

- `frontend/src/appointments/` uses only `a-*` tokens and only `/v1/admin/appointments/…`; every string is
  `t('appointments.…')` in all five locales. Read `docs/appointments-workspace.md` before touching it.
- Appointment times are the venue's wall clock (`YYYY-MM-DDTHH:mm`, no offset). Never pass one to `new Date()`;
  use `frontend/src/appointments/lib/wallClock.ts` and, on the server, `App\Services\Appointments\VenueClock`.
  The full admin's service-booking screens (list, calendars, dashboard) read the same times through
  `frontend/src/lib/venueTime.ts`, so both interfaces show one booking at one time.
- Setup saves go through `App\Services\Booking\Setup\*` and the full admin shares `OwnRows` and `WeeklyHours`;
  a change that can strand appointments supports `?dry_run=1` and is previewed in the workspace (owner decision:
  warn, list, still allow). Who may act is `App\Services\Appointments\Setup\SetupAccess`, on the server.
- The workspace computes no availability, price, points or consequence of its own: slots come from
  `ServiceSchedulingService`, points from `BookingPointsService`, and what an action will do from
  `AppointmentActions`. A new rule goes into the shared service, not into a workspace controller or component.
- Every write takes the revision the client saw and answers `409 stale` on a mismatch; create takes an
  `Idempotency-Key`. Panel decisions live in pure functions (`panel/panelState.ts`, `panel/consequences.ts`)
  because the frontend tests render to a string.
- Every organisation has the workspace unless switched off (`php artisan workspace:appointments <org> --off`;
  owner's decision 2026-10-01); sign-in still opens the full admin. Anything added to it stays behind
  `workspace:appointments`, so `--off` keeps meaning "none of it"; a change to the full admin itself needs the
  owner's say-so.
- Local checks that capture mail need `LOG_LEVEL=debug` beside `MAIL_MAILER=log`: the local log level hides the
  log mailer's output, and an empty log then proves nothing.

## Staff app (`apps/loyalty-staff`) code rules

- The native Android and iOS desk app (Expo, branch `feature/loyalty-staff-app`; decisions and status in
  `docs/loyalty-staff-app/00-PLAN.md`, how to run and build in `apps/loyalty-staff/README.md`). It is not part of the
  Laravel Cloud deploy: it reaches phones only through EAS builds and the stores.
- It decides nothing about loyalty: rights from the bootstrap's `staff.can`, every answer and refusal from
  `/v1/admin/loyalty/…` with `brand_id=all`. A new action needs the endpoint first (server change with its `AccessMap`
  key and tests), never a rule copied into the app. An endpoint's shape the app reads stays compatible, because
  installed apps update late.
- Every write sends an `idempotency_key`, kept while the attempt is unanswered (`src/lib/desk.ts`); every string is
  `t('…')` in all five bundles of `src/lib/i18n/` (Spanish addresses staff as usted); colours and fonts only from
  `src/lib/theme.ts`, the previous Expo apps' gold on navy, not the web mobile Figma (owner, 2026-10-31).
- Request alerts (owner 2026-10-31): a staff phone is a `staff_devices` row written only by
  `Admin\Loyalty\DeviceController` (`PUT`/`DELETE devices`); alerts are sent only by `Loyalty\Staff\StaffAlerts`,
  dispatched after the member's response (`AlertStaffOfRequest::dispatchAfterResponse`), never inside the member's
  request or transaction. `staff.expo_push_token` stays the Hotel Staff app's own. A new kind of alert is a method on
  `StaffAlerts` with its words in all five `lang/<lang>/staff_alerts.php`.
- The native apps' versions are answered only by `GET /api/v1/apps/{app}/version` (`config/apps.php`, from the
  `STAFF_APP_*` variables); a setting that is not `x.y.z` counts as none, so a typo never locks phones out. Every app
  store release raises `version` in the app's `app.json`. Expo-managed libraries stay at the versions the SDK names
  (`npx expo install --check`); never `npm audit fix --force` in an Expo app.
- Checks: `cd apps/loyalty-staff && npx tsc --noEmit && npx vitest run`. In the cloud container Expo commands need
  `EXPO_OFFLINE=1`. Never commit `node_modules`, `dist` or the generated `ios`/`android` folders.

## Members' app (`apps/loyalty-member`) code rules

- HexaTech Loyalty, the members' app (owner 2026-10-31: a new app, published as version 2.0 of the existing Hotel
  Loyalty listing `com.hotelloyalty.app`, each venue's colours). Branch `feature/loyalty-member-app`; plan
  `docs/loyalty-member-app/00-PLAN.md`, how to run, build and release in `apps/loyalty-member/README.md`. Not part of the
  Laravel Cloud deploy.
- It shares the member portal rather than copying it: the portal's words (`frontend/src/portal/i18n/*.json`, through
  `src/lib/i18n/portalBundles.ts`) and its framework-free logic and types (through `src/shared/portal.ts`). Only modules
  with no React, web client or browser API are imported; a portal change to one of them is a change to the app too, so
  run the app's `npx tsc --noEmit && npx vitest run` with the portal's tests. Metro and Vitest resolve a shared file's
  packages from the app's own `node_modules` (one i18next).
- It decides nothing about loyalty or money: every figure, phrase and refusal is the server's (`/v1/member/*`) or the
  portal's shared logic; the member-portal money rules above hold for it unchanged. The session keeps the old app's
  secure-store keys (`auth_token`, `auth_user`) so an update keeps members signed in.
- The venue's accent and heading face are read at render time (`C.gold`, `accentGradient()`, `fonts.*`), never inside
  `StyleSheet.create`. Expo-managed libraries stay at the SDK's versions; no `expo-updates`.
- Booking and paying in the app use the portal's own flow rules (`pages/book/steps.ts`, `pages/stay/staySteps.ts`) and
  sentences (`lib/bookErrors.ts`) through `src/shared/portal.ts`; a failed call is read with `serverCodeOf()` (the
  portal's `apiErrorCode`), never the app's `network`/`unknown`. A card is taken only by Stripe's payment sheet
  (`src/lib/payment.ts`) for the one intent the server made; the app sends the Idempotency-Key and the intent's id,
  never an amount, and cannot be left while a card is held against an unconfirmed booking (`canLeavePay`).

## Secrets

Never echo credential values. `.env` is local; production settings live in Laravel Cloud.

This repository is public (2026-12-04). A handoff, a commit message or a comment here says what was done to this
application. A fault somebody could use while production does not have the fix, and anything about the state of
another application's production (the billing application, Card builder), goes into a private place — that
application's own repository, the Nightwatch issue, the session's closing message — and is only pointed at from here.
