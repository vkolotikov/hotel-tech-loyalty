<?php

namespace App\Services\Crm;

use App\Services\Integrations\CrmMail;
use Illuminate\Support\Arr;

/**
 * What the email writer is handed. The facts are the assistant's own context; here they are laid out for
 * writing: one conversation in time order with who owes the next message, the company's style apart from
 * its facts, and nothing that only invites a general answer. The server's own checks keep reading the
 * context as it was collected (EmailPriceCheck, LeadQuote), and the keys they read stay where they are.
 */
final class EmailDraftBrief
{
    /** Profile fields that say how to write, not what is true about the business. */
    private const STYLE = ['email_instructions' => 'email_instructions', 'voice' => 'brand_voice',
        'guidelines' => 'sales_and_claims_guidance', 'next_step' => 'preferred_next_step', 'goal' => 'conversation_goal'];

    /** The website chat's sales approach in words (ChatbotBehaviorConfig.sales_style). */
    private const APPROACH = [
        'consultative' => 'Ask one clarifying question before recommending, when the need is unclear.',
        'aggressive' => 'Suggest a relevant offer or upgrade without being asked, where it fits what they need.',
        'passive' => 'Suggest a product or service only when they ask.',
        'educational' => 'Inform, and let them decide without pressure.',
    ];

    /**
     * Our last message has to be this old before the customer's silence is a reason to write again. The default:
     * a brand's own number of days is its email setting `follow_up_after_days` (EmailSettings), handed to state().
     */
    public const FOLLOW_UP_AFTER_DAYS = 3;

    /** The lead's own money fields: never a quotation, and read by the writer only through pricing. */
    private const MONEY = ['currency', 'recorded_rate', 'recorded_currency', 'internal_estimated_deal_value'];

    /** Replaced by the timeline, or of no use to a person writing an email. */
    private const DROPPED = ['recent_matched_emails', 'recent_activities', 'recent_chat_messages', 'recent_whatsapp_messages',
        'inbound_email_subject', 'verified_latest', 'email_capture_state', 'whatsapp_capture_state'];

