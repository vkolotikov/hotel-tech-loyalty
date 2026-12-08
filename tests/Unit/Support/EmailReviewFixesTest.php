<?php

namespace Tests\Unit\Support;

use App\Services\Crm\CustomerCorrespondence;
use App\Services\Crm\EmailPriceCheck;
use App\Services\Crm\EmailPricing;
use App\Services\Crm\EmailQuestionPlan;
use App\Services\Crm\EmailTermsGuard;
use PHPUnit\Framework\TestCase;

/**
 * The review of the email assistant after the live audit of 1 December 2026 (docs/crm-email-codex-brief.md,
 * items 7 to 15), as cases on the pure rules: each input is the one that reproduced the fault.
 */
final class EmailReviewFixesTest extends TestCase
{
    private const LISTED = ['brand_knowledge' => ['answers' => [['answer' => "100 cards — GBP 249.00 / EUR 292.00\n250 cards — GBP 549.00 / EUR 640.00"]], 'documents' => []]];

    public function test_the_exact_unit_equivalent_belongs_only_to_its_authorised_batch(): void
    {
        $context = ['manager_guidance' => ['Final price: 496eur for 80 badges.']];
        $context['pricing'] = EmailPricing::settle($context);
        $this->assertTrue(EmailPriceCheck::supported('80 badges, EUR 496 total (EUR 6.20 each).', $context));
        $this->assertTrue(EmailPriceCheck::supported('Les 80 badges coûtent 496 € au total, soit 6,20 € par badge.', $context));
        foreach (['EUR 6.20 each.', 'The 40 badges are EUR 496.', 'For 80 badges the unit price is EUR 496.',
            'The 40 badges are EUR 496 (EUR 6.20 each).',
            '80 badges cost EUR 496. For 30 badges we can offer EUR 6.20 each.',
            '80 badges cost EUR 496. The maintenance subscription is EUR 6.20 per month.',
            'For 80 badges: EUR 496 each and EUR 6.20 total.', '80 badges cost EUR 496, EUR 7.20 each.'] as $wrong) {
            $this->assertFalse(EmailPriceCheck::supported($wrong, $context), $wrong);
        }
        foreach (['Their budget is EUR 496 for 80 badges.', 'Final price EUR 496 for 60–80 badges.',
            'Example: if the total were EUR 496 for 80 badges.', 'Old total: EUR 496 for 80 badges.', 'Final price EUR 496 for 80 badges. Do not share it.',
            'Final price EUR 496 for 80 badges, plus EUR 5 shipping.'] as $unclear) {
            $this->assertArrayNotHasKey('manager_offer', EmailPricing::settle(['manager_guidance' => [$unclear]]), $unclear);
        }
        $this->assertArrayNotHasKey('unit_equivalent', EmailPriceCheck::managerOffer('Final price EUR 100 for 3 badges.', 'EUR'));
        $this->assertNull(EmailPriceCheck::offerForDraft([...$context['manager_guidance'], 'Withdraw the offer.'], 'EUR', '80 badges at EUR 496.'));
        $this->assertNull(EmailPriceCheck::offerForDraft([...$context['manager_guidance'], 'A warmer tone.'], 'EUR', '40 badges at EUR 496.'));
    }

    public function test_an_english_word_before_a_number_is_not_a_currency_when_the_enquirys_is_settled(): void
    {
        // "all 3", "the top 3" and "try 2" were read as lek, pa'anga and lira and settled as the enquiry's currency.
        $ours = ['pricing' => ['quoted_by_us' => [['said' => 'We can print all 3 sizes for €500 in total.']]]];
        $this->assertSame(['EUR', 'our_earlier_quotation'], $this->settled($ours));
        $this->assertSame(['EUR', 'manager_instruction'], $this->settled(['manager_guidance' => ['Offer the top 3 options at €450']]));
        $this->assertSame([], EmailPriceCheck::amountsIn('Could you try 2 versions?', '', true));
        $this->assertSame(['GBP 2000'], EmailPriceCheck::amountsIn('We need all 3 sizes. Our budget is £2,000.', '', true));
        // A code written as a code still counts, and so does the lower case of one that is no word.
        $this->assertSame(['ALL 100', 'TRY 250', 'EUR 2000', 'USD 300'], EmailPriceCheck::amountsIn('ALL 100, 250 TRY, 2000 eur or 300 usd', '', true));
        // A draft's own claims are still read the wide way: a figure with a word for a currency supports nothing.
        $this->assertSame(['ALL 100'], EmailPriceCheck::amountsIn('The price is all 100 per card.'));

        // What we quoted may be said again in the same words, and is no second currency.
        $context = ['pricing' => EmailPricing::settle($ours), 'lead' => [], 'brand_knowledge' => ['answers' => [], 'documents' => []], 'project_evidence' => []];
        $this->assertFalse(EmailPriceCheck::wrongCurrency('As agreed, all 3 sizes are €500 in total.', $context));
        $this->assertTrue(EmailPriceCheck::supported('We can print all 3 sizes for €500 in total.', $context));
        $this->assertFalse(EmailPriceCheck::supported('We can print all 3 sizes for €450 in total.', $context));
        $this->assertTrue(EmailPriceCheck::wrongCurrency('All 3 sizes are USD 500.', $context));
    }

