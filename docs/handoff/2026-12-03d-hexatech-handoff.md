# HexaTech handoff — 3 December 2026, fourth session (the `minimatch` advisory in CI's dependency audit)

The same day's fourth piece of work, on top of `2026-12-03c-hexatech-handoff.md` (the framework advisory),
`2026-12-03b-hexatech-handoff.md` (the rest of the required-columns scan) and `2026-12-02-hexatech-handoff.md`
(accounts; billing's fixes still wait on its branch for the owner's go-ahead). Branch
`claude/confident-pascal-r22bor`, the same session as `2026-12-03b`. The deploy recipe is
`docs/landing-page-builder.md` §6. Set-up, test baselines and the cloud container's notes are in `2026-12-03c` and
`2026-12-02`; what this session adds to them is under "Cloud container notes".

## The owner's request

"fix the minimatch too and deploy" — the last red step of CI's "Dependency audit" job, which `2026-12-03c` looked at
and left open because it was not asked there.

## In short

- `frontend/package-lock.json` moves **one package**: `minimatch` 11.0.5 → **11.0.10**. Three lines (its version,
  its address, its integrity). `frontend/package.json` is unchanged (its override `^11.0.5` already admitted it).
- All five steps of the audit job pass here on the new lock.
- **Nothing that ships changes.** `minimatch` is reached only by the lint tools. Built from `main`'s lock and from
  the new one on the same machine, the SPA is the same byte for byte, so no rebuilt SPA was committed.
- The new version's code was read against the old one before it shipped (below).

## What the finding was

CI's job "Dependency audit", step "SPA build tools have no high or critical advisories"
(`cd frontend && npm audit --audit-level=high`), failed on `main` cd47104 — and on every commit before it, hidden
until this morning behind the framework's advisory one step earlier:

`minimatch` 7.4.0 – 11.0.7, one finding of severity high made of three advisories:
[GHSA-cf2h-pxjq-68xw](https://github.com/advisories/GHSA-cf2h-pxjq-68xw) (quadratic compile time for long wildcard
patterns), [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4) (`minimatch.escape()` matches
more or less than the literal input) and
[GHSA-hqmv-qgp3-jx75](https://github.com/advisories/GHSA-hqmv-qgp3-jx75) (the pattern cache keeps large expansions).

Who uses it here (`npm ls minimatch`): `eslint` → `@eslint/config-array`, and `typescript-eslint` →
`@typescript-eslint/typescript-estree`. That is the lint step (`npm run lint`), on a developer's machine and in CI,
matching this repository's own file names against this repository's own patterns. It is in no production package
(`npm audit --omit=dev` was already clean) and not in the Vite build. So nothing a visitor reaches was open; the fix
is for the audit job, and for the lint tools.

## What was changed

- `frontend/package-lock.json`: `minimatch` 11.0.5 → 11.0.10 (the fixed range starts at 11.0.8; 11.0.10 is the
  newest, published 30 November). Its own two dependencies (`brace-expansion`, `@isaacs/nonrecursive-glob-match`)
  are the same in both versions, so nothing else in the lock moves.
- `CLAUDE.md`: the pointer to this handoff, and three lines under "Git and deploy" (how an npm lock fix is made, and
  the control build that says whether it reaches what ships).
- This handoff, and the copy of `2026-12-03b-hexatech-handoff.md` that holds its second deploy's record (written on
  the branch after that push, so `main` did not have it yet).
- **No application code, no frontend source, no migration, no test, no built file.**

**How the lock was made** (to repeat it): on Node 24, the version the audit job runs
(`PATH=/opt/node24/bin:$PATH` in the cloud container; npm 11.19.1) — `cd frontend && npm ci`, then `npm audit fix`
(never `--force`). `git diff` is three lines. The container's default `node` is 22 with npm 10; the lock was not
written with it.

## The new version, read before it shipped

