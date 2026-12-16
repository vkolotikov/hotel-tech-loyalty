<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schedule;

// Durable recovery for form replies reserved before a request stopped. Atomic claims prevent duplicate attempts.
Schedule::command('lead-forms:send-pending')->everyMinute()->withoutOverlapping(5);

Schedule::call(fn () => \App\Services\Crm\SalesProfileCapture::expirePending())
    ->name('crm-sales-profile-expire-pending')->everyTenMinutes()->withoutOverlapping(5);

// Heartbeat — every minute, write a row directly via a closure
// schedule. Bypasses both withoutOverlapping() and the
// ScheduledTask* event chain, so it isolates "is schedule:work
// actually ticking the cron loop?" from "are events being
// dispatched and listened to?". If heartbeat rows appear but
// event-listener rows don't, the bug is in event dispatch.
// If NO rows appear, schedule:work isn't running at all.
// Cheap to leave on permanently — one tiny INSERT per minute.
Schedule::call(function () {
    try {
        \App\Models\ScheduledCommandRun::create([
            'command'     => 'heartbeat',
            'expression'  => '* * * * *',
            'status'      => 'success',
            'duration_ms' => 0,
            'started_at'  => now(),
            'finished_at' => now(),
        ]);
    } catch (\Throwable $e) {
        Log::warning('[heartbeat] insert failed: ' . $e->getMessage());
    }
})->everyMinute()->name('heartbeat');

// Daily lifecycle sweep — anyone with 90+ days of no activity flips to
// Inactive so the Members list stays meaningful as auto-Bronze guests
// accumulate.
Schedule::command('guests:sweep-lifecycle')->dailyAt('03:15');

// Hourly points-expiry sweep. Walks every PointExpiryBucket whose
// expires_at has passed and writes an append-only `expire` ledger row.
// Hourly cadence keeps the "redeem points you've already lost" window
// bounded to ≤1h after the bucket clock ticks over.
//
// NOTE: ->runInBackground() removed across all crons (2026-05-23).
// On Laravel Cloud's containerised Worker, the `schedule:finish`
// subprocess that should dispatch ScheduledTaskFinished doesn't reach
// our event listener — every command shows `never` in diag even when
// it ran successfully. Foreground execution dispatches the event in
// the same process where the listener is registered. Our commands are
// fast enough (sync ~30-60s worst case) that sequential ticking via
// schedule:work is fine — and `withoutOverlapping` still prevents a
// long sync from being re-entered before it finishes.
Schedule::command('loyalty:expire-points')
    ->hourly()
    ->withoutOverlapping(20);

// Daily birthday-bonus sweep at 09:00 UTC. Awards configured bonus
// points to every member whose date_of_birth matches today, with
// idempotency keyed on year+member so a re-run is a no-op.
// 09:00 UTC straddles morning hours across most time zones — refine
// later if customers want per-org local-time scheduling.
Schedule::command('loyalty:birthday-rewards')
    ->dailyAt('09:00')
    ->withoutOverlapping(30);

// Daily reward-proximity nudge at 10:00 UTC. Pushes a single "you're
// X points from {reward}" notification to members whose balance is
// in the 75-99% band of a still-redeemable reward, deduped 7 days
// per (member, reward). Runs after birthday sweep so a member who
// just got the birthday bonus may cross into the nudge band today.
Schedule::command('loyalty:reward-nudges')
    ->dailyAt('10:00')
    ->withoutOverlapping(30);

// Auto-resolve abandoned chat conversations idle for >4h so the inbox stays
// clean and "active" / "waiting" stats reflect reality.
Schedule::command('chat:reap')->hourly();
Schedule::command('crm:sync-quickbooks-invoices')->everyFiveMinutes()->withoutOverlapping(20)->runInBackground();
Schedule::command('marketing:conversions --process')->everyFiveMinutes()->withoutOverlapping(30)->runInBackground();
Schedule::command('marketing:spend')->dailyAt('06:20')->withoutOverlapping(180)->runInBackground();
Schedule::command('crm:sync-fds-builder-prices')->hourlyAt(17)->withoutOverlapping(5);
Schedule::command('crm:sync-lead-correspondence')->everyMinute()->withoutOverlapping(3)->runInBackground();