    public static function from(array $input, ?int $now = null, string $mode = ''): array
    {
        $now ??= now()->getTimestamp();
        $conversation = $input['conversation'] ?? [];
        $timeline = self::timeline($conversation);
        $business = $input['our_business'] ?? [];
        $evidence = $input['project_evidence'] ?? [];
        $style = [];
        foreach (self::STYLE as $field => $name) {
            if (filled($business[$field] ?? null)) {
                $style[$name] = $business[$field];
            }
        }
        // The company's switches for its emails as sentences, ranked after its own instructions and before the lessons
        // (EmailSettings::words). A brand that set none gets no key at all: its writer is handed what it was before.
        $settings = (array) ($input['email_settings'] ?? []);
        if ($switches = EmailSettings::words($settings, $mode)) {
            $style['email_settings'] = $switches;
        }
        if (! empty($input['email_lessons'])) {
            $style['lessons_from_corrections'] = array_values($input['email_lessons']);
        }
        $chat = array_filter(Arr::only($input['chatbot_guidance'] ?? [], ['tone', 'core_rules', 'custom_instructions']), 'filled');
        // The chat's sales approach is handed over as what it means: the stored word for "Proactive" is "aggressive".
        if ($approach = self::APPROACH[$input['chatbot_guidance']['sales_style'] ?? ''] ?? null) {
            $chat['sales_approach'] = $approach;
        }
        if ($chat) {
            $style['website_chat_assistant_setup'] = $chat;
        }
        if (! empty($evidence['approved_writing_examples_this_lead'])) {
            $style['reviewed_examples'] = $evidence['approved_writing_examples_this_lead'];
        }
        unset($evidence['approved_writing_examples_this_lead']);
        $facts = array_diff_key($business, self::STYLE);
        $unreviewed = array_values(array_intersect($input['content_planner_fields'] ?? [], array_keys($facts)));

        // Money has one place, pricing. A value recorded on the lead is the team's bookkeeping and goes there
        // marked as such; the lead itself names no currency, least of all the organisation's default.
        $lead = self::present(array_diff_key($input['lead'] ?? [], array_flip(self::MONEY)));
        if (isset($lead['requests'])) {
            // What the customer first asked for, as recorded when the lead was made: the reply target is what they ask now.
            $lead = ['original_enquiry' => $lead['requests'], ...array_diff_key($lead, ['requests' => true])];
        }
        $target = $conversation['reply_target'] ?? null;
        $brief = [
            'our_business' => $facts,
            'our_business_fields_not_reviewed_in_crm' => $unreviewed,
            'brand_knowledge' => $input['brand_knowledge'] ?? [],
            'project_evidence' => $evidence,
            // The writer is told what was settled and why, never the candidates that lost: the organisation's own
            // currency named anywhere in what it reads is how a UK enquiry came to be quoted in it.
            'pricing' => Arr::only($input['pricing'] ?? [], ['currency', 'currency_basis', 'no_price_for_this_market', 'record_differs', 'manager_offer', 'quoted_by_us', 'crm_record_not_a_quotation']),
            'lead' => $lead,
            'contact' => self::present($input['contact'] ?? []),
            'customer_account' => self::present($input['customer_account'] ?? []),
            'reviewed_customer_business' => $input['reviewed_customer_business'] ?? [],
            'unreviewed_discovery' => $input['unreviewed_discovery'] ?? [],
            'reviewed_strategies' => $input['reviewed_strategies'] ?? [],
            'writing_style' => $style,
            'conversation' => [
                // Named for what they are: "email: not_connected" was read as "we have no address for this customer".
                'captured' => array_filter(['our_mailbox_history' => $conversation['email_capture_state'] ?? null,
                    'whatsapp_history' => $conversation['whatsapp_capture_state'] ?? null]),
                ...array_diff_key($conversation, array_flip([...self::DROPPED, 'reply_target', 'latest_customer_update'])),
                'timeline' => $timeline,
                'state' => self::state($timeline, $conversation['verified_latest'] ?? [], $input['lead']['received_at'] ?? null, $now, $target,
                    (int) ($settings['follow_up_after_days'] ?? self::FOLLOW_UP_AFTER_DAYS), self::recordedFrom($input['lead']['source'] ?? null)),
                'latest_customer_update' => $conversation['latest_customer_update'] ?? null,
                'reply_target' => $target,
            ],
        ];
        if ($mode === 'follow_up' && isset($brief['conversation']['state']['follow_up'])
            && ($exchange = self::followUpExchange($timeline, $conversation['verified_latest'] ?? []))) {
            $brief['conversation']['follow_up_exchange'] = $exchange;
        }
        if (self::unseenAttachment($timeline, $target)) {
            $brief['conversation']['state']['unseen_attachment'] = true;
        }
        foreach (['our_business_fields_not_reviewed_in_crm', 'pricing', 'customer_account', 'reviewed_customer_business', 'unreviewed_discovery', 'reviewed_strategies'] as $key) {
            if ($brief[$key] === []) {
                unset($brief[$key]);
            }
        }
        if ($brief['conversation']['captured'] === []) {
            unset($brief['conversation']['captured']);
        }
        $used = ['our_business', 'content_planner_fields', 'reviewed_profile_evidence', 'customer_sources', 'chatbot_guidance', 'email_lessons', 'email_settings',
            'brand_knowledge', 'project_evidence', 'pricing', 'lead', 'contact', 'customer_account', 'reviewed_customer_business',
            'unreviewed_discovery', 'reviewed_strategies', 'conversation'];

        // The request itself comes last: the language, what staff asked for and what is being revised.
        return [...$brief, ...array_diff_key($input, array_flip($used))];
    }

