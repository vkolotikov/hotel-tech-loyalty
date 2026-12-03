# HexaTech handoff — 3 December 2026, a second session on the `minimatch` item (nothing deployed)

**This file is on the branch `claude/sweet-wozniak-fq2ukk` only.** `main`'s newest handoff is
`2026-12-03d-hexatech-handoff.md`, and `CLAUDE.md` points there; this note adds to it and replaces nothing. It can
ride the next deploy (then the pointer moves with it) or stay here.

## What happened

Two sessions were given the same job on the same morning: the last red step of CI's "Dependency audit" job
(`minimatch` 11.0.5 in `frontend/package-lock.json`). The session of `2026-12-03d` (`claude/confident-pascal-r22bor`)
pushed first: **`main` 1c431d4, 12:41 UTC**. This one was testing its own artifact on cd47104 at that minute; the
fetch the recipe asks for before a push showed that `main` had moved, and that **its `frontend/package-lock.json` was
this session's, byte for byte** (the same three lines, the same `integrity`). So this session pushed nothing to
`main`: there was nothing left to deploy, and a push of notes alone would have been a production deploy for no
change. Its worktree was removed and its two local commits dropped; the branch is `main` plus this file.

What the fetch before the push is for: without it the push is refused at best, and at worst a session "fixes" the
refusal by force. Fetch, and read what moved, every time.

## The job, as `main` now has it

- CI on **1c431d4** (https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/47108095743): **"Dependency
  audit" green, every step** — `composer.json` and `composer.lock` agree, PHP packages, SPA production packages,
  **SPA build tools** (red on cd47104), and root build tools (skipped behind it until now). The SPA on
  Node 24 and on Node 26, the three SQLite shards, Larastan and PostgreSQL 18 are green ("CI's last job" below).
- Against cd47104 that commit changes four files, not two: `frontend/package-lock.json`, the new `2026-12-03d`,
  `CLAUDE.md` (the pointer and three lines on how an npm lock fix is made) and `2026-12-03b` (its after-deploy copy).
  No source, no migration, no built file.
- Production, read only, two minutes before that push (12:39 UTC) and eight after (12:49): the admin shell names the
  same 18 files both times (entry `index-C0FgVaeF.js`, 315,058 bytes, and `index-MVhQs2gw.css`); `/up`, `/login` and
  `api/v1/modules` 200; `sites.hexa-tech.uk/hexa-academy` 200, its kit stylesheet 200, no `rp-` marker in either.
  Nothing a visitor is served changes with this commit, so none of this says that Cloud's own build of 1c431d4 has
  finished — only that production serves as before. That is in the Laravel Cloud dashboard.

### CI's last job

"PHP 8.5 on PostgreSQL 18 (only known failures allowed)" on 1c431d4 finished **green at 12:58 UTC**, so **all eight
jobs of that run are green** (on cd47104 seven were, and the audit job red). No PHP file differs between cd47104
and 1c431d4. `main` was still 1c431d4 at 12:59.

## What this session checked on its own, and where it agrees with `2026-12-03d`

Made independently on Node 24.22.3 with npm 11.19.1 (`/opt/node24/bin`), on cd47104 and on a deploy artifact from a
fresh `npm ci`:

- `npm install` leaves the lock as it is; `npm audit fix` changes one package, three lines. The same lock.
- The audit job's five steps pass; neither npm lock has a finding of any severity left.
- `npx tsc -b` passes; **Vitest 517 files, 7,711 tests, all passed**; `npm run lint` "1375 legacy diagnostics
  remain"; `npm run build` succeeds.
- The build is the same 564 files, byte for byte, with the old lock and with the new one.
- Both published packages read side by side; each one's sha512 is the lock's `integrity` for it.

All of that is `2026-12-03d`'s finding too. Three things are not in it:

1. **The lint step sees the same thing under both versions.** `npm run lint` refuses only a *new* diagnostic, so a
   glob library that suddenly matched fewer files would pass it in silence — and lint is the one step that uses this
   package. ESLint was run on `src` under 11.0.5 and under 11.0.10 and every diagnostic compared: **1,922 files and
   1,375 diagnostics under each, the same line for line** (file, line, column, rule, severity, message). How, for the
   next change to a lint tool: two trees (`git archive HEAD frontend | tar -x -C <folder>` for the old lock, `npm ci`
   in each), ESLint's own API in each (`new ESLint({ cache: false }).lintFiles(['src'])`), one line per diagnostic,
   sorted, `diff`. Replace each tree's own folder name first: the React compiler's messages carry the file's full
   path, and 412 lines differ by nothing else.
2. **Two changes in 11.0.6 – 11.0.10 that the advisories do not name**, read from the same diff: a path portion with
   more than 256 extglobs is now refused ("pattern has too many extglobs", a `TypeError`), and brace expansion keeps
   an escaped backslash escaped and expands a numeric range inside `!(…)`, `*(…)` or `+(…)`. `eslint.config.js`
   names `dist` and `**/*.{ts,tsx}`, and our own code never calls `minimatch`; the comparison above is the proof
   that neither changes anything here.
3. **`npm audit signatures` cannot be asked from the cloud container**: the host of Sigstore's keys answers 403
   through its proxy. What can be checked is the file itself: `npm pack <package>@<version>`, then
   `openssl dgst -sha512 -binary <file> | base64 -w0` against the lock's `integrity`.

Not run here: the PHP suites (no PHP file, package or test input changed; no test reads the SPA's lock or this
folder) and Node 26 (the container holds 22 and 24). CI ran both on 1c431d4.

## Two open items `main`'s handoffs do not hold

`2026-12-03c` on `main` is the copy from before its own push. What the third session wrote afterwards — the commit,
the live checks of the framework upgrade, CI's answer — is on its branch, **`claude/bold-allen-gusgu7` e6b931a**, and
with it two open items that `2026-12-03d`'s list does not carry:

- **The audit log's next row**: the first staff action after 3 December 11:12 UTC should carry that person's own
  public address (`GET admin/audit-logs?per_page=5`), not one of Cloudflare's and not a private one. It is the
  direct reading of what `trustProxies(at: '*')` means on 13.45.0; the rate-limit test of that session says it will.
- `RewardCancellationConcurrencyTest` leaves 4 committed points lines (and its member) in the PostgreSQL test
  database each time it runs. CI does not meet it; a second run on the same database does.

Neither was looked at by this session. The next deploy that touches documentation should take that copy of
`2026-12-03c` with it.

## Open

- The two items above, and everything under "Open" in `2026-12-03d`.
- `2026-12-03c` on `main` still lists `minimatch` under its own "Open"; `2026-12-03d` supersedes it.
