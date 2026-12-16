<?php

namespace App\Services\Crm\Marketing;

use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;

final class Profile
{
    public static function read(array $scope): array
    {
        $row = DB::table('crm_marketing_profiles')->where($scope)->first();
        if (! $row) {
            return ['sites' => [], 'collect_clicks' => false, 'uploads' => false, 'connected' => []];
        }
        $settings = json_decode($row->settings, true);
        $settings['connected'] ??= [];

        return $settings;
    }

    public static function keys(object $row): array
    {
        return $row->credentials ? json_decode(Crypt::decryptString($row->credentials), true, 8, JSON_THROW_ON_ERROR) : [];
    }

    public static function validate(array $body): array
    {
        $v = Validator::make($body, [
            'currency' => 'required|in:GBP,EUR,USD',
            'sites' => 'required|array|max:50',
            'sites.*' => 'array:host,country,measurement,property,container',
            'sites.*.host' => 'required|string|max:200|distinct',
            'sites.*.country' => 'required|regex:/^[A-Z]{2}$/D',
            'sites.*.property' => 'nullable|regex:/^[0-9]{1,14}$/D',
            'sites.*.measurement' => 'nullable|regex:/^G-[A-Z0-9]{5,20}$/D',
            'sites.*.container' => 'nullable|regex:/^GTM-[A-Z0-9]{4,20}$/D',
            'google_ads' => 'nullable|regex:/^[0-9]{10}$/D',
            'login_account' => 'nullable|regex:/^[0-9]{10}$/D',
            'meta' => 'nullable|regex:/^[0-9]{4,30}$/D',
            'collect_clicks' => 'required|boolean',
            'uploads' => 'required|boolean',
            'enhanced' => 'sometimes|boolean',
            'sync_daily' => 'sometimes|boolean',
            'qualified_lead' => 'nullable|regex:/^[0-9]{1,20}$/D',
            'order_confirmed' => 'nullable|regex:/^[0-9]{1,20}$/D',
            'payment_received' => 'nullable|regex:/^[0-9]{1,20}$/D',
            'exclude_google_costs' => 'sometimes|array|list|max:200',
            'exclude_google_costs.*' => 'required|string|distinct|regex:~^[0-9]{10}/[0-9]{1,20}$~D',
            'cost_rules' => 'sometimes|array|list|max:100',
            'cost_rules.*' => 'array:product,currency,from,production,packaging,shipping,processing,percent',
            'cost_rules.*.product' => 'required|string|max:160',
            'cost_rules.*.currency' => 'required|in:GBP,EUR,USD',
            'cost_rules.*.from' => 'required|date_format:Y-m-d',
            'cost_rules.*.production' => 'required|numeric|min:0|max:99999999|decimal:0,2',
            'cost_rules.*.packaging' => 'required|numeric|min:0|max:99999999|decimal:0,2',
            'cost_rules.*.shipping' => 'required|numeric|min:0|max:99999999|decimal:0,2',
            'cost_rules.*.processing' => 'required|numeric|min:0|max:99999999|decimal:0,2',
            'cost_rules.*.percent' => 'required|numeric|min:0|max:100|decimal:0,2',
            'exclude_emails' => 'sometimes|array|max:100',
            'exclude_emails.*' => 'email|max:254',
        ])->validate();
        OrderCosts::index($v['cost_rules'] ?? []);
        $sites = [];
        foreach ($v['sites'] as $s) {
            $host = Acquisition::host($s['host']);
            if (! $host || isset($sites[$host])) {
                throw ValidationException::withMessages(['sites' => ['Invalid or duplicate hostname.']]);
            }
            $sites[$host] = ['host' => $host] + $s;
        }
        $v['sites'] = $sites;
        $v['exclude_emails'] = array_map('strtolower', $v['exclude_emails'] ?? []);
        $actions = array_filter(array_intersect_key($v, array_flip(['qualified_lead', 'order_confirmed', 'payment_received'])));
        if (count($actions) !== count(array_unique($actions)) || ($v['uploads'] && (empty($v['google_ads']) || ! $actions || ! $v['collect_clicks']))) {
            throw ValidationException::withMessages(['uploads' => ['Use separate actions and enable consented matching before uploads.']]);
        }

        return $v;
    }

