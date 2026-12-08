<?php

namespace App\Services\Crm;

use App\Models\Guest;
use Carbon\Language;
use libphonenumber\NumberParseException;
use libphonenumber\PhoneNumberType;
use libphonenumber\PhoneNumberUtil;

/** Offline suggestions from details supplied by the customer. No DNS, mailbox or AI calls. */
final class CustomerIdentity
{
    private const MAIL_PROVIDERS = [
        'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'ymail.com',
        'icloud.com', 'me.com', 'mac.com', 'privaterelay.appleid.com', 'aol.com', 'aim.com', 'gmx.net', 'web.de',
        't-online.de', 'mail.ru', 'list.ru', 'bk.ru', 'rambler.ru', 'ya.ru', 'proton.me', 'protonmail.com', 'pm.me',
        'zoho.com', 'mail.com', 'email.com', 'orange.fr', 'free.fr', 'laposte.net', 'wanadoo.fr', 'btinternet.com',
        'sky.com', 'inbox.lv', 'inbox.eu', 'fastmail.com', 'hey.com', 'qq.com', '163.com', '126.com', 'naver.com',
        'daum.net', 'hanmail.net', 'seznam.cz', 'wp.pl', 'o2.pl', 'libero.it', 'comcast.net', 'att.net',
        'verizon.net', 'sbcglobal.net', 'bellsouth.net', 'tuta.com', 'tutanota.com', 'duck.com', 'mozmail.com',
        'simplelogin.com', 'simplelogin.co', 'slmail.me', 'onmicrosoft.com', 'example.com', 'example.net', 'example.org',
    ];

    private const SHARED_SITES = [
        'google.com', 'googleusercontent.com', 'drive.google.com', 'microsoft.com', 'sharepoint.com', 'office.com',
        'dropbox.com', 'wetransfer.com', 'we.tl', 'facebook.com', 'instagram.com', 'linkedin.com', 'wa.me',
        'whatsapp.com', 'x.com', 'twitter.com', 'youtube.com', 'youtu.be', 't.me', 'bit.ly', 'tinyurl.com',
        'linktr.ee', 'calendly.com', 'stripe.com', 'paypal.com', 'zoom.us', 'teams.live.com',
    ];

    public const BORROWED_DOMAINS = ['io', 'co', 'ai', 'me', 'tv', 'cc', 'ly', 'fm', 'gg', 'to', 'sh', 'so', 'la', 'ws', 'vc', 'im', 'is', 'in', 'us'];

    /** Validated manual entries may contain a public page path. Bare domains get HTTPS. */
    public static function website(mixed $value): ?string
    {
        if (! is_string($value) || ($value = trim($value)) === '') {
            return null;
        }
        $value = str_contains($value, '://') ? $value : 'https://'.$value;
        if (preg_match('~^(https?://)([^/?#:@]+)~iu', $value, $parts) && preg_match('/[^\x00-\x7f]/', $parts[2]) && function_exists('idn_to_ascii')) {
            $ascii = idn_to_ascii($parts[2], IDNA_DEFAULT, INTL_IDNA_VARIANT_UTS46);
            if (! $ascii) {
                return null;
            }
            $value = $parts[1].$ascii.substr($value, strlen($parts[0]));
        }
        $url = BusinessProfile::publicUrl($value);
        $host = strtolower((string) parse_url($url ?? '', PHP_URL_HOST));
        if (! $url || ! filter_var($host, FILTER_VALIDATE_DOMAIN, FILTER_FLAG_HOSTNAME)
            || ! preg_match('/\.(?:[a-z]{2,63}|xn--[a-z0-9-]+)$/D', $host)
            || preg_match('/\.(?:test|invalid|example|home|localdomain|onion)$/D', $host)) {
            return null;
        }

        return $url;
    }

    public static function websiteRules(): array
    {
        return ['nullable', 'string', 'max:2048', function ($attribute, $value, $fail) {
            if (! self::website($value)) {
                $fail('Enter a public website address.');
            }
        }];
    }

    private static function sharedHost(string $host, array $list): bool
    {
        return array_any($list, fn (string $suffix) => $host === $suffix || str_ends_with($host, '.'.$suffix));
    }

    public static function personalHost(string $host): bool
    {
        return self::sharedHost($host, self::MAIL_PROVIDERS)
            || preg_match('/(?:^|\.)(?:yahoo|hotmail|live|outlook|gmx|yandex|aol|mailinator)\.(?:com\.|co\.)?[a-z]{2,4}$/D', $host);
    }

    public static function businessDomain(mixed $email): ?string
    {
        if (! is_string($email) || ! str_contains($email, '@')) {
            return null;
        }
        [$local, $domain] = explode('@', trim($email), 2);
        $host = strtolower((string) parse_url(self::website($domain) ?? '', PHP_URL_HOST));
        if (! $host || preg_match('~[/#?:@]~', $domain) || ! filter_var($local.'@'.$host, FILTER_VALIDATE_EMAIL, FILTER_FLAG_EMAIL_UNICODE)) {
            return null;
        }

        return ! self::personalHost($host) && ! self::sharedHost($host, self::SHARED_SITES) ? $host : null;
    }

