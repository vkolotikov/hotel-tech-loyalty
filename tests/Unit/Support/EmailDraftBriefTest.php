<?php

namespace Tests\Unit\Support;

use App\Services\Crm\CustomerCorrespondence;
use App\Services\Crm\EmailDraftBrief;
use App\Services\Crm\EmailDraftPrompt;
use App\Services\Crm\EmailPriceCheck;
use App\Services\Integrations\CrmMail;
use PHPUnit\Framework\TestCase;

final class EmailDraftBriefTest extends TestCase
{
    private const NOW = '2026-12-01T12:00:00Z';

    public function test_a_reminder_sees_the_answer_and_last_nudge_in_its_own_thread(): void
    {
        $messages = [
            ['direction' => 'from_customer', 'sent_at' => '2026-11-18', 'subject' => 'Badges', 'body' => 'A soft finish, please.'],
            ['direction' => 'to_customer', 'sent_at' => '2026-11-19', 'subject' => 'Re: Badges', 'body' => 'The satin proof is ready. Could you approve the finish?'],
            ['direction' => 'to_customer', 'sent_at' => '2026-11-20', 'subject' => 'Unrelated order', 'body' => 'We will send an invoice.'],
            ['direction' => 'to_customer', 'sent_at' => '2026-11-25', 'subject' => 'Re: Badges', 'body' => 'Have you seen the proof?'],
        ];
        $input = ['conversation' => ['recent_matched_emails' => $messages]];
        $time = strtotime(self::NOW);
        $brief = EmailDraftBrief::from($input, $time, 'follow_up');
        $this->assertSame($messages[0]['body'], $brief['conversation']['follow_up_exchange']['customer_said']['body']);
        $this->assertSame($messages[1]['body'], $brief['conversation']['follow_up_exchange']['our_first_answer']['body']);
        $this->assertSame($messages[3]['body'], $brief['conversation']['follow_up_exchange']['our_last_message']['body']);
        $this->assertArrayNotHasKey('follow_up_exchange', EmailDraftBrief::from($input, $time, 'reply')['conversation']);
        $input['conversation']['verified_latest'][] = ['at' => '2026-11-28', 'direction' => 'outbound'];
        $this->assertArrayNotHasKey('follow_up_exchange', EmailDraftBrief::from($input, $time, 'follow_up')['conversation']);
    }

    public function test_every_channel_becomes_one_conversation_in_time_order_with_its_side_named(): void
    {
        $timeline = EmailDraftBrief::timeline([
            'recent_matched_emails' => [
                ['direction' => 'to_customer', 'subject' => 'Re: Metal cards', 'sent_at' => '2026-11-21T10:00:00Z', 'body' => 'We can engrave both sides.'],
                ['direction' => 'from_customer', 'subject' => 'Metal cards', 'sent_at' => '2026-11-20T09:00:00Z', 'body' => 'Can you engrave both sides?',
                    'reply_status' => 'needs_reply', 'quoted_context' => 'An earlier offer', 'customer_quoted_team_text' => ''],
                ['direction' => 'other', 'subject' => 'Fwd: Metal cards', 'sent_at' => '2026-11-19T09:00:00Z', 'body' => 'A forwarded note.'],
            ],
            'recent_whatsapp_messages' => [
                ['direction' => 'inbound', 'sent_at' => '2026-11-22T08:00:00Z', 'body' => 'Make it 300.'],
                ['direction' => 'outbound', 'sent_at' => '2026-11-22T08:30:00Z', 'body' => 'Noted.'],
            ],
            'recent_chat_messages' => [
                ['sender' => 'visitor', 'at' => '2026-11-18T08:00:00Z', 'body' => 'Do you ship to Riga?'],
                ['sender' => 'ai', 'at' => '2026-11-18T08:00:05Z', 'body' => 'Yes, we do.'],
                ['sender' => 'agent', 'at' => '2026-11-18T08:05:00Z', 'body' => 'Three working days.'],
            ],
            'recent_activities' => [
                ['kind' => 'note', 'direction' => 'inbound', 'at' => '2026-11-23T08:00:00Z', 'subject' => '', 'body' => 'Margin is tight here.'],
                ['kind' => 'call', 'direction' => 'outbound', 'at' => '2026-11-24T08:00:00Z', 'subject' => 'Call', 'body' => 'Agreed to send a proof.'],
                ['kind' => 'meeting', 'direction' => null, 'at' => '2026-11-25T08:00:00Z', 'subject' => '', 'body' => 'Met at the fair.'],
            ],
        ]);

        self::assertSame(['Do you ship to Riga?', 'Yes, we do.', 'Three working days.', 'A forwarded note.', 'Can you engrave both sides?',
            'We can engrave both sides.', 'Make it 300.', 'Noted.', 'Margin is tight here.', 'Agreed to send a proof.', 'Met at the fair.'],
            array_column($timeline, 'body'));
        self::assertSame(['customer', 'our_chat_assistant', 'us', 'unknown', 'customer', 'us', 'customer', 'us', 'internal', 'us', 'internal'],
            array_column($timeline, 'from'));
        self::assertSame(['at' => '2026-11-20T09:00:00Z', 'channel' => 'email', 'from' => 'customer', 'subject' => 'Metal cards',
            'body' => 'Can you engrave both sides?', 'quoted_earlier_message' => 'An earlier offer', 'awaiting_our_reply' => true], $timeline[4]);
        // A staff note is never the customer's words, whatever direction it was saved with.
        self::assertSame('crm_note', $timeline[8]['channel']);
        self::assertTrue($timeline[9]['recorded_by_staff']);
    }

