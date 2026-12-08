<?php

namespace App\Services\Crm;

use App\Models\Guest;
use App\Models\Inquiry;
use App\Models\Organization;
use App\Services\Portal\PortalBootstrap;

/**
 * Which currency an enquiry is priced in, and what we already quoted its customer. Both are settled here, once,
 * from the record and the whole captured conversation, before a draft is written or checked: the writer is told
 * the answer and its reason, and EmailPriceCheck holds the draft to it. Left to the writer, a UK enquiry was
 * quoted in the organisation's default currency and a quotation staff had sent in another currency was asked for
 * again (audit 2026-12-01).
 *
 * A figure recorded on the lead (the deal value, the rate) is the team's own bookkeeping and never a quotation.
 */
final class EmailPricing
{
    /** National currency by region, for the markets a sales team meets. An unknown region settles nothing. */
    private const REGION_CURRENCY = [
        'GB' => 'GBP', 'IM' => 'GBP', 'JE' => 'GBP', 'GG' => 'GBP', 'US' => 'USD', 'CA' => 'CAD', 'AU' => 'AUD', 'NZ' => 'NZD',
        'CH' => 'CHF', 'LI' => 'CHF', 'SE' => 'SEK', 'NO' => 'NOK', 'DK' => 'DKK', 'PL' => 'PLN', 'CZ' => 'CZK', 'HU' => 'HUF',
        'RO' => 'RON', 'IS' => 'ISK', 'JP' => 'JPY', 'SG' => 'SGD', 'HK' => 'HKD', 'AE' => 'AED', 'SA' => 'SAR', 'IN' => 'INR',
        'ZA' => 'ZAR', 'IL' => 'ILS', 'TR' => 'TRY', 'UA' => 'UAH', 'MX' => 'MXN', 'BR' => 'BRL',
        'AT' => 'EUR', 'BE' => 'EUR', 'BG' => 'EUR', 'HR' => 'EUR', 'CY' => 'EUR', 'EE' => 'EUR', 'FI' => 'EUR', 'FR' => 'EUR',
        'DE' => 'EUR', 'GR' => 'EUR', 'IE' => 'EUR', 'IT' => 'EUR', 'LV' => 'EUR', 'LT' => 'EUR', 'LU' => 'EUR', 'MT' => 'EUR',
        'NL' => 'EUR', 'PT' => 'EUR', 'SK' => 'EUR', 'SI' => 'EUR', 'ES' => 'EUR', 'MC' => 'EUR',
    ];

    /** European countries with a currency of their own, where a price list in euros is the one they are quoted from. */
    private const EUROPE_OUTSIDE_THE_EURO = ['SE', 'NO', 'DK', 'PL', 'CZ', 'HU', 'RO', 'IS', 'CH', 'LI', 'GB', 'IM', 'JE', 'GG'];

    /** Calling codes that name one country. +1 and +7 are shared and settle nothing. */
    private const CALLING = [
        '44' => 'GB', '61' => 'AU', '64' => 'NZ', '353' => 'IE', '49' => 'DE', '33' => 'FR', '34' => 'ES', '39' => 'IT',
        '31' => 'NL', '32' => 'BE', '43' => 'AT', '41' => 'CH', '45' => 'DK', '46' => 'SE', '47' => 'NO', '358' => 'FI',
        '372' => 'EE', '371' => 'LV', '370' => 'LT', '48' => 'PL', '351' => 'PT', '30' => 'GR', '420' => 'CZ', '36' => 'HU',
        '971' => 'AE', '65' => 'SG', '852' => 'HK', '81' => 'JP', '91' => 'IN', '27' => 'ZA', '972' => 'IL',
    ];

    private const DOLLARS = ['USD', 'CAD', 'AUD', 'NZD', 'SGD', 'HKD'];

    /** What the lead intake and the model write where nobody named a currency: a default, not a choice. */
    private const UNCHOSEN = 'EUR';

    /** One quotation is kept whole up to this length; a longer one keeps what it is for and its last priced lines. */
    private const PASSAGE = 1200;

