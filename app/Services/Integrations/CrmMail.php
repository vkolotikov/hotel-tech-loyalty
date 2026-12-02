<?php

namespace App\Services\Integrations;

use App\Models\Brand;
use App\Models\Guest;
use App\Models\User;
use App\Services\Appointments\VenueClock;
use App\Services\Crm\CrmBrands;
use App\Services\Crm\CustomerCorrespondence;
use App\Services\Crm\LeadReplyBadges;
use Illuminate\Http\Client\Pool;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

class CrmMail
{
    public const ORGANIZATION = 19;
    public const BRAND = 23;
    private const ENDPOINT = 'https://contacts.hexa-tech.uk/api/integrations/crm-mail/';
    private const HEADER_PAGES = 4;
    private const BODY_LIMIT = 16;

    /** Our own messages in the thread being answered that are read before anything else: the quotation is among them. */
    private const THREAD_OURS = 8;

    /** Mailbox providers: two addresses there are not colleagues. */
    private const PUBLIC_DOMAINS = ['gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'hotmail.co.uk', 'live.com', 'msn.com',
        'yahoo.com', 'yahoo.co.uk', 'ymail.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'gmx.de', 'gmx.net', 'gmx.com', 'web.de',
        't-online.de', 'mail.ru', 'yandex.ru', 'yandex.com', 'proton.me', 'protonmail.com', 'zoho.com', 'mail.com', 'orange.fr',
        'free.fr', 'btinternet.com', 'inbox.lv'];

    public function available(User $user): bool
    {
        $brand = Brand::find(self::BRAND);
        $selected = app()->bound('current_brand_id') ? app('current_brand_id') : null;

        return $brand !== null && ($selected === null || (int) $selected === self::BRAND)
            && in_array(self::BRAND, array_column(CrmBrands::for($user)['brands'], 'id'), true);
    }

    public function owns(Guest $guest): bool
    {
        $org = (int) $guest->organization_id;
        foreach (['inquiries', 'visitors', 'tasks', 'activities'] as $table) {
            if (DB::table($table)->where('organization_id', $org)->where('brand_id', self::BRAND)->where('guest_id', $guest->id)->exists()) {
                return true;
            }
        }

        return false;
    }

    public function read(Guest $guest, array $input, int $timeout = 25): array
    {
        abort_unless($this->owns($guest), 404);
        $token = (string) config('crm_mail.token');
        if (strlen($token) < 32) {
            return ['available' => true, 'code' => 'mail_setup_required', 'messages' => []];
        }
        $email = strtolower(trim((string) $guest->email));
        if (! filter_var($email, FILTER_VALIDATE_EMAIL)) {
            return ['available' => true, 'code' => 'mail_email_required', 'messages' => []];
        }
        try {
            $response = Http::withToken($token)->acceptJson()->connectTimeout(5)->timeout($timeout)->withoutRedirecting()
                ->post(self::ENDPOINT.$guest->id, [...$input, 'email' => $email]);
        } catch (Throwable) {
            abort(502, 'mail_unavailable');
        }
        if (in_array($response->status(), [401, 403], true) && ($input['action'] ?? '') === 'capture') {
            return ['available' => true, 'code' => 'mail_setup_required'];
        }
        if ($response->status() === 422 && ($input['action'] ?? '') === 'capture' && ! empty($input['cursor'])) {
            return ['available' => true, 'code' => 'mail_cursor_expired'];
        }
        if ($response->status() === 409) {
            return ['available' => true, 'code' => 'crm_contact_review_required', 'messages' => []];
        }
        abort_unless($response->successful() && is_array($response->json()), 502, 'mail_unavailable');

        return ['available' => true, ...$response->json(), 'timezone' => VenueClock::zone((int) $guest->organization_id)];
    }

