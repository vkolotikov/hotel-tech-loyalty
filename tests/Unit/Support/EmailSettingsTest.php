<?php

namespace Tests\Unit\Support;

use App\Services\AiUsageService;
use App\Services\Crm\EmailDraftBrief;
use App\Services\Crm\EmailDraftPrompt;
use App\Services\Crm\EmailPriceCheck;
use App\Services\Crm\EmailSettings;
use App\Services\Crm\LeadAssistantWriter;
use PHPUnit\Framework\TestCase;

/**
 * A brand's email settings, where each is turned into what it does: the sentences the writer reads, the
 * instructions it is given, the state of a follow-up, the amounts the price check lets through, and the two
 * things done to a finished draft. The endpoint and the provider request are in the feature test of the same name.
 */
final class EmailSettingsTest extends TestCase
{
    private const NOW = '2026-12-05T12:00:00Z';

    private const ALL = ['model' => 'gpt-6.2-astra', 'effort' => 'xhigh', 'speed' => 'standard', 'length' => 'detailed', 'formality' => 'friendly',
        'greeting' => 'first_name', 'language' => 'lv', 'price_policy' => 'link_only', 'follow_up_after_days' => 7, 'open_points_named' => 2,
        'closing_line' => 'Speak soon.', 'always_mention' => 'Our portfolio: https://example.test/work', 'never_say' => ['unfortunately', 'ASAP']];

    public function test_a_brand_at_its_defaults_adds_nothing_to_what_the_writer_is_handed_or_told(): void
    {
        self::assertSame([], EmailSettings::words([]));
        self::assertSame([], EmailSettings::words(EmailSettings::DEFAULTS));
        self::assertSame(EmailDraftPrompt::instructions(), EmailDraftPrompt::instructions(EmailSettings::DEFAULTS));
        self::assertStringNotContainsString('email_settings', EmailDraftPrompt::instructions());
        self::assertStringContainsString('With up to three entries in unanswered, name them together in that sentence. With more, name the two or three that decide the purchase and say the rest come with the next thing we send',
            EmailDraftPrompt::instructions());
        self::assertStringNotContainsString('{{open_points}}', EmailDraftPrompt::instructions().EmailDraftPrompt::instructions(self::ALL));
        self::assertStringNotContainsString('{{email_settings}}', EmailDraftPrompt::instructions().EmailDraftPrompt::instructions(self::ALL));

        $input = $this->input();
        self::assertSame(json_encode(EmailDraftBrief::from($input, strtotime(self::NOW))),
            json_encode(EmailDraftBrief::from($input + ['email_settings' => EmailSettings::DEFAULTS], strtotime(self::NOW))));
        // The defaults are the writer as it was before there were settings.
        self::assertSame(['model' => LeadAssistantWriter::EMAIL_MODEL, 'effort' => 'high', 'speed' => 'fast', 'follow_up_after_days' => EmailDraftBrief::FOLLOW_UP_AFTER_DAYS],
            array_intersect_key(EmailSettings::DEFAULTS, array_flip(['model', 'effort', 'speed', 'follow_up_after_days'])));
        self::assertSame('priority', EmailSettings::TIERS[EmailSettings::DEFAULTS['speed']]);
    }

    public function test_each_switch_is_a_sentence_for_the_writer_and_never_a_code(): void
    {
        $words = EmailSettings::words(self::ALL);
        self::assertSame(['length', 'tone', 'greeting', 'language', 'prices', 'always_mention', 'never_say', 'closing_line'], array_keys($words));
        self::assertStringContainsString('Write 220–350 words.', $words['length']);
        self::assertStringContainsString('Never go over 350 words.', $words['length']);
        self::assertStringContainsString('warm, friendly tone', $words['tone']);
        self::assertStringContainsString('by first name', $words['greeting']);
        self::assertStringContainsString('Write the email in Latvian, whatever language the customer writes in', $words['language']);
        self::assertStringContainsString('State no list price in the email', $words['prices']);
        self::assertStringEndsWith('Our portfolio: https://example.test/work', $words['always_mention']);
        self::assertSame('Never use these words or phrases: "unfortunately"; "ASAP".', $words['never_say']);
        self::assertStringEndsWith('"Speak soon."', $words['closing_line']);
        foreach (['first_name', 'link_only', 'detailed', 'xhigh', 'gpt-6.2-astra', 'standard'] as $code) {
            self::assertStringNotContainsString($code, json_encode($words));
        }
        // The model, its effort and speed, the follow-up's days and the open points are not style: they act elsewhere.
        self::assertSame([], EmailSettings::words(['model' => 'gpt-6.2-astra', 'effort' => 'low', 'speed' => 'standard', 'follow_up_after_days' => 9, 'open_points_named' => 1]));
        foreach (['formal' => 'Write formally', 'neutral' => 'neutral business tone'] as $formality => $said) {
            self::assertStringContainsString($said, EmailSettings::words(['formality' => $formality])['tone']);
        }
        self::assertStringContainsString('never guess a title', EmailSettings::words(['greeting' => 'title_surname'])['greeting']);
        self::assertStringContainsString('State no amount at all', EmailSettings::words(['price_policy' => 'manager_only'])['prices']);
        self::assertSame([60, 120, 350, null], [EmailSettings::LENGTHS['brief'][0], EmailSettings::wordLimit(['length' => 'brief']),
            EmailSettings::wordLimit(self::ALL), EmailSettings::wordLimit(EmailSettings::DEFAULTS)]);
    }

