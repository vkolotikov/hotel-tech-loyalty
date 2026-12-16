<?php

namespace App\Services\Crm\Marketing;

use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/** Server-owned origins only. No provider payloads, headers or error bodies in logs or in CRM responses. */
final class Platforms
{
    private static function request(): PendingRequest
    {
        return Http::acceptJson()->withoutRedirecting()->connectTimeout(4)->timeout(15);
    }

    private static function result(Response $response): array
    {
        if (! $response->successful() || ! is_array($response->json()) || $response->json('error')) {
            throw new RuntimeException('provider_'.$response->status());
        }

        return $response->json();
    }

    public static function google(array $keys): PendingRequest
    {
        if (empty($keys['google_refresh']) || ! config('crm_marketing.google_client') || ! config('crm_marketing.google_secret')) {
            throw new RuntimeException('credentials_missing');
        }
        $access = self::result(self::request()->asForm()->post('https://oauth2.googleapis.com/token', [
            'client_id' => config('crm_marketing.google_client'), 'client_secret' => config('crm_marketing.google_secret'),
            'refresh_token' => $keys['google_refresh'], 'grant_type' => 'refresh_token',
        ]));
        if (empty($access['access_token'])) {
            throw new RuntimeException('credentials_missing');
        }

        return self::request()->withToken($access['access_token']);
    }

    public static function ads(PendingRequest $http, array $settings): PendingRequest
    {
        if (! config('crm_marketing.google_developer')) {
            throw new RuntimeException('credentials_missing');
        }

        return $http->withHeaders(array_filter(['developer-token' => config('crm_marketing.google_developer'),
            'login-customer-id' => $settings['login_account'] ?? null]));
    }

    public static function check(array $scope, string $provider, string $from, string $to): array
    {
        $profile = DB::table('crm_marketing_profiles')->where($scope)->first();
        if (! $profile) {
            throw new RuntimeException('profile_missing');
        }
        $settings = json_decode($profile->settings, true);
        $keys = Profile::keys($profile);
        $rows = [];
        if ($provider === 'google_ads') {
            $id = $settings['google_ads'] ?? null;
            if (! $id) {
                throw new RuntimeException('account_missing');
            }
            $http = self::ads(self::google($keys), $settings);
            $url = 'https://googleads.googleapis.com/'.config('crm_marketing.version')."/customers/$id/googleAds:search";
            $query = "SELECT segments.date, campaign.id, campaign.name, customer.currency_code, metrics.impressions, metrics.clicks, metrics.cost_micros FROM campaign WHERE segments.date BETWEEN '$from' AND '$to'";
            $body = ['query' => $query];
            do {
                $data = self::result($http->post($url, $body));
                foreach ($data['results'] ?? [] as $row) {
                    $rows[] = ['account' => $id, 'channel' => 'google_ads', 'day' => $row['segments']['date'], 'campaign_id' => $row['campaign']['id'],
                        'campaign' => $row['campaign']['name'], 'currency' => $row['customer']['currencyCode'],
                        'impressions' => $row['metrics']['impressions'], 'clicks' => $row['metrics']['clicks'], 'cost' => $row['metrics']['costMicros'] / 1000000];
                }
                $body['pageToken'] = $data['nextPageToken'] ?? null;
                if (count($rows) > 20000) {
                    throw new RuntimeException('too_many');
                }
            } while ($body['pageToken']);
        } elseif ($provider === 'meta') {
            $id = $settings['meta'] ?? null;
            if (! $id || empty($keys['meta_token'])) {
                throw new RuntimeException('credentials_missing');
            }
            $url = "https://graph.facebook.com/v27.0/act_$id/insights";
            $params = ['time_increment' => 1, 'level' => 'campaign', 'limit' => 500,
                'time_range' => json_encode(['since' => $from, 'until' => $to]),
                'fields' => 'date_start,campaign_id,campaign_name,account_currency,impressions,clicks,spend'];
            do {
                $data = self::result(self::request()->withToken($keys['meta_token'])->get($url, $params));
                foreach ($data['data'] ?? [] as $row) {
                    $rows[] = ['account' => $id, 'channel' => 'meta_ads', 'day' => $row['date_start'], 'campaign_id' => $row['campaign_id'],
                        'campaign' => $row['campaign_name'], 'currency' => $row['account_currency'], 'impressions' => $row['impressions'],
                        'clicks' => $row['clicks'], 'cost' => $row['spend']];
                }
                $params['after'] = isset($data['paging']['next']) ? ($data['paging']['cursors']['after'] ?? null) : null;
                if (count($rows) > 20000) {
                    throw new RuntimeException('too_many');
                }
            } while ($params['after']);
        } elseif ($provider === 'gtm') {
            $http = self::google($keys);
            $base = 'https://tagmanager.googleapis.com/tagmanager/v2/accounts';
            $found = [];
            $wanted = array_column($settings['sites'], 'container');
            if (! $wanted) {
                throw new RuntimeException('container_missing');
            }
            foreach (self::result($http->get($base))['account'] ?? [] as $account) {
                if (! ctype_digit((string) $account['accountId'])) {
                    continue;
                }
                $containers = self::result($http->get($base.'/'.$account['accountId'].'/containers'));
                foreach ($containers['container'] ?? [] as $container) {
                    if (in_array($container['publicId'], $wanted, true)) {
                        $found[] = $container['publicId'];
                    }
                }
            }

            return ['checked' => count($found), 'missing' => array_values(array_diff($wanted, $found))];
        } else {
            $http = self::google($keys);
            $checks = [];
            foreach ($settings['sites'] as $site) {
                $id = $site['property'] ?? null;
                if (! $id) {
                    continue;
                }
                $links = self::result($http->get("https://analyticsadmin.googleapis.com/v1beta/properties/$id/googleAdsLinks"));
                $checks[$site['host']] = in_array($settings['google_ads'] ?? null, array_column($links['googleAdsLinks'] ?? [], 'customerId'), true);
            }
            if (! $checks) {
                throw new RuntimeException('property_missing');
            }

            return ['checked' => count($checks), 'missing' => array_keys(array_filter($checks, fn ($linked) => ! $linked))];
        }

        return ['imported' => Profile::spend($scope,$rows)];
    }
}