    public static function save(array $scope, array $input): void
    {
        $settings = self::validate($input);
        $keys = Validator::make($input, [
            'keys' => 'sometimes|array:google_refresh,meta_token',
            'keys.*' => 'nullable|string|min:12|max:4096',
            'disconnect' => 'sometimes|boolean',
        ])->validate();
        DB::transaction(function () use ($scope, $settings, $keys) {
            $profile = DB::table('crm_marketing_profiles')->where($scope)->lockForUpdate()->first();
            $prior = $profile ? json_decode($profile->settings, true) : [];
            foreach (['exclude_google_costs', 'cost_rules'] as $name) {
                if (! array_key_exists($name, $settings) && isset($prior[$name])) {
                    $settings[$name] = $prior[$name];
                }
            }
            if (! empty($settings['sync_daily']) && empty($keys['disconnect'])) {
                foreach (ReportingHealth::PROVIDERS as $provider => $key) {
                    if (! empty($settings[$provider])) {
                        $same = ($prior[$provider] ?? null) === $settings[$provider] && empty($keys['keys'][$key]);
                        $settings['daily_status'][$provider] = ($same ? ($prior['daily_status'][$provider] ?? null) : null)
                            ?? ['since' => now()->timestamp];
                    }
                }
            }
            $existing = $profile ? self::keys($profile) : [];
            $secrets = ($keys['disconnect'] ?? false) ? [] : array_filter($keys['keys'] ?? []) + $existing;
            $settings['connected'] = array_keys($secrets);
            $values = ['settings' => json_encode($settings, JSON_THROW_ON_ERROR),
                'credentials' => $secrets ? Crypt::encryptString(json_encode($secrets, JSON_THROW_ON_ERROR)) : null, 'updated_at' => now()];
            if ($profile) {
                DB::table('crm_marketing_profiles')->where($scope)->update($values);
            } else {
                DB::table('crm_marketing_profiles')->insert($scope + $values + ['created_at' => now()]);
            }
            if (! $settings['collect_clicks'] || ($keys['disconnect'] ?? false)) {
                DB::table('crm_marketing_matches')->where($scope)->delete();
            }
        });
    }

    public static function spend(array $scope, array $rows, bool $write = true): int
    {
        if (count($rows) > 20000) {
            throw ValidationException::withMessages(['rows' => ['Too many daily rows.']]);
        }
        foreach (array_chunk($rows, 100, true) as $chunk) {
            Validator::make(['rows' => $chunk], [
                'rows' => 'array|max:20000', 'rows.*.day' => 'required|date_format:Y-m-d',
                'rows.*.channel' => 'required|regex:/^[a-z][a-z0-9_]{0,39}$/D',
                'rows.*.account' => 'required|regex:/^[a-zA-Z0-9_-]{1,50}$/D',
                'rows.*.campaign_id' => 'required|regex:/^[A-Za-z0-9_.~-]{1,100}$/D',
                'rows.*.campaign' => 'nullable|string|max:255',
                'rows.*.currency' => 'required|in:GBP,EUR,USD',
                'rows.*.cost' => 'required|numeric|min:0|max:99999999999',
                'rows.*.impressions' => 'required|integer|min:0', 'rows.*.clicks' => 'required|integer|min:0',
            ])->validate();
        }
        $unique = ['organization_id', 'brand_id', 'day', 'channel', 'account', 'campaign_id'];
        $values = [];
        foreach ($rows as $row) {
            $record = $scope + ['campaign' => $row['campaign'] ?? null] + array_intersect_key($row, array_flip(['day', 'channel', 'account', 'campaign_id', 'currency', 'cost', 'clicks', 'impressions']));
            $values[json_encode(array_map(fn ($k) => (string) $record[$k], $unique))] = $record;
        }
        if ($write) {
            DB::transaction(function () use ($values, $unique) {
                foreach (array_chunk(array_values($values), 80) as $chunk) {
                    DB::table('crm_marketing_spend')->upsert($chunk, $unique, ['campaign', 'currency', 'cost', 'clicks', 'impressions']);
                }
            });
        }

        return count($values);
    }
}
