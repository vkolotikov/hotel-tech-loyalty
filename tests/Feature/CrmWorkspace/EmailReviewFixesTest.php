<?php

namespace Tests\Feature\CrmWorkspace;

use App\Jobs\GenerateLeadAssistant;
use App\Models\Brand;
use App\Models\CrmMailConnection;
use App\Models\Guest;
use App\Models\Inquiry;
use App\Services\Crm\AssistantEmailText;
use App\Services\Crm\CustomerCorrespondence;
use App\Services\Crm\EmailPriceCheck;
use App\Services\Crm\EmailPricing;
use App\Services\Crm\EmailQuestionPlan;
use App\Services\Crm\MailConnections;
use App\Services\Integrations\CrmMail;
use App\Services\KnowledgeService;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use ReflectionMethod;
use Tests\Concerns\SetsUpCrmWorkspace;
use Tests\TestCase;

/**
 * The fixes after the live audit of 1 December 2026 (docs/crm-email-codex-brief.md, items 2, 3 and 7 to 15) where
 * they need the mailbox reader, the lead's record or the knowledge library. The pure rules are held by
 * tests/Unit/Support/EmailReviewFixesTest.php. Companies' names say which finding a case stands for; no
 * customer's correspondence is here.
 */
class EmailReviewFixesTest extends TestCase
{
    use DatabaseTransactions, SetsUpCrmWorkspace;

    private const PRICES = "100 cards — GBP 249.00 / EUR 292.00\n250 cards — GBP 549.00 / EUR 640.00\nPrices exclude VAT and shipping.";

