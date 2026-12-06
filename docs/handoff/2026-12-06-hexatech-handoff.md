# HexaTech handoff — 6 December 2026 (CRM round 6: the home screen, Settings at full width, FDS Cards' details)

On top of `2026-12-05b-hexatech-handoff.md`. Session "kind-fermat", branch `claude/kind-fermat-s737hn`. Set-up,
baselines and the cloud container's notes are in `2026-12-03c` to `2026-12-04g`; the CRM's own history is in
`docs/crm-workspace.md`.

## The owner's request

> Improv design of settings and logic how details filled, make full width easier to understand for users, modernize.
> 2. fill or improve details for our brand FDS cards to achieve best result. 3. need much modern, animated,
> interesting, interactive valuable home screen of crm, full width, make something what makes users open it more often
> to see nice design and some animations or smth., KPI and usefull info. Some modules can be like in main app home
> screen or smth.

## What was done

| Piece | Where it is written up | Stands |
|---|---|---|
| 1. Settings at full width, the business profile as one editor | `docs/crm-workspace.md` "Round 6: Settings and the business profile editor" | Deployed |
| 2. FDS Cards' details | below (data on production, no code) | Done |
| 3. The home screen | `docs/crm-workspace.md` "Round 6: the home screen" | Deployed |

The rules a coder needs are two bullets at the end of CLAUDE.md's "CRM-workspace code rules".

### 3. The home screen (`/crm`)

Modules in `frontend/src/crm/today/`, each with its own loading and failure state: a hero (the day, the greeting, a
ticking clock, the place and its weather, "since your last visit", the day's three chips, the ring of your own day),
six figures of a period (7, 30 or 90 days, each with its move against the period before and its days as a line),
"Needs you now", "Live now", the open pipeline, Momentum (a chart of the period), Highlights that take turns, the
team's activity, new leads and the week's website chat. It lays itself out on its own width, from a phone to a
2000-pixel screen, and every motion stops for a device that asked for less.

The period's figures are one read, `GET /v1/admin/crm/home` (`App\Services\Crm\CrmHome`): every figure follows a
definition the CRM already has, a day is the venue's, and a highlight is answered only when its figures carry it.
The page works out nothing but a change, a share and a rate from two of the server's counts.

### 1. Settings (`/crm/settings`)

The page uses the screen's width, each section at a measure that suits it. "Business & email" is four parts kept
in the address (`?part=`): the business profile, the email assistant, what the writer learned, the mailbox, each
with how far it is beside its name. The profile is one editor in place of the wizard: every field in sight in three
groups, nothing saved until Save (which sends only what changed, with the revision it started from), an unsaved
change asks before leaving, an AI suggestion never changes a field by itself. New on the server: a manager sets a
suggestion aside for everyone, one or all (`DELETE /v1/admin/crm/sales-profile/capture`, `SalesProfileCapture::dismiss`:
only the run they saw, never one still at work). The email assistant's settings are option cards that say what each
choice does.

### 2. FDS Cards' details (on production, through the admin API; nothing in the repository)

- 34 of the brand's hand-written knowledge answers: language and layout corrected in 14 (no fact changed), search
  words added to 32, one answer moved beside its two sisters under Prices. Why the search words: the knowledge
  search compares a keyword with one word of the question, so a keyword works only as a single lower-case word, and
  most answers had none. Read back afterwards: all as written, the other answers and every other field untouched.
- The email assistant's "never say": three stock phrases (the first is the owner's own example from the profile).
- Draft-only runs on three leads afterwards behaved as before. No customer email was sent, no lead was changed.
- Left as it was, on purpose: the profile (16 of 16, hand-written), pinned answers (the profile already carries
  those facts into every email), the model and its effort.

## How it was built

