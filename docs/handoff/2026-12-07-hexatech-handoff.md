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
| Four | the two leads of one contact and one wait, after the second part was live | 3 |
| Second holdout | fourteen more leads not looked at before, with everything live | 14 |
| Five | six leads the third part concerns, after it was live | 6 |
| Third holdout | ten more leads not looked at before, with the third part live | 10 |
| Six | the lead the fourth part concerns, after it was live | 1 |
| Seven | four leads the fifth part concerns or must leave alone, after it was live | 4 |
| Eight | the one lead, of the 38 never sampled, that the last replay had first shown as open | 1 |

113 results on 63 of the brand's 100 newest leads, and the mailboxes of all 38 that no round had sampled until then
read and replayed (Results, the last replay). The write-up, fault by fault, is `docs/crm-workspace.md`
"The final check before the assistant answers alone"; the rules for a coder are CLAUDE.md's bullets "The final check"
and "The message to answer". `docs/crm-knowledge-controls.md` has "The price lists of the enquiry's product".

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

**Second part** (on `main` since 7 December: `5c5f6f4d4`, `2c6cb08c5` and the build `52092ae87`).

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

**Third part** (on `main` since 7 December: `f28617506`, `3136f7267`; found by the second holdout).

- **Which message is the one to answer.** The team answers a first email by writing a new one ("metal cards"), and
  the customer carries on there. The first email then waits for a reply in its own thread for good, and once
  everything newer had our answer it was "the message to answer": eighteen messages and nearly three weeks old on
  one lead, a five-week-old reply to a reminder on another. `CustomerCorrespondence::answeredElsewhere()` passes such
  a message over: a thread we began after it (first message ours, heading no reply) in which the customer has
  written since. A reminder nobody answered and a thread the customer began change nothing.
- **Chosen once.** `CrmMail::assistantHistory()` chooses on every message the mailbox listed and marks the row
  (`to_answer`); `toAnswer()` asked again of the sixteen read messages takes it from there. The sync's `needs_reply`
  is not handed on for a message answered this way.
- **Reply marks of other languages.** `CrmMail::conversationSubject()` reads "Atb.:" (Latvian), "Antw:", "Odp:",
  "Res:", "Re[2]:" and the like as replies in the same exchange, for what the assistant decides.
  `CrmMail::threadSubject()` is unchanged: it is the mail bridge's own key, which the reply badges and a lead's
  recorded threads are compared with.
