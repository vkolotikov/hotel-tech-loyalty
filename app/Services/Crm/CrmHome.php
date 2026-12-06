<?php

namespace App\Services\Crm;

use App\Models\ChatConversation;
use App\Models\Inquiry;
use App\Models\Organization;
use App\Models\Task;
use App\Models\User;
use App\Services\Appointments\VenueClock;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * HexaTech CRM's home screen (owner 2026-12-05: "KPI and useful info"): a period's figures day by day, the same figures
 * for the period straight before, the asker's own day, what came in since they last looked, and a few highlights. Reads
 * only, under the request's tenant and brand scopes (the models' global scopes, as CrmToday reads). No figure is new:
 * each follows a definition the CRM already has, so the home screen, Today, Insights and the Team dashboard agree.
 *
 * - The **period** is the venue's today and the `days - 1` days before it; the period **before** is the same number of
 *   days straight before that (ChatbotAnalyticsController's window, and Insights' `windows()` for the leads). A day is
 *   the venue's calendar day: every instant is read on the venue's clock in PHP (no date function of the database).
 * - A **lead** counts on the day it came in (`created_at`), as Insights counts new leads.
 * - A lead is **won** at its first "Marked Won" line of the timeline (TeamPerformance::firstWins, the Team dashboard's
 *   clock): later edits cannot move an old sale, and a win without that line is in no interval.
 * - A lead is **lost** on the day it last changed while its status is `Lost` (SalesReports::lostReasons' clock).
 * - A **chat** is a conversation a visitor wrote in (`messages_count > 0`), on the day it started; **closed by the AI**
 *   is such a chat now `resolved` with nobody assigned; **leads from chat** are conversations that left a lead
 *   (CrmToday::week, ChatbotAnalyticsController's `ai_resolved`).
 * - **Won value** is the valuation of the leads won in the period (OpenLeadValue::summary: one reporting currency, the
 *   leads without a currency or a rate counted apart), never a sum of raw amounts.
 * - **My day**: the asker's tasks completed during the venue's day, and those still due before its end, today's and
 *   overdue alike (CrmToday's tasks).
 * - A lead is **open** while its status is neither `Confirmed` nor `Lost`, and **stale** when open and not changed for
 *   14 days (InquiryController::insights' "stuck").
 * - **Sources**: the period's new leads by the source each names — the five with the most leads, every other lead
 *   (one without a source too) as `other`. **Weekdays**: new leads by weekday over whole weeks ending today.
 *
 * A highlight is in the answer only when its figures can carry it (the conditions are on each method); the workspace
 * words them. The queries are few and bounded: the instants of the leads, wins, losses and chats are read once, as far
 * back as the period before or eight weeks need, and counted in PHP.
 */
final class CrmHome
{
    public const PERIODS = [7, 30, 90];
    public const DEFAULT_DAYS = 30;

    /** How far back "since your last visit" may reach. */
    public const SINCE_MAX_DAYS = 30;

    /** An open lead nobody changed for this many days is stale (InquiryController::insights). */
    public const STALE_DAYS = 14;

    /** "A usual Saturday" is the average of the same weekday over this many weeks. */
    public const USUAL_WEEKS = 8;

    /** How many named sources the home's ring draws; the rest are "other". */
    public const SOURCES_SHOWN = 5;

    private const TOP_SOURCE_MIN = 5;
    private const WEEKDAY_MIN = 10;
    private const RECORD_MIN = 3;
    private const USUAL_MIN = 4;

    public function __construct(private TeamPerformance $performance, private OpenLeadValue $valuation) {}

    /** @return array<string, mixed> */
    public function for(Organization $org, User $user, int $days = self::DEFAULT_DAYS, ?string $since = null): array
    {
        $days = in_array($days, self::PERIODS, true) ? $days : self::DEFAULT_DAYS;
        $orgId = (int) $org->id;
        $zone = new \DateTimeZone(VenueClock::zone($orgId));
        $now = CarbonImmutable::now($zone);
        $today = $now->startOfDay();
        $from = $today->subDays($days - 1);
        $before = $from->subDays($days);
        // Read once, as far back as the period before or eight weeks of the same weekday need.
        $reach = $before->min($today->subDays(self::USUAL_WEEKS * 7))->utc();

        $dates = $this->days($from, $days);
        $earlier = $this->days($before, $days);

        $leads = $this->instants(
            Inquiry::query()->where('created_at', '>=', $reach)->toBase()->get(['created_at as at', 'source']), $zone);
        $wins = $this->instants(
            DB::query()->fromSub($this->performance->firstWins(Inquiry::query(), $orgId), 'wins')
                ->where('won_at', '>=', $reach)->get(['won_at as at', 'inquiry_id']), $zone);
        $losses = $this->instants(
            Inquiry::query()->where('status', 'Lost')->where('updated_at', '>=', $reach)->toBase()->get(['updated_at as at']), $zone);
        $conversations = $this->instants(
            ChatConversation::query()->where('created_at', '>=', $reach)
                ->where(fn ($q) => $q->where('messages_count', '>', 0)->orWhere('lead_captured', true))
                ->toBase()->get(['created_at as at', 'messages_count', 'status', 'assigned_to', 'lead_captured']), $zone);
        $chats = array_values(array_filter($conversations, fn (array $c) => (int) $c['messages_count'] > 0));
        $closedByAi = array_values(array_filter($chats, fn (array $c) => $c['status'] === 'resolved' && $c['assigned_to'] === null));
        $fromChat = array_values(array_filter($conversations, fn (array $c) => (bool) $c['lead_captured']));

        $perDay = fn (array $rows) => array_count_values(array_column($rows, 'day'));
        $leadDays = $perDay($leads);
        $pair = function (array $rows) use ($perDay, $dates, $earlier): array {
            $counts = $perDay($rows);

            return ['now' => $this->sum($counts, $dates), 'before' => $this->sum($counts, $earlier)];
        };
        $series = function (array $rows) use ($perDay, $dates): array {
            $counts = $perDay($rows);

            return array_map(fn (string $day) => $counts[$day] ?? 0, $dates);
        };

        $wonIn = fn (array $period) => array_column(array_filter($wins, fn (array $w) => in_array($w['day'], $period, true)), 'inquiry_id');

        return [
            'days'   => $days,
            'from'   => $dates[0],
            'to'     => $dates[$days - 1],
            'before' => ['from' => $earlier[0], 'to' => $earlier[$days - 1]],
            'series' => [
                'dates' => $dates,
                'leads' => $series($leads),
                'won'   => $series($wins),
                'lost'  => $series($losses),
                'chats' => $series($chats),
            ],
            'totals' => [
                'leads'           => $pair($leads),
                'won'             => $pair($wins),
                'lost'            => $pair($losses),
                'chats'           => $pair($chats),
                'ai_resolved'     => $pair($closedByAi),
                'leads_from_chat' => $pair($fromChat),
            ],
            'won_value' => [
                'now'    => $this->valuation->summary(Inquiry::query()->whereIntegerInRaw('id', $wonIn($dates)), $org),
                'before' => $this->valuation->summary(Inquiry::query()->whereIntegerInRaw('id', $wonIn($earlier)), $org),
            ],
            'my_day' => $this->myDay($user, $now),
            'since'  => $this->since($since, $now, $leads, $chats, $wins),
            'sources'  => $this->sources($leads, $dates),
            'weekdays' => $this->weekdays($leadDays, $today, $days),
            'highlights' => array_values(array_filter([
                $this->winsWeek($wins, $this->days($today->subDays(6), 7)),
                $this->todayVsUsual($leadDays, $today),
                $this->recordDay($leadDays, $dates),
                $this->topSource($leads, $dates),
                $this->busiestWeekday($leadDays, $today, $days),
                $this->staleLeads(),
            ])),
        ];
    }

    /**
     * `count` venue days from `$first`, as `Y-m-d`.
     *
     * @return list<string>
     */
    private function days(CarbonImmutable $first, int $count): array
    {
        $out = [];
        for ($i = 0; $i < $count; $i++) {
            $out[] = $first->addDays($i)->toDateString();
        }

        return $out;
    }

    /**
     * Rows with a stored UTC instant in `at`, each with its second (`stamp`) and its venue day (`day`).
     *
     * @param  iterable<object>  $rows
     * @return list<array<string, mixed>>
     */
    private function instants(iterable $rows, \DateTimeZone $zone): array
    {
        $out = [];
        foreach ($rows as $row) {
            $row = (array) $row;
            if (empty($row['at'])) {
                continue;
            }
            $at = CarbonImmutable::parse((string) $row['at'], 'UTC');
            $out[] = ['stamp' => $at->getTimestamp(), 'day' => $at->setTimezone($zone)->toDateString()] + $row;
        }

        return $out;
    }

    /**
     * @param  array<string, int>  $counts
     * @param  list<string>  $days
     */
    private function sum(array $counts, array $days): int
    {
        return array_sum(array_map(fn (string $day) => $counts[$day] ?? 0, $days));
    }

    /**
     * The asker's own day, for the ring: tasks completed during the venue's day, and those still open and due before
     * its end — today's and overdue alike, as CrmToday counts "your tasks".
     *
     * @return array{done: int, due: int}
     */
    private function myDay(User $user, CarbonImmutable $now): array
    {
        $dayStarts = $now->startOfDay()->utc();
        $dayEnds = $now->endOfDay()->utc();
        $mine = fn () => Task::query()->where('assigned_to', $user->id);

        return [
            'done' => $mine()->whereBetween('completed_at', [$dayStarts, $dayEnds])->count(),
            'due'  => $mine()->whereNull('completed_at')->whereNotNull('due_at')->where('due_at', '<=', $dayEnds)->count(),
        ];
    }

    /**
     * What happened after the instant the request names: leads that came in, chats that started, leads won. The
     * instant is held between `SINCE_MAX_DAYS` ago and now; anything that is not an ISO instant is no instant.
     *
     * @param  list<array<string, mixed>>  $leads
     * @param  list<array<string, mixed>>  $chats
     * @param  list<array<string, mixed>>  $wins
     * @return array{at: string, leads: int, chats: int, won: int}|null
     */
    private function since(?string $raw, CarbonImmutable $now, array $leads, array $chats, array $wins): ?array
    {
        if ($raw === null || !preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:?\d{2})$/D', $raw)) {
            return null;
        }
        try {
            $at = CarbonImmutable::parse($raw);
        } catch (\Throwable) {
            return null;
        }
        // Thirty days of elapsed time, not of the venue's wall clock (a change of summer time would move it an hour).
        $at = $at->max($now->utc()->subDays(self::SINCE_MAX_DAYS))->min($now);
        $after = fn (array $rows) => count(array_filter($rows, fn (array $row) => $row['stamp'] > $at->getTimestamp()));

        return ['at' => $at->utc()->toIso8601String(), 'leads' => $after($leads), 'chats' => $after($chats), 'won' => $after($wins)];
    }

    /**
     * Leads won in the venue's last seven days, and the newest of them by name. Only with a win.
     *
     * @param  list<array<string, mixed>>  $wins
     * @param  list<string>  $week
     * @return array<string, mixed>|null
     */
    private function winsWeek(array $wins, array $week): ?array
    {
        $recent = array_values(array_filter($wins, fn (array $w) => in_array($w['day'], $week, true)));
        if ($recent === []) {
            return null;
        }
        usort($recent, fn (array $a, array $b) => $b['stamp'] <=> $a['stamp'] ?: $b['inquiry_id'] <=> $a['inquiry_id']);
        $lead = Inquiry::query()->with('guest:id,full_name,email')->find((int) $recent[0]['inquiry_id'], ['id', 'guest_id']);

        return [
            'code'  => 'wins_week',
            'count' => count($recent),
            'lead'  => $lead ? ['id' => (int) $lead->id, 'name' => $lead->guest?->full_name ?: ($lead->guest?->email ?: null)] : null,
        ];
    }

    /**
     * The leads that came in today so far, beside the average of the same weekday over the last eight weeks (whole
     * days, to one decimal). Only when those eight days brought at least four leads between them.
     *
     * @param  array<string, int>  $leadDays
     * @return array<string, mixed>|null
     */
    private function todayVsUsual(array $leadDays, CarbonImmutable $today): ?array
    {
        $past = 0;
        for ($week = 1; $week <= self::USUAL_WEEKS; $week++) {
            $past += $leadDays[$today->subDays($week * 7)->toDateString()] ?? 0;
        }
        if ($past < self::USUAL_MIN) {
            return null;
        }

        return [
            'code'    => 'today_vs_usual',
            'today'   => $leadDays[$today->toDateString()] ?? 0,
            'usual'   => round($past / self::USUAL_WEEKS, 1),
            'weekday' => $today->dayOfWeekIso,
            'weeks'   => self::USUAL_WEEKS,
        ];
    }

    /**
     * The period's best day for new leads. Only when one day stands alone at the top with at least three.
     *
     * @param  array<string, int>  $leadDays
     * @param  list<string>  $dates
     * @return array<string, mixed>|null
     */
    private function recordDay(array $leadDays, array $dates): ?array
    {
        $counts = array_map(fn (string $day) => $leadDays[$day] ?? 0, $dates);
        $best = max($counts);
        $at = array_keys($counts, $best, true);
        if ($best < self::RECORD_MIN || count($at) !== 1) {
            return null;
        }

        return ['code' => 'record_day', 'date' => $dates[$at[0]], 'count' => $best, 'is_today' => $at[0] === count($dates) - 1];
    }

    /**
     * The named source most of the period's leads came from, its count and its share of them all. Only with at least
     * five leads in the period and one source ahead of every other.
     *
     * @param  list<array<string, mixed>>  $leads
     * @param  list<string>  $dates
     * @return array<string, mixed>|null
     */
    private function topSource(array $leads, array $dates): ?array
    {
        $inPeriod = array_filter($leads, fn (array $lead) => in_array($lead['day'], $dates, true));
        $total = count($inPeriod);
        $named = array_count_values(array_filter(array_map(fn (array $lead) => trim((string) ($lead['source'] ?? '')), $inPeriod), fn (string $s) => $s !== ''));
        if ($total < self::TOP_SOURCE_MIN || $named === []) {
            return null;
        }
        arsort($named);
        $top = array_slice($named, 0, 2, true);
        $counts = array_values($top);
        if (isset($counts[1]) && $counts[1] === $counts[0]) {
            return null;
        }

        return ['code' => 'top_source', 'source' => (string) array_key_first($top), 'count' => $counts[0], 'total' => $total, 'share' => (int) round($counts[0] / $total * 100)];
    }

    /**
     * The weekday (ISO: 1 Monday … 7 Sunday) that brings the most new leads, over whole weeks ending today so every
     * weekday is counted equally often (4 weeks of a 30-day period, 12 of a 90-day one). Only for those two periods,
     * with at least ten leads in the weeks and one weekday ahead of every other.
     *
     * @param  array<string, int>  $leadDays
     * @return array<string, mixed>|null
     */
    private function busiestWeekday(array $leadDays, CarbonImmutable $today, int $days): ?array
    {
        if ($days < 30) {
            return null;
        }
        $weeks = intdiv($days, 7);
        $byWeekday = $this->byWeekday($leadDays, $today, $weeks);
        $best = max($byWeekday);
        $at = array_keys($byWeekday, $best, true);
        if (array_sum($byWeekday) < self::WEEKDAY_MIN || count($at) !== 1) {
            return null;
        }

        return ['code' => 'busiest_weekday', 'weekday' => $at[0], 'count' => $best, 'total' => array_sum($byWeekday), 'weeks' => $weeks];
    }

    /**
     * The period's new leads by where they came from, for the home's ring: the five named sources with the most leads
     * (most first, then by name), and `other` — every lead beside them, those that name no source among them.
     *
     * @param  list<array<string, mixed>>  $leads
     * @param  list<string>  $dates
     * @return array{total: int, rows: list<array{source: string, count: int}>, other: int}
     */
    private function sources(array $leads, array $dates): array
    {
        $inPeriod = array_filter($leads, fn (array $lead) => in_array($lead['day'], $dates, true));
        $named = array_count_values(array_filter(array_map(fn (array $lead) => trim((string) ($lead['source'] ?? '')), $inPeriod), fn (string $s) => $s !== ''));
        $rows = [];
        foreach ($named as $source => $count) {
            $rows[] = ['source' => (string) $source, 'count' => $count];
        }
        usort($rows, fn (array $a, array $b) => [$b['count'], $a['source']] <=> [$a['count'], $b['source']]);
        $rows = array_slice($rows, 0, self::SOURCES_SHOWN);

        return ['total' => count($inPeriod), 'rows' => $rows, 'other' => count($inPeriod) - array_sum(array_column($rows, 'count'))];
    }

    /**
     * New leads by weekday (ISO: the first is Monday) over whole weeks ending today, so every weekday is counted
     * equally often: one week of a 7-day period, 4 of a 30-day one, 12 of a 90-day one. `today` is the venue's weekday.
     *
     * @param  array<string, int>  $leadDays
     * @return array{weeks: int, today: int, counts: list<int>}
     */
    private function weekdays(array $leadDays, CarbonImmutable $today, int $days): array
    {
        $weeks = max(1, intdiv($days, 7));

        return ['weeks' => $weeks, 'today' => $today->dayOfWeekIso, 'counts' => array_values($this->byWeekday($leadDays, $today, $weeks))];
    }

    /**
     * @param  array<string, int>  $leadDays
     * @return array<int, int>  ISO weekday (1 Monday … 7 Sunday) to its leads over `weeks` whole weeks ending today
     */
    private function byWeekday(array $leadDays, CarbonImmutable $today, int $weeks): array
    {
        $byWeekday = array_fill(1, 7, 0);
        for ($i = 0; $i < $weeks * 7; $i++) {
            $day = $today->subDays($i);
            $byWeekday[$day->dayOfWeekIso] += $leadDays[$day->toDateString()] ?? 0;
        }

        return $byWeekday;
    }

    /**
     * Open leads nobody changed for `STALE_DAYS` days (InquiryController::insights' "stuck"). Only with any.
     *
     * @return array<string, mixed>|null
     */
    private function staleLeads(): ?array
    {
        $count = Inquiry::query()->whereNotIn('status', ['Confirmed', 'Lost'])->where('updated_at', '<', now()->subDays(self::STALE_DAYS))->count();

        return $count > 0 ? ['code' => 'stale_leads', 'count' => $count, 'days' => self::STALE_DAYS] : null;
    }
}
