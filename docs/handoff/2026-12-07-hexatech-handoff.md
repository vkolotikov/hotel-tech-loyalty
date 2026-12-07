# HexaTech handoff — 7 December 2026 (the CRM email assistant's final check, on FDS Cards)

On top of `2026-12-06e-hexatech-handoff.md` and the parts before it; everything in those still stands. Session
"kind-fermat", branch `claude/kind-fermat-s737hn`.

## The owner's request

"lets do final check of our AI email response app, do several test , generate emails recheck response quality, how
system analyse company data, previous messages, how correctly use instructions, promts, settings, and how quality, user
style, organic and efective emails are generated. If need to do some additional improvements in knowladge settings, do
it, if something in logic or code, do it as well. I want to achieve almost 100% quality response, so I can in the
future let AI response to our emails. Test on FDS Cards brand, and do all improvements so we will achiev the best result
and could start use system"

Still in force from earlier: nothing is sent to a customer, no lead's stage is changed and no paid order is started by
a session. Every generation of this check was a draft.

## How the check was done

On production, the FDS Cards brand, through the CRM's own endpoint (`POST crm/leads/<lead id>/assistant`, modes
`reply` and `follow_up`), each result read against the lead's mailbox thread.

| Round | What | Results |
|---|---|---|
| One | 28 leads as they stood | 30 |
| Two | the same leads after the first deploy and the knowledge edits | 31 |
| Holdout | ten leads not looked at before | 10 |
| Three | three of round two again, after one more knowledge edit | 3 |

The write-up, fault by fault, is `docs/crm-workspace.md` "The final check before the assistant answers alone"; the rule
for a coder is CLAUDE.md's bullet "The final check". `docs/crm-knowledge-controls.md` has "The price lists of the
enquiry's product".

## What was done in code

**First part** (on `main` since the night of 6 to 7 December: three commits, twenty files).

- The price lists of the product an enquiry names are handed to the writer whatever the newest message asks
  (`KnowledgeService::withPriceLists()`, `Crm\PriceLists`).
- A text is cut to its room at the end of a line, a sentence or a word (`App\Support\TextRoom`).
- `conversation.state.reply_is: already_answered`, and a lead written up from the mailbox after we had answered.
- Legal notices are cut, and none is a hint of an attachment.
- One more try after a provider timeout, on the queue.
- The builder's price lists carry each service's production time, the default service's mark, packaging in every
  currency and what to say for a quantity between two tiers (`FdsBuilderCatalog`).
- Six sentences of `EmailDraftPrompt`, each beside the fact it rests on.

**Second part** (goes out with this handoff).

- **A customer's second record.** With two leads for one contact, both assistants were handed an empty mailbox. The
  assistant now reads by `LeadProjectSubjects::heldBackFrom()`: only a thread another lead has on record is left out.
  `CrmMail::assistantHistory()` takes the subjects held back instead of the subjects allowed.
- **The attachment note is a draft's only** (`LeadAssistantWriter`); `coverage.unseen_attachment` stays for every
  decision.
- **Words:** the sentence under "Sources used" for a contact with several projects, in all five
  `frontend/src/crm/i18n/sales.<lang>.json`. No new key.
- **Tests:** `LeadAssistantTest::test_a_customers_second_record_does_not_empty_the_mailbox_their_assistants_read`
  (fails on the old rule with "0 is identical to 3"), and a wait with an unseen file in `EmailAuditRegressionTest`.
- No route, no migration, no setting.

## What was changed in FDS Cards' own settings

Through the admin API, on 7 December. These are the brand's facts, so they are in its knowledge
and profile and not in code. Each can be put back by saving the old sentence in the same place (AI assistant →
Knowledge, and AI assistant → Business profile → Guidelines).

