# Control over the knowledge answers — runbook

The owner (2026-12-05): "more control of knowledge". Found on a live brand with a site in Latvia and a site in the
UK whose answers describe its London courses, with prices in pounds: a Latvian enquiry was answered from them.
Nothing said which market or channel an answer is for, or until when it holds. Since this release an answer carries
four controls, one rule reads them, and every reader of answers goes through that rule.

Read with `docs/crm-workspace.md`, "The market an enquiry belongs to" (how an enquiry's market and currency are
settled) and "How an email is planned and written".

## The four controls

Columns of `knowledge_items` (migration `2026_12_05_150000_add_use_controls_to_knowledge_items`). Every one is
optional; an answer written before them, or by a form that does not know them, reads as before.

| Column | Values | Empty / default | What it does |
|---|---|---|---|
| `markets` | a list of ISO 3166-1 alpha-2 codes, upper-case, 40 at most (`KnowledgeItem::MARKETS`, `MARKETS_MAX`) | `NULL`: every market | An enquiry from another market is not answered from it. |
| `use_in` | `all`, `email`, `chat` (`KnowledgeItem::USE_IN`) | `all` | `email`: the CRM's email drafts and the inbox's reply drafts. `chat`: the website's assistant only. |
| `always_in_emails` | boolean | `false` | Every email draft of the brand is handed it, whatever the customer asked. |
| `valid_from`, `valid_until` | calendar days, both inclusive | `NULL`: no first / last day | Outside them the answer is used nowhere. It stays in the list, as upcoming or expired. |

A day is a plain `Y-m-d` on both sides (the model writes and reads it as that), never an instant: no time zone can
move it. "Today" is the venue's day, `App\Services\Appointments\VenueClock::today()`, as everywhere in the CRM.

## The one rule

`App\Models\KnowledgeItem::usableFor(Builder $answers, string $channel, ?string $market, string $day)` decides
whether an answer may be used. A reader scopes the library (its organisation, its brand, the active rows) and asks;
no reader decides for itself. The answer is three things:

- `sure`: the answers for this channel (or for all) inside their dates, less those kept for other markets. With a
  market known, an answer is in it when it names no market or names this one.
- `labelled`: only while the market is **not** known — the answers that name markets. A reader may use one only where
  nothing of `sure` answers the question, and hands it over with its markets after its title
  (`KnowledgeItem::labelled()`: "Course prices (for: GB, IE)"), so that nobody presents it as holding everywhere.
  The label is added to what is handed over, never saved.
- `markets`: the markets of each labelled answer, by its id.

The channel and the dates are a query (`scopeUsableOn`); the markets are filtered in PHP after one small query for
the rows that name any, because a JSON condition that reads the same on PostgreSQL and SQLite is not worth having
for a library of a few hundred rows. With no control set on any answer, `sure` is the library as it was and
`labelled` is null: every search returns exactly what it returned before (`EmailAuditRegressionTest` and
`EmailReviewFixesTest` pass unchanged).

A reader that serves every channel asks for `KnowledgeItem::USE_ALL` and gets only the answers meant for all.

## Every reader of answers

| Reader | Where | Channel | Market |
|---|---|---|---|
| The website's assistant (text and voice), the members' chatbot, the "Try it" chat, the Messenger auto-reply | `KnowledgeService::getKnowledgeContext()` (default), `searchRelevantItems()` | `chat` | not known |
| The inbox's "Draft a reply" | `Crm\ReplyDrafter` → `getKnowledgeContext(channel: USE_EMAIL)` | `email` | not known |
| The lead assistant: pooled search, planned search, the search planner's titles, the price list's currencies, the price lists of the enquiry's product, the pinned answers | `KnowledgeService::forSales()`, `forSalesQuestions()` (`Crm\SalesQuestionSearch::retrieve()`), `salesTitles()`, `priceCurrencies()`, `withPriceLists()`, `withPinned()` | `email` | `EmailPricing::market()` |
| Fine-tuning: export, start and its count | `Admin\TrainingController` → `KnowledgeService::forChatTraining()` | `chat` | not known |
| The company profile's capture | `KnowledgeService::captureSources()` | `all` | not known, and no labelled answer: a profile is said to everybody |
| The Content planner's "common questions" and its readiness count | `ContentKnowledgeService::loadFaq()` → `KnowledgeService::everyUsable()` | `all` | not known |

