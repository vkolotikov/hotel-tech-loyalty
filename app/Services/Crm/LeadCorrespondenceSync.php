<?php

namespace App\Services\Crm;

use App\Models\Brand;
use App\Models\CrmMailConnection;
use App\Models\Guest;
use App\Models\Inquiry;
use App\Models\User;
use App\Scopes\TenantScope;
use App\Services\Integrations\CrmMail;
use App\Services\Integrations\CrmWhatsApp;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

/**
 * The background capture behind the reply badges: for every brand with a connected mailbox, its contacts' mail
 * through that brand's own connection; for the one brand whose WhatsApp number the bridge holds, its chats.
 */
final class LeadCorrespondenceSync
{
    public function __construct(private readonly CrmMail $mail, private readonly CrmWhatsApp $whatsapp, private readonly MailConnections $connections) {}

    /**
     * What was captured from a brand's mailbox is forgotten when its connection moves to another mailbox or ends:
     * the threads were that mailbox's. A capture in flight loses its claim, so it cannot write the old mailbox back.
     */
    public static function forgetMail(int $organization, int $brand): void
    {
        DB::table('crm_correspondence_syncs')->where('organization_id', $organization)->where('brand_id', $brand)
            ->update(['email' => null, 'claim' => null, 'due_at' => now()]);
    }

    public static function emailIdentity(Guest $guest): string
    {
        return hash('sha256', strtolower(trim((string) $guest->email)));
    }

    public static function phoneIdentity(Guest $guest): string
    {
        return hash('sha256', implode(',', CrmWhatsApp::phones($guest)));
    }

    /**
     * Read the newest headers for one visible record. Keep the scheduler's backfill position and due date,
     * and share its claim so a concurrent disconnect or scan cannot overwrite newer data.
     */
    public function refresh(Inquiry $lead, User $user): string
    {
        $brand = (int) $lead->brand_id;
        $guest = $lead->guest;
        if (! $guest || ! $brand || (int) $guest->organization_id !== (int) $lead->organization_id) {
            return 'skipped';
        }
        $mail = filter_var(trim((string) $guest->email), FILTER_VALIDATE_EMAIL) && $this->mail->available($user, $brand);
        $chat = $brand === CrmWhatsApp::BRAND && CrmWhatsApp::phones($guest) && $this->whatsapp->available($user);
        if (! $mail && ! $chat) {
            return 'skipped';
        }
        $key = ['organization_id' => $lead->organization_id, 'brand_id' => $brand, 'guest_id' => $guest->id];
        DB::table('crm_correspondence_syncs')->insertOrIgnore([...$key, 'due_at' => now()]);
        $query = DB::table('crm_correspondence_syncs')->where($key);
        $claim = (string) Str::uuid();
        $row = DB::transaction(function () use ($query, $claim) {
            $row = (clone $query)->where(fn ($q) => $q->whereNull('claim')->orWhere('due_at', '<=', now()))
                ->lockForUpdate()->first();
            if (! $row) {
                return null;
            }
            $query->update(['claim' => $claim, 'due_at' => now()->addMinutes(3)]);

            return $row;
        });
        if (! $row) {
            return 'busy';
        }

        $changes = [];
        $ok = true;
        try {
            if ($mail) {
                $connection = $this->mail->connection($user, $brand);
                try {
                    $page = $this->mail->read($guest, $connection, ['action' => 'capture'], 16);
                    if (isset($page['threads']) && is_array($page['threads']) && ! isset($page['code'])) {
                        $state = json_decode($row->email ?? '[]', true);
                        $identity = self::emailIdentity($guest);
                        if (($state['identity'] ?? null) !== $identity) {
                            $state = ['identity' => $identity];
                        }
                        $changes['email'] = json_encode([...$state, 'threads' => $page['threads'], 'head_checked_at' => now()->timestamp], JSON_THROW_ON_ERROR);
                    } elseif (isset($page['code'])) {
                        $changes['email'] = null;
                        $ok = false;
                    } else {
                        $ok = false;
                    }
                } catch (HttpExceptionInterface) {
                    $ok = false;
                }
            }
            if ($chat) {
                $page = $this->whatsapp->messages($guest, 1, true);
                if ($page['state'] === 'bridge_unavailable') {
                    $ok = false;
                } else {
                    $changes['whatsapp'] = json_encode(self::chatState($guest, $page), JSON_THROW_ON_ERROR);
                    $ok = $ok && in_array($page['state'], ['connected', 'awaiting_messages'], true);
                }
            }
        } finally {
            $saved = $query->where('claim', $claim)->update([...$changes, 'claim' => null, 'due_at' => $row->due_at]);
        }

        return $ok && $saved ? 'updated' : 'partial';
    }