1. **Answer "How long does production take?"** (knowledge item 98), its first sentence.
   - Before: "Standard printing or laser engraving on suitable existing stainless-steel card bases typically takes 1–2
     working days after final artwork/specification approval and payment."
   - Now: "Production time depends on the service ordered, and each service has its own price list. Priority service
     (the builder's default): printing or laser engraving on stainless-steel card bases we hold in stock typically
     takes 1–2 working days after approval of the final artwork/specification and payment (the builder's price list
     names 1 working day: in an email say 1–2 working days). Standard service (the lower price list): usually 5–7
     working days. State a price only with the production time of its own service: never the Standard price with the
     Priority time."
   - Keywords added: `priority`, `urgent`, `rush`, `deadline`, `production`, `schedule`.
2. **The bespoke answer** (item 722): "(about 20–25 working days instead of 1–2)" became "(about 20–25 working days
   instead of the service's usual time)".
3. **The three "use the builder for a price" answers** (items 92, 93, 94): used in emails and chat before, in the
   website chat alone now. An email states the price from the lists.
4. **The profile's Guidelines**, one sentence.
   - Before: "Standard printing/laser engraving on suitable stock bases can typically take 1–2 working days after
     approval and payment."
   - Now: "Production time follows the service ordered. Priority service (the builder's default): printing/laser
     engraving on suitable stock bases typically takes 1–2 working days after approval and payment (say 1–2 working
     days in an email even where the builder's price list names 1 working day). Standard service (the lower price
     list): usually 5–7 working days. State a price only with its own service's production time, never the Standard
     price with the Priority time. When the customer has named no date or budget that decides it, quote both services
     for their quantity, Priority first, each with its production time."

Why: the hand-written answers gave one production time, "1–2 working days", for every order, while the builder sells
two services at two prices with two production times. Drafts therefore put the lower price beside the shorter time.

## Results

- **Round one to round two, the same leads.** Every fault found in round one was gone: prices stated from the right
  list (an order of 1,000 cards with boxes, 100 cards in four finishes, six cards between two tiers, one test card),
  each service with its own production time; three second replies to an answered message are now `wait`; a paid order
  is treated as an order; a follow-up no longer corrects our earlier email unasked; no attachment note for a legal
  footer. Spam and declined leads were `stop` in both rounds.
- **One new fault in round two:** one draft said "1 working day" for the Priority service where the others said "1–2".
  Settled in the brand's knowledge (edits 1 and 4), generated again: all three say 1–2.
- **Holdout:** eight of ten right as decided. The two wrong ones were the two leads of one customer (the second
  record above): a contentless holding email on one, a first answer to a customer who had paid on the other.
- Counted: 38 of 41 results of round two and the holdout were right as decided; the three others are the two faults
  above. One brand, one week of leads, one reader.

## Checks

- First part: the whole PHP suite by directory under CI's environment on the deploy tree (8429 passed, 46 skipped,
  none failed), the touched suites on PostgreSQL, Larastan clean, and all eight jobs of GitHub CI green on the
  deployed commit.
- Second part: `tests/Feature/CrmWorkspace/` 300 passed and 2 skipped; `tests/Unit/Support/` 261 passed;
  `LeadAssistantTest`, `EmailAuditRegressionTest`, `MailConnectionsTest` and `EmailReviewFixesTest` on PostgreSQL
  (32, 16, 14 and 6 passed); Larastan no errors; `npx tsc -b` and the whole frontend suite passed.

## After the deploy

- Generate a reply on each of the two leads of one contact (an enquiry by email and the order the builder recorded for
  it): `coverage.emails` is the mailbox's messages and not 0, `coverage.email_state` is `captured`, and neither draft
  asks what the thread already answered.
- Any result that is not a draft carries no note about an attachment.
- The hourly `php artisan crm:sync-fds-builder-prices` keeps the lists as the first part wrote them.

## Open, for a next session

- **Reply badges for a contact with two leads.** Such a contact shows no badge on either lead and is missing from
  "needs a reply" (`docs/crm-workspace.md`, Known limits). Which lead an unrecorded message should mark, and whether
  it may count twice, is the owner's to decide; it matters before anything answers by itself, because "needs a reply"
  is what would start it.
- **WhatsApp and unlinked website chats** stay out of the assistant's reading for a contact with several leads.
- **A gate for sending without a reader** is not built. What it would check is at the end of the runbook's section.
  One thing it needs is not a field yet: whether the draft promises something a person must do first.
- **Document passages** can split a figure at their edge (Known limits). FDS Cards is not affected.
- The new sentence in Russian, German, French and Spanish wants a native speaker's read.
- Everything in the earlier parts' "Open".

## What the owner decides

1. **Which service an email quotes.** Now both, Priority first, each with its own time. The owner's own quotations
   name one price. One sentence of the profile's Guidelines decides it (edit 4).
2. **"1 working day" or "1–2 working days"** for the Priority service: the builder's list names one, the brand's
   answers and emails say 1–2, and drafts now say 1–2.
3. **Which price list applies to bespoke work** (a custom shape, a through-cut, embossing): the brand's answers say
   "the listed price", and do not say which service's.
4. **One custom sample:** the saved answer says EUR 50; the lists price one card between EUR 46 and EUR 81, by
   product and service.
5. **Cards in several finishes in one order:** priced on the total quantity, or each finish as its own run.
6. The box's dimensions, and Pantone or metallic gold on plastic: asked by customers, in no answer.
