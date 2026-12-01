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

    /** Calling codes that name one country. +1 and +7 are shared and settle nothing. */
    private const CALLING = [
        '44' => 'GB', '61' => 'AU', '64' => 'NZ', '353' => 'IE', '49' => 'DE', '33' => 'FR', '34' => 'ES', '39' => 'IT',
        '31' => 'NL', '32' => 'BE', '43' => 'AT', '41' => 'CH', '45' => 'DK', '46' => 'SE', '47' => 'NO', '358' => 'FI',
        '372' => 'EE', '371' => 'LV', '370' => 'LT', '48' => 'PL', '351' => 'PT', '30' => 'GR', '420' => 'CZ', '36' => 'HU',
        '971' => 'AE', '65' => 'SG', '852' => 'HK', '81' => 'JP', '91' => 'IN', '27' => 'ZA', '972' => 'IL',
    ];

    /** Country domains that businesses everywhere use for their sound: they say nothing about the country. */
    private const BORROWED_DOMAINS = ['io', 'co', 'ai', 'me', 'tv', 'cc', 'ly', 'fm', 'gg', 'to', 'sh', 'so', 'la', 'ws', 'vc', 'im', 'is', 'in', 'us'];

    private const DOLLARS = ['USD', 'CAD', 'AUD', 'NZD', 'SGD', 'HKD'];

    /**
     * What the record and the conversation say about money. Read from every captured message as it was fetched,
     * before the brief or the provider's limits shorten anything.
     */
    public static function evidence(Inquiry $lead, ?Guest $guest, Organization $org, array $emails, array $whatsapp, array $activities): array
    {
        $country = self::country($guest);
        $ours = [];
        $theirs = '';
        foreach ($emails as $row) {
            if (($row['direction'] ?? '') === 'to_customer') {
                $ours[] = ['at' => $row['sent_at'] ?? null, 'channel' => 'email', 'text' => (string) ($row['body'] ?? '')];
            } elseif (($row['direction'] ?? '') === 'from_customer') {
                $theirs .= "\n".($row['body'] ?? '');
            }
            // Our own words the customer quoted back are ours whichever message carried them.
            if (! empty($row['customer_quoted_team_text'])) {
                $ours[] = ['at' => $row['sent_at'] ?? null, 'channel' => 'email', 'text' => (string) $row['customer_quoted_team_text']];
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
        $recorded = array_filter([
            'deal_value' => $lead->total_value, 'rate' => $lead->rate_offered, 'currency' => $lead->currency ?: null,
        ], fn ($value) => $value !== null);

        return array_filter([
            'quoted_by_us' => self::quoted($ours),
            'customer_wrote_in' => self::currencyOf($theirs),
            'recorded_on_lead' => strtoupper(trim((string) $lead->currency)) ?: null,
            'customer_country' => $country,
            'country_currency' => $country ? (self::REGION_CURRENCY[$country] ?? null) : null,
            'house_currency' => PortalBootstrap::currency($org) ?: null,
            'crm_record_not_a_quotation' => $recorded,
        ], fn ($value) => $value !== null && $value !== []);
    }

    /**
     * The one currency of this enquiry and where it comes from, most binding first: the approved quote, a
     * manager's instruction, what we already quoted, the customer's own words, the lead's record, the customer's
     * country when our prices exist in its currency, the only currency our prices are in, the house currency.
     */
    public static function settle(array $input): array
    {
        $pricing = $input['pricing'] ?? [];
        $quote = $input['project_evidence']['approved_quote'] ?? null;
        $quoted = implode("\n", array_column($pricing['quoted_by_us'] ?? [], 'said'));
        // The customer's national currency: also what a bare dollar sign means in this conversation.
        $country = $pricing['country_currency'] ?? null;
        $listed = self::currencies(implode("\n", [
            ...array_column($input['brand_knowledge']['answers'] ?? [], 'answer'),
            ...array_column(array_filter($input['brand_knowledge']['documents'] ?? [], fn ($row) => ($row['kind'] ?? '') !== 'background_document'), 'excerpt'),
            (string) ($input['project_evidence']['reviewed_brand_terms'] ?? ''),
        ]), $country);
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
            'our_earlier_quotation' => self::currencies($quoted, $country),
            // The currency of a customer's budget is the enquiry's only when we price in it at all.
            'customer_wrote' => ! $listed || in_array($pricing['customer_wrote_in'] ?? null, $listed, true) ? [$pricing['customer_wrote_in'] ?? null] : [],
            'recorded_on_lead' => [$pricing['recorded_on_lead'] ?? null],
            'customer_country' => $country && in_array($country, $listed, true) ? [$country] : [],
            'only_currency_of_our_prices' => count($listed) === 1 ? $listed : [],
            'house_currency' => in_array($pricing['house_currency'] ?? null, $listed, true) ? [$pricing['house_currency']] : [],
        ];
        $currency = $basis = null;
        foreach ($candidates as $reason => $codes) {
            $codes = array_values(array_filter($codes, fn ($code) => is_string($code) && preg_match('/^[A-Z]{3}$/', $code)));
            if ($codes) {
                [$currency, $basis] = [$codes[0], $reason];
                break;
            }
        }
        unset($pricing['currency'], $pricing['currency_basis'], $pricing['record_differs']);
        $settled = ['currency' => $currency, 'currency_basis' => $basis ?? 'not_established'];
        // The lead's record naming another currency is for staff to put right, not for the customer to read.
        if ($currency && isset($pricing['recorded_on_lead']) && $pricing['recorded_on_lead'] !== $currency) {
            $settled['record_differs'] = 'The lead records '.$pricing['recorded_on_lead'].': a note for staff, never for the email.';
            unset($pricing['crm_record_not_a_quotation']['currency']);
        }

        return [...$settled, ...$pricing];
    }

    /** Every figure a draft may restate because we already told this customer: read with the settled currency. */
    public static function quotedAmounts(array $input): array
    {
        $said = implode("\n", array_column($input['pricing']['quoted_by_us'] ?? [], 'said'));

        return $said === '' ? [] : EmailPriceCheck::amountsIn($said, (string) ($input['pricing']['currency'] ?? ''));
    }

    /** The passages of our own messages that state a price, each with the lines around it that say for what. */
    private static function quoted(array $messages): array
    {
        usort($messages, fn ($a, $b) => (strtotime((string) $b['at']) ?: 0) <=> (strtotime((string) $a['at']) ?: 0));
        $out = [];
        $seen = [];
        $budget = 3200;
        foreach ($messages as $message) {
            $lines = preg_split('/\R/u', trim($message['text'])) ?: [];
            $priced = array_keys(array_filter($lines, fn ($line) => EmailPriceCheck::amountsIn($line) !== []));
            if (! $priced) {
                continue;
            }
            // The quantity or the item often stands on the line before its price, the tax basis on the line after.
            $from = max(0, min($priced) - 2);
            $said = trim(mb_substr(implode("\n", array_filter(array_slice($lines, $from, max($priced) - $from + 2), fn ($line) => trim($line) !== '')), 0, 700));
            $key = mb_strtolower(preg_replace('/\s+/u', ' ', $said));
            if ($said === '' || isset($seen[$key]) || mb_strlen($said) > $budget) {
                continue;
            }
            $seen[$key] = true;
            $budget -= mb_strlen($said);
            $out[] = array_filter(['at' => $message['at'], 'channel' => $message['channel'], 'said' => $said]);
            if (count($out) === 6) {
                break;
            }
        }

        return $out;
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

    /** Distinct currencies of the amounts in a text, most used first. A bare dollar sign is the customer's dollar. */
    private static function currencies(string $text, ?string $hint): array
    {
        if (trim($text) === '') {
            return [];
        }
        $counts = [];
        foreach (EmailPriceCheck::amountsIn($text, in_array($hint, self::DOLLARS, true) ? $hint : '') as $amount) {
            $code = strtok($amount, ' ');
            if (preg_match('/^[A-Z]{3}$/', (string) $code)) {
                $counts[$code] = ($counts[$code] ?? 0) + 1;
            }
        }
        arsort($counts);

        return array_keys($counts);
    }

    /** The customer's country: the contact's own field, else their address's country domain, else their calling code. */
    private static function country(?Guest $guest): ?string
    {
        if (! $guest) {
            return null;
        }
        if ($code = LeadCountries::codeOf((string) $guest->country)) {
            return $code;
        }
        $domain = strtolower((string) substr(strrchr((string) $guest->email, '.') ?: '', 1));
        if (strlen($domain) === 2 && ! in_array($domain, self::BORROWED_DOMAINS, true)) {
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