    public function test_a_bare_dollar_sign_in_our_own_list_is_the_houses_dollar_not_the_customers(): void
    {
        $list = ['brand_knowledge' => ['answers' => [['answer' => '100 cards — $249.00']], 'documents' => []], 'lead' => [], 'project_evidence' => []];
        // A Canadian customer does not turn a list in US dollars into Canadian ones.
        $canada = ['pricing' => ['house_currency' => 'USD', 'customer_country' => 'CA', 'country_currency' => 'CAD']] + $list;
        $this->assertSame(['USD', 'only_currency_of_our_prices'], $this->settled($canada));
        $context = ['pricing' => EmailPricing::settle($canada)] + $list;
        $this->assertTrue(EmailPriceCheck::supported('100 cards cost $249.', $context));
        $this->assertTrue(EmailPriceCheck::supported('100 cards cost USD 249.', $context));
        $this->assertFalse(EmailPriceCheck::supported('100 cards cost CAD 249.', $context));
        // A UK customer who wrote in pounds: we price in dollars only, and our own "$249" may be said.
        $uk = ['pricing' => ['house_currency' => 'USD', 'customer_wrote_in' => 'GBP', 'country_currency' => 'GBP']] + $list;
        $this->assertSame(['USD', 'only_currency_of_our_prices'], $this->settled($uk));
        $this->assertTrue(EmailPriceCheck::supported('100 cards cost $249.', ['pricing' => EmailPricing::settle($uk)] + $list));
        // An Australian house: its own list is in its own dollar, also for a customer in the United States.
        $australia = ['pricing' => ['house_currency' => 'AUD', 'country_currency' => 'USD']] + $list;
        $this->assertSame(['AUD', 'only_currency_of_our_prices'], $this->settled($australia));
        $this->assertFalse(EmailPriceCheck::supported('100 cards cost USD 249.', ['pricing' => EmailPricing::settle($australia)] + $list));
        // A yen sign in our list is read by the enquiry's currency, as it was.
        $yen = ['pricing' => ['currency' => 'JPY', 'house_currency' => 'JPY'], 'brand_knowledge' => ['answers' => [['answer' => '100 cards — ¥5,000']], 'documents' => []], 'lead' => [], 'project_evidence' => []];
        $this->assertTrue(EmailPriceCheck::supported('100 cards are ¥5,000.', $yen));
        $this->assertFalse(EmailPriceCheck::supported('100 cards are ¥4,000.', $yen));
        // In the conversation a bare dollar sign is still the customer's: what we quoted an Australian is in AUD.
        $this->assertSame(['AUD', 'our_earlier_quotation'], $this->settled(
            ['pricing' => ['house_currency' => 'USD', 'country_currency' => 'AUD', 'quoted_by_us' => [['said' => 'Total: $1,260 including delivery.']]]]));
    }

