<?php

namespace App\Services\Crm;

/**
 * A draft may not tell a customer to hold a payment, promise a refund, cancel an order or waive a charge unless
 * something stands behind it: a manager's instruction for this enquiry, the brand's own answers or terms, what
 * we already wrote to this customer, or the customer raising it themselves. A draft that introduced "please
 * hold the payment" on its own (audit 2026-12-01) is the case this exists for: the sentence comes out and the
 * suspicion goes to staff as a note. It reads words, so it catches the plain cases and no more.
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
            .'|\b(?:приостанов\pL*|задерж\pL*|отлож\pL*)\s+(?:оплат\pL*|плат[её]ж\pL*|перевод\pL*)\b|\bне\s+(?:оплачивайте|платите|переводите)\b)',
        'refund' => '(?:\b(?:refund\pL*|reimburs\pL*|money\s+back|credit\s+note)\b|\b(?:rückerstatt\pL*|erstatten|gutschrift\pL*)\b|\brembours\pL*\b|\breembols\pL*\b'
            .'|\bвозврат\pL*\s+(?:средств|денег|оплаты|платежа)\b|\bверн[её]м\s+(?:деньги|оплату|средства)\b)',
        'cancellation' => '(?:\b(?:cancel\pL*|void(?:ed|ing)?)\b[^.!?\n]{0,40}\b(?:order|invoice|payment|contract|booking)\b|\b(?:order|invoice|contract|booking)\b[^.!?\n]{0,40}\b(?:cancel\pL*|voided)\b'
            .'|\bstornier\pL*\b|\bannul\pL*\b[^.!?\n]{0,40}\b(?:commande|facture|paiement|pedido|factura|pago)\b'
            .'|\b(?:отмен\pL*|аннулир\pL*)\b[^.!?\n]{0,40}\b(?:заказ\pL*|сч[её]т\pL*|оплат\pL*)\b)',
        'waiver' => '(?:\bwaiv\pL*\b|\b(?:will\s+not|won[’\']t)\s+charge\b|\bberechnen\s+wir\s+(?:ihnen\s+)?nicht\b|\berlassen\s+wir\b|\bne\s+(?:vous\s+)?facturerons\s+pas\b|\bno\s+le\s+cobraremos\b|\bне\s+будем\s+взимать\b)',
    ];

    /** The first sentence that changes payment or agreed terms with nothing behind it, or null. */
    public static function sentence(string $text, array $input): ?string
    {
        $behind = null;
        foreach (preg_split('/\R+|(?<=[.!?。！？])\h+/u', $text) ?: [] as $sentence) {
            $sentence = trim($sentence);
            if ($sentence === '') {
                continue;
            }
            foreach (self::KINDS as $pattern) {
                if (preg_match('~'.$pattern.'~iu', $sentence) !== 1) {
                    continue;
                }
                $behind ??= self::behind($input);
                if (preg_match('~'.$pattern.'~iu', $behind) !== 1) {
                    return $sentence;
                }
            }
        }

        return null;
    }

    /** Everything that may stand behind such a sentence. */
    private static function behind(array $input): string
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

        return implode("\n", array_filter([
            ...($input['manager_guidance'] ?? []),
            ...array_column($input['brand_knowledge']['answers'] ?? [], 'answer'),
            ...array_column(array_filter($input['brand_knowledge']['documents'] ?? [], fn ($row) => ($row['kind'] ?? '') !== 'background_document'), 'excerpt'),
            (string) ($input['project_evidence']['reviewed_brand_terms'] ?? ''),
            (string) ($input['project_evidence']['approved_quote']['scope'] ?? ''),
            ...$ours,
            (string) ($conversation['reply_target']['body'] ?? ''),
            (string) ($conversation['latest_customer_update']['body'] ?? ''),
        ], fn ($part) => is_string($part) && $part !== ''));
    }
}