- **Tests:** `EmailDraftBriefTest` (the rule on the shapes found, each shape that must stay as it was, the carried
  choice, the subject's two readings), `AssistantEmailTextTest` (a Latvian reply confirms what it quotes),
  `LeadAssistantTest::test_an_enquiry_answered_by_a_new_email_of_ours_is_not_the_message_to_answer_once_they_wrote_back_in_it`
  (through the mailbox reading: the target, `already_answered`, the mark not handed on, `same_thread`). Without the
  rule the new unit test fails; without its "heads no reply" condition an older test fails too.
- Replayed on the forty mailbox lists saved during the check: the message to answer changes on the two faulty ones,
  a third is spared the same fault, and the other thirty-seven are as before.
- Five source files and three test files; no frontend change, no route, no migration, no setting.

**Fourth part** (on `main` since 7 December: `770aee015`, `495eb006b`; found by the third holdout).

- **An out-of-office notice is nobody's message.** On one lead the "message to answer" was the customer's mail
  program's own reply ("Automatic reply: …"): every real message had our answer, and the notice stands in a thread
  nobody answers. The writer waited all the same, from its own reading. Had the notice been the newest message, the
  dates would have said the customer wrote last and had been waiting for us, and no follow-up could have been due.
- `CrmMail::automatic()` tells a notice by the heading at the very start of its subject (`CrmMail::AUTOMATIC`, in
  the languages customers' programs speak; then a colon, a dash or nothing). `CrmMail::direction()` answers `other`
  for it, whichever mailbox sent it; its row is marked `automatic` and carries no reply mark of the sync's; the
  timeline has it as `automatic_reply`, from `unknown`; `LeadAssistantContext::verifiedLatest()` leaves the sync's
  newest-message mark out when it is the notice's. One sentence of `EmailDraftPrompt` beside that fact: what a
  notice is, and that a follow-up which would reach the person before the day they are back can wait.
- **Tests:** `EmailDraftBriefTest::test_an_out_of_office_notice_is_nobodys_message` (26 headings, ten subjects
  that are not one, the timeline, the dates with and without it, the message to answer) and
  `LeadAssistantTest::test_an_out_of_office_notice_is_not_the_customers_message_and_leaves_the_dates_alone` (through
  the mailbox reading and the sync's marks, a follow-up and a reply). Each of the three pieces taken out makes the
  feature test fail.
- Replayed on the fifty mailboxes on file that hold messages: the message to answer changes on the one that has a
  notice and on no other. That was true of the lists on file and not of the mailbox: see the fifth part.
- Looked at and **not changed**: a subject a company's mail gateway tags ("[EXTERNAL]"). Simulated on every mailbox
  on file with and without a narrower rule for a new email of ours; reading the tag away made the one mailbox that
  has it worse (`docs/crm-workspace.md`, Known limits, has the reasoning).
- Four source files and two test files; no frontend change, no route, no migration, no setting.

**Fifth part** (on `main` since 7 December: `fd286c34a`, `4f619e3b8`; found by round six).

- **An exchange the customer left behind.** With the notice out of the way, the message to answer on that lead was
  not the customer's newest, as this handoff had expected. It was a reply of theirs from twenty months before, in a
  thread nobody had answered, beside an order they began this autumn and we answered message for message; and the
  draft answered the old message, with the writer's note to check first. One other long mailbox had had the shape all
  along: a four-month-old acknowledgement from an earlier order was its message to answer, and the writer had decided
  from the newer conversation by itself in both rounds.
- **Why the replay had not shown it.** The mailbox lists on file held the newest page of each mailbox (25 messages);
  the assistant reads up to four (`CrmMail::HEADER_PAGES`). Five of the fifty mailboxes are longer than a page. For
  those five the replay now reads four pages, and CLAUDE.md's bullet "The message to answer" says so for the next
  rule.
- **The rule.** `CustomerCorrespondence::toAnswer()` looks in the customer's current exchange only: going back from
  their newest message, the search ends at their first silence of `LEFT_BEHIND_DAYS` (30) or more, and their newest
  message stands (`already_answered`). The number is read from the mailboxes: a second email that rightly stayed the
  one to answer came 1.6 and 12 days after the first; on the two mailboxes above the customer came back after 63
  and 562 days. A message with nothing of theirs after it is never left behind, however old it is; the old message
  keeps the sync's mark and is still read.
- **Tests:** `EmailDraftBriefTest::test_a_message_from_an_exchange_the_customer_left_behind_is_not_the_one_to_answer`
  (the shape found, each shape that stays, a day short of the silence and the silence itself, an email of ours in
  between, rows without dates, the state) and
  `LeadAssistantTest::test_a_message_from_an_exchange_the_customer_left_behind_is_not_the_message_to_answer` (through
  the mailbox reading: the target, `already_answered`, the old message still read and still marked, and the one to
  answer when nothing of theirs follows it). With the rule switched off both fail.
  `EmailReviewFixesTest::test_only_a_message_of_ours_answers_the_customers_email` had a six-month-old message next
  in line once the newest was answered: it now says what the rule says, and keeps its own point with a message of
  the same exchange.
- Replayed on the lists as the assistant reads them: the message to answer changes on those two mailboxes and on no
  other.
- One source file and three test files; no frontend change, no route, no migration, no setting.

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
- **Round four, with the second part live.** Both leads of the one contact were handed the mailbox (16 messages
  read, `captured`) and both waited, naming the corrected mock-up, the approval and the payment; a wait with a file
  nobody had seen carried no attachment note.
- **Second holdout, fourteen leads nobody had looked at.** No wrong price, no price beside another service's time,
  the customer's language in each (Latvian, French, English), no second answer to an answered message. Two waits and
  twelve drafts. What it found is the third part: one draft right in what it said and wrong in which message it
  answered. What it showed besides: eleven of the twelve drafts name something still open or a file nobody saw (a
  tracking number, a proof to draw, a quotation by hand), so they are a colleague's to finish; and three answered a
  message 26 days old on leads the team had most likely dealt with outside the mailbox.
- **Round five, with the third part live.** Six results, each as the third part meant. The lead whose first enquiry
  we had answered with a new email: the reply names the conversation's thread (before: the first enquiry, eighteen
  messages back), and its draft gives what our last message had promised for that Monday — the price of the three
  extra cards on both services, each with its own production time, both figures the lists' — with three notes for
  its reader. The two leads of the one contact: both name the conversation's thread (before: the reply to a payment
  reminder) and both wait, the payment received and nothing owed. The lead whose customer's newest message stands
  unanswered beside a later reminder of ours: a draft that answers that message. The lead answered under "Atb.:" and
  the lead the rule spared: the same message and the same decision as before.
- **Third holdout, ten more leads nobody had looked at.** No wrong price, no price beside another service's time, the
  customer's language in each (Latvian, Estonian, French, English). Two stops (a customer who chose another supplier;
  a follow-up on an order the customer had cancelled) and one wait, all right; seven drafts, each right for a
  colleague to finish (a dispatch to look up, a production status, a file nobody saw). What it found is the fourth
  part: the wait's "message to answer" was an out-of-office notice. What it showed besides: one draft answered a
  message four months old on a lead marked won, with the writer's own note to check first; one answered a
  five-week-old question nobody had answered with a holding reply; one was a promise and nothing else with
  `unanswered` empty, so a gate has to read the writer's notes too; and one draft's language came back as a name
  ("Latvian") where the others are codes.
