# Selling the workspaces on their own — runbook

The owner (2026-11-02): customers buy one product at a lower price and get only that product. Later they add the others,
or move to another package. HexaTech Loyalty and HexaTech Content are each sold in three packages; Standard is the
85 € one. Paid yearly, every package costs 15 % less a month. The Appointments plan
(`docs/appointments-workspace.md`, "Selling Appointments on its own") was the first such plan. Since 2026-11-04
(owner: "similar registration for the booking portal, same prices, you can make your own packages, same trial
period, separate registration page") HexaTech Appointments is sold the same way, in three packages at Loyalty's
prices, from `/appointments/register`. Since 2026-11-07 (owner: "a separate portal for AI chat widget + CRM … one portal
which combine these 2 features … sold separately as a module") HexaTech CRM — the website chat widget with its AI
assistant, the live inbox, leads, the pipeline, contacts and tasks, in one workspace at `/crm` (runbook:
`docs/crm-workspace.md`) — is the fourth product, from `/crm/register`, at the same prices. Since 2026-11-09 (owner: "make
it a module sold separately like CRM and also included in the enterprise plan") HexaTech Time Planner — the staff
planner with its AI, at `/time` (runbook: `docs/time-planner-workspace.md`) — is the fifth, from `/time/register`, at the
same prices; the Enterprise plan keeps it through `time_management`. The logic covers all five.

## Packages and prices

The prices are in EUR. Yearly is 12 months less 15 %.

| | Lite | Standard | Pro |
|---|---|---|---|
| Loyalty, a month | 49 | 85 | 149 |
| Loyalty, yearly (a month / a year) | 41.65 / 499.80 | 72.25 / 867 | 126.65 / 1 519.80 |
| Content, a month | 39 | 85 | 149 |
| Content, yearly (a month / a year) | 33.15 / 397.80 | 72.25 / 867 | 126.65 / 1 519.80 |
| Appointments, a month (2026-11-04) | 49 | 85 | 149 |
| Appointments, yearly (a month / a year) | 41.65 / 499.80 | 72.25 / 867 | 126.65 / 1 519.80 |
| CRM, a month (2026-11-07) | 49 | 85 | 149 |
| CRM, yearly (a month / a year) | 41.65 / 499.80 | 72.25 / 867 | 126.65 / 1 519.80 |
| Time Planner, a month (2026-11-09) | 49 | 85 | 149 |
| Time Planner, yearly (a month / a year) | 41.65 / 499.80 | 72.25 / 867 | 126.65 / 1 519.80 |

Two products together cost the sum of the two packages chosen (for example Loyalty Pro + Content Lite is 188 € a
month). Billing sells each product alone and every pair (5 products: 15 plans alone and 90 pairs, 105 in all); there
is no plan of three or more products (that is the full suite), so Plan & products shows adding a third product as "Not
available online yet".

What each package grants is enforced by existing code: the member limit by `PlanLimitGuard` when a member is added,
the team limit when a colleague is invited, campaigns, push and wallet by the routes' `feature:` middleware, and
Content's AI allowance by `ContentAiGate` (`ai_monthly_cost_cents`, a monthly AI budget in USD cents).

| | Loyalty Lite | Loyalty Standard | Loyalty Pro | Content Lite | Content Standard | Content Pro |
|---|---|---|---|---|---|---|
| Members | 500 | 2 500 | 10 000 | — | — | — |
| Team members | 2 | 5 | 15 | 2 | 5 | 15 |
| Locations | 1 | 1 | 3 | 1 | 1 | 3 |
| Email and SMS campaigns, push, Wallet and NFC cards | — | yes | yes | — | — | — |
| Monthly AI allowance | — | — | — | 8 $ | 20 $ | 50 $ |
| Support | email | email | priority | email | email | priority |

| | Appointments Lite | Appointments Standard | Appointments Pro |
|---|---|---|---|
| Team members clients can book (`max_booking_staff`) | 2 | 5 | 15 |
| Staff sign-ins (team members) | 2 | 5 | 15 |
| Locations | 1 | 1 | 3 |
| Support | email | email | priority |

| | CRM Lite | CRM Standard | CRM Pro |
|---|---|---|---|
| Team members | 2 | 5 | 15 |
| Contacts (`max_guests`, carried but not enforced, as for every product) | 1 000 | 5 000 | 20 000 |
| Locations | 1 | 1 | 3 |
| AI chatbot and widget (`chatbot`), live visitors (`engagement`) | yes | yes | yes |
| Monthly AI allowance (`ai_monthly_cost_cents`) | 10 $ | 25 $ | 60 $ |
| Support | email | email | priority |

| | Time Planner Lite | Time Planner Standard | Time Planner Pro |
|---|---|---|---|
| Team members (the people who sign in and plan) | 3 | 10 | 25 |
| The staff planner (`time_management`: day and week, backlog and pool, templates, the full admin's planner endpoints) | yes | yes | yes |
| Monthly AI allowance (`ai_monthly_cost_cents`: plans, reviews, capture) | 5 $ | 15 $ | 40 $ |
| Locations | 1 | 1 | 3 |
| Support | email | email | priority |

The AI allowance is the organisation's one monthly budget (`AiUsageService::budgetStatus`): the website assistant stops
answering and hands every chat to the team when it is used up (the widget's own stop), and the inbox's AI drafts answer
`ai_budget_used_up`. Two products that spend AI (Content, CRM and the Time Planner) **add** their allowances in a pair
(`PlanModules::features`), so Content Pro + CRM Standard has 75 $ and CRM Pro + Time Planner Standard 75 $. When the
allowance is used up the Time Planner plans by its rules and its AI review and capture stop until next month. CRM's packages add no Loyalty switch: a Loyalty Lite +
CRM pair still has no campaigns.

The bookable limit is enforced by `TeamSetup` (the workspace's Setup → Team) when a team member is added or switched
back on: `402 plan_limit` with `limit` and `limit_key`. A smaller package is refused with `over_limit` while more
team members can be booked than it allows. A plan with no `max_booking_staff` (every full customer) has no limit.
The full admin's own Services → Masters screen does not check it; an organisation on modules cannot reach it.

These are the owner's prices of 2026-11-02 (Appointments' of 2026-11-04, CRM's of 2026-11-07, the Time Planner's
2026-11-09, "like CRM") and Claude's proposed limits. Billing's super admin (Plans) can change any
of them; the pages show billing's figures. This application's fallback (`App\Support\PlanModules`, used only when
billing cannot be read) mirrors them.

## Who is on modules, and in which package

`Organization::planModules()` gives the modules an organisation bought, in the order `appointments`, `loyalty`,
`content`, `crm`, `time`. It answers `null` for a full customer, who has the full admin and every workspace. It decides in this order:

1. An operator's mark. `php artisan workspace:appointments <organisation id> --only` puts the organisation on the
   Appointments plan. `--not-only` makes it a full customer whatever billing says (this also overrides Loyalty or
   Content bought alone). `--plan-decides` hands the decision back to billing.
2. Billing's products, when it sent any. The organisation is on modules when every product is a module product
   (`appointments`, `booking`, `loyalty`, `content`, `crm_chat`, `time_planner`) and at least one names a module. Any other product
   (the full suite's `crm`, `chat`…) makes a full customer. This is why Starter (`crm`, `loyalty`) stays a full
   customer, and why HexaTech CRM has its own billing product `crm_chat` rather than `crm` or `chat`.
3. The plan slug, when billing sent no products.

`Organization::planTiers()` gives each bought module's package, read from the plan slug.

**Plan slugs** (`PlanModules::planSlug()`): Standard is the bare name, the others carry their package, and two
products join with a hyphen in the order `appointments`, `loyalty`, `content`, `crm`, `time`, for example `loyalty`,
`loyalty_lite`, `content_pro`, `loyalty-content`, `loyalty_pro-content_lite`, `crm_lite`, `content-crm_pro`, `time_lite`
and `crm_pro-time`. Only that spelling is a module plan.

## What an organisation on modules has

- **Its workspaces only.** The workspaces it bought are always on, and the others are off. Staff land on the workspace
  an operator chose with `--landing` when it is one of them, else on the first in the order above. Sign-in, `/auth/me`
  and the sign-up answer mark each bought workspace `only: true`.
- **No full admin.** Every full-admin address sends staff to their workspace (`fullAdminRedirect`). The access map
  (`AdminAccess`, `AccessMap::productsFor`) answers every other admin endpoint 403 `not_in_plan`. Allowed are the
  `account` product (Plan & products, Team, the caller's own profile) and the products named after the modules
  bought.
- **What a missing module would do stays off.** Without Loyalty there is no member portal, no points, no member
  sign-up, no guest made a member and no request alert on the staff app. Without Content there is no morning email.
  The checks are `holdsModule()` and `lacksModule()`.
- **HexaTech CRM reaches two of the full admin's products.** Its workspace works on the full admin's own chat and CRM
  endpoints (`AccessMap::MODULE_PRODUCTS`: `crm` → `crm` and `chat`), so an organisation on CRM reaches
  `admin/chat-inbox`, `admin/inquiries`, `admin/guests`… besides `admin/crm/*`, and nothing of loyalty, bookings or the
  full admin's settings.
- **HexaTech Time Planner reaches the staff Planner's endpoints.** AccessMap product `time` covers `admin/time/*` and the
  full admin's own `admin/planner*` (tasks, the backlog and pool, templates, day notes), which the workspace works on;
  its settings are the workspace's own `admin/time/settings` (the planner's rows), so it needs nothing of the CRM.
- **In each workspace's Settings**, in place of "Full admin": the other workspaces it bought, then **Team** and
  **Plan & products**. When the plan has ended, the workspace says so and links to Plan & products.
- **SMS.** Loyalty's SMS page connects the venue's Twilio account itself (`PUT admin/loyalty/sms/connection`). It writes
  the same rows as the full admin's Settings → Integrations; the Auth Token is encrypted at rest and never shown back,
  and an empty token keeps the stored one.

## The pages

For staff sign-in and password-free trial registration, see [Web sign-in](web-sign-in.md). The business form, plan and billing checks are shared across sign-in methods.

| Address | What it is |
|---|---|
| `/tools` | **All five tools on one page** (2026-12-04), public: what each is, "From €49 a month" (the catalogue's cheapest package), Start free trial (its sign-up page), See packages (the three packages in place, monthly or yearly) and Sign in. A tool the catalogue does not sell says so and offers no trial. Linked from every product's sign-up page and from the full suite's ("Only need one tool?"). |
| `/appointments/register`, `/loyalty/register`, `/content/register`, `/crm/register`, `/time/register` | Sign-up for that product, one centred card in two steps (2026-11-03): email and password, then name, business name, type of business (tiles, asked only when the address names no industry) and phone with its country code; then the email code. Every trial is of the product's Standard package, monthly; the customer chooses the package in Plan & products. When billing does not sell it yet, the page says so and starts no trial. Since 2026-12-04 the page names the product under the logo, says "Then from €49 a month" under the card and shows the three packages on **See packages** (`?packages=1` opens them from the first paint). |
| `/appointments/login`, `/loyalty/login`, `/content/login`, `/crm/login`, `/time/login` (and `…/forgot-password`, `…/reset-password`) | The same accounts as `/login`. A signed-out visit to `/appointments…`, `/loyalty…`, `/content…`, `/crm…` or `/time…` comes here. |
| `/account/products` | **Plan & products**: the plan and its packages, status, monthly and yearly price. Owners and managers choose a package and pay monthly or yearly ("Choose package and subscribe": a trial, or an ended plan, for which the choice is always open), open Card and invoices (paid, or a trial whose card is saved), add a product in a package, change a product's package, or remove a product from a plan of two. Staff can read it, packages included ("See packages"). `?subscribe=1` opens the choice at once (the workspaces' trial notice). It sits outside every workspace and outside the subscription check, so a plan that ended can be started again. |
| `/billing` (an organisation on modules) | Goes to Plan & products, also after signing in (2026-12-04): billing's own emails ("Choose a plan", "Manage billing") link there, and a tool customer has no full admin's Billing. |
| `/account/team` | **Team**: invite a colleague as manager or staff, change the role, switch someone off or on, send an invitation again. It uses the full admin's team endpoints (`admin/team`, product `account`), so the package's team limit applies. |

The umbrella `/register` and the full admin's Billing page still list only the full plans and the Appointments plan
(Standard), because `/v1/plans` leaves the other module plans to their own pages.

## The endpoints

| Route | Who | What |
|---|---|---|
| `GET /v1/modules` | public | Every module plan (each product in each package and every pair: 105 since 2026-11-09) with its packages, monthly and yearly amounts, currency, trial, features and `available`. Billing's rows are used where it lists them, and the built-in prices otherwise. `available: false` means billing was read and does not sell that plan. |
| `GET /v1/auth/modules` | staff (`auth/modules`, product `account`) | The organisation's modules and packages, plan, subscription status, and for each product the packages it could move to or be added in, with prices. Since 2026-12-04 also each product's three packages on their own (`tiers`: price, year's price, what the package grants), every choice of packages for what the plan holds with the plan it makes and that plan's prices (`choices`), and for an owner or manager in a trial whether a card is already saved (`subscription.card_on_file`; null when billing cannot be asked). |
| `POST /v1/auth/modules/add {module, package}` | owner, manager | Adds a product in a package (Standard when none is named). |
| `POST /v1/auth/modules/package {module, package}` | owner, manager | Moves a product to another package. |
| `POST /v1/auth/modules/remove {module}` | owner, manager | Takes a product off a plan that holds two. Its data stays; adding it again brings it back. |
| `POST /v1/auth/modules/activate {interval, packages?}` | owner, manager | Pays for the plan, `MONTHLY` or `YEARLY`, through Stripe Checkout, back to `/account/products?success=1` (or `?canceled=1`) for a trial and for an ended plan alike. `packages` (`{module: lite|standard|pro}`, each module the plan holds; 2026-12-04) pays in that choice; without it, the plan as it is. Refused: `not_held`, `no_such_package`, `not_available` (billing does not sell that plan), `over_limit` (more members or team than the package allows), `card_on_file` (a trial whose card is saved: nothing is left to pay for). An ended plan starts a new subscription, as the full admin's Billing does. Billing's own refusal is answered in its sentence (`billing_refused`), never as a code. |
| `POST /v1/auth/modules/portal` | owner, manager | Stripe's customer portal (card, invoices, cancelling). |
| `POST /v1/auth/modules/refresh` | owner, manager | Reads billing again after Stripe sends the customer back. |

**Every change** (add, package, remove) moves the subscription to the plan of the new choice through billing's
`change-plan`. The client names a product and a package, never an amount.

| Case | What happens |
|---|---|
| Trial without a card | Billing swaps the plan. The customer pays the new price once they activate. |
| Card-paid subscription | The target plan must have its own Stripe price for the subscription's interval (monthly or yearly); otherwise `not_available`, and nothing changes. Stripe prorates: the difference for the rest of the period is charged or credited on the next invoice. |
| A smaller package than what the organisation holds | Refused with `over_limit` (with the limit and the count) while it has more members or active team members than the package allows. |
| Ended plan | Refused with `subscription_inactive`. The customer uses "Start again" first. |
| Billing does not sell the plan (e.g. `appointments-loyalty`) | Refused with `not_available`, and the page says "Contact HexaTech". |
| No billing application configured (local development only) | The organisation's own row changes. |

## Display currency (2026-12-14)

The suite and product trial pages, `/tools`, `/account/products` and `/billing` default to GBP. A visitor can
choose GBP, EUR or USD at the top. `hexatech.planCurrency` remembers the choice in this browser on this host.
Language, venue currency and the subscription currency are independent.

The plan pickers add `?display_prices=1` to `GET /v1/plans`, `GET /v1/modules` and requests returning an
`auth/modules` state. `Billing\PlanDisplayPrices` adds optional `estimates` keyed by ISO currency on each priced
row. One cached ECB snapshot supplies the rates per response. Convert each monthly or annual total in minor units.
The yearly card divides the converted annual total by twelve for its monthly equivalent. The change to a package
is the difference between converted totals. The original amount and currency remain on the same row for the
exact bill next to the payment action. A missing or stale rate leaves original prices visible with an explanation.
The full suite needs a catalogue response to quote prices. Product packages retain the server's built-in fallback.
No amounts, rates or display currency go to billing or Stripe.

## From trial to subscription (2026-12-04)

The owner's request: "an option to use trial, then buy only this tool … easy, logical to get trial and make a
subscription"; prices stay as billing has them. The path, for each of the five tools:

1. **Find the tool.** `/tools`, or the product's own address. "See packages" shows Lite, Standard and Pro with what
   each includes, before anything is asked.
2. **Start the trial.** The product's sign-up page: 7 days of Standard, no card. The page says what it costs after.
3. **Work in it.** Every workspace says in its frame "Free trial until 11 Dec · See packages" while nobody has paid.
   The notice leads to `/account/products?subscribe=1`.
4. **Subscribe.** Plan & products with the packages open: pick a package, monthly or yearly, "Continue to payment".
   Stripe's page takes the card; during the trial it is charged when the trial ends, not before. Back on Plan &
   products the page reads billing a few times ("Confirming your payment…") until the payment shows, because
   Stripe tells billing a moment after it sends the customer back.
5. **After.** The plan line says the card is saved, the action is Card and invoices, and the workspaces' notice is
   gone.

**A trial that ended.** The workspace cannot open and says so in a sentence with a button to Plan & products; there
the choice of packages is open and cannot be closed, and paying starts the plan again in the package picked (until
2026-12-04 only Standard could be had, and the customer was returned to billing's own page).

How the pieces hold together:

| Piece | Where | Note |
|---|---|---|
| The package cards | `frontend/src/pages/PackageCards.tsx`, rules in `pages/productPackages.ts` | One component for the sign-up pages and `/tools` (dark) and Plan & products (light). Every price and line is the server's: the catalogue's rows, or `tiers`. |
| The choice and its total | `pages/AccountSubscribe.tsx`, rules in `pages/accountProducts.ts` | A card's price is the product's own (`tiers`); the total is the plan's (`choices`). The page sends packages and the period, never an amount. |
| Whether a card is saved | `PlanModulesController::cardOnFile()`, `App\Services\Billing\TrialCard` | Read from billing's active subscription when an owner or manager opens Plan & products, and kept in `SharedCache` until the trial is over, so the sign-in answer knows without asking billing. |
| The trial's end in the sign-in answer | `Organization::openTrialEnd()`, `workspacesPayload()` | `workspaces.<name>.trial_end`, only on modules, only while the trial is ahead and no card is known to be saved. |
| The notice | `workspace/lib/useModuleLinks.ts` `useTrialNotice()` | Drawn by the shared frame's top bar and phone menu (`WorkspaceShell`: Appointments, Content, CRM, Time Planner) and by Loyalty's own frame (`loyalty/overview/OverviewShell`: a pill before the search, a line in the phone's account menu). A new frame draws it from the same hook. |
| A notice that outlived its trial | `accountProducts.trialNoticeIsStale()` | Plan & products reads the sign-in answer again when the plan it just read is paid for and the device still carries a trial's end. |

**Signing up for a module.** Billing's register answers an unknown plan with a Growth trial. The sign-up therefore
first checks that billing lists the plan. If billing is read and does not list it, the sign-up is refused
(`not_available`) before anything is made. The welcome email names the package and links to the product's own
sign-in page.

## Billing handover (the owner, in `hotel-tech-saas`)

The billing side is `docs/billing/2026-11-02-hotel-tech-saas-module-plans.patch`: two commits (`ee8d969`, `ddb4cf1`) on
branch `ccr-71f769f3-l5tyv4` of that repository. This session was refused push access there. The patch contains:

- **Two migrations.**
  - The products `content` (and `loyalty` where a database lacks it).
  - The 15 module plans: each product in each package, and both products in every pair. They are in EUR, with yearly
    amounts at 15 % off, a 7-day trial, their products and features, and the new feature `ai_monthly_cost_cents`.
  - They are **hidden and unpriced**, so nobody can sign up for one or be moved to one yet.
- **`stripe:sync --module-plans --publish`.** It creates each module plan's monthly and yearly Stripe prices, then
  publishes the plans that have them. `--plan=<slug>` limits it to named plans.
- **`SubscriptionService::changePlan` refuses** to move a Stripe-charged subscription to a plan with no price for the
  interval. Before, the local plan changed while Stripe kept charging the old price.

To sell the plans:

1. In a checkout of `hotel-tech-saas` (checked on 3 Nov: it applies on `main` 91bd84d), run:

   ```
   git checkout main
   git pull
   git am <path to hotel-tech-loyalty>/docs/billing/2026-11-02-hotel-tech-saas-module-plans.patch
   git push origin main
   ```

   Laravel Cloud deploys `main`. The two migrations must run before step 2. If that application's deploy commands
   do not include `php artisan migrate --force`, run it once in its Commands tab.
2. In Laravel Cloud, in the billing application's Commands tab, run once:
   `php artisan stripe:sync --module-plans --publish`. It needs that environment's live Stripe key. Each of the
   15 plans should show `Published: customers can now choose this plan.`, and the run ends with `Stripe sync complete!`.
   Running it again is safe: it reuses the prices it made.
3. This application is already deployed. Before step 2, its new pages say the products cannot be bought yet. After
   it, `/loyalty/register` lists the packages with billing's prices.

## Billing handover, 2026-11-04: Appointments' packages

`docs/billing/2026-11-04-hotel-tech-saas-appointments-packages.patch`, one commit (checked on 4 Nov: it applies on
billing `main` 44b3902; this session was refused push access there too). Its migration
`2026_11_04_120000_add_appointments_packages` adds the feature `max_booking_staff`, the products `appointments` and
`booking` where a database lacks them, and 21 hidden, unpriced plans: `appointments_lite`, `appointments`,
`appointments_pro`, and Appointments with Loyalty or Content in every pair of packages. An `appointments` plan that
is already sold (public or priced, for example made by hand in Plans) is left as it is and logged.

1. In a checkout of `hotel-tech-saas`:

   ```
   git checkout main
   git pull
   git am <path to hotel-tech-loyalty>/docs/billing/2026-11-04-hotel-tech-saas-appointments-packages.patch
   git push origin main
   ```

   Laravel Cloud deploys `main` and runs the migration (or run `php artisan migrate --force` in its Commands tab).
2. In the billing application's Commands tab: `php artisan stripe:sync --module-plans --publish`. It prices and
   publishes the 21 new plans and reuses the 15 it priced on 3 Nov.
3. If an `appointments` plan already existed, check it in billing's Plans: price 85 € a month (867 € a year), trial
   7 days, products `appointments` and `booking`, feature `max_booking_staff` 5. The migration does not change a sold
   plan.

Until step 2, `/appointments/register` says Appointments cannot be bought online yet (unless an `appointments` plan is
already public), and adding Appointments in Plan & products says "Not available online yet".

## Billing handover, 2026-11-07: HexaTech CRM's packages

`docs/billing/2026-11-07-hotel-tech-saas-crm-packages.patch`, one commit (made on billing `main` 7607211, which already
holds the patches of 2 and 4 November; this session was again refused push access to `hotel-tech-saas`). Its migration
`2026_11_07_120000_add_crm_packages` adds the product `crm_chat` ("HexaTech CRM") and 30 hidden, unpriced plans:
`crm_lite`, `crm`, `crm_pro`, and CRM with Appointments, Loyalty or Content in every pair of packages, at the sum of the
two, with the two AI allowances added. A plan already sold (public or priced) is left as it is and logged; a hidden,
unpriced one under the same slug takes these terms and keeps only CRM's products. Its test
(`tests/Feature/ModulePlansTest.php`, PostgreSQL 16, checked on a fresh and on a seeded database: 9 passed) counts 66
module plans; a cross-check found no difference between the 30 plans and `PlanModules` (slug, name, prices, products,
features).

Before step 1 it is worth one look at billing's database (Laravel Cloud, its database tab): neither query should return
a row. A sold plan named like a CRM plan would be left as it is, and an inactive `crm_chat` product would stay inactive.

```
select slug, "isPublic", "monthlyPriceId" from plans where slug ~ '(^|-)crm(_lite|_pro)?$';
select slug, "isActive" from products where slug = 'crm_chat';
```

1. In a checkout of `hotel-tech-saas`:

   ```
   git checkout main
   git pull
   git am <path to hotel-tech-loyalty>/docs/billing/2026-11-07-hotel-tech-saas-crm-packages.patch
   git push origin main
   ```

   Laravel Cloud deploys `main` and runs the migration (or run `php artisan migrate --force` in its Commands tab).
2. In the billing application's Commands tab: `php artisan stripe:sync --module-plans --publish`. It prices and
   publishes the 30 new plans and reuses the 36 it priced before.

Until step 2, `/crm/register` says HexaTech CRM cannot be bought online yet, and adding CRM in Plan & products says "Not
available online yet". Full customers have the workspace already (`/crm`, on by default) whatever billing sells.

## Billing handover, 2026-11-09: HexaTech Time Planner's packages

`docs/billing/2026-11-09-hotel-tech-saas-time-planner-packages.patch`, one commit (made on billing `main` 3214b44, which
already holds the patches of 2, 4 and 7 November; this session was refused push access to `hotel-tech-saas`, twice —
the second time after the owner asked for it, so it is the owner's to apply; on 8 Nov 17:50 UTC it still applied
cleanly on billing `main` 9ca597d, a later npm-only security commit). Checked on
PostgreSQL 16, on a fresh and on a seeded database: `ModulePlansTest` 10 passed, billing's whole suite 24 passed and 3
skipped, the migration run twice leaves 105 plans, and a cross-check of the 105 plans against `PlanModules` (slug, name,
price, products, features) found no difference. Its migration `2026_11_09_120000_add_time_planner_packages` adds the
product `time_planner` ("HexaTech Time Planner") and 39 hidden, unpriced plans: `time_lite`, `time`, `time_pro`, and the
Time Planner with Appointments, Loyalty, Content or CRM in every pair of packages, at the sum of the two, with the AI
allowances added and `time_management` in every one. A plan already sold (public or priced) is left as it is and
logged; a hidden, unpriced one under the same slug takes these terms and keeps only these products. Its test counts 105
module plans.

Before step 1 it is worth one look at billing's database (Laravel Cloud, its database tab): neither query should return
a row.

```
select slug, "isPublic", "monthlyPriceId" from plans where slug ~ '(^|-)time(_lite|_pro)?$';
select slug, "isActive" from products where slug = 'time_planner';
```

1. In a checkout of `hotel-tech-saas`:

   ```
   git checkout main
   git pull
   git am <path to hotel-tech-loyalty>/docs/billing/2026-11-09-hotel-tech-saas-time-planner-packages.patch
   git push origin main
   ```

   Laravel Cloud deploys `main` and runs the migration (or run `php artisan migrate --force` in its Commands tab).
2. In the billing application's Commands tab: `php artisan stripe:sync --module-plans --publish`. It prices and
   publishes the 39 new plans and reuses the 66 it priced before.

**Step 1 is done** (9 Nov): when the owner asked again, the session was given push access; the commit went onto billing
`main` 9ca597d as **41fec6a** and was pushed (billing's suite on PostgreSQL 16 first: 24 passed, 3 skipped on a fresh
database, `ModulePlansTest` 10 passed on a seeded one). Step 2 is the owner's (Laravel Cloud's Commands tab).

Until step 2, `/time/register` says HexaTech Time Planner cannot be bought online yet, and adding it in Plan & products
says "Not available online yet". Full customers on Enterprise have the workspace already (`/time`), whatever billing
sells.

## Known limits (2026-11-02, updated 2026-11-04 and 2026-11-07)

- **All three products** have no billing plan; a customer who wants all three is sent to the full suite.
- **Changing monthly to yearly on a paid plan** is done in Stripe's customer portal (Card and invoices), where the
  owner's Stripe portal settings allow it. Plan & products asks monthly or yearly only when paying for a trial or
  starting a plan again.
- **Links into the full admin** from inside a workspace (for example campaign results) send a customer on modules back
  to its workspace.
- **The trial notice of somebody who is not an owner or manager** stays until the trial's end date even after a card
  is saved, unless they sign in again or an owner has opened Plan & products since (that is when the card is read).
  It says "Free trial until …", which is still true; it stops saying anything once the date has passed.
- **A plan of two products** shows each product's own package prices on the cards and the plan's price as the total;
  the catalogue prices every pair at the sum of its two, so the two agree. If billing ever discounts a pair, the total
  is right and the cards are the products' prices alone.
- **The Appointments plan's staff** can pay for and restart their plan themselves on Plan & products, and manage their
  team on Team. Before 2026-11-02, HexaTech did this for them.

## Rules the code keeps (and the tests that keep them)

- `tests/Unit/Support/PlanModulesTest.php`: slugs, packages, prices (yearly 15 % less), features, Appointments' packages,
  CRM's (`crm_chat`, the AI allowances adding up).
- `tests/Feature/AdminAccess/TimeModuleAccessTest.php`: the Time Planner's own product, full customers keeping it, the
  workspace, landing, `time` (its own endpoints and the staff Planner's) reached and nothing else, `workspace:time`.
- `tests/Feature/AdminAccess/CrmModuleAccessTest.php`: CRM's own product, Starter and Growth staying full customers, the
  workspace, landing, `crm` + `chat` reached and nothing else, `workspace:crm`.
- `tests/Feature/Appointments/Setup/SetupTeamEndpointTest.php`: the bookable team members limit.
- `tests/Feature/AdminAccess/PlanModulesAccessTest.php`: workspaces, landing, access (Team included), loyalty off
  without the module, the operator's mark, the commands.
- `tests/Feature/Auth/PlanModulesControllerTest.php`: the catalogue (105 plans), Appointments' sign-up, Plan & products, adding in a package,
  changing package, removing, the limit guard, yearly payment, paid and unpriced plans, module sign-up, `/v1/plans`
  filtering. Since 2026-12-04: `tiers` and `choices`, paying in a chosen package (also for an ended plan), the
  return addresses, a saved card (`card_on_file`, the second payment refused, billing not asked), billing's refusal
  as a sentence, and `workspaces.<name>.trial_end` in the sign-in answer until a card is saved.
- `tests/Feature/LoyaltyWorkspace/SmsConnectionTest.php`: the Twilio account from the workspace; the token is never
  answered or audited.
- Frontend: `workspace/lib/landing.test.ts`, `lib/api.refusals.test.ts`, `pages/productSignup.test.ts`,
  `pages/AccountProducts.test.tsx`, `pages/AccountTeam.test.tsx` and `pages/Login.product.test.tsx`.
  Since 2026-12-04 also `pages/productPackages.test.ts`, `pages/PackageCards.test.tsx`, `pages/Tools.test.tsx`,
  `workspace/trialNotice.test.tsx` and `loyalty/overview/trialNotice.test.tsx` (the notice in each frame, and what
  Loyalty says about a plan that is not active).
- Billing: `tests/Feature/ModulePlansTest.php` in `hotel-tech-saas` (PostgreSQL). It covers the 105 plans (with the
  2026-11-04, 2026-11-07 and 2026-11-09 patches), the features, `stripe:sync --module-plans` and the change-plan guard.
