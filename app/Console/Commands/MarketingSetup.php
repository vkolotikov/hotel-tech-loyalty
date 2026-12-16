<?php

namespace App\Console\Commands;

use App\Models\Inquiry;
use App\Services\Crm\Marketing\Acquisition;
use App\Services\Crm\Marketing\Profile;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use InvalidArgumentException;

/** Server-side files only. Do not pipe external references, contacts or advertising identifiers to the console. */
final class MarketingSetup extends Command
{
    protected $signature = 'marketing:setup {--org=} {--brand=} {--profile=} {--spend=} {--history=} {--apply}';

    protected $description = 'Validate a new brand profile, daily spend and exact Builder matches. Dry run by default.';

    private function inputFile(string $option): array
    {
        $path = $this->option($option);
        if (! $path) {
            return [];
        }
        if (! is_file($path) || ! is_readable($path) || filesize($path) > 20000000) {
            throw new InvalidArgumentException('Invalid local file');
        }
        $value = json_decode(file_get_contents($path), true, 12, JSON_THROW_ON_ERROR);
        if (! is_array($value)) {
            throw new InvalidArgumentException('Invalid file format');
        }

        return $value;
    }

    public function handle(): int
    {
        $scope = ['organization_id' => (int) $this->option('org'), 'brand_id' => (int) $this->option('brand')];
        $apply = (bool) $this->option('apply');
        if (! DB::table('brands')->where('id', $scope['brand_id'])->where('organization_id', $scope['organization_id'])->exists()) {
            return self::INVALID;
        }
        $profile = $this->inputFile('profile');
        $spend = $this->inputFile('spend');
        $history = $this->inputFile('history');
        if (! $profile && ! $spend && ! $history) {
            return self::INVALID;
        }
        if ($profile) {
            $profile = Profile::validate($profile);
            if ($profile['uploads'] || $profile['collect_clicks']) {
                return self::INVALID;
            }
            $prior = Profile::read($scope);
            unset($prior['connected']);
            if ($prior['sites'] && $prior != $profile) {
                $this->error('Different profile already configured. Review in the CRM.');

                return self::FAILURE;
            }
        }
        $account = $profile['google_ads'] ?? Profile::read($scope)['google_ads'] ?? null;
        foreach ($spend as $row) {
            if (($row['channel'] ?? null) === 'google_ads' && ($row['account'] ?? '') !== $account) {
                return self::INVALID;
            }
        }
        $matches = [];
        foreach ($history as $item) {
            $key = $item['digest'] ?? '';
            if (! is_string($key) || ! preg_match('/^[0-9a-f]{64}$/D', $key) || isset($matches[$key])) {
                return self::INVALID;
            }
            $touch = Acquisition::touch(array_intersect_key($item, array_flip(['channel', 'campaign_id', 'ad_id', 'ad_group_id'])), [], false);
            if (empty($touch['campaign_id']) || ! in_array($touch['channel'], ['google_ads', 'meta_ads', 'chatgpt_ads'], true)) {
                return self::INVALID;
            }
            $matches[$key] = $touch;
        }
        DB::transaction(function () use ($profile, $spend, $matches, $scope, $apply) {
            if ($apply && $profile) {
                Profile::save($scope, $profile);
            }
            $rows = $spend ? Profile::spend($scope, $spend, $apply) : 0;
            $candidates = 0;
            $seen = [];
            if ($matches) {
                $query = Inquiry::withoutGlobalScopes()->where($scope)->where('external_source', 'fds_card_builder')
                    ->whereNotNull('external_id')->whereNull('marketing');
                foreach ($query->select(['id', 'external_id'])->lazyById(400) as $lead) {
                    $digest = hash('sha256', 'fds_card_builder|'.$lead->external_id);
                    if (! isset($matches[$digest])) {
                        continue;
                    }
                    if (isset($seen[$digest])) {
                        throw new InvalidArgumentException('Ambiguous historical match');
                    }
                    $seen[$digest] = true;
                    $candidates++;
                    if ($apply) {
                        $snapshot = ['id' => (string) Str::uuid(), 'first' => $matches[$digest], 'last' => $matches[$digest],
                            'consent' => 'unknown', 'provenance' => 'builder_landing'];
                        DB::table('inquiries')->where($scope)->where('id', $lead->id)->whereNull('marketing')
                            ->where('external_source', 'fds_card_builder')->where('external_id', $lead->external_id)
                            ->update(['marketing' => json_encode($snapshot, JSON_THROW_ON_ERROR)]);
                    }
                }
            }
            $this->info(($apply ? 'Applied' : 'Dry run').' | Sites '.count($profile['sites'] ?? []).' | Daily rows '.$rows.' | Exact matches '.$candidates.' | Unmatched or protected '.(count($matches) - $candidates));
        });

        return self::SUCCESS;
    }
}
