<?php

namespace App\Services\Crm;

/** Local search terms for a multi-topic enquiry. These are never instructions or commercial facts. */
final class EmailQuestionPlan
{
    private const PARTNER = '/\b(resell\pL*|wholesale|distribut[oe]r|white[- ]label|private[- ]label|manufacturing partner|revendeur|grossiste|wiederverkäufer|mayorista|distribuidor|оптов\pL*|реселлер\pL*)\b/iu';

    /**
     * A topic a line may name, with the library's usual words for it. Each is looked up on its own and may add
     * a match to what the customer's own words found; it never decides which of those are kept. A proof is not a
     * sample: with "proof" among the sample words, a question about paying for a sample pack was answered from
     * the proofing answer alone (audit 2026-12-01).
     */
    private const TOPICS = [
        'samples' => ['samples sample', '/sample|échantillon|muestra|muster|образец/iu'],
        'pricing' => ['pricing price quantity', '/price|pricing|quote|prix|tarif|precio|preis|цен[аыу]/iu'],
        'shipping' => ['shipping delivery transit', '/shipping|delivery|livraison|entrega|versand|доставк/iu'],
        'referral' => ['commission referral affiliate', '/referral|commission|affiliate|partner(?:ship)?\s+program|parrainage|provision|comisi[oó]n|комисси/iu'],
        'payment' => ['payment prepayment invoice', '/\b(?:pay(?:ments?|ing|able)?|prepay\pL*|invoic\pL*|rechnung\pL*|bezahl\pL*|zahlung\pL*|vorkasse|paiement\pL*|factur\pL*|pagos?|pagar|оплат\pL*|предоплат\pL*)\b/iu'],
        'customs' => ['invoice customs duty', '/customs|duties|douane|aduana|zoll|тамож/iu'],
        'partner' => ['reseller wholesale partner', self::PARTNER],
    ];

    /** Whether a text is a reseller's, a distributor's or a white-label buyer's: their prices are not the public lists. */
    public static function partner(string $text): bool
    {
        return preg_match(self::PARTNER, $text) === 1;
    }

    public static function needed(string $request): bool
    {
        return mb_strlen($request) > 650 || substr_count($request, '?') + substr_count($request, '？') >= 2
            || preg_match('/(?:^|\R)\s*(?:[23][.)]|[②③２３])\s/u', $request) === 1 || preg_match(self::PARTNER, $request) === 1;
    }

    /**
     * @param list<string> $phrases the request's topics in the library's own words (EmailSearchPlanner). They are
     *                              looked up first; what a topic is (a sample, a reseller's price) is still read by
     *                              the patterns below, from the customer's words and the phrase alike.
     */
    public static function searches(string $request, string $background = '', array $phrases = [], bool $plannedOnly = false): array
    {
        $partner = self::partner($request.' '.$background.' '.implode(' ', $phrases));
        $questions = [];
        $lines = preg_split('/\R+|;\h*|(?<=[?!？。!])\h*|(?<=\.)\h+/u', mb_substr($request, 0, 12000), -1, PREG_SPLIT_NO_EMPTY);
        // A successful plan for a staff-directed email already selected its topics. Turning every sentence of
        // the entire thread into another search here undid that choice. Without a plan the local search stands.
        $lines = $plannedOnly && $phrases ? $phrases : [...$phrases, ...$lines, mb_substr($background, 0, 600)];
        foreach (array_unique(array_map('trim', $lines)) as $line) {
            if (mb_strlen($line) < 4) {
                continue;
            }
            $topics = [];
            foreach (self::TOPICS as $topic => [$aliases, $pattern]) {
                if (preg_match($pattern, $line)) {
                    $topics[$topic] = $aliases;
                }
            }
            $scope = match (true) {
                isset($topics['samples']) => 'samples',
                isset($topics['referral']) => 'referral',
                preg_match('/\b(?:retail|rrp|prix public|precio minorista|einzelhandelspreis|розничн\pL*)\b/iu', $line) === 1 => 'retail',
                isset($topics['pricing']) => $partner ? 'partner_pricing' : 'retail',
                default => 'operations',
            };
            // `alternate` is every alias of the line in one string (the pre-filter and the trace read it);
            // `aliases` keeps them topic by topic, which is how they are searched.
            $questions[] = ['id' => 'q'.(count($questions) + 1), 'need' => mb_substr($line, 0, 320),
                'search' => mb_substr($line, 0, 500), 'alternate' => implode(' ', $topics), 'aliases' => array_values($topics), 'scope' => $scope];
            if (count($questions) === 16) {
                break;
            }
        }

        return ['partner_purchase' => $partner, 'questions' => $questions];
    }
}
