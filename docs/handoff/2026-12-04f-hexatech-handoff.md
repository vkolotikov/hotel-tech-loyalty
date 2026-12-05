# HexaTech handoff — 4 December 2026, sixth piece (a picture that was not made says why; Nightwatch #43)

On top of `2026-12-04d-hexatech-handoff.md` (and `2026-12-04e`, written the same afternoon by the session
"confident-pascal" for the owner's decisions of 2 December: another job, another deploy). Session "Make a failed
content-planner picture say why", branch `claude/happy-shannon-kswovs`. Set-up, baselines and the cloud
container's notes are in `2026-12-03c` to `2026-12-04d`; what this piece adds is under "Cloud container notes".

## The owner's request

The task card queued by `2026-12-04d`: Nightwatch #43 (production, 4 December, 10:05 to 10:12 UTC, three
occurrences, one person) said only `RuntimeException: Image generation failed. Please try again.` Make such a
failure say its reason where it is reported, give staff a sentence they can act on, do not report what is the
person's own to change, and say what the three failures were if that can be read anywhere.

## In short

- **What the three failures were: a time limit of our own, 30 seconds, that nobody had set.** Not the provider's
  refusal. See §1. **It is fixed**: the content planner's pictures now get the time the runbook always said they
  had (up to 90 seconds on the queue).
- **A failed picture now says which kind of failure it was**, in the report's own sentence, with no key, no
  description and nobody's details. See §2.
- **Staff read a sentence they can act on**, in all five languages. See §3.
- **A description the provider's content rules refuse is answered and not reported.** See §2.
- One deploy. See "The deploy".

## 1. What happened on 4 December

It could be read, in two places.

**Nightwatch's timeline of the job** (`get_execution_timeline` on the issue's execution): the last query before the
provider call (`ContentAiGate.php:38`, the allowance) ends at 10:12:24.586 and the first one after it (the lease's
release, `ContentAiGate.php:58`) starts at 10:12:54.588. The provider call took **30.002 seconds**. A refusal by the
provider's content rules comes back in a second or two; thirty seconds to the hundredth is a limit.

**The code, with the real container.** `ImageGenerationService` builds its own client: the time left in this run,
at most 90 seconds on the queue, 45 in a request, and `ImageUsageTransport` around it. It built that client only
when it had none — and its constructor had `private ?ClientContract $client = null`, there so a test could hand
one in. The container fills an optional argument whose class is bound (`Container::resolveClass`: the default is
used only when nothing is bound), and the OpenAI package binds `ClientContract` to the shared client, made with
`openai.request_timeout`: 30 seconds. Read from the container before the change:

```
client injected: OpenAI\Client
transport client: GuzzleHttp\Client timeout=30
```

So since the service has had that argument, in production every picture was asked for through the shared client:
30 seconds whatever the queue's budget, and never through `ImageUsageTransport`. The current image models at high
quality often need longer. The person tried three times in seven minutes and met the same limit each time.

What was **not** read: the three rows' own words (`content_planner_ai_generations.error_message`). No endpoint
answers that column and a session writes nothing to production to find out. They will read as cURL's error 28,
"Operation timed out after 30001 milliseconds", if anybody looks.

No other class is affected: every constructor under `app/` was read by reflection for an optional class-typed
argument (13 of them) and asked whether the container has that class bound. Only this one had.

## 2. The fix and the report

### The service builds its own client

`ImageGenerationService::__construct(ContentVisualBriefService, ?Psr\Http\Client\ClientInterface $http = null)`.
The client is no constructor argument any more; a test's stand-in goes in through `withClient()` (three tests used
reflection for it and now call that), or as `$http` (nothing binds that interface, and the test below fails if
something ever does).

### One reading of the failure: `App\Services\ContentPlanner\ImageFailure`

`ImageFailure::of($exception, $description, $seconds)` reads the provider's exception once and serves three
readers. The kinds, read against the provider's real shapes (its 400 for a wrong value was read from it on
4 December with two requests it refuses before generating anything; the others as it documents them, through the
SDK's own exception classes):