// Daily sweep for post-stay review invitations. Each form opts in via
// config.auto_send_post_stay and sets its own delay via auto_send_delay_days.
Schedule::command('reviews:send-post-stay')->dailyAt('09:00');

// Daily reconciliation with the SaaS platform — archives local org rows
// whose SaaS company has been deleted, so orphan data doesn't accumulate.
Schedule::command('saas:reconcile-orgs')->dailyAt('03:30');

// Local trial-expiry sweep. The SaaS platform owns the canonical subscription
// lifecycle, but loyalty caches it for synchronous middleware checks.
//
// Cadence used to be daily at 03:00 — that meant a tenant whose trial
// expired at midnight could keep working until 03:00 because the local
// status row still said TRIALING. The CheckSubscription middleware does
// have a defence-in-depth date check, but it only fires on requests that
// touch /v1/admin/* — pages cached client-side or open in another tab
// would coast on stale state. Running every 10 min closes that gap to
// at most a 10-minute window even before the per-request check kicks in.
Schedule::command('subscriptions:expire-trials')
    ->everyTenMinutes()
    ->withoutOverlapping(5);

// Smoobu booking sync — durability backstop for the webhook. The
// webhook handler is the primary real-time path; this cron pulls the
// full window every 5 minutes so a dropped/missed webhook can't leave
// the calendar stale for long. 5 min is the sweet spot between
// "fresh enough to prevent double-bookings" and "doesn't hammer the
// Smoobu rate limit". `withoutOverlapping` guarantees a slow sync
// won't stack a second invocation on top of itself.
Schedule::command('bookings:sync-pms')
    ->everyFiveMinutes()
    ->withoutOverlapping(10);

// Push local-only bookings to Smoobu after the original confirm() POST
// failed. Without this, a guest could pay via Stripe + see "Booked!"
// while the PMS has no record, until staff manually intervenes. Runs
// every 5 min like the pull cron, but offset so the two don't clobber
// each other's Smoobu rate budget. Cap at 5 attempts per booking
// before flagging for manual review — see RetryPmsSync::MAX_ATTEMPTS.
Schedule::command('bookings:retry-pms-sync')
    ->everyFiveMinutes()
    ->withoutOverlapping(10);

// Capture authorised-but-not-yet-captured Stripe PaymentIntents.
// Backstop for the synchronous capture path inside confirm(): if Stripe
// rate-limits us or the bank's network hiccups during the capture call,
// the BookingMirror is already committed but the funds are still in
// `requires_capture`. This cron walks rows older than 5 min (so we don't
// race against an in-flight confirm) and younger than 6 days (one day
// inside Stripe's 7-day auth window). 10-min cadence keeps the typical
// capture lag under that window without hammering Stripe's API.
Schedule::command('bookings:capture-pending-pis')
    ->everyTenMinutes()
    ->withoutOverlapping(15);

// Points for members' stays that ended. A stay has no "completed" moment of
// its own, so this looks once a day for member stays whose departure date
// has passed (in the venue's own time zone) and awards them once.
Schedule::command('bookings:award-stay-points')
    ->dailyAt('04:15')
    ->withoutOverlapping(30);

// Card holds the member portal took for a booking that was never written
// (the browser closed between authorisation and confirm). No row carries
// them, so the capture job cannot see them; this releases one once its
// card was actually authorised more than 45 minutes ago (by default),
// instead of leaving it on the member's card for a week. The overlap lock
// outlasts the interval (45 > 30 minutes, like the capture job's 15 > 10), so
// a slow run is never joined by the next tick.
Schedule::command('bookings:release-orphan-portal-holds')
    ->everyThirtyMinutes()
    ->withoutOverlapping(45);

// Part D: the client's reminder before each visit, at each venue's chosen
// time (off until a manager switches it on in Setup).
Schedule::command('appointments:send-reminders')
    ->everyFiveMinutes()
    ->withoutOverlapping(10);

// Engagement Hub daily summary email. Hourly cron — the command itself
// gates on each org's local 8am (so a Tokyo org and a New York org both
// get their summary at 8am local) and dedupes via
// users.daily_summary_last_sent_at. Hourly + per-org-timezone is the
// simplest pattern that gives every customer a local-morning send
// without the cron knowing about timezones in routes/console.php.
Schedule::command('engagement:send-daily-summary')
    ->hourly()
    ->withoutOverlapping(10);