    public function test_the_settings_rank_after_the_companys_instructions_and_before_the_lessons(): void
    {
        $brief = EmailDraftBrief::from($this->input() + ['email_settings' => [...EmailSettings::DEFAULTS, ...self::ALL], 'email_lessons' => ['Lead with the price.']], strtotime(self::NOW));
        self::assertSame(['email_instructions', 'brand_voice', 'email_settings', 'lessons_from_corrections'], array_keys($brief['writing_style']));
        self::assertSame(EmailSettings::words(self::ALL), $brief['writing_style']['email_settings']);
        // The settings themselves, with their codes, stay on the server: only their words are handed over.
        self::assertArrayNotHasKey('email_settings', $brief);
        self::assertArrayNotHasKey('policy', $brief['pricing']);
        self::assertSame(['language', 'staff_focus'], array_slice(array_keys($brief), -2));

        $told = EmailDraftPrompt::instructions(self::ALL);
        self::assertStringContainsString('including length, greeting and layout. email_settings are switches the company set: they hold over every default here and over lessons_from_corrections; where email_instructions says otherwise, email_instructions wins. lessons_from_corrections are what a manager corrected',
            $told);
        // The sentence is said once, and only to a brand whose settings say something to the writer.
        self::assertSame(1, substr_count($told, 'email_settings'));
        self::assertStringNotContainsString('email_settings', EmailDraftPrompt::instructions(['effort' => 'low', 'open_points_named' => 2]));
    }

    public function test_the_instructions_name_as_many_open_points_as_the_brand_chose(): void
    {
        $rest = 'and say the rest come with the next thing we send, the proof or the quotation: the full list is unanswered, for the colleague.';
        foreach ([
            1 => 'With one entry in unanswered, name it in that sentence. With more, name the one that decides the purchase',
            2 => 'With up to two entries in unanswered, name them together in that sentence. With more, name the two that decide the purchase',
            3 => 'With up to three entries in unanswered, name them together in that sentence. With more, name the two or three that decide the purchase',
        ] as $named => $sentence) {
            $told = EmailDraftPrompt::instructions(['open_points_named' => $named]);
            self::assertStringContainsString('one sentence says what is still being confirmed. '.$sentence.' '.$rest, $told);
            self::assertSame($named === 3, str_contains($told, 'two or three'));
        }
        // A number outside the setting's range is no instruction of its own.
        self::assertSame(EmailDraftPrompt::instructions(), EmailDraftPrompt::instructions(['open_points_named' => 7]));
    }

    public function test_a_follow_up_is_due_after_the_brands_own_number_of_days(): void
    {
        $now = strtotime(self::NOW);
        $timeline = [['at' => '2026-11-28T10:00:00Z', 'channel' => 'email', 'from' => 'customer'], ['at' => '2026-12-01T10:00:00Z', 'channel' => 'email', 'from' => 'us']];
        // Our last message is four days old.
        self::assertTrue(EmailDraftBrief::state($timeline, [], null, $now)['follow_up']['due']);
        self::assertTrue(EmailDraftBrief::state($timeline, [], null, $now, null, 4)['follow_up']['due']);
        self::assertFalse(EmailDraftBrief::state($timeline, [], null, $now, null, 5)['follow_up']['due']);
        self::assertTrue(EmailDraftBrief::state($timeline, [], null, $now, null, 2)['follow_up']['due']);

        $input = $this->input();
        $input['conversation']['recent_matched_emails'] = [
            ['direction' => 'from_customer', 'subject' => 'Cards', 'sent_at' => '2026-11-28T10:00:00Z', 'body' => 'How long is delivery?'],
            ['direction' => 'to_customer', 'subject' => 'Re: Cards', 'sent_at' => '2026-12-01T10:00:00Z', 'body' => 'Five working days.'],
        ];
        self::assertTrue(EmailDraftBrief::from($input, $now)['conversation']['state']['follow_up']['due']);
        self::assertFalse(EmailDraftBrief::from($input + ['email_settings' => ['follow_up_after_days' => 14]], $now)['conversation']['state']['follow_up']['due']);
    }

