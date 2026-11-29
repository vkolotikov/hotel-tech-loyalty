<?php

namespace App\Console\Commands;

use App\Mail\TimeWeekEmail;
use App\Models\Organization;
use App\Models\Staff;
use App\Models\User;
use App\Services\Appointments\VenueClock;
use App\Services\Time\WeekEmail;
use Carbon\CarbonInterface;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/**
 * HexaTech Time Planner's Monday email (2026-11-29), the Content morning email's pattern: scheduled hourly; for each
 * opted-in staff member with an email and an active staff row, in an organisation that has the Time Planner, it sends
 * on the venue's Monday at 8 am, at most once a venue week, and only when last week left something to tell.
 *
 * `--force` skips the day, hour and once-a-week checks; `--hour=<0-23>` changes the hour; `--user=<user id>` targets
 * one person.
 */
class SendTimeWeekEmail extends Command
{
    protected $signature = 'time:send-week-email
                            {--hour=8 : Venue hour to send at (0-23)}
                            {--user= : Send to one user id (testing)}
                            {--force : Skip the day, hour and once-a-week checks (testing)}';

    protected $description = "Send HexaTech Time Planner's Monday email to opted-in staff whose venue is at Monday's send hour.";

    public function handle(): int
    {
        $hour = (int) $this->option('hour');
        if ($hour < 0 || $hour > 23) {
            $this->error('Invalid --hour, must be 0-23');

            return self::FAILURE;
        }
        $force = (bool) $this->option('force');
        $query = User::query()->where('user_type', 'staff')->where('wants_time_week_email', true)->whereNotNull('email')
            ->when($this->option('user'), fn ($q, $id) => $q->where('id', $id));
        $sent = 0;
        $skipped = 0;
        $failed = 0;

        $query->chunkById(100, function ($users) use (&$sent, &$skipped, &$failed, $hour, $force) {
            foreach ($users as $user) {
                $priorOrg = app()->bound('current_organization_id') ? app('current_organization_id') : null;
                try {
                    $this->sendTo($user, $hour, $force) ? $sent++ : $skipped++;
                } catch (\Throwable $e) {
                    $failed++;
                    Log::warning("Time Planner week email failed for user {$user->id}: " . $e->getMessage());
                } finally {
                    $priorOrg === null ? app()->forgetInstance('current_organization_id') : app()->instance('current_organization_id', $priorOrg);
                }
            }
        });

        $this->info("Time Planner week email run: sent={$sent} skipped={$skipped} failed={$failed}");

        return self::SUCCESS;
    }

    /** True when the email was queued. */
    private function sendTo(User $user, int $hour, bool $force): bool
    {
        $org = Organization::withoutGlobalScopes()->find($user->organization_id);
        if (!$org || !$org->workspaceEnabled('time') || !$org->holdsModule('time') || !$org->hasFeature('time_management')) {
            return false;
        }
        // Staff, tasks, settings and thanks are tenant-scoped: read under the person's organisation.
        app()->instance('current_organization_id', (int) $org->id);
        if (!Staff::where('user_id', $user->id)->where('is_active', true)->exists()) {
            return false;
        }
        $venueNow = VenueClock::now((int) $org->id);
        if (!$force && ((int) $venueNow->format('N') !== 1 || (int) $venueNow->format('G') !== $hour)) {
            return false;
        }
        // Once a venue week: nothing more after one went on or after this week's Monday.
        $monday = $venueNow->copy()->startOfWeek(CarbonInterface::MONDAY)->format('Y-m-d');
        $last = $user->time_week_email_last_sent_at;
        if (!$force && $last !== null && $last->copy()->setTimezone(VenueClock::zone((int) $org->id))->format('Y-m-d') >= $monday) {
            return false;
        }
        // A fresh reader for each person: it remembers the team and the tasks it read.
        $lines = app()->make(WeekEmail::class)->build($user, (int) $org->id, $venueNow);
        if ($lines === null) {
            return false;
        }
        Mail::to($user->email, $user->name ?: null)->queue(new TimeWeekEmail($lines));
        $user->forceFill(['time_week_email_last_sent_at' => now()])->save();

        return true;
    }
}
