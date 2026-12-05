# HexaTech handoff — 5 December 2026 (b) (CRM email drafts: the brand's own switches, control over each answer)

On top of `2026-12-05-hexatech-handoff.md`. Session "kind-fermat", branch `claude/kind-fermat-s737hn`. Set-up,
baselines and the cloud container's notes are in `2026-12-03c` to `2026-12-04g`; the CRM email assistant's own
history is in `2026-12-01-hexatech-handoff.md` and `docs/crm-workspace.md`.

## The owner's request

> Yes do both your suggestions. Maybe need to add more control of knowladge, more settings more instructions style
> etc so we can achieve beter result after filling info and seting control. And maybe also some AI model and high
> extra high etc selection in crm setings as well.

"Both suggestions" were the two ways to give a second brand a mailbox, named in the morning's handoff: extend the
mail bridge (more mailboxes, attachments, the eight-hour error), and connect mailboxes inside this application.

## What was built, in four pieces

| Piece | Where | Stands |
|---|---|---|
| A. The email assistant's settings | `docs/crm-email-settings.md` | Deployed (below) |
| B. Controls on a knowledge answer | `docs/crm-knowledge-controls.md` | Deployed (below) |
| C. The mail bridge: times, attachments, more than one mailbox | its own repository (`hexa-contacts`) | See "The mailbox work" |
| D. A mailbox per brand in the CRM, in place of `CrmMail`'s constants | branch `feat/crm-mail-connections` | See "The mailbox work" |

The four were written in parallel in separate worktrees, each with the files it owned, and merged here one after
another. Four at once used up the session's allowance in mid-work on 5 December; they were restarted two at a time
with a commit after every milestone. Worth repeating that way.

### A. Settings (CRM → Settings → Business profile → Email assistant)

One set a brand, in `crm_email_settings`, read and written only by `Crm\EmailSettings`: the model and its effort
(`low`, `medium`, `high`, `xhigh`) and speed; length, tone, greeting, a fixed language; what may be said about prices
(`state_supported`, `link_only`, `manager_only`, enforced by the price check, not by instruction); the days before a
follow-up is due; how many open points an email names; a closing line the server adds; something always to mention;
wording never to use (a draft that uses it gets a staff note). Only what differs from the default is stored, and a
brand that set nothing is written for with the same request, to the byte, as before.

Found on review and changed before the deploy:

- The full admin's proposal screen waits for its draft inside one web request, and `xhigh` gives a draft 150
  seconds. That screen now keeps priority service and no effort above `high` (`EmailSettings::withinRequest()`).
- `EmailLessons::tidy()` (2 December) cut quotes with a byte-wise `trim()` that named typographic quotes; a rule in
  Russian ending in «р» or «л» was stored one byte short. Quotes are cut as characters now, with a test.

### B. Knowledge controls (CRM → AI assistant → Knowledge, "Where and when it is used")

Four optional controls on an answer: the markets it is for, emails or the website chat or both, "always include in
emails", a first and a last day. One rule, `KnowledgeItem::usableFor()`, and every reader of answers goes through it
(the table of readers is in the runbook). The market of an email is `EmailPricing::market()`. This closes the
morning's last open item: one brand can now hold two markets' prices.

## Checks

The whole PHP suite on SQLite (`scripts/test-php.sh`), the whole frontend suite and `npx tsc -b`, PHPStan on the
changed files, and on a PostgreSQL 16 database built from every migration: the email, knowledge and schema test
files, and `scripts/required-columns-scan.py` (306 rules, the checked set: no new candidate). Figures are in the
deploy's commit message.

## After the deploy

Verified by content: the live CRM bundle carries the new card's strings; `GET admin/crm/email-settings` answers the
defaults and four models; `GET admin/knowledge/items?controls=1` answers the controls and 249 countries, and the plain
list is the array it was. Both screens were looked at in a read-only browser on production (no save pressed). One
draft was asked for at `xhigh` on the default model: the provider took it, 19 seconds; the setting was put back.

**CI went red on the deploy and the local suite had not.** Three tests of `EmailSettingsTest` listened for a
`Log::warning`. `.env.example` (which CI copies) has `LOG_LEVEL=error`, and Laravel 13's logger returns before
writing, and before announcing `MessageLogged`, a line its channel does not handle; the cloud container's `.env` has
no `LOG_LEVEL`, so every line is written there. The two lines are now `Log::error` (they say a brand's setting pays
for a request it cannot have, on every draft) and the tests pin the level. For the next session: **before a deploy,
run the changed suites once with CI's own environment** (`cp .env .env.mine && cp .env.example .env && php8.5 artisan
key:generate --force`, then put `.env` back), or give the container's `.env` `LOG_LEVEL=error`.

## The mailbox work

Written at the end of the session: see the last section of this file.

## What the owner does by hand

- **Hexa Academy**: give each London answer its market (`GB`) and add the Latvian market's own answers with `LV`
  (there is no bulk edit; 131 answers). Its business profile is still its goal and nothing else.
- **Settings**: nothing has to be set. Worth a look: the closing line, the length, and the price policy.
- Carried over: the organisation's currency is USD; the chat's style is "Proactive"; the sentence "no separate
  setup or tooling charge" in the FDS profile was inferred from the owner's answers and waits for a yes.