    public function test_what_we_quoted_in_the_thread_being_answered_comes_before_a_figure_in_another_thread(): void
    {
        $thread = [['at' => '2026-11-20T09:00:00Z', 'channel' => 'email', 'said' => "300 cards\nTotal: AUD 1,260 including delivery."]];
        $other = [['at' => '2026-11-28T09:00:00Z', 'channel' => 'email', 'said' => 'Your saved quote: total GBP 512.40'],
            ['at' => '2026-11-27T09:00:00Z', 'channel' => 'email', 'said' => 'Sample pack: AUD 35 including postage.']];
        $settled = EmailPricing::settle(['pricing' => ['quoted_by_us' => $thread, 'quoted_in_other_threads' => $other, 'house_currency' => 'GBP']] + self::LISTED);
        $this->assertSame(['AUD', 'our_earlier_quotation'], [$settled['currency'], $settled['currency_basis']]);
        // The other thread's figure in another currency is told to staff, and is no quotation of this enquiry ...
        $this->assertSame([$other[0]], $settled['quoted_elsewhere']);
        // ... one in this enquiry's currency stands with the rest, after the thread's own.
        $this->assertSame([$thread[0], $other[1]], $settled['quoted_by_us']);
        $this->assertArrayNotHasKey('quoted_in_other_threads', $settled);
        $context = ['pricing' => $settled, 'lead' => [], 'brand_knowledge' => ['answers' => [], 'documents' => []], 'project_evidence' => []];
        $this->assertTrue(EmailPriceCheck::supported('The total remains AUD 1,260.', $context));
        $this->assertFalse(EmailPriceCheck::supported('The total is GBP 512.40.', $context));
        $this->assertFalse(EmailPriceCheck::supported('The total is AUD 512.40.', $context));

        // With nothing quoted in the thread being answered, what we quoted elsewhere still settles, as before.
        $elsewhere = EmailPricing::settle(['pricing' => ['quoted_in_other_threads' => [$other[1]], 'crm_record_not_a_quotation' => ['deal_value' => '900.00']]]);
        $this->assertSame(['AUD', 'our_earlier_quotation'], [$elsewhere['currency'], $elsewhere['currency_basis']]);
        $this->assertSame(['currency', 'currency_basis', 'quoted_by_us', 'crm_record_not_a_quotation'], array_keys($elsewhere));
        // A manager's instruction outranks both. What we quoted in the thread stays what we told this customer;
        // only the other threads' figures are set aside.
        $manager = EmailPricing::settle(['manager_guidance' => ['Quote them EUR 1,100.'],
            'pricing' => ['quoted_by_us' => $thread, 'quoted_in_other_threads' => $other]]);
        $this->assertSame('EUR', $manager['currency']);
        $this->assertSame($thread, $manager['quoted_by_us']);
        $this->assertSame($other, $manager['quoted_elsewhere']);
    }

    public function test_what_we_quoted_stands_after_the_quote_record_expired_and_a_recorded_payment_may_be_acknowledged(): void
    {
        $quote = ['status' => 'expired', 'currency' => 'EUR', 'unit_price' => '1', 'charges' => '0', 'subtotal' => '500', 'total' => '500', 'tax_basis' => 'excluded'];
        $context = ['lead' => [], 'brand_knowledge' => ['answers' => [], 'documents' => []], 'project_evidence' => ['approved_quote' => $quote],
            'pricing' => ['currency' => 'EUR', 'quoted_by_us' => [['said' => '500 cards are €500 excluding VAT.']]]];
        $this->assertTrue(EmailPriceCheck::supported('As quoted, 500 cards are €500.', $context));
        // The expired record's own other figures, and a figure nobody gave, stay refused.
        $this->assertFalse(EmailPriceCheck::supported('500 cards are €450.', $context));
        $this->assertFalse(EmailPriceCheck::supported('Each card is €1.', $context));
        // A manager's fresh offer still supplies its own.
        $this->assertTrue(EmailPriceCheck::supported('We can do €480.', $context + ['manager_guidance' => ['Offer EUR 480.']]));
        // A valid quote keeps its rule: only its own figures.
        $valid = $context;
        $valid['project_evidence']['approved_quote'] = ['status' => 'valid', 'total' => '520', 'subtotal' => '520'] + $quote;
        $this->assertFalse(EmailPriceCheck::supported('500 cards are €500.', $valid));
        $this->assertTrue(EmailPriceCheck::supported('The total is €520.', $valid));

        // A payment the record holds was made in its own currency: acknowledging it is not quoting in it.
        $paid = ['lead' => [], 'brand_knowledge' => ['answers' => [], 'documents' => []], 'pricing' => ['currency' => 'GBP'],
            'project_evidence' => ['recorded_fulfillment' => ['payment_status' => 'paid', 'paid_amount' => '500.00', 'currency' => 'EUR']]];
        $this->assertFalse(EmailPriceCheck::wrongCurrency('We received your payment of €500.', $paid));
        $this->assertTrue(EmailPriceCheck::supported('We received your payment of €500.', $paid));
        $this->assertTrue(EmailPriceCheck::supported('We received your payment of EUR 500.00.', $paid + ['project_evidence' => $paid['project_evidence'] + ['approved_quote' => $quote]]));
        $this->assertFalse(EmailPriceCheck::supported('We received your payment of €600.', $paid));
        $this->assertFalse(EmailPriceCheck::supported('The balance is €500 and the cards are USD 300.', $paid));
        $this->assertFalse(EmailPriceCheck::supported('We received €500.', ['project_evidence' => ['recorded_fulfillment' => ['payment_status' => null, 'paid_amount' => '500.00', 'currency' => 'EUR']]] + $paid));
    }

