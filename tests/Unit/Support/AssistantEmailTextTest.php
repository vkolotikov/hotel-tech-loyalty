<?php

namespace Tests\Unit\Support;

use App\Services\Crm\AssistantEmailText;
use PHPUnit\Framework\TestCase;

final class AssistantEmailTextTest extends TestCase
{
    public function test_a_receipt_requires_the_senders_own_acknowledgement_and_no_actionable_question(): void
    {
        $receipt = "We’ve received your email and will be in touch.\n\nExample Team\n\nThis is an automatic acknowledgement.";
        $this->assertTrue(AssistantEmailText::automaticReceipt($receipt));
        $this->assertFalse(AssistantEmailText::automaticReceipt("Can you send a proof?\n\n".$receipt));
        $this->assertFalse(AssistantEmailText::automaticReceipt("I approve the artwork.\n\nOn Mon, 7 Dec, Sales wrote:\n".$receipt));
        $this->assertFalse(AssistantEmailText::automaticReceipt("Your payment was received.\n\nThis is an automatic acknowledgement."));
    }

    public function test_copies_and_quoted_originals_do_not_become_new_requests_or_style_samples(): void
    {
        $received = ['subject' => 'Proof', 'direction' => 'from_customer', 'sent_at' => '2026-01-12',
            'body' => "Keep the blue.\n\n---\nUse the two supplied names.\n\nKind regards,\nSam\n\nLe\u{00a0}mar. 3 nov. à 10:47, Sales a écrit\u{00a0}:\n\nWe approved two proofs."];
        $sent = ['subject' => 'Proof', 'direction' => 'other', 'sent_at' => '2026-01-11',
            'body' => "We approved two proofs.\n\nSent from my iPhone"];
        $rows = AssistantEmailText::messages([$received, $received, $sent]);
        self::assertCount(2, $rows);
        self::assertSame("Keep the blue.\n\n---\nUse the two supplied names.", $rows[0]['body']);
        self::assertSame('We approved two proofs.', $rows[1]['body']);
        self::assertArrayNotHasKey('quoted_context', $rows[0]);
    }

    /** The final check of 2026-12-06: a notice's "archivos adjuntos" and "in any attachment" were read as a file sent. */
    public function test_a_legal_notice_below_the_message_is_not_the_customers_words(): void
    {
        $clean = fn (string $body): string => AssistantEmailText::messages([['subject' => 'Cards', 'direction' => 'from_customer', 'sent_at' => '2026-12-01', 'body' => $body]])[0]['body'];
        foreach ([
            'This message is intended to be confidential and may be legally privileged. It is intended solely for the addressee. If you are not the intended recipient, please delete this message.',
            'This message is intended solely for the addressee and may contain confidential information. Do not use, copy or disclose the information contained in this message or in any attachment.',
            "AVISO LEGAL: Este mensaje y sus archivos adjuntos van dirigidos exclusivamente a su destinatario, pudiendo contener información confidencial.\n\nPROTECCIÓN DE DATOS: En cumplimiento de lo dispuesto en el artículo 13 del Reglamento (UE) 2016/679 le informamos que sus datos serán tratados.",
            'Augstākminētā informācija var būt konfidenciāla, neizpaužama un priviliģēta. Ja šī e-pasta vēstule ir saņemta kļūdas dēļ, lūdzam to izdzēst.',
            'CONFIDENTIALITY NOTICE: The contents of this email are for the named recipient only.',
            'Diese E-Mail enthält vertrauliche Informationen und ist nur für den Empfänger bestimmt.',
            'Ce message et toutes les pièces jointes sont confidentiels et établis à l\'intention exclusive de leur destinataire.',
            '* This email and any attachments are confidential.',
            'Get Outlook for iOS',
        ] as $notice) {
            self::assertSame('We would like 100 metal cards with our logo.', $clean("We would like 100 metal cards with our logo.\n\n".$notice), $notice);
        }
        // A message that is only its notice says nothing, and so is no message to answer.
        self::assertSame('', $clean('This email and any attachments are confidential and intended solely for the addressee.'));
        // What a customer writes about their own card is theirs, and so is a question below a line that reads like a notice.
        $own = "This message should be engraved on the back: confidential until the launch.\n\nCan you do it in gold?";
        self::assertSame($own, $clean($own));
        $asked = "We need 50 cards.\n\nThis email is confidential, we have not announced the brand.\n\nCan you sign an NDA first?";
        self::assertSame($asked, $clean($asked));
        self::assertSame('The message on the card is confidential until Friday.', $clean('The message on the card is confidential until Friday.'));
    }

    public function test_inline_answers_postscript_and_a_missing_original_remain_available(): void
    {
        $row = ['subject' => 'Estimate', 'direction' => 'from_customer', 'sent_at' => null,
            'body' => "Please see below.\n> When?\nFriday.\nThanks,\nAli\nP.S. Please keep the original dimensions.\n\nFrom: Sales\n\nTo: Customer\nSubject: Estimate\n\nFreight was included for the pilot."];
        $clean = AssistantEmailText::messages([$row])[0];
        self::assertStringContainsString('Friday.', $clean['body']);
        self::assertStringContainsString('original dimensions', $clean['body']);
        self::assertStringNotContainsString('Freight', $clean['body']);
        self::assertStringContainsString('Freight was included', $clean['quoted_context']);
        self::assertStringNotContainsString('Subject: Estimate', $clean['quoted_context']);
    }

    public function test_only_a_later_customer_quotation_corroborates_the_matching_portion_of_a_team_message(): void
    {
        $term = 'The chip can remain rewritable or can be permanently locked after programming.';
        $sent = ['subject' => 'Materials', 'direction' => 'other', 'sent_at' => '2026-01-10', 'from_verified_team_sender' => true,
            'body' => $term."\n\nAvailability for your amended specification still needs to be checked."];
        $in = ['subject' => 'Re: Materials', 'direction' => 'from_customer', 'sent_at' => '2026-01-11',
            'body' => "Thanks for the detail.\n\nFrom: Supplier\nTo: Customer\nSubject: Materials\n\n".$term];
        $extract = fn ($from, $reply) => AssistantEmailText::messages([$reply, $from])[1]['customer_quoted_team_text'] ?? null;
        self::assertSame($term, $extract($sent, $in));
        self::assertNull($extract([...$sent, 'from_verified_team_sender' => false], $in));
        self::assertNull($extract($sent, [...$in, 'subject' => 'Another order']));
        // A reply headed as a Latvian mail program heads one is a reply in the same exchange.
        self::assertSame($term, $extract($sent, [...$in, 'subject' => 'Atb.: Materials']));
        self::assertNull($extract($sent, [...$in, 'sent_at' => '2026-01-09']));
        self::assertNull($extract($sent, [...$in, 'body' => $term]));
    }

    public function test_assigned_credentials_are_scrubbed_and_the_public_destination_is_preserved(): void
    {
        $clean = AssistantEmailText::redact("Use https://example.test/card/123. Reset: https://example.test/reset?token=sample-test-value\nPassword:\n\nsample-test-pass\nPassword\n  \n  sample-test-other\nAuthorization: Bearer sample-test-bearer\nPlease keep the QR code unchanged.");
        self::assertStringNotContainsString('sample-test-', $clean);
        self::assertStringContainsString('https://example.test/card/123', $clean);
        self::assertStringContainsString('Please keep the QR code unchanged.', $clean);
    }
}