    /** Only already-captured messages for the saved CRM contact can go into the lead assistant. */
    public function assistantHistory(Guest $guest, ?array $projectSubjects = null): array
    {
        $deadline = microtime(true) + 25;
        try {
            $page = $this->read($guest, ['action' => 'list', 'page' => 1], 7);
        } catch (HttpExceptionInterface) {
            return ['state' => 'unavailable', 'messages' => [], 'reply_to' => null];
        }
        if (isset($page['code']) || ! ($page['connected'] ?? false)) {
            return [
                'state' => match ($page['code'] ?? '') {
                    'crm_contact_review_required' => 'review_required',
                    'mail_email_required' => 'address_required',
                    default => 'not_connected',
                },
                'messages' => [],
                'reply_to' => null,
            ];
        }
        $rows = $page['messages'] ?? [];
        $total = max(count($rows), (int) ($page['total'] ?? 0));
        for ($number = 2; $number <= self::HEADER_PAGES && count($rows) < $total; $number++) {
            // Reserve most of the time for bodies, including the message being answered.
            if (microtime(true) > $deadline - 15) {
                break;
            }
            try {
                $older = $this->read($guest, ['action' => 'list', 'page' => $number], 4);
            } catch (HttpExceptionInterface) {
                break;
            }
            if (($older['code'] ?? null) === 'crm_contact_review_required') {
                return ['state' => 'review_required', 'messages' => [], 'reply_to' => null];
            }
            if (empty($older['messages'])) {
                break;
            }
            array_push($rows, ...$older['messages']);
        }
        $email = strtolower(trim((string) $guest->email));
        $rows = collect($rows)->filter(fn ($row) => is_array($row) && Str::isUuid($row['id'] ?? ''))->unique('id')->values();
        if ($projectSubjects !== null) {
            $rows = $rows->filter(fn ($row) => isset($projectSubjects[self::threadSubject($row)]))->values();
        }
        $page = LeadReplyBadges::emailPage($guest, null, ['connected' => true, 'messages' => $rows->all()]);
        $rows = collect($page['messages']);
        $teamSenders = $rows->where('reply_status', 'awaiting_customer')
            ->flatMap(fn ($row) => $this->addresses($row['participants']['from'] ?? []))->unique()->values()->all();
        // Whether our side is seen writing to this customer from outside their own mail domain.
        $domain = $this->domain($email);
        $weWriteFromElsewhere = $rows->contains(fn ($row) => ! $this->senderMatches($row, $email) && $this->addressedTo($row, $email)
            && array_filter($this->addresses($row['participants']['from'] ?? []), fn ($address) => $this->domain($address) !== $domain) !== []);
        $rows = $rows->map(fn ($row) => [...$row, 'direction' => $this->direction($row, $email, $teamSenders, $weWriteFromElsewhere)]);
        $inbound = $rows->where('direction', 'from_customer');
        $reply = CustomerCorrespondence::toAnswer($rows->all(), fn ($row) => $row['direction'] === 'from_customer');
        $thread = $reply ? $this->threadSubject($reply) : '';
        $sameThread = $thread !== '' ? $rows->filter(fn ($row) => $this->threadSubject($row) === $thread) : collect();
        // Fetch the target first even if it is buried under outgoing mail, then what we wrote in its thread: our
        // quotation is there, and in a long thread it lay beyond the few bodies that were read (a figure from
        // another thread then settled the currency). After those the newest mail, the original request and
        // earlier samples of the customer's own writing.
        $ours = $sameThread->where('direction', '!==', 'from_customer');
        $selected = collect($reply ? [$reply] : [])->concat($ours->take(self::THREAD_OURS))->concat($rows->take(4))->concat($sameThread->take(3))
            ->concat($sameThread->take(-1))->concat($inbound->take(4))->concat($rows)->unique('id')->take(self::BODY_LIMIT);
        $messages = [];
        $missing = false;
        foreach ($selected->chunk(4) as $batch) {
            $remaining = (int) floor($deadline - microtime(true));
            if ($remaining < 1) {
                $missing = true;
                break;
            }
            // The bridge rechecks the guest and message on every request.
            $responses = Http::pool(function (Pool $pool) use ($batch, $guest, $email, $remaining) {
                foreach ($batch as $row) {
                    $pool->as($row['id'])->withToken((string) config('crm_mail.token'))->acceptJson()
                        ->connectTimeout(min(5, $remaining))->timeout(min(7, $remaining))->withoutRedirecting()
                        ->post(self::ENDPOINT.$guest->id, ['action' => 'content', 'message_id' => $row['id'], 'email' => $email]);
                }
            }, 4);
            foreach ($batch as $row) {
                $response = $responses[$row['id']] ?? null;
                if ($response instanceof Response && ($response->status() === 409 || $response->json('code') === 'crm_contact_review_required')) {
                    return ['state' => 'review_required', 'messages' => [], 'reply_to' => null];
                }
                $body = $response instanceof Response && $response->successful() ? $response->json('body') : null;
                $missing = $missing || ! is_string($body) || trim($body) === '';
                $from = $this->addresses($row['participants']['from'] ?? []);
                $messages[$row['id']] = [
                    'direction' => $row['direction'],
                    'from_verified_team_sender' => count($from) === 1 && in_array($from[0], $teamSenders, true) && $this->addressedTo($row, $email),
                    // Whether the message belongs to the thread being answered (EmailPricing: what we quoted there comes first).
                    ...($thread !== '' ? ['same_thread' => $this->threadSubject($row) === $thread] : []),
                    ...isset($row['reply_status']) ? ['reply_status' => $row['reply_status']] : [],
                    'subject' => mb_substr((string) ($row['subject'] ?? ''), 0, 300),
                    'sent_at' => $row['sent_at'] ?? null,
                    'body' => is_string($body) ? mb_substr(trim($body), 0, 6000) : '',
                ];
            }
        }

        return [
            'state' => $missing ? 'partial' : ($messages ? 'captured' : 'empty'),
            'messages' => $rows->pluck('id')->filter(fn ($id) => isset($messages[$id]))->map(fn ($id) => $messages[$id])->values()->all(),
            'total' => $total,
            'reply_to' => $reply ? mb_substr((string) ($reply['subject'] ?? ''), 0, 300) : null,
        ];
    }

