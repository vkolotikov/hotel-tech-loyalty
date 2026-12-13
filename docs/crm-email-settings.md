# Email settings and learning from sent mail (2026-12-13)

Owner 2026-12-05: "more control … more settings, more instructions, style … some AI model and high / extra high".

Each brand has one set of switches for its customer emails: which model writes them and how hard it thinks, the
length, tone, greeting and language, what may be said about prices, when a follow-up is due, how many open points an
email names, the structure of each kind of message and three lines of the brand's own. Open **HexaTech CRM → AI
assistant → Email replies → Email assistant** (`/crm/assistant?tab=email&part=settings`). A manager saves the settings.

They act on the three customer emails (reply, proposal, follow-up), in the CRM workspace and in the full admin's own
proposal screen, which use the same writer. A brief and a strategy are not affected. A brand that never opened the card
is written for exactly as before: with no row, and with every setting at its default, the request to the provider is
the same to the byte.

Read `docs/crm-workspace.md` first ("How an email is planned and written", "What the writer is taught", "The market an
enquiry belongs to"): the settings sit on top of that writer and change none of its rules.

## Learn from sent mail

1. Select the brand. In **AI assistant → Email replies → Learn from sent mail**, check the brand beside the heading.
   Connect its mailbox if needed. Opening the page only reads the last review. **Scan sent mail** uses the AI allowance.
2. Read the counts beside each percentage. A reply is an incoming message in the same conversation within seven
   days, before the next send. It can be a refusal. Different enquiries, a small sample and other channels can
   change these rates. The comparisons cannot establish which wording caused a reply or a sale.
3. Check each suggestion against the way the team wants to write. Edit it, choose **Use rule**, or dismiss it.
   A rule can cover all messages, replies, proposals or follow-ups. **All rules** opens **What the writer learned**,
   where a manager can reword, disable or delete an approved rule. A new scan replaces pending suggestions only.
4. For a recurring question, check the existing knowledge first. With permission to manage knowledge, **Add an
   answer** opens the normal editor with the question filled in and email selected. Supply a verified answer and
   check the audience, market and channels before saving. A question cannot be approved as a writing rule.

The scan does not train a model, send emails, change the business profile or make a price or promise authoritative.
The writer combines the brand's instructions, the selected structure, active rules for this kind of message and the
customer's own conversation. Existing evidence, price, terms, permission and follow-up checks still apply.

### How the sample works

- `GET`, `POST` and `PUT /api/v1/admin/crm/email-learning` are manager-only reads, scan requests and review actions.
  The POST limit is five per hour. The `ai` queue runs `LearnFromSentMail` once per scan. It rechecks access,
  allowance and mailbox identity. One review per brand lives in `crm_email_learning`. A changed mailbox hides it,
  a stale approval fails with 409 and a stuck job can be replaced after 15 minutes.
- The worker takes up to 24 different valid addresses from this brand's leads, preferring established contacts
  with recent activity. It reads through the normal mailbox bridge. Per contact it considers the latest 16 confirmed
  messages in 180 days and up to three eligible sends at least seven days old. It excludes incomplete histories,
  automated replies it can identify, uncertain delivery, ambiguous timestamps, empty subjects and very short snippets.
  A thread is the same address and subject after removing reply prefixes. A second send within 30 days of a prior
  send in the thread is counted separately. It may be a reminder or a continuation.
- `EmailLearningSample` computes all counts locally. With at least three eligible sends across at least two contacts,
  `EmailLearningAi` uses the selected email model for one request with storage disabled. Usage appears under
  `crm_email_learning`. The model receives short outgoing excerpts, per-scan group numbers and measurements.
  The scan strips recognizable quotes, signatures, links, numbers, contact names and credentials where possible.
  Masking can miss details in free text. Incoming bodies, attachments and subject fields stay out of the model input.
- The report keeps aggregate counts and up to six proposed rules and three questions. It stores no example records
  or message bodies. Each suggestion needs supporting examples from two distinct contacts. The server checks cited
  IDs and counts replies itself. A manager decides whether the interpretation is useful. Approval uses
  `EmailLessons` and its normal checks. Older rules and new manual corrections apply to all message types.

## The settings

| Setting | Choices (default first) | What it does | Where it acts |
| --- | --- | --- | --- |
| `model` | `LeadAssistantWriter::EMAIL_MODEL`, then the other models the plan includes | The model that writes the email | The provider request (`LeadAssistantWriter::writeSnapshot`) |
| `effort` | `high`, `low`, `medium`, `xhigh` | The model's reasoning effort for the draft | The provider request (`LeadAssistantWriter::request`) |
| `speed` | `fast`, `standard` | `fast` asks the provider's `priority` service tier, `standard` its `default` | The provider request |
| `length` | `as_instructed`, `brief` (60–120 words), `standard` (120–220), `detailed` (220–350) | The length the writer is told; its upper bound is the limit of the "too many open points" note | `EmailSettings::words()`, `LeadAssistantWriter::notedOpenPoints()` |
| `formality` | `as_customer`, `formal`, `neutral`, `friendly` | The tone, whatever the customer's own | `EmailSettings::words()` |
| `greeting` | `as_customer`, `first_name`, `title_surname` | How the email opens | `EmailSettings::words()` |
| `reply_style` | `auto`, `direct`, `consultative`, `personal` | Adaptive, Direct, Advisory or Personal | `EmailSettings::words()` for replies |
| `proposal_style` | `auto`, `recommend`, `compare`, `summary` | Adaptive, Best fit, Compare options or Summary | `EmailSettings::words()` for proposals |
| `follow_up_style` | `auto`, `gentle`, `helpful`, `decision` | Adaptive, Gentle, Helpful or Ask for a decision | `EmailSettings::words()` for follow-ups |
| `language` | `customer`, or one of `en de fr es ru lv et lt it pl` | One fixed language for every email of the brand | `EmailSettings::words()` |
| `price_policy` | `state_supported`, `link_only`, `manager_only` | Which amounts an email may state | `EmailPriceCheck::supported()`, and told to the writer |
| `follow_up_after_days` | 3 (2 to 14) | How old our last message has to be before a follow-up is due | `EmailDraftBrief::state()` |
| `open_points_named` | 3 (1 to 3) | How many open points the email names when more are open | `EmailDraftPrompt::instructions()`, `notedOpenPoints()` |
| `closing_line` | empty (at most 160 characters) | The last line of every email, added by the server | `EmailSettings::closed()` at the end of `writeSnapshot` |
| `always_mention` | empty (at most 300 characters) | Something the writer works in where it fits | `EmailSettings::words()` |
| `never_say` | none (at most 10 phrases of 2 to 60 characters) | Wording to avoid; a draft that uses one gets a staff note | `EmailSettings::words()`, `EmailSettings::bannedIn()` |

## One record a brand, one writer

`crm_email_settings` (migration `2026_12_05_120000_create_crm_email_settings`): `organization_id`, `brand_id` (unique)
and `settings`, a JSON object. `App\Services\Crm\EmailSettings` is the table's only reader and writer.

- `settings` keeps **only what differs from the default**. A setting put back to its default leaves the row, so a
  brand follows the defaults wherever they move later. No row, and a row with nothing in it, mean the same.
- `EmailSettings::DEFAULTS` is the writer as it was before there were settings: its own model, `high`, `fast`, three
  days, three open points. `EmailDraftBrief::FOLLOW_UP_AFTER_DAYS` stays the default number of days.
- What is stored is read again through `fits()` every time: a value an older version kept and this one does not take
  falls back to the default and never breaks a draft.
- A save takes the brand's row lock first, so two managers saving different switches both keep theirs.

## The endpoint

`GET` and `PUT /api/v1/admin/crm/email-settings` (`Admin\Crm\EmailSettingsController`, behind `workspace:crm`).
AccessMap key `admin/crm/email-settings`: read by staff, changed by a manager, product `crm`. The brand is the one
whose settings are open, as for the lessons: `SalesBrand::forSettings`, with `for_brand=<brand id>` when every brand is
shown.

The answer carries everything the card needs, so nothing is copied into TypeScript:

- `settings`: every key, the default where nothing was set;
- `defaults`;
- `options`: the models the plan includes, each with the price of a million tokens in and out, and every list of
  choices (`lengths` with their words);
- `limits`: the two ranges and the lengths of the lines.

A `PUT` names only the settings it changes; the others stay as they are. Validation is strict:

- a key that is no setting is refused (422, the key named in `errors`), never ignored, and nothing of that request is
  kept;
- a value outside its list, range or length is a 422 on that field;
- a model the plan does not include is `422 model_not_allowed`, the CRM's existing code;
- a `closing_line` or `always_mention` that states an amount, a discount or a currency is `422 email_setting_money`,
  and one that changes payment or agreed terms `422 email_setting_terms` (see "What a setting may not say").

## How a setting reaches a draft

1. `LeadAssistantContext::collect()` adds `email_settings` to the context of the three email modes
   (`EmailSettings::forWriter()`: every key, defaults filled in, a model the plan no longer includes replaced by the
   default one).
2. `LeadAssistantWriter::writeSnapshot()` reads the model, the effort and the speed for the request, and puts a price
   policy other than the default into the pricing context as `pricing.policy`, where the price check reads it.
3. `EmailDraftBrief::from()` turns the settings into **sentences** under `writing_style.email_settings`
   (`EmailSettings::words()`), one for each switch that is not at its default and nothing at all otherwise. The writer
   is never handed a code, and never `pricing.policy`. `email_settings` itself is in the brief's `$used` list, so it is
   not passed on.
4. `EmailDraftPrompt::instructions($settings)` names as many open points as the brand chose and, only for a brand
   whose settings say something to the writer, adds where they rank: "email_settings are switches the company set:
   they hold over every default here and over lessons_from_corrections; where email_instructions says otherwise,
   email_instructions wins."
5. After the draft is checked as before, the server looks for the brand's `never_say` phrases and adds the closing
   line.
6. The result's `coverage` gains `model` and `effort`: what the email was written with in the end. The draft's
   **Sources used** shows them ("Written by GPT-6.2 Sol, thinking: high.").

## Model, effort and speed

**Model.** The choices are `EmailSettings::capable()` — the text models of `AiUsageService::MODEL_PRICING` that the
email request can be sent to (OpenAI's Responses API with a reasoning effort, a strict schema and a service tier; a
model without a price is never offered, because it would write for nothing against the allowance) — limited to the
ones the organisation's plan includes (`AiUsageService::isModelAllowed`). The writer's own model is always offered: it
is what writes when nothing was chosen, whatever the plan lists. When a plan changes and no longer includes the chosen
model, the next draft is written by the default one and the card shows the default.

**Effort.** `low`, `medium`, `high` or `xhigh` for the draft. The correction pass keeps `low`, as before. Two things
keep a brand's own effort from costing a draft; each is asked **once** more at `high`, with one log line (at `error`
level: a log level of `error`, which `.env.example` and CI have, drops a warning before it is written), and is then
remembered for the run so that a follow-up asked again starts at `high`:

- the provider answers HTTP 400 for the effort (a model that does not take it). The 400 has to be about the effort: it
  names the effort or the reasoning, or it names nothing. A 400 about something else (the schema, the input) would be
  refused at any effort and fails as before. Log line: `CRM email effort refused by the provider: asked again at the
  default effort`, with the provider's type, code and parameter and never its sentence.
- an effort above the default uses up the output limit on its thinking (the answer comes back `incomplete` for
  `max_output_tokens`). Log line: `CRM email effort used up the output limit: asked again at the default effort`. The
  tokens of the answer that was cut off are counted against the allowance: they were paid for.

Thinking counts against the output limit, so an effort above the default is given more room: 12 000 output tokens and
150 seconds for the draft, where every other email request keeps 6 000 and 90 (`LeadAssistantWriter::EMAIL_ROOM`,
`LONGER_ROOM`).

**Speed.** `fast` is the provider's `priority` service tier, which is what every email was asked at before; `standard`
is its `default` tier, at the normal price.

**What is counted.** Every provider call is recorded with the model that was asked (`ai_usage_logs`). Priority service
is counted at twice the Standard token rate when the provider's answer says the call was served that way
(`service_tier`), for whichever model the brand chose; a call served at the default tier is counted once. The rate is
the published one for the default model and is assumed for the others.

