<?php

namespace App\Services\Crm;

use App\Exceptions\AiHelperRefused;
use App\Models\AuditLog;
use App\Models\Brand;
use App\Models\CrmMailConnection;
use App\Models\User;
use App\Services\Crm\Mail\BridgeMailDriver;
use App\Services\Crm\Mail\MailDriver;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Which mailbox a brand's customer email is read from: one connection a brand (`crm_mail_connections`), and the
 * one writer of that table. A brand with no connection, a switched-off one, or one whose organisation may not
 * use its driver has no mailbox — `active()` answers null and nothing reads another brand's instead.
 *
 * A connection names a driver (MailDriver): how the mailbox is reached. There is one today, the mail bridge.
 * Another (IMAP, Google, Microsoft) is a line in DRIVERS and its class; what reads mail asks here and does not
 * change.
 */
final class MailConnections
{
    /** @var array<string, class-string<MailDriver>> */
    private const DRIVERS = ['bridge' => BridgeMailDriver::class];

    /** The driver a connection made on the settings page gets. */
    public const NEW_DRIVER = 'bridge';

    /** Whether an organisation may connect a mailbox at all: some driver allows it. Asked before anything is looked up. */
    public function mayConnect(int $organizationId): bool
    {
        return array_any(array_keys(self::DRIVERS), fn (string $name) => (bool) $this->driver($name)?->allows($organizationId));
    }

    /** A brand's connection as saved, whatever its state. */
    public function of(int $organizationId, int $brandId): ?CrmMailConnection
    {
        return CrmMailConnection::query()->where('organization_id', $organizationId)->where('brand_id', $brandId)->first();
    }

    /** The mailbox a brand's email is read from now, or null: not connected. */
    public function active(int $organizationId, int $brandId): ?CrmMailConnection
    {
        $row = $this->mayConnect($organizationId) ? $this->of($organizationId, $brandId) : null;

        return $row && $this->usable($row) ? $row : null;
    }

    /**
     * An organisation's connected mailboxes, by brand. An organisation no driver allows has none, and its lists
     * of leads cost no query to say so.
     *
     * @return Collection<int, CrmMailConnection>
     */
    public function activeIn(int $organizationId): Collection
    {
        if (! $this->mayConnect($organizationId)) {
            return new Collection;
        }

        return CrmMailConnection::query()->where('organization_id', $organizationId)->where('is_active', true)->orderBy('brand_id')->get()
            ->filter(fn (CrmMailConnection $row) => $this->usable($row))->keyBy('brand_id')->toBase();
    }

    /**
     * Every connected mailbox of every organisation, for the background capture.
     *
     * @return Collection<int, CrmMailConnection>
     */
    public function everyActive(): Collection
    {
        return CrmMailConnection::query()->where('is_active', true)->orderBy('id')->get()
            ->filter(fn (CrmMailConnection $row) => $this->usable($row))->values()->toBase();
    }

    /** Whether a connection may be read: switched on, and its organisation is allowed its driver. */
    public function usable(CrmMailConnection $connection): bool
    {
        return $connection->is_active && (bool) $this->driver($connection->driver)?->allows((int) $connection->organization_id);
    }

    public function driver(string $name): ?MailDriver
    {
        return isset(self::DRIVERS[$name]) ? app(self::DRIVERS[$name]) : null;
    }

    /**
     * The settings page's answer for one brand. An organisation that may not connect is told only that; for the
     * others, the brand's connection and — for a manager, who chooses — the mailboxes the service lists.
     */
    public function describe(Brand $brand, bool $choosing): array
    {
        $organization = (int) $brand->organization_id;
        $answer = ['brand' => ['id' => (int) $brand->id, 'name' => $brand->name], 'can_connect' => false, 'connection' => null,
            'mailboxes' => [], 'mailboxes_listed' => false];
        $driver = $this->driver(self::NEW_DRIVER);
        if (! $driver?->allows($organization)) {
            return $answer;
        }
        $row = $this->of($organization, (int) $brand->id);
        $listed = $driver->mailboxes();
        $mailboxes = $listed ?? [];
        $named = $row?->mailbox;
        $enabled = array_values(array_filter($mailboxes, fn (array $box) => $box['enabled']));
        $default = array_values(array_filter($enabled, fn (array $box) => $box['default']));
        // The mailbox being read: the one named, or the service's default — the one it marks, else known only when
        // it lists a single one.
        $read = match (true) {
            $row === null => null,
            $named !== null => array_values(array_filter($mailboxes, fn (array $box) => $box['address'] === $named))[0] ?? null,
            default => count($default) === 1 ? $default[0] : (count($enabled) === 1 ? $enabled[0] : null),
        };

        return [...$answer, 'can_connect' => true,
            'connection' => $row ? ['driver' => $row->driver, 'mailbox' => $named, 'is_active' => (bool) $row->is_active,
                // The address being read, for everyone to see: the one named, or the default's where it is known.
                'address' => $named ?? ($read['address'] ?? null),
                'last_synced_at' => $read['last_synced_at'] ?? null,
                // Whether the service still offers the named mailbox; null when that cannot be told.
                'offered' => $named === null || $listed === null ? null : (bool) ($read['enabled'] ?? false),
                'updated_at' => $row->updated_at?->toISOString()] : null,
            'mailboxes' => $choosing ? $mailboxes : [], 'mailboxes_listed' => $listed !== null];
    }

