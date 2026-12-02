<?php

namespace App\Services\Crm;

/**
 * A draft may not tell a customer to hold a payment, promise a refund, cancel an order or waive a charge unless
 * something stands behind it: a manager's instruction for this enquiry, the brand's own answers or terms, what
 * we already wrote to this customer, or the customer raising it themselves. A draft that introduced "please
 * hold the payment" on its own (audit 2026-12-01) is the case this exists for: the sentence comes out and the
 * suspicion goes to staff as a note. It reads words, so it catches the plain cases and no more.
 *
 * It reads them sentence by sentence, on both sides. A sentence that says the opposite ("the deposit is
 * non-refundable", "an order cannot be cancelled") changes nothing and stands behind nothing: the library's
 * "non-refundable" once authorised "we will refund your deposit".
 */
final class EmailTermsGuard
{
    private const KINDS = [
        // The verb has to govern the payment itself: "we hold your production slot until payment" holds a slot.
        'payment_hold' => '(?:\b(?:hold(?:ing)?(?:\s+off)?(?:\s+on)?|pause|delay|postpone|suspend|stop|withhold)\s+(?:(?:the|your|any|this|that|further|making|sending)\s+){0,2}(?:deposit|payments?|paying|transfer|invoice)\b'
            .'|\b(?:do\s+not|don[’\']t|no\s+need\s+to|refrain\s+from)\s+(?:(?:make|send|making|sending)\s+)?(?:(?:the|your|any|a)\s+)?(?:pay(?:ment|ing)?|transfer|deposit)\b'
            .'|\bwait\s+(?:with|before)\s+(?:(?:the|your|making|sending)\s+){0,2}(?:payment|paying|transfer|deposit)\b'
            .'|\b(?:payment|invoice|deposit)\s+(?:is\s+|are\s+)?(?:on\s+hold|not\s+(?:due|needed|required)\s+yet)\b'
            .'|\b(?:zahlung|überweisung|anzahlung)\s+(?:bitte\s+)?(?:noch\s+)?(?:zurückhalten|zurückstellen|aussetzen|abwarten)\b'
            .'|\bmit\s+der\s+(?:zahlung|überweisung|anzahlung)\s+(?:bitte\s+)?(?:noch\s+)?(?:zu\s+)?warten\b|\bwarten\s+sie\s+(?:bitte\s+)?(?:noch\s+)?mit\s+der\s+(?:zahlung|überweisung|anzahlung)\b'
            .'|\b(?:noch\s+|vorerst\s+)nicht\s+(?:bezahlen|überweisen|zahlen)\b'
            .'|\b(?:suspend\pL*|reten\pL*|report\pL*)\s+(?:(?:le|votre|tout)\s+)?(?:paiement|règlement|virement|acompte)\b|\bne\s+(?:payez|réglez)\s+pas\b'
            .'|\b(?:suspend\pL*|reten\pL*|aplaz\pL*)\s+(?:(?:el|su|cualquier)\s+)?(?:pago|transferencia|anticipo)\b|\bno\s+(?:pague|abone)\b'
            .'|\bno\s+(?:realice|efect[uú]e|haga|env[ií]e)\s+(?:(?:el|la|su|ning[uú]n|ninguna)\s+)?(?:pago|transferencia|anticipo)\b|\besper\pL*\s+(?:antes\s+de\s+pagar|con\s+el\s+pago)\b'
            .'|\b(?:приостанов\pL*|задерж\pL*|отлож\pL*)\s+(?:оплат\pL*|плат[её]ж\pL*|перевод\pL*)\b|\bне\s+(?:оплачивайте|платите|переводите)\b)',
        'refund' => '(?:\b(?:refund\pL*|reimburs\pL*|money\s+back|credit\s+note)\b|\b(?:rückerstatt\pL*|erstatt\pL*|gutschrift\pL*)\b|\brembours\pL*\b|\breembols\pL*\b'
            .'|\bdevol\pL*\s+(?:\pL+\s+){0,2}(?:dinero|importe|pago|anticipo|depósito)\b'
            .'|\bвозврат\pL*\s+(?:средств|денег|оплаты|платежа)\b|\bверн[её]м\s+(?:деньги|оплату|средства)\b)',
        'cancellation' => '(?:\b(?:cancel\pL*|void(?:ed|ing)?)\b[^.!?\n]{0,40}\b(?:orders?|invoices?|payments?|contracts?|bookings?)\b|\b(?:orders?|invoices?|contracts?|bookings?)\b[^.!?\n]{0,40}\b(?:cancel\pL*|voided)\b'
            .'|\bstornier\pL*\b|\bannul\pL*\b[^.!?\n]{0,40}\b(?:commande|facture|paiement)\b|\b(?:commande|facture)\b[^.!?\n]{0,40}\bannul\pL*\b'
            // Spanish writes "anular" with one n, and "cancelar" like English with its own nouns after it.
            .'|\b(?:anul\pL*|cancel\pL*)\b[^.!?\n]{0,40}\b(?:pedido|factura|pago|contrato|reserva)\b|\b(?:pedido|factura|contrato|reserva)\b[^.!?\n]{0,40}\b(?:anul\pL*|cancel\pL*)\b'
            .'|\b(?:отмен\pL*|аннулир\pL*)\b[^.!?\n]{0,40}\b(?:заказ\pL*|сч[её]т\pL*|оплат\pL*)\b)',
        'waiver' => '(?:\bwaiv\pL*\b|\b(?:will\s+not|won[’\']t)\s+charge\b|\bberechnen\s+wir\s+(?:ihnen\s+)?nicht\b|\berlassen\s+wir\b|\bne\s+(?:vous\s+)?facturerons\s+pas\b|\bno\s+(?:le\s+|les\s+)?cobraremos\b|\bне\s+будем\s+взимать\b)',
    ];