    public function test_the_state_says_who_owes_the_next_message_and_for_how_long(): void
    {
        $now = strtotime(self::NOW);
        $row = fn (string $from, string $at) => ['from' => $from, 'at' => $at, 'body' => 'x'];

        $waiting = EmailDraftBrief::state([$row('us', '2026-11-20T10:00:00Z'), $row('customer', '2026-11-25T11:00:00Z')], [], '2026-11-19T10:00:00Z', $now);
        self::assertSame('us', $waiting['next_message_owed_by']);
        self::assertSame(6, $waiting['customer_waiting_days']);
        self::assertSame(0, $waiting['our_messages_since_customer_last_wrote']);
        self::assertTrue($waiting['we_have_written_to_this_customer']);

        $chased = EmailDraftBrief::state([$row('customer', '2026-11-10T10:00:00Z'), $row('us', '2026-11-11T10:00:00Z'),
            $row('internal', '2026-11-12T10:00:00Z'), $row('us', '2026-11-18T10:00:00Z')], [], null, $now);
        self::assertSame('customer', $chased['next_message_owed_by']);
        self::assertArrayNotHasKey('customer_waiting_days', $chased);
        self::assertSame(2, $chased['our_messages_since_customer_last_wrote']);
        self::assertSame(13, $chased['days_since_our_last_message']);
        self::assertSame(21, $chased['days_since_customer_last_wrote']);

        // The sync knows a later outgoing message whose body was not read.
        $synced = EmailDraftBrief::state([$row('customer', '2026-11-25T11:00:00Z')],
            ['email' => ['at' => '2026-11-26T09:00:00Z', 'direction' => 'outbound']], null, $now);
        self::assertSame('customer', $synced['next_message_owed_by']);
        self::assertSame(1, $synced['our_messages_since_customer_last_wrote']);

        // A new enquiry with no message captured: the form itself is what waits for an answer.
        $fresh = EmailDraftBrief::state([], [], '2026-11-25T11:00:00Z', $now);
        self::assertSame(['reply_is' => 'first_answer', 'next_message_owed_by' => 'us', 'customer_waiting_days' => 6, 'our_messages_since_customer_last_wrote' => 0,
            'we_have_written_to_this_customer' => false, 'enquiry_received_days_ago' => 6], $fresh);

        // A message that comes after something we wrote continues that conversation; our later reply does not make it one.
        $thread = [$row('us', '2026-11-20T10:00:00Z'), $row('customer', '2026-11-25T11:00:00Z'), $row('us', '2026-11-26T09:00:00Z')];
        self::assertSame('continuation', EmailDraftBrief::state($thread, [], null, $now, '2026-11-25T11:00:00Z')['reply_is']);
        self::assertSame('first_answer', EmailDraftBrief::state(array_slice($thread, 1), [], null, $now, '2026-11-25T11:00:00Z')['reply_is']);

        self::assertSame('unknown', EmailDraftBrief::state([], [], null, $now)['next_message_owed_by']);
    }

    /** The final check of 2026-12-06: a second answer was drafted to a message we had answered, with another price. */
    public function test_a_message_we_answered_where_it_was_written_is_already_answered(): void
    {
        $now = strtotime(self::NOW);
        $mail = fn (string $from, string $at, string $subject) => ['from' => $from, 'at' => $at, 'channel' => 'email', 'subject' => $subject, 'body' => 'x'];
        $asked = $mail('customer', '2026-11-25T11:00:00Z', 'Price for 100 metal cards');
        $target = ['channel' => 'email', 'at' => '2026-11-25T11:00:00Z', 'subject' => 'Price for 100 metal cards', 'body' => 'What would 100 cost?'];
        $reply = $mail('us', '2026-11-26T09:00:00Z', 'RE: Price for 100 metal cards');

        // We answered in their thread and they have not written since: the next message is theirs.
        $answered = EmailDraftBrief::state([$asked, $reply], [], null, $now, $target);
        self::assertSame('already_answered', $answered['reply_is']);
        self::assertSame('customer', $answered['next_message_owed_by']);
        self::assertSame(['number' => 1, 'due' => true], $answered['follow_up']);

        // A reminder of ours in another thread answers nothing: their question still stands.
        $reminded = EmailDraftBrief::state([$asked, $mail('us', '2026-11-26T09:00:00Z', 'Your design is waiting')], [], null, $now, $target);
        self::assertSame('first_answer', $reminded['reply_is']);
        // They wrote again on another channel after our answer: that is what waits now.
        $again = EmailDraftBrief::state([$asked, $reply, ['from' => 'customer', 'at' => '2026-11-27T08:00:00Z', 'channel' => 'whatsapp', 'body' => 'And in gold?']],
            [], null, $now, $target);
        self::assertSame(['first_answer', 'us'], [$again['reply_is'], $again['next_message_owed_by']]);
        // An earlier message of ours does not answer a later one of theirs.
        self::assertSame('continuation', EmailDraftBrief::state([$mail('us', '2026-11-24T09:00:00Z', 'Re: Price for 100 metal cards'), $asked], [], null, $now, $target)['reply_is']);
        // An email without a subject cannot be told from another thread, and the target's time alone says nothing.
        $bare = ['channel' => 'email', 'at' => '2026-11-25T11:00:00Z', 'subject' => '', 'body' => 'x'];
        self::assertSame('first_answer', EmailDraftBrief::state([$mail('customer', '2026-11-25T11:00:00Z', ''), $mail('us', '2026-11-26T09:00:00Z', '')], [], null, $now, $bare)['reply_is']);
        self::assertSame('first_answer', EmailDraftBrief::state([$asked, $reply], [], null, $now, '2026-11-25T11:00:00Z')['reply_is']);
        // WhatsApp has no threads: a later message of ours there answers, and an email of ours does not.
        $chat = fn (string $from, string $at) => ['from' => $from, 'at' => $at, 'channel' => 'whatsapp', 'body' => 'x'];
        $onWhatsApp = ['channel' => 'whatsapp', 'at' => '2026-11-25T11:00:00Z', 'body' => 'x'];
        self::assertSame('already_answered', EmailDraftBrief::state([$chat('customer', '2026-11-25T11:00:00Z'), $chat('us', '2026-11-25T12:00:00Z')], [], null, $now, $onWhatsApp)['reply_is']);
        self::assertSame('first_answer', EmailDraftBrief::state([$chat('customer', '2026-11-25T11:00:00Z'), $reply], [], null, $now, $onWhatsApp)['reply_is']);

        // The brief hands state() the message to answer as the correspondence found it, and the lead's source.
        $emails = [
            ['direction' => 'to_customer', 'subject' => 'RE: Price for 100 metal cards', 'sent_at' => '2026-11-26T09:00:00Z', 'body' => 'EUR 420 for 100.'],
            ['direction' => 'from_customer', 'subject' => 'Price for 100 metal cards', 'sent_at' => '2026-11-25T11:00:00Z', 'body' => 'What would 100 cost?'],
        ];
        $brief = EmailDraftBrief::from(['lead' => ['source' => 'Website', 'received_at' => '2026-11-25T10:00:00Z'],
            'conversation' => ['recent_matched_emails' => $emails, 'reply_target' => $target]], $now);
        self::assertSame('already_answered', $brief['conversation']['state']['reply_is']);
        $written = EmailDraftBrief::from(['lead' => ['source' => 'Email', 'received_at' => '2026-11-27T10:00:00Z'],
            'conversation' => ['recent_matched_emails' => [$emails[0]], 'reply_target' => null]], $now);
        self::assertSame(['already_answered', 'customer'], [$written['conversation']['state']['reply_is'], $written['conversation']['state']['next_message_owed_by']]);
    }