Both archives were taken from the registry (`npm pack minimatch@11.0.5 minimatch@11.0.10`) and unpacked side by
side, nothing run from them:

- The registry's integrity for 11.0.10 is the one in the lock; its maintainer and repository are the package's own
  (`isaacs/minimatch`). 37 files in both.
- `package.json`: the same two dependencies, the same `prepare` (its own build tool, which npm does not run for an
  installed dependency), no install script. Only its release and test scripts differ.
- The code differs in `escape.js`, `unescape.js` and `index.js`, and in what the three advisories name: a leading `#`
  or `!` is escaped (and read back); the cache of compiled patterns is bounded by weight and keyed by the options;
  the compile step. A search of both versions finds nothing that reads a file, opens a connection, starts a process
  or evaluates text; the one environment variable read is its own test switch, in both.

## Does it reach what ships: the control build

A lock file is a frontend file, and the recipe says a frontend change ships with a fresh build. So this was measured
rather than assumed:

| Build, same container | `frontend/dist` (564 files), `public/spa`, `resources/spa-shell` |
|---|---|
| `main` cd47104 as it is (`minimatch` 11.0.5), Node 24 | the control |
| the artifact (`minimatch` 11.0.10), Node 24 | **identical to the control, byte for byte, all three folders** |
| `main` as it is, Node 22 | identical to the control |

So the change alters no built file, and **no rebuilt SPA was committed**: the tracked build stays the one of
2 December (`9a18160`), and no frontend source has changed on `main` since it.

One thing seen on the way, not caused by this change and left as it is: a fresh build in this container does not
give the tracked build's file names. Masking the hash in names and references, 561 of the 564 files are the same; the
other three are `stats.html` (the bundle report) and two chunks, `Scan-*.js` and `index-*.js`, the same size in both
builds, that differ only in the **order** of the Scan page's imports (the QR reader's chunk before or after `Card`
and `TierBadge`, and the same order in the page's preload list). The same code in another order; every other name
follows from those two. It is not the Node version (22 and 24 build the same here). Laravel Cloud builds the SPA
itself in any case — production serves `index-C0FgVaeF.js`, neither the tracked name nor this container's.

## Checks

- The audit job's steps, on the artifact:

  | Step | Before | After |
  |---|---|---|
  | `composer.json` and `composer.lock` agree | passes | passes |
  | PHP packages have no known advisories (`composer audit --locked`) | passes | passes |
  | SPA production packages (`npm audit --omit=dev --audit-level=low`) | passes, 0 | passes, 0 |
  | **SPA build tools (`npm audit --audit-level=high`)** | **fails: `minimatch`, 1 high** | **passes, 0** |
  | Root build tools (`npm audit --audit-level=high`) | passes, 0 (skipped in CI behind the failure) | passes, 0 |

- The lint step, the one thing that uses the package: `npm run lint` — "Lint regression check passed; 1375 legacy
  diagnostics remain", the baseline of 2 December, none new.
- `npx tsc -b` clean. **Vitest 517 files / 7,711 tests**, all passed (the baseline of 2 December). `npm run build`
  succeeds (and gives the control's files).
- PHP on the artifact, with `vendor` on the framework `main` locks (13.45.0): the scoped sweep on SQLite —
  **8,196 passed, 45 skipped, none failed** (82 runs), the day's baseline. PostgreSQL was not run again: nothing PHP
  reads was changed, and CI's PostgreSQL 18 job is green on `main` cd47104.

## Deploy (3 December)

- By the source-patch recipe on `origin/main` **cd47104**: four files, one added, three changed, none deleted —
  `frontend/package-lock.json`, `CLAUDE.md`, this file and `2026-12-03b-hexatech-handoff.md`; parity: the
  artifact's tree equals the branch tip, file for file (the whole tree). No migration, and no built file (above).
- Production before the push, read only (12:39 UTC): `/login` names `spa/assets/index-C0FgVaeF.js` and
  `index-MVhQs2gw.css`. Cloud will build the SPA again from the same source and a lock that builds the same files, so
  **nothing a visitor or an API caller can see is expected to change**; a changed entry name would be a finding.
- This deploy therefore has no "live by content" check of its own. What can be checked from here is that `main`
  holds the commit, that CI's audit job is green on it (the job's purpose), and that production serves as before
  once Cloud has had its usual minutes. Whether Cloud's own build of it succeeded is shown only in the Laravel Cloud
  dashboard: GitHub records no deployment status for this repository.
