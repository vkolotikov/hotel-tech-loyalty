# HexaTech handoff — 4 December 2026 (three quiet faults from the Nightwatch triage)

The second file of the day. `2026-12-04-hexatech-handoff.md` is another session's of the same morning (the first
task card of `2026-12-03g`: the public widgets' query values); this is the second card. The two sessions worked
side by side from `main` 70248d7, each on its own branch — this one `claude/nifty-dirac-gu3s52` — and touched no
file in common but `CLAUDE.md`. The other's two deploys reached `main` while this one's sweeps ran, so this change
went out on top of them (under "The deploys"). Set-up, baselines and the cloud container's notes are in
`2026-12-03c` to `2026-12-04` and `2026-12-02`; what this piece adds is under "Cloud container notes".

## The owner's request

The second task card `2026-12-03g` left: three faults found while reading for the triage, none of which raises an
alert — a Messenger message dropped when two first messages race, a manager's correction on a long question not
taught, five guest routes answering 500 for an id that is not a number. "Each was confirmed by reading the code;
none has been reproduced by running it yet, so start each with a failing test." One at a time, on SQLite and on
PostgreSQL, deployed, recorded here.

## In short

- **All three were reproduced by running them before anything was changed**, in the suite and against a served
  application on PostgreSQL 16, old code beside new. Each is fixed, each has tests that fail on the old code, and
  the three went out in one deploy.
- **Each was a little wider than the card said**, and running it is what showed that:
  1. Messenger: three inserts can lose the race, not two. The conversation's own unique index was never answered,
     so with the two named catches repaired the same message was still lost, to a 23505 instead of a 25P02.
     And the old catch for a twice-delivered message handed back the winner's row: once that worked, the webhook
     would have had the assistant answer one message twice. It answers "a duplicate" now.
  2. The long question: as described. Cut to the column's 500 characters, not a wider column.
  3. Seven guest routes, not five: the two that resolve a model fail the same way on PostgreSQL only. And an id
     with a fraction was handed on as its whole part — `DELETE guests/7.5` deleted contact 7. `whereNumber` was
     tried and does not give a 404 here; the guard the two updates already had does.
- **Found and not changed**: the id fault is a class, not five routes — 208 other admin routes answer 500 the same
  way (under "Found and not changed", with what one fix in one place could be).

| Commit | What |
|--------|------|
| 24127d4 | A Messenger delivery that loses a race to another keeps its message |
| adfbc60 | A manager's correction on a long question teaches the assistant |
| 3fc9dee | A contact's id that is no record's id is a 404, not a 500 |

## 1. A Messenger message lost when a sender's first messages arrive together

### What happened

`MessengerDispatcher::handleIncoming` reads "is there a conversation, is there a visitor", then inserts what is
missing, all in one transaction. A person's first two or three messages reach us as separate webhook calls within
the same second: each delivery reads "nothing yet", each inserts, and the unique index lets one through. The
loser's insert waits for the winner's commit and is then refused (23505). The code caught that and read the
winner's row — inside the transaction PostgreSQL had just aborted, so the read failed with SQLSTATE 25P02.
`MessengerWebhookController` catches every failure per event, logs `messenger.webhook.handle_failed` and answers
Meta 200, so Meta never sends the message again and Nightwatch never hears of it. The message is gone.

### Reproduced

- **Four real processes on PostgreSQL 16**, each calling the dispatcher with its own message id for one new
  sender at one shared instant, six rounds: **of 24 first messages, 6 were kept** — one a round. 17 were lost to
  25P02 and 1 to a 23505 on `chat_conversations_channel_account_thread_unique`, the index nobody caught.
- **Through the real webhook over HTTP** (`php artisan serve` with six workers, signed calls, six senders, four
  first messages each at once): the old code answered **200 to all 24 calls and kept 20**; its log holds the four
  lost ones (three 25P02, one 23505).