    /**
     * Whether the customer sent a file we have not answered for: the message to answer came with one or says so,
     * or an email of theirs since our last message did. Where the mail service names a message's files that is a
     * fact; where it names none, their own words are read (EmailAttachmentHints). The file itself is not among
     * what the writer is handed.
     */
    public static function unseenAttachment(array $timeline, ?array $target): bool
    {
        if ($target && EmailAttachmentHints::mentioned((string) ($target['subject'] ?? ''), (string) ($target['body'] ?? ''))) {
            return true;
        }
        $said = false;
        foreach ($timeline as $row) {
            if ($row['from'] === 'us') {
                $said = false;
            } elseif ($row['from'] === 'customer' && ! empty($row['says_a_file_came_with_it'])) {
                // The message being answered keeps its file whatever we wrote since, in another thread.
                if ($target && ($target['channel'] ?? '') === 'email' && ($row['channel'] ?? '') === 'email' && ! empty($row['attachments'])
                    && ($row['at'] ?? null) === ($target['at'] ?? null) && ($row['subject'] ?? '') === ($target['subject'] ?? '')) {
                    return true;
                }
                $said = true;
            }
        }

        return $said;
    }

    /** The exchange a reminder continues. Keep our actual offer when our latest message was already a short nudge. */
    private static function followUpExchange(array $timeline, array $verified): array
    {
        $messages = array_filter($timeline, fn ($row) => in_array($row['from'], ['us', 'customer'], true)
            && empty($row['automatic_reply']) && !empty($row['body']));
        $last = end($messages);
        if (!$last || $last['from'] !== 'us' || empty($last['at'])) {
            return [];
        }
        // The sync can see a newer message whose body was not read. An older one cannot stand in for it.
        foreach ($verified as $row) {
            if (strtotime((string) ($row['at'] ?? '')) > strtotime($last['at'])) {
                return [];
            }
        }
        $email = in_array($last['channel'], ['email', 'crm_email'], true);
        $subject = $email ? CrmMail::conversationSubject($last) : '';
        $buyer = $answer = null;
        foreach ($messages as $row) {
            if ($email ? (!in_array($row['channel'], ['email', 'crm_email'], true) || $subject === '' || CrmMail::conversationSubject($row) !== $subject)
                : $row['channel'] !== $last['channel']) {
                continue;
            }
            if ($row['from'] === 'customer') {
                $buyer = $row;
                $answer = null;
            } elseif ($answer === null) {
                $answer = $row;
            }
        }
        $exchange = array_filter(['customer_said' => $buyer, 'our_first_answer' => $answer !== $last ? $answer : null, 'our_last_message' => $last]);

        return array_map(fn ($row) => Arr::only($row, ['at', 'channel', 'subject']) + ['body' => mb_substr($row['body'], 0, 1800)], $exchange);
    }