    public function run(int $limit = 12): int
    {
        // The contacts that waited longest come first, whichever brand's they are: a busy brand does not hold up another.
        $waiting = collect($this->brands())->flatMap(fn (array $brand) => $this->due($brand, $limit))
            ->sortBy(fn (array $entry) => [$entry['due'] === null ? 0 : 1, $entry['due'] ?? 0, -$entry['guest']->id])->take($limit);

        $processed = 0;
        $deadline = microtime(true) + 45;
        foreach ($waiting as ['brand' => $target, 'guest' => $guest]) {
            if (microtime(true) >= $deadline) {
                break;
            }
            [$org, $brand] = [$target['organization'], $target['brand']];
            $key = ['organization_id' => $org, 'brand_id' => $brand, 'guest_id' => $guest->id];
            $query = DB::table('crm_correspondence_syncs')->where($key);
            DB::table('crm_correspondence_syncs')->insertOrIgnore([...$key, 'due_at' => now()]);
            $claim = (string) Str::uuid();
            if (! (clone $query)->where('due_at', '<=', now())->update(['claim' => $claim, 'due_at' => now()->addMinutes(3)])) {
                continue;
            }

            $row = $query->first();
            if (! $row) {
                continue;
            }
            // The brand's connection as it is now, read after the claim: one that changed since this run began is
            // not read as it was, and a change made from here on drops the claim (forgetMail).
            $connection = $target['mail'] ? $this->connections->active($org, $brand) : null;
            $update = ['claim' => null, 'due_at' => now()->addMinutes(5)];
            if ($connection && $this->connections->driver($connection->driver)?->ready()) {
                $email = $this->email($guest, $connection, json_decode($row->email ?? '[]', true));
                $email = LeadMessageValue::capture($this->mail, $connection, $guest, $email);
                $update = ['claim' => null, 'due_at' => ! empty($email['cursor']) ? now()->addMinute() : now()->addMinutes(5),
                    'email' => json_encode($email, JSON_THROW_ON_ERROR)];
            }
            if ($target['whatsapp']) {
                $update['whatsapp'] = json_encode($this->whatsapp($guest, json_decode($row->whatsapp ?? '[]', true)), JSON_THROW_ON_ERROR);
            }
            $query->where('claim', $claim)->update($update);
            $processed++;
        }

        return $processed;
    }

    /**
     * The brands whose contacts are captured: each connected mailbox's brand, and the brand of the WhatsApp number
     * (whether or not its mailbox is connected). A brand that is gone, or is not its organisation's, is left out.
     *
     * @return list<array{organization: int, brand: int, mail: bool, whatsapp: bool}>
     */
    private function brands(): array
    {
        $brands = [];
        foreach ($this->connections->everyActive() as $connection) {
            if ($this->connections->driver($connection->driver)?->ready()) {
                $brands[(int) $connection->brand_id] = ['organization' => (int) $connection->organization_id,
                    'brand' => (int) $connection->brand_id, 'mail' => true, 'whatsapp' => false];
            }
        }
        if (strlen((string) config('crm_mail.token')) >= 32) {
            $brands[CrmWhatsApp::BRAND] = [...($brands[CrmWhatsApp::BRAND]
                ?? ['organization' => CrmWhatsApp::ORGANIZATION, 'brand' => CrmWhatsApp::BRAND, 'mail' => false]), 'whatsapp' => true];
        }
        $owners = $brands ? Brand::withoutGlobalScope(TenantScope::class)->whereIn('id', array_keys($brands))->pluck('organization_id', 'id') : collect();

        return array_values(array_filter($brands, fn (array $brand) => (int) ($owners[$brand['brand']] ?? 0) === $brand['organization']));
    }