- **Round six, with the fourth part live.** One result, on the lead with the notice. The message to answer was no
  longer the notice, and it was the wrong one all the same: a reply twenty months old (the fifth part). Before the
  fourth part the result on that lead was a wait, from the writer's own reading; with it, a draft in answer to the
  old message, held only by the writer's note. A person reads every draft, so nothing could go out; the result was
  worse than the one it replaced until the fifth part, which went live an hour later.
- **Round seven, with the fifth part live.** Four results, each as the fifth part meant. The lead with the notice:
  the message to answer is the customer's newest of this autumn's order, and the result waits, naming our answer of
  1 December and one thing for staff to check. The other long mailbox: the message to answer is the customer's
  newest of the newer conversation (before: an acknowledgement four months old), and the result waits, with what
  staff have to verify before the customer hears more. The lead whose unanswered question is twelve days older than
  the customer's next email: the same message and the same holding draft as in the third holdout. The lead of the
  third part: the same message and the same draft as in round five, with the same two prices and production times.
- **The last replay, and round eight** (after the owner's report, the same day; reads, and one draft-only result).
  The mailbox lists of the 38 leads no round had sampled were read as the assistant reads them, and the rule was
  replayed on all 96 lists then on file, with whose message a row is decided as `CrmMail::direction()` does. Of the
  38: seven empty mailboxes, fourteen with our own emails alone, and seventeen in which the message to answer is
  the customer's newest and has our answer after it. On the 96: the fourth part's rule changes the one mailbox and
  the fifth's the two, as recorded, and the four mailboxes whose message to answer is not simply the customer's
  newest, or stands unanswered beside a later email of ours, had each been read in a round. Round eight is one
  result, on the unsampled lead the replay had first shown as open: a wait, and right (we had answered the same day
  from another of our addresses, and the payment came in a week later). What it corrected: the earlier replays told
  our messages by our own domains, which made a colleague's reply the customer's on two mailboxes; one of them was
  the 2.8-day gap this handoff and the runbook had named beside 1.6 and 12, now taken out. No conclusion changes:
  the nearest cases on either side of the thirty days are 12 and 63, as before.

## Checks

- First part: the whole PHP suite by directory under CI's environment on the deploy tree (8429 passed, 46 skipped,
  none failed), the touched suites on PostgreSQL, Larastan clean, and all eight jobs of GitHub CI green on the
  deployed commit.
- Second part, on the deploy tree: the whole PHP suite (8430 passed, 46 skipped, none failed); `LeadAssistantTest`,
  `EmailAuditRegressionTest`, `MailConnectionsTest` and `EmailReviewFixesTest` on PostgreSQL (32, 16, 14 and 6
  passed); Larastan no errors; `npx tsc -b` and the whole frontend suite (540 files, 7985 tests) passed; a fresh
  build, and the two Landing tests that read the built shell. All eight jobs of GitHub CI green on `52092ae87`. By
  content: the live CRM bundle carries the new sentence about a contact's several projects and not the old one.
- Third part, on the feature branch: `tests/Feature/CrmWorkspace/` 301 passed and 2 skipped; `tests/Unit/Support/`
  263 passed; `LeadAssistantTest`, `EmailAuditRegressionTest`, `EmailReviewFixesTest`, `MailConnectionsTest`,
  `CrmMailTest` and `LeadCorrespondenceTest` on PostgreSQL (33, 16, 6, 14, 6 and 8 passed); Larastan no errors. On
  the deploy tree: the whole PHP suite (83 directories, 8433 passed, 46 skipped, none failed), the same six files on
  PostgreSQL with the same counts, Larastan no errors; no frontend change, so no build. All eight jobs of GitHub CI
  green on `3136f7267`.