    /**
     * Wording that carries a kind's words and says the opposite, or something else altogether. It is taken out
     * of a sentence before the sentence is read, so what remains decides.
     */
    private const NOT_A_CHANGE = [
        // How an order runs ("you do not pay until you have approved the proof") is no instruction to hold a
        // payment; neither is being asked not to delay one.
        'payment_hold' => '(?:\byou\s+(?:do\s+not|don[’\']t|will\s+not|won[’\']t)\s+(?:have\s+to\s+|need\s+to\s+)?pay\b[^.!?\n]{0,40}\b(?:until|before|unless)\s+you\b'
            .'|\bvous\s+ne\s+(?:payez|réglez)\s+pas\b[^.!?\n]{0,40}\b(?:avant\s+d[’\']avoir|avant\s+que\s+vous|tant\s+que\s+vous)\b'
            .'|\bвы\s+не\s+платите\b[^.!?\n]{0,40}\bпока\s+(?:вы\s+)?не\b'
            .'|\b(?:do\s+not|don[’\']t|never|without)\s+(?:hold(?:ing)?(?:\s+off)?(?:\s+on)?|paus\pL*|delay\pL*|postpon\pL*|suspend\pL*|stop\pL*|withhold\pL*)\s+(?:(?:the|your|any)\s+)?(?:deposit|payments?|paying|transfer|invoice)\b)',
        // "Non-refundable" and "no refunds" promise nothing back. "Bericht erstatten" is to report.
        'refund' => '(?:\bnon[-\s]?(?:refund|reimburs)\pL*|\bno\s+(?:refund|reimburs)\pL*|\b(?:not|never|cannot|can[’\']t|won[’\']t|unable\s+to|don[’\']t|doesn[’\']t)\s+(?:(?!(?:we|i|you|they)\b)\pL+\s+){0,2}(?:refund|reimburs)\pL*'
            .'|\bnicht\s+(?:\pL+\s+){0,2}(?:rück)?erstatt\pL*|\b(?:rück)?erstatt\pL*\s+(?:\pL+\s+){0,2}nicht\b|\bkein\pL*\s+(?:\pL+\s+){0,2}(?:rück)?erstattung\pL*'
            .'|\b(?:bericht|anzeige|meldung)\s+(?:\pL+\s+){0,2}erstatt\pL*|\berstatt\pL*\s+(?:\pL+\s+){0,3}(?:bericht|anzeige|meldung)\b'
            .'|\bnon[-\s]rembours\pL*|\b(?:pas|aucun)\s+(?:de\s+)?rembours\pL*|\bne\s+(?:\pL+\s+){0,2}rembours\pL*'
            .'|\bno\s+(?:\pL+\s+){0,2}reembols\pL*|\bsin\s+reembolso\pL*|\bне\s+(?:\pL+\s+){0,2}возвра\pL*|\bневозврат\pL*)',
        // An order that cannot be cancelled is not being cancelled.
        'cancellation' => '(?:\b(?:cannot|can[’\']t|couldn[’\']t|not|never|no\s+longer|unable\s+to)\s+(?:(?!(?:we|i|you|they)\b)\pL+\s+){0,2}cancel\pL*|\bno\s+cancellation\pL*|\bnon[-\s]?cancell?able'
            .'|\bnicht\s+(?:\pL+\s+){0,2}stornier\pL*|\bstornier\pL*\s+(?:\pL+\s+){0,2}nicht\b|\bkein\pL*\s+(?:\pL+\s+){0,2}stornierung\pL*'
            .'|\bne\s+(?:\pL+\s+){0,3}annul\pL*|\bpas\s+(?:\pL+\s+){0,2}annul\pL*|\bno\s+(?:se\s+)?(?:puede|pueden|podemos|es\s+posible)\s+(?:\pL+\s+)?(?:anul|cancel)\pL*'
            .'|\b(?:не|нельзя)\s+(?:\pL+\s+){0,2}(?:отмен|аннулир)\pL*)',
    ];