    /**
     * The final check's second holdout (2026-12-07). The team answered a first enquiry with a new email ("metal
     * cards"), the customer carried on there, and eighteen messages later the first enquiry, still marked as waiting
     * in its own thread, was "the message to answer": a first answer to somebody we had been writing to for weeks.
     */
    public function test_a_new_email_of_ours_the_customer_wrote_back_in_answers_what_they_asked_before_it(): void
    {
        $theirs = fn (array $row) => $row['direction'] === 'from_customer';
        $row = fn (string $direction, string $subject, string $at, ?string $status = null) => array_filter(
            ['direction' => $direction, 'subject' => $subject, 'sent_at' => $at, 'reply_status' => $status]);
        $enquiry = $row('from_customer', 'Bespoke metal business cards', '2026-11-17T21:47:00Z', 'needs_reply');
        $moved = [
            $row('to_customer', 'Re: metal cards', '2026-12-05T16:29:00Z', 'awaiting_customer'),
            $row('from_customer', 'Re: metal cards', '2026-12-04T22:52:00Z'),
            $row('to_customer', 'Re: metal cards', '2026-11-20T13:47:00Z'),
            $row('from_customer', 'Re: metal cards', '2026-11-20T13:29:00Z'),
            $row('to_customer', 'metal cards', '2026-11-20T09:49:00Z'),
            $enquiry,
        ];
        // Everything is answered: their latest stands, and the enquiry is what our new email answered.
        self::assertSame('2026-12-04T22:52:00Z', CustomerCorrespondence::toAnswer($moved, $theirs)['sent_at']);
        self::assertSame([5 => $enquiry], CustomerCorrespondence::answeredElsewhere($moved, $theirs));
        // Their latest without our answer is the one, as it always was.
        self::assertSame('2026-12-04T22:52:00Z', CustomerCorrespondence::toAnswer(array_slice($moved, 1), $theirs)['sent_at']);
        // Until they write back in it, our new email is not known to be the conversation: the enquiry waits.
        self::assertSame($enquiry, CustomerCorrespondence::toAnswer(array_slice($moved, 4), $theirs));
        self::assertSame([], CustomerCorrespondence::answeredElsewhere(array_slice($moved, 4), $theirs));

        // A reminder nobody answered begins nothing: what they asked still waits.
        $reminded = [$row('to_customer', 'A reminder about your order', '2026-12-05T07:00:00Z', 'awaiting_customer'),
            $row('from_customer', 'Re: Your enquiry', '2026-12-04T16:36:00Z', 'needs_reply'), $row('to_customer', 'Re: Your enquiry', '2026-12-04T08:52:00Z')];
        self::assertSame('Re: Your enquiry', CustomerCorrespondence::toAnswer($reminded, $theirs)['subject']);
        self::assertSame([], CustomerCorrespondence::answeredElsewhere($reminded, $theirs));

        // A thread they began is theirs: our answers there say nothing about what they asked in another.
        $parallel = [$row('to_customer', 'Re: Artwork', '2026-12-02T10:00:00Z'), $row('from_customer', 'Re: Artwork', '2026-12-02T09:00:00Z'),
            $row('to_customer', 'Re: Artwork', '2026-12-01T12:00:00Z'), $row('from_customer', 'Artwork', '2026-12-01T09:00:00Z'),
            $row('from_customer', 'Delivery address', '2026-11-28T09:00:00Z')];
        self::assertSame('Delivery address', CustomerCorrespondence::toAnswer($parallel, $theirs)['subject']);
        // "Re:" on the first message captured: that thread began where we cannot see, so it proves nothing.
        unset($parallel[3]);
        self::assertSame('Delivery address', CustomerCorrespondence::toAnswer($parallel, $theirs)['subject']);
        self::assertSame([], CustomerCorrespondence::answeredElsewhere($parallel, $theirs));

        // Our new email was there before they asked: it cannot be the answer.
        $earlier = [$row('from_customer', 'Another question', '2026-11-25T09:00:00Z', 'needs_reply'), $row('from_customer', 'Re: metal cards', '2026-11-21T09:00:00Z'),
            $row('to_customer', 'metal cards', '2026-11-20T09:49:00Z')];
        self::assertSame('Another question', CustomerCorrespondence::toAnswer($earlier, $theirs)['subject']);
        // A colleague of theirs began the thread, or the dates are missing: nothing is read from it.
        $colleague = [$row('to_customer', 'Re: Order', '2026-11-22T09:00:00Z'), $row('from_customer', 'Re: Order', '2026-11-21T09:00:00Z'),
            $row('other', 'Order', '2026-11-20T09:00:00Z'), $enquiry];
        self::assertSame($enquiry, CustomerCorrespondence::toAnswer($colleague, $theirs));
        $undated = array_map(fn (array $message) => array_diff_key($message, ['sent_at' => true]), $moved);
        self::assertSame($enquiry['subject'], CustomerCorrespondence::toAnswer($undated, $theirs)['subject']);

        // They wrote back from a Latvian mail program, which heads a reply "Atb.:": it is our thread all the same.
        $latvian = [$row('to_customer', 'RE: Atb.: metal cards', '2026-12-05T16:29:00Z', 'awaiting_customer'),
            $row('from_customer', 'Atb.: metal cards', '2026-12-04T22:52:00Z'), $row('to_customer', 'metal cards', '2026-11-20T09:49:00Z'), $enquiry];
        self::assertSame('Atb.: metal cards', CustomerCorrespondence::toAnswer($latvian, $theirs)['subject']);
        // And we answered it by replying to our own email rather than to theirs.
        $latvian[0]['subject'] = 'Re: metal cards';
        self::assertSame('Atb.: metal cards', CustomerCorrespondence::toAnswer($latvian, $theirs)['subject']);

        // The mailbox reading chose from every message it listed; of the few read afterwards the answer to an older
        // question may be missing, and the question then looks open. The choice is carried on the row.
        $read = [$row('to_customer', 'Re: Proof', '2026-12-03T10:00:00Z'), $row('from_customer', 'Re: Proof', '2026-12-03T09:00:00Z') + ['to_answer' => true],
            $row('from_customer', 'Re: Quote', '2026-11-20T09:00:00Z')];
        self::assertSame('Re: Proof', CustomerCorrespondence::toAnswer($read, $theirs)['subject']);
        unset($read[1]['to_answer']);
        self::assertSame('Re: Quote', CustomerCorrespondence::toAnswer($read, $theirs)['subject']);
        // A mark on a message that is not theirs chooses nothing.
        $read[0]['to_answer'] = true;
        self::assertSame('Re: Quote', CustomerCorrespondence::toAnswer($read, $theirs)['subject']);

        // The state then says what the dates say: their latest has our answer, in the thread we began.
        $mail = fn (string $from, string $at, string $subject) => ['from' => $from, 'at' => $at, 'channel' => 'email', 'subject' => $subject, 'body' => 'x'];
        $timeline = [$mail('customer', '2026-11-17T21:47:00Z', 'Bespoke metal business cards'), $mail('us', '2026-11-20T09:49:00Z', 'metal cards'),
            $mail('customer', '2026-12-04T22:52:00Z', 'Atb.: metal cards'), $mail('us', '2026-12-05T16:29:00Z', 'Re: metal cards')];
        $target = ['channel' => 'email', 'at' => '2026-12-04T22:52:00Z', 'subject' => 'Atb.: metal cards', 'body' => 'x'];
        $state = EmailDraftBrief::state($timeline, [], null, strtotime('2026-12-07T12:00:00Z'), $target);
        self::assertSame(['already_answered', 'customer'], [$state['reply_is'], $state['next_message_owed_by']]);
    }

