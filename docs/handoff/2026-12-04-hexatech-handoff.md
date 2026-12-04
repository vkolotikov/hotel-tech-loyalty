# HexaTech handoff — 4 December 2026 (the public widgets' query values keep Blade's escaping)

On top of `2026-12-03g-hexatech-handoff.md`, a new session and branch (`claude/nifty-ritchie-jviu4v`, started from
`main` 70248d7). Set-up, baselines and the cloud container's notes are in `2026-12-03c` to `2026-12-03g` and
`2026-12-02`; what this piece adds is under "Cloud container notes".

## The owner's request

The first of the two task cards `2026-12-03g` left: "Escape query values in the public widgets' scripts". The card
is the owner's approval for exactly that change to the two widget views and nothing wider (the ruling of
2026-09-29: the public booking widget does not change without the owner's word). Requests, responses, stored
columns, prices, the Smoobu payload and emails had to stay as they are, and the values the scripts hold too.

## In short

- **Fixed and deployed.** The eleven query values the two widget views write into their inline script (the stay
  widget's `prefill_name`, `prefill_email`, `prefill_phone`, `source`; the services widget's `category`, `service`,
  `master` and the same four) are spelled with Blade's own escaping again. A link carrying `<!--<script>` in one of
  them no longer leaves the widget's script unrun.
- **Nothing else about the widget changed, and that was measured, not assumed.** For a link without `<`, `>`, `&`,
  `'` or `"` in those values the page is byte for byte what it was; with one of them, only the lines holding those
  values differ, and a JavaScript engine reads each as the same value as before.
- **Nine new tests** in `tests/Feature/Security/WidgetQueryValueScriptTest.php`; three fail on the old views. One of
  them refuses the same mistake in any Blade view.
- **Two things were seen that this session did not change**, because the approval was for exactly this change: see
  "Left for the owner".

## What was wrong

Both views wrote `@json(request('prefill_name', ''))`. Blade's `@json` finds its optional flags by splitting the
whole argument at commas, so that compiled to `json_encode(request('prefill_name', ''), 512)`: the `''` default sat
where the flags go, the flags became `512` (`JSON_PARTIAL_OUTPUT_ON_ERROR`) and Blade's own
`JSON_HEX_TAG | JSON_HEX_APOS | JSON_HEX_AMP | JSON_HEX_QUOT` were lost. `json_encode` still writes `/` as `\/`, so
`</script>` could not close the block; but `<` and `>` went out as they came, and `<!--<script>` inside a script
puts the browser's HTML parser into "script data double escaped": the real `</script>` no longer ends the element
and the script never runs.

Seen in Chromium (Playwright) against a local copy with one organisation, one room in the booking engine's mock
mode and one bookable service, each widget opened with each of its values set to each of two crafted strings (22
pages):

| | `<!--<script>` | `</script><script>alert(1)</script>` |
|---|---|---|
| Before | **11 of 11: the script did not run** — no call to the API, the stay widget stays on its grey placeholder, the services widget on "Loading booking widget…" | 11 of 11 load; no dialog, no error (the `\/` holds) |
| After | 11 of 11 load | 11 of 11 load; no dialog, no error |

Low severity, as the card said: nothing of the sender's ran through this and nothing leaked. One page view was
broken for whoever opened the link.

## The fix

`resources/views/booking-widget.blade.php` and `resources/views/services-widget.blade.php`: each value goes into a
PHP variable first and the directive is handed the variable with its flags named.

```blade
@php
$jsQueryFlags = JSON_HEX_TAG | JSON_HEX_APOS | JSON_HEX_AMP | JSON_HEX_QUOT | JSON_PARTIAL_OUTPUT_ON_ERROR;
$prefillName  = request('prefill_name', '');
@endphp
var PREFILL_NAME  = @json($prefillName, $jsQueryFlags);
```

which compiles to `json_encode($prefillName, $jsQueryFlags, 512)` (read in the compiled view).

- **The flags** are Blade's defaults plus `JSON_PARTIAL_OUTPUT_ON_ERROR`, which is what the accidental `512` was.
  It is kept on purpose: for bytes that are not UTF-8, `json_encode` without it answers `false`, the page would say
  `var PREFILL_NAME = ;` and the whole script would be a syntax error. With it the value is `null`, as before.
- **The values are the same `request()` calls**, defaults included (`''`; `'widget'` for the services widget's
  `source`). Only how the literal is spelled changes: `<` `>` `&` `'` `"` become `\u003C` `\u003E` `\u0026` `\u0027`
  `\u0022`.
- **The block prints nothing.** It starts at the margin (no indentation before it) and PHP takes the line break
  after it, so the page has not one byte more. That matters: `ServicesWidgetDepositPageTest` compares the services
  page with `tests/fixtures/services-widget-deposits-off.html` byte for byte, and it passes unedited. A block
  indented like the view's older vocabulary block would have added two spaces and failed it.
- The explanation in each view is a PHP comment inside the block (a Blade comment before it would have left an
  empty line in the page). It does not spell the directive's name or `?>`: a raw PHP block ends at either.
