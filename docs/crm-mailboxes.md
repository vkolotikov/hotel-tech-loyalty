# A brand's mailbox (2026-12-05)

Until now the CRM read customer email for one brand of one organisation, named by two constants in
`App\Services\Integrations\CrmMail`. Each brand now has its own **mailbox connection**: a row that says which
mailbox its customers' email is read from. A brand without one has no email history, no reply badges and no
captured email in its drafts, and nothing reads another brand's mailbox in its place.

It is set in **HexaTech CRM → Settings → Business profile → Mailbox**, after the email assistant's cards.

Read `docs/crm-workspace.md` first ("How an email is planned and written", "The owner's facts, and a file the
assistant cannot see"): the connection only decides *which mailbox* is read. What is done with the mail has not changed.

## One connection a brand, one writer

`crm_mail_connections` (migration `2026_12_05_120000_create_crm_mail_connections`):

| Column | Meaning |
| --- | --- |
| `organization_id`, `brand_id` | Whose it is. `brand_id` is unique: one mailbox a brand. Both cascade on delete. |
| `driver` | How the mailbox is reached. Default `bridge`, the only one there is. |
| `mailbox` | The address to read. `NULL` is the mail service's own default mailbox. |
| `is_active` | Switched on. A connection that is off is kept but not read. |

`App\Services\Crm\MailConnections` is the table's only writer and the only place that says whether a connection may be
read:

- `active($organizationId, $brandId)` — the brand's connection, or null: not connected.
- `activeIn($organizationId)` — an organisation's connected mailboxes by brand (no query at all for an organisation
  that may not connect one, so its lists of leads cost nothing to say so).
- `everyActive()` — every connected mailbox, for the background capture.
- `usable($connection)` — switched on, and its organisation is allowed its driver. A row alone gives nobody a mailbox.
- `describe()`, `save()`, `remove()` — the settings page's answer and its two writes.

## Who may connect a mailbox

The mail bridge is another application that holds one owner's mailboxes behind one shared token. So it is offered only
to the organisations named in `config('crm_mail.bridge_organizations')`:

```
CRM_MAIL_BRIDGE_ORGANIZATIONS=19        # organisation ids, comma-separated; 19 when the variable is not set
FDS_CRM_MAIL_TOKEN=…                    # the bridge's token, as before (at least 32 characters, else "not set up")
```

For every other organisation:

- `GET admin/crm/mail-connection` answers `can_connect: false`, no connection and no mailboxes; the card shows one
  sentence;
- a save through `PUT admin/crm/mail-connection` is refused with 403 `mailbox_not_available`;
- a row that exists anyway (written by hand, or left from a time the organisation was on the list) is not read:
  `active()`, `activeIn()` and `everyActive()` leave it out. Its manager may still remove it (`{remove: true}`): that
  only takes away;
- no request of theirs reaches the bridge: not for a lead, not for a contact, not for the list of mailboxes, not from
  the background capture. `MailConnectionsTest` holds each of these with a fake bridge that records every request.

Adding an organisation is a change to the environment variable. Its brands still need their connection made on the
settings page: being on the list connects nothing by itself.

## How a read finds its mailbox

Every read of mail is handed a connection, and the connection is the one of the brand whose record is being worked on.

| What is read | Which brand | Where |
| --- | --- | --- |
| A lead's email history, its refresh and a message's text | the lead's `brand_id` | `CrmMailController::inquiry` → `CrmMail::connection()` |
| A contact's own page | the connected brand the contact belongs to; one who belongs to several, seen with no brand chosen, the brand of their newest lead | `CrmMailController::guest` → `CrmMail::forGuest()` |
| A draft's captured emails | the lead's `brand_id` | `LeadAssistantContext::collect` → `CrmMail::assistantHistory()` |
| Reply badges on lists, the team dashboard's queue, the priority review | each lead through its own brand's captured threads | `LeadReplyBadges::attach` / `channels`, `TeamEmailThreads`, `TeamPriorityReview` |
| The background capture | each connected brand's own contacts | `LeadCorrespondenceSync` |