- One message id delivered four times at once to a known sender (Meta's retry): saved once, and the other three
  threw 25P02. Nothing is lost there — it is the same message — but it shows the second catch was just as dead.

### The fix (24127d4)

Every insert that can lose runs in a transaction of its own, a savepoint inside `handleIncoming()`'s, so the
refusal undoes that insert alone and the delivery goes on with the winner's row: the visitor, the conversation
and the message (`insertOrWinner()` for the first two). The index refuses an insert only once the winner has
committed, so the re-read finds the row; when it finds none, some other unique index was violated — that is not
this race and the exception goes on as it came (`chat_conversations.session_id` is unique too).

**One decision the card did not ask for.** The old catch around the message insert returned the winner's row "so
the caller still gets a ChatMessage back". `ChannelDispatcher` says the opposite — "NULL if the message was a
duplicate" — the check before the transaction answers NULL, and all three callers read NULL as "duplicate". The
webhook calls the assistant for whatever it is handed, and the assistant does not check whether a message was
answered. On PostgreSQL the old catch never got as far as returning anything; on SQLite, where it did, the new
test shows the assistant called a second time. So the loser of that race answers NULL: the delivery that saved
the message answers it.

### After

| | Before | After |
|---|---|---|
| Four processes at once, six rounds, 24 first messages | 6 kept | **24 kept**, one conversation and one visitor a sender, every `messages_count` right |
| Eight at once, six rounds | — | **48 of 48** |
| One message id four times at once, six rounds | 6 saved, 18 exceptions | 6 saved, 18 duplicates (NULL), no exception |
| The webhook over HTTP, 24 calls | 24 × 200, 20 kept, 4 logged | 24 × 200, **24 kept**, nothing logged |

`tests/Feature/Engagement/MessengerRacingDeliveriesTest` (5): the full race (the other delivery commits its
visitor, conversation and message while this one waits), the conversation alone, the twice-delivered message at
the dispatcher and through the webhook (the assistant is not called again), and a unique violation that is not
the race. On the old code 3 fail on PostgreSQL and 4 on SQLite. How the other delivery is played on a test's one
connection is under "Cloud container notes".

### Nightwatch #3 and #36

Both were 25P02, closed yesterday as stale with no trace left. This fault cannot have raised either through the
webhook, which catches everything. They are the same *class* — a statement refused inside a transaction, caught,
and the transaction used again. So the other places of that shape were read: every
`catch (UniqueConstraintViolationException | QueryException)` under `app/`, 33 besides the dispatcher's two, each
with the statement that can fail, what runs after the catch, and its callers. **None has the fault.** They fall
into four kinds:

- the failing statement already in a savepoint of its own (5: stamps, an event's sign-up and check-in, NFC cards,
  a brand's slug);
- the catch outside the transaction that held the statement, so the re-read comes after the rollback (12, among
  them `TierNames::writing` of yesterday, the lead intake, both service confirms);
- a catch that only throws again (3);
- no transaction open at all (13: the Stripe and Smoobu webhooks' event rows, the widget's visitor, the stay
  confirm's idempotency key, which is written after the confirm's transaction closed).

So where #3 and #36 came from is still not known, and this reading does not rule the shape out everywhere: a
`catch (\Throwable)` that swallows a failed write inside an open transaction is the same fault under another name,
and those were not read (679 of them in 229 files under `app/`). Three of the survey's answers were checked again by hand
(the widget's visitor, the idempotency key, the one below).

One place has the shape without the race: `Organization::resolved_industry` catches a failed *read* of
`crm_settings`, logs a warning and answers null, and it is read inside the landing onboarding's transaction
(`LandingOnboardingService`, the organisation's industry). Nothing ordinary makes that read fail; if it ever did
(a cancelled statement), the saves after it would fail with 25P02 and the log would hold the warning before the
error. Not changed.

## 2. A correction on a long question, silently not taught

### What happened

A manager corrects an AI answer with "apply to training"; `ChatInboxController::submitFeedback` files the
corrected answer in the knowledge base under the visitor's question. `knowledge_items.question` is varchar(500)
and a visitor's message may be 2000 characters. PostgreSQL refused the row, the `catch (\Throwable)` under it
logged a warning, and the feedback was saved as not taught.

### Reproduced

- PostgreSQL 16, outside any transaction: a question of 500 characters (1000 bytes) is stored, one of 501 is
  refused with SQLSTATE 22001. The limit is characters, not bytes.
- Over HTTP against the old code, a manager's correction on a 600-character question: **200,
  `applied_to_training: false`, no knowledge item, and one line in the log** — "Chat feedback training save
  failed … SQLSTATE[22001]". HexaTech CRM words that answer as "not taught" (`feedbackOutcome`), with nothing to
  say why; the full admin's inbox says nothing.

### The fix (adfbc60), and why a cut

The question is cut to the column's length — `KnowledgeItem::QUESTION_LENGTH`, 500 — and the answer, which is the
thing being taught, is kept whole (a TEXT column). Over HTTP against the new code: 200,
`applied_to_training: true`, one item whose question is 500 characters.

Cut rather than a wider column, for three reasons read from the code:

- The knowledge base's own three writers hold a question to 500 (`KnowledgeBaseController`: create, update,
  import). With a wider column, the manager who opens a taught item there to tidy it could not save it again: the
  form's rule would refuse the question the server itself had stored. The new test saves the taught item through
  that form.
- A question is what answers are matched on (`KnowledgeService::rankedItems`: three points for every word of the
  query found in it). Two thousand characters of a visitor's message as a question would outrank real answers on
  words that have nothing to do with it.
- Nothing is lost that is used: the item is filed under the start of what was asked, and the manager can reword
  it in the knowledge base.

`tests/Feature/CrmWorkspace/TeachTheAssistantTest` (+2): a 600-character question of 813 bytes is taught, filed
under its first 500 characters with the answer whole, and saved again through the knowledge base's form; and on
PostgreSQL the constant is the column's own length, read from the migrated schema. The first fails on the old
code on both databases (on PostgreSQL as a 500: see the note on tests inside a transaction, below).

## 3. A contact's id that is not a number

### What happened, route by route

Measured on PostgreSQL 16 over HTTP, signed in as a manager, old code → new code:

| Route | `abc`, `undefined` | a 20-digit id | `7.5` (contact 7 exists) |
|-------|--------------------|---------------|--------------------------|
| `GET guests/{id}/delete-impact` | 500 → 404 | 500 → 404 | read contact 7 → 404 |
| `DELETE guests/{guest}` | 500 → 404 | 500 → 404 | **deleted contact 7** → 404 |
| `GET guests/{guest}/inquiries` | 500 → 404 | 500 → 404 | read contact 7 → 404 |
| `GET guests/{guest}/reservations` | 500 → 404 | 500 → 404 | read contact 7 → 404 |
| `GET guests/{guest}/activities` | 500 → 404 | 500 → 404 | read contact 7 → 404 |
| `POST guests/{guest}/activities` | 500 → 404 | 500 → 404 | 500 → 404 |
| `POST guests/{guest}/tags` | 500 → 404 | 500 → 404 | 500 → 404 |

- The first five hand the id to a controller typed `int`: any other string is a TypeError (the class of Nightwatch
  #7, repaired in May for `show` alone). The card named these.
- The two POSTs resolve a model, and `where id = 'abc'` is an error on PostgreSQL ("invalid input syntax for type
  bigint", 22P02). On SQLite the same lookup finds nothing and answers 404, so no test had ever shown it.
- PHP hands `"7.5"` to an `int` parameter as 7, with a deprecation notice that is logged nowhere. So an id with a
  fraction acted on the contact its whole part names; on the delete that is a contact gone (the caller's own
  organisation's, and the caller may delete contacts — wrong, not a breach).

### The fix (3fc9dee)

All seven carry `ValidateCrmRecordId`, as `PUT guests/{guest}` and `PUT inquiries/{inquiry}` have since
9 September: digits naming a number a bigint holds, or 404 `{"message": "Invalid record ID."}` before anything is
looked up. For the two model routes that only helps if it runs before route bindings, so it is in the priority
list of `bootstrap/app.php` just ahead of `SubstituteBindings` — after sign-in and the organisation, so somebody
who is not signed in still gets 401. A side effect, on the two updates that already had it: the guard used to run
last and now runs before the brand, access and subscription middleware, so a malformed id is a 404 there even for
a caller those would have refused. Nothing is looked up for such an id, so nothing is told.

**Why not `whereNumber`**, which the neighbouring email-history routes use and which would have left the pinned
test alone. It was put on these seven routes and run:

- `DELETE guests/abc` answered **405**, not 404: the read and the update share the address, so the router finds
  the address under another verb and calls the method wrong.
- A twenty-digit id still answered **500** on all seven: it is all digits, so it passes, and is still not an `int`.

**The pinned test.** `CrmUpdateRouteIdTest::test_the_guard_is_scoped_to_the_two_update_routes` listed exactly the
two updates. The commit that added it (5507f3f6, 9 September, "Fix CRM record updates…", with
`docs/crm-plugin-fixes-2026-09-09.md`) answered an error log of `PUT` addresses holding `null` and `undefined`;
the list recorded that patch's boundary, and nothing in it argues against other routes. It is now
`test_the_guard_is_on_the_contact_routes_that_take_an_id_and_on_the_lead_update`: the nine routes, each with the
parameter its guard names, and a check that every guard names a parameter its route has. A route that gains or
loses the guard still has to say so there.

`tests/Feature/CrmWorkspace/ContactsTest` (+4): ten bad ids on each of the seven routes, each a 404 with the
guard's sentence, and no statement reaching the `guests` table; an id with a fraction neither deletes nor reads;
a real id answers on each route as before, and an id that is nobody's keeps each route's own answer; 401 comes
before the id is looked at. Two fail on the old code on both databases.

## Tests

11 new tests (5 + 2 + 4) and one changed on purpose.

| Run, on the deploy artifact (`main` 081e919 + the ten files) | Result |
|-----------------------------|--------|
| SQLite, the scoped sweep (`scripts/test-php.sh`, 82 scopes) | **8,239 passed, 46 skipped, none failed** (09:11–09:21 UTC) |
| PostgreSQL 16, every scope, compared as CI does | **8,267 tests, 38 failed, all 38 known; none new** (09:21–09:42 UTC) |
| Larastan (`vendor/bin/phpstan analyse`, the recorded baseline) | no errors |
| `php artisan route:cache` | caches; the guard keeps its place before the bindings |

Baselines: `2026-12-03g` left SQLite at 8,220 passed and 45 skipped and PostgreSQL at 8,247 tests; this morning's
other deploy added nine tests (8,229; 8,256 on CI's PostgreSQL). The arithmetic from there: ten of the eleven new
tests run on SQLite and the eleventh (the column's length, read from the migrated schema) is skipped there, so
8,239 and 46; all eleven run on PostgreSQL, so 8,267. The 38 that fail are the 38 of
`tests/pgsql-known-failures.txt`, the order-dependent import test of `2026-12-03g` among them (it failed here on
both runs, as it does on CI).

**The sweeps were run twice, because `main` moved under the first.** The first pair ran on an artifact cut from
70248d7 (SQLite 8,230 passed, none failed; PostgreSQL 8,258 tests, the same 38). When it ended, `main` was 081e919:
the other session's two deploys had landed meanwhile. The artifact was built again on 081e919 and both sweeps run
again on it — the table above — rather than pushing a tree nobody had tested as a whole. The two changes share no
file, and the second run says they do not meet anywhere else either. Each pair ran one after the other on one
checkout, PostgreSQL on a fresh copy of the template.

## The deploys

Both by the source-patch recipe (`docs/landing-page-builder.md` §6).

### 1. The three fixes — `main` 081e919 → 4b9a3ca

- **Artifact**: a worktree from `origin/main` 081e919 with the ten files of the change list checked out from the
  branch: four under `app/`, `bootstrap/app.php`, `routes/api.php`, one new test file and three changed ones. No
  migration, no frontend source, no rebuilt SPA, nothing under `public/` or `resources/`. Parity: the ten files are
  the branch's, byte for byte, and the artifact's tree is the branch's but for `CLAUDE.md` and this file, which go
  out in the second deploy. (The first artifact, from 70248d7, was thrown away when `main` moved: under "Tests".)
- **Checks on the artifact**: the table under "Tests". `main` was read again straight before the push and was
  still 081e919.
- **Push**: `deploy/three-quiet-faults` → `main` at **09:43:16 UTC**.
- **Production through the rollout**: `/up` 200, `api/v1/modules` 200 and `/login` 200 naming `index-C0FgVaeF.js`
  and `index-MVhQs2gw.css` on **12 of 12 readings**, every half minute from 09:43:20 to 09:49:19 UTC. The SPA's
  file names are the ones from before, as they should be: no frontend source changed.
- **By content.** The same twelve readings each asked, signed in, for `GET api/v1/admin/guests/1.5/activities`
  and kept the status code alone: **200 on the first six** (to 09:46:04; and 200 at 08:41:15 and 09:12:06, before
  the deploy) and **404 on the last six** (from 09:46:36, three minutes and twenty seconds after the push). One
  more at 09:49:31 kept the body: `{"message":"Invalid record ID."}`, the guard's own sentence. No reading was an
  error, and none went back to 200 once the first 404 had come.
  That reading shows the third fix. The other two cannot be read from outside without doing what they are about
  — a signed delivery from Meta, a manager's correction that writes — so for them stands what stood for
  yesterday's deploy: `main` is 4b9a3ca, they are in the same release as the one that was read, and CI's
  PostgreSQL job runs their tests on that commit.
  The signed-in readings used the admin API token saved on the cloud environment on 1 December (under "Open").
  Before the deploy the request read contact 1's activity list, of which nothing was kept; after it, nothing is
  looked up at all.
- **CI on 4b9a3ca** (https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/47309154023): **all eight
  checks green** by 10:02:44 UTC — "Dependency audit", "Larastan (new findings only)", the three SQLite shards,
  "SPA on Node 24", "SPA on Node 26" and "PHP 8.5 on PostgreSQL 18 (only known failures allowed)", whose line was
  "8267 tests ran on PostgreSQL; 38 failed; 38 are known to fail there" — the same figures as this machine's run.
- **Read again at 13:13 UTC**, after a pause of three hours (the account's usage limit stopped the session at
  about 10:03 and lifted at 13:10): `main` still 4b9a3ca, `/up` 200, `guests/1.5/activities` 404, and
  `GET api/v1/admin/guests/undefined/inquiries` — the address a page builds from a value that is not there yet —
  404 with the guard's sentence.

### 2. The documentation — `main` 4b9a3ca → 2e19a35

- **Artifact**: a worktree from `origin/main` 4b9a3ca; three files from the branch — this file, `CLAUDE.md` (the
  newest handoff's name, two rules under "Admin API rules" after this morning's one about `@json`, and two
  sentences on the CRM workspace's rule about the AI) and `2026-12-04-hexatech-handoff.md` as the other session
  left it on its branch `claude/nifty-ritchie-jviu4v` (60eb3e1: the record of its own documentation deploy, twelve
  lines, which `main` was to carry from the next one — as that deploy carried `2026-12-03g`'s). Nothing the
  application runs and nothing a test reads. Parity: the artifact's tree is the branch's, file for file.
- **Push**: `deploy/three-quiet-faults-docs` → `main` at **13:14:33 UTC** (`main` read again straight before it:
  still 4b9a3ca). Read back by content: `main`'s copy of this file is the branch's (the same blob), and the two
  trees are equal.
- **CI**: none, by the workflow's own rule (a push that touches only `docs/**` and `*.md`).
- **Production through the rollout**: **16 of 16 readings**, every half minute from 13:14:46 to 13:23:00 UTC:
  `/up` 200, `api/v1/modules` 200, `/login` 200 naming the same two SPA files, and
  `guests/1.5/activities` 404 each time — the fix stayed live through the new release.
- (These lines were written after that push; `main` carries them from the next deploy.)

Both worktrees and their branches were removed afterwards, `main` was merged back into the branch, and the two
hold the same tree but for those lines.

## Found and not changed

- **The id fault is a class.** Of the 412 admin routes with a parameter in the address, **174 hand it to a
  controller typed `int` and 34 bind a model**, with no constraint and no guard (counted by reflection over the
  route list after this change; the seven above are not among them). Five sampled on PostgreSQL all answered 500
  for `abc`: `GET brands/abc`, `PATCH deals/abc/stage` (TypeError), `GET inquiries/abc`,
  `GET inquiries/abc/activities`, `DELETE guests/tags/abc` (22P02). None raises an alert unless somebody sends
  such an address — a browser does, when a page builds one from a value that is not there yet (`undefined`), which
  is how #7 and the September log arose. Two hundred guarded routes is the wrong fix. One place is: the guard as
  middleware of the whole admin group, asking for each route which of its parameters reach an `int` or a model
  key (reflection, once per route), or the exception renderer answering 404 for a TypeError on a route parameter
  and for 22P02/22003 from a binding. Either changes what 208 routes answer for a malformed address and deserves
  its own decision and its own probe on PostgreSQL. **For the owner.**
- `GET guests/{guest}` (the read) checks its id itself with `is_numeric`, so `7.5` reads contact 7 and `1e3`
  contact 1000. Not a 500 and nothing is written; left as it is, with its own sentence ("Invalid guest ID.").
- The feedback endpoint accepts a corrected answer of 10,000 characters and the knowledge base's form an answer of
  5,000: an answer taught at more than 5,000 cannot be saved again through the form (a 422 with a sentence, nothing
  lost).

## Cloud container notes (additions)

- **Set-up from nothing took about twelve minutes**: `scripts/build-php85.sh` (8.5.13), the Composer cache script
  beside it in the background, `cp .env.example .env`, `pg_ctlcluster 16 main start`, a role, 262 migrations into
  `hexa_template`, then `createdb -T hexa_template hexa_test`.
- **Playing the other request on a test's one connection.** The losing position of a race is "my read said no
  row; my insert meets one". A `DB::listen` callback that writes the winner's rows straight after the test
  subject's read of that table gives exactly that (`MessengerRacingDeliveriesTest::afterItReads`). Not a listener
  on the model's `creating` event: that runs inside the savepoint the fix adds, so the rollback takes the winner's
  row away with the loser's insert and the fixed code looks broken. It cost a round here.
- **A test inside `DatabaseTransactions` is itself a transaction.** A caught failure followed by any query is
  25P02 there even where production, in autocommit, survives it: fault 2's old code answered 200 "not taught" in
  production and 500 in the test. Read the server over HTTP when the difference matters.
- **Old code beside new over HTTP**: a second worktree at `origin/main` with `cp -al vendor`, both served against
  one copy of the template database on two ports — `PHP_CLI_SERVER_WORKERS=6 php artisan serve --no-reload` for
  requests at the same moment — and a small script per fault that prints `old -> new`. A Sanctum token holds a
  `|`: quote it in a file a shell reads.
- **A messenger probe must not reach an AI provider**: the environment's proxy holds a real OpenAI key. The probe
  organisation's `chatbot_behavior_configs.is_active` was false, so the responder returned before anything was
  asked; its log shows no call.
- A dispatcher call never needs the organisation bound: forget `current_organization_id` in a test, as the webhook
  has none.
- **`main` can move under a sweep** when sessions work side by side. Fetch it again straight before the push; when
  it has moved, build the artifact again on the new `main` and run the checks again (33 minutes here for both
  sweeps) — the push of the old artifact would be refused anyway, and a rebase by hand ships a tree nobody tested.
  Two handoffs of one day take letters in the order they reach `main` (`2026-12-04`, `2026-12-04b`, …).
- A session can be stopped for hours by the account's usage limit (here from about 10:03 to 13:10 UTC, between
  the first deploy and the second). Background readings already written to a file survive it; read `main` and
  production again before going on.

## Open

- **For the owner**: the 208 routes above; the two findings `2026-12-04` lists under "Left for the owner" (the
  first task card itself shipped this morning); and what that file and `2026-12-03g` still carry as open. The
  second task card of `2026-12-03g` is this file and is closed.
- The admin API token the owner saved on the cloud environment for `app.hexa-tech.uk` on 1 December ("It can be
  revoked on that page when the audit is closed", `2026-12-01`) is still there and still works. This session used
  it for thirty-three requests: thirty-two for `GET api/v1/admin/guests/1.5/activities` — two before the deploy,
  twelve through its rollout, two after, sixteen through the documentation's rollout — and one for
  `GET api/v1/admin/guests/undefined/inquiries`, keeping the status code and, twice, the one-line refusal (under
  "The deploys"). Nothing was written with it. Revoke it in Settings → Integrations → API tokens if it is no
  longer wanted.
- **Three sessions had this card.** Besides this one and the widget's, the session that wrote `2026-12-03g`
  (`claude/confident-pascal-r22bor`) says the owner gave it the three faults too, and its branch holds its own
  version of the fixes (e6ec788, ba16cf9, 59e0d52). It found this branch at 09:19 UTC, wrote that it would not
  push its version, and waits with a documentation push of its own (`2026-12-04c`) until this one's is on `main`.
  Its Messenger fix takes an advisory lock per sender besides the savepoints, and came by itself to the same
  answer for a message delivered twice (NULL). Nothing of it is on `main`; if its lock is wanted as well, that is
  a change for its own test with real processes.