    /**
     * One brand's contacts whose capture is due, never-captured ones first.
     *
     * @param array{organization: int, brand: int, mail: bool, whatsapp: bool} $brand
     * @return Collection<int, array{brand: array{organization: int, brand: int, mail: bool, whatsapp: bool}, guest: Guest, due: int|null}>
     */
    private function due(array $brand, int $limit): Collection
    {
        [$org, $id] = [$brand['organization'], $brand['brand']];

        return Guest::withoutGlobalScope(TenantScope::class)->where('guests.organization_id', $org)
            ->whereExists(fn ($q) => $q->selectRaw('1')->from('inquiries as i')->whereColumn('i.guest_id', 'guests.id')
                ->where('i.organization_id', $org)->where('i.brand_id', $id))
            ->leftJoin('crm_correspondence_syncs as sync', fn ($join) => $join->on('sync.guest_id', '=', 'guests.id')->where('sync.brand_id', $id))
            ->where(fn ($q) => $q->whereNull('sync.due_at')->orWhere('sync.due_at', '<=', now()))
            ->orderByRaw('CASE WHEN sync.due_at IS NULL THEN 0 ELSE 1 END')->orderBy('sync.due_at')->orderByDesc('guests.id')
            ->limit($limit)->get(['guests.id', 'guests.organization_id', 'guests.email', 'guests.phone', 'guests.mobile', 'sync.due_at as capture_due_at'])
            ->map(fn (Guest $guest) => ['brand' => $brand, 'guest' => $guest,
                'due' => $guest->getAttribute('capture_due_at') === null ? null : (strtotime((string) $guest->getAttribute('capture_due_at')) ?: 0)])
            ->toBase();
    }

    private function email(Guest $guest, CrmMailConnection $connection, array $previous): array
    {
        $identity = self::emailIdentity($guest);
        $empty = ['identity' => $identity, 'threads' => []];
        $state = ($previous['identity'] ?? null) === $identity ? $previous : $empty;
        $cursor = $state['cursor'] ?? null;
        try {
            // A large historical backfill must continue to pick up fresh customer replies.
            if ($cursor && now()->timestamp - ($state['head_checked_at'] ?? 0) >= 900) {
                $head = $this->mail->read($guest, $connection, ['action' => 'capture'], 16);
                if (isset($head['code'])) {
                    return $empty;
                }
                if (isset($head['threads'])) {
                    $state['threads'] = $head['threads'];
                    $state['head_checked_at'] = now()->timestamp;
                }
            }
            $page = $this->mail->read($guest, $connection, ['action' => 'capture', 'cursor' => $cursor], 16);
        } catch (HttpExceptionInterface $error) {
            Log::notice('CRM lead email capture deferred', ['guest_id' => $guest->id, 'status' => $error->getStatusCode()]);

            return $state;
        }

        if (($page['code'] ?? '') === 'mail_cursor_expired') {
            unset($state['cursor']);

            return $state;
        }
        if (isset($page['code'])) {
            return $empty;
        }
        if (! isset($page['threads'], $page['snapshot_at']) || ! is_array($page['threads'])) {
            return $state;
        }
        if (! $cursor) {
            $state['head_checked_at'] = now()->timestamp;
        }
        $state['threads'] = $page['threads'];
        $next = $page['next_cursor'] ?? null;
        $oldest = $page['oldest_received_at'] ?? null;
        // Overlap the last completed scan to catch mail indexed late by Zoho. Cursors freeze the search across pages.
        $caughtUp = $oldest && isset($state['through']) && CarbonImmutable::parse($oldest)->lt(CarbonImmutable::parse($state['through'])->subDay());
        if ($next && ! $caughtUp) {
            $state['cursor'] = $next;
        } else {
            unset($state['cursor']);
            $state['through'] = $page['snapshot_at'];
        }

        return $state;
    }

    private function whatsapp(Guest $guest, array $previous): array
    {
        $identity = self::phoneIdentity($guest);
        $state = ['identity' => $identity, 'threads' => []];
        $page = $this->whatsapp->messages($guest, 1, true);
        if ($page['state'] === 'bridge_unavailable') {
            return ($previous['identity'] ?? null) === $identity ? $previous : $state;
        }

        return self::chatState($guest, $page);
    }

    private static function chatState(Guest $guest, array $page): array
    {
        $state = ['identity' => self::phoneIdentity($guest), 'threads' => []];
        if (in_array($page['state'], ['connected', 'needs_attention', 'awaiting_messages'], true)) {
            $state['threads'] = $page['threads'] ?? [];
        }

        return $state;
    }
}
