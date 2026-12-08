<?php

namespace App\Services\Crm;

use App\Exceptions\AiHelperRefused;
use App\Models\CrmMailConnection;
use App\Models\Guest;
use App\Models\Organization;
use App\Models\User;
use App\Services\CrmAiService;
use App\Services\Integrations\CrmMail;
use App\Support\SharedCache;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;

final class MailboxCapture
{
    public function __construct(private readonly CrmMail $mail, private readonly MailConnections $connections) {}

    /** Only the CRM and its mail service see the permit. It authorizes exactly one search or one thread read. */
    private static function fingerprint(CrmMailConnection $connection, string $email, ?string $thread): string
    {
        return hash('sha256', json_encode([$connection->id, $connection->organization_id, $connection->brand_id,
            $connection->mailbox, $email, $thread], JSON_THROW_ON_ERROR));
    }

    public function authorized(int $org, int $brand, ?string $mailbox, string $email, ?string $thread, string $permit): bool
    {
        $connection = $this->connections->active($org, $brand);
        $expected = SharedCache::store()->get('crm:mail-lookup:'.$permit);

        return $connection !== null && $connection->mailbox === $mailbox && is_string($expected)
            && hash_equals($expected, self::fingerprint($connection, $email, $thread));
    }

    public static function contactRules(): array
    {
        return [
            'captured_contact' => 'sometimes|array:email,phone,company,country,website',
            'captured_contact.email' => 'required_with:captured_contact|email:rfc|max:150',
            'captured_contact.phone' => 'sometimes|string|max:50', 'captured_contact.company' => 'sometimes|string|max:200',
            'captured_contact.website' => CustomerIdentity::websiteRules(),
            'captured_contact.country' => 'sometimes|string|max:100',
        ];
    }

    /** Called inside the same transaction as the lead or activity staff are saving. */
    public static function fillContact(int $guestId, array $details): void
    {
        $guest = Guest::query()->lockForUpdate()->findOrFail($guestId);
        abort_unless(strcasecmp(trim((string) $guest->email), $details['email']) === 0, 409, 'The contact email changed. Read the conversation again.');
        foreach (['company', 'phone', 'country', 'website'] as $field) {
            $replaceable = in_array($field, ['website', 'country'], true) && $guest->getAttribute($field.'_inferred');
            if (isset($details[$field]) && (blank($guest->getAttribute($field)) || $replaceable)) {
                $guest->setAttribute($field, $details[$field]);
            }
        }
        if ($guest->isDirty('phone')) {
            $guest->phone_key = Guest::normalizePhoneKey($guest->phone);
        }
        if ($guest->isDirty()) {
            $guest->save();
        }
    }

    public function preview(User $user, string $email, ?string $thread, string $kind, string $language): array
    {
        $email = strtolower(trim($email));
        $brand = app()->bound('current_brand_id') ? app('current_brand_id') : null;
        if (! $brand) {
            $brands = CrmBrands::for($user)['brands'];
            if (count($brands) !== 1) {
                return ['code' => 'mail_choose_brand'];
            }
            $brand = $brands[0]['id'];
        }
        $connection = $this->mail->connection($user, (int) $brand);
        if (! $connection) {
            return ['code' => 'mail_not_connected'];
        }
        $driver = $this->connections->driver($connection->driver);
        if (! $driver || ! $driver->ready()) {
            return ['code' => 'mail_setup_required'];
        }
        if ($email === $connection->mailbox || DB::table('users')->where('organization_id', $connection->organization_id)
            ->whereIn('user_type', ['staff', 'admin'])->whereRaw('LOWER(email) = ?', [$email])->exists()) {
            return ['code' => 'mail_own_address'];
        }
        // Contacts are shared across this organisation. An exact ambiguous address must be resolved by a person.
        $guests = Guest::query()->where('organization_id', $connection->organization_id)->whereRaw('LOWER(TRIM(email)) = ?', [$email])
            ->limit(2)->get(['id', 'full_name', 'email', 'phone', 'company', 'country', 'website', 'website_inferred', 'country_inferred']);
        if ($guests->count() > 1) {
            return ['code' => 'crm_contact_review_required'];
        }
        if ($thread !== null) {
            AiHelperRefused::unlessAllowanceLeft(Organization::withoutGlobalScopes()->find($connection->organization_id));
        }

        $permit = bin2hex(random_bytes(32));
        $cache = SharedCache::store();
        $cache->put('crm:mail-lookup:'.$permit, self::fingerprint($connection, $email, $thread), now()->addMinutes(2));
        try {
            $reply = $driver->lookup($connection, $email, $thread, $permit);
        } finally {
            $cache->forget('crm:mail-lookup:'.$permit);
        }
        if (isset($reply['code'])) {
            return ['code' => $reply['code']];
        }
        $current = $this->connections->active($connection->organization_id, $connection->brand_id);
        if (! $current || $current->id !== $connection->id || $current->mailbox !== $connection->mailbox) {
            return ['code' => 'mail_not_connected'];
        }
        if ($thread === null) {
            return ['threads' => array_values(array_map(fn ($row) => Arr::only($row, ['key', 'subject', 'latest', 'count']), $reply['threads']))];
        }

        $messages = AssistantEmailText::messages(array_slice($reply['messages'], 0, 6), keepCustomerSignatures: true);
        $evidence = [];
        foreach ($messages as $row) {
            if ($row['body'] !== '') {
                $evidence[] = Arr::only($row, ['direction', 'sent_at', 'subject', 'sender_name', 'body']);
            }
        }
        if (! $evidence) {
            return ['code' => 'mail_empty_thread'];
        }
        $text = json_encode(['customer_email' => $email, 'messages' => $evidence], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        $result = (new CrmAiService)->extractLead($text, $kind, $language);
        if (! ($result['success'] ?? false) || blank($result['data']['notes'] ?? null)) {
            throw AiHelperRefused::failed();
        }
        $result['data']['email'] = $email;
        $customerMessages = array_filter($evidence, fn ($row) => $row['direction'] === 'from_customer');
        $customerText = implode("\n", array_column($customerMessages, 'body'));
        $statedCountry = CustomerIdentity::statedCountry($result['data']['country'] ?? null, $customerText);
        $result['data'] = CustomerIdentity::capture($result['data'], $customerText);
        $guest = $guests->first();
        $replaceable = [];
        if ($guest?->website_inferred) {
            $replaceable[] = 'website';
        }
        if ($guest?->country_inferred && $statedCountry) {
            $replaceable[] = 'country';
        }
        $result['data']['source'] = 'Email';
        return $result + ['brand_id' => $connection->brand_id, 'replaceable' => $replaceable, 'guest' => $guest?->only(['id', 'full_name', 'email', 'phone', 'company', 'country', 'website']),
            'subject' => $evidence[0]['subject'], 'read' => count($evidence), 'total' => (int) $reply['total']];
    }
}
