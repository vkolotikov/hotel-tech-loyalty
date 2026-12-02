# CRM email assistant: fixes after the live audit of 1 December (evening)

> **Status, 2 December:** all fifteen items below are changed and deployed; how each was settled is in
> `docs/crm-workspace.md` "The second round of the audit". Still open: item 5 at its source (the mail bridge's own
> repository), item 10's missed case (a colleague on a public mail domain when no address of ours is verified), and
> the business facts at the end of this file, which the owner gave on 2 December (they are now in the brand's
> knowledge answers and profile; only prices in AUD stay quoted by hand). This file stays as the record of what was
> found and why.

A brief for the next coding session (written for Codex, usable by any agent). It is self-contained: read
`CLAUDE.md` ("CRM-workspace code rules", the two email bullets at its end) and `docs/crm-workspace.md`
("How an email is planned and written", "The live audit of 1 December") first, then work through the items below.

## Where things stand

- Production is `main` at `f06b67968` (two releases of 1 December: the planned email, then one settled currency,
  the latest message answered as a continuation, the terms guard, Word documents that read).
- A live audit of the FDS Cards brand (organisation 19, brand 23) ran after that release: settings, 71 knowledge
  answers, the one company document, and five draft-only generations on real leads. Nothing was sent.
- Three of the five drafts were right as written (a UK sample question answered in pounds from what we had quoted;
  a file hand-over acknowledged in 35 words; a German one-question reply in German). Keep that behaviour.
- The remaining faults are below. Items 1 to 5 were seen on live leads today; items 6 to 15 were reproduced
  against the code of `f06b67968` by calling the methods directly.

## Rules for this work

- Keep the workflow as it is: one editable customer email with a few staff notes. No new stage, questionnaire or
  approval screen.
- A fix to what a draft says starts with what the writer is handed (`EmailDraftBrief`) or with a server check;
  change `EmailDraftPrompt` only together with the context or the check it rests on. No cosmetic prompt growth.
- Money has one place, `App\Services\Crm\EmailPricing`; a new source of a price goes into `EmailPricing::settle`
  and `EmailPriceCheck` together.