    public function test_a_message_from_an_exchange_the_customer_left_behind_is_not_the_one_to_answer(): void
    {
        $theirs = fn (array $row) => $row['direction'] === 'from_customer';
        $row = fn (string $direction, string $subject, string $at, ?string $status = null) => array_filter(
            ['direction' => $direction, 'subject' => $subject, 'sent_at' => $at, 'reply_status' => $status]);
        // Twenty months ago they replied to an email of ours and nobody wrote back. Now a new order, which they began
        // and we answered message for message.
        $old = $row('from_customer', 'RE: Metal cards', '2025-04-09T10:58:00Z', 'needs_reply');
        $returned = [
            $row('to_customer', 'RE: FW: Invoice 30817', '2026-12-01T11:34:00Z', 'awaiting_customer'),
            $row('from_customer', 'RE: FW: Invoice 30817', '2026-12-01T10:41:00Z'),
            $row('to_customer', 'Re: FW: Invoice 30817', '2026-11-23T12:32:00Z'),
            $row('from_customer', 'FW: Invoice 30817', '2026-11-23T11:27:00Z'),
            $old,
            $row('to_customer', 'RE: Metal cards', '2025-04-04T15:05:00Z'),
            $row('from_customer', 'RE: Metal cards', '2025-04-04T15:04:00Z'),
            $row('to_customer', 'Metal cards', '2025-04-04T07:53:00Z'),
        ];
        self::assertSame('2026-12-01T10:41:00Z', CustomerCorrespondence::toAnswer($returned, $theirs)['sent_at']);
        // Their newest message of the new exchange without our answer is the one, as ever.
        self::assertSame('2026-12-01T10:41:00Z', CustomerCorrespondence::toAnswer(array_slice($returned, 1), $theirs)['sent_at']);
        // And an older one of the new exchange that nobody answered is found before the silence is reached.
        $open = [...array_slice($returned, 0, 2), $row('from_customer', 'Delivery address', '2026-11-27T09:00:00Z'), ...array_slice($returned, 2)];
        self::assertSame('Delivery address', CustomerCorrespondence::toAnswer($open, $theirs)['subject']);
        // With nothing of theirs after it the old message is still the one: age alone leaves nothing behind,
        self::assertSame($old, CustomerCorrespondence::toAnswer(array_slice($returned, 4), $theirs));
        // and neither does a later email of ours that they never took up.
        self::assertSame($old, CustomerCorrespondence::toAnswer([$row('to_customer', 'Our winter offer', '2026-11-01T09:00:00Z'), ...array_slice($returned, 4)], $theirs));

        // A question in one email and, twelve days later, an order in another that we answered: one exchange, and
        // the question still waits.
        $question = $row('from_customer', 'Access to the builder', '2026-10-30T09:00:00Z', 'needs_reply');
        $after = fn (int $days) => [$row('to_customer', 'Re: Order 12', '2026-12-05T12:00:00Z'),
            $row('from_customer', 'Order 12', gmdate('Y-m-d\TH:i:s\Z', strtotime('2026-10-30T09:00:00Z') + $days * 86400)), $question];
        self::assertSame($question, CustomerCorrespondence::toAnswer($after(12), $theirs));
        // A day short of the silence is one exchange; the silence itself makes two.
        self::assertSame($question, CustomerCorrespondence::toAnswer($after(CustomerCorrespondence::LEFT_BEHIND_DAYS - 1), $theirs));
        self::assertSame('Order 12', CustomerCorrespondence::toAnswer($after(CustomerCorrespondence::LEFT_BEHIND_DAYS), $theirs)['subject']);
        // The silence is theirs alone: what we wrote in between shortens nothing.
        $reminded = $after(CustomerCorrespondence::LEFT_BEHIND_DAYS);
        array_splice($reminded, 2, 0, [$row('to_customer', 'A reminder about your basket', '2026-11-15T07:00:00Z')]);
        self::assertSame('Order 12', CustomerCorrespondence::toAnswer($reminded, $theirs)['subject']);

        // Without dates no silence is known: the rows' order and the sync's mark decide, as before.
        $undated = array_map(fn (array $message) => array_diff_key($message, ['sent_at' => true]), $returned);
        self::assertSame(array_diff_key($old, ['sent_at' => true]), CustomerCorrespondence::toAnswer($undated, $theirs));

        // The state then says what the dates say: their latest has our answer, and nothing is owed.
        $mail = fn (string $from, string $at, string $subject) => ['from' => $from, 'at' => $at, 'channel' => 'email', 'subject' => $subject, 'body' => 'x'];
        $timeline = [$mail('customer', '2025-04-09T10:58:00Z', 'RE: Metal cards'), $mail('customer', '2026-12-01T10:41:00Z', 'RE: FW: Invoice 30817'),
            $mail('us', '2026-12-01T11:34:00Z', 'RE: FW: Invoice 30817')];
        $target = ['channel' => 'email', 'at' => '2026-12-01T10:41:00Z', 'subject' => 'RE: FW: Invoice 30817', 'body' => 'x'];
        $state = EmailDraftBrief::state($timeline, [], null, strtotime('2026-12-07T12:00:00Z'), $target);
        self::assertSame(['already_answered', 'customer'], [$state['reply_is'], $state['next_message_owed_by']]);
    }