`CrmMail::readable($user)` is the start of all of them: the organisation's connected mailboxes, held to the brands the
person works in and to the brand in view when one is chosen in the header. A brand that is not in that list is not
connected for this request.

So a contact with a lead in each of two brands is read through the mailbox of the brand whose lead is open. A lead with
no brand has no mailbox. A contact of none of the connected brands answers 404 on the contact's own mail page, as a
contact of another brand did before.

With no connection, `CrmMail::read()` answers `available: false` and the lead assistant's email state is
`not_connected`; neither calls the mail service.

WhatsApp is not part of this: the business number the bridge holds is still one brand's, named by
`CrmWhatsApp::ORGANIZATION` / `CrmWhatsApp::BRAND`. The other places that named the old constants meant "the FDS Cards
brand" (a lead's default currency) and now read `FdsBuilderKnowledge::ORGANIZATION` / `BRAND`.

## What the mail service is asked

`App\Services\Crm\Mail\MailDriver` is the small interface a way of reaching a mailbox answers (`allows`, `ready`,
`mailboxes`, `read`, `contents`); `BridgeMailDriver` is the only implementation. `CrmMail` asks the driver and nothing
else, so what reads mail does not know which service answers. Another driver is a class and a line in
`MailConnections::DRIVERS`.

The bridge's requests are what they were (`list`, `content`, `refresh`, `capture`, with the contact's address), plus
three additions that are all optional — this application works the same against a bridge that knows none of them:

| Addition | Sent or read | A bridge that does not know it |
| --- | --- | --- |
| `mailbox` (an address) in a request | only when the connection names one; a connection on the default sends nothing, so its requests are the same as before | cannot be given one: a connection may name only a mailbox the bridge itself listed |
| `action: "mailboxes"` → `{mailboxes: [{address, enabled, last_synced_at}]}` | asked by the settings page, and by a save that names a new mailbox | the list reads as "cannot be listed": an empty list and `mailboxes_listed: false`, not an error |
| `attachments: [{id, name, mime, size, inline}]` on a list row or a `content` answer | kept by name on a draft's messages (below) | nothing is kept, and the customer's own words are read as before |

A mailbox the bridge refuses (403 `mailbox_not_allowed`) reads as `mail_setup_required`, the same answer as a missing
token: the connection needs attention on the settings page. It is never answered from another mailbox.

## The settings

`GET|PUT /v1/admin/crm/mail-connection` (`Admin\Crm\MailConnectionController`; AccessMap `admin/crm/mail-connection`:
read by staff, changed by a manager, product `crm`). The brand is the one whose settings are open, as for the email
assistant's cards: the brand in the header, or `?for_brand=<brand id>` for a manager who has all brands in view.

`GET` answers:

```
{ brand: {id, name}, can_connect,
  connection: null | { driver, mailbox, is_active, last_synced_at, offered, updated_at },
  mailboxes: [{address, enabled, last_synced_at}],   // for a manager only: only a manager chooses among them
  mailboxes_listed }                                  // false when the service could not list them
```

`last_synced_at` is the service's own word for the mailbox being read (for the default mailbox it is known only when the
service lists a single enabled one). `offered` is false when the saved mailbox is no longer one the service lists as
enabled, and null when that cannot be told (the list could not be read, or the connection reads the default).

`PUT` takes `{mailbox, is_active}` or `{remove: true}`:

- `mailbox: null` is the service's default mailbox;
- a named mailbox must be one the service lists as enabled, else 422 `mailbox_not_listed`; when the list cannot be read
  only null is accepted, else 422 `mailbox_list_unavailable`;
- a mailbox that stays what it was is not asked about again, so a connection can be switched off and on while the
  service is away;
- a connection that moves to another mailbox, or is removed, forgets what was captured from the old one
  (`LeadCorrespondenceSync::forgetMail`): the threads were that mailbox's;
- every save and removal is audited (`crm.mail_connection.saved`, `crm.mail_connection.removed`).

The card is `frontend/src/crm/mail/MailConnectionCard.tsx`; its decisions (the state's word, the choices offered, what
is sent, which refusal gets which sentence) are pure functions in `mail/mailConnectionLogic.ts`. Staff see the state;
a manager sees the list, the switch, Save and Disconnect. Its words are `crm.mail.connection.*` in the five
`crm/i18n/mail.<lang>.json`.

