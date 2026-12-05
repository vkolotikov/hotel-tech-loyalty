# HexaTech handoff — 4 December 2026, eighth piece (two faults, and an email from a landing page)

On top of `2026-12-04g-hexatech-handoff.md`. Session "confident-pascal", branch `claude/confident-pascal-r22bor`.
Set-up, baselines and the cloud container's notes are in `2026-12-03c` to `2026-12-04g`.

## The owner's request

> Please fix all faults.

The two that `2026-12-04g` listed under "Found and not changed" and queued as task cards. The same message asked
for work on the marketing websites: calls to action, the packages and "some this trial sign up form or something
inside the landing page of each of these new products". That is another repository's job
(`vkolotikov/hexa-tech-websites`, private) and is recorded there; the one piece of it that is this application's
is §3.

## In short

- **A workspace no longer opens scrolled down.** HexaTech Content opened 110 px down for a new organisation, its
  top bar and the trial notice out of sight. The cause sat in five frames; it is fixed once, for all five (§1).
- **A signed-out page no longer asks for the subscription.** Every public page (sign-in, a tool's sign-up, the
  list of tools) asked once a minute and got a 401 each time (§2).
- **A tool's sign-up page takes the email a landing page hands over** (§3), so a form on a website can start the
  trial without the visitor typing the address twice.
- One deploy, frontend only. See "The deploy".

## 1. A page that takes the focus is not scrolled to

After a route change, a frame hands the keyboard's focus to its page (`<main tabIndex={-1}>`) when nothing else
holds it: the link that led there is gone with the page it was on. The call was a bare `focus()`. A focused
element taller than the window is scrolled to the window's top by the browser, so everything the frame draws
above the page went out of sight: the top bar and, for a brand that is not set up yet, the notice under it (110 px
together). Content showed it at once because it redirects on arrival; Appointments, CRM, the Time Planner and
Loyalty's older frame carried the same lines and showed it wherever a page changed with the focus on nothing
(a redirect, the browser's Back).

- `frontend/src/workspace/lib/pageFocus.ts`: `focusPage()` (pure: only when the body holds the focus, always
  `{ preventScroll: true }`) and the hook `usePageFocus(main, pathname)`.
- The five frames call the hook: `AppointmentsShell`, `ContentShell`, `CrmShell`, `TimeShell`, `LoyaltyShell`.
  Loyalty's current frame (`overview/OverviewShell`) never had the effect; its "skip to content" button and its
  settings link still scroll to the page, as a person who presses them means.
- `pageFocus.test.ts` reads every source file: no frame keeps a copy of the old lines, and exactly these five use
  the hook. A sixth frame copies neither.

## 2. Who asks for the subscription

`useSubscription()` is called on every route: the full admin's assistant is mounted beside the router and asks
before it looks for a session. The hook left out only a signed-in loyalty member; with nobody signed in it asked
`GET /v1/auth/subscription`, got 401, and asked again every minute while the page stayed open. Harmless to the
visitor, but a failed request and a console error on every public page, and noise in the logs.

- `asksSubscription(storage)` in `frontend/src/hooks/useSubscription.ts`: the question is asked only where the
  request would carry a session (`storedSessionToken`, the reader the API client itself uses) and the session is
  not a member's. Where the storage cannot be read at all, the request still decides, as before.
- Signing in inside the page (no reload) starts the question: the components that call the hook are drawn again
  when the session is stored. Watched in a browser, below.

## 3. An email handed over by a landing page

A website's form sends the visitor to `/<tool>/register#email=<the address, URL-encoded>` (`/register` too).
The sign-up page puts it in the email field, moves the focus to the password, and takes the fragment out of the
address bar.

- **In the fragment, never the query string.** A fragment does not leave the browser; `?email=` would be written
  into access logs, analytics and every referrer the page sends afterwards.
- `emailFromFragment(hash)` in `frontend/src/pages/productSignup.ts` (pure, tested): one address of at most 254
  characters, lowercased, with no space, quote or angle bracket in it; anything else is dropped and the page
  opens as it always did. The value only ever becomes the text of the field. React escapes it, and it is sent
  nowhere until the person presses the button.
- Only the sign-up pages read it (`Login.tsx`, where `pathToView()` says `trial`). A sign-in page ignores it.

For a website's author: the form's field carries no `name`, so that a browser without script submits no address
in the query string; the script builds the link above. Nothing else is accepted in the fragment.

## Tests

- New: `workspace/lib/pageFocus.test.ts` (5), `hooks/useSubscription.asks.test.ts` (4), and two cases in
  `pages/productSignup.test.ts` ("an email handed over by a landing page").
- Frontend whole: `tsc -b` clean; Vitest **525 files, 7,779 tests**; lint passes (1,375 legacy diagnostics).

## Seen in a browser

A local Content trial (PostgreSQL, a database of its own), Chromium at 1440 × 900, the same script on the code
before and after:

| | before | after |
|---|---|---|
| `/content` on arrival: `window.scrollY` | 110 | 0 |
| the trial notice's top edge | −100 px (out of sight) | 10 px |
| where the focus is | the page | the page |
| `/tools`, `/login`, `/content/register` signed out: subscription asked | once each, 401 | not at all |
| `/content` signed in: subscription asked | once, 200 | once, 200 |

And signing in on `/content/login` without a reload: no question before, one (200) straight after.

The hand-over, on the same local set-up: `/crm/register#email=Anna.Owner%2Bcrm%40Studio.Example` opened with
`anna.owner+crm@studio.example` in the field, the focus in the password and `/crm/register` in the address bar;
a value that is not an address left the field empty; `/crm/login#email=…` ignored it.

## Sweeps

On the deploy's artifact (a worktree of `origin/main` 5eb7c06 with this change list):

| Sweep | Result |
|---|---|
| SQLite, `scripts/test-php.sh` | 83 scopes, **8,338 passed**, 46 skipped, 0 failed |
| Frontend, `npx tsc -b && npm run lint && npx vitest run` | clean; 525 files, **7,779 tests**; lint passes |
| PostgreSQL, Larastan | not run again here: see below |

No PHP file, migration or view is in the change list (twelve files under `frontend/src`, this handoff and the
pointer in `CLAUDE.md`), and both ran on this `main`'s PHP a few hours earlier (`2026-12-04g`: PostgreSQL 8,366
ran, 38 failed, all on the list; Larastan no errors). CI runs both again on the push. The SQLite sweep ran
because several PHP tests read `frontend/src` and the built shell.