// Loyalty digest email — same hourly + per-org-timezone + dedupe
// pattern as the engagement summary, separate opt-in
// (users.wants_loyalty_digest). Surfaces yesterday's loyalty
// numbers + 30-day tier movement + top at-risk members so admins
// get a morning pulse without having to remember to open /analytics.
Schedule::command('loyalty:send-digest')
    ->hourly()
    ->withoutOverlapping(10);

// HexaTech Content's morning email (spec 2026-10-19 §4.5) — the same hourly + venue-clock + once-a-day pattern,
// its own opt-in (users.wants_content_morning_email): today's posts for whoever posts them.
Schedule::command('content:send-morning-email')
    ->hourly()
    ->withoutOverlapping(10);

// HexaTech Time Planner's Monday email (2026-11-29): last week in short — the same hourly + venue-clock pattern, on
// the venue's Monday at 8, once a week, its own opt-in (users.wants_time_week_email, off unless a person switches it on).
Schedule::command('time:send-week-email')
    ->hourlyAt(7)
    ->withoutOverlapping(10);

// HexaTech Loyalty release 4 §5, send later: email campaigns, push messages and SMS campaigns whose scheduled time
// has come start now, each once (one conditional update `scheduled` → `sending` in its start service), to whoever is
// eligible at that moment. The overlap lock is a guard only; the conditional update is what makes it once.
Schedule::command('loyalty:send-scheduled')
    ->everyMinute()
    ->withoutOverlapping(5);

// HexaTech Loyalty release 4 §5: Expo's receipts for push messages pushed more than 15 minutes ago; a refused push is
// marked failed, a device that is gone is cleared from its member.
Schedule::command('loyalty:push-receipts')
    ->everyFifteenMinutes()
    ->withoutOverlapping(15);

// HexaTech Loyalty release 8 §3: "your membership ends on …", two weeks ahead, once per end date (the mark is written
// before the message, so a second run reminds nobody twice). Each organisation's days are its own venue clock's.
// Release 9: every hour, and each organisation in the hour its own clock reads 9 — a morning everywhere.
Schedule::command('loyalty:membership-reminders --at-venue-hour=9')
    ->hourlyAt(37)
    ->withoutOverlapping(30);

// HexaTech Loyalty release 9 (owner 2026-10-26): the nightly tier check — a grace period run out, a "keep until" ended,
// a windowed programme's window moved on — through LoyaltyService::assessTier()'s own rules. A tier that still stands is
// not touched, so a second run moves nobody twice.
// Every hour, and each organisation in the hour its own clock reads 5 (clear of the hours clocks change).
Schedule::command('loyalty:assess-tiers --at-venue-hour=5')
    ->hourlyAt(47)
    ->withoutOverlapping(60);

Schedule::command('loyalty:retry-visit-effects')->everyFiveMinutes()->withoutOverlapping(10);
Schedule::command('loyalty:sync-wallets')->everyFiveMinutes()->withoutOverlapping(10);
Schedule::command('media:check-recovery')->dailyAt('04:20')->withoutOverlapping(10);
Schedule::command('media:backup-cloud --apply --prune')->dailyAt('03:40')->withoutOverlapping(60);

// Prune expired BookingHold + BookingIdempotencyKey rows. Holds carry guest
// PII (name/email/phone) in payload_json; abandoned-cart rows accumulating
// forever is both a Postgres bloat issue (jsonb ~2KB/row at the quote rate)
// and a GDPR data-minimisation concern. Runs once a day at 03:45 local —
// off-peak everywhere. Default keeps 7 days of expired holds so a customer
// service rep can still inspect a hold from a guest complaint, but anything
// older is gone.
Schedule::command('bookings:prune-holds')
    ->dailyAt('03:45')
    ->withoutOverlapping(30);

/*
|--------------------------------------------------------------------------
| Console Routes
|--------------------------------------------------------------------------
|
| This file is where you may define all of your Closure based console
| commands. Each Closure is bound to a command instance allowing a
| simple approach to interacting with each command's IO methods.
|
*/

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');
