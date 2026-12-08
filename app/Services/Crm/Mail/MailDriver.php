<?php

namespace App\Services\Crm\Mail;

use App\Models\CrmMailConnection;
use App\Models\Guest;

/**
 * One way of reaching a brand's mailbox. App\Services\Crm\MailConnections picks the driver a connection names;
 * App\Services\Integrations\CrmMail asks it the questions below and nothing else, so what reads mail (the lead's
 * history, the reply badges, the background capture, the email writer) does not know which service answers.
 *
 * The answers are in the CRM's own shape, whatever the service behind them calls things:
 * - `list` (with `page`): `connected`, `messages` [{id (uuid), subject, sent_at, participants {from, to, cc},
 *   attachments? [{id, name, mime, size, inline}]}], `total`, `last_fetched_at`;
 * - `content` (with `message_id`): `body`, and `attachments` as above when the service names them;
 * - `refresh`: as `list`, after asking the provider for new mail;
 * - `capture` (with `cursor`): `threads` [{subject_key, message_id, direction, at}], `snapshot_at`, `next_cursor`,
 *   `oldest_received_at` — the background capture's page.
 * An answer a person can act on is `code` instead: `mail_setup_required`, `mail_cursor_expired`,
 * `crm_contact_review_required`. Anything else that goes wrong is a 502 `mail_unavailable`, with nothing of the
 * service's own words in it.
 */
interface MailDriver
{
    /** Whether this organisation may hold a connection of this kind at all. */
    public function allows(int $organizationId): bool;

    /** Whether this installation holds what the service needs (its credentials). */
    public function ready(): bool;

    /** Search the selected mailbox, or read the chosen conversation, with a CRM-issued lookup permit. */
    public function lookup(CrmMailConnection $connection, string $email, ?string $thread, string $permit): array;

    /**
     * The mailboxes a connection may name, or null when the service cannot say (not set up, no answer, or it
     * does not list them). `default` marks the one a connection that names none is read from, where the service
     * says which that is.
     *
     * @return list<array{address: string, enabled: bool, default: bool, last_synced_at: string|null}>|null
     */
    public function mailboxes(): ?array;

    /**
     * One question about a contact's mail in this connection's mailbox.
     *
     * @param array<string, mixed> $input `action` and what goes with it
     * @return array<string, mixed>
     */
    public function read(CrmMailConnection $connection, Guest $guest, string $email, array $input, int $timeout): array;

    /**
     * Several messages' `content` at once, by message id; null for one that could not be read.
     *
     * @param list<string> $messageIds
     * @return array<string, array<string, mixed>|null>
     */
    public function contents(CrmMailConnection $connection, Guest $guest, string $email, array $messageIds, int $timeout): array;
}