    /**
     * A figure in such a sentence is the customer's budget or somebody else's price: we said it, we did not quote
     * it. The budget has to be somebody's ("your budget", "a budget of"): "our budget range" is a product, and the
     * Spanish "presupuesto" alone is our own quotation.
     */
    private const NOT_OUR_PRICE = '/(?<![\pL\d])(?:(?:your|their|the\s+(?:client|customer|buyer)[’\']?s?|max(?:imum)?|stated|available)\s+budget|budget\s+(?:of|is|was|around|about|up\s+to|limit|ceiling)'
        .'|(?:ihr|euer|dein)\pL{0,2}\s+budget|budget\s+(?:von|liegt|beträgt)|(?:votre|leur)\s+budget|budget\s+(?:de|est)|presupuesto\s+(?:máximo|disponible|límite)'
        .'|(?:ваш|их)\pL*\s+бюджет\pL*|бюджет\pL*\s+(?:до|около|составляет)'
        .'|(?:another|other|different|previous|current|existing)\s+(?:supplier|vendor|provider|printer|manufacturer)s?|competitor\pL*|competing\s+(?:offer|quote)s?'
        .'|konkurren\pL*|andere[rn]?\s+(?:anbieter|lieferant\pL*)|autre\s+fournisseur\pL*|concurren\pL*|otro\s+proveedor|la\s+competencia|друг\pL*\s+поставщик\pL*|конкурент\pL*)(?![\pL\d])/iu';

    /**
     * What the record and the conversation say about money. Read from every captured message as it was fetched,
     * before the brief or the provider's limits shorten anything.
     */
    public static function evidence(Inquiry $lead, ?Guest $guest, Organization $org, array $emails, array $whatsapp, array $activities): array
    {
        // The customer's country by their own record; failing that, the market of our own site they enquired on.
        $site = self::siteCountry($lead);
        $country = self::country($guest) ?? $site;
        // $ours is what we wrote in the conversation being answered; $apart what we wrote this contact in another
        // email thread, which may be another order's (a saved builder quote, a payment reminder).
        $ours = $apart = [];
        $theirs = '';
        foreach ($emails as $row) {
            $said = [];
            if (($row['direction'] ?? '') === 'to_customer') {
                $said[] = (string) ($row['body'] ?? '');
            } elseif (($row['direction'] ?? '') === 'from_customer') {
                $theirs .= "\n".($row['body'] ?? '');
            }
            // Our own words the customer quoted back are ours whichever message carried them.
            if (! empty($row['customer_quoted_team_text'])) {
                $said[] = (string) $row['customer_quoted_team_text'];
            }
            foreach ($said as $text) {
                $message = ['at' => $row['sent_at'] ?? null, 'channel' => 'email', 'text' => $text];
                // The mailbox reader says which thread is being answered; where it cannot, every thread is this one.
                if (($row['same_thread'] ?? true) === false) {
                    $apart[] = $message;
                } else {
                    $ours[] = $message;
                }
            }
        }
        foreach ($whatsapp as $row) {
            if (($row['direction'] ?? '') === 'outbound') {
                $ours[] = ['at' => $row['sent_at'] ?? null, 'channel' => 'whatsapp', 'text' => (string) ($row['body'] ?? '')];
            } else {
                $theirs .= "\n".($row['body'] ?? '');
            }
        }
        foreach ($activities as $row) {
            if (($row['kind'] ?? '') !== 'email') {
                continue;
            }
            if (($row['direction'] ?? '') === 'outbound') {
                $ours[] = ['at' => $row['at'] ?? null, 'channel' => 'email', 'text' => (string) ($row['body'] ?? '')];
            } elseif (($row['direction'] ?? '') === 'inbound') {
                $theirs .= "\n".($row['body'] ?? '');
            }
        }
        $chosen = self::chosenCurrency($lead);
        $recorded = array_filter([
            'deal_value' => $lead->total_value, 'rate' => $lead->rate_offered, 'currency' => $chosen,
        ], fn ($value) => $value !== null);

        return array_filter([
            'quoted_by_us' => self::quoted($ours),
            // Kept apart until the currency is settled (settle()): never handed to the writer under this name.
            'quoted_in_other_threads' => self::quoted($apart, 3, 1800),
            'customer_wrote_in' => self::currencyOf($theirs),
            'recorded_on_lead' => $chosen,
            // EUR that may be the intake's default is weak, not worthless: a market's own form sends it too (a lead
            // from the Spanish site). It gives way to the customer's country and still comes before the house's currency.
            'lead_default_currency' => $chosen === null && strtoupper(trim((string) $lead->currency)) === self::UNCHOSEN ? self::UNCHOSEN : null,
            'customer_country' => $country,
            'country_currency' => $country ? (self::REGION_CURRENCY[$country] ?? null) : null,
            // The market of the brand's own site the enquiry came through ("website_form · example.lv").
            'enquiry_site_currency' => $site ? (self::REGION_CURRENCY[$site] ?? null) : null,
            'house_currency' => PortalBootstrap::currency($org) ?: null,
            'crm_record_not_a_quotation' => $recorded,
        ], fn ($value) => $value !== null && $value !== []);
    }

