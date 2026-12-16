<?php

namespace App\Console\Commands;

use App\Services\Appointments\VenueClock;
use App\Services\Crm\Marketing\Platforms;
use App\Services\Crm\Marketing\ReportingHealth;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

final class MarketingSpend extends Command
{
    protected $signature = 'marketing:spend';

    protected $description = 'Refresh four completed days for brands that opted in to daily ad reports';

    public function handle(): int
    {
        $failures = 0;
        $imported = 0;
        foreach (DB::table('crm_marketing_profiles')->lazyById(100) as $profile) {
            $s = json_decode($profile->settings, true);
            if (empty($s['sync_daily'])) {
                continue;
            }
            $scope = ['organization_id' => $profile->organization_id, 'brand_id' => $profile->brand_id];
            $day = now(VenueClock::zone($profile->organization_id))->toImmutable();
            foreach (ReportingHealth::PROVIDERS as $provider => $credential) {
                if (empty($s[$provider]) || ! in_array($credential, $s['connected'] ?? [], true)) {
                    continue;
                }
                $rows = null;
                try {
                    $result = Platforms::check($scope, $provider, $day->subDays(4)->toDateString(), $day->subDay()->toDateString());
                    $rows = $result['imported'];
                    $imported += $rows;
                } catch (\Throwable) {
                    Log::warning('Marketing daily report unavailable', $scope + ['provider' => $provider]);
                    $failures++;
                }
                try {
                    ReportingHealth::record($scope, $s, $provider, $rows, $day->subDay()->toDateString());
                } catch (\Throwable) {
                    Log::warning('Marketing import status unavailable', $scope + ['provider' => $provider]);
                    $failures++;
                }
            }
        }
        $this->info("Imported $imported rows. Failed providers $failures.");

        return $failures ? self::FAILURE : self::SUCCESS;
    }
}