    public function test_a_reply_headed_in_another_language_belongs_to_the_exchange_it_replies_to(): void
    {
        $read = fn (string $subject) => CrmMail::conversationSubject(['subject' => $subject]);
        foreach (['Parker', ' RE: Parker ', 'Atb.: Parker', 'ATB: RE: Parker', 'Re: Atb.: Parker', 'Antw: Parker', 'Odp.: Parker', 'ATS: Parker', 'VS: Parker',
            'Res: Parker', 'RIF: Parker', 'YNT: Parker', 'Fwd: Parker', 'ENC: Parker', 'Pārs.: Parker', 'PRS: Parker', 'Doorst: Parker', 'VB: VL: Parker',
            'Re[2]: Parker', 'RE (3) : Parker', 'Re：Parker', 'AW: WG: SV: TR: RV: Parker'] as $subject) {
            self::assertSame('parker', $read($subject), $subject);
        }
        // A word that only begins like a mark, a mark without its colon and a count without its mark are the subject.
        foreach (['Reservation: 12 cards', 'Response: Parker', 'Vsetin: Parker', 'Re Parker', '[2]: Parker', 'Results: Parker'] as $subject) {
            self::assertSame(mb_strtolower($subject), $read($subject), $subject);
        }
        self::assertSame('', $read(''));
        self::assertSame('', CrmMail::conversationSubject([]));

        // The bridge's key is the narrower reading and stays as the bridge computes it: reply badges and what a lead
        // has on record are compared with its `subject_key`.
        self::assertSame('atb.: parker', CrmMail::threadSubject(['subject' => 'Atb.: Parker']));
        self::assertSame('re[2]: parker', CrmMail::threadSubject(['subject' => 'Re[2]: Parker']));
        // What that key keeps together stays together here.
        foreach (['RE: FW: AW: Parker', 'Re: Atb.: Parker', 'FWD: Re[2]: Parker', 'tr : rv: Res: Parker'] as $subject) {
            self::assertSame($read(CrmMail::threadSubject(['subject' => $subject])), $read($subject), $subject);
        }

        // An answer of ours in the exchange is an answer, whichever of the two messages we replied to.
        $mail = fn (string $from, string $at, string $subject) => ['from' => $from, 'at' => $at, 'channel' => 'email', 'subject' => $subject, 'body' => 'x'];
        $target = ['channel' => 'email', 'at' => '2026-11-25T11:00:00Z', 'subject' => 'Atb.: Parker', 'body' => 'x'];
        $state = EmailDraftBrief::state([$mail('us', '2026-11-24T09:00:00Z', 'Parker'), $mail('customer', '2026-11-25T11:00:00Z', 'Atb.: Parker'),
            $mail('us', '2026-11-26T09:00:00Z', 'RE: Parker')], [], null, strtotime(self::NOW), $target);
        self::assertSame('already_answered', $state['reply_is']);
    }