| Kind | From | Code for the person | Reported |
| --- | --- | --- | --- |
| `refused` | code `moderation_blocked` or `content_policy_violation`; or a 400 whose sentence names the safety system or the content policy | `image_refused` (422) | **no** |
| `timeout` | cURL 28, HTTP 408/504, this run's own deadline | `image_timeout` | yes |
| `rate_limited` | HTTP 429 | `image_busy` | yes |
| `billing` | `insufficient_quota` (which also arrives as a 429), `billing_hard_limit_reached` | `image_setup` | yes |
| `access` | HTTP 401/403/404; an unknown model | `image_setup` | yes |
| `provider_error` | HTTP 5xx; an answer with no picture or that is no JSON; a picture made whose file cannot be fetched | `image_provider` | yes |
| `network` | the connection failed | `image_provider` | yes |
| `invalid_request` | any other 4xx: a value of ours the provider refuses | `ai_failed` | yes |
| `unknown` | anything else | `ai_failed` | yes |

Two things the provider's real answers decided:

- **Never by its `type` alone.** `image_generation_user_error` is the type of a moderation refusal and equally of
  a wrong size or an unknown model (`code: invalid_value`). A refusal is told by its code, or by its words.
- The SDK keeps only the response for a 429 and a 5xx (`RateLimitException`, `ServerException`: fixed sentences).
  The provider's type and code are read from that response's body, which is how a used-up quota is told from too
  many requests.

### What reaches Nightwatch