Not readers, and so not under the rule: the knowledge page's own list (`KnowledgeBaseController::indexItems`, which
shows every answer with how its dates stand), and the counts of the library (`KnowledgeService::inventory()`,
`CrmSetupProgress`, the admin AI's status, the fine-tuning page's `total_items`). Documents have no controls.

A reader with a question (a chat message, a search) uses a labelled answer only when nothing sure matches that
question. A reader without one (the fine-tuning export, the Content planner) is handed the labelled answers after the
others, each with its markets in its title. A new reader of answers goes through `usableFor`, by one of the methods
above or a new one beside them; it never reads `knowledge_items` with its own conditions.

## The market of an email

`EmailPricing::market(Inquiry $lead, ?Guest $guest)` is the customer's country by their own record, failing that the
country of our own site they enquired on — what `evidence()` already read for the currency. `LeadAssistantContext::collect()`
hands it to every knowledge call.

- **Known.** Answers with no market, or naming this one, are used; the others are not read, searched or counted. The
  search planner is told only the titles this market may be given. `priceCurrencies($brand, $house, $market)` counts
  only those answers, so the enquiry's currency is settled from that market's own price list: a list kept for
  Latvia is no price for Germany (`pricing.no_price_for_this_market` when the general list is in another currency).
- **Not known** (a `.com` site, no country on the contact). Answers with no market are used. One that names markets
  is the last resort of a question nothing else answers, labelled. The planned search judges each question on its
  own: a price question may get the labelled price answers while the question beside it gets the general one. The
  price list counts every answer an email may use.

## Pinned answers

`KnowledgeService::withPinned()`, called for every email draft (the modes of `LeadAssistant::EMAIL_MODES`): the
answers with `always_in_emails`, usable for the enquiry's market by the same rule, five at most by priority, each cut
to 1,200 characters, added to `brand_knowledge.answers` after the search's hits with the kind `pinned_brand_answer`.
One the search found as well is handed over once, as the search's own hit. With no market known only the pinned
answers that name no market are added. They are current answers of the brand like any other: `EmailPriceCheck` and
`EmailTermsGuard` read them as they read the rest, so a figure in one may be stated. The lead's brief is not handed
them.

## The price lists of the enquiry's product (2026-12-07)