    /** Only links the customer presents as their website, including homepage links in a signature. */
    public static function messageWebsite(string $text, mixed $suggested = null): ?string
    {
        $site = '(?:https?://)?(?:[\pL\pN-]+\.)+[\pL]{2,63}(?:/[^\s<>"\']*)?';
        $label = '^\h*(?:company\h+)?(?:website|web\s?site|webseite|site web|sitio web|сайт|www)';
        $intro = '\b(?:find (?:us|me) (?:online )?at|we(?: are|[’\']re) online at)';
        $ours = '\b(?:our|my|unsere?|notre|nuestro|наш)\h+(?:company\h+)?(?:website|site|homepage|webseite|sitio web|сайт)';
        preg_match_all('~(?:'.$label.'|'.$intro.'|'.$ours.')(?:\h*[:=–—-]\h*|\h+(?:is\h+)?)('.$site.')~imu', $text, $labels);
        $candidates = $labels[1];
        $suggestedHost = strtolower((string) parse_url(self::website($suggested) ?? '', PHP_URL_HOST));
        $parts = preg_split('/^\h*(?:--|kind regards|best regards|regards|best|sincerely|cordialement|grüße|saludos|с уважением)[,.!]?\h*$/imu', $text, 2);
        $signature = $parts[1] ?? '';
        preg_match_all('~^\h*((?:https?://|www\.)(?:[a-z0-9-]+\.)+[a-z]{2,63}/?)\h*$~imu', $text, $links);
        foreach ($links[1] as $entry) {
            $host = strtolower((string) parse_url(self::website($entry) ?? '', PHP_URL_HOST));
            if ($host === $suggestedHost || (strlen($signature) <= 1000 && str_contains($signature, $entry))) {
                $candidates[] = $entry;
            }
        }
        $hosts = [];
        foreach ($candidates as $candidate) {
            $url = self::website(rtrim($candidate, '.,);'));
            $host = strtolower((string) parse_url($url ?? '', PHP_URL_HOST));
            if ($host && ! self::personalHost($host) && ! self::sharedHost($host, self::SHARED_SITES)) {
                $hosts[preg_replace('/^www\./', '', $host)] = 'https://'.$host;
            }
        }

        return count($hosts) === 1 ? reset($hosts) : null;
    }

    private static function domainCountry(string $host): ?string
    {
        $suffix = strtolower(substr(strrchr($host, '.') ?: '', 1));
        if (strlen($suffix) !== 2 || in_array($suffix, self::BORROWED_DOMAINS, true)) {
            return null;
        }
        $code = $suffix === 'uk' ? 'GB' : strtoupper($suffix);

        return isset(Language::regions()[$code]) ? $code : null;
    }

    private static function phoneCountry(?string $value): ?string
    {
        $value = preg_replace('/^00/', '+', trim((string) $value));
        if (! preg_match('/^\+[0-9 ().-]{7,32}$/D', $value)) {
            return null;
        }
        $phones = PhoneNumberUtil::getInstance();
        try {
            $number = $phones->parse($value, null);
        } catch (NumberParseException) {
            return null;
        }
        if (! $phones->isValidNumber($number)) {
            return null;
        }
        if (count($phones->getRegionCodesForCountryCode($number->getCountryCode())) > 1
            && $phones->getNumberType($number) === PhoneNumberType::TOLL_FREE) {
            return null;
        }

        return $phones->getRegionCodeForNumber($number);
    }

    public static function country(?string $email, ?string $website, ?string $phone, ?string $mobile = null): ?string
    {
        $host = strtolower((string) parse_url($website ?? '', PHP_URL_HOST));
        $codes = array_unique(array_filter([
            self::domainCountry(self::businessDomain($email) ?? ''),
            self::personalHost($host) || self::sharedHost($host, self::SHARED_SITES) ? null : self::domainCountry($host),
            self::phoneCountry($phone), self::phoneCountry($mobile),
        ]));

        $code = count($codes) === 1 ? reset($codes) : null;
        if (! $code || ! isset(Language::regions()[$code])) {
            return null;
        }

        return class_exists(\Locale::class) ? \Locale::getDisplayRegion('und_'.$code, 'en')
            : (['GB' => 'United Kingdom', 'US' => 'United States'][$code] ?? Language::regions()[$code]);
    }