    /**
     * The market an enquiry belongs to, as an ISO 3166-1 alpha-2 code: the customer's country by their own record,
     * failing that the country of our own site they enquired on, as evidence() reads them. Null when neither names
     * one. The knowledge search asks, to hand over only the answers kept for that market (KnowledgeItem::usableFor).
     */
    public static function market(Inquiry $lead, ?Guest $guest): ?string
    {
        return self::country($guest) ?? self::siteCountry($lead);
    }

    /**
     * The one currency of this enquiry and where it comes from, most binding first: the approved quote, a
     * manager's instruction, what we already quoted (in the thread being answered before any other thread), the
     * customer's own words, the lead's record, the customer's country when our prices exist in its currency, the
     * only currency our prices are in, the house currency.
     *
     * A figure of ours from another thread in another currency than the one settled comes back as
     * `quoted_elsewhere` (rows like `quoted_by_us`): for staff, never for the writer or the price check.
     */
    public static function settle(array $input): array
    {
        $pricing = $input['pricing'] ?? [];
        $quote = $input['project_evidence']['approved_quote'] ?? null;
        $said = fn (array $rows): string => implode("\n", array_column($rows, 'said'));
        $apart = $pricing['quoted_in_other_threads'] ?? [];
        // The customer's national currency: also what a bare dollar sign means in this conversation.
        $country = $pricing['country_currency'] ?? null;
        // The currencies our prices exist in: the brand's price list as a whole where the context read it, so that
        // the answer does not turn on which answers one search happened to return (a Latvian enquiry settled in
        // pounds when the UK prices were retrieved and in euros when none were). In our own list a bare dollar
        // sign is the house's dollar: the customer's country does not re-price it.
        $listed = is_array($pricing['listed_currencies'] ?? null) ? array_values($pricing['listed_currencies']) : self::listed(implode("\n", [
            ...array_column($input['brand_knowledge']['answers'] ?? [], 'answer'),
            ...array_column(array_filter($input['brand_knowledge']['documents'] ?? [], fn ($row) => ($row['kind'] ?? '') !== 'background_document'), 'excerpt'),
            (string) ($input['project_evidence']['reviewed_brand_terms'] ?? ''),
        ]), $pricing['house_currency'] ?? null);
        $guidance = '';
        foreach (array_reverse($input['manager_guidance'] ?? []) as $line) {
            if (self::currencies($line, $country)) {
                $guidance = $line;
                break;
            }
        }
        $candidates = [
            'approved_quote' => ($quote['status'] ?? '') === 'valid' ? [$quote['currency'] ?? null] : [],
            'manager_instruction' => self::currencies($guidance, $country),
            // What we quoted in the thread being answered comes before a figure of ours in another thread.
            'our_earlier_quotation' => self::currencies($said($pricing['quoted_by_us'] ?? []), $country) ?: self::currencies($said($apart), $country),
            // The currency of a customer's budget is the enquiry's only when we price in it at all.
            'customer_wrote' => ! $listed || in_array($pricing['customer_wrote_in'] ?? null, $listed, true) ? [$pricing['customer_wrote_in'] ?? null] : [],
            'recorded_on_lead' => [$pricing['recorded_on_lead'] ?? null],
            'customer_country' => $country && in_array($country, $listed, true) ? [$country] : [],
            // A European customer outside the euro is quoted from a price list in euros when we have one.
            'customer_region' => $country && ! in_array($country, $listed, true) && in_array('EUR', $listed, true)
                && in_array($pricing['customer_country'] ?? null, self::EUROPE_OUTSIDE_THE_EURO, true) ? ['EUR'] : [],
            'recorded_on_lead_by_default' => ! $listed || in_array($pricing['lead_default_currency'] ?? null, $listed, true) ? [$pricing['lead_default_currency'] ?? null] : [],
        ];
        // What is left says only what we price in, never what this customer is priced in.
        $fallbacks = [
            'only_currency_of_our_prices' => count($listed) === 1 ? $listed : [],
            'house_currency' => in_array($pricing['house_currency'] ?? null, $listed, true) ? [$pricing['house_currency']] : [],
        ];
        $first = function (array $candidates): array {
            foreach ($candidates as $reason => $codes) {
                $codes = array_values(array_filter($codes, fn ($code) => is_string($code) && preg_match('/^[A-Z]{3}$/', $code)));
                if ($codes) {
                    return [$codes[0], $reason];
                }
            }

            return [null, null];
        };
        [$currency, $basis] = $first($candidates);
        $conflict = null;
        if ($currency === null) {
            // Two cases in which our list is no price for this customer, and none is stated until staff say so:
            // the enquiry came through the brand's own site for a market we hold no prices for (a Latvian site's
            // enquiry met a price list in pounds: those are another market's courses), or we price in several
            // currencies and the customer's is none of them (which of ours would be a guess; the owner quotes
            // such customers by hand). A brand with one currency quotes it to a customer from anywhere, as before.
            $site = $pricing['enquiry_site_currency'] ?? null;
            $theirs = $pricing['customer_wrote_in'] ?? $country;
            if (is_string($site) && $listed && ! in_array($site, $listed, true)) {
                $conflict = ['market' => $site, 'from' => 'enquiry_site', 'listed' => $listed];
            } elseif (is_string($theirs) && count($listed) > 1 && ! in_array($theirs, $listed, true)) {
                $conflict = ['market' => $theirs, 'from' => isset($pricing['customer_wrote_in']) ? 'customer_wrote' : 'customer_country', 'listed' => $listed];
            }
            [$currency, $basis] = $conflict ? [null, 'no_price_for_this_market'] : $first($fallbacks);
        }
        unset($pricing['currency'], $pricing['currency_basis'], $pricing['record_differs'], $pricing['quoted_in_other_threads'], $pricing['lead_default_currency'],
            $pricing['listed_currencies'], $pricing['enquiry_site_currency'], $pricing['market_conflict'], $pricing['no_price_for_this_market']);
        // To staff the default is what the lead records: one reason on the screen, two places in the order.
        $settled = ['currency' => $currency, 'currency_basis' => $basis === 'recorded_on_lead_by_default' ? 'recorded_on_lead' : ($basis ?? 'not_established')];
        // Only a current manager instruction supplies a batch offer; neither CRM values nor customer budgets do.
        unset($pricing['manager_offer']);
        $instructions = $input['manager_guidance'] ?? [];
        if (($quote['status'] ?? null) !== 'valid' && $currency && $instructions
            && ($offer = EmailPriceCheck::offerForDraft($instructions, $currency, $input['editable_draft']['body'] ?? ''))) {
            $conversation = $input['conversation'] ?? [];
            $request = $conversation['latest_customer_update']['body'] ?? $conversation['reply_target']['body']
                ?? implode(' ', [$input['lead']['requests'] ?? '', $input['lead']['notes'] ?? '', $conversation['pasted_correspondence'] ?? '']);
            if (isset($offer['unit_equivalent']) && !preg_match('/\b(?:no|omit|skip|without|don[’\']t need|do not need)\h+(?:an? |the )?(?:unit price|per[- ]unit price)\b/iu', $request)
                && preg_match('/\b(?:unit (?:price|pricing|cost)|per[- ](?:unit|card) (?:price|pricing|cost)|unit and (?:batch|total)|prix unitaire|precio unitario|stückpreis|einzelpreis|цен[ау] за (?:штуку|единицу))\b/iu', $request)) {
                $offer['unit_requested'] = true;
            }
            $settled['manager_offer'] = $offer;
        }
        if ($conflict) {
            // For the server's check and the staff note, with the currencies named; for the writer, without them.
            $settled['market_conflict'] = $conflict;
            $settled['no_price_for_this_market'] = 'Our listed prices are for another market than this customer\'s. State no amount: say the price for their market is being confirmed.';
        }
        // The lead's record naming another currency is for staff to put right, not for the customer to read.
        if ($currency && isset($pricing['recorded_on_lead']) && $pricing['recorded_on_lead'] !== $currency) {
            $settled['record_differs'] = 'The lead records '.$pricing['recorded_on_lead'].': a note for staff, never for the email.';
            unset($pricing['crm_record_not_a_quotation']['currency']);
        }
        // A figure of ours in another thread stands with the rest when it is in this enquiry's currency. In another
        // currency it is another order's (a saved builder quote, a payment reminder): staff are told, like the
        // record that differs, and it is neither restated nor silently dropped.
        $quoted = $pricing['quoted_by_us'] ?? [];
        $elsewhere = [];
        foreach ($apart as $row) {
            $codes = self::currencies((string) ($row['said'] ?? ''), $country);
            if ($currency && $codes && ! in_array($currency, $codes, true)) {
                $elsewhere[] = $row;
            } elseif (count($quoted) < 6) {
                $quoted[] = $row;
            }
        }
        if ($elsewhere) {
            $settled['quoted_elsewhere'] = $elsewhere;
        }
        if ($apart) {
            unset($pricing['quoted_elsewhere']);
        }
        unset($pricing['quoted_by_us']);

        return [...$settled, ...($quoted ? ['quoted_by_us' => $quoted] : []), ...$pricing];
    }

