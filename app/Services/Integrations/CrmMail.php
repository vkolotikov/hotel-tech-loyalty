<?php

namespace App\Services\Integrations;

use App\Models\CrmMailConnection;
use App\Models\Guest;
use App\Models\User;
use App\Services\Appointments\VenueClock;
use App\Services\Crm\AssistantEmailText;
use App\Services\Crm\CrmBrands;
use App\Services\Crm\CustomerCorrespondence;
use App\Services\Crm\LeadReplyBadges;
use App\Services\Crm\MailConnections;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

/**
 * A customer's email as the CRM reads it, from the mailbox of the brand whose record is being worked on. Which
 * mailbox that is, and how it is reached, is the brand's connection (MailConnections): every read here is
 * handed one, and with none — a brand that was never connected, a connection switched off, an organisation
 * that may not use the service — it answers as not connected. No read falls back to another brand's mailbox.
 */
class CrmMail
{
    private const HEADER_PAGES = 4;
    private const BODY_LIMIT = 16;

    /** Our own messages in the thread being answered that are read before anything else: the quotation is among them. */
    private const THREAD_OURS = 8;

    /** How many of a message's files are kept on its row, and how much of each name. */
    private const FILES = 8;
    private const FILE_NAME = 120;

    /**
     * Names a mail program attaches by itself, which are nobody's file: a signature's certificate, Outlook's
     * wrapper, the plain-text twin of a forwarded message, a business card.
     */
    private const NOT_A_FILE = '/^(?:smime\.p7[sm]|winmail\.dat|att\d{3,6}\.(?:htm|html|txt|bin)|.+\.(?:p7s|vcf|asc|sig))$/iD';

    /**
     * What a mail program writes before the subject of a reply or a forward, on a lower-cased subject: the bridge's
     * own marks (threadSubject()) and those of the other languages customers' programs speak — Dutch, Latvian,
     * Lithuanian, Polish, Finnish, Portuguese, Italian, Turkish, Swedish — with the full stop some of them add
     * ("Atb.:"), a count of the rounds ("Re[2]:", "RE (3):") and either colon.
     */
    private const REPLY_MARKS = '/^(?:(?:re|fwd?|aw|wg|sv|tr|rv|antw|atb|ats|odp|vs|res|rif|ynt|enc|vb|vl|doorst|pārs|prs)\.?(?:\s*[\[(]\d{1,3}[\])])?\s*[:：]\s*)+/u';

    /**
     * What a mail program writes at the very start of the subject when it answers by itself (an out-of-office
     * notice), on a lower-cased subject, in the languages customers' programs speak: the heading, then a colon, a
     * dash or nothing. A person's reply to such a notice begins with their program's reply mark and is theirs; a
     * responder that keeps the plain "Re:" cannot be told from a person by its subject, and is left as it was.
     */
    private const AUTOMATIC = '/^(?:automatic reply|auto[- ]?(?:reply|response)|out of (?:the )?office(?: auto[- ]?reply)?|automatische antwort'
        .'|abwesenheitsnotiz|abwesenheit|réponse automatique|absence du bureau|respuesta automática|fuera de (?:la )?oficina|risposta automatica'
        .'|fuori sede|resposta automática|automatisch antwoord|afwezigheid|autosvar|automatiskt? svar|automaattinen vastaus'
        .'|automātisk[aā] atbilde|automaatvastus|automatinis atsakymas|автоответ|автоматический ответ|odpowiedź automatyczna'
        .'|autoodpowiedź|otomatik yanıt)(?=\s*(?:[:：–—-]|$))/u';

    public function __construct(private readonly MailConnections $connections) {}

    /**
     * The mailboxes this person may read on this request, by brand: each brand's own connection, for the brands
     * they work in, held to the brand in view when one is chosen. A brand that is not here is not connected.
     *
     * @return array<int, CrmMailConnection>
     */
    public function readable(User $user): array
    {
        $organization = app()->bound('current_organization_id') ? (int) app('current_organization_id') : 0;
        $connections = $organization > 0 ? $this->connections->activeIn($organization) : collect();
        if ($connections->isEmpty()) {
            return [];
        }
        $selected = app()->bound('current_brand_id') ? app('current_brand_id') : null;
        $brands = array_column(CrmBrands::for($user)['brands'], 'id');

        return $connections->filter(fn (CrmMailConnection $row) => in_array((int) $row->brand_id, $brands, true)
            && ($selected === null || (int) $selected === (int) $row->brand_id))->all();
    }

