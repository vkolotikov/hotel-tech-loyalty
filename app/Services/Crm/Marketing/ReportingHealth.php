<?php

namespace App\Services\Crm\Marketing;

use Illuminate\Support\Facades\DB;

final class ReportingHealth
{
    public const PROVIDERS = ['google_ads' => 'google_refresh', 'meta' => 'meta_token'];

    // Only the scheduler can advance this checkpoint. A manual historical pull
    // must not conceal a failed daily run, even if it returned some rows.
    public static function record(array $scope, array $original, string $provider, ?int $rows, string $through): void
    {
        DB::transaction(function () use ($scope, $original, $provider, $rows, $through) {
            $query = DB::table('crm_marketing_profiles')->where($scope);
            $profile = $query->lockForUpdate()->first();
            if (! $profile) {
                return;
            }
            $settings = json_decode($profile->settings, true, 512, JSON_THROW_ON_ERROR);
            if (empty($settings['sync_daily']) || ($settings[$provider] ?? null) !== $original[$provider]) {
                return;
            }
            $status = $settings['daily_status'][$provider] ?? [];
            $status['failed'] = $rows === null;
            $status['attempt'] = now()->timestamp;
            if ($rows !== null) {
                $status['success'] = $status['attempt'];
                $status['through'] = $through;
                $status['rows'] = $rows;
            }
            $settings['daily_status'][$provider] = $status;
            $query->update(['settings' => json_encode($settings, JSON_THROW_ON_ERROR)]);
        });
    }

    public static function reports(int $brand, array $settings): array
    {
        $items = [];
        foreach (self::PROVIDERS as $provider => $key) {
            if (empty($settings['sync_daily']) || empty($settings[$provider])) {
                continue;
            }
            $status = $settings['daily_status'][$provider] ?? [];
            $state = match (true) {
                ! in_array($key, $settings['connected'] ?? [], true) => 'disconnected',
                ! empty($status['failed']) => 'failed',
                ($status['success'] ?? $status['since'] ?? 0) < now()->subHours(36)->timestamp => 'stale',
                empty($status['success']) => 'pending',
                default => 'ok',
            };
            $items[] = ['brand' => $brand, 'provider' => $provider, 'state' => $state,
                'through' => $status['through'] ?? null, 'rows' => $status['rows'] ?? null];
        }

        return $items;
    }
}
