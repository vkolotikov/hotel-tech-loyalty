<?php

namespace App\Services\Crm;

use App\Models\Guest;
use App\Services\Integrations\CrmMail;
use App\Support\TextRoom;

/** Only the lifetime of a scan. The model sees our own excerpts. Replies are counted here, never by the model. */
final class EmailLearningSample
{
    public const DAYS = 180;
    public const WINDOW = 7;
    public const CONTACTS = 24;
    private const PER_CONTACT = 3;

    private array $examples = [];
    private array $contacts = [];
    private array $identities = [];
    private int $skipped = 0;

    public function add(Guest $guest, array $history, int $now): void
    {
        if ($history['state'] !== 'captured') {
            if ($history['state'] !== 'empty') {
                $this->skipped++;
            }

            return;
        }

        $eligible = [];
        $window = self::WINDOW * 86400;
        foreach ($this->threads($history['messages'], $now) as $thread) {
            usort($thread, fn ($a, $b) => $a['at'] <=> $b['at']);
            foreach ($thread as $i => $message) {
                $at = $message['at'];
                $before = $thread[$i - 1] ?? null;
                $next = $thread[$i + 1] ?? null;
                if (! $message['sent'] || $at < $now - self::DAYS * 86400 || $at > $now - $window
                    || $at === ($before['at'] ?? null) || $at === ($next['at'] ?? null)) {
                    continue;
                }
                $body = $this->excerpt($guest, $message['body']);
                if (mb_strlen($body) < 30) {
                    continue;
                }
                // A reply belongs to only the most recent send in this thread. A later nudge starts its own window.
                $eligible[] = ['at' => $at, 'excerpt' => $body,
                    'after_our_message' => ($before['sent'] ?? false) && $at - $before['at'] < CustomerCorrespondence::LEFT_BEHIND_DAYS * 86400,
                    'replied' => $next && ! $next['sent'] && $next['at'] <= $at + $window,
                    'questions' => preg_match_all('/[?？]/u', $message['body']) ?: 0,
                    'words' => preg_match_all('/\S+/u', $message['body']) ?: 0];
            }
        }

        usort($eligible, fn ($a, $b) => $b['at'] <=> $a['at']);
        foreach (array_slice($eligible, 0, self::PER_CONTACT) as $row) {
            unset($row['at']);
            $id = count($this->examples) + 1;
            $this->examples[$id] = ['id' => $id] + $row;
            $this->contacts[$id] = LeadCorrespondenceSync::emailIdentity($guest);
        }
    }

    /** @return array<array-key, list<array{at: int, sent: bool, body: string}>> */
    private function threads(array $messages, int $now): array
    {
        $threads = [];
        foreach (AssistantEmailText::messages($messages) as $row) {
            $thread = CrmMail::conversationSubject($row);
            $at = strtotime((string) $row['sent_at']);
            if ($thread === '' || ! $at || $at > $now || ! empty($row['automatic'])) {
                continue;
            }
            $sent = $row['direction'] === 'to_customer' && $row['delivery_state'] === 'sent';
            $received = $row['direction'] === 'from_customer' && $row['delivery_state'] === 'received';
            if ($sent || $received) {
                $threads[$thread][] = ['at' => $at, 'sent' => $sent, 'body' => $row['body']];
            }
        }

        return $threads;
    }

    private function excerpt(Guest $guest, string $text): string
    {
        // Drop likely forwarded material, quoted names, signatures, links, numbers and identifiable contact fields.
        $text = preg_split('/^(?:[-_]{2,}|(?:from|sent|to|cc|subject|von|от|отправлено|тема|de|para|no|kam)\h*:)/imu', $text, 2)[0];
        $text = preg_replace('~(?:https?://|www\.)\S+|\S*@\S+|(?:[\pL\d-]+\.)+[\pL]{2,}(?:/\S*)?~iu', '[link]', strip_tags($text));
        $text = preg_replace('/(?:[+£€$¥₽]?\d[\d\s().,\/-]*\d|\d+)%?/u', '[number]', $text);
        $text = preg_replace('/^((?:hi|dear|hello|hey|bonjour|hallo|hola|здравствуйте|labdien)\h+)[^\n,!:]{1,60}([,!:\n]|$)/iu', '$1[name]$2', $text);
        $names = implode(' ', [$guest->full_name, $guest->first_name, $guest->last_name, $guest->company]);
        foreach (preg_split('/[^\pL]+/u', $names, -1, PREG_SPLIT_NO_EMPTY) as $name) {
            if (mb_strlen($name) >= 2) {
                $this->identities[mb_strtolower($name)] = true;
                $text = preg_replace('/\b'.preg_quote($name, '/').'\b/iu', '[name]', $text);
            }
        }

        return TextRoom::fit(trim($text), 800);
    }

    public function examples(): array
    {
        // A number local to this sample lets the model cite distinct contacts without seeing any stable identifier.
        $groups = array_flip(array_values(array_unique($this->contacts)));

        return array_values(array_map(fn ($example) => $example + [
            'contact_group' => 1 + $groups[$this->contacts[$example['id']]],
        ], $this->examples));
    }

    /** Only aggregate counts can be kept with a suggestion. The example numbers never identify a contact. */
    public function evidence(array $ids): ?array
    {
        $picked = [];
        foreach ($ids as $id) {
            if (! is_int($id) || ! isset($this->examples[$id])) {
                return null;
            }
            $picked[$id] = $this->examples[$id];
        }
        if (count(array_unique(array_intersect_key($this->contacts, $picked))) < 2) {
            return null;
        }

        return self::counts($picked);
    }

    public function safe(string $text): bool
    {
        if (EmailLessons::refusal($text) || preg_match('/[\d@<>{}\[\]]|(?:[\pL-]+\.)+\pL{2,}\b/iu', $text)
            || $text !== AssistantEmailText::redact($text)) {
            return false;
        }
        $words = preg_split('/[^\pL]+/u', mb_strtolower($text), -1, PREG_SPLIT_NO_EMPTY);

        return ! array_intersect_key($this->identities, array_flip($words))
            && ! array_any($this->examples, fn ($example) => mb_stripos(preg_replace('/\s+/u', ' ', $example['excerpt']), $text) !== false);
    }

    public function summary(): array
    {
        return [
            'contacts' => count(array_unique($this->contacts)), 'skipped' => $this->skipped,
            'total' => self::counts($this->examples),
            'groups' => [
                'short' => self::counts(array_filter($this->examples, fn ($e) => $e['words'] <= 100)),
                'long' => self::counts(array_filter($this->examples, fn ($e) => $e['words'] > 100)),
                'one_question' => self::counts(array_filter($this->examples, fn ($e) => $e['questions'] === 1)),
                'other' => self::counts(array_filter($this->examples, fn ($e) => $e['questions'] !== 1)),
                'repeat' => self::counts(array_filter($this->examples, fn ($e) => $e['after_our_message'])),
                'first' => self::counts(array_filter($this->examples, fn ($e) => ! $e['after_our_message'])),
            ],
        ];
    }

    private static function counts(array $items): array
    {
        $replied = count(array_filter($items, fn ($item) => $item['replied']));

        return ['sent' => count($items), 'replied' => $replied, 'rate' => $items ? (int) round($replied * 100 / count($items)) : null];
    }
}
