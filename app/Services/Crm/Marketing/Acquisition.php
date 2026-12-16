<?php

namespace App\Services\Crm\Marketing;

use Carbon\CarbonImmutable;

final class Acquisition
{
    public const CLICKS = ['gclid', 'gbraid', 'wbraid', 'msclkid', 'fbclid'];

    public const EVENTS = ['product_viewed', 'builder_entered', 'builder_started', 'product_configured', 'quote_saved',
        'quote_requested', 'contact_submitted', 'sample_requested', 'whatsapp_clicked', 'chat_started', 'chat_lead', 'checkout_started'];

    public static function text(mixed $v): ?string
    {
        return is_string($v) && preg_match('~^[\pL\pN][\pL\pN ,._|/+&()\'-]{0,119}$~uD', trim($v))
            && ! preg_match('/(?:gclid|gbraid|wbraid|msclkid|fbclid|token|password)\b/i', $v) ? trim($v) : null;
    }

    public static function id(mixed $v): ?string
    {
        return is_string($v) && preg_match('/^[a-zA-Z0-9][a-zA-Z0-9_.~-]{0,99}$/D', $v) ? $v : null;
    }

    public static function host(mixed $v): ?string
    {
        return is_string($v) && str_contains($v, '.') && filter_var($v, FILTER_VALIDATE_DOMAIN, FILTER_FLAG_HOSTNAME)
            ? preg_replace('/^www\./', '', strtolower($v)) : null;
    }

    private static function channel(array $t, ?string $hint): string
    {
        $s = strtolower($t['utm_source'] ?? '');
        $m = strtolower($t['utm_medium'] ?? '');
        $h = $t['referrer'] ?? '';
        $paid = in_array($m, ['cpc', 'paid', 'ppc', 'paid-search', 'paid_search', 'paid_social', 'paid-social', 'paidsocial', 'display', 'cpm'], true);
        $source = $s ?: $h;
        if (in_array($s, ['load', 'next', 'back', 'internal'], true)) {
            return 'unknown';
        }
        if ($hint === 'google_click') {
            return 'google_ads';
        }
        if ($hint === 'bing_click') {
            return 'bing_ads';
        }
        if ($m === 'email') {
            return 'email';
        }
        if (in_array($m, ['affiliate', 'partner'], true)) {
            return $m;
        }
        if (preg_match('/^(google|adwords|googleads|google\.(?:com|[a-z]{2}|co\.uk))$/', $source)) {
            return $paid ? 'google_ads' : ($m === 'organic' || (! $s && $h) ? 'google_organic' : 'unknown');
        }
        if (in_array($source, ['bing', 'bing.com', 'microsoft', 'bingads'], true)) {
            return $paid ? 'bing_ads' : 'bing';
        }
        if (preg_match('/(^|\.)(chatgpt|openai)(\.com)?$/', $source)) {
            return $paid ? 'chatgpt_ads' : 'chatgpt';
        }
        if (preg_match('/(^|\.)perplexity(\.ai)?$/', $source)) {
            return 'perplexity';
        }
        if (in_array($source, ['claude.ai', 'gemini.google.com', 'copilot.microsoft.com', 'poe.com', 'search.brave.com/ai'], true)) {
            return 'ai_referral';
        }
        if (preg_match('/(^|\.)(fb|ig|meta|instagram|facebook)(\.com)?$/', $source)) {
            return $paid ? 'meta_ads' : 'social';
        }
        if (preg_match('/(^|\.)linkedin(\.com)?$/', $source)) {
            return $paid ? 'linkedin_ads' : 'linkedin';
        }
        if ($m === 'organic') {
            return 'organic';
        }
        if ($m === 'referral' || $h) {
            return 'referral';
        }
        if ($s === 'direct') {
            return 'direct';
        }

        return match ($hint) {
            'google' => 'google_ads', 'chatgpt' => 'chatgpt_ads', 'meta' => 'meta_ads',
            'social','email','referral','organic','other','direct','partner','affiliate' => $hint,
            default => $s ? 'other' : 'unknown',
        };
    }

    public static function touch(mixed $raw, array $sites, bool $consented): array
    {
        if (! is_array($raw)) {
            return [];
        }
        $out = [];
        foreach (['campaign_id', 'ad_id', 'ad_group_id', 'utm_id'] as $key) {
            if ($v = self::id($raw[$key] ?? null)) {
                $out[$key] = $v;
            }
        }
        $out['campaign_id'] ??= $out['utm_id'] ?? null;
        $host = self::host($raw['website'] ?? null);
        if ($host && (! $sites || isset($sites[$host]))) {
            $out['website'] = $host;
            $out['country'] = $sites[$host]['country'] ?? null;
        }
        if ($consented) {
            foreach (['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'keyword', 'language', 'ad_group'] as $key) {
                if ($v = self::text($raw[$key] ?? null)) {
                    $out[$key] = $v;
                }
            }
            $out['keyword'] ??= $out['utm_term'] ?? null;
            if (is_numeric($out['utm_content'] ?? '')) {
                $out['ad_id'] ??= self::id($out['utm_content']);
            }
            $ref = self::host($raw['referrer'] ?? null);
            if ($ref && $ref !== $host && ! isset($sites[$ref]) && ! in_array($ref, ['checkout.stripe.com', 'builder.fds-cards.co.uk'])) {
                $out['referrer'] = $ref;
            }
            if (in_array($raw['device'] ?? null, ['desktop', 'tablet', 'mobile'], true)) {
                $out['device'] = $raw['device'];
            }
            $path = $raw['landing'] ?? null;
            if (is_string($path) && strlen($path) <= 144 && preg_match('~^/(?:[\pL_-]{1,48}(?:/[\pL_-]{1,48}){0,5}/?)?$~uD', $path)
                && ! preg_match('~/(?:account|admin|pay|order|quote|checkout|confirmation|reset|login|api|c)(/|$)~i', $path)) {
                $out['landing'] = $path;
            }
            $at = $raw['observed_at'] ?? null;
            if (is_string($at) && preg_match('/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/D', $at)) {
                try {
                    $time = CarbonImmutable::parse($at)->utc();
                    if ($time->between(now()->subDays(30), now()->addMinutes(5))) {
                        $out['observed_at'] = $time->toIso8601String();
                    }
                } catch (\Throwable) {
                }
            }
        }
        $hint = $raw['evidence'] ?? null;
        $hint = in_array($hint, ['google_click', 'bing_click'], true) ? $hint : ($raw['channel'] ?? null);
        $out['channel'] = self::channel($out, is_string($hint) ? $hint : null);

        return array_filter($out, fn ($v) => $v !== null);
    }
}