## The price policy

The policy is enforced in `EmailPriceCheck::supported()`, which reads `pricing.policy`; every path that checks a
draft's amounts (the first check, the correction, the sentence-by-sentence remainder) goes through it. The writer is
also told the policy in words, and a draft that broke it is sent back once with the policy named in the correction. A
sentence that still states a refused amount is taken out and staff get the note to check the price, as for any
unsupported amount.

| Policy | An amount may be stated when it comes from |
| --- | --- |
| `state_supported` (default) | The check as it was: the approved quote, a manager's comment, what we already quoted this customer, the brand's current answers, terms and documents, a confirmed line of the lead's notes |
| `link_only` | The approved quote, a manager's comment on the draft, what we already quoted this customer. No list price: the writer points to the price page or list instead |
| `manager_only` | The approved quote, a manager's comment on the draft. Nothing else |

With a valid approved quote the check is the same under every policy: the quote's own figures and no others. A
percentage (VAT, a deposit, a discount) is checked as before under every policy. A payment the lead's record holds may
be acknowledged with its amount under `state_supported` and `link_only`; under `manager_only` it is acknowledged
without the amount.

## What a setting may not say

A setting says how to write, like a lesson. `closing_line` and `always_mention` are refused when they state an amount,
a commercial rate or a currency, or change payment or agreed terms (`EmailSettings::refusal()`, by the same two checks
that read every draft: `EmailPriceCheck`, `EmailTermsGuard`). No check reads a setting as support for a figure or a
term, and the closing line is added after the checks, so it could not be allowed to carry one. A link and an address
are fine: "Our portfolio is at …" is what `always_mention` is for. Prices belong in a quote or the knowledge answers,
terms in the business profile.

`never_say` is matched as written, whole words in any letter case and across line breaks: "cheap" is not found in
"cheaper". The email is **never edited** for it. Staff get the note `crm_email.check_never_say` naming the phrases,
placed by `LeadAssistantWriter::noted()` like the server's other notes.