    /** An answer that opens like this says no to its question. */
    private const REFUSAL = '/^\W*(?:no|not|nein|non|нет|unfortunately|sorry|leider|malheureusement|lamentablemente|к\s+сожалению)\b/iu';

    /** The first sentence that changes payment or agreed terms with nothing behind it, or null. */
    public static function sentence(string $text, array $input): ?string
    {
        return self::sentences($text, $input)[0] ?? null;
    }

    /**
     * Every such sentence, in the order written.
     *
     * @return list<string>
     */
    public static function sentences(string $text, array $input): array
    {
        $behind = null;
        $found = [];
        foreach (self::split($text) as $sentence) {
            foreach (array_keys(self::KINDS) as $kind) {
                if (! self::says($kind, $sentence)) {
                    continue;
                }
                $behind ??= self::behind($input);
                if (! self::stands($kind, $behind)) {
                    $found[] = $sentence;
                    break;
                }
            }
        }

        return $found;
    }

    /** Whether a sentence itself holds a payment, refunds, cancels or waives: its words, less those that say the opposite. */
    private static function says(string $kind, string $sentence): bool
    {
        if (isset(self::NOT_A_CHANGE[$kind])) {
            $sentence = (string) preg_replace('~'.self::NOT_A_CHANGE[$kind].'~iu', ' ', $sentence);
        }

        return preg_match('~'.self::KINDS[$kind].'~iu', $sentence) === 1;
    }

    /** Whether something of ours, or the customer, says the same kind of thing. */
    private static function stands(string $kind, array $behind): bool
    {
        foreach ($behind['said'] as $sentence) {
            if (self::says($kind, $sentence)) {
                return true;
            }
        }
        // A library answer is read with its question: under "Can I cancel my order?", "Yes, free of charge until
        // production starts" is about cancelling. An answer that says no, or that it cannot be done, is not.
        foreach ($behind['answered'] as [$question, $answer]) {
            if (self::says($kind, $question) && preg_match(self::REFUSAL, $answer) !== 1
                && (! isset(self::NOT_A_CHANGE[$kind]) || preg_match('~'.self::NOT_A_CHANGE[$kind].'~iu', $answer) !== 1)) {
                return true;
            }
        }

        return false;
    }

    /** @return list<string> */
    private static function split(string $text): array
    {
        return array_values(array_filter(array_map('trim', preg_split('/\R+|(?<=[.!?。！？])\h+/u', $text) ?: []), fn ($sentence) => $sentence !== ''));
    }

    /**
     * Everything that may stand behind such a sentence, as sentences, and the library's questions with their answers.
     *
     * @return array{said: list<string>, answered: list<array{0: string, 1: string}>}
     */
    private static function behind(array $input): array
    {
        $conversation = $input['conversation'] ?? [];
        $ours = [];
        foreach ($conversation['recent_matched_emails'] ?? [] as $row) {
            if (($row['direction'] ?? '') === 'to_customer') {
                $ours[] = $row['body'] ?? '';
            }
        }
        foreach ($conversation['recent_whatsapp_messages'] ?? [] as $row) {
            if (($row['direction'] ?? '') === 'outbound') {
                $ours[] = $row['body'] ?? '';
            }
        }
        foreach ($conversation['recent_activities'] ?? [] as $row) {
            if (($row['direction'] ?? '') === 'outbound') {
                $ours[] = $row['body'] ?? '';
            }
        }
        $answers = $input['brand_knowledge']['answers'] ?? [];
        $parts = array_filter([
            ...($input['manager_guidance'] ?? []),
            ...array_column($answers, 'answer'),
            ...array_column(array_filter($input['brand_knowledge']['documents'] ?? [], fn ($row) => ($row['kind'] ?? '') !== 'background_document'), 'excerpt'),
            (string) ($input['project_evidence']['reviewed_brand_terms'] ?? ''),
            (string) ($input['project_evidence']['approved_quote']['scope'] ?? ''),
            ...$ours,
            (string) ($conversation['reply_target']['body'] ?? ''),
            (string) ($conversation['latest_customer_update']['body'] ?? ''),
        ], fn ($part) => is_string($part) && $part !== '');

        return [
            'said' => self::split(implode("\n", $parts)),
            'answered' => array_values(array_map(fn ($row) => [(string) ($row['question'] ?? ''), (string) ($row['answer'] ?? '')],
                array_filter($answers, fn ($row) => is_string($row['question'] ?? null) && is_string($row['answer'] ?? null)))),
        ];
    }
}