    public function test_the_terms_guard_leaves_ordinary_sentences_and_reads_the_library_with_its_questions(): void
    {
        // How an order runs, a term that gives nothing back, and a German idiom: none of them changes anything.
        foreach (['You do not pay until you have approved the proof.', 'The deposit is non-refundable.', 'Wir erstatten Ihnen gern Bericht.',
            'Deposits are not refunded once production has started.', 'An order cannot be cancelled after the proof is approved.',
            'Please do not delay the payment, the slot is held until Friday.', 'Eine Anzahlung wird nicht erstattet.', 'El anticipo no es reembolsable.',
            'Vous ne payez pas avant d’avoir validé le bon à tirer.'] as $plain) {
            $this->assertSame([], EmailTermsGuard::sentences($plain, []), $plain);
        }
        // The same words as an instruction or a promise are still caught.
        foreach (['Please do not pay until we confirm the new invoice.', 'You do not pay until we confirm the new invoice.',
            'The deposit is non-refundable, but we will refund the shipping.', 'Wir erstatten Ihnen die Anzahlung.', 'If you are not happy we refund the order.'] as $change) {
            $this->assertSame($change, EmailTermsGuard::sentence($change, []), $change);
        }
        // Spanish never matched.
        foreach (['Anularemos su pedido.', 'Cancelaremos la factura.', 'Su pedido queda cancelado.', 'No realice el pago todavía.', 'Le devolveremos el importe del anticipo.'] as $spanish) {
            $this->assertSame($spanish, EmailTermsGuard::sentence($spanish, []), $spanish);
        }
        $this->assertNull(EmailTermsGuard::sentence('No se puede cancelar el pedido una vez aprobada la prueba.', []));

        // A library answer is read with its question: "cancel" stood in the question only.
        $cancel = 'You can cancel the order free of charge until production starts.';
        $library = fn (string $question, string $answer) => ['brand_knowledge' => ['answers' => [['question' => $question, 'answer' => $answer]]]];
        $this->assertSame($cancel, EmailTermsGuard::sentence($cancel, $library('Production', 'Production starts after the proof.')));
        $this->assertNull(EmailTermsGuard::sentence($cancel, $library('Can I cancel my order?', 'Yes, free of charge until production starts.')));
        // An answer that says no, or that it cannot be done, stands behind nothing.
        $this->assertSame($cancel, EmailTermsGuard::sentence($cancel, $library('Can I cancel my order?', 'No. Production is booked when you pay.')));
        $this->assertSame($cancel, EmailTermsGuard::sentence($cancel, $library('Can I cancel my order?', 'An order cannot be cancelled once it is paid.')));
        // "Non-refundable" in the library authorised "we will refund".
        $refund = 'We will refund your deposit in full.';
        $this->assertSame($refund, EmailTermsGuard::sentence($refund, $library('Deposit', 'The deposit is non-refundable.')));
        $this->assertSame($refund, EmailTermsGuard::sentence($refund, $library('Is the deposit refunded?', 'The deposit is non-refundable.')));
        $this->assertSame($refund, EmailTermsGuard::sentence($refund, ['project_evidence' => ['reviewed_brand_terms' => 'Deposits: no refunds after approval.']]));
        $this->assertNull(EmailTermsGuard::sentence($refund, $library('Deposit', 'The deposit is non-refundable. A production fault is refunded in full.')));
        $this->assertNull(EmailTermsGuard::sentence($refund, ['manager_guidance' => ['Refund the deposit, they paid twice.']]));

        // Every offending sentence is named, in order, so that none stays behind when the first is taken out.
        $draft = "Thanks for the file. Please hold the payment for now. The proof follows tomorrow.\nWe will refund the deposit you already paid.";
        $this->assertSame(['Please hold the payment for now.', 'We will refund the deposit you already paid.'], EmailTermsGuard::sentences($draft, []));
        $this->assertSame('Please hold the payment for now.', EmailTermsGuard::sentence($draft, []));
        $this->assertSame(['We will refund the deposit you already paid.'], EmailTermsGuard::sentences($draft, ['manager_guidance' => ['Ask them to hold the payment.']]));
    }

