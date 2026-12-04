# HexaTech handoff — 4 December 2026, third piece (Card builder's Nightwatch list; three sessions on two cards)

On top of `2026-12-04-hexatech-handoff.md` (the public widgets' query values) and `2026-12-04b-hexatech-handoff.md`
(the three quiet failures), both written this morning by sessions started from the two task cards of `2026-12-03g`.
This piece is from the session and branch of `2026-12-03g` itself (`claude/confident-pascal-r22bor`). Set-up,
baselines and the cloud container's notes are in `2026-12-03c` to `2026-12-03g` and `2026-12-02`; what this piece
adds is under "Cloud container notes".

## The owner's request

"fix the widgets and the three failures too, and deploy, fix builder as well." — said to this session while each of
the two task cards was also running as a session of its own; and the nine open Nightwatch issues of the Card builder
application (`vkolotikov/card-builder`).

## In short

- **The widgets and the three failures are fixed by the two card sessions, and theirs is what is live.** This
  session wrote both fixes as well, found the other sessions only when its own deploy met a `main` that had moved,
  and stood its copies down. Nothing the application runs went to `main` from here. See "Three sessions, two cards".
- **Card builder: the nine issues read, two faults fixed, its suite green.** Both fixes are on that repository's
  `master` and **are not deployed**: its deploy is the owner's press in Laravel Cloud. The record is in that
  repository, which is private; this one is public. See "Card builder".
- **For the next session**: before starting a job that a task card describes, look for a session already doing it
  (the rule is under "Three sessions, two cards" and in `CLAUDE.md`, "Git and deploy").
- **This deploy is documentation only**: this file and four additions to `CLAUDE.md`. See "The deploy".

## Three sessions, two cards

`2026-12-03g` left two task cards. On 4 December at 08:18 UTC both were started as sessions of their own, and the
owner's message above asked this session for the same two jobs. The three worked without knowing of each other:

| Job | The card's session | This session |
| --- | --- | --- |
| The widgets' query values | `claude/nifty-ritchie-jviu4v`: deployed, `main` b98331f, 08:51 UTC | 4c98c65, dropped |
| The three failures | `claude/nifty-dirac-gu3s52`: deployed, `main` 4b9a3ca, 09:43 UTC | e6ec788 to 59e0d52, dropped |

This session had run its full sweeps on its own artifact and was about to push when it fetched `main` once more and
found it at 081e919 instead of 70248d7. From there:

- **The widgets.** Both sessions had written the same change (each value into a variable, `@json` with Blade's own
  flags and `JSON_PARTIAL_OUTPUT_ON_ERROR`). The views in production and their test
  (`tests/Feature/Security/WidgetQueryValueScriptTest`) are the card session's; this branch took them from `main` as
  they are and removed its own `WidgetQueryValuesTest` (the same five cases; it passed on `main`'s views before it
  went, 45 tests). The public widget is not touched a second time.
- **The three failures.** The card session was eight minutes ahead on the same sweeps and its change covers more:
  its id guard is now on eight contact routes (it was on one), two of which this session had not covered
  (`POST guests/{guest}/activities` and `…/tags`, which resolve a model and fail on PostgreSQL for a word), and it
  read the other places that catch a refused statement inside a transaction, which this session had only listed.
  This session told it so (a message between sessions), did not push, and takes its files at the merge.
- **What differs between the two versions, for the record.** Messenger: this session serialised a sender's first
  deliveries with an advisory lock and put the two inserts in savepoints; the card session uses savepoints alone and
  lets the unique indexes decide (`chat_conversations_channel_account_thread_unique` exists, so both hold). The id:
  this session read it in the controller, the card session guards the route with `ValidateCrmRecordId`. One
  difference is visible and harmless: `GET guests/1.5` still shows contact 1 (the page reads its id itself).
- **This session's sweeps, for the record** (PHP 8.5.13). On `main` 70248d7 plus its own ten files: SQLite, 82
  scopes, 8,272 passed, 47 skipped, none failed; PostgreSQL, 8,301 tests, 37 failed, all on the known list; Larastan,
  no errors. On `main` 081e919 plus its seven files, kept ready in case the card session did not ship: SQLite 8,236
  passed, 47 skipped, none failed; PostgreSQL 8,265 tests, 37 failed, all known; Larastan, no errors. They say
  nothing about what shipped: that is the card sessions' own record.
- **What this session read of the card session's deploy** (read-only, with the audit token): `/up` and
  `GET /api/v1/admin/guests/1.5/activities` every half minute from 09:43:53 UTC. `/up` answered 200 at every one of
  eight readings; the contact address answered 200 five times, then 404 from 09:46:30 on. After that
  `guests/undefined/inquiries` and a twenty-digit id each answered 404 "Invalid record ID.". Eleven requests with
  that token in all, every one a read. The branch was then merged with `main` and its tree is `main`'s, file for
  file (b9c9c9a).
- **The pause.** The account's usage limit stopped this session and the card session at about 10:03 UTC, before
  the card session's documentation push. It reset at 13:10 UTC; the owner told this session to continue, this
  session told the other where things stood, and its documentation reached `main` at 13:14 UTC (2e19a35). This
  file went after it, as the two had agreed, so that `CLAUDE.md` was changed by one push at a time.

**The rule this leaves** (also in `CLAUDE.md`): a task card can be started as a session by one press, and the same
job can be asked for in a conversation. Before starting a job a card describes, and again before a deploy, list the
account's sessions and the repository's newest `claude/*` branches; a session already on the job ships it, and the
other says so and stops. `git fetch origin main` straight before the push is the last guard, and it held here.

## Card builder

`vkolotikov/card-builder` is a private repository with its own Nightwatch application ("Card builder") and its own
instructions. What this session did there:

- Read its nine open Nightwatch issues. Six were already fixed in its code, or were the host's, and are closed.
  Two faults were behind the other three; both are fixed on its `master` with tests (bde3f88, f9bee55).
- Ran its checks on `master`: the PHP suite on SQLite and on PostgreSQL, the front-end tests, both builds and the
  browser smoke test pass.
- **Neither fix is deployed.** A push to `master` does not release that application; its release is a manual
  deployment in Laravel Cloud, the owner's. Production was read (read-only) and still gave the old answers at 13:12
  UTC. The open issues (#9, #8, #3, and #10, which is this session's own readings) carry a comment each and stay
  open until production has `master`.

**The record is in that repository: `docs/nightwatch-2026-12-04.md`** — what the faults were, what was measured, the
checks, what its deploy brings, how to see that it is out, and what else is left there for the owner (one task card
is queued for it). It is kept out of this file on purpose: this repository is public, and the state of another
application's production does not belong in it. A session that needs the details reads them there.

## The deploy

By the source-patch recipe (`docs/landing-page-builder.md` §6), documentation only.

- **Artifact**: a worktree from `origin/main` 2e19a35 with three files checked out from the branch: this file;
  `CLAUDE.md` (the newest handoff's name; one sentence on the `@json` rule about `JSON_PARTIAL_OUTPUT_ON_ERROR`;
  the rule "One job, one session" under "Git and deploy"; that this repository is public, under "Secrets"); and
  `2026-12-04b-hexatech-handoff.md` as its own session left it on its branch (7af8ee0: the record of its
  documentation deploy, which `main` was to carry from the next one). Nothing the application runs and nothing a
  test reads. Parity: the artifact's tree is the branch's, file for file.
- **CI**: none is expected, by the workflow's own rule (a push that touches only `docs/**` and `*.md`).
- **Push**: `deploy/handoff-4c` → `main` 2e19a35 → 0a921a8 at **13:27:38 UTC** (`main` read again straight before
  it: still 2e19a35). Read back by content: the three files on `main` are the branch's blobs, and the two trees are
  equal.
- **CI**: none started, as expected (no check run on 0a921a8).
- **Production through the rollout**: **17 of 17 readings**, every half minute from 13:27:45 to 13:36:17 UTC:
  `/up` 200, `api/v1/modules` 200, `/login` 200 naming the same two SPA files (`index-C0FgVaeF.js`,
  `index-MVhQs2gw.css`). After it `guests/1.5/activities` still answered 404: the card session's fix stayed live.
- (These lines were written after that push; `main` carries them from the next deploy.)

The worktree and its branch were removed afterwards and `main` was merged back into the branch; the two hold the
same tree but for these lines.

One thing about this branch's history: its first copy of this file (commit 218276e, pushed at about 13:26 UTC)
described Card builder's faults and the state of its production. That was a mistake for a public repository. The
commit was replaced on the branch (ef58152) before anything went to `main`, and the detail moved to Card builder's
own repository. `main` never held it.

## Cloud container notes (additions)

- Card builder is checked out at `/home/user/card-builder` (a shallow clone); how to install, build and test it in
  this container is at the foot of its `docs/nightwatch-2026-12-04.md`.
- A long sweep and a browser test at the same time roughly double the sweep's time; nothing fails for it.
- Two sweeps at once (SQLite and PostgreSQL) each need their own copy of the tree: in one folder they share the
  compiled views and the test disks under `storage/framework`. A second worktree with `cp -al` of `vendor` does it.
- The cloud environment "HexaTech" now also allows Card builder's production host (the owner approved it on 4
  December), so a session can read it. Every reading of a fault there is an occurrence in its Nightwatch: say so
  on the issue.
- **This repository is public.** A handoff here says what was done to this application. What is wrong with
  another application, or with this one while it is not yet fixed in production, goes into a private place (that
  application's repository, the Nightwatch issue, the session's closing message) and is only pointed at from here.

## Open

- **For the owner, Card builder**: deploy its `master` in Laravel Cloud; then its four open Nightwatch issues can be
  resolved (or say the word to a session: it reads production and closes them). One task card is queued for that
  repository; what it is for is in `docs/nightwatch-2026-12-04.md` there.
- What the two card sessions left for the owner is in their own files: `2026-12-04` ("Left for the owner") and
  `2026-12-04b` ("Found and not changed", "Open").
- Everything `2026-12-03g` lists under "Open" for the owner is unchanged, except its two task cards (done, above)
  and Card builder's unread issues (read, above).