    /** Every figure a draft may restate because we already told this customer: read with the settled currency. */
    public static function quotedAmounts(array $input): array
    {
        $said = implode("\n", array_column($input['pricing']['quoted_by_us'] ?? [], 'said'));

        return $said === '' ? [] : EmailPriceCheck::amountsIn($said, (string) ($input['pricing']['currency'] ?? ''));
    }

    /** The passages of our own messages that state a price, each with the lines around it that say for what. */
    private static function quoted(array $messages, int $most = 6, int $budget = 3200): array
    {
        usort($messages, fn ($a, $b) => (strtotime((string) $b['at']) ?: 0) <=> (strtotime((string) $a['at']) ?: 0));
        $out = [];
        $seen = [];
        foreach ($messages as $message) {
            $said = self::passage((string) $message['text']);
            $key = mb_strtolower(preg_replace('/\s+/u', ' ', $said));
            if ($said === '' || isset($seen[$key]) || mb_strlen($said) > $budget) {
                continue;
            }
            $seen[$key] = true;
            $budget -= mb_strlen($said);
            $out[] = array_filter(['at' => $message['at'], 'channel' => $message['channel'], 'said' => $said]);
            if (count($out) === $most) {
                break;
            }
        }

        return $out;
    }

    /**
     * What one message of ours quoted: its priced lines with the item or quantity on the lines before and the tax
     * basis on the line after. Whole lines only. An itemised quotation longer than the limit keeps its opening
     * lines and its last priced ones, the total among them: cut in the middle of "£1,590.00" the total was lost
     * and "£1" stood in its place.
     */
    private static function passage(string $text): string
    {
        $lines = [];
        foreach (preg_split('/\R/u', trim($text)) ?: [] as $line) {
            // A paragraph written on one line is read sentence by sentence, so a cut never falls inside a figure.
            foreach (mb_strlen($line) > 300 ? (preg_split('/(?<=[.!?;])\s+/u', $line) ?: [$line]) : [$line] as $part) {
                $lines[] = self::ourFigures($part);
            }
        }
        $priced = array_keys(array_filter($lines, fn ($line) => EmailPriceCheck::amountsIn($line, '', true) !== []));
        if (! $priced) {
            return '';
        }
        [$first, $last] = [min($priced), max($priced)];
        $kept = fn (array $rows): array => array_values(array_filter(array_map('trim', $rows), fn ($line) => $line !== ''));
        // The quantity or the item often stands on the line before its price, the tax basis on the line after.
        $before = $kept(array_slice($lines, max(0, $first - 2), min(2, $first)));
        $body = $kept(array_slice($lines, $first, $last - $first + 2));
        if (mb_strlen(implode("\n", [...$before, ...$body])) <= self::PASSAGE) {
            return implode("\n", [...$before, ...$body]);
        }
        // Too long for one passage: what it is for, then from the end as many whole lines as fit.
        $before = array_map(fn ($line) => mb_strlen($line) > 200 ? preg_replace('/\s+\S*$/u', '', mb_substr($line, 0, 200)).' …' : $line, $before);
        $room = self::PASSAGE - mb_strlen(implode("\n", $before)) - 6;
        $tail = [];
        foreach (array_reverse($body) as $line) {
            if (mb_strlen($line) + 1 > $room) {
                break;
            }
            $room -= mb_strlen($line) + 1;
            array_unshift($tail, $line);
        }
        if (! $tail) {
            // One unbroken line longer than a passage: its end, cut between words.
            $tail = [(string) preg_replace('/^\S*\s+/u', '', mb_substr((string) end($body), -$room))];
        }

        return implode("\n", [...$before, ...(count($tail) < count($body) ? ['[…]'] : []), ...$tail]);
    }