    public function test_only_a_message_of_ours_answers_the_customers_email(): void
    {
        $theirs = fn (array $row) => $row['direction'] === 'from_customer';
        $row = fn (string $direction, string $subject, string $at) => ['direction' => $direction, 'subject' => $subject, 'sent_at' => $at];
        // A colleague's reply to all after their newest mail is not our answer: the newest stays the one to answer,
        // and a six-month-old "Thanks, received!" does not take its place.
        $rows = [$row('other', 'Re: Artwork', '2026-11-30T12:00:00Z'), $row('from_customer', 'Re: Artwork', '2026-11-30T09:00:00Z'),
            $row('to_customer', 'Re: Artwork', '2026-11-29T09:00:00Z'), $row('from_customer', 'Thanks, received!', '2026-05-30T09:00:00Z')];
        $this->assertSame(['Re: Artwork', '2026-11-30T09:00:00Z'], array_values(array_slice(CustomerCorrespondence::toAnswer($rows, $theirs), 1)));
        // Our own later message does answer it. The six-month-old one is then from an exchange they left behind
        // (CustomerCorrespondence::LEFT_BEHIND_DAYS): their newest stands, answered.
        $rows[0]['direction'] = 'to_customer';
        $this->assertSame(['Re: Artwork', '2026-11-30T09:00:00Z'], array_values(array_slice(CustomerCorrespondence::toAnswer($rows, $theirs), 1)));
        // An older unanswered one of the same exchange is next, as before.
        $rows[3]['sent_at'] = '2026-11-20T09:00:00Z';
        $this->assertSame('Thanks, received!', CustomerCorrespondence::toAnswer($rows, $theirs)['subject']);
        // Rows that name no direction are read as before: whatever the customer did not send is ours.
        $plain = [['from' => 'us', 'subject' => 'Re: Proof', 'sent_at' => '2026-11-30T12:00:00Z'], ['from' => 'customer', 'subject' => 'Proof', 'sent_at' => '2026-11-30T09:00:00Z'],
            ['from' => 'customer', 'subject' => 'Invoice', 'sent_at' => '2026-11-20T09:00:00Z']];
        $this->assertSame('Invoice', CustomerCorrespondence::toAnswer($plain, fn (array $row) => $row['from'] === 'customer')['subject']);
    }

    public function test_a_proof_is_not_a_sample_and_a_programme_asked_for_by_name_is_a_referral_question(): void
    {
        $plan = fn (string $line) => EmailQuestionPlan::searches($line)['questions'][0];
        $sample = $plan('Can we pay for the sample pack by invoice?');
        $this->assertSame(['samples', ['samples sample', 'payment prepayment invoice']], [$sample['scope'], $sample['aliases']]);
        $this->assertSame('samples sample payment prepayment invoice', $sample['alternate']);
        $this->assertStringNotContainsString('proof', $sample['alternate']);
        $this->assertSame(['operations', []], [$plan('When do we receive the proof of the artwork?')['scope'], $plan('When do we receive the proof of the artwork?')['aliases']]);
        $this->assertSame('referral', $plan('Do you have an affiliate program?')['scope']);
        $this->assertSame('referral', $plan('Is there a partner program we could join?')['scope']);
        // Asking about a programme does not make the whole enquiry a reseller's purchase.
        $this->assertFalse(EmailQuestionPlan::searches('Do you have an affiliate program?')['partner_purchase']);
    }

    /** @return array{0: ?string, 1: string} */
    private function settled(array $input): array
    {
        $settled = EmailPricing::settle($input);

        return [$settled['currency'], $settled['currency_basis']];
    }
}