## The deploy

- `main` 5eb7c06 → **6cfa793** (source a369e01, build 6cfa793), 4 December, about 21:35 UTC. Twelve files under
  `frontend/src`, this handoff and the pointer in `CLAUDE.md`; no PHP, no migration.
- The guard: the account's sessions listed (this one alone at work), the newest `claude/*` branches read, `main`
  fetched straight before the push and unmoved.
- Live by content: the shell names a new bundle (`index-C5liKmxX.js`; Cloud builds its own, so not the name the
  artifact carried) and the old one (`index-DgWbby_2.js`) answers 404; a chunk `pageFocus-….js` carries
  `preventScroll`, and no workspace's chunk keeps the old effect.
- Live in a browser, signed out, nothing submitted: `/crm/register#email=…` opened with the address in the field,
  the focus in the password and the fragment gone from the address bar; a value that is not an address was
  ignored, and so was the fragment on `/crm/login`. `/tools`, `/login` and `/content/register` asked for no
  subscription.
- Not seen live: a workspace opening at its top, which needs a signed-in session (seen on the local build, above).
- CI run 47430173284 on 6cfa793: all eight jobs green.

## Cloud container notes (addition)

- **The container can be replaced between two turns** (it was, at about 21:13 UTC: `uptime` said seven minutes).
  The checkout, the scratchpad and the databases' files stay; nothing that was running does. PostgreSQL is started
  again with `service postgresql start`; a local server, Vite and any background run are gone. Check `pg_isready`
  before a sweep rather than reading "connection refused" as a failure of the tests.

## Open

- **For the owner**: the pending teammate of 2 December — press Resend once (`2026-12-02`, item 3), if not done.
- The two task cards of `2026-12-04g` are done by this piece and withdrawn.
- The websites' free-trial section (calls to action, the packages, the email form that uses §3) is the other
  repository's: `vkolotikov/hexa-tech-websites`, branch `claude/trial-module-2026-12-04`, file
  `shared/trial/README.md`. Built and checked there on the tools' pages of two sites in six languages and pushed;
  **not published**: websites are published from the owner's machine, not from a cloud session, after the steps
  that README lists ("Before it is published").
- Whatever `2026-12-04e` to `2026-12-04g` list beside these is unchanged.