    /** The mailbox for work on one brand's record, or null: that brand's email is not connected for this person. */
    public function connection(User $user, ?int $brandId): ?CrmMailConnection
    {
        return $brandId ? ($this->readable($user)[$brandId] ?? null) : null;
    }

    public function available(User $user, ?int $brandId): bool
    {
        return $this->connection($user, $brandId) !== null;
    }

    /**
     * The mailbox a contact's own page reads: the connected brand the contact belongs to. One who belongs to
     * several, seen with no brand chosen, is read through the brand of their newest lead.
     *
     * @param array<int, CrmMailConnection> $readable
     */
    public function forGuest(Guest $guest, array $readable): ?CrmMailConnection
    {
        $own = array_filter($readable, fn (CrmMailConnection $row) => (int) $row->organization_id === (int) $guest->organization_id
            && $this->owns($guest, (int) $row->brand_id));
        if (count($own) < 2) {
            return array_values($own)[0] ?? null;
        }
        $newest = DB::table('inquiries')->where('organization_id', $guest->organization_id)->where('guest_id', $guest->id)
            ->whereIn('brand_id', array_keys($own))->orderByDesc('id')->value('brand_id');

        return $own[(int) $newest] ?? array_values($own)[0];
    }

    /** Whether a contact is one of a brand's: a lead, a visitor, a task or an activity of theirs is the brand's. */
    public function owns(Guest $guest, int $brandId): bool
    {
        $org = (int) $guest->organization_id;
        foreach (['inquiries', 'visitors', 'tasks', 'activities'] as $table) {
            if (DB::table($table)->where('organization_id', $org)->where('brand_id', $brandId)->where('guest_id', $guest->id)->exists()) {
                return true;
            }
        }

        return false;
    }

    /** One question about a contact's mail in a brand's mailbox. With no connection the answer is "not available". */
    public function read(Guest $guest, ?CrmMailConnection $connection, array $input, int $timeout = 25): array
    {
        if (! $connection || ! $this->connections->usable($connection)) {
            return ['available' => false];
        }
        abort_unless((int) $guest->organization_id === (int) $connection->organization_id && $this->owns($guest, (int) $connection->brand_id), 404);
        $driver = $this->connections->driver($connection->driver);
        if (! $driver?->ready()) {
            return ['available' => true, 'code' => 'mail_setup_required', 'messages' => []];
        }
        $email = strtolower(trim((string) $guest->email));
        if (! filter_var($email, FILTER_VALIDATE_EMAIL)) {
            return ['available' => true, 'code' => 'mail_email_required', 'messages' => []];
        }

        return ['available' => true, ...$driver->read($connection, $guest, $email, $input, $timeout),
            'timezone' => VenueClock::zone((int) $guest->organization_id)];
    }

    /** Unsent header times from a prior assessment. Never treat a timestamp shared with a sent message as proof. */
    public function unconfirmedTimes(Guest $guest, ?CrmMailConnection $connection): array
    {
        try {
            $page = $this->read($guest, $connection, ['action' => 'list', 'page' => 1], 6);
        } catch (HttpExceptionInterface) {
            return [];
        }
        $unsent = $exchanged = [];
        foreach ($page['messages'] ?? [] as $row) {
            $at = strtotime((string) ($row['sent_at'] ?? ''));
            if ($at === false) {
                continue;
            }
            if (in_array($row['delivery_state'] ?? null, ['draft', 'queued', 'unconfirmed'], true)) {
                $unsent[$at] = true;
            } else {
                $exchanged[$at] = true;
            }
        }

        return array_diff_key($unsent, $exchanged);
    }

