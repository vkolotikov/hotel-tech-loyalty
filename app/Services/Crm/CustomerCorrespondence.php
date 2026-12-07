<?php

namespace App\Services\Crm;

use App\Services\Integrations\CrmMail;

/** Keep the request being answered distinct from examples of the customer's own words. */
final class CustomerCorrespondence
{
    /**
     * A silence of the customer's, in days, after which what they wrote before it is an exchange they left behind
     * (toAnswer()). In the mailboxes of the final check a file or a second question in another email came within
     * twelve days of the first; a customer who came back with something new did so after two months and more.
     */
    public const LEFT_BEHIND_DAYS = 30;

    public static function forDraft(array $emails, array $whatsapp, array $chat, array $activities, array $previous = []): array
    {
        $incoming = collect($emails)->where('direction', 'from_customer')->values();
        $samples = [];
        $seen = [];
        $candidates = [];
        foreach ([
            'email' => $incoming,
            'whatsapp' => collect($whatsapp)->reverse()->where('direction', 'inbound'),
            'chat' => collect($chat)->reverse()->where('sender', 'visitor'),
        ] as $channel => $rows) {
            $count = 0;
            foreach ($rows as $row) {
                $body = trim($row['body']);
                if ($body === '') {
                    continue;
                }
                $message = ['channel' => $channel, 'at' => $row['sent_at'] ?? $row['at'] ?? null, 'body' => $body];
                $candidates[$channel] ??= $message;
                $excerpt = mb_substr($body, 0, 650);
                if (! isset($seen[$excerpt])) {
                    $samples[] = ['channel' => $channel, 'words' => $excerpt];
                    $seen[$excerpt] = true;
                    if (++$count === 3) {
                        break;
                    }
                }
            }
        }

        // An explicitly logged inbound message can update a captured email on this opportunity.
        $logged = collect($activities)->concat(collect($previous)->where('scope', 'contact'))
            ->filter(fn ($row) => $row['direction'] === 'inbound' && in_array($row['kind'], ['email', 'chat', 'call', 'meeting'], true)
                && ($row['body'] !== '' || $row['subject'] !== ''))
            ->reverse()->sortByDesc(fn ($row) => strtotime((string) $row['at']) ?: 0)->first();
        if ($logged) {
            $candidates['activity'] = ['channel' => 'activity', 'at' => $logged['at'], 'subject' => $logged['subject'], 'body' => $logged['body']];
        }
        $newest = collect($candidates)->sortByDesc(fn ($row) => strtotime((string) $row['at']) ?: 0)->first();
        if ($latest = self::toAnswer($emails, fn ($row) => ($row['direction'] ?? '') === 'from_customer')) {
            $target = ['channel' => 'email', 'at' => $latest['sent_at'], 'subject' => $latest['subject'],
                'body' => $latest['body']];
        } else {
            $target = $newest;
        }

        $update = $newest && $target && $newest['channel'] !== $target['channel']
            && strtotime((string) $newest['at']) > strtotime((string) $target['at']) ? $newest : null;

        return ['reply_target' => $target, 'latest_customer_update' => $update, 'customer_writing_samples' => $samples];
    }

    /**
     * The customer's email to answer: their latest one we have not answered, else their latest. The mailbox
     * sync marks the last message of each thread, but it runs behind the mailbox, so a new message is not passed
     * over for an older marked one: the captured rows themselves say which came last and whether we answered.
     * Only a message of ours answers: a row that names its direction and is not `to_customer` (a colleague of the
     * customer replying to all, a forward) leaves their message unanswered, however late it came.
     *
     * An answer stands in the message's own thread, with one exception read from the dates: a new email of ours
     * the customer then wrote back in (answeredElsewhere()). A thread is an exchange as a reader takes it
     * (CrmMail::conversationSubject()), so a reply headed "Atb.:" belongs with what it replies to.
     *
     * It is looked for in the customer's current exchange only. Going back from their newest message, the search
     * ends at their first silence of LEFT_BEHIND_DAYS or more: by then everything they have written since has our
     * answer, and what lies before the silence is an exchange they left behind and came back from. A message nobody
     * answered twenty months ago was "the one to answer" beside a new order answered message for message (the final
     * check's round six). A message with nothing of theirs after it is never left behind, however old it is.
     *
     * A row the mailbox reading marked `to_answer` is the one. It was chosen from every message the mailbox
     * listed; the few whose bodies were read afterwards say less, and an answer left unread among them would make
     * its question look unanswered.
     *
     * @param array<array-key, array<string, mixed>> $rows captured emails, newest first where they carry no date
     */
    public static function toAnswer(array $rows, callable $fromCustomer): ?array
    {
        $rows = array_values($rows);
        foreach ($rows as $row) {
            if (($row['to_answer'] ?? false) === true && $fromCustomer($row)) {
                return $row;
            }
        }
        $time = fn (array $row): int => strtotime((string) ($row['sent_at'] ?? '')) ?: 0;
        $theirs = array_filter($rows, $fromCustomer);
        uksort($theirs, fn ($a, $b) => [$time($rows[$b]), $a] <=> [$time($rows[$a]), $b]);
        $elsewhere = self::answeredElsewhere($rows, $fromCustomer);
        $next = 0;
        foreach ($theirs as $index => $row) {
            // Everything of theirs after this one has our answer. A silence this long between the two: this one and
            // all before it are an exchange they left behind.
            $asked = $time($row);
            if ($next && $asked && $next - $asked >= self::LEFT_BEHIND_DAYS * 86400) {
                break;
            }
            $next = $asked ?: $next;
            // Before the sync's mark: in its own thread such a message waits for a reply for good.
            if (isset($elsewhere[$index])) {
                continue;
            }
            if (($row['reply_status'] ?? '') === 'needs_reply') {
                return $row;
            }
            $thread = CrmMail::conversationSubject($row);
            $answered = false;
            foreach ($rows as $other => $candidate) {
                if ($fromCustomer($candidate) || ($candidate['direction'] ?? 'to_customer') !== 'to_customer'
                    || $thread === '' || CrmMail::conversationSubject($candidate) !== $thread) {
                    continue;
                }
                [$ours, $asked] = [$time($candidate), $time($row)];
                if ($ours && $asked ? $ours > $asked : $other < $index) {
                    $answered = true;
                    break;
                }
            }
            if (! $answered) {
                return $row;
            }
        }

        return $theirs ? reset($theirs) : null;
    }