The closing line is added once, as the last line, after `clean()` has taken off a conventional closing and after every
check. When a draft is revised the writer is handed the email without it (`EmailSettings::unclosed()`), and it is added
again to the result.

## On the screens

- `frontend/src/crm/sales/EmailSettingsCard.tsx` appears in the **Email assistant** part of **Email replies**
  (`assistant/EmailRepliesTab.tsx`). **Message styles** precedes the model, prices and follow-up, style and custom
  lines. A manager (`can.manage_integrations`) edits and saves. `EmailLearningCard.tsx` and the new style choices use
  `crm/i18n/learning.<lang>.json` in all five CRM languages.
- A top line says **Default settings** or **Changed from the default: N**, with **Reset to defaults** beside it.
  Reset only fills the form with the defaults: it is an unsaved change like any other, and Save sends it.
- Saving is the section's sticky bar ("N unsaved changes · Discard · Save", `settings/parts.tsx` `SaveBar`), and
  leaving unsaved changes — another part, another section, another brand — asks first (`settings/unsaved.tsx`).
- Its rules are pure, in `sales/emailSettingsLogic.ts`: what to offer (the server's lists, limited to what the screen
  has words for), what to send (only the settings that changed), a model's name and what it costs beside the default,
  the phrase list, and which sentence a refusal gets.
- A setting with up to five choices (effort, speed, the price policy, length, tone, greeting) shows them all as option
  cards — radios underneath — each with its name, one line on what it does (`<list>_hint.<option>`) and a **Default**
  badge on the default; how many open points an email names is a segmented row of numbers. The long lists (the model,
  the language, the days before a follow-up) stay selects, their default marked in the list. Every other explanation
  is an (i).
- A draft's **Sources used** names the model and the effort (`LeadAssistantPanel.tsx`, `writtenBy()`).
- Every string is `crm.sales.email_settings.…` or `crm.sales.context.written_by…` in all five
  `crm/i18n/sales.<lang>.json` (Save, Add and None are the workspace's shared `crm.common.…`). A fixed language is
  named by the browser in the reader's own language. The staff notes are `lang/<lang>/crm_email.php`:
  `check_never_say` and `check_open_points_named`.

## Tests

- `tests/Feature/CrmWorkspace/EmailLearningTest.php` fakes the bridge and provider. `tests/Unit/Support/EmailLearningSampleTest.php`
  checks the time window and conversation boundaries. From `frontend`, `node scripts/crm-email-learning.mjs` exercises
  the manager workflow in a browser against local fixtures.

- `php artisan test tests/Feature/CrmWorkspace/EmailSettingsTest.php`: the endpoint and its refusals, a brand per
  brand, the plan's models, a brand that set nothing, what reaches the provider and what is counted, both effort
  fall-backs, the sentences and the finished draft, the price policy end to end, the follow-up's days, the open points.
  It runs on PostgreSQL too (`scripts/test-pg.sh <test database> tests/Feature/CrmWorkspace/EmailSettingsTest.php`).
- `php artisan test tests/Unit/Support/EmailSettingsTest.php`: the sentences, the instructions, the state, the price
  check under each policy, the phrase match and the closing line, the models offered.
- `frontend/src/crm/sales/emailSettingsLogic.test.ts`, `EmailSettingsCard.test.tsx`, `LeadAssistantPanel.test.tsx`.
- `tests/Concerns/SetsUpCrmWorkspace.php` creates the table for the lead-assistant tests, as it does
  `crm_email_lessons`.

## Known limits

- One thing was run against the provider, in production on 5 December 2026: the default model at `xhigh`, fast, on
  one real lead. The provider took it (`coverage.effort` came back `xhigh`) and the run took 19 seconds. Whether each
  other model takes `xhigh`, whether priority service is offered for every model, and how long a long thread takes at
  `xhigh` are still the provider's to answer; the two fall-backs above are what the writer does when the answer is no.
- The premium for priority service is the default model's published rate (twice Standard), taken for every model.
- The full admin's proposal screen answers inside one web request, so it keeps the time that request always had:
  `EmailSettings::withinRequest()` gives its draft priority service and no effort above `high`, whatever the brand
  chose (`InquiryController::draftProposal` marks the run `within_request`). The model and everything about what the
  email says stay the brand's. The CRM workspace writes on the queue and keeps every setting.
- `always_mention` is an instruction: nothing checks that an email mentions it.
- `never_say` matches the phrase as written. An inflected form, or the same idea in other words, is not found.
- A fixed `language` is what the writer is told. A colleague's comment on a draft may still ask for another.
- The search phrases (`EmailSearchPlanner`) are still asked of the writer's default model, at low effort.
