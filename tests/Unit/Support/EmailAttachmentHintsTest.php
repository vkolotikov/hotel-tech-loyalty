<?php

namespace Tests\Unit\Support;

use App\Services\Crm\EmailAttachmentHints;
use App\Services\Crm\EmailDraftBrief;
use PHPUnit\Framework\TestCase;

/**
 * The mail service hands the CRM a message's words and nothing of its attachments (owner 2026-12-02: "customer add
 * attachment and AI dont see it at all"). What a customer's words say about a file is the one thing to go on.
 */
class EmailAttachmentHintsTest extends TestCase
{
    public function test_a_customers_words_say_when_a_file_came_with_the_message(): void
    {
        foreach ([
            ['attached file for our order', 'Dear team, thank you for the fast and clear response.'],
            ['Re: Quote', 'Here you are.'],
            ['Re: Quote', 'Here is the artwork again as a PDF. Let me know if it works.'],
            ['Re: Quote', 'My mock-up of both sides is attached.'],
            ['Re: Quote', 'I have sent you the logo this morning.'],
            ['Re: Quote', 'Please see logo_final (2).pdf and tell me if the size is right.'],
            ['AW: Mitgliedskarten', 'Im Anhang befindet sich ein vorläufiges Mockup.'],
            ['AW: Mitgliedskarten', 'Anbei unser Logo als Vektordatei.'],
            ['Re: Devis', 'Vous trouverez ci-joint notre logo.'],
            ['Re: Presupuesto', 'Le adjunto el diseño de la tarjeta.'],
            ['Re: Заказ', 'Макет во вложении, посмотрите, пожалуйста.'],
            ['Re: Tellimus', 'Logo on manuses.'],
        ] as [$subject, $body]) {
            $this->assertTrue(EmailAttachmentHints::mentioned($subject, $body), $subject.' | '.$body);
        }
        foreach ([
            ['Re: Quote', 'What is the price for 50 cards with the through-cut?'],
            ['Re: Quote', "Thanks, that works.\n\nThis email and any attachments are confidential and intended for the addressee only."],
            ['Re: Quote', 'I will send vector artwork once we agree the next step.'],
            ['Re: Quote', 'You can reach me at ryan@example.co.uk or see www.example.co.uk'],
            ['AW: Angebot', 'Ist die Bezahlung der Muster per Rechnung möglich?'],
            // A legal notice names attachments and says nothing about a file (the final check of 2026-12-06).
            ['Re: Quote', "Great, thank you.\n\nThis message is intended solely for the addressee. If you have received this message in error, do not use, copy or disclose the information contained in this message or in any attachment."],
            ['Re: Presupuesto', "Gracias.\n\nAVISO LEGAL: Este mensaje y sus archivos adjuntos van dirigidos exclusivamente a su destinatario, pudiendo contener información confidencial sometida a secreto profesional."],
            ['Re: Devis', "Merci.\n\nCe message et toutes les pièces jointes sont confidentiels et établis à l'intention exclusive de leur destinataire."],
            ['Re: Quote', "Thanks.\n\nWARNING: this email and its attachments have been scanned for viruses."],
        ] as [$subject, $body]) {
            $this->assertFalse(EmailAttachmentHints::mentioned($subject, $body), $subject.' | '.$body);
        }
    }

    public function test_a_file_sent_since_our_last_message_is_unseen_until_we_answer(): void
    {
        $row = fn (string $from, bool $file = false) => array_filter(['from' => $from, 'channel' => 'email', 'body' => 'x', 'says_a_file_came_with_it' => $file]);
        // The message to answer says so itself.
        $this->assertTrue(EmailDraftBrief::unseenAttachment([], ['subject' => 'Re: Cards', 'body' => 'Here you are.']));
        // Two messages of theirs since ours: the file came with the first, the one to answer is the second.
        $this->assertTrue(EmailDraftBrief::unseenAttachment([$row('us'), $row('customer', true), $row('customer')], ['subject' => 'Re: Cards', 'body' => 'Did it arrive?']));
        // A file we have answered for since is no longer news.
        $this->assertFalse(EmailDraftBrief::unseenAttachment([$row('customer', true), $row('us'), $row('customer')], ['subject' => 'Re: Cards', 'body' => 'Thanks, when is the proof ready?']));
        $this->assertFalse(EmailDraftBrief::unseenAttachment([$row('customer')], null));
    }
}
