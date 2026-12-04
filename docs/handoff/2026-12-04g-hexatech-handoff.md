# HexaTech handoff — 4 December 2026, seventh piece (the five tools: from trial to subscription)

On top of `2026-12-04f-hexatech-handoff.md` (and `2026-12-04e`, this session's earlier deploy of the same day).
Session "confident-pascal", branch `claude/confident-pascal-r22bor`. Set-up, baselines and the cloud container's
notes are in `2026-12-03c` to `2026-12-04f`; what this piece adds is under "Cloud container notes".

## The owner's request

With a picture of the Workspaces launcher (Loyalty, Appointments, CRM, Content, Time Planner):

> we make separate tools - workspaces, can we recheck or if not done make an option to use trial, then buy only
> this tool. […] Make an option easy trial wizard and later option to pay this amount for separate tool. do it for
> all these tools - urls etc. if someone do not order whole system. need easy, logical to get trial and make a
> subscription etc.

and, minutes later, about the price the first message proposed:

> prices are good, we can leave them if they already set. Just improve and recheck logic etc, make packages
> visible in see packages option etc

So: **no price and no currency was changed.** The catalogue stays as billing has it (each tool Lite, Standard, Pro at
49, 85 and 149 € a month, Content Lite 39 €; 15 % less a month paid yearly; 7 days' trial). The job was the path
from "I want this one tool" to "I pay for it", rechecked end to end for all five, and the packages put in sight.

## In short

- **All five tools could already be tried and bought alone.** The recheck found seven things wrong or missing on
  the way from trial to payment (§1). All seven are answered.
- **Packages are one press away everywhere**: on each tool's sign-up page, on a new public page of all five tools
  (`/tools`), and on Plan & products, where the package is now chosen before paying (§2).
- **A workspace says how long the trial runs**, with the way to the packages; a trial that ended says where the
  plan is started again (§2, §3).
- **The browser found what the tests had not**: Loyalty has a frame of its own and showed no notice; two
  workspaces said the wrong thing about a trial that ended (§3).
- One deploy, live at 20:27 UTC and read by content and in a browser. See "The deploy".

## 1. What the recheck found

Read from the code, from production's public catalogue (`GET /api/v1/modules`: 105 plans, all sold, every pair
priced at the sum of its two) and from billing's own code.

| # | Found | Now |
|---|---|---|
| 1 | After a trial ended, only Standard could be paid for: the package could not be chosen. | The package is chosen where the plan is paid for, trial or ended. |
| 2 | Paying for an ended plan returned the customer to billing's own page, not to this application. | Both kinds of payment come back to Plan & products. |
| 3 | Billing's emails ("Choose a plan", "Manage billing") link to `/billing`; a tool customer landed on the workspace's home. | `/billing` of an organisation on modules is Plan & products, also after signing in. |
| 4 | A tool's sign-up page named no product, no price and no package. | The product under the logo, "Then from €49 a month", and "See packages". |
| 5 | A workspace said nothing about the trial; the customer found Plan & products only in a menu. | A notice in every workspace's frame, leading to the packages. |
| 6 | A trial whose card was already saved still offered "Pay", and billing's refusal showed as a code. | It offers Card and invoices; billing's refusals are sentences. |
| 7 | "Change package" and "Add" listed packages as price differences only. | Cards with what each package includes. |

Two more, found on the way: after returning from Stripe the page read billing once, before Stripe had told billing
of the payment, and offered "Pay" to somebody who had just paid (it now reads a few times, saying "Confirming your
payment…"); and there was no one address listing the five tools.

## 2. What a customer meets now

1. **`/tools`** (new, public): the five tools, each with what it is, "From €49 a month", Start free trial, See
   packages and Sign in. The full suite's sign-up links to it ("Only need one tool?"), and each tool's sign-up too.
2. **`/<tool>/register`** (`appointments`, `loyalty`, `content`, `crm`, `time`): the two-step card as before, with
   the tool named, the price after the trial, and the three packages on "See packages" (`?packages=1` opens them).
3. **In the workspace**: "Free trial until 11 Dec · See packages" in the frame's top bar (on a phone, the first line
   of the menu), for as long as nobody has paid.
4. **`/account/products?subscribe=1`** (where the notice leads; "Choose package and subscribe" on the page): the
   three packages side by side with what each includes, monthly or yearly, the total, "Continue to payment". Stripe
   takes the card; during the trial it is charged when the trial ends.
5. **Back from Stripe**: "Confirming your payment…", then the plan line says the card is saved, the action is
   Card and invoices, and the workspaces' notice is gone.
6. **A trial that ended**: the workspace says the plan is not active, with a button to Plan & products, where the
   choice of packages is open and paying starts the plan again in the package picked.

The addresses, for the owner: `/tools`; then for each of `appointments`, `loyalty`, `content`, `crm`, `time`:
`/<tool>/register`, `/<tool>/register?packages=1`, `/<tool>/login`. For a customer: `/account/products`,
`/account/products?subscribe=1`, `/account/team`.

## 3. What the browser found

The code was finished and green before any page was opened. Then five local trials (one per tool) were opened in
Chromium at 1440, 1100 and 390 pixels, in English, German, Russian and Spanish, as a trial, with a card saved, and
ended.

- **HexaTech Loyalty showed no trial notice.** It draws its own frame (`loyalty/overview/OverviewShell`), not the
  shared top bar the notice was built into and tested in. The notice is now one hook, `useTrialNotice()`, drawn by
  both frames; Loyalty's is a pill before its search and a line at the top of its phone menu.
- **A trial that ended, in Loyalty**: an owner read "Overview could not load. This view is unavailable for your
  access. Program changes and reports are managed by your workspace owner", with the reason in small print under a
  text link. It now says "Your plan is not active", the sentence, and a button to Plan & products.
- **A trial that ended, in Appointments**: "Contact HexaTech to restore it", above a button to Plan & products
  (the sentence was from before customers could pay themselves). It now says to start it again there.
- **Plan & products and Team named each other in English in every language**: both used a word of the workspaces'
  bundle, which is not loaded outside a workspace. They use the account pages' own titles.
- **A notice that outlived its trial**: a payment finished in a tab closed on Stripe's page left the notice
  standing. Plan & products now reads the sign-in answer again when the plan it just read is paid for.

CRM, Content and the Time Planner already said the right thing about an ended plan, and draw the shared frame.

## 4. The pieces

Server (no migration, no new route):

- `PlanModulesController`: `state()` answers each product's `tiers`, the plan's `choices` and
  `subscription.card_on_file`; `activate()` takes `packages`, sends both return addresses, refuses `card_on_file`,
  and answers billing's refusal as a sentence.
- `App\Services\Billing\TrialCard` (new): whether a trial's card is saved, kept in `SharedCache` until the trial is
  over, so the sign-in answer knows without asking billing.
- `Organization::openTrialEnd()` and `workspacesPayload()`: `workspaces.<name>.trial_end` in every answer that signs
  somebody in, on modules, while the trial is ahead and no card is known to be saved.

Frontend:

- `pages/productPackages.ts` (rules), `pages/PackageCards.tsx` (the cards, the period switch, the sign-up page's
  "See packages"), `pages/Tools.tsx` (`/tools`), `pages/AccountSubscribe.tsx` (the choice and the way to pay).
- `pages/accountProducts.ts`: which action a plan has, the choice's total, the wait after Stripe, the stale notice.
- `workspace/lib/landing.ts` (`moduleRedirect` for `/billing`, `openTrialEnd`, `SUBSCRIBE_PAGE`),
  `workspace/lib/useModuleLinks.ts` (`useTrialNotice`), `workspace/WorkspaceShell.tsx` and
  `loyalty/overview/OverviewShell.tsx` (the notice; Loyalty's ended plan), `appointments/AppointmentsShell.tsx`.
- Words in all five languages: `auth.product.packages.*`, `account.products.subscribe.*`, two `workspace.shell.*`,
  `loyalty.shell.lapsed_title`, and Appointments' sentence.

The runbook is `docs/plan-modules.md`, "From trial to subscription"; the rule is in `CLAUDE.md` under "Modules".

## Tests

- `tests/Feature/Auth/PlanModulesControllerTest.php`: 38 tests (was 23). New: `tiers` and `choices`; paying in a
  chosen package, also for an ended plan; the limit guard on a smaller package; a saved card (the state, the second
  payment refused, billing not asked to charge); nobody but an owner or manager is told about the card; billing's
  refusal as a sentence; `trial_end` in the sign-in answer until a card is saved, back when billing no longer has
  one, absent once the trial is over or paid.
- Frontend, new files: `pages/productPackages.test.ts`, `pages/PackageCards.test.tsx`, `pages/Tools.test.tsx`,
  `workspace/trialNotice.test.tsx`, `loyalty/overview/trialNotice.test.tsx`; extended: `AccountProducts.test.tsx`,
  `Login.product.test.tsx`, `workspace/lib/landing.test.ts`, `AppointmentsShell.test.tsx`.
- The locale sweep reads the four new page files; the workspaces' bundle test lists the two frame words.

## Sweeps

On the deploy artifact (`origin/main` **f07c931** with this change list), PHP 8.5:

- SQLite (`scripts/test-php.sh`): 83 scopes, **8,338 passed**, 46 skipped, 0 failed (8,323 before; the 15 more are
  this job's new tests).
- PostgreSQL (`scripts/test-pg.sh hexa_test`, a fresh copy of the template): 8,366 ran, 38 failed, **all 38 on
  `tests/pgsql-known-failures.txt`** (`scripts/pg-known-failures.py`). `tests/Feature/Auth`, with the new plan
  tests, passes there whole (153).
- Larastan: no errors. No baseline entry added.
- Frontend: `tsc -b` clean; Vitest 523 files, **7,766 tests**; lint passes (1,375 legacy diagnostics, as before);
  a fresh build.

## The deploy (4 December, 20:23 UTC)

- Production **5aa852a** by the source-patch recipe on `origin/main` **f07c931**: source patch **9e71f98** — 54
  files, 11 added, 43 changed, none deleted; parity: the artifact's source equals the branch tip, file for file.
  Fresh build **5aa852a** (731 files). No migration, no new route.
- Before the push the account's sessions and the newest `claude/*` branches were listed (no other session at
  work, no new branch), and `git fetch origin main` straight before it showed `main` where the artifact was built.
- **Live by content** (20:26:54 UTC, three minutes after the push): `/login` names `index-DgWbby_2.js` (the bundle
  before, `index-CNZjB2M-.js`, answers 404). The words' chunk holds "Pick the tool you need", "See packages",
  "Free trial until", "Choose package and subscribe" and "Confirming your payment"; the shared frame's chunk and
  Loyalty's hold the trial notice, Loyalty's "Your plan is not active". `/up`, `api/v1/modules`, `/tools`, the
  five `/<tool>/register`, `/loyalty/login`, `/account/products` and `/billing` answer 200.
- **Live in a browser** (Chromium, 1440 and 390 wide): `/tools` lists the five tools with production's prices
  (from €49 a month; Content from €39) and no sideways scroll; `/loyalty/register?packages=1` opens Lite, Standard
  ("Your trial") and Pro at €49, €85 and €149; `/crm/register` says "Then from €49 a month. See packages";
  `/time/register?packages=1` in German.
- **The server change, read once**: one signed-in `GET /api/v1/auth/modules` with the audit token (a full
  customer's organisation) answers the new `choices` and `subscription.card_on_file`. That was the only read with
  the token; everything else was public.
- **What could not be read**: a trial itself. Signing up, the notice in a workspace, the way to Stripe and back
  were watched on local trials of all five tools (§3), not in production: a session writes nothing there. The
  first real trial after this deploy is the first live one.
- CI on 5aa852a: https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/47418136517 — all eight jobs green (20:39 UTC).
- The branch was brought up to `main` by a merge: its source equals main's. The next source-patch baseline is
  `5aa852a`.

## Found and not changed

- **Prices and currency**: as billing has them, in euro, by the owner's word. A price in pounds for the United
  Kingdom, or in dollars, is a change in billing's catalogue and Stripe prices first; nothing here would need to
  change to show it, because no page has a price of its own.
- **The Content workspace opens scrolled about 110 px down** on a new organisation, so its top bar (and the trial
  notice in it) is out of sight until the person scrolls up. Older than this job: its shell focuses the page after
  the first redirect, and the browser scrolls to it. Queued as a task card ("Stop Content workspace scrolling its
  top bar away").
- **Every signed-out page asks for the subscription** and gets a 401, once a minute while it stays open: the full
  admin's assistant is mounted on every route and asks before it looks for a session. Older than this job; `/tools`
  is one more page that does it. Queued as a task card ("Stop signed-out pages asking for the subscription").
- **Somebody who is not an owner or manager** keeps the trial notice until the trial's end date even after a card
  is saved, unless they sign in again. It says "Free trial until …", which stays true.
- **The full suite's `/register`** is as it was, apart from one line ("Only need one tool?"). Its plan picker still
  lists the Appointments plan beside Starter, Growth and Enterprise, as `/v1/plans` has answered since November.
- **CRM, Content and the Time Planner** word an ended plan correctly and were left alone; their button to Plan &
  products is the secondary style, Loyalty's the primary.
- **A plan of two tools** shows each tool's own package prices on the cards and the plan's price as the total.
  The catalogue prices every pair at the sum of its two, so they agree today.

## Cloud container notes (additions)

- **`php artisan serve` reads `.env` over the shell's environment** for every variable `.env` names, unless it is
  started with `--no-reload`. A local server "pointed at" another database by `DB_DATABASE=… php artisan serve`
  writes to `.env`'s database all the same: a sign-up made for a screenshot landed in `hexa_test`, which was then
  built again from the template before the sweep. Start a local server for a check as
  `DB_CONNECTION=pgsql DB_DATABASE=<a database of its own> php artisan serve --no-reload`.
- **A browser check of pages that ask billing** needs no billing application: a twenty-line HTTP stand-in answering
  `/api/billing/plans` (from production's public catalogue), `/api/auth/service-token` and
  `/api/billing/subscriptions` is enough for Plan & products in every state (a trial, a card saved, ended), with
  `SAAS_API_URL` pointing at it and the organisation's `saas_org_id` set by hand. Sign the trial up with
  `SAAS_API_URL` empty first. Both caches as `file` (`CACHE_STORE`, `CACHE_SHARED_STORE`), or the card's mark is
  forgotten between two requests.
- **The SPA against a local API**: `VITE_API_URL=http://127.0.0.1:8000/api npx vite --port 5173`, opened as
  `http://localhost:5173` (only `localhost` reads that variable). A session is the `loyalty-auth` key of
  `localStorage` (`{state: {token, user, staff}, version: 1}`, `user` being `auth/me`'s answer); the language is
  `admin_lang`. The dev server does not serve Laravel's `public/assets`: route the logo to the file, or the
  sign-up page shows its fallback mark.
- **Five tools, five frames to look at.** Four draw the shared frame; Loyalty draws its own. A test of the shared
  frame says nothing about Loyalty.
- The local PostgreSQL has two roles: the tests' own (not a superuser, as in production) and the one `.env` names.
  A database for a sweep is `createdb -O <the tests' role> -T hexa_tpl_test hexa_test`, made by `postgres`.

## Open

- **Closed: `LOYALTY_APP_URL`** (`2026-12-03g`, "Open"; carried by `2026-12-04e` and `2026-12-04f`). The owner set
  it on 4 December. It is a setting of the billing application; nothing in this application waits for it. What was
  seen of it from outside went to the owner in the session's closing message, not here.
- **For the owner**: the pending teammate of 2 December — press Resend once (`2026-12-02`, item 3), if not done.
- Two task cards queued by this piece (above, "Found and not changed"). Neither is started.
- Whatever `2026-12-04e` and `2026-12-04f` list beside these is unchanged.