    /**
     * The customer's messages whose answer is a new email of ours that they then wrote back in, by their place in
     * the rows. The team often answers a first enquiry by writing a new email ("metal cards") instead of replying
     * to it, and the customer carries on there: their earlier message then waits for a reply in its own thread for
     * good, and was taken for the one to answer eighteen messages and nearly three weeks later (the final check's
     * second holdout). Read from the dates alone, and narrowly. The thread's first message is ours, later than theirs and
     * heads no reply (a "Re:" on the first row captured means the thread began somewhere we cannot see), and the
     * customer has written in it since: that they took it up is what makes it the conversation. A reminder nobody
     * answered begins nothing. A thread the customer began is theirs, and our answer there says nothing about what
     * they asked in another: that question is still the one to answer.
     *
     * @param array<array-key, array<string, mixed>> $rows captured emails
     * @return array<int, array<string, mixed>> the passed-over rows, keyed as array_values($rows) keys them
     */
    public static function answeredElsewhere(array $rows, callable $fromCustomer): array
    {
        $rows = array_values($rows);
        $time = fn (array $row): int => strtotime((string) ($row['sent_at'] ?? '')) ?: 0;
        $threads = [];
        foreach ($rows as $row) {
            if (($thread = CrmMail::conversationSubject($row)) !== '') {
                $threads[$thread][] = $row;
            }
        }
        // The threads we began and they took up: subject => when we began it.
        $begun = [];
        foreach ($threads as $thread => $messages) {
            usort($messages, fn (array $a, array $b) => $time($a) <=> $time($b));
            [$first, $at] = [$messages[0], $time($messages[0])];
            // Undated, or two messages at the same moment: which came first is not known.
            if ($at === 0 || $at === $time($messages[1] ?? [])) {
                continue;
            }
            $ours = ! $fromCustomer($first) && ($first['direction'] ?? 'to_customer') === 'to_customer';
            $fresh = CrmMail::conversationSubject($first) === mb_strtolower(trim((string) ($first['subject'] ?? '')));
            if ($ours && $fresh && array_any($messages, fn (array $message) => $fromCustomer($message) && $time($message) > $at)) {
                $begun[$thread] = $at;
            }
        }
        if (! $begun) {
            return [];
        }

        return array_filter($rows, function (array $row) use ($begun, $fromCustomer, $time) {
            $asked = $time($row);
            $own = CrmMail::conversationSubject($row);

            return $asked > 0 && $fromCustomer($row) && array_any($begun, fn ($at, $thread) => (string) $thread !== $own && $at > $asked);
        });
    }

    /** Dates actually supplied to this draft, by channel. Separate clocks keep a later email from hiding a new chat. */
    public static function times(array $emails, array $whatsapp, array $chat, array $activities, array $previous = []): array
    {
        $logged = collect($activities)->concat(collect($previous)->where('scope', 'contact'))
            ->whereIn('direction', ['inbound', 'outbound'])->whereIn('kind', ['email', 'chat', 'call', 'meeting']);
        return array_filter([
            'email' => self::latestTime(array_column($emails, 'sent_at')),
            'whatsapp' => self::latestTime(array_column($whatsapp, 'sent_at')),
            'chat' => self::latestTime(array_column($chat, 'at')),
            'activity' => self::latestTime($logged->pluck('at')->all()),
        ]);
    }

    private static function latestTime(array $dates): int
    {
        return max([0, ...array_map(fn ($date) => strtotime((string) $date) ?: 0, $dates)]);
    }
}
