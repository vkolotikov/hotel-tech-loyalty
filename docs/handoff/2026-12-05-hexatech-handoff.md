# HexaTech handoff — 5 December 2026 (CRM email drafts: the market an enquiry belongs to)

On top of `2026-12-04h-hexatech-handoff.md`. Session "kind-fermat", branch `claude/kind-fermat-s737hn` (brought level
with `main` by merging it: the branch held only work already deployed). Set-up, baselines and the cloud container's
notes are in `2026-12-03c` to `2026-12-04g`; the CRM email assistant's own history is in
`2026-12-01-hexatech-handoff.md` (its last sections are 2 December) and `docs/crm-workspace.md`.

## The owner's request

> Still need improvements in crm ai response, check maybe it will help from ai after testing

with a "Final prompt for Codex" written by another assistant after testing FDS Cards and Hexa Academy. The prompt asks
for a multi-tenant programme in three parts (evidence, settings, proof). It was read against the code and against the
live drafts it was written from, and sorted into what is already there, what was changed now, and what is a project.

## What the prompt asks, and where each part stands

| The prompt | Stands |
|---|---|
| P0.1 per-tenant, per-brand mailbox connections in place of the hardcoded organisation and brand | **True and not done.** `CrmMail::ORGANIZATION` / `BRAND` serve FDS Cards only; Hexa Academy's drafts are written with `email_state: not_connected`. A second mailbox needs the mail bridge to serve one (its repository, `hexa-contacts`, could not be attached to this session), or mailbox connections built into this application (IMAP, Google, Microsoft). A project of its own; moving the constants into a table changes nothing a customer sees until then |
| P0.2 the selected message, stable thread ids, separate orders, sources reported, attachments | **Mostly there**: the latest unanswered message (`toAnswer`), our own messages in its thread read first, `same_thread`, a reply-all told apart, each source's state in `coverage`, a mentioned file flagged. **Not there**: provider thread ids and attachment metadata (the bridge sends neither), a message picked by hand |
| P0.3 commercial claims against applicable evidence; market, currency, a range against a commitment | **There** for amounts, currency, quotes and terms (`EmailPricing`, `EmailPriceCheck`, `LeadQuote`, `EmailTermsGuard`). **Changed now**: the market (below), and a customer's date or budget is theirs until we confirm it |
| P1 profile, knowledge, policies, voice, examples editable per brand and market; learned rules scoped and reversible | **There**: the business profile and knowledge per brand, learned rules per brand with Undo and refusals. **Not there**: a market on a knowledge answer, approval status and effective dates, discounts and exceptions as structured fields |
| P1 a setup checklist and a no-send preview | **Partly**: nothing is ever sent by the assistant; `coverage` and the staff notes name what was missing. No per-brand checklist of what a brand still lacks for good emails |
| P2 anonymised regression fixtures | **There for the cases met so far** (`EmailAuditRegressionTest`, `EmailReviewFixesTest`, `EmailLessonsTest`); the Latvian market case, the mailbox state and the by-hand currencies were added now. Two-organisation cases exist for the lessons list only |
| P2 fifty held-out threads, a 95% gate, staging, a feature flag | **Not done.** There is no staging environment in this repository's deploy, and no anonymised thread set. Worth doing once more than two brands write emails |

## Changed and deployed

Found on the live drafts of Hexa Academy (brand 42: a site in Latvia, 131 knowledge answers for its London courses,
prices in pounds only, no business profile beyond its goal, no mailbox):

1. **A Latvian enquiry was settled in pounds** (lead 702: `GBP`, `only_currency_of_our_prices`) and a like one in euros
   (lead 498), depending on which answers the search returned. The currencies we price in are now the brand's whole
   price list (`pricing.listed_currencies`); the brand's own site an enquiry came through names its market; and when
   that market has no price of ours, or the customer's currency is none of several we list, no amount is stated and
   staff get `check_market`. A European customer outside the euro is quoted from a euro list. A brand with one
   currency quotes it to anyone. Runbook: `docs/crm-workspace.md` "The market an enquiry belongs to".
2. **"Verify the recipient's email address; none is connected in the CRM"** on leads that have an address: the
   mailbox's state was handed over as `email: not_connected`. It is now `our_mailbox_history`, beside
   `contact.email_address_on_record`.
3. **The owner's own rules of 5 December** (learned rules 6 and 7 on FDS Cards) said what the instructions did not:
   a file is not said to have arrived or been looked at; a target is never turned into an agreement. Both are now in
   the instructions for every brand, with what we quoted standing only for the quantity and specification it was
   given for.

## Checks

The whole PHP suite on SQLite (`scripts/test-php.sh`), the whole frontend suite, `npx tsc -b`, PHPStan on the changed
files, and the four email test files on PostgreSQL 16 (56 passed). Figures are in the deploy's commit message.
Deployed by the source-patch recipe from `origin/main`; five strings were added to the CRM's sales bundles, so the
SPA was rebuilt.

## What the owner does by hand

- **Hexa Academy** needs its Latvian market's prices in its knowledge answers (it holds only pounds), and its
  business profile (voice, terms, email instructions): today the writer has its goal and nothing else. Until the
  prices are there, a Latvian enquiry gets a draft without a price and a note saying why.
- **A mailbox for Hexa Academy** is the project of the table's first row: decide between extending the mail bridge
  and connecting mailboxes inside this application.

## Left open

- The mail bridge stores every message eight hours late and sends no attachment data (both from 1 and 2 December).
- `CrmMail` and `CrmWhatsApp` serve one organisation's brand.
- A market on a knowledge answer, so that one brand can hold two markets' prices in the same currency.