    public function test_the_price_policy_decides_which_amounts_an_email_may_state(): void
    {
        $context = fn (?string $policy, ?array $quote = null) => [
            'pricing' => array_filter(['currency' => 'GBP', 'currency_basis' => 'customer_country', 'policy' => $policy,
                'quoted_by_us' => [['said' => '100 cards are GBP 249, as discussed.']]]),
            'brand_knowledge' => ['answers' => [['id' => 'faq-1', 'question' => 'Prices', 'answer' => '250 cards — GBP 549.00']], 'documents' => []],
            'project_evidence' => ['approved_quote' => $quote, 'reviewed_brand_terms' => null],
            'manager_guidance' => ['Offer GBP 230 for 100 cards.'],
            'lead' => ['notes' => 'Approved price GBP 200 for the reorder.'],
        ];
        $said = ['list' => 'The 250 cards are GBP 549.', 'lead_note' => 'The reorder is GBP 200.', 'quoted' => 'As quoted, 100 cards are GBP 249.',
            'manager' => 'We can offer GBP 230 for 100 cards.', 'none' => 'The price page has every size; the proof follows tomorrow.', 'unknown' => 'The cards are GBP 111.'];
        $allowed = fn (array $context) => array_keys(array_filter($said, fn (string $sentence) => EmailPriceCheck::supported($sentence, $context)));

        // Where nothing was set the check is what it was: every supported source, and never a figure from nowhere.
        self::assertSame(['list', 'lead_note', 'quoted', 'manager', 'none'], $allowed($context(null)));
        self::assertSame($allowed($context(null)), $allowed($context('state_supported')));
        // No list price: what we already told this customer and a manager's figure stand, an email without an amount passes.
        self::assertSame(['quoted', 'manager', 'none'], $allowed($context('link_only')));
        // No amount at all, unless a manager's comment for this enquiry gives it.
        self::assertSame(['manager', 'none'], $allowed($context('manager_only')));

        // The approved quote's own figures are stated under every policy, and nothing beside them.
        $quote = ['status' => 'valid', 'currency' => 'GBP', 'tax_basis' => 'unspecified', 'unit_price' => '2.10', 'charges' => '0', 'subtotal' => '210', 'total' => '252', 'scope' => '100 cards'];
        foreach ([null, 'link_only', 'manager_only'] as $policy) {
            self::assertTrue(EmailPriceCheck::supported('The total is GBP 252.', $context($policy, $quote)), (string) $policy);
            self::assertFalse(EmailPriceCheck::supported($said['list'], $context($policy, $quote)), (string) $policy);
            self::assertFalse(EmailPriceCheck::supported($said['quoted'], $context($policy, $quote)), (string) $policy);
        }
        // A payment the record holds is acknowledged with its amount, except where only a manager may name one.
        $paid = fn (?string $policy) => array_replace_recursive($context($policy), ['project_evidence' => ['recorded_fulfillment' => ['payment_status' => 'paid', 'paid_amount' => '100', 'currency' => 'GBP']]]);
        foreach ([[null, true], ['link_only', true], ['manager_only', false]] as [$policy, $stated]) {
            self::assertSame($stated, EmailPriceCheck::supported('We have received your payment of GBP 100.', $paid($policy)), (string) $policy);
            self::assertTrue(EmailPriceCheck::supported('We have received your payment, thank you.', $paid($policy)), (string) $policy);
        }

        // After a quote expired, what we quoted still stands, except where only a manager may name an amount.
        $expired = ['status' => 'expired'] + $quote;
        self::assertSame(['quoted', 'manager', 'none'], $allowed($context(null, $expired)));
        self::assertSame(['quoted', 'manager', 'none'], $allowed($context('link_only', $expired)));
        self::assertSame(['manager', 'none'], $allowed($context('manager_only', $expired)));
    }