    /** A line of ours without the sentences that name the customer's budget or another supplier's price. */
    private static function ourFigures(string $line): string
    {
        if (preg_match(self::NOT_OUR_PRICE, $line) !== 1) {
            return $line;
        }
        $kept = array_filter(preg_split('/(?<=[.!?;])\s+/u', $line) ?: [],
            fn ($sentence) => preg_match(self::NOT_OUR_PRICE, $sentence) !== 1 || EmailPriceCheck::amountsIn($sentence, '', true) === []);

        return implode(' ', $kept);
    }

    /**
     * The lead's currency when somebody chose it. The intake and the model write EUR where none was sent, so EUR
     * beside no value, rate or payment is a default and no evidence (it outranked a UK customer's country).
     * "XXX" is the record's own word for a value without a currency.
     */
    private static function chosenCurrency(Inquiry $lead): ?string
    {
        $code = strtoupper(trim((string) $lead->currency));
        if (preg_match('/^[A-Z]{3}$/', $code) !== 1 || $code === 'XXX') {
            return null;
        }
        $money = array_filter([$lead->total_value, $lead->rate_offered, $lead->paid_amount], fn ($value) => (float) $value != 0.0);

        return $code === self::UNCHOSEN && ! $money ? null : $code;
    }

    /** The currencies a price list is written in, most used first; a bare dollar sign in it is the house's dollar. */
    public static function listed(string $text, ?string $house): array
    {
        return self::currencies($text, EmailPriceCheck::ownDollar($house));
    }