- Every finding gets its case in `tests/Feature/CrmWorkspace/EmailAuditRegressionTest.php` (company names only,
  never a customer's correspondence). Run the suites by directory with PHP 8.5, never a bare `php artisan test`;
  run the new cases on PostgreSQL with `scripts/test-pg.sh`. New words for staff go into all five
  `lang/<locale>/crm_email.php` files.
- Do not send customer emails, change a lead's stage or start a paid order. At most three live generations to
  confirm the result; local tests for everything else.
- Deploy by the source-patch recipe (`docs/landing-page-builder.md` §6) when the suites are green.

## Seen on live leads today

### 1. A follow-up a person asked for is refused (lead 648, ROYA Activewear)

Follow-up mode answered `wait`, reason "no additional follow-up was requested". The state the writer was handed:
the customer owes the next message, our last message was five days old, we had written twice since they last
wrote, and they named no later date. By `EmailDraftPrompt::task('follow_up')` that is a draft (the second
follow-up, a different angle). The decision is left to the model's reading of a long instruction, and it fails.

- Make "a follow-up is due" a fact. `EmailDraftBrief::state()` (`app/Services/Crm/EmailDraftBrief.php:143`) adds
  `follow_up` with `number` (from `our_messages_since_customer_last_wrote`) and `due` (the customer owes the next
  message and `days_since_our_last_message` is 3 or more). The follow-up task reads those two values in place of
  restating the arithmetic.
- Add the check it rests on in `LeadAssistantWriter`: when the mode is `follow_up`, the answer is `wait` and
  `follow_up.due` is true, ask once more with one added line (the colleague asked for this follow-up now; wait
  only if the thread names a later date, and then name that date in the reason). A second `wait` stands.
- Cases: ROYA (a `wait` without a date is asked again and the draft is used); KinForge unchanged (reply mode waits,
  follow-up mode drafts).

### 2. Our own quotation falls outside the emails that are read (lead 689, Lleggo Entertainment)

The thread has 24 messages. Staff quoted three quantities in AUD; that message is our sixth-newest in the thread.
`CrmMail::assistantHistory()` (`app/Services/Integrations/CrmMail.php:25-26,135-138`) reads 12 bodies and reserves
four of ours in the reply's thread, so the AUD quotation was never read. Three automated builder emails in other
threads (a saved quote and two payment reminders) carry a GBP total and were read. `EmailPricing::quoted()` takes
the newest priced message of ours, so the enquiry settled GBP on the basis `our_earlier_quotation`. Today's draft
mentioned no price, so it was right by luck.

- Read our messages in the thread being answered before anything else is cut: all of ours in that thread up to a
  bound (8), the total raised to 16 bodies, inside the existing 25-second deadline and pools of four.
- `EmailPricing::evidence()` learns which rows belong to the thread being answered; `settle()` prefers what we
  quoted in that thread over a figure from another thread. A different currency elsewhere (here the builder order)
  is reported to staff the way `record_differs` is, never silently chosen or dropped.
- Case: Lleggo with 24 messages, the staff quotation sixth-newest and a newer automated total in another thread:
  the currency settled is the staff quotation's and the note names the other figure.

### 3. An alias word decides which answers are found (lead 673, 1. FC Kaiserslautern)

The customer asked whether a sample pack can be paid by invoice. The writer was handed one knowledge answer (about
proofing a bespoke card and kit) and wrote "I will check whether we can issue an invoice", although the library's
answers on samples, prepayment, the start of production and the order process all bear on it. Reproduced offline
with the live library: the phrase "payment by invoice for the sample pack" returns that one answer and none of
the four.

Cause: `EmailQuestionPlan::searches()` (`app/Services/Crm/EmailQuestionPlan.php:36`) adds the alias string
`samples sample proof` as the `alternate` pass. "proof" then matches title, keywords and text of the proofing
answer, the `samples` scope doubles it, and `SalesQuestionSearch::retrieve()`
(`app/Services/Crm/SalesQuestionSearch.php:110-121`) drops every hit under 45 % of that score, three hits at most.

- The customer's own words set the bar; an alias may add candidates and never remove a direct match. Cut the
  `search` pass by its own best score and add at most one or two hits from `alternate`.
- "proof" is not a word for a sample: take it out of that alias.
- A line that holds two topics (payment and sample) must not lose the second: keep the best hit for each of the
  line's distinct terms before the cut, or split the line.
- Case: ten answers including samples, prepayment, order process and proofing; the phrase above finds the sample
  answer and a payment answer. Do not rely on keywords for it: six live answers were given keywords today
  (samples, prepayment, production start, order process, production time, delivery), most others have none.

### 4. Open points still listed in the customer email (lead 646, RE-EN-INVEST)

After the second release the draft fell from 297 to 225 words and kept the manager's EUR 1,637, no QR code and no
sample. Two sentences still list about twelve pending items (taxes, carrier, cartons, validity, payment stages,
beneficiary, defect terms…). The brand's saved instructions already ask for one or two short sentences and the
checklist in the notes. Our own prompt pulls the other way: "the open points named together"
(`EmailDraftPrompt.php:33`) and the final self-check "every question of theirs is answered or named as open"
(`:56`) make the writer name each one.

- Rest the rule on the plan field that exists: when `unanswered` holds more than three entries, the email names
  the two or three that decide the purchase and says the rest come with the next document (the corrected proof,
  the completed quotation). The self-check reads "answered, or covered by that one sentence".
- Add the check: when the body is longer than the length the brand's own style names and `unanswered` holds more
  than three entries, staff get one note saying so. The email is not rewritten by code.

### 5. Email times are eight hours ahead (every lead)

`sent_at` from the mail bridge (`https://contacts.hexa-tech.uk/api/integrations/crm-mail/`, not in this
repository) is eight hours later than the instant the message was sent. Proof on lead 699: a customer message is
stored as `2026-12-01 21:38:41+00`, and our reply quotes its header as `Date: Tue, 01 Dec 2026 15:38:41 +0200`
(13:38:41 UTC). A draft generated at 16:01:06 UTC had already read a message stamped 23:42:00 UTC.

- Fix it where it is made, in the bridge's repository (a local time stored as UTC, or converted twice). Do not
  subtract eight hours in this repository.
- In this repository the effects are: `EmailDraftBrief::state()` counts days up to eight hours short; email rows
  sort eight hours late against notes, chat and WhatsApp in the one timeline; `LeadAssistant::data()` compares a
  draft's `generated_at` with message times. Add one guard: a message time later than now is logged once per run
  (organisation, brand, the difference) so the skew is seen when it returns.

## Reproduced against the code (review of `18e988831..f06b67968`)

6. **The terms guard is skipped when the model reports its own `unsafe_statement`**
   (`LeadAssistantWriter.php:151,178`). A draft with a reported delivery promise and an unreported payment hold
   ships the hold. Only the first offending sentence is removed, and `safeRemainder()`'s result is not checked
   again. Guard the original always and re-check the remainder.
7. **English words settle as a currency** (`EmailPricing.php:202-216`, through the case-insensitive pattern at
   `EmailPriceCheck.php:204`): "all 3 sizes for €500" settles ALL, "the top 3 options" TOP, "try 2 versions" TRY.
   Upper-case codes only when settling.
8. **A quotation over 700 characters loses its total** (`EmailPricing.php:174`): cut in the middle of
   "£1,590.00", so the real total is refused and "GBP 1" passes. Cut on whole lines and keep the last priced ones.
9. **A bare `$` in our own price list is read as the customer's dollar** (`EmailPricing.php:108-113,208`): a
   Canadian customer settles CAD against a USD list. The house currency decides our own `$`.
10. **`quoted_by_us` holds prices we never quoted** (`EmailPricing.php:55,168`; `CrmMail.php:166` marks a reply-all
    from the customer's colleague as `to_customer`): another supplier's price, or our own "I understand your
    budget is £2,000", becomes our quotation. Only verified team senders; a budget line is not a quotation.
11. **A defaulted lead currency outranks the customer's country** (`EmailPricing.php:89,127`;
    `LeadIntakeController.php:138` and `Inquiry.php:79` store EUR when none is sent): a UK customer settles EUR.
    A currency nobody chose is not evidence.
12. **The guard misfires** (`EmailTermsGuard.php:17,26,28,48,80`): it removes "You do not pay until you have
    approved the proof", "The deposit is non-refundable" and "Wir erstatten Ihnen gern Bericht"; it reads FAQ
    answers and not their questions, so a library line under "Can I cancel…?" does not stand behind a sentence;
    "non-refundable" in the library authorises "We will refund"; Spanish never matches.
13. **The programme filter hides the answer from the buyer who asks for it** (`SalesQuestionSearch.php:15,65-72`):
    "Do you have an affiliate program?" and "partner program" skip the answer of that title; "bulk discount" loses
    "wholesale or bulk discounts".
14. **What we quoted is refused once a quote record exists** (`EmailPriceCheck.php:71-84`): with an expired
    `approved_quote`, restating the figure we quoted fails. A recorded payment in another currency cannot be
    acknowledged (`:41`).
15. **`toAnswer()` counts any non-customer row as our answer** (`CustomerCorrespondence.php:82`): a row with
    direction `other` after the newest customer mail marks it answered and an old message becomes the target.

One smaller thing: `EmailDraftBrief` hands the chat widget's `sales_style` to the email writer as the bare word
(`aggressive` for the option shown to staff as "Proactive"). Hand it the option's sentence or leave it out.

## What the code cannot fix

These are facts the brand has not recorded; the writer says "to be confirmed" because nothing better exists.
Do not fill them from marketing copy or from the background document.

- Whether a customer may pay by invoice or bank transfer, and whether a sample pack or an established
  organisation may pay after delivery.
- The sample prices staff quote by hand (a sample pack, a single custom sample): the samples answer names none.
- A guide price or surcharge for through-cut, custom shapes and embossing from 50 cards.
- The NFC construction (chip, how the module sits, the tap side), whether each card is read-tested before
  dispatch and what evidence exists.
- VAT and import charges by destination; where an order is dispatched from and by which carrier.
- How long a quotation holds, the payment stages, and what happens with a confirmed defect.
- Prices in AUD: staff quote them, the price list holds GBP, EUR and USD.

The cleanest way to pin a negotiated price today is the lead panel's approved quote: none of the eight leads
looked at had one saved.