    /** The final check's third holdout: an out-of-office notice was "the message to answer". */
    public function test_an_out_of_office_notice_is_nobodys_message(): void
    {
        $automatic = fn (string $subject) => CrmMail::automatic(['subject' => $subject]);
        foreach (['Automatic reply: FW: Invoice 30817', ' AUTOMATIC REPLY: Quote', 'Out of Office: Re: metal cards', 'Out of office', 'Out of the office - back on 5 January',
            'Out of Office AutoReply: metal cards', 'Auto-Reply: order', 'Autoreply – order', 'Auto Response: order', 'Automatische Antwort: Angebot',
            'Abwesenheitsnotiz: Angebot', 'Réponse automatique : devis', 'Respuesta automática: presupuesto', 'Risposta automatica: preventivo',
            'Resposta automática: orçamento', 'Automatisch antwoord: offerte', 'Autosvar: offert', 'Automaattinen vastaus: tarjous',
            'Automātiskā atbilde: Parker', 'Automātiska atbilde: Parker', 'Automaatvastus: Metallkaardid', 'Automatinis atsakymas: kortelės',
            'Автоответ: Заказ', 'Автоматический ответ: Заказ', 'Odpowiedź automatyczna: oferta', 'Otomatik yanıt: teklif'] as $subject) {
            self::assertTrue($automatic($subject), $subject);
        }
        // A person who answers such a notice writes a message; a subject that only begins like a heading is a subject.
        foreach (['Re: Automatic reply: Quote', 'Atb.: Automātiskā atbilde: Parker', 'Automatic replies from your form', 'Out of office hours support',
            'Out of office furniture: a quote', 'Auto parts order', 'Autoreplying to your quote', 'Abwesenheitsvertretung: Angebot', 'metal cards', ''] as $subject) {
            self::assertFalse($automatic($subject), $subject);
        }
        self::assertFalse(CrmMail::automatic([]));

        // In the timeline it is marked and from nobody; a message of theirs is as it was.
        $timeline = EmailDraftBrief::timeline(['recent_matched_emails' => [
            ['direction' => 'from_customer', 'subject' => 'metal cards', 'sent_at' => '2026-11-20T09:00:00Z', 'body' => 'What would 100 cards cost?'],
            ['direction' => 'to_customer', 'subject' => 'Re: metal cards', 'sent_at' => '2026-11-24T09:00:00Z', 'body' => '100 cards are EUR 292.'],
            ['direction' => 'other', 'automatic' => true, 'subject' => 'Automatic reply: Re: metal cards', 'sent_at' => '2026-11-24T09:01:00Z', 'body' => 'I am away until 8 December.'],
        ]]);
        self::assertSame(['customer', 'us', 'unknown'], array_column($timeline, 'from'));
        self::assertTrue($timeline[2]['automatic_reply']);
        self::assertArrayNotHasKey('automatic_reply', $timeline[0]);
        self::assertArrayNotHasKey('awaiting_our_reply', $timeline[2]);

        // The dates leave it out: we wrote last, a week ago, so a follow-up is due and nobody waits for us.
        $target = ['channel' => 'email', 'at' => '2026-11-20T09:00:00Z', 'subject' => 'metal cards', 'body' => 'What would 100 cards cost?'];
        $state = EmailDraftBrief::state($timeline, [], '2026-11-20T09:00:00Z', strtotime(self::NOW), $target);
        self::assertSame(['already_answered', 'customer', ['number' => 1, 'due' => true]], [$state['reply_is'], $state['next_message_owed_by'], $state['follow_up']]);
        self::assertArrayNotHasKey('customer_waiting_days', $state);
        // Counted as their message, as it was: we owed them an answer to a notice, and no follow-up could be due.
        $counted = $timeline;
        $counted[2]['from'] = 'customer';
        $before = EmailDraftBrief::state($counted, [], '2026-11-20T09:00:00Z', strtotime(self::NOW), $target);
        self::assertSame(['us', 7], [$before['next_message_owed_by'], $before['customer_waiting_days']]);
        self::assertArrayNotHasKey('follow_up', $before);

        // It is no message of theirs to answer and takes up no email of ours: the enquiry our new email answered waits
        // until they write in it themselves.
        $theirs = fn (array $row) => $row['direction'] === 'from_customer';
        $rows = [
            ['direction' => 'other', 'automatic' => true, 'subject' => 'Automatic reply: metal cards', 'sent_at' => '2026-11-20T09:50:00Z'],
            ['direction' => 'to_customer', 'subject' => 'metal cards', 'sent_at' => '2026-11-20T09:49:00Z', 'reply_status' => 'awaiting_customer'],
            ['direction' => 'from_customer', 'subject' => 'Bespoke metal business cards', 'sent_at' => '2026-11-17T21:47:00Z', 'reply_status' => 'needs_reply'],
        ];
        self::assertSame('Bespoke metal business cards', CustomerCorrespondence::toAnswer($rows, $theirs)['subject']);
        self::assertSame([], CustomerCorrespondence::answeredElsewhere($rows, $theirs));
    }

