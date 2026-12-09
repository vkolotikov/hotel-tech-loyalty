<?php

namespace Tests\Feature\CrmWorkspace;

use App\Jobs\GenerateLeadAssistant;
use App\Models\Brand;
use App\Models\KnowledgeDocument;
use App\Services\Crm\CustomerCorrespondence;
use App\Services\Crm\EmailPriceCheck;
use App\Services\Crm\EmailQuestionPlan;
use App\Services\Crm\EmailTermsGuard;
use App\Services\Crm\LeadEmailEvidence;
use App\Services\KnowledgeService;
use App\Support\DocxText;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\Concerns\SetsUpCrmWorkspace;
use Tests\TestCase;
use ZipArchive;

/**
 * The live audit of 1 December 2026, as cases. Each test rebuilds what one audited lead looked like and holds
 * what the assistant is handed and what the server lets through. The leads' own correspondence is not here:
 * the companies' names only say which finding a test stands for.
 */
class EmailAuditRegressionTest extends TestCase
{
    use DatabaseTransactions, SetsUpCrmWorkspace;

    private const PRICES = "100 cards — GBP 249.00 / EUR 292.00\n250 cards — GBP 549.00 / EUR 640.00\nPrices exclude VAT and shipping.";

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpCrmWorkspace();
        // The organisation's own currency is none of the customers': it must never reach a draft by default.
        $this->org->forceFill(['entitled_products' => ['crm_chat'], 'currency' => 'USD'])->save();
        $this->setUpLeadAssistantTables();
        config(['openai.api_key' => 'fake-key-for-the-audit-cases', 'openai.crm_email_search_planner' => false]);
        Http::preventStrayRequests();
        Queue::fake();
        Mail::fake();
    }

    public function test_dronelab_a_uk_enquiry_is_priced_in_pounds_and_a_managers_instruction_reaches_the_revision(): void
    {
        $lead = $this->lead(['notes' => 'What do 100 metal business cards cost?']);
        DB::table('guests')->where('id', DB::table('inquiries')->where('id', $lead)->value('guest_id'))->update(['country' => 'United Kingdom']);
        $this->answer('Metal business card prices', self::PRICES);
        $requests = [];
        $bodies = ['100 metal business cards are USD 249.', '100 metal business cards are £249, excluding VAT and shipping.',
            'The 100 metal cards are GBP 259, excluding VAT and shipping.'];
        Http::fake(['api.openai.com/v1/responses' => function (Request $request) use (&$requests, &$bodies) {
            $requests[] = json_decode($request['input'], true);

            return Http::response($this->provider(['subject' => 'Metal cards', 'body' => array_shift($bodies), 'review_notes' => [], 'email_language' => 'en']));
        }]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->asManager()->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $draft = $this->getJson($path)->assertOk()->assertJsonPath('results.reply.body', '100 metal business cards are £249, excluding VAT and shipping.')
            ->assertJsonPath('results.reply.coverage.currency', 'GBP')->assertJsonPath('results.reply.coverage.currency_basis', 'customer_country')
            ->json('results.reply');

        // Before anything is written the currency is settled, and the organisation's own is nowhere in what the writer reads.
        $this->assertSame('GBP', $requests[0]['pricing']['currency']);
        $this->assertSame('customer_country', $requests[0]['pricing']['currency_basis']);
        $this->assertStringNotContainsString('USD', json_encode(array_diff_key($requests[0], ['corrections' => true])));
        $this->assertArrayNotHasKey('currency', $requests[0]['lead']);
        // The draft in the wrong currency is put right by name, not by another guess.
        $this->assertStringContainsString('This enquiry is priced in GBP.', $requests[1]['corrections'][0]);

        // The manager's instruction for this enquiry reaches the revision and settles the price; it becomes no company answer.
        $instruction = 'Metal only. Offer GBP 259 for the 100 metal cards.';
        $this->postJson($path, ['mode' => 'reply', 'language' => 'en', 'focus' => $instruction, 'revise' => [
            'source_id' => $draft['id'], 'revision' => 0, 'subject' => $draft['subject'], 'body' => $draft['body'],
        ]])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertJsonPath('results.reply.body', 'The 100 metal cards are GBP 259, excluding VAT and shipping.')
            ->assertJsonPath('results.reply.coverage.currency_basis', 'manager_instruction');
        $this->assertSame([$instruction], $requests[2]['manager_guidance']);
        $this->assertCount(3, $requests);
        $this->assertDatabaseMissing('knowledge_items', ['answer' => $instruction]);
        Mail::assertNothingSent();
    }

    public function test_lleggo_the_latest_message_is_answered_as_a_continuation_in_the_currency_we_quoted(): void
    {
        $lead = $this->lead(['brand_id' => $this->brand(23), 'notes' => 'Quote for 300 custom metal cards with our logo.', 'total_value' => 900]);
        $guest = DB::table('inquiries')->where('id', $lead)->value('guest_id');
        $customer = DB::table('guests')->where('id', $guest)->value('email');
        config(['crm_mail.token' => 'fake-crm-mail-token-for-the-audit-cases']);
        $mail = [
            ['Re: Artwork', $customer, 'desk@example.test', now()->subHour(), "Hi, here is the artwork again as a PDF. Let me know if it works.\n\nOn Tue, 24 Nov 2026 at 10:02, Sales <desk@example.test> wrote:\n> Could you resend the artwork? The first file was damaged."],
            ['Re: Artwork', 'desk@example.test', $customer, now()->subDay(), 'Could you resend the artwork? The first file was damaged.'],
            ['Re: Custom metal cards', 'desk@example.test', $customer, now()->subDays(5), "Hi Sam,\n\n300 custom metal cards with logo engraving\nUnit price: AUD 4.20\nTotal: AUD 1,260 including delivery to Sydney.\n\nA 50% deposit confirms the order."],
            ['Custom metal cards', $customer, 'desk@example.test', now()->subDays(6), 'Hi, please quote 300 custom metal cards with our logo. No QR code please.'],
        ];
        $rows = array_map(fn ($row) => ['id' => (string) Str::uuid(), 'subject' => $row[0], 'sent_at' => $row[3]->toISOString(),
            'delivery_state' => $row[1] === $customer ? 'received' : 'sent', 'participants' => ['from' => [$row[1]], 'to' => [$row[2]]], 'body' => $row[4]], $mail);
        $requests = [];
        $hold = 'Please hold the payment until we confirm the proof.';
        $bodies = ["Thanks, the PDF opens fine. $hold We send the proof tomorrow.", 'Thanks, the PDF opens fine. We send the proof tomorrow.',
            "Thanks, the PDF opens fine. $hold We send the proof tomorrow.", "Thanks, the PDF opens fine. $hold We send the proof tomorrow."];
        Http::fake([
            'contacts.hexa-tech.uk/api/integrations/crm-mail/*' => fn (Request $request) => $request['action'] === 'list'
                ? Http::response(['connected' => true, 'messages' => array_map(fn ($row) => array_diff_key($row, ['body' => true]), $rows)])
                : Http::response(['body' => collect($rows)->firstWhere('id', $request['message_id'])['body']]),
            'contacts.hexa-tech.uk/api/integrations/crm-whatsapp/*' => Http::response(['state' => 'not_connected', 'messages' => []]),
            'api.openai.com/v1/responses' => function (Request $request) use (&$requests, &$bodies) {
                $requests[] = json_decode($request['input'], true);

                return Http::response($this->provider(['subject' => 'Re: Artwork', 'body' => array_shift($bodies), 'review_notes' => [], 'email_language' => 'en']));
            },
        ]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->asStaffMember()->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('results.reply.body', 'Thanks, the PDF opens fine. We send the proof tomorrow.')
            ->assertJsonPath('results.reply.coverage.reply_to.subject', 'Re: Artwork')
            ->assertJsonPath('results.reply.coverage.currency', 'AUD')->assertJsonPath('results.reply.coverage.currency_basis', 'our_earlier_quotation');

        $input = $requests[0];
        // The message to answer is their latest one, without the older email quoted under it.
        $this->assertSame('Hi, here is the artwork again as a PDF. Let me know if it works.', $input['conversation']['reply_target']['body']);
        $this->assertSame('continuation', $input['conversation']['state']['reply_is']);
        $this->assertSame('us', $input['conversation']['state']['next_message_owed_by']);
        // Our quotation is kept with what it was for, in its own currency, and nothing names the organisation's.
        $this->assertSame('AUD', $input['pricing']['currency']);
        $this->assertStringContainsString('300 custom metal cards with logo engraving', $input['pricing']['quoted_by_us'][0]['said']);
        $this->assertStringContainsString('Total: AUD 1,260', $input['pricing']['quoted_by_us'][0]['said']);
        $this->assertSame(['deal_value' => '900.00'], $input['pricing']['crm_record_not_a_quotation']);
        $this->assertSame(['currency', 'currency_basis', 'quoted_by_us', 'crm_record_not_a_quotation'], array_keys($input['pricing']));
        $this->assertStringNotContainsString('USD', json_encode($input));
        $this->assertSame(['us', 'customer'], array_slice(array_column($input['conversation']['timeline'], 'from'), -2));
        // What we quoted may be said again; the lead's recorded value and another currency may not.
        $context = ['pricing' => $input['pricing'], 'lead' => [], 'brand_knowledge' => ['answers' => [], 'documents' => []], 'project_evidence' => []];
        $this->assertTrue(EmailPriceCheck::supported('The total remains AUD 1,260 including delivery.', $context));
        $this->assertFalse(EmailPriceCheck::supported('The total is AUD 900.', $context));
        $this->assertFalse(EmailPriceCheck::supported('The total is USD 840.', $context));
        // A budget named in a currency we do not price in does not make it the enquiry's currency.
        $listed = ['brand_knowledge' => ['answers' => [['answer' => self::PRICES]], 'documents' => []], 'project_evidence' => []];
        $this->assertSame(['GBP', 'only_currency_of_our_prices'], array_values(array_slice(\App\Services\Crm\EmailPricing::settle(
            ['pricing' => ['customer_wrote_in' => 'USD'], 'brand_knowledge' => ['answers' => [['answer' => '100 cards — GBP 249.00']], 'documents' => []]]), 0, 2)));
        $this->assertSame(['EUR', 'customer_wrote'], array_values(array_slice(\App\Services\Crm\EmailPricing::settle(['pricing' => ['customer_wrote_in' => 'EUR', 'country_currency' => 'GBP']] + $listed), 0, 2)));
        // With prices in two currencies and the customer's a third, which of ours applies would be a guess: none is stated.
        $this->assertSame([null, 'no_price_for_this_market'], array_values(array_slice(\App\Services\Crm\EmailPricing::settle(['pricing' => ['customer_wrote_in' => 'USD', 'house_currency' => 'USD']] + $listed), 0, 2)));
        $this->assertSame(['AUD', 'recorded_on_lead'], array_values(array_slice(\App\Services\Crm\EmailPricing::settle(['pricing' => ['recorded_on_lead' => 'AUD', 'country_currency' => 'GBP']] + $listed), 0, 2)));

        // Nobody authorised a payment hold: the sentence is sent back once, by name ...
        $this->assertStringContainsString('Nobody authorised a change to payment or agreed terms.', $requests[1]['corrections'][0]);
        $this->assertStringContainsString($hold, $requests[1]['corrections'][0]);
        // ... and when it comes back again it is taken out, the rest of the email kept, and staff told.
        $this->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertJsonPath('results.reply.decision', 'draft')
            ->assertJsonPath('results.reply.body', 'Thanks, the PDF opens fine. We send the proof tomorrow.')
            ->assertJsonPath('results.reply.review_notes.0', trans('crm_email.check_terms'));
        // A manager who says so may have it said.
        $this->assertNull(EmailTermsGuard::sentence($hold, ['manager_guidance' => ['Ask them to hold the payment until the proof is approved.']]));
        $this->assertSame($hold, EmailTermsGuard::sentence("The proof follows. $hold", []));
        // The plain cases in the other languages, and sentences that only look like one.
        foreach (['Bitte warten Sie noch mit der Zahlung.', 'Ne payez pas la facture pour le moment.', 'No pague todavía la factura.',
            'Пока не оплачивайте счёт.', 'We will refund the deposit.', 'We can cancel the order free of charge.', 'We will waive the setup fee.'] as $unauthorised) {
            $this->assertSame($unauthorised, EmailTermsGuard::sentence($unauthorised, []), $unauthorised);
        }
        foreach (['We hold your production slot until the payment arrives.', 'The proof follows once the deposit is paid.',
            'Payment is due before dispatch.', 'We check every file free of charge.', 'Please do not hesitate to send the file.'] as $plain) {
            $this->assertNull(EmailTermsGuard::sentence($plain, []), $plain);
        }
        // The brand's own terms, or the customer asking, stand behind the word.
        $this->assertNull(EmailTermsGuard::sentence('A production fault is refunded in full.', ['brand_knowledge' => ['answers' => [['answer' => 'We refund a production fault.']]]]));
        $this->assertNull(EmailTermsGuard::sentence('I am checking your refund with accounts.', ['conversation' => ['reply_target' => ['body' => 'Can I get a refund?']]]));
        Mail::assertNothingSent();
    }

    public function test_re_en_invest_the_managers_price_stands_and_a_list_price_in_its_place_is_shown_to_staff(): void
    {
        $lead = $this->lead(['notes' => 'We need 300 cards. No QR code and no sample, please. Which chip and which file format?']);
        DB::table('guests')->where('id', DB::table('inquiries')->where('id', $lead)->value('guest_id'))->update(['country' => 'Germany']);
        $this->answer('Metal business card prices', self::PRICES);
        $requests = [];
        $bodies = ['The 300 cards without QR code are EUR 1,637. No sample is included, as you asked.', 'The price for 250 cards is EUR 640.'];
        Http::fake(['api.openai.com/v1/responses' => function (Request $request) use (&$requests, &$bodies) {
            $requests[] = ['instructions' => $request['instructions'], 'input' => json_decode($request['input'], true)];

            return Http::response($this->provider(['subject' => 'Your 300 cards', 'body' => array_shift($bodies), 'email_language' => 'en',
                'unanswered' => ['Chip type', 'File format'], 'review_notes' => ['Ask production which chip fits.']]));
        }]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $confirmed = 'Confirmed: EUR 1,637 for the 300 cards. No QR, no sample.';
        $this->asManager()->postJson($path, ['mode' => 'reply', 'language' => 'en', 'focus' => $confirmed])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('results.reply.body', 'The 300 cards without QR code are EUR 1,637. No sample is included, as you asked.')
            ->assertJsonPath('results.reply.coverage.currency_basis', 'manager_instruction')
            // The open technical points are the colleague's: beside the email, not in it.
            ->assertJsonPath('results.reply.unanswered', ['Chip type', 'File format'])
            ->assertJsonPath('results.reply.review_notes', ['Ask production which chip fits.']);
        $this->assertSame([$confirmed], $requests[0]['input']['manager_guidance']);
        $this->assertStringContainsString('never as a list in the email', $requests[0]['instructions']);
        $this->assertCount(1, $requests);

        // A list price where the manager gave the enquiry its own: allowed by the figures, and said to staff.
        $this->postJson($path, ['mode' => 'reply', 'language' => 'en', 'focus' => $confirmed])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertJsonPath('results.reply.body', 'The price for 250 cards is EUR 640.')
            ->assertJsonPath('results.reply.review_notes.0', trans('crm_email.check_project_price'));
        Mail::assertNothingSent();
    }

    public function test_kinforge_an_answered_enquiry_waits_and_a_follow_up_a_person_asked_for_is_written(): void
    {
        $lead = $this->lead(['notes' => 'Engraved steel cards for the team.']);
        foreach ([['inbound', 'Can you engrave both sides?', 5], ['outbound', 'Yes, both sides are engraved at no extra step. Send the artwork and we return a proof.', 4]] as [$direction, $body, $daysAgo]) {
            DB::table('activities')->insert(['organization_id' => $this->org->id, 'inquiry_id' => $lead, 'brand_id' => $this->brandId,
                'type' => 'email', 'direction' => $direction, 'subject' => 'Steel cards', 'body' => $body, 'occurred_at' => now()->subDays($daysAgo)]);
        }
        $requests = [];
        Http::fake(['api.openai.com/v1/responses' => function (Request $request) use (&$requests) {
            $requests[] = ['instructions' => $request['instructions'], 'input' => json_decode($request['input'], true)];
            $follow = str_contains($request['instructions'], 'FOLLOW-UP');

            return Http::response($this->provider($follow
                ? ['decision' => 'draft', 'subject' => 'Re: Steel cards', 'body' => 'Did the artwork come together? A rough file is enough for the proof.', 'review_notes' => [], 'email_language' => 'en']
                : ['decision' => 'wait', 'reason' => 'We answered on both sides; the artwork is theirs to send.', 'subject' => '', 'body' => '', 'review_notes' => []]));
        }]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->asStaffMember()->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('results.reply.decision', 'wait')->assertJsonPath('results.reply.body', '');
        $state = $requests[0]['input']['conversation']['state'];
        $this->assertSame(['customer', 1, 4], [$state['next_message_owed_by'], $state['our_messages_since_customer_last_wrote'], $state['days_since_our_last_message']]);
        $this->assertSame('Can you engrave both sides?', $requests[0]['input']['conversation']['reply_target']['body']);
        $this->assertStringContainsString('For a reply or a proposal, if already substantively answered and the buyer owes the next move, wait', $requests[0]['instructions']);

        $this->postJson($path, ['mode' => 'follow_up', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertJsonPath('results.follow_up.decision', 'draft')
            ->assertJsonPath('results.follow_up.body', 'Did the artwork come together? A rough file is enough for the proof.');
        $this->assertStringContainsString('never by itself a reason to wait', $requests[1]['instructions']);
        Mail::assertNothingSent();
    }

    public function test_roya_a_follow_up_that_is_due_is_asked_again_when_the_writer_waits_without_a_date(): void
    {
        $history = fn (int $lead, int $lastDaysAgo) => array_map(fn ($row) => DB::table('activities')->insert(['organization_id' => $this->org->id,
            'inquiry_id' => $lead, 'brand_id' => $this->brandId, 'type' => 'email', 'direction' => $row[0], 'subject' => 'Steel cards',
            'body' => $row[1], 'occurred_at' => now()->subDays($row[2])]), [['inbound', 'Please quote 50, 100 and 250 black steel cards.', 33],
            ['outbound', 'Black steel is available brushed or matte. Send the layout and we prepare the proof.', 32],
            ['outbound', 'A sample set shows both finishes, if that helps the choice.', $lastDaysAgo]]);
        $due = $this->lead(['notes' => 'Black steel cards, three quantities.']);
        $history($due, 5);
        $requests = [];
        Http::fake(['api.openai.com/v1/responses' => function (Request $request) use (&$requests) {
            $requests[] = ['instructions' => $request['instructions'], 'input' => json_decode($request['input'], true)];

            return Http::response($this->provider(str_contains($request['instructions'], 'You answered wait')
                ? ['decision' => 'draft', 'subject' => 'Re: Steel cards', 'body' => 'Would one custom sample settle the choice between brushed and matte?', 'review_notes' => [], 'email_language' => 'en']
                : ['decision' => 'wait', 'reason' => 'No additional follow-up was requested.', 'subject' => '', 'body' => '', 'review_notes' => []]));
        }]);
        $path = $this->crmApi("leads/$due/assistant?brand_id=all");
        $this->asStaffMember()->postJson($path, ['mode' => 'follow_up', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        // The dates say a follow-up is due and a person asked for it: the wait is not taken at its word.
        $this->getJson($path)->assertOk()->assertJsonPath('results.follow_up.decision', 'draft')
            ->assertJsonPath('results.follow_up.body', 'Would one custom sample settle the choice between brushed and matte?');
        $this->assertCount(2, $requests);
        $this->assertSame(['number' => 2, 'due' => true], $requests[0]['input']['conversation']['state']['follow_up']);
        $this->assertStringNotContainsString('You answered wait', $requests[0]['instructions']);

        // A day after our last message the same answer stands: nothing is asked twice.
        $early = $this->lead(['notes' => 'Black steel cards, three quantities.'], 'Grace Hopper');
        $history($early, 1);
        $requests = [];
        $path = $this->crmApi("leads/$early/assistant?brand_id=all");
        $this->postJson($path, ['mode' => 'follow_up', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertJsonPath('results.follow_up.decision', 'wait');
        $this->assertCount(1, $requests);
        $this->assertSame(['number' => 2, 'due' => false], $requests[0]['input']['conversation']['state']['follow_up']);
        Mail::assertNothingSent();
    }

    public function test_every_unauthorised_sentence_about_payment_comes_out_whatever_the_writer_reported(): void
    {
        $lead = $this->lead(['notes' => 'When will the cards arrive?']);
        $body = 'We guarantee delivery by Friday. Please hold the payment until we confirm the new invoice. We will refund the deposit you already paid. The proof follows tomorrow.';
        $requests = 0;
        Http::fake(['api.openai.com/v1/responses' => function () use (&$requests, $body) {
            $requests++;

            // The writer owns up to the delivery promise only; asked to correct, it returns the same text.
            return Http::response($this->provider(['subject' => 'Your cards', 'body' => $body, 'review_notes' => [], 'email_language' => 'en',
                'unsafe_statement' => 'We guarantee delivery by Friday.']));
        }]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->asStaffMember()->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $draft = $this->getJson($path)->assertOk()->json('results.reply');
        $this->assertSame(2, $requests);
        $this->assertSame('The proof follows tomorrow.', $draft['body']);
        $this->assertContains(trans('crm_email.check_terms', [], 'en'), $draft['review_notes']);
        Mail::assertNothingSent();
    }

    public function test_re_en_invest_a_long_draft_that_lists_many_open_points_gets_a_note_and_a_short_one_none(): void
    {
        $open = ['VAT and import charges', 'Carrier and transit', 'Carton sizes', 'Quotation validity', 'Payment stages'];
        $long = implode(' ', array_fill(0, 45, 'The corrected proof follows with the points listed.'));
        $bodies = [$long, 'The corrected proof follows on Thursday with the delivered total.'];
        Http::fake(['api.openai.com/v1/responses' => function () use (&$bodies, $open) {
            return Http::response($this->provider(['subject' => 'Your order', 'body' => array_shift($bodies), 'unanswered' => $open,
                'review_notes' => [], 'email_language' => 'en']));
        }]);
        $note = trans('crm_email.check_open_points', [], 'en');
        foreach ([true, false] as $index => $expected) {
            $lead = $this->lead(['notes' => 'Please confirm the delivered quotation.'], 'Buyer '.$index);
            $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
            $this->asStaffMember()->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
            $this->runLatest();
            $draft = $this->getJson($path)->assertOk()->json('results.reply');
            $this->assertCount(5, $draft['unanswered']);
            $this->assertSame($expected, in_array($note, $draft['review_notes'], true));
        }
    }

    public function test_a_file_the_customer_says_they_sent_is_named_to_the_writer_and_to_staff_as_unseen(): void
    {
        $requests = [];
        $waits = false;
        Http::fake(['api.openai.com/v1/responses' => function (Request $request) use (&$requests, &$waits) {
            $requests[] = ['instructions' => $request['instructions'], 'input' => json_decode($request['input'], true)];

            return Http::response($this->provider($waits
                ? ['decision' => 'wait', 'reason' => 'They are checking the size with their printer.', 'subject' => '', 'body' => '',
                    'review_notes' => ['Ask the studio whether the PDF opened.', 'Check the proof queue.', 'Look at the size they named.']]
                : ['subject' => 'Re: Steel cards', 'body' => 'Thanks, we have the file and are checking it for the proof.', 'review_notes' => [], 'email_language' => 'en']));
        }]);
        $note = trans('crm_email.check_attachment', [], 'en');
        foreach ([['Here is the artwork again as a PDF. Let me know if it works.', true], ['Thanks. When will the proof be ready?', false]] as $index => [$theirs, $expected]) {
            $lead = $this->lead(['notes' => 'Steel cards with our logo.'], 'Buyer '.$index);
            foreach ([['outbound', 'Please send the logo as a vector file.', 2], ['inbound', $theirs, 1]] as [$direction, $body, $daysAgo]) {
                DB::table('activities')->insert(['organization_id' => $this->org->id, 'inquiry_id' => $lead, 'brand_id' => $this->brandId,
                    'type' => 'email', 'direction' => $direction, 'subject' => 'Steel cards', 'body' => $body, 'occurred_at' => now()->subDays($daysAgo)]);
            }
            $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
            $this->asStaffMember()->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
            $this->runLatest();
            $draft = $this->getJson($path)->assertOk()->json('results.reply');
            $this->assertSame($theirs, $requests[$index]['input']['conversation']['reply_target']['body']);
            $this->assertSame($expected, $requests[$index]['input']['conversation']['state']['unseen_attachment'] ?? false);
            $this->assertSame($expected, in_array($note, $draft['review_notes'], true));
            $this->assertSame($expected, $draft['coverage']['unseen_attachment'] ?? false);
        }
        // The owner's own rule (2026-12-05): a file is not said to have arrived or been looked at unless that is confirmed.
        $this->assertStringContainsString('do not ask for it again, do not say what it shows and do not confirm that it arrived or was looked at', $requests[0]['instructions']);

        // The note is a draft's: it says "before this goes out". A wait sends nothing (the final check of 2026-12-07:
        // the note stood on three waits of 31 results; beside three notes of the writer's own it takes the place of one),
        // and the record stays.
        $waits = true;
        $lead = $this->lead(['notes' => 'Steel cards with our logo.'], 'Buyer who waits');
        DB::table('activities')->insert(['organization_id' => $this->org->id, 'inquiry_id' => $lead, 'brand_id' => $this->brandId,
            'type' => 'email', 'direction' => 'inbound', 'subject' => 'Steel cards', 'body' => 'Here is the artwork again as a PDF. We will come back about the size.', 'occurred_at' => now()->subDay()]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->asStaffMember()->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $waiting = $this->getJson($path)->assertOk()->assertJsonPath('results.reply.decision', 'wait')->json('results.reply');
        $this->assertTrue($waiting['coverage']['unseen_attachment']);
        $this->assertSame(['Ask the studio whether the PDF opened.', 'Check the proof queue.', 'Look at the size they named.'], $waiting['review_notes']);
    }

    public function test_an_enquiry_through_the_brands_site_for_a_market_without_prices_is_given_no_price_from_another_markets_list(): void
    {
        // A training brand with a site in Latvia and a price list for its London courses only (live, 2026-12-05).
        $this->answer('How much is a private lecture?', 'A private lecture at our London studio costs £450 for up to three hours.');
        $this->answer('Who leads the training?', 'Every session is led by a practising consultant.');
        $requests = [];
        Http::fake(['api.openai.com/v1/responses' => function (Request $request) use (&$requests) {
            $requests[] = json_decode($request['input'], true);

            return Http::response($this->provider(['subject' => 'Private lecture', 'body' => 'A private lecture costs £450 for up to three hours. Which date would suit you?',
                'review_notes' => [], 'email_language' => 'en']));
        }]);
        $draft = function (string $site, string $name) use (&$requests): array {
            $requests = [];
            $lead = $this->lead(['source' => 'website_form · '.$site, 'currency' => 'EUR', 'total_value' => 0, 'notes' => 'How much is a private lecture?'], $name);
            $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
            $this->asStaffMember()->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
            $this->runLatest();

            return $this->getJson($path)->assertOk()->json('results.reply');
        };

        $latvian = $draft('academy-example.lv', 'Monta Liepa');
        // Settled from the brand's whole price list, whatever the search returned: no currency, and the reason named.
        $this->assertSame([null, 'no_price_for_this_market'], [$latvian['coverage']['currency'], $latvian['coverage']['currency_basis']]);
        $this->assertStringNotContainsString('450', $latvian['subject'].$latvian['body']);
        $this->assertStringContainsString('Which date would suit you?', $latvian['body']);
        $this->assertContains(trans('crm_email.check_market', ['market' => 'EUR', 'listed' => 'GBP'], 'en'), $latvian['review_notes']);
        // The writer is told to state no amount, without a currency it could reach for; the correction says the same.
        $this->assertStringContainsString('another market', $requests[0]['pricing']['no_price_for_this_market']);
        $this->assertArrayNotHasKey('market_conflict', $requests[0]['pricing']);
        $this->assertArrayNotHasKey('listed_currencies', $requests[0]['pricing']);
        $this->assertStringContainsString('State no amount at all', $requests[1]['corrections'][0]);
        // No mailbox is linked for this brand, and that is not said of the customer's address.
        $this->assertSame('not_connected', $requests[0]['conversation']['captured']['our_mailbox_history']);
        $this->assertTrue($requests[0]['contact']['email_address_on_record']);

        // The same question through the brand's UK site is answered from that list, in its currency.
        $uk = $draft('academy-example.co.uk', 'Philip Marsh');
        $this->assertSame(['GBP', 'customer_country'], [$uk['coverage']['currency'], $uk['coverage']['currency_basis']]);
        $this->assertStringContainsString('£450', $uk['body']);
        $this->assertCount(1, $requests);
    }

    public function test_a_customer_outside_every_listed_currency_is_quoted_by_hand_and_a_european_one_in_euros(): void
    {
        $listed = ['brand_knowledge' => ['answers' => [], 'documents' => []]];
        $settled = fn (array $pricing) => array_values(array_slice(\App\Services\Crm\EmailPricing::settle(['pricing' => $pricing + ['listed_currencies' => ['GBP', 'EUR', 'USD'], 'house_currency' => 'USD']] + $listed), 0, 2));
        // Australia: none of our three currencies is theirs, and the house's dollars are not an answer (owner: "by hand").
        $this->assertSame([null, 'no_price_for_this_market'], $settled(['customer_country' => 'AU', 'country_currency' => 'AUD']));
        // A Czech or a Danish customer is quoted from the euro list.
        $this->assertSame(['EUR', 'customer_region'], $settled(['customer_country' => 'CZ', 'country_currency' => 'CZK']));
        $this->assertSame(['EUR', 'customer_region'], $settled(['customer_country' => 'DK', 'country_currency' => 'DKK']));
        // Nothing known about the customer: the house currency, when we price in it, as before.
        $this->assertSame(['USD', 'house_currency'], $settled([]));
        // A brand with one currency quotes it to a customer from anywhere.
        $one = fn (array $pricing) => array_values(array_slice(\App\Services\Crm\EmailPricing::settle(['pricing' => $pricing + ['listed_currencies' => ['GBP']]] + $listed), 0, 2));
        $this->assertSame(['GBP', 'only_currency_of_our_prices'], $one(['customer_country' => 'AU', 'country_currency' => 'AUD']));
        // …unless the enquiry came through its own site for another market.
        $this->assertSame([null, 'no_price_for_this_market'], $one(['customer_country' => 'LV', 'country_currency' => 'EUR', 'enquiry_site_currency' => 'EUR']));
        // What we already quoted, or a manager's word, settles it whatever the market.
        $this->assertSame(['GBP', 'manager_instruction'], array_values(array_slice(\App\Services\Crm\EmailPricing::settle(['pricing' => ['listed_currencies' => ['GBP'], 'enquiry_site_currency' => 'EUR'],
            'manager_guidance' => ['Quote the London course: GBP 450.']] + $listed), 0, 2)));
    }

    public function test_a_reseller_answer_tagged_with_volume_discount_stays_out_of_an_ordinary_buyers_draft(): void
    {
        // The live library's own rows (2026-12-02): the reseller answer carries "volume discount" among its keywords.
        DB::table('knowledge_items')->insert(['organization_id' => $this->org->id, 'brand_id' => $this->brandId, 'is_active' => true,
            'question' => 'What direct-order reseller discounts and minimums do you publish?', 'keywords' => json_encode(['reseller', 'wholesale', 'volume discount', 'MOQ']),
            'answer' => 'Partners get 5% from order two and 10% when annual purchases exceed EUR 5,000.']);
        $this->answer('How long does production take?', 'Through-cut and embossed production starts from 50 cards and takes 20 to 25 working days.');
        $this->answer('Do you offer wholesale or bulk discounts?', 'Larger runs cost less per card: see the quantity steps in the price list.');
        $knowledge = app(KnowledgeService::class);
        $brand = Brand::findOrFail($this->brandId);
        $found = fn (string $request, array $phrases) => array_column($knowledge->forSalesQuestions($brand, EmailQuestionPlan::searches($request, '', $phrases))['answers'], 'question');

        $buyer = $found('What is the price for 50 cards with the through-cut, and the minimum?', ['through-cut minimum quantity 50 cards', 'bulk discount']);
        $this->assertContains('How long does production take?', $buyer);
        $this->assertContains('Do you offer wholesale or bulk discounts?', $buyer);
        $this->assertNotContains('What direct-order reseller discounts and minimums do you publish?', $buyer);
        // The buyer who asks as a reseller is told.
        $this->assertContains('What direct-order reseller discounts and minimums do you publish?',
            $found('We are a reseller. What discounts and minimums apply to direct orders?', ['reseller discounts and minimums']));
    }

    public function test_a_market_forms_euro_gives_way_to_the_customers_country_and_still_comes_before_the_house_currency(): void
    {
        // Our prices exist in three currencies and the organisation's own is USD (setUp).
        $listed = ['brand_knowledge' => ['answers' => [['answer' => "100 cards — GBP 249.00 / EUR 292.00 / USD 337.00\nPrices exclude VAT."]], 'documents' => []]];
        $settled = function (?string $country, string $name) use ($listed): array {
            $lead = \App\Models\Inquiry::findOrFail($this->lead(['currency' => 'EUR', 'total_value' => 0, 'notes' => 'Market: Spain. 22 metal cards.'], $name));
            DB::table('guests')->where('id', $lead->guest_id)->update(['country' => $country, 'email' => strtolower(str_replace(' ', '.', $name)).'@example.org', 'phone' => null]);
            $lead->unsetRelation('guest');

            return \App\Services\Crm\EmailPricing::settle(['pricing' => \App\Services\Crm\EmailPricing::evidence($lead, $lead->guest, $this->org, [], [], [])] + $listed);
        };
        // The lead's own currency reaches the writer only as a payment's: without one, the payment record names none.
        $unpaid = \App\Models\Inquiry::findOrFail($this->lead(['currency' => 'EUR', 'notes' => 'Cards.'], 'Unpaid Buyer'));
        $this->assertArrayNotHasKey('currency', LeadEmailEvidence::collect($unpaid, Brand::findOrFail($this->brandId), $this->org)['recorded_fulfillment']);
        $paid = \App\Models\Inquiry::findOrFail($this->lead(['currency' => 'EUR', 'paid_amount' => 120, 'notes' => 'Cards.'], 'Paid Buyer'));
        $this->assertSame('EUR', LeadEmailEvidence::collect($paid, Brand::findOrFail($this->brandId), $this->org)['recorded_fulfillment']['currency']);
        // A lead from a market's own form carries EUR and nothing about the country: it is not priced in the house's dollars.
        $form = $settled(null, 'Maria Lopez');
        $this->assertSame(['EUR', 'recorded_on_lead'], [$form['currency'], $form['currency_basis']]);
        $this->assertArrayNotHasKey('lead_default_currency', $form);
        // The same EUR beside a customer known to be in the UK is the intake's default and gives way.
        $uk = $settled('United Kingdom', 'Ryan Hill');
        $this->assertSame(['GBP', 'customer_country'], [$uk['currency'], $uk['currency_basis']]);
    }

    public function test_the_customers_latest_unanswered_email_is_the_one_to_answer_whatever_the_sync_marked(): void
    {
        $theirs = fn (array $row) => $row['from'] === 'customer';
        $row = fn (string $from, string $subject, string $at, ?string $status = null) => array_filter(
            ['from' => $from, 'subject' => $subject, 'sent_at' => $at, 'reply_status' => $status]);
        // The sync still marks the old quotation thread; the artwork came after it ran.
        $lagging = [$row('customer', 'Re: Artwork', '2026-11-30T09:00:00Z'), $row('us', 'Re: Artwork', '2026-11-29T09:00:00Z'),
            $row('customer', 'Re: Quote', '2026-11-20T09:00:00Z', 'needs_reply')];
        $this->assertSame('Re: Artwork', CustomerCorrespondence::toAnswer($lagging, $theirs)['subject']);
        // Their latest was answered, an older question in another thread was not.
        $answered = [$row('us', 'Re: Artwork', '2026-11-30T12:00:00Z'), $row('customer', 'Re: Artwork', '2026-11-30T09:00:00Z'),
            $row('customer', 'Delivery address', '2026-11-28T09:00:00Z')];
        $this->assertSame('Delivery address', CustomerCorrespondence::toAnswer($answered, $theirs)['subject']);
        // Everything answered: their latest stands, and the conversation's state says we already replied.
        $this->assertSame('Re: Artwork', CustomerCorrespondence::toAnswer(array_slice($answered, 0, 2), $theirs)['subject']);
        // Without dates the list is newest first.
        $undated = [['from' => 'us', 'subject' => 'Re: Proof'], ['from' => 'customer', 'subject' => 'Proof'], ['from' => 'customer', 'subject' => 'Invoice']];
        $this->assertSame('Invoice', CustomerCorrespondence::toAnswer($undated, $theirs)['subject']);
        $this->assertNull(CustomerCorrespondence::toAnswer([['from' => 'us', 'subject' => 'Hello']], $theirs));
    }

    public function test_a_word_file_with_a_logo_is_read_and_a_background_document_supports_no_price(): void
    {
        $path = storage_path('app/public/audit-'.Str::random(8).'.docx');
        @mkdir(dirname($path), 0777, true);
        $this->docx($path);
        try {
            // A logo saved as EMF stopped the whole file from being read; a deleted price was read as text.
            $text = DocxText::read($path);
            $this->assertSame("Company information\nQuantity | Price\n100 cards | EUR 292\n\nStandard production takes 10 working days.\nMinimum order 50 cards.\nCurrent terms apply.", $text);
            $this->assertStringNotContainsString('EUR 199', $text);
            // The server's guess at upload called the archive a zip: the file's name still says what it is.
            $doc = KnowledgeDocument::create(['organization_id' => $this->org->id, 'brand_id' => $this->brandId, 'file_name' => 'Company info.docx',
                'file_path' => '/storage/'.basename($path), 'mime_type' => 'application/zip', 'size_bytes' => filesize($path), 'processing_status' => 'failed']);
            app(KnowledgeService::class)->processDocument($doc);
            $this->assertSame(['completed', $text], [$doc->refresh()->processing_status, $doc->extracted_text]);
        } finally {
            @unlink($path);
        }

        // Until a manager says otherwise, a document that had never been readable is background once it is read.
        DB::table('knowledge_documents')->where('id', $doc->id)->update(['processing_status' => 'failed', 'reference_only' => false]);
        (require database_path('migrations/2026_12_01_150000_add_reference_only_to_knowledge_documents.php'))->up();
        $this->assertTrue((bool) DB::table('knowledge_documents')->where('id', $doc->id)->value('reference_only'));

        DB::table('knowledge_documents')->where('id', $doc->id)->update(['processing_status' => 'completed',
            'extracted_text' => 'Company history. In 2023 the price for 100 cards was EUR 199 and delivery took 21 days.']);
        $current = KnowledgeDocument::create(['organization_id' => $this->org->id, 'brand_id' => $this->brandId, 'file_name' => 'Price list.txt',
            'file_path' => 'prices.txt', 'mime_type' => 'text/plain', 'processing_status' => 'completed',
            'extracted_text' => 'Price list. 100 cards cost EUR 292 excluding VAT.']);
        $lead = $this->lead(['notes' => 'What is the price for 100 cards?']);
        $seen = null;
        Http::fake(['api.openai.com/v1/responses' => function (Request $request) use (&$seen) {
            $seen = json_decode($request['input'], true);

            return Http::response($this->provider(['subject' => 'Cards', 'body' => 'The 100 cards are EUR 292 excluding VAT.', 'review_notes' => [], 'email_language' => 'en']));
        }]);
        $api = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->asStaffMember()->postJson($api, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($api)->assertOk()->assertJsonPath('results.reply.coverage.knowledge_documents', 2)
            ->assertJsonPath('results.reply.body', 'The 100 cards are EUR 292 excluding VAT.');
        // Both documents reach the writer, each named for what it is.
        $kinds = array_column($seen['brand_knowledge']['documents'], 'kind', 'title');
        $this->assertSame(['Company info.docx' => 'background_document', 'Price list.txt' => 'brand_document'], $kinds);
        $this->assertTrue(EmailPriceCheck::supported('The 100 cards are EUR 292.', $seen));
        $this->assertFalse(EmailPriceCheck::supported('The 100 cards are EUR 199.', $seen));
        // The website's assistant is told the same about the passage it is handed.
        $chat = app(KnowledgeService::class)->getKnowledgeContext('price for 100 cards', $this->org->id, $this->brandId, false);
        $this->assertStringContainsString('From background document "Company info.docx" (history and marketing', $chat);
        $this->assertStringContainsString('From document "Price list.txt":', $chat);

        // A manager says which a document is.
        $url = $this->adminApi('knowledge/documents/'.$current->id);
        $this->asStaffMember()->putJson($url, ['reference_only' => true])->assertForbidden();
        $this->asManager()->putJson($url, ['reference_only' => true])->assertOk()->assertJsonPath('reference_only', true);
        $this->putJson($url, [])->assertUnprocessable();
        $this->assertTrue($current->refresh()->reference_only);
    }

    public function test_an_ordinary_card_enquiry_is_not_crowded_with_reseller_membership_and_profile_answers(): void
    {
        foreach ([
            ['Metal business card prices', self::PRICES],
            ['Production time for metal cards', 'Metal cards leave production 7 to 10 working days after the proof is approved.'],
            ['Shipping to the UK', 'UK orders ship by DHL Express and arrive 2 to 3 working days after dispatch.'],
            ['Reseller programme', 'Resellers buy cards at wholesale price lists after approval. Reseller orders start at 500 cards.'],
            ['Reseller discounts', 'Approved resellers receive a 5% discount from the second order of cards.'],
            ['Referral commission', 'Partners earn 10% commission on referred card orders.'],
            ['Membership cards for clubs', 'Membership cards are plastic cards with a number and barcode for gyms. Prices start at 500 cards.'],
            ['Digital profile plans', 'The digital business card profile costs GBP 8.00 per profile per month. Each profile links to cards.'],
            ['School lunch cards', 'School lunch cards are sold to schools in packs of 100 cards.'],
            ['Minimum order', 'The minimum order is 50 metal cards.'],
        ] as [$question, $answer]) {
            $this->answer($question, $answer);
        }
        $brand = Brand::findOrFail($this->brandId);
        $knowledge = app(KnowledgeService::class);
        $request = 'Hello, could you tell me the price for 200 metal business cards with our logo and how long delivery to Leeds takes?';
        $phrases = ['Metal business card prices 200 cards', 'Production time for metal cards', 'Shipping to the UK', 'Minimum order'];
        $found = array_column($knowledge->forSalesQuestions($brand, EmailQuestionPlan::searches($request, '', $phrases))['answers'], 'question');
        sort($found);
        $this->assertSame(['Metal business card prices', 'Minimum order', 'Production time for metal cards', 'Shipping to the UK'], $found);
        // The pooled search this replaces for a planned enquiry matched "cards" in every answer.
        $this->assertContains('Reseller programme', array_column($knowledge->forSales($request, $brand)['answers'], 'question'));

        // A buyer who asks about reselling is still told about the programme.
        $partner = array_column($knowledge->forSalesQuestions($brand, EmailQuestionPlan::searches(
            'We are a reseller. What is the wholesale price for 500 metal cards and is there a discount?', '', ['Reseller programme wholesale price', 'Reseller discounts']))['answers'], 'question');
        $this->assertContains('Reseller programme', $partner);
        $this->assertContains('Reseller discounts', $partner);

        // With the topics planned, the draft is searched topic by topic, whatever the length of the enquiry.
        config(['openai.crm_email_search_planner' => true]);
        $lead = $this->lead(['notes' => $request]);
        $seen = null;
        Http::fake(['api.openai.com/v1/responses' => function (Request $http) use (&$seen, $phrases) {
            if ($http['text']['format']['name'] === 'crm_email_search') {
                return Http::response($this->provider(['phrases' => $phrases]));
            }
            $seen = json_decode($http['input'], true);

            return Http::response($this->provider(['subject' => 'Metal cards', 'body' => 'Production takes 7 to 10 working days.', 'review_notes' => [], 'email_language' => 'en']));
        }]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->asStaffMember()->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('results.reply.coverage.knowledge_answers', 4);
        $sent = array_column($seen['brand_knowledge']['answers'], 'question');
        foreach (['Reseller programme', 'Reseller discounts', 'Referral commission', 'Membership cards for clubs', 'Digital profile plans', 'School lunch cards'] as $unrelated) {
            $this->assertNotContains($unrelated, $sent);
        }
    }

    public function test_a_message_that_continues_a_conversation_is_searched_for_what_it_asks_and_no_more(): void
    {
        config(['openai.crm_email_search_planner' => true]);
        $this->answer('Artwork files', 'Send vector artwork as AI, PDF or SVG.');
        $this->answer('Metal business card prices', self::PRICES);
        $lead = $this->lead(['notes' => 'Quote for 300 metal cards.']);
        foreach ([['inbound', 'Please quote 300 metal cards.', 6], ['outbound', 'The 300 cards are EUR 1,900. Please send the artwork.', 5],
            ['inbound', 'Here is the artwork again as a PDF.', 0]] as [$direction, $body, $daysAgo]) {
            DB::table('activities')->insert(['organization_id' => $this->org->id, 'inquiry_id' => $lead, 'brand_id' => $this->brandId,
                'type' => 'email', 'direction' => $direction, 'subject' => 'Metal cards', 'body' => $body, 'occurred_at' => now()->subDays($daysAgo)->subHour()]);
        }
        $plan = $seen = null;
        Http::fake(['api.openai.com/v1/responses' => function (Request $http) use (&$plan, &$seen) {
            if ($http['text']['format']['name'] === 'crm_email_search') {
                $plan = $http;

                // Whatever comes back, a continuation takes three phrases at most.
                return Http::response($this->provider(['phrases' => ['Artwork files', 'PDF artwork', 'Proof', 'Metal business card prices', 'Minimum order']]));
            }
            $seen = json_decode($http['input'], true);

            return Http::response($this->provider(['subject' => 'Re: Metal cards', 'body' => 'Thanks, the PDF arrived. The proof follows tomorrow.', 'review_notes' => [], 'email_language' => 'en']));
        }]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->asStaffMember()->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('results.reply.body', 'Thanks, the PDF arrived. The proof follows tomorrow.')
            ->assertJsonPath('results.reply.coverage.currency', 'EUR');
        $this->assertTrue(json_decode($plan['input'], true)['conversation_continues']);
        $this->assertStringContainsString('When conversation_continues is true', $plan['instructions']);
        $this->assertSame('Here is the artwork again as a PDF.', $seen['conversation']['reply_target']['body']);
        $this->assertSame('continuation', $seen['conversation']['state']['reply_is']);
        $this->assertStringContainsString('EUR 1,900', $seen['pricing']['quoted_by_us'][0]['said']);
    }

    public function test_a_proposal_recovers_an_omitted_batch_offer_and_keeps_the_customers_words_separate(): void
    {
        $lead = $this->lead(['notes' => 'Please quote individually printed badges, with unit and batch pricing.']);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $source = 'Customer: We expect 20–40 badges a month. Our budget was EUR 180.';
        $instruction = 'Final price: 496eur for 80 badges. Shipping is included. Ask for the event date.';
        $good = 'The 80 badges are EUR 496 in total (EUR 6.20 each), including shipping. What is the event date?';
        $seen = [];
        Http::fake(['api.openai.com/v1/responses' => function (Request $request) use (&$seen, $good) {
            $seen[] = json_decode($request['input'], true);

            return Http::response($this->provider(['subject' => 'Printed badges', 'body' => count($seen) === 1
                ? 'I will confirm the unit price and the total for your badges.' : $good, 'review_notes' => [], 'email_language' => 'en']));
        }]);

        $this->asManager()->postJson($path, ['mode' => 'proposal', 'language' => 'en', 'focus' => $instruction,
            'source_message' => $source])->assertAccepted();
        $this->runLatest();
        $draft = $this->getJson($path)->assertOk()->assertJsonPath('results.proposal.body', $good)->json('results.proposal');
        $this->assertCount(2, $seen);
        $this->assertSame([$instruction], $seen[0]['manager_guidance']);
        $this->assertSame($source, $seen[0]['conversation']['pasted_correspondence']);
        $this->assertSame('6.2', $seen[0]['pricing']['manager_offer']['unit_equivalent']);
        $this->assertStringContainsString('final offer', implode(' ', $seen[1]['corrections']));
        $this->assertFalse(EmailPriceCheck::supported('The price is EUR 180.', $seen[0]));

        $this->postJson($path, ['mode' => 'proposal', 'language' => 'en', 'focus' => 'Make the greeting warmer.',
            'revise' => ['source_id' => $draft['id'], 'revision' => 0, 'subject' => $draft['subject'], 'body' => $draft['body']]])->assertAccepted();
        $this->runLatest();
        $this->assertSame($source, $seen[2]['conversation']['pasted_correspondence']);
        $this->getJson($path)->assertJsonPath('results.proposal.body', $good);
        $this->assertCount(3, $seen);
        Mail::assertNothingSent();
    }

    public function test_a_staff_directed_search_keeps_only_the_requested_topics_with_a_local_fallback(): void
    {
        $request = 'Our customer is a reseller. Can we quote the badges including delivery?';
        $context = 'Older discussion of logo and packaging options.';
        $plan = EmailQuestionPlan::searches($request, $context, ['Badge dimensions'], plannedOnly: true);
        $this->assertSame(['Badge dimensions'], array_column($plan['questions'], 'need'));
        $this->assertTrue($plan['partner_purchase']);
        $fallback = EmailQuestionPlan::searches($request, $context);
        $this->assertContains($context, array_column($fallback['questions'], 'need'));
    }

    private function answer(string $question, string $answer): void
    {
        DB::table('knowledge_items')->insert(['organization_id' => $this->org->id, 'brand_id' => $this->brandId,
            'question' => $question, 'answer' => $answer, 'is_active' => true]);
    }

    /** A second brand with its own mailbox connected (the bridge's default one), as the cards brand has in production. */
    private function brand(int $id): int
    {
        $id = DB::table('brands')->insertGetId(['id' => $id, 'organization_id' => $this->org->id, 'name' => 'Cards brand', 'slug' => 'cards-brand',
            'widget_token' => (string) Str::uuid(), 'created_at' => now(), 'updated_at' => now()]);
        $this->connectMailbox($id);

        return $id;
    }

    private function runLatest(): void
    {
        $this->app->call([Queue::pushed(GenerateLeadAssistant::class)->last(), 'handle']);
    }

    private function provider(array $result): array
    {
        return ['status' => 'completed', 'usage' => ['input_tokens' => 2000, 'output_tokens' => 200],
            'output' => [['type' => 'message', 'content' => [['type' => 'output_text', 'text' => json_encode($result, JSON_THROW_ON_ERROR)]]]]];
    }

    /** A Word file as a company's information sheet has it: a logo in a vector format, a table, a content control, a tracked deletion. */
    private function docx(string $path): void
    {
        $ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:v="urn:schemas-microsoft-com:vml"';
        $p = fn (string $text) => '<w:p><w:r><w:t xml:space="preserve">'.$text.'</w:t></w:r></w:p>';
        $cell = fn (string $text) => '<w:tc>'.$p($text).'</w:tc>';
        $logo = '<w:p><w:r><w:drawing><wp:inline><wp:extent cx="1" cy="1"/><wp:docPr id="1" name="Logo"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="logo"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId5"/></pic:blipFill><pic:spPr/></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
        $box = '<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:inline><wp:extent cx="1" cy="1"/><wp:docPr id="2" name="Box"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:txbx><w:txbxContent>'.$p('Minimum order 50 cards.').'</w:txbxContent></wps:txbx></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></mc:Choice><mc:Fallback><w:pict><v:textbox><w:txbxContent>'.$p('Minimum order 50 cards.').'</w:txbxContent></v:textbox></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>';
        $body = $p('Company information').$logo
            .'<w:tbl><w:tr>'.$cell('Quantity').$cell('Price').'</w:tr><w:tr>'.$cell('100 cards').$cell('EUR 292').'</w:tr></w:tbl>'
            .'<w:sdt><w:sdtPr><w:alias w:val="Lead time"/></w:sdtPr><w:sdtContent>'.$p('Standard production takes 10 working days.').'</w:sdtContent></w:sdt>'
            .$box
            .'<w:p><w:r><w:t>Current terms apply.</w:t></w:r><w:del w:id="2" w:author="a"><w:r><w:delText> Old price EUR 199.</w:delText></w:r></w:del></w:p>';
        $zip = new ZipArchive();
        $zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE);
        $zip->addFromString('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="emf" ContentType="image/x-emf"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
        $zip->addFromString('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
        $zip->addFromString('word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.emf"/></Relationships>');
        $zip->addFromString('word/media/image1.emf', "\x01\x00\x00\x00".str_repeat("\x00", 200));
        $zip->addFromString('word/document.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document '.$ns.'><w:body>'.$body.'<w:sectPr/></w:body></w:document>');
        $zip->close();
    }
}