    /**
     * Only already-captured messages for the saved CRM contact can go into the lead assistant.
     *
     * $heldBack: the thread subjects that are another opportunity's of this contact (LeadProjectSubjects::heldBackFrom),
     * left out before any body is read; null where the contact has one opportunity.
     *
     * @param array<string, true>|null $heldBack
     */
    public function assistantHistory(Guest $guest, ?CrmMailConnection $connection, ?array $heldBack = null, ?int $learningSince = null): array
    {
        $deadline = microtime(true) + 25;
        try {
            $page = $this->read($guest, $connection, ['action' => 'list', 'page' => 1, 'correspondence_only' => true], 7);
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
                $older = $this->read($guest, $connection, ['action' => 'list', 'page' => $number, 'correspondence_only' => true], 4);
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
        if ($heldBack) {
            $rows = $rows->reject(fn ($row) => isset($heldBack[self::threadSubject($row)]))->values();
        }
        $forLearning = $learningSince !== null;
        if ($forLearning) {
            $rows = $rows->filter(fn ($row) => strtotime((string) ($row['sent_at'] ?? '')) >= $learningSince)->values();
        }
        $page = LeadReplyBadges::emailPage($guest, null, ['connected' => true, 'messages' => $rows->all()], (int) $connection?->brand_id);
        $rows = collect($page['messages'])->filter(fn ($row) => isset($row['delivery_state'])
            ? in_array($row['delivery_state'], ['received', 'sent'], true)
            : (! $forLearning && ($this->senderMatches($row, $email) || ($row['reply_status'] ?? null) === 'awaiting_customer')))->values();
        $teamSenders = $rows->where('reply_status', 'awaiting_customer')
            ->flatMap(fn ($row) => $this->addresses($row['participants']['from'] ?? []))->unique()->values()->all();
        // Whether our side is seen writing to this customer from outside their own mail domain.
        $domain = $this->domain($email);
        $weWriteFromElsewhere = $rows->contains(fn ($row) => ! $this->senderMatches($row, $email) && $this->addressedTo($row, $email)
            && array_filter($this->addresses($row['participants']['from'] ?? []), fn ($address) => $this->domain($address) !== $domain) !== []);
        $rows = $rows->map(fn ($row) => [...$row, 'direction' => $this->direction($row, $email, $teamSenders, $weWriteFromElsewhere)]);
        $inbound = $rows->where('direction', 'from_customer');
        $theirs = fn ($row) => $row['direction'] === 'from_customer';
        $reply = CustomerCorrespondence::toAnswer($rows->all(), $theirs);
        $thread = $reply ? self::conversationSubject($reply) : '';
        $sameThread = $thread !== '' ? $rows->filter(fn ($row) => self::conversationSubject($row) === $thread) : collect();
        // Fetch the target first even if it is buried under outgoing mail, then what we wrote in its thread: our
        // quotation is there, and in a long thread it lay beyond the few bodies that were read (a figure from
        // another thread then settled the currency). After those the newest mail, the original request and
        // earlier samples of the customer's own writing.
        $ours = $sameThread->where('direction', '!==', 'from_customer');
        $selected = collect($reply ? [$reply] : [])->concat($ours->take(self::THREAD_OURS))->concat($rows->take(4))->concat($sameThread->take(3))
            ->concat($sameThread->take(-1))->concat($inbound->take(4))->concat($rows)->unique('id')->take(self::BODY_LIMIT);
        if ($forLearning) {
            // Comparing replies requires a continuous window. Never skip an intervening send to read an older quotation.
            $selected = $rows->sortByDesc(fn ($row) => strtotime((string) ($row['sent_at'] ?? '')))->take(self::BODY_LIMIT);
        }
        $messages = [];
        $receipts = [];
        $missing = false;
        $driver = $connection ? $this->connections->driver($connection->driver) : null;
        foreach ($selected->chunk(4) as $batch) {
            $remaining = (int) floor($deadline - microtime(true));
            if ($remaining < 1 || ! $connection || ! $driver) {
                $missing = true;
                break;
            }
            $contents = $driver->contents($connection, $guest, $email, $batch->pluck('id')->all(), $remaining);
            foreach ($batch as $row) {
                $content = $contents[$row['id']] ?? null;
                if (($content['code'] ?? null) === 'crm_contact_review_required') {
                    return ['state' => 'review_required', 'messages' => [], 'reply_to' => null];
                }
                $body = $content['body'] ?? null;
                $missing = $missing || ! is_string($body) || trim($body) === '';
                $from = $this->addresses($row['participants']['from'] ?? []);
                // The files that came with it, as the service names them with the message's content or in the list.
                $files = self::files(is_array($content['attachments'] ?? null) ? $content['attachments'] : ($row['attachments'] ?? null));
                if (!$files && is_string($body) && AssistantEmailText::automaticReceipt($body)) {
                    $receipts[$row['id']] = true;
                }
                $automatic = isset($receipts[$row['id']]) || self::automatic($row);
                $messages[$row['id']] = [
                    'direction' => $automatic ? 'other' : $row['direction'],
                    ...($forLearning ? ['delivery_state' => $row['delivery_state']] : []),
                    'from_verified_team_sender' => count($from) === 1 && in_array($from[0], $teamSenders, true) && $this->addressedTo($row, $email),
                    ...($automatic ? ['automatic' => true] : []),
                    'subject' => mb_substr((string) ($row['subject'] ?? ''), 0, 300),
                    'sent_at' => $row['sent_at'] ?? null,
                    'body' => is_string($body) ? mb_substr(trim($body), 0, 6000) : '',
                    ...($files ? ['attachments' => $files] : []),
                ];
            }
        }

        // Some receipts reuse the customer's subject. Their body identifies them only after the headers selected
        // what to read. Re-select against the full list so the prior human exchange keeps its own quoted amounts.
        if ($receipts) {
            $rows = $rows->map(fn ($row) => isset($receipts[$row['id']]) ? [...$row, 'direction' => 'other'] : $row);
            $reply = CustomerCorrespondence::toAnswer($rows->all(), $theirs);
            $thread = $reply ? self::conversationSubject($reply) : '';
        }
        $elsewhere = array_flip(array_column(CustomerCorrespondence::answeredElsewhere($rows->all(), $theirs), 'id'));
        $ordered = [];
        foreach ($rows as $row) {
            $message = $messages[$row['id']] ?? null;
            if ($message !== null) {
                $ordered[] = [...$message,
                    ...($thread !== '' ? ['same_thread' => self::conversationSubject($row) === $thread] : []),
                    ...($reply && $row['id'] === $reply['id'] ? ['to_answer' => true] : []),
                    ...(isset($row['reply_status']) && empty($message['automatic']) && !isset($elsewhere[$row['id']]) ? ['reply_status' => $row['reply_status']] : []),
                ];
            }
        }

        return [
            'state' => $missing ? 'partial' : ($messages ? 'captured' : 'empty'),
            'messages' => $ordered,
            'total' => $total,
            'reply_to' => $reply ? mb_substr((string) ($reply['subject'] ?? ''), 0, 300) : null,
        ];
    }

    /**
     * The thread a message belongs to as the mail bridge keys it (its `subject_key` is this reading, mark for
     * mark). What a lead has on record, the sync's reply marks and the badges are compared by that key, so this
     * list changes only together with the bridge's. What the assistant takes for one exchange is
     * conversationSubject().
     */
    public static function threadSubject(array $row): string
    {
        $subject = mb_strtolower(trim((string) ($row['subject'] ?? '')));

        return trim(preg_replace('/^(?:(?:re|fw|fwd|aw|wg|sv|tr|rv)\s*:\s*)+/u', '', $subject));
    }

    /**
     * The exchange a message belongs to as a reader takes it: its subject without the reply and forward marks mail
     * programs write before one, in the languages customers write in. A Latvian Outlook answers our "Parker" with
     * "Atb.: Parker", and some programs count the rounds ("Re[2]:"): read by the bridge's key those were two
     * threads, so what we had quoted there was "another thread" and the customer's own reply took up nothing of
     * ours. Wider than threadSubject() and never narrower: what that key keeps together stays together here.
     * For what the assistant decides (whether we answered, which thread is being answered, what the customer
     * quoted from us), never for whose thread a message is.
     */
    public static function conversationSubject(array $row): string
    {
        $subject = mb_strtolower(trim((string) ($row['subject'] ?? '')));

        return trim(preg_replace(self::REPLY_MARKS, '', $subject));
    }

    /**
     * Whether a mail program sent the message by itself: an out-of-office notice, told by its subject. Nobody
     * wrote it, so it is neither the customer's message nor ours (direction()): it asks for no answer and is none.
     * The sync and the badges know nothing of this: they still show its thread waiting for a reply.
     */
    public static function automatic(array $row): bool
    {
        return preg_match(self::AUTOMATIC, mb_strtolower(trim((string) ($row['subject'] ?? '')))) === 1;
    }

    /**
     * A message's files as the mail service names them: what was attached, not a picture set into the body or the
     * signature (`inline`) and not what a mail program adds by itself (NOT_A_FILE). Their names are the sender's
     * own words, so they are cut and cleaned; nothing of a file's content is read here or anywhere in the CRM.
     *
     * @return list<array{id: string, name: string, mime: string, size: int|null}>
     */
    public static function files(mixed $attachments): array
    {
        $files = [];
        foreach (is_array($attachments) ? $attachments : [] as $file) {
            $name = is_array($file) && is_string($file['name'] ?? null)
                ? trim((string) preg_replace('/[\p{C}\s]+/u', ' ', $file['name'])) : '';
            if ($name === '' || filter_var($file['inline'] ?? false, FILTER_VALIDATE_BOOL) || preg_match(self::NOT_A_FILE, $name)) {
                continue;
            }
            [$id, $mime, $size] = [$file['id'] ?? null, $file['mime'] ?? null, $file['size'] ?? null];
            $files[] = [
                'id' => is_scalar($id) && preg_match('/^[A-Za-z0-9._:@-]{1,120}$/D', (string) $id) ? (string) $id : '',
                'name' => mb_substr($name, 0, self::FILE_NAME),
                'mime' => is_string($mime) && preg_match('#^[a-z0-9.+-]{1,60}/[a-z0-9.+-]{1,60}$#D', strtolower(trim($mime))) ? strtolower(trim($mime)) : '',
                'size' => is_int($size) && $size >= 0 ? $size : null,
            ];
            if (count($files) === self::FILES) {
                break;
            }
        }

        return $files;
    }

    /**
     * The names of the files the customer sent that we have not answered for: with their emails since our last
     * one, and with the message being answered. For the draft's "Sources used"; the files themselves are not read.
     *
     * @param array<array-key, array<string, mixed>> $messages the captured emails (assistantHistory's rows)
     * @return list<string>
     */
    public static function unansweredFiles(array $messages): array
    {
        $time = fn (array $row): int => strtotime((string) ($row['sent_at'] ?? '')) ?: 0;
        $names = fn (array $row): array => array_column($row['attachments'] ?? [], 'name');
        $rows = array_values($messages);
        // Oldest first; rows without a date keep the service's order, which is newest first.
        uksort($rows, fn ($a, $b) => [$time($rows[$a]), $b] <=> [$time($rows[$b]), $a]);
        $waiting = [];
        foreach ($rows as $row) {
            if (($row['direction'] ?? '') === 'to_customer') {
                $waiting = [];
            } elseif (($row['direction'] ?? '') === 'from_customer') {
                array_push($waiting, ...$names($row));
            }
        }
        $target = CustomerCorrespondence::toAnswer($messages, fn ($row) => ($row['direction'] ?? '') === 'from_customer');

        return array_slice(array_values(array_unique([...($target ? $names($target) : []), ...$waiting])), 0, self::FILES);
    }

    /**
     * Whose message a captured row is. The mailbox is ours: a message addressed to the customer that they did not
     * send is our side's — unless their own side wrote it. A colleague of the customer replying to all is neither
     * the customer nor us (`other`): "another supplier offered us £1,100" was kept as our quotation, and the reply
     * counted as our answer. A sender is told apart from us by a verified team sender (the sync's outbound mark)
     * and by the customer's own company domain; with neither to go on the message stays ours, as before.
     * An out-of-office notice is nobody's, whichever mailbox sent it (automatic()): counted as the customer's it
     * was "the message to answer", and the dates said they had been waiting for us since it came.
     *
     * @param list<string> $team addresses the sync verified as ours
     */
    private function direction(array $row, string $email, array $team, bool $weWriteFromElsewhere): string
    {
        if (self::automatic($row)) {
            return 'other';
        }
        $from = $this->addresses($row['participants']['from'] ?? []);
        if (in_array($email, $from, true)) {
            return 'from_customer';
        }
        if (($row['delivery_state'] ?? null) === 'received' || ! $this->addressedTo($row, $email)) {
            return 'other';
        }
        $private = fn (string $address): ?string => \App\Services\Crm\CustomerIdentity::personalHost($this->domain($address)) ? null : $this->domain($address);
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