    /**
     * Connect a brand to a mailbox, or change its connection. A named mailbox must be one the service lists as
     * enabled; when the list cannot be read only the default (null) is accepted. A mailbox that stays what it
     * was is not asked about again, so a connection can be switched off and on while the service is away.
     */
    public function save(Brand $brand, User $user, ?string $mailbox, bool $active): void
    {
        $organization = (int) $brand->organization_id;
        $driver = $this->driver(self::NEW_DRIVER);
        self::refuse(! $driver?->allows($organization) ? 'not_available' : null);
        $mailbox = strtolower(trim((string) $mailbox)) ?: null;
        $known = $this->of($organization, (int) $brand->id);
        if ($mailbox !== null && ! ($known && $known->driver === self::NEW_DRIVER && $known->mailbox === $mailbox)) {
            $listed = $driver->mailboxes();
            self::refuse($listed === null ? 'list_unavailable' : (array_filter($listed,
                fn (array $box) => $box['enabled'] && $box['address'] === $mailbox) ? null : 'not_listed'));
        }

        DB::transaction(function () use ($brand, $user, $organization, $mailbox, $active): void {
            // One brand's connection is written by one request at a time: two saves must not both insert.
            Brand::query()->lockForUpdate()->find($brand->id);
            $row = $this->of($organization, (int) $brand->id);
            $before = $row ? $row->only(['driver', 'mailbox', 'is_active']) : [];
            $moved = ! $row || $row->driver !== self::NEW_DRIVER || $row->mailbox !== $mailbox;
            $row ??= new CrmMailConnection(['organization_id' => $organization, 'brand_id' => (int) $brand->id]);
            $row->fill(['driver' => self::NEW_DRIVER, 'mailbox' => $mailbox, 'is_active' => $active])->save();
            if ($moved) {
                // What was captured belongs to the mailbox it was read from.
                LeadCorrespondenceSync::forgetMail($organization, (int) $brand->id);
            }
            AuditLog::record('crm.mail_connection.saved', $row, $row->only(['driver', 'mailbox', 'is_active']), $before, $user,
                'Mailbox connection of brand '.$brand->name.' saved');
        });
    }

    /** Disconnect a brand: its email is no longer read, and what was captured from the mailbox is forgotten. */
    public function remove(Brand $brand, User $user): void
    {
        $organization = (int) $brand->organization_id;
        DB::transaction(function () use ($brand, $user, $organization): void {
            Brand::query()->lockForUpdate()->find($brand->id);
            $row = $this->of($organization, (int) $brand->id);
            if (! $row) {
                return;
            }
            $before = $row->only(['driver', 'mailbox', 'is_active']);
            $row->delete();
            LeadCorrespondenceSync::forgetMail($organization, (int) $brand->id);
            AuditLog::record('crm.mail_connection.removed', $row, [], $before, $user, 'Mailbox connection of brand '.$brand->name.' removed');
        });
    }

    private static function refuse(?string $reason): void
    {
        if ($reason !== null) {
            throw new AiHelperRefused('mailbox_'.$reason, match ($reason) {
                'not_available' => 'A mailbox cannot be connected for this organisation yet.',
                'list_unavailable' => 'The mail service could not list its mailboxes just now. Only its default mailbox can be connected.',
                default => 'This mailbox is not one the mail service offers.',
            }, $reason === 'not_available' ? 403 : 422);
        }
    }
}