- All four routes that render these views are covered: `/booking-widget`, `/services-widget`, `/book/{token}`,
  `/services/{token}`. No route, controller, endpoint or script line below the values was touched.

## Proof that the widget is otherwise unchanged

**Bytes.** Each of the four routes was fetched with twelve kinds of query string from the old views and again from
the new ones (48 pages each side):

- **32 pages identical**, byte for byte: no values, ordinary values (a name, an email with `+`, a phone number, a
  source tag, ids), accented letters and an emoji, empty values, values with surrounding spaces, a line break and
  a backslash, bytes that are not UTF-8, and list-valued parameters.
- **16 pages differ**, the ones whose values hold `<`, `>`, `&`, `'` or `"`: in **54 lines, every one a value's
  line and no other**, with the same number of lines in each page. Each pair was evaluated in a JavaScript engine
  (Node's `vm`): **54 of 54 read as the same value**.

**In the browser, as a guest.** With `prefill_name=Anne-Marie O'Brien & Sons`, an email, a phone number and
`source=mobile_app` in the link:

- Stay widget, walked dates → room → extras → details: the form holds "Anne-Marie", "O'Brien & Sons", the email
  and the phone; the confirm request (stopped in the browser, nothing booked) carries the same guest and
  `source: mobile_app`.
- Services widget with `service` and `master` in the link: it opens on the calendar with both chosen; after a day
  and a time the form holds the name, email and phone; the confirm request (stopped the same way) carries them,
  the service, the practitioner and `source: mobile_app`.

The recorded result of that walk is identical before and after the change, character for character.

## Tests

`tests/Feature/Security/WidgetQueryValueScriptTest.php`, modelled on `WidgetColourInjectionTest` (the same schema
set-up, the two routes through a data provider, assertions on a small extract and on counts):

| Test | Old views | New views |
|------|-----------|-----------|
| A crafted value never reaches the script unescaped (both strings, every value; no `<` or `>` in the literal, no new `<script` in the document, and the literal still reads as what was sent) ×2 routes | **fails** | passes |
| An ordinary value reaches the script as the same string ×2 | passes | passes |
| An omitted value keeps its default ×2 | passes | passes |
| A value that is not text is written as `null` ×2 | passes | passes |
| No view hands `@json` a value with a comma inside it | **fails**, naming the eleven lines | passes |

The six that pass on both sides are the point of them: they hold the values where they were. The last one reads
every `*.blade.php` under `resources/views` the way Blade does (comments dropped, the argument split at commas)
and refuses a first part that leaves a bracket or a quote open — a call or an array written straight into the
directive. It was tried on a throwaway view: it refuses `@json(['a', 'b'])`, `@json($o->get(1, 2))`,
`@json(config('a', 'b'), JSON_HEX_TAG)` and `@json($v ?? 'x, y')`, and lets `@json($v)` and
`@json($v, JSON_HEX_TAG | JSON_HEX_AMP)` through.

Runs on the change:

| Run | Result |
|-----|--------|
| SQLite, `tests/Feature/Security/` | 20 passed |
| SQLite, `tests/Feature/Widget/` (the byte-for-byte fixture among them) | 75 passed |
| SQLite, `tests/Feature/Booking/` | 636 passed, 6 skipped |
| PostgreSQL 16, the same three | 20, 75 and 642 passed |
| SQLite, the scoped sweep on the deploy artifact (`scripts/test-php.sh`, 82 scopes) | **8,229 passed, 45 skipped, none failed** |

The sweep is yesterday's baseline plus the nine (8,220 → 8,229; the same 45 skipped). The artifact's tree is the
tree the three scoped runs above were made on. PostgreSQL's full comparison was left to CI's own job on the push.

No existing test was edited. `BookingEngineConfirmTest`'s tests named "widget" pass as they were.

## The deploys

By the source-patch recipe (`docs/landing-page-builder.md` §6).

### 1. The fix — `main` 70248d7 → b98331f

- **Artifact**: a worktree from `origin/main` 70248d7 with the three files of the change (the two views and the
  new test) checked out from the branch. No migration, no frontend source, no rebuilt SPA, nothing under `app/`
  or `public/`. Parity: the artifact's tree is the tree of the branch's commit 9fa9d60, file for file.
- **Checks on the artifact**: the table under "Tests".
- **Push**: `deploy/widget-query-values` → `main` at **08:51:40 UTC**.
- **Production through the rollout**: the stay widget's page with the crafted value and `/up`, every half minute
  from 08:51:50 to 08:59:06 UTC: **15 of 15 readings answered, `/up` 200 each time**; the first seven wrote the
  value as before, the last eight (from 08:55) with the new spelling. No reading was an error or half a page.
- **By content, in a browser** (Chromium through the session's proxy, 08:55:16 UTC): both
  `https://app.hexa-tech.uk/booking-widget?prefill_name=…` and `…/services-widget?source=…` with `<!--<script>`
  answer 200, write the value as `"\u003C!--\u003Cscript\u003E"` and **run their script** (the same check, same
  links, said "did not run" at 08:42). All eleven values are spelled that way in the two pages and `<!--<script`
  occurs in neither.
- **The same link's page before and after** (the stay widget, 2,384 lines each): two lines differ. One is the
  value's. The other is the edge's own: Cloudflare inserts its script before `</body>`, and before the fix it
  did not on this link — the unescaped value hid `</body>` from its rewriter exactly as it hid `</script>` from
  the browser. A plain page had that insert all along.
- **CI on b98331f** (https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/47301229791): **all eight
  checks green** by 09:08:37 UTC — "Dependency audit", "Larastan (new findings only)", the three SQLite shards,
  "SPA on Node 24", "SPA on Node 26" and "PHP 8.5 on PostgreSQL 18 (only known failures allowed)", whose line
  was "8256 tests ran on PostgreSQL; 38 failed; 38 are known to fail there": yesterday's 8,247 plus the nine,
  and its `tests/Feature/Security` line says 20 passed.

Production before the deploy, read at 08:42 UTC in Chromium through the session's proxy: both
`https://app.hexa-tech.uk/booking-widget?prefill_name=…` and `…/services-widget?source=…` with `<!--<script>`
answered 200, wrote the value as `"<!--<script>"` and **did not run their script**; without the value both ran.

The worktree and its branch were removed afterwards; `main` was merged back into the branch.

### 2. The documentation — `main` b98331f → 081e919

- **Artifact**: a worktree from `origin/main` b98331f; three files from the branch — this file, `CLAUDE.md` (the
  newest handoff's name and the one rule about `@json`) and `2026-12-03g-hexatech-handoff.md` (the lines its
  session wrote on its own branch after its second deploy, which `main` was to carry from the next one). Nothing
  the application runs and nothing a test reads. Parity: the artifact's tree is the branch's, file for file.
- **Push**: `deploy/widget-query-values-docs` → `main` at **09:09:30 UTC**. Read back by content: `main`'s copy
  of this file is the branch's (the same blob), and the two trees are equal.
- **CI**: none, by the workflow's own rule: `.github/workflows/ci.yml` leaves out a push that touches only
  `docs/**` and `*.md`, and this one touched nothing else. (Yesterday's documentation push ran CI because a test
  file rode with it.)
- **Production through the rollout**: 20 of 20 readings from 09:10 to 09:20:24 UTC, `/up` 200,
  `api/v1/modules` 200 and the stay widget's page with the new spelling each time. In Chromium at 09:20:27 UTC
  both widget pages with the crafted value ran their script again.
- (These three lines were written after that push; `main` carries them from the next deploy.)

The worktree and its branch were removed afterwards; the branch and `main` hold the same tree but for those lines.

## Left for the owner

1. **A list instead of text still stops the stay widget.** `/booking-widget?prefill_name[]=x` hands the script an
   array, `PREFILL_NAME.trim` is not a function, and the script stops as it did for the crafted string (seen in
   Chromium; the other ten values survive a list). The same low severity and the same effect as the bug fixed
   here, by another road. It was there before and is unchanged: closing it means reading these values as text
   only, which changes a value, and the approval was for the spelling alone.
2. **A second finding of the browser check is not written in this file**, because this repository is public. It
   is in the closing message of the session that wrote this file, with its evidence, and waits for the owner's
   word (it needs a change to the stay widget).

Still open from before: the second task card of `2026-12-03g` (three swallowed or unguarded failures); billing's
seeder password in the repository's history; the decisions listed in `2026-12-02-hexatech-handoff.md` and the
three of `2026-12-03b`; the Stripe test-mode key on the cloud environment (`2026-12-03e`); `LOYALTY_APP_URL` in
billing's Cloud settings; "Card builder"'s nine unread Nightwatch issues.

## Cloud container notes (additions)

- **A fresh container again** (no PHP 8.5, no `vendor`): `scripts/build-php85.sh` built 8.5.13 in about fifteen
  minutes here, `scripts/prefill-composer-cache.py` then `php8.5 "$(command -v composer)" install` as written in
  `2026-12-02`. PostgreSQL 16 is installed but has no role or database: `pg_ctlcluster 16 main start`, a role with
  `createdb`, `php8.5 artisan migrate --force` into one database (201 tables) and `createdb -T` copies of it.
- **Both widgets work locally without Smoobu or Stripe**: with no API key the booking engine serves mock rates for
  the organisation's `booking_rooms`, so one organisation, one `BookingRoom` and the rows of
  `SetsUpServiceBookingSchema::seedBookableService()` are enough to walk both widgets to their last step in a
  browser. Stop the final `confirm` request in Playwright (`page.route` answering 422) and nothing is booked.
- **Whether an inline script ran** is read from what it does, not from the page's source: a request to `/api/`
  and the server's placeholder gone from `#app`. For these two pages that is one call to `booking/config` or
  `services/config`.
- **`curl` needs `-g`** for a query string with `[]` in it, or it reads the brackets as a range and sends nothing.
- The previous session's last lines for `2026-12-03g` (the record of its second deploy) were on its branch only;
  they are on `main` with this file.
