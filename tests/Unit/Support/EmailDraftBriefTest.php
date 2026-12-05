<?php

namespace Tests\Unit\Support;

use App\Services\Crm\EmailDraftBrief;
use App\Services\Crm\EmailDraftPrompt;
use App\Services\Crm\EmailPriceCheck;
use PHPUnit\Framework\TestCase;

final class EmailDraftBriefTest extends TestCase
{
    private const NOW = '2026-12-01T12:00:00Z';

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
        $this->expectException(\InvalidArgumentException::class);
        EmailDraftPrompt::task('brief');
    }
}