    /** Every captured message of every channel as one conversation, oldest first. */
    public static function timeline(array $conversation): array
    {
        $rows = [];
        foreach ($conversation['recent_matched_emails'] ?? [] as $row) {
            // The files the mail service names for the message, by name only: no file's content is read.
            $files = array_values(array_filter(array_column(is_array($row['attachments'] ?? null) ? $row['attachments'] : [], 'name'), 'is_string'));
            $rows[] = ['at' => $row['sent_at'] ?? null, 'channel' => 'email',
                'from' => match ($row['direction'] ?? '') { 'from_customer' => 'customer', 'to_customer' => 'us', default => 'unknown' },
                'subject' => $row['subject'] ?? '', 'body' => $row['body'] ?? '',
                'customer_quoted_our_words' => $row['customer_quoted_team_text'] ?? '',
                'quoted_earlier_message' => $row['quoted_context'] ?? '',
                'awaiting_our_reply' => ($row['reply_status'] ?? '') === 'needs_reply',
                // An out-of-office notice (CrmMail::automatic): nobody's message, so "from" is unknown and state() leaves it out.
                'automatic_reply' => ($row['automatic'] ?? false) === true,
                'attachments' => $files ?: null,
                // A customer's message came with a file when the mail service names one; a service that names none
                // hands over the message's words alone, and then their words say a file came.
                'says_a_file_came_with_it' => ($row['direction'] ?? '') === 'from_customer'
                    && ($files || EmailAttachmentHints::mentioned((string) ($row['subject'] ?? ''), (string) ($row['body'] ?? '')))];
        }
        foreach ($conversation['recent_whatsapp_messages'] ?? [] as $row) {
            $rows[] = ['at' => $row['sent_at'] ?? null, 'channel' => 'whatsapp',
                'from' => ($row['direction'] ?? '') === 'inbound' ? 'customer' : 'us', 'body' => $row['body'] ?? ''];
        }
        foreach ($conversation['recent_chat_messages'] ?? [] as $row) {
            $rows[] = ['at' => $row['at'] ?? null, 'channel' => 'website_chat',
                'from' => match ($row['sender'] ?? '') { 'visitor' => 'customer', 'agent' => 'us', default => 'our_chat_assistant' },
                'body' => $row['body'] ?? ''];
        }
        foreach ($conversation['recent_activities'] ?? [] as $row) {
            // A note, and a call or meeting nobody gave a direction, is the team's own record of events.
            $from = match (true) {
                ($row['kind'] ?? '') === 'note' => 'internal',
                ($row['direction'] ?? '') === 'inbound' => 'customer',
                ($row['direction'] ?? '') === 'outbound' => 'us',
                default => 'internal',
            };
            $rows[] = ['at' => $row['at'] ?? null, 'channel' => 'crm_'.($row['kind'] ?? 'note'), 'from' => $from,
                'recorded_by_staff' => true, 'subject' => $row['subject'] ?? '', 'body' => $row['body'] ?? ''];
        }
        foreach ($rows as $index => $row) {
            $rows[$index] = ['order' => [strtotime((string) $row['at']) ?: 0, $index]] + array_filter($row, fn ($value) => $value !== '' && $value !== false && $value !== null);
        }
        usort($rows, fn ($a, $b) => $a['order'] <=> $b['order']);

        return array_map(fn ($row) => Arr::except($row, 'order'), $rows);
    }

    /**
     * The channel a lead was written up from, where its source says so. Such a record is made when somebody got to
     * it, which may be after we answered: its time is no message of the customer's. A form, the website chat and an
     * intake are the customer's own act (their sources say so), and a call or a visit leaves nothing captured to
     * compare with, so for all of those the answer is null and the record's time stands for their enquiry.
     */
    public static function recordedFrom(mixed $source): ?string
    {
        $source = is_string($source) ? mb_strtolower(trim($source)) : '';

        return match (true) {
            preg_match('/^e-?mail$/u', $source) === 1 => 'email',
            preg_match('/^whats\s?app$/u', $source) === 1 => 'whatsapp',
            default => null,
        };
    }

    /**
     * Whether we wrote to the customer after the message to answer, where it was written: later on its channel
     * and, for an email, in its own thread, as CustomerCorrespondence::toAnswer reads an answer. A reminder of ours
     * in another thread answers nothing.
     */
    private static function answered(array $timeline, array $target, int $asked): bool
    {
        $channel = match ($target['channel'] ?? '') { 'email' => 'email', 'whatsapp' => 'whatsapp', 'chat' => 'website_chat', default => null };
        $thread = CrmMail::conversationSubject($target);
        if ($channel === null || $asked === 0 || ($channel === 'email' && $thread === '')) {
            return false;
        }

        return array_any($timeline, fn (array $row) => $row['from'] === 'us' && ($row['channel'] ?? '') === $channel
            && (strtotime((string) ($row['at'] ?? '')) ?: 0) > $asked && ($channel !== 'email' || CrmMail::conversationSubject($row) === $thread));
    }