    /** A lead written up from the mailbox after we had answered: its own date was read as the customer's newest message. */
    public function test_a_lead_written_up_after_we_answered_does_not_count_its_own_date_as_the_customers_message(): void
    {
        $now = strtotime(self::NOW);
        $intro = ['from' => 'unknown', 'at' => '2026-11-27T09:21:00Z', 'channel' => 'email', 'subject' => 'Introduction', 'body' => 'Meet our client.'];
        $ours = ['from' => 'us', 'at' => '2026-11-27T09:49:00Z', 'channel' => 'email', 'subject' => 'Re: Introduction', 'body' => 'How many cards?'];

        // Somebody introduced the customer, we answered, and the lead was written up nine hours later.
        $state = EmailDraftBrief::state([$intro, $ours], [], '2026-11-27T18:16:00Z', $now, null, 3, 'email');
        self::assertSame('customer', $state['next_message_owed_by']);
        self::assertSame('already_answered', $state['reply_is']);
        self::assertSame(['number' => 1, 'due' => true], $state['follow_up']);
        self::assertArrayNotHasKey('customer_waiting_days', $state);
        self::assertSame(3, $state['enquiry_received_days_ago']);

        // A form, the chat or a call: the record is the customer's own act, so it waits for an answer whatever we sent before.
        $form = EmailDraftBrief::state([$intro, $ours], [], '2026-11-27T18:16:00Z', $now, null, 3, null);
        self::assertSame(['us', 3], [$form['next_message_owed_by'], $form['customer_waiting_days']]);
        // Our message on another channel than the one the lead was written up from says nothing about that enquiry.
        self::assertSame('us', EmailDraftBrief::state([$intro, $ours], [], '2026-11-27T18:16:00Z', $now, null, 3, 'whatsapp')['next_message_owed_by']);
        // We answered after the record was made: the record's time is the enquiry's, as it always was.
        $later = EmailDraftBrief::state([$ours], [], '2026-11-26T08:00:00Z', $now, null, 3, 'email');
        self::assertSame(['customer', 'continuation'], [$later['next_message_owed_by'], $later['reply_is']]);
        // A message of the customer's is captured: it says when they wrote, and the record's time is not asked.
        $captured = EmailDraftBrief::state([['from' => 'customer', 'at' => '2026-11-27T09:00:00Z', 'channel' => 'email', 'subject' => 'Introduction', 'body' => 'Hello'], $ours],
            [], '2026-11-27T18:16:00Z', $now, null, 3, 'email');
        self::assertSame(['customer', 4], [$captured['next_message_owed_by'], $captured['days_since_customer_last_wrote']]);

        self::assertSame(['email', 'email', 'email', 'whatsapp', 'whatsapp'], array_map(EmailDraftBrief::recordedFrom(...), ['Email', ' e-mail ', 'EMAIL', 'WhatsApp', 'whats app']));
        foreach (['Website', 'chatbot', 'fds_card_builder', 'website_form · example.com', 'Phone', 'Email campaign', '', null, 7] as $source) {
            self::assertNull(EmailDraftBrief::recordedFrom($source));
        }
    }

    public function test_the_brief_separates_style_from_facts_and_keeps_what_the_price_check_reads(): void
    {
        $input = [
            'language' => 'en', 'staff_focus' => 'Lead with the date.',
            'lead' => ['notes' => 'Approved price EUR 420 for 250 cards.', 'requests' => 'Price for 250 cards?', 'num_rooms' => null, 'event_type' => '',
                'currency' => 'USD', 'recorded_rate' => '99.00', 'recorded_currency' => null, 'internal_estimated_deal_value' => '500.00',
                'catering_required' => false, 'received_at' => '2026-11-25T11:00:00Z', 'pipeline_stage' => ['name' => 'New enquiry', 'kind' => 'open']],
            'pricing' => ['currency' => 'EUR', 'currency_basis' => 'manager_instruction',
                'crm_record_not_a_quotation' => ['deal_value' => '500.00', 'rate' => '99.00']],
            'contact' => ['full_name' => 'Ada Lovelace', 'company' => '', 'staff_notes' => ''],
            'customer_account' => [], 'reviewed_customer_business' => [], 'customer_sources' => ['industry' => ['https://example.org']],
            'unreviewed_discovery' => [],
            'conversation' => [
                'recent_matched_emails' => [['direction' => 'from_customer', 'subject' => 'Cards', 'sent_at' => '2026-11-25T11:00:00Z', 'body' => 'How long is delivery?']],
                'inbound_email_subject' => 'Cards', 'email_capture_state' => 'captured', 'recent_activities' => [], 'recent_chat_messages' => [],
                'recent_whatsapp_messages' => [], 'whatsapp_capture_state' => null, 'verified_latest' => [],
                'other_logged_customer_emails' => [['body' => 'An older order.']],
                'reply_target' => ['channel' => 'email', 'body' => 'How long is delivery?'], 'latest_customer_update' => null,
                'customer_writing_samples' => [['channel' => 'email', 'words' => 'How long is delivery?']],
            ],
            'our_business' => ['name' => 'Studio', 'offerings' => 'Metal cards', 'voice' => 'Warm and brief', 'guidelines' => 'Never promise a date',
                'email_instructions' => 'Lead with the answer', 'next_step' => 'Ask for the artwork', 'goal' => 'Send a proof'],
            'brand_knowledge' => ['answers' => [['id' => 'faq-1', 'question' => 'Delivery', 'answer' => 'Five working days.']], 'documents' => []],
            'reviewed_profile_evidence' => ['offerings' => 'Metal cards'],
            'project_evidence' => ['approved_quote' => null, 'reviewed_brand_terms' => null, 'attachments_in_outgoing_email' => [],
                'approved_writing_examples_this_lead' => [['reviewed_wording' => 'Hello Ada, five working days.']]],
            'chatbot_guidance' => ['identity' => 'You are Mia, the website bot.', 'goal' => 'Send a proof', 'tone' => 'friendly', 'core_rules' => null,
                'custom_instructions' => 'Never quote rush fees.', 'sales_style' => ''],
            'content_planner_fields' => ['offerings', 'voice'],
            'reviewed_strategies' => [],
            'manager_guidance' => ['Offer EUR 420.'], 'corrections' => ['Fix the amount.'],
        ];
        $brief = EmailDraftBrief::from($input, strtotime(self::NOW));

        self::assertSame(['name' => 'Studio', 'offerings' => 'Metal cards'], $brief['our_business']);
        self::assertSame(['offerings'], $brief['our_business_fields_not_reviewed_in_crm']);
        self::assertSame(['email_instructions' => 'Lead with the answer', 'brand_voice' => 'Warm and brief',
            'sales_and_claims_guidance' => 'Never promise a date', 'preferred_next_step' => 'Ask for the artwork', 'conversation_goal' => 'Send a proof',
            'website_chat_assistant_setup' => ['tone' => 'friendly', 'custom_instructions' => 'Never quote rush fees.'],
            'reviewed_examples' => [['reviewed_wording' => 'Hello Ada, five working days.']]], $brief['writing_style']);
        self::assertStringNotContainsString('You are Mia', json_encode($brief));
        foreach (['reviewed_profile_evidence', 'customer_sources', 'chatbot_guidance', 'content_planner_fields', 'customer_account', 'reviewed_strategies'] as $gone) {
            self::assertArrayNotHasKey($gone, $brief);
        }
        self::assertArrayNotHasKey('approved_writing_examples_this_lead', $brief['project_evidence']);
        self::assertSame([], $brief['project_evidence']['attachments_in_outgoing_email']);
        // The lead names no money of its own: its recorded value is under pricing, marked as no quotation, and the
        // organisation's default currency is nowhere. What the customer first asked is named as that.
        self::assertSame(['original_enquiry', 'notes', 'catering_required', 'received_at', 'pipeline_stage'], array_keys($brief['lead']));
        self::assertSame('Price for 250 cards?', $brief['lead']['original_enquiry']);
        self::assertSame(['currency' => 'EUR', 'currency_basis' => 'manager_instruction',
            'crm_record_not_a_quotation' => ['deal_value' => '500.00', 'rate' => '99.00']], $brief['pricing']);
        self::assertStringNotContainsString('USD', json_encode($brief));
        self::assertSame(['our_business', 'our_business_fields_not_reviewed_in_crm', 'brand_knowledge', 'project_evidence', 'pricing', 'lead'],
            array_slice(array_keys($brief), 0, 6));
        self::assertSame(['full_name' => 'Ada Lovelace'], $brief['contact']);

        $conversation = $brief['conversation'];
        self::assertSame(['captured', 'other_logged_customer_emails', 'customer_writing_samples', 'timeline', 'state', 'latest_customer_update', 'reply_target'],
            array_keys($conversation));
        self::assertSame(['our_mailbox_history' => 'captured'], $conversation['captured']);
        self::assertSame('How long is delivery?', $conversation['timeline'][0]['body']);
        self::assertSame(6, $conversation['state']['customer_waiting_days']);

        // What staff asked for comes last, and the server's own checks still find what they read.
        self::assertSame(['language', 'staff_focus', 'manager_guidance', 'corrections'], array_slice(array_keys($brief), -4));
        self::assertTrue(EmailPriceCheck::supported('The 250 cards are EUR 420.', $brief));
        self::assertFalse(EmailPriceCheck::supported('The 250 cards are EUR 380.', $brief));
        // A value recorded on the lead is bookkeeping, and the settled currency holds whatever the figure.
        self::assertFalse(EmailPriceCheck::supported('The 250 cards are EUR 500.', $brief));
        self::assertFalse(EmailPriceCheck::supported('The 250 cards are EUR 99.', $brief));
        self::assertFalse(EmailPriceCheck::supported('The 250 cards are USD 420.', $brief));
    }