`KnowledgeService::withPriceLists()`, called for every email draft after the search and before the pinned answers. A
search follows the newest message, and the product is usually named in the first: an enquiry for metal cards whose
latest message asked about boxes was handed another product's prices and stated none. So the lists are chosen from
everything that names the product (what the form recorded, the lead as it was written up, what staff asked for, the
customer's newest messages and their first) by `Crm\PriceLists::about()`.

- A price list is a usable answer (the same rule: emails, this market, today) with three amounts or more that is not
  a programme's (reseller, membership). Five at most, 4,000 characters each and 10,000 together, cut by
  `App\Support\TextRoom` at the end of a line so that no figure is halved; kind `price_list_for_this_enquiry`.
- One the search found as well is handed over once; where the search's copy was cut shorter, the fuller one replaces it.
- A reseller's question gets none: its prices are the partner answers'.
- The price and terms checks read these lists like any other answer, so a figure in one may be stated; an answer
  kept for the website chat alone (`use_in: chat`) is never among them.

What a manager does with it: keep each product's prices in one answer per product, service and plan, with the product's
own words in its title and keywords. An answer that only sends the customer to a price page belongs to the chat
(`use_in: chat`) once the figures themselves are in a list an email can state.

## The API

`POST` / `PUT /v1/admin/knowledge/items` take the five fields beside the old ones; each is taken only when sent, so
the full admin's knowledge page, which sends none of them, leaves them as they are.

- `markets`: an array (or null); codes are trimmed, upper-cased and de-duplicated, then each must be in the fixed
  list; 40 at most. An empty array is stored as `NULL`.
- `use_in`, `always_in_emails`: required columns with a default. A null or an emptied value is refused with a 422
  (`filled`, never `nullable`) and never reaches the table; left out, a new row gets the table's default.
- `valid_from`, `valid_until`: `Y-m-d` or null; the last day is not before the first, judged on the answer as it will
  be saved.
- An answer for the website chat alone cannot be pinned to every email.
- The two checks between fields are asked only of a request that names one of those fields.

Every answer in a response carries its controls, `markets` as a list and `validity`: `current`, `upcoming` or
`expired` on the venue's day (`KnowledgeItem::validityOn()`). `GET knowledge/items` is the array it always was;
`GET knowledge/items?controls=1` answers `{items, today, controls: {markets, markets_max, use_in}}` — what the
CRM's form offers. No route was added.

`App\Services\Integrations\FdsBuilderKnowledge` writes none of the controls: its rows are for every market and
channel, and what a manager sets on one of them survives the next refresh.

## The CRM's Knowledge tab

`frontend/src/crm/assistant/`: the answer's form has "Where and when it is used" (`AnswerControls.tsx`) — Markets
(chips; the countries are the server's list, named by the browser's `Intl.DisplayNames`; none chosen is "Every
market"), Use in (All / Emails / Website chat), "Always include in emails" (off and disabled for a chat-only answer)
and Valid from / until. A row of the list says what its controls hold in small pills: its markets, "Emails only" or
"Chat only", "In every email", "Expired" or "Upcoming" (the server's `validity`, never worked out in the browser).
The "Expired: n" chip shows the expired answers alone. "n of m in use" counts the answers switched on and inside
their dates. Every decision is a pure function of `knowledge.ts`; every word is `crm.assistant.knowledge.*` in all
five bundles. The full admin's knowledge page is unchanged.

## What to do for a brand with two markets

1. In HexaTech CRM, AI assistant, Knowledge: open each answer that holds for one market only (a price in that
   market's currency, a venue, a delivery rule) and choose its market under Markets. Answers that hold everywhere stay
   as they are.
2. Add the other market's own answers, each with its market.
3. Pin what every email must respect (payment terms, a legal note) with "Always include in emails": five at most
   are handed over, by priority.
4. Give an offer its last day instead of deleting it; it stops being used the day after and stays under "Expired".

## Tests

- `tests/Feature/CrmWorkspace/KnowledgeControlsTest.php`: the live case end to end (a Latvian and a UK draft), each
  control against every reader, the venue's day, the pin with the price check, the form's refusals, the model's.
- `tests/Feature/Content/KnowledgeAnswersTest.php`: the Content planner's reader.
- `tests/Feature/CrmWorkspace/FdsBuilderKnowledgeTest.php`: the builder's rows carry no control and keep a manager's.
- `frontend/src/crm/assistant/knowledgeControls.test.ts`, `KnowledgeControls.test.tsx`: the form's and the list's
  decisions, and what is on the screen.
- On PostgreSQL: `scripts/test-pg.sh <test database> tests/Feature/CrmWorkspace/KnowledgeControlsTest.php tests/Feature/Knowledge`.

## Known limits

- The website's assistant does not know a visitor's market: an answer for one market reaches the chat only as the
  labelled last resort. Handing the widget's own site to the rule as a market would be the next step.
- There is no bulk edit: a library kept for one market is given its market answer by answer.
- A labelled answer in the fine-tuning export has its markets in the question it is trained on.
- Documents have no markets, channel or dates; a document is current or background only (`reference_only`).
- `KnowledgeService::inventory()` counts the library, not what a capture of the company profile would read.