`generateForPost()` reports an `App\Services\ContentPlanner\ImageGenerationFailed` (the provider's exception as its
`previous`, for the application's log) and then answers the person. Its sentence is what an error report shows:

```
Image generation failed: timeout (OpenAI\Exceptions\TransporterException; code curl_28)
Image generation failed: provider_error (OpenAI\Exceptions\ServerException; HTTP 500; type server_error)
Image generation failed: invalid_request (OpenAI\Exceptions\ErrorException; HTTP 400; type image_generation_user_error; code invalid_value)
```

Only what repeats from one failure of a kind to the next, so one fault stays one issue: no provider sentence
(each carries a request id) and no duration. Beside it, one log line (`warning`), which also carries the time the
attempt took — the figure that would have named #43's cause at a glance:

```
Content image failed: kind=timeout class=OpenAI\Exceptions\TransporterException status=- type=- code=curl_28 seconds=30 model=gpt-image-2.6-sunburst message="cURL error 28: Operation timed out after 30001 milliseconds …"
```

The provider's sentence there is cut to 200 characters, on one line, with a key (`sk-…`), a bearer token and an
email address taken out, and the picture's description replaced where the provider repeats it, whole or from its
start. The exception's `context()` carries the same fields for the report's log record. A type or a code that is
not one short word is not repeated at all.

**A refused description is not reported**: one `info` line of the same shape, and the person's sentence. It is
theirs to change, and it would otherwise open an issue each time somebody words a picture the provider dislikes.

The report is made before the post is written as failed: that write can itself be refused (a newer edit, a
cancelled run), and the failure must not go unsaid for it.

`RunContentWork` and the synchronous `POST posts/{id}/image` needed no change: the service answers a
`ContentRefused` with the person's code, which both already pass on. The whole provider sentence stays where it
was, in the failed row of `content_planner_ai_generations`; the post's brief keeps the person's code in
`image_error` (the API still answers `ai_failed` for that field, as before).

## 3. What staff read

`content.ai.error.<code>` in all five bundles, each with what the person can do:

| Code | English |
| --- | --- |
| `image_refused` | The image provider refused this description. Change the guidance or make a new visual brief, then try again. |
| `image_timeout` | The image took too long to make. Please try again. |
| `image_busy` | The image provider is busy. Please try again in a minute. |
| `image_provider` | The image provider had a problem. Please try again in a few minutes. |
| `image_setup` | Images cannot be made right now. Ask an administrator to check the AI setup. |

"Try again" sends the same request once more, so it is not offered after `image_refused` or `image_setup`
(`worthRetrying`, pure, in `content/lib/errors.ts`, beside the rule `ai_model_unpriced` already had). Anything else
still reads "The AI could not finish this. Please try again."

## Tests

- `tests/Feature/Content/ImageFailureReportTest` (39 tests): eighteen provider answers — three shapes of a refused
  description, too many requests, a used-up quota, the billing limit, 500, a gateway's 502 in HTML, 503, a refused
  key (its sentence repeating a key), an unverified organisation, an unknown model, a wrong size, a refusal that
  repeats the description, a time-out, a failed connection, an answer without a picture, an answer that is no JSON
  — each through the real SDK over the service's own HTTP seam, once as queued work and once through the
  synchronous endpoint: the work's code, the brief, the row, the answer without the provider's words, the log line,
  and the report (its sentence naming the kind, class, status, type and code; no description, no guidance, no key;
  none at all for a refusal). Then: a failure nobody foresaw, a refusal of our own passed on untouched, and the
  container: the service is made through it, is handed no client, and the client it builds has more than 80
  seconds on the queue and more than 30 in a request. Two of these fail on the old service.
- `tests/Unit/Content/ImageFailureTest` (7): the cleaning of the provider's sentence, a description repeated in
  part, a type that is not a word, this run's own deadline, a file that cannot be fetched, a refusal against a
  wrong size of the same type, and every code the server can answer worded in all five bundles.
- `frontend/src/content/lib/errors.test.ts` (+2); the English bundle equals the fallbacks and all five carry every
  key (the existing tests).
- No test reaches the provider.

## Sweeps

On the deploy artifact (`origin/main` **34a2a9a** with this change list), PHP 8.5.13:

- SQLite (`scripts/test-php.sh`): 83 scopes, **8,323 passed**, 46 skipped, 0 failed.
- PostgreSQL (`scripts/test-pg.sh hexa_test`, a fresh copy of the template): 8,351 ran, 38 failed, **all 38 on
  `tests/pgsql-known-failures.txt`** (`scripts/pg-known-failures.py`). The Content suites there: 525 and 153 passed.
- Larastan: no errors. No baseline entry added: the one finding the change made (a property never assigned) was
  answered by `withClient()`.
- Frontend: `tsc -b` clean; Vitest 518 files, **7,715 tests**; lint passes (1,375 legacy diagnostics, as before);
  a fresh build.

`main` moved twice while this was built (a documentation commit, then the other session's deploy). The sweeps
above are of the last base: the earlier ones (8,294 on SQLite) were of an artifact that was never pushed.

## The deploy (4 December, 17:11 UTC)

- Production **86a7299** by the source-patch recipe on `origin/main` **64ef34a**: source patch **417d5d2** — 22
  files, 6 added, 16 changed, none deleted; parity: the artifact's source equals the branch tip, file for file.
  Fresh build **86a7299** (563 files). No migration.
- The artifact was built and swept on `34a2a9a`. `git fetch origin main` straight before the push showed one more
  commit, the other session's record of its own deploy (`64ef34a`: `docs/handoff/2026-12-04e…`, one file, read
  before anything else). The two deploy commits were put on top of it; source and build are unchanged by that.
- Before it, the account's sessions and the newest `claude/*` branches were listed: one other session, finishing
  its own deploy's record, nothing else at work on this job.
- **Live by content** (17:14:47 UTC, three minutes after the push): `/login` names `index-CNZjB2M-.js` (the bundle
  before, `index-CebXtg_v.js`, answers 404); the Content workspace's chunk holds "The image provider refused this
  description" with the other four sentences and the German one; `/up`, `/login`, `/content`, `/loyalty`, `/crm`,
  `/time`, `/account/team`, `api/v1/modules` 200. Read through the rollout: `/up` 200 at every reading.
- **What could not be read**: the server change itself. It shows only when somebody asks for a picture, and a
  session writes nothing in production. The bundle Cloud built from the same commit is the evidence that 86a7299
  is what runs.
- No read with the admin API token; everything was public.
- CI on 86a7299: https://github.com/vkolotikov/hotel-tech-loyalty/actions/runs/47384300649 — all eight jobs green (17:36 UTC).
- The branch was brought up to `main` by a merge: its source equals main's. The next source-patch baseline is
  `86a7299`.

## Found and not changed

- **Nobody has yet made a picture in production with the new limit.** A session does not write to production, so
  the proof there is the next picture somebody asks for. The first report of the new kind to watch for is
  `Image generation failed: timeout (…)` with `seconds=90` in its log line: that would mean 90 seconds is not
  enough either, and the answer then is the model's quality or size, not a longer limit (the job has 110 seconds).
- `ImageUsageTransport` (2026-11-13) is in the path in production for the first time with this deploy. Its tests
  drive it through the real SDK; production had never run it.
- Whether production sets `CONTENT_PLANNER_IMAGE_TIMEOUT` cannot be read from here. The default is 120, above
  the 90 the run allows; a lower value there would now show in the log line's `seconds`.
- Every other use of OpenAI in the application (`OpenAI::chat()` in the CRM, the chatbot, engagement) goes
  through the shared client and its 30 seconds on purpose. Not touched.
- The post's API answers `visual_brief.image_error` as `ai_failed` whatever the stored code, as before: nothing
  reads it, and the work's own `error` is what the page words.
- The full admin has no screen for the content planner's pictures; only the Content workspace words these codes.

## Cloud container notes (additions)

- **Nightwatch is connected in a cloud session now** (the Laravel connector): `get_issue` with the application's
  id, and `get_execution_timeline` with the issue's `execution_reference.url`. The timeline lists every query with
  its file, line and time; a gap between two queries is the time of whatever ran between them. Outgoing requests
  made by a client of our own (not Laravel's `Http`) are not counted there.
- `scripts/prefill-composer-cache.py` needs its three arguments (the head of the script). Without them it stops,
  and a `composer install` after it clones every package in full: 8.6 GB under `~/.cache/composer/vcs` here before
  it was stopped. Delete that folder.
- The provider's error shapes can be read for nothing: a request it refuses before generating (a size of `1x1`, an
  empty description) answers its real envelope in a second. `api.openai.com` is connected to the session; the key
  is the proxy's, and a client is given a dummy one.
- A test fake for exceptions (`Exceptions::fake()`) counts an exception that only passes through the handler on
  its way to an answer (a `ContentRefused`, which reports nothing): count the class meant, not every report.
- Two sessions deployed this afternoon. `git fetch origin main` showed a documentation commit of the other one
  between this branch's start and its deploy; a change list built from `git diff origin/main HEAD` before merging
  `main` in would have put that file's older text back. Merge `main` into the branch first, then build the list.
  Its deploy then landed during this one's sweeps: the worktree was made again on the new `main`, the build with
  it, and every sweep run again. The two sessions told each other which files each touched.
- `git worktree remove --force` stops at a directory the tests wrote into (`storage`) and leaves half a worktree;
  a command chained after it then runs somewhere it should not. Remove what is left by hand
  (`rm -rf <the worktree>`, `git worktree prune`), one step at a time.
- A sweep and a build do not share a worktree at one moment: `AdminShellIsNotStaticallyServableTest` reads the
  built shell. Build after both sweeps have passed `tests/Feature/Landing`.

## Open

- Nightwatch #43: see "After the push", at the end of this file.
- Still the owner's, unchanged: `LOYALTY_APP_URL` in billing's Cloud settings (`2026-12-03g`, "Open"), and
  whatever `2026-12-04e` lists.

## After the push

- **Nightwatch #43 is resolved** (17:16 UTC), with a comment saying the cause (the 30 seconds, as read from the
  job's timeline) and what changed. Nightwatch opens it again by itself if the old sentence recurs; a failure of
  the new kind is a new issue with its kind in the title. No other issue is open on the application.
- For whoever reads the next one: `Image generation failed: timeout (…)` with `seconds=90` in its log line is the
  one that matters (see "Found and not changed").