Two builders in separate worktrees, each with the files it owned (home, Settings), merged here; the server half of
"set aside" was written in this session. Both builders stopped twice on the session's allowance and lost nothing,
because each committed after every milestone (yesterday's lesson, kept).

Both were looked at while they were built in a **read-only preview**: a local build of the SPA served by a small
Node server that answers every `GET /api/*` from production and refuses every other method, with a fixture for an
endpoint production did not have yet. After the deploy the same look goes at production itself: a headless browser
whose every non-GET request to the API is answered 405 in the browser. Both are a page of script each; they live in
a session's scratch folder, not in the repository, because the sign-in is the cloud container's own.

## Checks before the deploy

On the deploy tree, under CI's environment (`.env.example`): the CRM workspace, admin access, routing and
`Unit/Support` suites (645 passed, 2 skipped); on PostgreSQL the home, capture and Today test files; Larastan;
`npx tsc -b`, the whole frontend suite (536 files) and the lint regression check; a fresh build.

## Deployed, 6 December

- **08:40 UTC**, `e9f8190d3` with build `cd769ce99`: round 6 (85 source files, no migration).
- **08:58 UTC**, `ace317f10` with build `3e9850d28`: the clock (below).

Verified by content, on production: the live bundle carries the new screens' own strings; `crm/home` answers real
figures for 7, 30 and 90 days, for one brand and for all, and refuses any other period (422); the home was looked at
at 1920, 1440 and 390 pixels in both themes and for both brands, Settings in all four parts — no failed read, no page
error, no sideways scroll. The new "set aside" was pressed once for real: of FDS Cards' stale AI suggestions the one
that contradicted the owner's own prices; the others and the saved profile (same revision) were unchanged. What the
profile editor and the email settings send on Save was read off the live screens with the request refused in the
browser (nothing saved): `{profile_brand, revision, fields: {<the one changed>}, shared_fields}` and
`{<the one changed>}`, both as the server's rules ask. CI on round 6: all eight jobs green. Nightwatch: no open issue.
A real Save from either screen has still not been pressed on production: that is the owner's first.

## Found on production after the deploy: the clock stood in the wrong zone

The hero showed "08:45 AM" beside "Riga" at 10:45 in Riga. The clock read the bootstrap's zone, which is UTC for an
organisation that named none; the place and the weather beside it are the pulse's, and the pulse reads such a
venue's clock by its place's own zone — as the shared pulse card this panel replaced did. Now
`homeLogic.clockZone()`: the pulse's zone, the bootstrap's until the pulse answers and when it cannot; the digits
wait for the pulse's first answer so no other zone's time is shown first. Looked at on production afterwards: 11:01
beside Riga at 11:01 in Riga.

Why nothing caught it: the tests' organisation names its zone, and in the preview the eye was on the layout, not
on what the clock said. **A dashboard is checked against an organisation whose settings are as bare as the real
one's, and a clock is read, not only looked at.**

The same organisation's days are still UTC's wherever the bootstrap's zone is used (task times, the home's daily
figures): that changes only when the organisation names its zone (below).

## Open, for a next session

- The full admin's "mood typography" rules in `index.css` reach the named sizes from `text-xl` up inside the CRM
  and the Time Planner (they exclude Appointments, Content and Loyalty only); the home's figures avoid them with
  sizes in pixels. Adding the two workspaces to those rules' exclusions is the real fix.
- On a 2000-pixel screen the list sections of Settings (canned replies, pipelines) sit at 72rem at the left; on a
  phone the title of "What the writer learned" is cut.
- The open-pipeline card reads `pipelines`, not the funnel report.
- The five languages of the new screens were written here and not read by native speakers.
- From before: a mailbox connected inside this application (a second mail driver), reading a file's content,
  WhatsApp for more than one brand.

## What the owner does by hand

- **The organisation's time zone** is not set (UTC): full admin → Settings → General → Timezone. Until then the
  CRM's task times and daily figures count a day by UTC.
- **FDS Cards**: three places name the card finishes differently (the profile's offerings, the answer on colours
  and finishes, and one more answer) — one list should stand in all three. The sender name of the CRM's own emails
  is the organisation's ("Kolotikovs"), with no reply-to. Eight AI suggestions for the profile are from an old run:
  review them or press "Dismiss all" (Settings → Business & email → Business profile).
- **Hexa Academy** (carried over): give each London answer its market (`GB`) and add the Latvian market's own
  answers with `LV`; its business profile is still its goal and nothing else.
- Carried over: the organisation's currency is USD; the chat's style is "Proactive"; the sentence "no separate setup
  or tooling charge" in the FDS profile was inferred from the owner's answers and waits for a yes.
- The mail bridge's release and the second brand's mailbox: in that application's own repository and this
  session's closing message, not here.
