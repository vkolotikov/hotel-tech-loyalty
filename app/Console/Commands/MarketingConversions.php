<?php

namespace App\Console\Commands;

use App\Services\Crm\Marketing\Conversions;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class MarketingConversions extends Command
{
    protected $signature = 'marketing:conversions {--process} {--retry=}';

    protected $description = 'Count eligible events locally, or process explicitly enabled conversions';

    public function handle(): int
    {
        $write = $this->option('process');
        $live = $write && config('crm_marketing.uploads');
        if ($write) {
            DB::table('crm_marketing_matches')->where('expires_at', '<=', now())->delete();
        }
        if ($this->option('retry')) {
            if (! $live || ! ctype_digit($this->option('retry'))) {
                return self::INVALID;
            }
            DB::table('crm_conversion_outbox')->where('id', $this->option('retry'))->where('state', 'failed')
                ->update(['state' => 'pending', 'attempts' => 0, 'next_attempt' => null, 'updated_at' => now()]);
        }
        $count = 0;
        foreach (DB::table('crm_marketing_profiles')->lazyById() as $profile) {
            $settings = json_decode($profile->settings, true);
            if (! $live || ! empty($settings['uploads'])) {
                $count += Conversions::collect($profile, $live);
            }
        }
        $this->info(($live ? 'Staged ' : 'Dry run ').$count);
        if (! $live) {
            return self::SUCCESS;
        }
        DB::table('crm_conversion_outbox')->where('state', 'sending')->where('updated_at', '<', now()->subHour())
            ->update(['state' => 'failed', 'result' => 'unknown_outcome']);
        $pending = DB::table('crm_conversion_outbox')->where('state', 'pending')
            ->where(fn ($q) => $q->whereNull('next_attempt')->orWhere('next_attempt', '<=', now()))->orderBy('id')->limit(20)->pluck('id');
        foreach ($pending as $id) {
            Conversions::send($id);
        }

        return self::SUCCESS;
    }
}