    public static function threadSubject(array $row): string
    {
        $subject = mb_strtolower(trim((string) ($row['subject'] ?? '')));

        return trim(preg_replace('/^(?:(?:re|fw|fwd|aw|wg|sv|tr|rv)\s*:\s*)+/u', '', $subject));
    }

    /**
     * Whose message a captured row is. The mailbox is ours: a message addressed to the customer that they did not
     * send is our side's — unless their own side wrote it. A colleague of the customer replying to all is neither
     * the customer nor us (`other`): "another supplier offered us £1,100" was kept as our quotation, and the reply
     * counted as our answer. A sender is told apart from us by a verified team sender (the sync's outbound mark)
     * and by the customer's own company domain; with neither to go on the message stays ours, as before.
     *
     * @param list<string> $team addresses the sync verified as ours
     */
    private function direction(array $row, string $email, array $team, bool $weWriteFromElsewhere): string
    {
        $from = $this->addresses($row['participants']['from'] ?? []);
        if (in_array($email, $from, true)) {
            return 'from_customer';
        }
        if (! $this->addressedTo($row, $email)) {
            return 'other';
        }
        $private = fn (string $address): ?string => in_array($this->domain($address), self::PUBLIC_DOMAINS, true) ? null : $this->domain($address);
        $teamDomains = array_filter(array_map($private, $team));
        $ours = fn (string $address): bool => in_array($address, $team, true) || in_array($private($address), $teamDomains, true);
        if (array_filter($from, $ours)) {
            return 'to_customer';
        }
        $others = array_diff([...$this->addresses($row['participants']['to'] ?? []), ...$this->addresses($row['participants']['cc'] ?? [])], [$email], $from);
        // Written to one of us as well as to the customer: somebody else's message.
        if (array_filter($others, $ours)) {
            return 'other';
        }
        $domain = $private($email);
        if ($domain === null || ! $from || array_filter($from, fn ($address) => $this->domain($address) !== $domain)) {
            return 'to_customer';
        }
        // From the customer's own company: a colleague's, when we are seen writing from another domain or the
        // message also goes outside theirs (to us). Where every sender shares their domain, so may we.
        $leavesTheirDomain = array_filter($others, fn ($address) => $this->domain($address) !== $domain) !== [];

        return $weWriteFromElsewhere || $leavesTheirDomain ? 'other' : 'to_customer';
    }

    /** Whether the row is addressed to this address, directly or in copy. */
    private function addressedTo(array $row, string $email): bool
    {
        return in_array($email, [...$this->addresses($row['participants']['to'] ?? []), ...$this->addresses($row['participants']['cc'] ?? [])], true);
    }

    private function domain(string $address): string
    {
        return (string) substr(strrchr($address, '@') ?: '', 1);
    }

    private function senderMatches(array $row, string $email): bool
    {
        return in_array($email, $this->addresses($row['participants']['from'] ?? []), true);
    }

    private function addresses(mixed $participants): array
    {
        $addresses = [];
        foreach ((array) $participants as $value) {
            if (is_string($value)) {
                $address = preg_match('/<([^<>]+)>\s*$/D', $value, $match) ? $match[1] : $value;
                $addresses[] = strtolower(trim($address));
            }
        }

        return array_values(array_unique(array_filter($addresses)));
    }
}