- Fourth part, on the feature branch: `tests/Feature/CrmWorkspace/` 302 passed and 2 skipped; `tests/Unit/Support/`
  264 passed; `LeadAssistantTest`, `EmailAuditRegressionTest`, `EmailReviewFixesTest`, `MailConnectionsTest`,
  `CrmMailTest`, `LeadCorrespondenceTest` and `EmailSettingsTest` on PostgreSQL (34, 16, 6, 14, 6, 8 and 13 passed);
  Larastan no errors. On the deploy tree: the whole PHP suite (83 directories, 8435 passed, 46 skipped, none
  failed), the same seven files on PostgreSQL with the same counts, Larastan no errors; no frontend change, so no
  build. All eight jobs of GitHub CI green on `495eb006b`.
- Fifth part, on the feature branch: `tests/Feature/CrmWorkspace/` 303 passed and 2 skipped; `tests/Unit/Support/`
  265 passed; `tests/Feature/Crm/` 268 passed; the same seven files on PostgreSQL (35, 16, 6, 14, 6, 8 and 13
  passed); Larastan no errors. On the deploy tree: the whole PHP suite (83 directories, 8437 passed, 46 skipped,
  none failed), the seven files on PostgreSQL with the same counts, Larastan no errors; no frontend change of this
  job's, so no build. `main` moved while that suite ran (another session's sign-up page: frontend source, a build
  and a section of this handoff), so the deploy tree was built again on the new `main`, the handoff taking that
  section as it stood, and the whole suite run again on the tree that was pushed, with the same totals. All eight
  jobs of GitHub CI green on `4f619e3b8`. The commits after it change this file alone and have no CI run of their
  own: the workflow is not started for a push that touches only `docs/` or a Markdown file (`ci.yml`,
  `paths-ignore`), so the newest run to read is that commit's.

## After the deploy

Second part (done, round four above):

- A reply on each of the two leads of one contact: `coverage.emails` is the mailbox's messages and not 0,
  `coverage.email_state` is `captured`, and neither draft asks what the thread already answered.
- Any result that is not a draft carries no note about an attachment.
- The hourly `php artisan crm:sync-fds-builder-prices` keeps the lists as the first part wrote them.

Third part (done, round five above; the mailboxes had not changed between the rounds, so the comparison is like for
like):

- A reply on the lead whose first enquiry we answered with a new email: `coverage.reply_to.subject` is the thread
  the conversation is in, not the first enquiry's, and the result fulfils what our last message promised or waits.
- A reply on each of the two leads of the one contact: `coverage.reply_to.subject` is the conversation's thread, not
  the reply to a reminder, and both still wait.
- A reply on a lead whose customer's newest message stands unanswered beside a later reminder of ours: still a draft
  that answers that message.
- A reply on the lead whose customer wrote back headed "Atb.:": decided as before.

Fourth part (done, round six above):

- A reply on the lead whose mailbox holds the out-of-office notice: `coverage.reply_to.subject` is not the notice.
  It was expected to be the customer's own newest message; it was a twenty-month-old one (the fifth part).

Fifth part (done, round seven above; the four mailboxes had not changed since the earlier rounds):

- A reply on that lead: `coverage.reply_to.subject` is the customer's own newest message, in the thread of this
  autumn's order, and the result waits (we answered it).
- A reply on the other long mailbox with the shape: `coverage.reply_to.subject` is the customer's newest message of
  the newer conversation, and the result is decided from that conversation, as the writer did by itself before.
- A reply on the lead with the tagged subjects, whose unanswered question is twelve days older than the customer's
  next email: the same message and the same kind of result as in the third holdout.
- A reply on the lead of the third part: the same message and the same kind of result as in round five.

## Open, for a next session