    public function test_a_phrase_is_found_as_written_and_the_closing_line_is_added_once(): void
    {
        $settings = ['never_say' => ['unfortunately', 'cheap', 'do not hesitate', 'ASAP', 'к сожалению'], 'closing_line' => 'Looking forward to your reply.'];
        self::assertSame(['unfortunately', 'do not hesitate', 'ASAP'], EmailSettings::bannedIn("Unfortunately the cheaper finish is out.\nDo not\nhesitate to ask, we answer asap.", $settings));
        self::assertSame(['cheap', 'к сожалению'], EmailSettings::bannedIn('К сожалению, a cheap card bends.', $settings));
        self::assertSame([], EmailSettings::bannedIn('Send the artwork and we return a proof.', $settings));
        self::assertSame([], EmailSettings::bannedIn('Unfortunately, no.', EmailSettings::DEFAULTS));

        self::assertSame("Send the artwork.\n\nLooking forward to your reply.", EmailSettings::closed('Send the artwork.', $settings));
        self::assertSame("Send the artwork.\n\nLooking forward to your reply.", EmailSettings::closed("Send the artwork.\n\nlooking forward to your reply.\n", $settings));
        self::assertSame('Send the artwork.', EmailSettings::unclosed("Send the artwork.\n\nLooking forward to your reply.", $settings));
        self::assertSame('Send the artwork.', EmailSettings::unclosed('Send the artwork.', $settings));
        // A brand without a closing line leaves the body as it came, to the byte; nothing is added to an empty draft.
        self::assertSame("Send the artwork. \n", EmailSettings::closed("Send the artwork. \n", EmailSettings::DEFAULTS));
        self::assertSame("Send the artwork. \n", EmailSettings::unclosed("Send the artwork. \n", EmailSettings::DEFAULTS));
        self::assertSame('', EmailSettings::closed('', $settings));
        self::assertSame("Send the artwork.\n\nLooking forward to your reply.", EmailSettings::closed("Send the artwork. \n", $settings));
        self::assertSame('Looking forward to your reply.', EmailSettings::closed('Looking forward to your reply.', $settings));
    }

    public function test_the_models_offered_are_priced_text_models_the_email_request_can_be_sent_to(): void
    {
        // A change to the price catalogue that changes what a brand may choose is meant to be seen here.
        self::assertSame(['gpt-6.2-sol', 'gpt-5.6-terra', 'gpt-5.6-luna', 'gpt-6.2-astra'], EmailSettings::capable());
        self::assertSame(LeadAssistantWriter::EMAIL_MODEL, EmailSettings::capable()[0]);
        foreach (EmailSettings::capable() as $model) {
            self::assertArrayHasKey('input', AiUsageService::MODEL_PRICING[$model], $model);
            self::assertArrayHasKey('output', AiUsageService::MODEL_PRICING[$model], $model);
        }
        // Not an embedding, a voice model, another provider's model, nor the older ids the chat's picker leaves out.
        foreach (['text-embedding-3-small', 'gpt-realtime', 'claude-sonnet-5-5', 'gemini-3.5-flash-lite', 'gpt-4.1-mini', 'gpt-4o', 'gpt-5', 'gpt-5-mini'] as $model) {
            self::assertNotContains($model, EmailSettings::capable());
        }
    }

    private function input(): array
    {
        return [
            'language' => 'en', 'staff_focus' => '',
            'lead' => ['notes' => 'Cards for the team.', 'received_at' => '2026-11-25T11:00:00Z'],
            'pricing' => ['currency' => 'EUR', 'currency_basis' => 'customer_country', 'policy' => 'link_only'],
            'contact' => ['full_name' => 'Ada Lovelace'],
            'conversation' => ['recent_matched_emails' => [['direction' => 'from_customer', 'subject' => 'Cards', 'sent_at' => '2026-11-25T11:00:00Z', 'body' => 'How long is delivery?']],
                'email_capture_state' => 'captured', 'recent_activities' => [], 'recent_chat_messages' => [], 'recent_whatsapp_messages' => [], 'verified_latest' => [],
                'reply_target' => ['channel' => 'email', 'body' => 'How long is delivery?'], 'latest_customer_update' => null],
            'our_business' => ['name' => 'Studio', 'voice' => 'Warm and brief', 'email_instructions' => 'Lead with the answer'],
            'brand_knowledge' => ['answers' => [], 'documents' => []],
            'project_evidence' => ['approved_quote' => null],
        ];
    }
}
