<?php

namespace App\Services\Crm\Mail;

use App\Models\CrmMailConnection;
use App\Models\Guest;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Pool;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Throwable;

/**
 * The mail bridge: another application that holds one owner's mailboxes and answers for them behind one shared
 * token. Because the token is one and the mailboxes are one owner's, it is offered only to the organisations
 * named in `crm_mail.bridge_organizations`; for every other organisation it allows nothing and is never called.
 *
 * A connection that names a mailbox sends it as `mailbox`; one that names none sends none and the bridge
 * reads its default mailbox, as it always did. A bridge that does not know `mailbox` would ignore it and answer
 * from its default, which is why a connection may name only a mailbox the bridge itself listed (`mailboxes`,
 * MailConnections::save): a bridge that lists none can be given none. A mailbox the bridge no longer allows
 * (403 `mailbox_not_allowed`) reads as a connection that needs setting up, never as another mailbox.
 */
final class BridgeMailDriver implements MailDriver
{
    private const ENDPOINT = 'https://contacts.hexa-tech.uk/api/integrations/crm-mail/';

    /** The bridge's address takes a contact's id; a question about no contact (its mailboxes) goes to none. */
    private const NO_CONTACT = '0';

    private const MAILBOXES = 50;

    public function allows(int $organizationId): bool
    {
        return $organizationId > 0 && in_array($organizationId, array_map('intval', (array) config('crm_mail.bridge_organizations', [])), true);
    }

    public function ready(): bool
    {
        return strlen($this->token()) >= 32;
    }

    public function mailboxes(): ?array
    {
        if (! $this->ready()) {
            return null;
        }
        try {
            $response = $this->client(8, 4)->post(self::ENDPOINT.self::NO_CONTACT, ['action' => 'mailboxes']);
        } catch (Throwable) {
            return null;
        }
        // A bridge that does not know the action refuses it (422): the list cannot be read, which is not an error.
        $rows = $response->successful() ? $response->json('mailboxes') : null;
        if (! is_array($rows)) {
            return null;
        }
        $mailboxes = [];
        foreach (array_slice($rows, 0, self::MAILBOXES) as $row) {
            $address = is_array($row) && is_string($row['address'] ?? null) ? strtolower(trim($row['address'])) : '';
            if (strlen($address) > 320 || ! filter_var($address, FILTER_VALIDATE_EMAIL) || isset($mailboxes[$address])) {
                continue;
            }
            $synced = $row['last_synced_at'] ?? null;
            $mailboxes[$address] = ['address' => $address, 'enabled' => filter_var($row['enabled'] ?? false, FILTER_VALIDATE_BOOL),
                // The mailbox that answers a request naming none, where the bridge says which that is.
                'default' => filter_var($row['default'] ?? false, FILTER_VALIDATE_BOOL),
                'last_synced_at' => is_string($synced) && strlen($synced) <= 40 && strtotime($synced) !== false ? $synced : null];
        }

        return array_values($mailboxes);
    }

    public function lookup(CrmMailConnection $connection, string $email, ?string $thread, string $permit): array
    {
        try {
            $response = $this->client($thread === null ? 16 : 55, 4)->post(self::ENDPOINT.self::NO_CONTACT,
                $this->body($connection, $email, ['action' => 'lookup', 'thread' => $thread, 'permit' => $permit]));
        } catch (Throwable) {
            return ['code' => 'mail_unavailable'];
        }
        $code = $response->json('code');
        if (in_array($code, ['mail_own_address', 'crm_contact_review_required', 'mail_thread_changed'], true)) {
            return ['code' => $code];
        }
        if (in_array($response->status(), [401, 403, 422], true)) {
            return ['code' => 'mail_setup_required'];
        }
        $key = $thread === null ? 'threads' : 'messages';
        if (! $response->successful() || ! is_array($response->json($key))) {
            return ['code' => 'mail_unavailable'];
        }

        return $response->json();
    }

    public function read(CrmMailConnection $connection, Guest $guest, string $email, array $input, int $timeout): array
    {
        if (! $this->ready()) {
            return ['code' => 'mail_setup_required', 'messages' => []];
        }
        try {
            $response = $this->client($timeout, 5)->post(self::ENDPOINT.$guest->id, $this->body($connection, $email, $input));
        } catch (Throwable) {
            abort(502, 'mail_unavailable');
        }
        $action = $input['action'] ?? '';
        if ($response->status() === 403 && $response->json('code') === 'mailbox_not_allowed') {
            return ['code' => 'mail_setup_required', 'messages' => []];
        }
        if (in_array($response->status(), [401, 403], true) && $action === 'capture') {
            return ['code' => 'mail_setup_required'];
        }
        if ($response->status() === 422 && $action === 'capture' && ! empty($input['cursor'])) {
            return ['code' => 'mail_cursor_expired'];
        }
        if ($response->status() === 409) {
            return ['code' => 'crm_contact_review_required', 'messages' => []];
        }
        abort_unless($response->successful() && is_array($response->json()), 502, 'mail_unavailable');

        return $response->json();
    }

    public function contents(CrmMailConnection $connection, Guest $guest, string $email, array $messageIds, int $timeout): array
    {
        $token = $this->token();
        // The bridge rechecks the guest and message on every request.
        $responses = Http::pool(function (Pool $pool) use ($connection, $guest, $email, $messageIds, $timeout, $token) {
            foreach ($messageIds as $id) {
                $pool->as($id)->withToken($token)->acceptJson()->connectTimeout(min(5, $timeout))->timeout(min(7, $timeout))->withoutRedirecting()
                    ->post(self::ENDPOINT.$guest->id, $this->body($connection, $email, ['action' => 'content', 'message_id' => $id]));
            }
        }, 4);
        $answers = [];
        foreach ($messageIds as $id) {
            $response = $responses[$id] ?? null;
            $answers[$id] = match (true) {
                ! $response instanceof Response => null,
                $response->status() === 409 || $response->json('code') === 'crm_contact_review_required' => ['code' => 'crm_contact_review_required'],
                $response->successful() && is_array($response->json()) => $response->json(),
                default => null,
            };
        }

        return $answers;
    }

    /**
     * What the bridge is sent: the question, the contact's address, the brand whose contact it is, and the
     * mailbox only when the connection names one. The bridge checks a contact it has not imported against this
     * application before it reads for them, and `brand` says whose contact to ask about
     * (Integrations\MailIdentityController); a bridge that does not know the field asks about its own one brand.
     */
    private function body(CrmMailConnection $connection, string $email, array $input): array
    {
        return [...$input, 'email' => $email, 'brand' => (int) $connection->brand_id,
            ...($connection->mailbox !== null ? ['mailbox' => $connection->mailbox] : [])];
    }

    private function client(int $timeout, int $connect): PendingRequest
    {
        return Http::withToken($this->token())->acceptJson()->connectTimeout($connect)->timeout($timeout)->withoutRedirecting();
    }

    private function token(): string
    {
        return (string) config('crm_mail.token');
    }
}