- Production **1c431d4**, pushed 12:41 UTC (`cd47104..1c431d4`).
- **CI on 1c431d4** (https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/47108095743): **all eight jobs
  green.** The audit job had failed on `main` since 2 December, on this finding (`2026-12-02-hexatech-handoff.md`,
  "seven of eight checks green"). It now passes each of its five
  steps ("SPA build tools have no high or critical advisories" and, no longer skipped, "Root build tools…" among
  them); the SPA on Node 24 and 26 (install from the new lock, lint, tests, build), the three SQLite shards, Larastan
  and PostgreSQL 18 (only known failures) pass.
- Production, read only, every half minute from 12:41 to 12:50 and again at 12:59: `/login` 200 naming the same
  `index-C0FgVaeF.js` and `index-MVhQs2gw.css` as before the push (both load, 315,058 and 521,658 bytes), `/up` 200,
  the workspace's members 200 with the tiers in the order of their ids — never an error through Cloud's build.
  Then `/`, `/register`, `/crm`, `/loyalty`, `/time`, `/account/team`, `/activate` 200; the admin's members, tiers,
  rooms, reservations and widget settings 200; `api/v1/modules` 200; `hexa-academy` 200 with no `rp-` marker. As
  expected, nothing served changed. No write was sent to production.
- The branch was brought up to main by a merge (`2c4bf25`); the trees are the same. **The next source patch's
  baseline is `origin/main` 1c431d4**, the merge-base of the branch.
- The copy of this file `main` holds ends before these lines (they were written after the push); the branch's is
  the whole one.

## Cloud container notes (additions to those of `2026-12-03c` and `2026-12-02`)

- **Node**: `/opt/node24/bin` (24.22, npm 11.19) beside the default 22 (npm 10.9). CI's audit job runs 24, the SPA
  job 24 and 26. Put 24 first on `PATH` for anything that writes `frontend/package-lock.json`.
- **`vendor` after a merge of `main` that moves `composer.lock`**: run `scripts/prefill-composer-cache.py` and
  `composer install` again before testing (this session's `vendor` was still on 13.40.0 after merging the
  framework upgrade).
- **A second worktree for a control build** needs no `vendor`: `git worktree add --detach ../Hexa-Tech-control
  origin/main`, `npm ci`, `npm run build`, `diff -rq` against the other build's three folders, then
  `git worktree remove --force`.
- **Reading an npm package before it ships**: `npm pack <name>@<old> <name>@<new>` into an empty folder, `tar -xzf`
  each into its own, `diff -rq`; run nothing from them.
- `scripts/test-pg.sh` wants only `DB_HOST`, `DB_PORT`, `DB_USERNAME` and `DB_PASSWORD` exported — never the whole
  `.env` (`2026-12-03b`, "Checks").

## Open

- Billing (`hotel-tech-saas`): the fixes of 2 December wait on `claude/ecstatic-albattani-khij7a` for the owner's
  go-ahead to deploy.
- The three decisions of `2026-12-03b-hexatech-handoff.md` (a room's price refused when emptied; a reward's or an
  offer's `applies_to` kept; a tier's grace period and window kept), if the owner wants one the other way.
- Nightwatch: still no connector in a cloud session.
- The tracked build's file names against a fresh build's (above): harmless, and Cloud builds its own; the next
  release with a frontend change commits a fresh build anyway.