    /** The currency a text prices in when it uses one: the customer's "our budget is £2,000", "please quote in AUD". */
    private static function currencyOf(string $text): ?string
    {
        $codes = self::currencies($text, null);
        if (! $codes && preg_match_all('/(?<![\pL\d])(USD|EUR|GBP|AUD|CAD|NZD|CHF|SEK|NOK|DKK|PLN|JPY|SGD|HKD|AED)(?![\pL\d])/u', $text, $named)) {
            $codes = array_values(array_unique($named[1]));
        }

        return count($codes) === 1 ? $codes[0] : null;
    }

    /**
     * Distinct currencies of the amounts in a text, most used first. A bare dollar sign takes the hint: the
     * customer's dollar in the conversation, the house's in our own list. A code counts as it is written, so
     * "all 3 sizes for €500" names one currency and not the lek.
     */
    private static function currencies(string $text, ?string $hint): array
    {
        if (trim($text) === '') {
            return [];
        }
        $counts = [];
        foreach (EmailPriceCheck::amountsIn($text, in_array($hint, self::DOLLARS, true) ? $hint : '', true) as $amount) {
            $code = strtok($amount, ' ');
            if (preg_match('/^[A-Z]{3}$/', (string) $code)) {
                $counts[$code] = ($counts[$code] ?? 0) + 1;
            }
        }
        arsort($counts);

        return array_keys($counts);
    }

    /** The customer's country: the contact's own field, else their address's country domain, else their calling code. */
    /** The country of the brand's own site an enquiry came through, by its country domain; a .com names none. */
    private static function siteCountry(Inquiry $lead): ?string
    {
        if (preg_match('/([a-z0-9-]+(?:\.[a-z0-9-]+)+)\s*$/i', (string) ($lead->external_source ?: $lead->source), $found) !== 1) {
            return null;
        }
        $domain = strtolower((string) substr(strrchr($found[1], '.') ?: '', 1));
        if (strlen($domain) !== 2 || in_array($domain, CustomerIdentity::BORROWED_DOMAINS, true)) {
            return null;
        }
        $region = $domain === 'uk' ? 'GB' : strtoupper($domain);

        return isset(self::REGION_CURRENCY[$region]) ? $region : null;
    }

    private static function country(?Guest $guest): ?string
    {
        if (! $guest) {
            return null;
        }
        if ($code = LeadCountries::codeOf((string) $guest->country)) {
            return $code;
        }
        $domain = strtolower((string) substr(strrchr((string) $guest->email, '.') ?: '', 1));
        if (strlen($domain) === 2 && ! in_array($domain, CustomerIdentity::BORROWED_DOMAINS, true)) {
            $region = $domain === 'uk' ? 'GB' : strtoupper($domain);
            if (isset(self::REGION_CURRENCY[$region])) {
                return $region;
            }
        }
        foreach ([$guest->phone, $guest->mobile] as $number) {
            $number = (string) preg_replace('/^\s*00/', '+', trim((string) $number));
            if (! str_starts_with($number, '+')) {
                continue;
            }
            $digits = (string) preg_replace('/\D+/', '', $number);
            foreach ([3, 2] as $length) {
                if (isset(self::CALLING[substr($digits, 0, $length)])) {
                    return self::CALLING[substr($digits, 0, $length)];
                }
            }
        }

        return null;
    }
}