    /** Accept an extracted location only when the customer's own words support it. */
    public static function statedCountry(mixed $value, string $text): ?string
    {
        if (! is_string($value) || ! ($code = LeadCountries::codeOf($value))) {
            return null;
        }
        $names = [$value, Language::regions()[$code]];
        if (class_exists(\Locale::class)) {
            foreach (['en', 'fr', 'es', 'de', 'ru'] as $language) {
                $names[] = \Locale::getDisplayRegion('und_'.$code, $language);
            }
        }
        $names = [...$names, ...(['GB' => ['UK', 'Britain', 'England', 'Scotland', 'Wales'], 'US' => ['USA'], 'AE' => ['UAE']][$code] ?? [])];
        foreach (array_unique($names) as $name) {
            if (mb_strlen($name) > 2 && preg_match('/(?<!\pL)'.preg_quote($name, '/').'(?!\pL)/iu', $text)
                || mb_strlen($name) === 2 && preg_match('/(?<!\pL)'.preg_quote(strtoupper($name), '/').'(?!\pL)/u', $text)) {
                return $value;
            }
        }

        return null;
    }

    /** Mail copied from an email client can start with the original headers before the customer's message. */
    public static function pasted(array $data, string $text): array
    {
        $text = trim(str_replace(["\r\n", "\r"], "\n", $text));
        $text = preg_replace('/\A[- ]*forwarded message[- :]*\n/i', '', $text);
        $header = '(?:From|To|Cc|Sent|Date|Subject|Von|An|Gesendet|Betreff|De|À|Envoyé|Objet|Para|Asunto|От|Кому|Тема)';
        preg_match('/\A(?:'.$header.'\h*:[^\n]*\n)+/iu', $text, $headers);
        $envelope = $headers[0] ?? '';
        $authored = AssistantEmailText::messages([[
            'direction' => 'from_customer', 'body' => substr($text, strlen($envelope)), 'sent_at' => null, 'subject' => '',
        ]], keepCustomerSignatures: true);
        $body = $authored[0]['body'] ?? '';
        preg_match('/^(?:From|Von|De|От)\h*:\h*(.+)$/imu', $envelope, $sender);
        preg_match_all('/[\pL\pN._%+\-]+@[\pL\pN-]+(?:\.[\pL\pN-]+)+/iu', ($sender[1] ?? '')."\n".$body, $matches);
        $emails = array_unique(array_map('mb_strtolower', $matches[0]));
        $picked = is_string($data['email'] ?? null) ? mb_strtolower(trim($data['email'])) : '';
        if (! in_array($picked, $emails, true)) {
            unset($data['email']);
            if (count($emails) === 1) {
                $data['email'] = reset($emails);
            }
        }

        return self::capture($data, $body);
    }

    public static function capture(array $data, string $customerText): array
    {
        if (isset($data['email']) && ! is_string($data['email'])) {
            unset($data['email']);
        }
        if (isset($data['country']) && ! self::statedCountry($data['country'], $customerText)) {
            unset($data['country']);
        }
        if (isset($data['phone'])) {
            $digits = is_string($data['phone']) ? preg_replace('/\D/', '', $data['phone']) : '';
            $pattern = implode('[\s().-]*', str_split($digits));
            if (strlen($digits) < 5 || strlen($digits) > 15 || ! preg_match('/(?<!\d)'.$pattern.'(?!\d)/', $customerText)) {
                unset($data['phone']);
            }
        }
        $site = self::messageWebsite($customerText, $data['website'] ?? null);
        $domain = self::businessDomain($data['email'] ?? null);
        $website = $site ?? ($domain ? 'https://'.$domain : null);
        unset($data['website']);
        if ($website) {
            $data['website'] = $website;
        }
        if (blank($data['country'] ?? null) && $country = self::country($data['email'] ?? null, $website, $data['phone'] ?? null)) {
            $data['country'] = $country;
        }

        return $data;
    }

    /** Re-evaluate only suggestions. Staff-entered values and explicit clears win on this save. */
    public static function fill(Guest $guest): void
    {
        if (! $guest->isDirty(['email', 'phone', 'mobile', 'website', 'country'])
            || ($guest->exists && ! array_key_exists('website', $guest->getRawOriginal()))) {
            return;
        }
        $siteEdited = $guest->exists ? $guest->isDirty('website') : filled($guest->website);
        $countryEdited = $guest->exists ? $guest->isDirty('country') : filled($guest->country);
        if ($siteEdited) {
            $guest->website = self::website($guest->website);
            if ($guest->website_inferred) {
                $guest->website_inferred = false;
            }
        } elseif ($guest->isDirty('email') && (blank($guest->website) || $guest->website_inferred)) {
            $domain = self::businessDomain($guest->email);
            $site = $domain ? 'https://'.$domain : null;
            if ($site !== $guest->website) {
                $guest->website = $site;
                $guest->website_inferred = $site !== null;
            }
        }
        if ($countryEdited) {
            if ($guest->country_inferred) {
                $guest->country_inferred = false;
            }
        } elseif (blank($guest->country) || $guest->country_inferred) {
            $country = self::country($guest->email, $guest->website, $guest->phone, $guest->mobile);
            if ($country !== $guest->country) {
                $guest->country = $country;
                $guest->country_inferred = $country !== null;
            }
        }
    }
}
