# A brand's mailbox (2026-12-05)

Until now the CRM read customer email for one brand of one organisation, named by two constants in
`App\Services\Integrations\CrmMail`. Each brand now has its own **mailbox connection**: a row that says which
mailbox its customers' email is read from. A brand without one has no email history, no reply badges and no
captured email in its drafts, and nothing reads another brand's mailbox in its place.

Managers can use this connection in **AI assistant → Email replies → Learn from sent mail**. The scan is manual
and uses the brand's existing contact checks. It only considers confirmed messages. See
[Email settings and learning from sent mail](crm-email-settings.md) for what leaves the CRM and how to review a rule.

It is set in **HexaTech CRM → Settings → Business & email → Mailbox** (`/crm/settings?tab=business&part=mailbox`; a
part of its own since round 6, 2026-12-05). A dot beside "Mailbox" in the part list says the state before the part is
opened: green while the brand's email is read, amber while the connection is switched off, grey with none.

Read `docs/crm-workspace.md` first ("How an email is planned and written", "The owner's facts, and a file the
assistant cannot see"): the connection only decides *which mailbox* is read. What is done with the mail has not changed.

## One connection a brand, one writer

`crm_mail_connections` (migration `2026_12_05_170000_create_crm_mail_connections`):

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
four additions that are all optional — this application works the same against a bridge that knows none of them:

| Addition | Sent or read | A bridge that does not know it |
| --- | --- | --- |
| `brand` (the connection's brand id) in a request about a contact | always | ignores it, and checks every contact against its own one brand (below) |
| `mailbox` (an address) in a request | only when the connection names one; a connection on the default names none | cannot be given one: a connection may name only a mailbox the bridge itself listed |
| `action: "mailboxes"` → `{mailboxes: [{address, enabled, default, last_synced_at}]}` (`default`: the mailbox that answers a request naming none) | asked by the settings page, and by a save that names a new mailbox | the list reads as "cannot be listed": an empty list and `mailboxes_listed: false`, not an error |
| `attachments: [{id, name, mime, size, inline}]` on a list row or a `content` answer | kept by name on a draft's messages (below) | nothing is kept, and the customer's own words are read as before |

A mailbox the bridge refuses (403 `mailbox_not_allowed`) reads as `mail_setup_required`, the same answer as a missing
token: the connection needs attention on the settings page. It is never answered from another mailbox.

## The bridge's own check of a contact

The bridge does not take this application's word alone. Before it reads mail for a contact it has not imported, it asks
this application, with its own separate token (the contacts feed's, `CONTACTS_FEED_TOKEN_HASH`), whether that contact
exists and holds that address. For the feed's one brand (`CONTACTS_FEED_BRAND_ID`) it asks the feed, as it always did.
The feed takes no brand from a request, on purpose (`ContactsFeedTest`), so a contact of any other brand would be
refused: a second brand's mailbox would connect and then read nothing (409, shown as "review required").

So a request says whose contact it is (`brand`), and for another brand the bridge asks

```
GET /api/v1/integrations/contacts-feed/mail-identity?guest_id=<contact id>&brand_id=<brand id>
→ { account_id: "hexatech:brand:<brand id>", contacts: [ { external_id: "guest:<contact id>", emails: [<address>], active: true } ] }
```

(`Integrations\MailIdentityController`). It answers only for a brand of the feed brand's own organisation whose
mailbox is connected and switched on (`MailConnections::active`, the bridge's driver); for any other brand it is a
403. A contact is the brand's by the same rule as everywhere else (`CrmMail::owns`: a lead, a visitor, a task or an
activity of theirs is the brand's), and one that is not is an empty list. It says an id and an address and nothing
else of the contact, writes nothing, and has its own rate limit (240 a minute; the bridge keeps a yes for 30 seconds).

Both sides are needed for a second brand: this application's release, and the bridge's release that sends the
question. Either one alone changes nothing for the first brand.

## The settings

`GET|PUT /v1/admin/crm/mail-connection` (`Admin\Crm\MailConnectionController`; AccessMap `admin/crm/mail-connection`:
read by staff, changed by a manager, product `crm`). The brand is the one whose settings are open, as for the email
assistant's cards: the brand in the header, or `?for_brand=<brand id>` for a manager who has all brands in view.

`GET` answers:

```
{ brand: {id, name}, can_connect,
  connection: null | { driver, mailbox, address, is_active, last_synced_at, offered, updated_at },
  mailboxes: [{address, enabled, default, last_synced_at}],   // for a manager only: only a manager chooses among them
  mailboxes_listed }                                  // false when the service could not list them
```

`address` is the address being read: the one named, or the default's where the service says which that is (it marks
one of its list `default`; a service that marks none is known only when it lists a single enabled one). `last_synced_at`
is the service's own word for that mailbox. `offered` is false when the saved mailbox is no longer one the service lists as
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

The card is `frontend/src/crm/mail/MailConnectionCard.tsx`, mounted as the Mailbox part by
`settings/BusinessSection.tsx`; its decisions (the state's word, the choices offered, what
is sent, which refusal gets which sentence) are pure functions in `mail/mailConnectionLogic.ts`, and the dot in the
part list is `mailboxMark()` in `settings/lists.ts` (an organisation that may not use the mail service gets none).
Staff see the state; a manager sees the list, the switch, Save and Disconnect. Its words are `crm.mail.connection.*` in the five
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
each `{id, name, mime, size}`, a name cut at 120 characters and cleaned of control characters, never one marked
`inline` (a picture set into the body or the signature is not a customer's file) and never one a mail program adds by
itself (`CrmMail::NOT_A_FILE`: a signature's certificate, Outlook's wrapper, a business card). Then:

- `EmailDraftBrief::timeline()` puts the **names** on the row as `attachments` and sets `says_a_file_came_with_it` for
  a customer's message that has any, so `conversation.state.unseen_attachment` rests on a fact. Where the service
  names no file, the customer's own words are read as before (`EmailAttachmentHints`);
- `LeadAssistantContext` adds `coverage.attachments`: the names of the files with the customer's unanswered emails
  (theirs since our last message, and the message being answered), at most eight;
- the saved draft records the attachment names and whether there are unread files.

No file's content is downloaded or read anywhere in the CRM. A name tells the writer and staff that a file exists and
what it is called, never what is in it: the staff note `check_attachment` still asks a person to open it.

## The migration, and after a deploy

The migration creates the table and writes **one row**, only where brand 23 of organisation 19 exists (and is not
deleted): `bridge`, mailbox `NULL`, switched on. That is the connection that was a constant in code, and it keeps
reading the default mailbox: its requests are what they were, with the one field `brand` added, which today's bridge
does not read. On any other database it writes nothing.

After a deploy:

1. CRM → Settings → Business & email → Mailbox, with that brand in view, shows "Connected" and the default mailbox.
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
- the migration writes its one row only where that brand exists;
- every question about a contact names its brand, and the bridge's check is answered for a contact of a connected
  brand and for no other (not another brand's contact, not another organisation's, not a brand that is switched off);
- what a mail program attaches by itself (`smime.p7s`, `winmail.dat`, `ATT00001.htm`, a `.vcf`) is nobody's file.

The tests that used to rely on the constants now create the connection row first
(`Tests\Concerns\SetsUpCrmWorkspace::connectMailbox()`).

## Finding a conversation from Leads or Deals

**From email** searches the mailbox connected to the selected brand. In All brands the person chooses a brand first.
The mail service checks the most recent 50 search results for direct correspondence with the exact customer address.
The first response gives subjects, dates and counts. After a person chooses a conversation, the service reads up to
six messages from it. For longer conversations it includes the earliest match and the five most recent. The preview
shows how many messages contributed. Attachments are outside this search.

The CRM can look up a first enquiry before a contact exists. It uses the current brand connection and an expiring
request permit. The mail service verifies the permit with the CRM before each search and each selected thread read.
Both services use their existing connection settings. Ambiguous customer identities require contact review. AI usage
is charged to the organisation on summarization. Only saving the reviewed form or activity note adds a CRM record.

## Drafts and sent mail

The message history labels outgoing mail as Sent, Draft, Queued or Delivery unconfirmed. A customer’s received message and a confirmed send enter the writing context and participate in reply and follow-up decisions. Unsent items remain available in the manual history. The assistant’s bridge request filters before pagination, so a folder of working drafts cannot crowd out the customer’s enquiry. The CRM also filters the returned headers before fetching any bodies. The live bridge identifies Zoho system folders by querying the selected mailbox with its existing read permission. When a saved draft becomes a sent message under the same ID, the next capture fetches the final body on demand.

When an older recommendation to wait is traceable to an unsent message, or newer correspondence has superseded a wait, opening AI tools offers generation with the current conversation. No email is sent by this check.

## Known limits

- One mailbox a brand, and one driver. A brand that answers customers from two addresses reads one of them.
- The default mailbox's address is the mail service's to know: the card names it as an address where the service
  marks it, and in words where it does not.
- The list of mailboxes is the service's whole list; which organisation a mailbox belongs to is not something the
  service says. That is why the allow-list exists, and why it should stay as short as the mailboxes' one owner.
- Attachments are names only. The mail service can hand over a file's bytes (its `attachment` action); nothing here
  asks for them yet, so no file is read.
- A bridge that is rolled back to a release that does not know `mailbox` would answer a named connection from its
  default mailbox. It could not have listed that mailbox in the first place, which is the guard; after such a
  rollback, switch the named connections off.
- WhatsApp is still one brand's number.
