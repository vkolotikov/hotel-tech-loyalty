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
| D. A mailbox per brand in the CRM, in place of `CrmMail`'s constants | `docs/crm-mailboxes.md` | Deployed (see "The mailbox work") |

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

**And the PostgreSQL job went red on the same deploy**, for one test of `KnowledgeControlsTest`: the knowledge list
is ordered by priority and use, four answers were level, and PostgreSQL 18 handed the level ones back in another order
than PostgreSQL 16 does here. Not the test's fault alone: the list on production could move about between two
readings. The list now ends its order with the id (`KnowledgeBaseController::indexItems`). A test that reads a list in
order names an order the query guarantees.

## The mailbox work

**D, in this application** (`docs/crm-mailboxes.md`): a brand's customer email is read from its own row in
`crm_mail_connections` (`Crm\MailConnections`, the Mailbox card in CRM → Settings → Business profile). The two
constants in `CrmMail` are gone; the migration writes the one row that was the constant, so the first brand reads as
before. A brand without a connection has no email, and nothing reads another brand's in its place. The mail service is
reached through a small driver interface (`Crm\Mail\MailDriver`); the bridge is the one driver, and a mailbox
connected inside this application (IMAP, Google, Microsoft) is a second class and a line in `MailConnections::DRIVERS`.
That second driver was **not** built: it needs a place for each mailbox's credentials and a consent flow, which is a
project of its own.

**C, the bridge** is another application, in its own private repository (`hexa-contacts`, branch
`claude/kind-fermat-s737hn`): message times, the files a message came with, more than one mailbox. What stands there,
and what its release needs, is in that repository's README and in the session's closing message, not here.

**Found when the two were put together** (each had passed its own tests): the bridge checks a contact it has not
imported against this application's contacts feed, and the feed answers for one brand and takes none from a request, on
purpose. A second brand's mailbox would have connected and then refused every one of its contacts. Now every request
names its brand, and for another brand the bridge asks `integrations/contacts-feed/mail-identity`
(`Integrations\MailIdentityController`: only for a brand whose mailbox is connected, an id and an address, nothing
else). The feed itself is unchanged, and so is its test. The lesson is the old one: two halves written apart are
tested against each other's real code before either ships, not against the contract each was told.

Also changed on review: the migration's name (it shared a timestamp with one that had already run), the names a mail
program attaches by itself are not counted as a customer's file (`smime.p7s`, `winmail.dat`, a `.vcf`), and the card
names the default mailbox by its address where the bridge marks it.

**To connect a second brand's mailbox**, in this order: a bridge that lists its mailboxes and asks about a brand's
contact; its allow-list and the mailbox added there (its README); then, here, the brand's Mailbox card → choose the
address → Connect. Against a bridge that lists no mailboxes the card offers the default mailbox alone, and a second
brand connected to that would only show "review required" on its leads.

**Deployed** on 5 December, 17:02 UTC (`59dbca5c1`, build `c625cd52a`), after the whole PHP suite and the frontend
suite on the deploy tree under CI's environment (the morning's lesson), and the mail, draft, knowledge and schema test
files on PostgreSQL. Verified by content: the migration wrote its one row (the first brand shows "Connected", the
default mailbox); that brand's lead still lists its emails and a draft-only run read them (9, and 4 on a second lead,
`captured` as before the deploy); the second brand shows "Not connected"; `mail-identity` answers 401 without the
feed's token; the live bundle carries the card's words in five languages; the card was looked at in a read-only
browser for both brands; Nightwatch shows no open issue. No customer email was sent and no lead was changed. CI on
the deploy: all eight jobs green, the PostgreSQL 18 job among them (it had been red since the morning's deploy).

Not done, and why: nothing reads a file's content yet (the bridge can serve one; handing a PDF or a picture to the
writer needs its own check of size, type and cost); WhatsApp is still one brand's number.

## What the owner does by hand

- **Hexa Academy**: give each London answer its market (`GB`) and add the Latvian market's own answers with `LV`
  (there is no bulk edit; 131 answers). Its business profile is still its goal and nothing else.
- **Settings**: nothing has to be set. Worth a look: the closing line, the length, and the price policy.
- Carried over: the organisation's currency is USD; the chat's style is "Proactive"; the sentence "no separate
  setup or tooling charge" in the FDS profile was inferred from the owner's answers and waits for a yes.