    /**
     * Who owes the next message, and for how long. Counted from captured records only: a message sent
     * outside the CRM's channels is not seen, which the writer is told. $followUpAfterDays is how old our last
     * message has to be before a follow-up is due: the brand's own setting, three days where it set none.
     * $target is the message to answer (CustomerCorrespondence) or, as before, only its time; $recordedFrom the
     * channel the lead was written up from (recordedFrom()).
     */
    public static function state(array $timeline, array $verified, ?string $received, int $now, array|string|null $target = null,
        int $followUpAfterDays = self::FOLLOW_UP_AFTER_DAYS, ?string $recordedFrom = null): array
    {
        $last = ['customer' => 0, 'us' => 0];
        $times = [];
        foreach ($timeline as $row) {
            $at = strtotime((string) ($row['at'] ?? '')) ?: 0;
            if (isset($last[$row['from']])) {
                $last[$row['from']] = max($last[$row['from']], $at);
                $times[] = [$row['from'], $at];
            }
        }
        // The mail and WhatsApp sync know the last direction of a thread even when its body was not read.
        foreach ($verified as $row) {
            $side = match ($row['direction'] ?? '') { 'inbound' => 'customer', 'outbound' => 'us', default => null };
            $at = strtotime((string) ($row['at'] ?? '')) ?: 0;
            if ($side && $at > $last[$side]) {
                $last[$side] = $at;
                $times[] = [$side, $at];
            }
        }
        $hasCustomer = array_any($timeline, fn ($row) => $row['from'] === 'customer');
        $hasUs = array_any($timeline, fn ($row) => $row['from'] === 'us') || $last['us'] > 0;
        $enquiry = strtotime((string) $received) ?: 0;
        // A lead written up from a conversation we had already answered in: no message of the customer's is captured
        // (somebody introduced them, or they wrote from another address) and one of ours on that channel is older
        // than the record. Their enquiry is what ours answered, so it came first, whenever the record was made:
        // counted from the record's time, a follow-up three days after our answer was "a reply we still owe".
        $answeredFirst = ! $hasCustomer && $recordedFrom !== null && $enquiry > 0 && array_any($timeline, fn (array $row) => $row['from'] === 'us'
            && ($row['channel'] ?? '') === $recordedFrom && ($at = strtotime((string) ($row['at'] ?? '')) ?: 0) > 0 && $at < $enquiry);
        $theirs = $last['customer'] ?: ($hasCustomer || $answeredFirst ? 0 : $enquiry);
        $since = count(array_filter($times, fn ($time) => $time[0] === 'us' && $time[1] > $theirs));
        $owed = match (true) {
            $theirs > 0 && $theirs >= $last['us'] => 'us',
            $last['us'] > 0 => 'customer',
            ! $hasUs && ($hasCustomer || $enquiry > 0) => 'us',
            default => 'unknown',
        };
        $days = fn (int $at): ?int => $at > 0 ? max(0, intdiv($now - $at, 86400)) : null;
        // A message to answer after we have already written to this customer continues that conversation:
        // a file sent, a correction, a confirmation. It is not a new enquiry to be quoted from the start.
        $asked = strtotime((string) (is_array($target) ? ($target['at'] ?? '') : $target)) ?: 0;
        $before = array_filter($times, fn ($time) => $time[0] === 'us' && ($asked === 0 || $time[1] === 0 || $time[1] < $asked));
        // The message to answer has our answer already and the customer has not written since, on any channel: a
        // fact of the dates, so it is worked out here. Left to the writer's reading, a second answer was drafted to a
        // message we had answered a week before, with a price that contradicted the first (the final check).
        $answered = $owed === 'customer' && (is_array($target) ? self::answered($timeline, $target, $asked) : $target === null && $answeredFirst);

        return array_filter([
            'reply_is' => $answered ? 'already_answered' : ($before ? 'continuation' : 'first_answer'),
            'next_message_owed_by' => $owed,
            'customer_waiting_days' => $owed === 'us' ? $days($theirs) : null,
            'days_since_customer_last_wrote' => $days($last['customer']),
            'days_since_our_last_message' => $days($last['us']),
            'our_messages_since_customer_last_wrote' => $since,
            // Whether a follow-up is due is arithmetic, so it is done here and handed over as a fact: left to the
            // writer's reading of the dates, a follow-up a person asked for was refused five days after our last message.
            'follow_up' => $owed === 'customer'
                ? ['number' => max(1, $since), 'due' => $days($last['us']) >= $followUpAfterDays] : null,
            'we_have_written_to_this_customer' => $hasUs,
            'enquiry_received_days_ago' => $days($enquiry),
        ], fn ($value) => $value !== null);
    }

    private static function present(array $fields): array
    {
        return array_filter($fields, fn ($value) => $value !== null && $value !== '' && $value !== []);
    }
}