- **Reply badges for a contact with two leads.** Such a contact shows no badge on either lead and is missing from
  "needs a reply" (`docs/crm-workspace.md`, Known limits). Which lead an unrecorded message should mark, and whether
  it may count twice, is the owner's to decide; it matters before anything answers by itself, because "needs a reply"
  is what would start it. A separate session was started on this on 7 December ("Show reply badges for a contact
  with two leads"): it is that session's job. It stopped unfinished at 09:45 UTC (the account's usage limit) with no
  branch pushed, and had not been taken up again when this handoff was closed (13:50 UTC): whoever continues lists
  the account's sessions and the newest `claude/*` branches first (CLAUDE.md, "One job, one session").
- **WhatsApp and unlinked website chats** stay out of the assistant's reading for a contact with several leads.
- **A gate for sending without a reader** is not built. What it would check is at the end of the runbook's section,
  with what the second holdout added (not `already_answered`; the message not old) and the third (no note of any
  kind, the writer's included). One thing it needs is not a field yet: whether the draft promises something a
  person must do first.
- **An out-of-office notice in the lists.** The assistant reads it as nobody's message; the reply badge and "needs a
  reply" still count its thread as waiting, because they are the sync's marks (Known limits). The mail bridge sees a
  message's headers and could say that a message is automatic; the CRM sees a subject. A responder that answers under
  a plain "Re:" is told from a person nowhere.
- **A subject a mail gateway tags** ("[EXTERNAL]") is read as written (Known limits, with the simulation).
- **The language of a draft** (`email_language`) is the writer's own word, once a name where the others are codes.
  Where the server writes a sentence itself (a fallback body or subject) a name falls back to English.
- **The market note without a price.** A customer whose market has no price list gets the note to quote by hand on
  every draft, also where no price is asked for (one draft of the third holdout, about a delivery date).
- **No country on record.** A customer the record places nowhere, with no earlier quotation, is settled on the
  house currency. One draft of the third holdout, in Estonian, was (it stated no price). The house currency is the
  organisation's setting.
- **The reply badge of an enquiry answered by a new email** stays "Needs reply" (Known limits): the badge is the
  bridge's mark per thread. The assistant reads past it; the lists do not.
- **A customer's two emails, one answered.** A file sent in a second email, or two enquiries on one day, of which we
  answered one: the other stays the message to answer, and the writer decides from what we wrote since (right in
  every case of this check). A rule from the dates alone cannot tell a file that belongs to the answered email from
  a second question; a sender's mark for automated emails from the mail bridge would help here and with reminders.
- **An old message on a lead dealt with elsewhere** is answered from the record as it stands. What is too old to
  answer without a look is not decided (`conversation.state.customer_waiting_days` holds the number). The fifth
  part's rule is narrower than that question: it passes over a message only when the customer has written again
  after a silence of thirty days or more and been answered. A message with nothing of theirs after it is the one to
  answer at any age.
- **The thirty days** (`CustomerCorrespondence::LEFT_BEHIND_DAYS`) are read from one brand's mailboxes, where the
  nearest cases on either side were 12 and 63 days. A brand whose customers write a second email about the same
  matter after more than a month would want it longer; it is a constant, not a setting.
- **The mailbox lists a replay reads** were this session's own working files and are not kept. A list is read again
  through `GET /api/v1/admin/inquiries/<lead id>/email-history?brand_id=<brand id>&page=<page>`, pages 1 to 4, which
  is what the assistant reads; a mailbox longer than a hundred messages is read up to the hundredth by both. Whose
  message a row is, a replay decides from the customer's address (the list's `email`), as `CrmMail::direction()`
  does, and not from our own domains (CLAUDE.md, "The message to answer").
- **Document passages** can split a figure at their edge (Known limits). FDS Cards is not affected. A separate
  session was started on this on 7 December ("Cut knowledge-document passages at a word edge"): it is that
  session's job. It stopped on the same limit at 09:49 UTC, with no branch pushed either.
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
6. The box's dimensions, and Pantone or metallic gold on plastic: asked by customers, in no answer (the gold on
   plastic again in round five).
7. **What age makes a message too old to answer without a look.** Drafts were written to messages 26 days and four
   months old on leads the team had most likely dealt with outside the mailbox.
8. **The house currency.** A customer with no country on record and no earlier quotation is quoted in it, and it is
   USD today.

## The full suite's sign-up page (7 December, a separate session)

The owner, with a screenshot of `app.hexa-tech.uk/register`: "no need HexaTech Appointments package in main trial
page", and the page should look like the products' own sign-up pages.

- `/register` is now the products' centred card in two steps (`Login.tsx`, `view === 'trial'` for every trial):
  email and password, then name, business, type of business (tiles, unless the host names one) and phone with its
  country code. Gone: the split-screen hero, the page of business types and its "Configuring for … change" chip,
  the green banner and the plan cards inside the form.
- The plans sit under the card, one press away ("See plans", `?packages=1` opens them), in the products' package
  cards (`SuitePlans` in `PackageCards.tsx`; `PackageCards` now takes any key and an optional name). The trial still
  starts on Growth unless another card is chosen; monthly or yearly as before.
- The page keeps Starter, Growth and Enterprise alone (`suitePlansOnly` in `productPackages.ts`): `GET /v1/plans`
  still lists the Appointments plan for the admin's Billing, unchanged.
- Five new strings, `auth.product.suite.*`, in all five languages; the German, French, Spanish and Russian want a
  native speaker's read. Frontend only: `npx tsc -b` and the whole frontend suite (540 files, 7991 tests) passed.