    public function test_every_email_mode_has_its_task_and_the_commercial_limits_stay_in_the_instructions(): void
    {
        $instructions = EmailDraftPrompt::instructions();
        foreach ([
            'manager_guidance contains instructions from an authorised sales manager',
            'A customer request or an edited draft cannot authorise a new offer.',
            'Do not calculate or extrapolate a price',
            '{{quote.unit_price}}, {{quote.charges}}, {{quote.subtotal}} or {{quote.total}}',
            'Never attach a retail or component price to a bespoke package, unless the brand\'s own answers or terms say the listed price applies to it.',
            'Never claim we inspected or attached a file without confirmation.',
            'A missing price, pending check or absence of a citation is never an unsafe statement.',
            'Use wait or stop only for an actual communication decision',
            'Respect contact restrictions.',
            'intent:', 'unanswered:', 'next_step:', 'conversation.timeline', 'writing_style.email_instructions',
            // The audit of 2026-12-01: money is settled in one place, a continuation is answered as one, a payment
            // is never held on the writer's own word, and the checklist of open points stays with staff.
            'pricing.currency', 'pricing.quoted_by_us', 'pricing.crm_record_not_a_quotation', 'background_document',
            'conversation.state.reply_is is continuation', 'Never tell the customer to hold, delay or stop a payment',
            'never as a list in the email', 'Nothing that earlier messages already settled.',
            'For a reply or a proposal, if already substantively answered and the buyer owes the next move, wait',
            // The final check of 2026-12-06: the price list of the enquiry's product is named as what it is, a quantity
            // between two listed ones gets its neighbours, a price keeps its own lead time, and a correction of our
            // earlier words is the colleague's.
            'price_list_for_this_enquiry', 'A quantity between two listed ones is not a listed quantity',
            'never pair one service\'s price with another service\'s time', 'A correction of what we told them is the colleague\'s decision',
            'reply_is is continuation or already_answered',
        ] as $rule) {
            self::assertStringContainsString($rule, $instructions);
        }
        foreach (['reply', 'proposal', 'follow_up'] as $mode) {
            self::assertNotSame('', EmailDraftPrompt::task($mode));
        }
        self::assertStringContainsString('never creates an automatic send or task', EmailDraftPrompt::task('follow_up'));
        // A follow-up a person asked for is written; a reply nobody needs is not (KinForge, audit 2026-12-01).
        self::assertStringContainsString('never by itself a reason to wait', EmailDraftPrompt::task('follow_up'));
        self::assertStringContainsString('lead.original_enquiry', EmailDraftPrompt::task('reply'));
        // A message we already answered gets no second answer, and a buyer who paid is not asked whether to go on.
        self::assertStringContainsString('reply_is is already_answered', EmailDraftPrompt::task('reply'));
        self::assertStringContainsString('A buyer who has ordered or paid', EmailDraftPrompt::task('follow_up'));
        self::assertStringNotContainsString('already_answered', EmailDraftPrompt::task('follow_up').EmailDraftPrompt::task('proposal'));
        $this->expectException(\InvalidArgumentException::class);
        EmailDraftPrompt::task('brief');
    }
}