## The background capture

`php artisan crm:sync-lead-correspondence` runs every minute (`routes/console.php`) and reads, for every connected
mailbox of every allowed organisation, the contacts of that brand whose capture is due. The contacts that waited
longest come first whichever brand's they are, twelve a run, so a busy brand does not hold up another. Each contact's
connection is read again after the row is claimed: one that changed since the run began is not read as it was, and a
change made from then on drops the claim, so a capture in flight cannot write the old mailbox's threads back.

Captured state is one row a brand and contact (`crm_correspondence_syncs`), so a contact of two brands has each
brand's threads apart. WhatsApp is captured for its one brand as before, whether or not that brand's mailbox is
connected. Without the token the command reads nothing.

## The files a message came with

Where the mail service names a message's files, `CrmMail::assistantHistory()` keeps them on the message: at most eight,
each `{id, name, mime, size}`, a name cut at 120 characters and cleaned of control characters, and never one marked
`inline` (a picture set into the body or the signature is not a customer's file). Then:

- `EmailDraftBrief::timeline()` puts the **names** on the row as `attachments` and sets `says_a_file_came_with_it` for
  a customer's message that has any, so `conversation.state.unseen_attachment` rests on a fact. Where the service
  names no file, the customer's own words are read as before (`EmailAttachmentHints`);
- `LeadAssistantContext` adds `coverage.attachments`: the names of the files with the customer's unanswered emails
  (theirs since our last message, and the message being answered), at most eight;
- the lead panel's "Sources used" shows that line (`crm.sales.context.attachments`).

No file's content is downloaded or read anywhere in the CRM. A name tells the writer and staff that a file exists and
what it is called, never what is in it: the staff note `check_attachment` still asks a person to open it.

## The migration, and after a deploy

The migration creates the table and writes **one row**, only where brand 23 of organisation 19 exists (and is not
deleted): `bridge`, mailbox `NULL`, switched on. That is the connection that was a constant in code, and it keeps
reading the default mailbox with requests that are byte for byte what they were. On any other database it writes
nothing.

After a deploy:

1. CRM → Settings → Business profile → Mailbox, with that brand in view, shows "Connected" and the default mailbox.
2. A lead of that brand still shows its email history, and its reply badges keep arriving.
3. Another brand of the same organisation shows "Not connected" until a manager connects it. Before, such a brand's
   leads had no email either (the constant named one brand).

`CRM_MAIL_BRIDGE_ORGANIZATIONS` does not have to be set: without it the list is that one organisation.

## Tests

`tests/Feature/CrmWorkspace/MailConnectionsTest.php`, on SQLite and on PostgreSQL
(`scripts/test-pg.sh <test database> tests/Feature/CrmWorkspace/MailConnectionsTest.php`), with a fake bridge that
records every request it is sent:

- an organisation outside the list has no mailbox, can create none, and the bridge is never asked for it;
- two brands of one organisation are each read through their own mailbox, and the `mailbox` sent matches;
- a brand with no connection, or one switched off, is not connected and the bridge is not asked;
- today's bridge, which knows none of the additions, is read as before;
- a manager connects, switches off and disconnects; staff only read; a brand has one connection;
- a mailbox the bridge no longer allows reads as needing set-up;
- the files the bridge names reach the draft by name;
- the capture reads every connected brand of every allowed organisation and no other;
- the migration writes its one row only where that brand exists.

The tests that used to rely on the constants now create the connection row first
(`Tests\Concerns\SetsUpCrmWorkspace::connectMailbox()`).

## Known limits

- One mailbox a brand, and one driver. A brand that answers customers from two addresses reads one of them.
- The default mailbox's address is the mail service's to know: the card names it in words, not as an address.
- The list of mailboxes is the service's whole list; which organisation a mailbox belongs to is not something the
  service says. That is why the allow-list exists, and why it should stay as short as the mailboxes' one owner.
- Attachments are names only. Reading a file starts in the mail service.
- WhatsApp is still one brand's number.