    /** The mailbox the bridge answers from: headers for a list, a body by id. */
    private array $mailbox = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpCrmWorkspace();
        // The organisation's own currency is none of the customers': it must never reach a draft by default.
        $this->org->forceFill(['entitled_products' => ['crm_chat'], 'currency' => 'USD'])->save();
        $this->setUpLeadAssistantTables();
        config(['openai.api_key' => 'fake-key-for-the-review-cases', 'openai.crm_email_search_planner' => false,
            'crm_mail.token' => 'fake-crm-mail-token-for-the-review-cases']);
        Http::preventStrayRequests();
        Queue::fake();
        Mail::fake();
    }

    public function test_lleggo_our_quotation_deep_in_a_long_thread_is_read_and_settles_the_currency(): void
    {
        $lead = $this->lead(['brand_id' => $this->brand(23), 'notes' => 'Quote for custom metal cards with our logo.']);
        $guest = Guest::findOrFail(DB::table('inquiries')->where('id', $lead)->value('guest_id'));
        $guest->forceFill(['email' => 'buyer@lleggo.test'])->save();
        [$customer, $desk, $builder] = ['buyer@lleggo.test', 'desk@cards.test', 'no-reply@builder.cards.test'];
        $quotation = "Hi,\n\nCustom metal cards with logo engraving, delivered to Sydney:\n100 cards: AUD 620\n300 cards: AUD 1,260\n500 cards: AUD 1,850\n\nA 50% deposit confirms the order.";
        // 24 messages, newest first: their latest, three automated builder emails in other threads, then the
        // thread itself, in which our quotation is the sixth-newest message of ours.
        $mail = [
            ['Re: Custom metal cards', $customer, $desk, 'Hi, here is the artwork again as a PDF. Let me know if it works.'],
            ['Payment reminder for your order', $builder, $customer, "Your order is waiting for payment.\nOrder total: GBP 512.40 including VAT."],
            ['Payment reminder for your order', $builder, $customer, "Your order is waiting for payment.\nOrder total: GBP 512.40 including VAT."],
            ['Your saved quote', $builder, $customer, "You saved a quote in the card builder.\n100 metal cards\nTotal: GBP 512.40 including VAT."],
        ];
        foreach (range(1, 10) as $number) {
            $mail[] = ['Re: Custom metal cards', $desk, $customer, $number === 6 ? $quotation : "Our note $number about the artwork and the finish."];
            $mail[] = ['Re: Custom metal cards', $customer, $desk, "Their note $number about the logo and the finish."];
        }
        $rows = [];
        foreach ($mail as $age => [$subject, $from, $to, $body]) {
            $rows[] = ['id' => (string) Str::uuid(), 'subject' => $subject, 'sent_at' => now()->subHours(1 + 6 * $age)->toISOString(),
                'delivery_state' => $from === $customer ? 'received' : 'sent', 'participants' => ['from' => [$from], 'to' => [$to]], 'body' => $body];
        }
        $this->assertCount(24, $rows);
        $read = [];
        $requests = [];
        Http::fake([
            'contacts.hexa-tech.uk/api/integrations/crm-mail/*' => function (Request $request) use ($rows, &$read) {
                if ($request['action'] === 'list') {
                    return Http::response(['connected' => true, 'total' => 24, 'messages' => array_map(fn ($row) => array_diff_key($row, ['body' => true]), $rows)]);
                }
                $read[] = $request['message_id'];

                return Http::response(['body' => collect($rows)->firstWhere('id', $request['message_id'])['body']]);
            },
            'contacts.hexa-tech.uk/api/integrations/crm-whatsapp/*' => Http::response(['state' => 'not_connected', 'messages' => []]),
            'api.openai.com/v1/responses' => function (Request $request) use (&$requests, &$body) {
                $requests[] = json_decode($request['input'], true);

                return Http::response($this->provider(['subject' => 'Re: Custom metal cards', 'body' => $body, 'review_notes' => [], 'email_language' => 'en']));
            },
        ]);
        $body = 'Thanks, the PDF opens fine. We send the proof tomorrow.';
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->asStaffMember()->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('results.reply.body', 'Thanks, the PDF opens fine. We send the proof tomorrow.')
            ->assertJsonPath('results.reply.coverage.emails', 16)->assertJsonPath('results.reply.coverage.history_limited', true)
            ->assertJsonPath('results.reply.coverage.currency', 'AUD')->assertJsonPath('results.reply.coverage.currency_basis', 'our_earlier_quotation');

        // Sixteen bodies were read: the message to answer first, then ours in its thread, the quotation among them.
        $this->assertCount(16, $read);
        $this->assertSame($rows[0]['id'], $read[0]);
        $this->assertContains($rows[14]['id'], array_slice($read, 1, 8));
        $this->assertSame($quotation, $rows[14]['body']);
        // The writer is told the staff quotation, in its currency, and nothing of the builder's order.
        $pricing = $requests[0]['pricing'];
        $this->assertSame(['AUD', 'our_earlier_quotation'], [$pricing['currency'], $pricing['currency_basis']]);
        $this->assertStringContainsString('300 cards: AUD 1,260', $pricing['quoted_by_us'][0]['said']);
        $this->assertStringNotContainsString('GBP', json_encode($pricing));
        $this->assertArrayNotHasKey('quoted_elsewhere', $pricing);
        $this->assertArrayNotHasKey('quoted_in_other_threads', $pricing);
        // The builder's figure is for staff, and only when it matters: a draft that states no price says nothing of it,
        // one that restates our quotation is shown that another figure exists in another currency.
        $note = 'Another message of ours to this customer names a figure in another currency (GBP 512.4)';
        $this->assertSame([], array_filter($this->getJson($path)->json('results.reply.review_notes'), fn ($line) => str_contains($line, 'another currency')));
        $body = 'Thanks, the PDF opens fine. As quoted, 100 cards are AUD 620.';
        $this->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $priced = $this->getJson($path)->assertJsonPath('results.reply.body', $body)->json('results.reply.review_notes');
        // (The customer's message says a file came with it, so the note about the attachment stands beside it.)
        $this->assertCount(1, array_filter($priced, fn ($line) => str_starts_with($line, $note)));
        $this->assertContains(trans('crm_email.check_attachment', [], 'en'), $priced);

        // What the reader hands on, and what is settled from it: the other thread's figure is named for staff.
        $history = app(CrmMail::class)->assistantHistory($guest, $this->mailboxOf(23));
        $this->assertSame('captured', $history['state']);
        $this->assertSame([16, 13, 3], [count($history['messages']), count(array_filter(array_column($history['messages'], 'same_thread'))),
            count(array_filter($history['messages'], fn ($row) => $row['same_thread'] === false))]);
        $this->assertSame(['from_customer', 'to_customer', 'to_customer', 'to_customer'], array_slice(array_column($history['messages'], 'direction'), 0, 4));
        $evidence = EmailPricing::evidence(Inquiry::findOrFail($lead), $guest, $this->org, AssistantEmailText::messages($history['messages']), [], []);
        $settled = EmailPricing::settle(['pricing' => $evidence, 'brand_knowledge' => ['answers' => [['answer' => self::PRICES]], 'documents' => []]]);
        $this->assertSame(['AUD', 'our_earlier_quotation'], [$settled['currency'], $settled['currency_basis']]);
        $this->assertCount(1, $settled['quoted_by_us']);
        $this->assertSame(['at', 'channel', 'said'], array_keys($settled['quoted_elsewhere'][0]));
        $this->assertStringContainsString('GBP 512.40', $settled['quoted_elsewhere'][0]['said']);
        $context = ['pricing' => $settled, 'lead' => [], 'brand_knowledge' => ['answers' => [], 'documents' => []], 'project_evidence' => []];
        $this->assertTrue(EmailPriceCheck::supported('The 300 cards remain AUD 1,260.', $context));
        $this->assertFalse(EmailPriceCheck::supported('Your order total is GBP 512.40.', $context));
        Mail::assertNothingSent();
    }

    public function test_a_reply_to_all_from_the_customers_colleague_is_neither_our_quotation_nor_our_answer(): void
    {
        $lead = $this->lead(['brand_id' => $this->brand(23), 'notes' => 'Quote for 500 printed cards.']);
        $guest = Guest::findOrFail(DB::table('inquiries')->where('id', $lead)->value('guest_id'));
        $guest->forceFill(['email' => 'buyer@acme-events.test'])->save();
        [$customer, $colleague, $desk] = ['buyer@acme-events.test', 'Finance <finance@acme-events.test>', 'desk@cards.test'];
        $rows = [];
        foreach ([
            ['Re: Printed cards', $colleague, [$desk, $customer], 'Another supplier offered us £1,100 for the same 500 cards.'],
            ['Re: Printed cards', $customer, [$desk], 'Could you send the proof this week?'],
            ['Re: Printed cards', $desk, [$customer], "500 printed cards\nTotal: £1,250 excluding VAT."],
            ['Printed cards', $customer, [$desk], 'Please quote 500 printed cards.'],
        ] as $age => [$subject, $from, $to, $body]) {
            $rows[] = ['id' => (string) Str::uuid(), 'subject' => $subject, 'sent_at' => now()->subHours(1 + 5 * $age)->toISOString(),
                'delivery_state' => $from === $desk ? 'sent' : 'received', 'participants' => ['from' => [$from], 'to' => $to], 'body' => $body];
        }
        $this->mailbox = $rows;
        $this->fakeMailbox();
        $history = app(CrmMail::class)->assistantHistory($guest, $this->mailboxOf(23));
        $this->assertSame(['other', 'from_customer', 'to_customer', 'from_customer'], array_column($history['messages'], 'direction'));
        // Their latest message is still the one to answer: the colleague's reply to all answered nothing.
        $this->assertSame('Re: Printed cards', $history['reply_to']);
        $target = CustomerCorrespondence::forDraft(AssistantEmailText::messages($history['messages']), [], [], [])['reply_target'];
        $this->assertSame('Could you send the proof this week?', $target['body']);
        // Only what we wrote is what we quoted.
        $evidence = EmailPricing::evidence(Inquiry::findOrFail($lead), $guest, $this->org, AssistantEmailText::messages($history['messages']), [], []);
        $this->assertCount(1, $evidence['quoted_by_us']);
        $this->assertStringContainsString('£1,250', $evidence['quoted_by_us'][0]['said']);
        $context = ['pricing' => EmailPricing::settle(['pricing' => $evidence]), 'lead' => [], 'brand_knowledge' => ['answers' => [], 'documents' => []], 'project_evidence' => []];
        $this->assertTrue(EmailPriceCheck::supported('The total stays £1,250 excluding VAT.', $context));
        $this->assertFalse(EmailPriceCheck::supported('We can match £1,100.', $context));

        // Before we ever wrote: a colleague's message that also goes outside their company is not ours either.
        $this->mailbox = array_values(array_diff_key($rows, [2 => true]));
        $this->assertSame(['other', 'from_customer', 'from_customer'], array_column(app(CrmMail::class)->assistantHistory($guest, $this->mailboxOf(23))['messages'], 'direction'));

        // Who a sender is, case by case.
        $direction = new ReflectionMethod(CrmMail::class, 'direction');
        $row = fn (string $from, array $to, array $cc = []) => ['participants' => ['from' => [$from], 'to' => $to, 'cc' => $cc]];
        $of = fn (array $message, array $team = [], bool $elsewhere = false, string $address = 'buyer@acme-events.test') => $direction->invoke(app(CrmMail::class), $message, $address, $team, $elsewhere);
        // We and the customer may share a mail domain: with nothing that tells us apart, the message stays ours.
        $this->assertSame('to_customer', $of($row('desk@acme-events.test', [$customer])));
        // Once we are seen writing from another domain, a sender at the customer's own is their colleague.
        $this->assertSame('other', $of($row('finance@acme-events.test', [$customer]), [], true));
        // A sender the sync verified is ours wherever they write from, and so is their company's domain.
        $this->assertSame('to_customer', $of($row('desk@acme-events.test', [$customer, 'boss@elsewhere.test']), ['desk@acme-events.test'], true));
        $this->assertSame('to_customer', $of($row('sales@cards.test', [$customer]), ['desk@cards.test'], true));
        // Anybody else who writes to one of us as well as to the customer is not us, whatever their address.
        $this->assertSame('other', $of($row('partner@freight.test', [$customer], ['desk@cards.test']), ['desk@cards.test'], true));
        $this->assertSame('other', $of($row('friend@gmail.com', ['buyer@gmail.com', 'desk@cards.test']), ['desk@cards.test'], true, 'buyer@gmail.com'));
        // Two addresses at a mailbox provider are not colleagues, and our own automated mail from another domain is ours.
        $this->assertSame('to_customer', $of($row('desk.cards@gmail.com', ['buyer@gmail.com']), [], true, 'buyer@gmail.com'));
        $this->assertSame('to_customer', $of($row('no-reply@builder.cards.test', [$customer]), ['desk@cards.test'], true));
        // The customer in copy is addressed too; a message that does not name them at all is nobody's side.
        $this->assertSame('to_customer', $of($row('desk@cards.test', ['finance@acme-events.test'], [$customer]), [], true));
        $this->assertSame('other', $of($row('desk@cards.test', ['finance@acme-events.test']), [], true));
        $this->assertSame('from_customer', $of($row('Buyer <buyer@acme-events.test>', ['desk@cards.test'])));
    }

    public function test_a_budget_line_is_not_our_quotation_and_a_long_quotation_keeps_its_total(): void
    {
        $lead = Inquiry::findOrFail($this->lead(['notes' => 'Quote for printed cards.']));
        $ours = fn (string $body, string $at = '2026-11-01T09:00:00Z') => ['direction' => 'to_customer', 'sent_at' => $at, 'subject' => 'Re: Cards', 'body' => $body];
        $evidence = fn (array $emails, array $activities = []) => EmailPricing::evidence($lead, null, $this->org, $emails, [], $activities);
        $euros = ['brand_knowledge' => ['answers' => [['answer' => '100 cards — EUR 292.00']], 'documents' => []]];

        // Our own "I understand your budget is £2,000" settled pounds over a list in euros.
        $budget = $evidence([$ours('I understand your budget is £2,000. We will come back with two options.')]);
        $this->assertArrayNotHasKey('quoted_by_us', $budget);
        $this->assertSame('EUR', EmailPricing::settle(['pricing' => $budget] + $euros)['currency']);
        $logged = $evidence([], [['kind' => 'email', 'direction' => 'outbound', 'at' => '2026-11-01T09:00:00Z', 'body' => 'Another supplier quoted you £1,100, as you say. We cannot match that.']]);
        $this->assertArrayNotHasKey('quoted_by_us', $logged);
        // A budget beside our own price leaves the price, and a product called "budget" is still a product.
        $both = $evidence([$ours("Your budget is £2,000. For 500 cards our price is £1,900 excluding VAT.\nThe budget range starts at £1,450.")]);
        $this->assertSame("For 500 cards our price is £1,900 excluding VAT.\nThe budget range starts at £1,450.", $both['quoted_by_us'][0]['said']);

        // An itemised quotation of 800 characters was cut in the middle of its total.
        $items = implode("\n", array_map(fn ($n) => sprintf('Item %02d — engraved metal card with a matt finish, set of 100: £%d.00', $n, 100 + $n), range(1, 10)));
        $quotation = "Hi Sam,\n\nYour quotation for the event:\n$items\nSubtotal: £1,325.00\nTotal including VAT: £1,590.00\n\nValid for 30 days.";
        $this->assertGreaterThan(780, mb_strlen($quotation));
        $said = $evidence([$ours($quotation)])['quoted_by_us'][0]['said'];
        $this->assertStringStartsWith("Your quotation for the event:\nItem 01 — ", $said);
        $this->assertStringEndsWith("Subtotal: £1,325.00\nTotal including VAT: £1,590.00", $said);
        $context = ['pricing' => EmailPricing::settle(['pricing' => $evidence([$ours($quotation)])]), 'lead' => [], 'brand_knowledge' => ['answers' => [], 'documents' => []], 'project_evidence' => []];
        $this->assertTrue(EmailPriceCheck::supported('As quoted, the total is £1,590.00 including VAT.', $context));
        $this->assertFalse(EmailPriceCheck::supported('The total is GBP 1.', $context));
        $this->assertFalse(EmailPriceCheck::supported('The total is £1,59.', $context));

        // One longer than a passage keeps what it is for and, whole, its last priced lines.
        $long = implode("\n", array_map(fn ($n) => sprintf('Item %02d — engraved metal card with a matt finish, set of 100: £%d.00', $n, 100 + $n), range(1, 40)));
        $said = $evidence([$ours("Hi Sam,\nYour quotation for the event:\n$long\nSubtotal: £4,820.00\nTotal including VAT: £5,784.00")])['quoted_by_us'][0]['said'];
        $this->assertLessThanOrEqual(1200, mb_strlen($said));
        $this->assertStringStartsWith("Hi Sam,\nYour quotation for the event:\n[…]\nItem ", $said);
        $this->assertStringEndsWith("Item 40 — engraved metal card with a matt finish, set of 100: £140.00\nSubtotal: £4,820.00\nTotal including VAT: £5,784.00", $said);
        foreach (explode("\n", $said) as $line) {
            $this->assertTrue($line === '[…]' || str_contains("Hi Sam,\nYour quotation for the event:\n$long\nSubtotal: £4,820.00\nTotal including VAT: £5,784.00", $line), $line);
        }
        // A paragraph written on one line is cut between sentences, never inside a figure.
        $paragraph = 'Hi Sam, '.implode(' ', array_map(fn ($n) => "Option $n is the engraved metal card in a set of 100 at £".(100 + $n).'.00 before tax.', range(1, 30))).' The total for everything is £3,465.00.';
        $said = $evidence([$ours($paragraph)])['quoted_by_us'][0]['said'];
        $this->assertLessThanOrEqual(1200, mb_strlen($said));
        $this->assertStringEndsWith('The total for everything is £3,465.00.', $said);
        $this->assertSame([], array_diff(EmailPriceCheck::amountsIn($said), EmailPriceCheck::amountsIn($paragraph)));

        // What the customer wrote: English words are no currency, and their own pounds are.
        $theirs = fn (string $body) => $evidence([['direction' => 'from_customer', 'sent_at' => '2026-11-02T09:00:00Z', 'subject' => 'Cards', 'body' => $body]]);
        $this->assertArrayNotHasKey('customer_wrote_in', $theirs('Could you try 2 versions?'));
        $this->assertSame('GBP', $theirs('We need all 3 sizes. Our budget is £2,000.')['customer_wrote_in']);
        $this->assertSame('EUR', $theirs('our budget is around 2000 eur')['customer_wrote_in']);
    }

    public function test_a_currency_nobody_chose_on_the_lead_does_not_outrank_the_customers_country(): void
    {
        $listed = ['brand_knowledge' => ['answers' => [['answer' => self::PRICES]], 'documents' => []]];
        $settled = function (array $record) use ($listed): array {
            $lead = $this->lead($record + ['notes' => 'What do 100 cards cost?']);
            DB::table('guests')->where('id', DB::table('inquiries')->where('id', $lead)->value('guest_id'))->update(['country' => 'United Kingdom']);
            $lead = Inquiry::findOrFail($lead);

            return EmailPricing::settle(['pricing' => EmailPricing::evidence($lead, $lead->guest, $this->org, [], [], [])] + $listed);
        };
        // The intake writes EUR and a value of nought when none is sent: a UK customer was quoted in euros.
        $default = $settled(['currency' => 'EUR', 'total_value' => 0]);
        $this->assertSame(['GBP', 'customer_country'], [$default['currency'], $default['currency_basis']]);
        $this->assertArrayNotHasKey('recorded_on_lead', $default);
        $this->assertArrayNotHasKey('record_differs', $default);
        $this->assertSame(['deal_value' => '0.00'], $default['crm_record_not_a_quotation']);
        $this->assertSame('GBP', $settled(['currency' => 'EUR'])['currency']);
        // "XXX" is the record's word for a value without a currency.
        $this->assertSame(['GBP', 'customer_country'], array_values(array_slice($settled(['currency' => 'XXX', 'total_value' => 900]), 0, 2)));
        // A currency beside a value, a rate or a payment was somebody's choice, and another currency always is.
        foreach ([['currency' => 'EUR', 'total_value' => 900], ['currency' => 'EUR', 'rate_offered' => 2.5], ['currency' => 'EUR', 'paid_amount' => 100],
            ['currency' => 'eur', 'total_value' => 900]] as $record) {
            $chosen = $settled($record);
            $this->assertSame(['EUR', 'recorded_on_lead'], [$chosen['currency'], $chosen['currency_basis']], json_encode($record));
        }
        $aud = $settled(['currency' => 'AUD']);
        $this->assertSame(['AUD', 'recorded_on_lead', 'AUD'], [$aud['currency'], $aud['currency_basis'], $aud['crm_record_not_a_quotation']['currency']]);
    }

    public function test_kaiserslautern_a_question_about_paying_for_a_sample_pack_finds_the_sample_and_the_payment_answers(): void
    {
        // No keywords: most answers of a live library have none.
        foreach ([
            ['Can I see the cards before a full order?', 'Yes. We send samples as a sample pack with our standard metal, PVC and wooden cards before a full order. A single sample with your own design is quoted on request.'],
            ['Do you require prepayment?', 'Orders are produced after full prepayment by card or bank transfer. Established organisations can ask for other terms, which we confirm case by case.'],
            ['How does the order process work?', 'You send the artwork, we send a digital preview for approval, we send the invoice and production starts once payment has arrived.'],
            ['How is a bespoke card and kit proofed?', 'Before production you receive a digital proof of the bespoke card and kit. A printed proof or a sample of the finished kit can be made on request.'],
            ['When does production start?', 'Production starts once your design is approved and the order is paid.'],
            ['Production time', 'Metal cards take 7 to 10 working days after approval.'],
            ['Delivery', 'We ship worldwide by DHL Express. Delivery takes 2 to 4 working days after dispatch.'],
            ['Minimum order', 'The minimum order is 50 cards.'],
            ['Which artwork files do you need?', 'Vector artwork as AI, PDF or SVG.'],
            ['NFC chip options', 'NTAG 213 and NTAG 216 chips are available, and a sample of each can be tested.'],
        ] as [$question, $answer]) {
            $this->answer($question, $answer);
        }
        $knowledge = app(KnowledgeService::class);
        $brand = Brand::findOrFail($this->brandId);
        // The answers found for the first question of a request, best first.
        $found = function (string $request, array $phrases = []) use ($knowledge, $brand): array {
            $out = $knowledge->forSalesQuestions($brand, EmailQuestionPlan::searches($request, '', $phrases));
            $titles = array_column($out['answers'], 'question', 'id');

            return array_map(fn ($match) => $titles[$match['id']], $out['plan']['questions'][0]['matches']);
        };
        [$samples, $prepayment, $process, $proofing] = ['Can I see the cards before a full order?', 'Do you require prepayment?',
            'How does the order process work?', 'How is a bespoke card and kit proofed?'];
        // The phrase that returned the proofing answer alone ("proof" stood among the sample words, and its score
        // cut every direct match). The customer's words now find the sample answer first, then an answer for the
        // line's second topic; the payment alias adds the answer whose title only says "prepayment".
        $this->assertSame([$samples, $process, $prepayment], $found('', ['payment by invoice for the sample pack']));
        // The customer's own words in another language find the two topics through their aliases, one answer each.
        $this->assertSame([$samples, $prepayment], $found('Können wir das Musterpaket per Rechnung bezahlen?'));
        // A question about the proof finds the proofing answer, and no sample answer rides on it.
        $this->assertSame([$proofing], $found('When do we receive the proof of the bespoke kit?'));
        // An alias adds to what the customer's own words found and never takes its place.
        $this->assertSame(['Which artwork files do you need?', $samples], $found('Which artwork files do you need for a sample?'));
        // One strong match does not cost the line its other topics: the aliases add theirs, and the words nothing
        // chosen matches ("payment", "invoice") keep the source that holds both.
        $this->assertSame(['NFC chip options', $samples, $prepayment, $process], $found('', ['NFC chip options for the sample pack and payment by invoice']));
    }

    public function test_a_buyer_who_asks_about_a_programme_by_name_is_told_about_it(): void
    {
        foreach ([
            ['Metal business card prices', self::PRICES],
            ['Affiliate program', 'Affiliates share a link and earn a reward on every first order placed through it.'],
            ['Partner program', 'Agencies join the partner program after two orders and get a named account manager.'],
            ['Do you offer wholesale or bulk discounts?', 'Orders of 500 cards or more are quoted with a discount by quantity.'],
            ['Reseller discounts', 'Approved resellers receive a 5% discount from the second order of cards.'],
            ['Reseller programme', 'Resellers buy cards at wholesale price lists after approval.'],
            ['Production time for metal cards', 'Metal cards leave production 7 to 10 working days after the proof is approved.'],
            ['Minimum order', 'The minimum order is 50 metal cards.'],
        ] as [$question, $answer]) {
            $this->answer($question, $answer);
        }
        $knowledge = app(KnowledgeService::class);
        $brand = Brand::findOrFail($this->brandId);
        $found = fn (string $request) => array_column($knowledge->forSalesQuestions($brand, EmailQuestionPlan::searches($request))['answers'], 'question');

        $this->assertContains('Affiliate program', $found('Do you have an affiliate program?'));
        $this->assertContains('Partner program', $found('Is there a partner program for agencies?'));
        // A title that names buying in quantity is for any buyer; the reseller's own terms are still not.
        $bulk = $found('Is there a bulk discount?');
        $this->assertContains('Do you offer wholesale or bulk discounts?', $bulk);
        $this->assertNotContains('Reseller discounts', $bulk);
        $this->assertNotContains('Reseller programme', $bulk);
        // An ordinary enquiry is still not handed the programmes, also beside a question that names one.
        $ordinary = $found('What do 200 metal business cards cost and how long does production take?');
        foreach (['Affiliate program', 'Partner program', 'Reseller discounts', 'Reseller programme'] as $programme) {
            $this->assertNotContains($programme, $ordinary);
        }
        $mixed = $knowledge->forSalesQuestions($brand, EmailQuestionPlan::searches("What is the minimum order?\nDo you have an affiliate program?"));
        $titles = array_column($mixed['answers'], 'question', 'id');
        $byQuestion = array_map(fn ($q) => array_map(fn ($match) => $titles[$match['id']], $q['matches']), $mixed['plan']['questions']);
        $this->assertSame(['Minimum order'], $byQuestion[0]);
        $this->assertContains('Affiliate program', $byQuestion[1]);
    }

    private function fakeMailbox(): void
    {
        Http::fake(['contacts.hexa-tech.uk/api/integrations/crm-mail/*' => fn (Request $request) => $request['action'] === 'list'
            ? Http::response(['connected' => true, 'messages' => array_map(fn ($row) => array_diff_key($row, ['body' => true]), $this->mailbox)])
            : Http::response(['body' => collect($this->mailbox)->firstWhere('id', $request['message_id'])['body']])]);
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

    /** The brand's mailbox as the reader is handed it: its active connection. */
    private function mailboxOf(int $brand): ?CrmMailConnection
    {
        return app(MailConnections::class)->active((int) $this->org->id, $brand);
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
}
