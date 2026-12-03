<?php

namespace App\Services;

use App\Models\Booking;
use App\Models\LoyaltyMember;
use App\Models\LoyaltyTier;
use App\Models\PointExpiryBucket;
use App\Models\PointsTransaction;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

class AnalyticsService
{
    // Cache TTLs in seconds
    private const TTL_SHORT  = 300;   // 5 minutes — for KPIs / dashboard
    private const TTL_MEDIUM = 900;   // 15 minutes — for analytics charts
    private const TTL_LONG   = 3600;  // 1 hour — for slow-moving data

    // Audit-fix wave: every Cache::remember key in this file is suffixed
    // with ':org:' . app('current_organization_id') so the first tenant to
    // populate the cache doesn't pin their results for every other tenant
    // until TTL expiry. We deliberately use app('current_organization_id')
    // (no fallback) — if the binding is missing, calling these methods is
    // a bug and BindingResolutionException is the right loud failure.
    private static function orgKey(string $key): string
    {
        return $key . ':org:' . app('current_organization_id');
    }

    /* ────────────────────────────────────────────────
     *  DB-agnostic SQL helpers (MySQL + PostgreSQL)
     * ──────────────────────────────────────────────── */

    private static function isPostgres(): bool
    {
        return DB::getDriverName() === 'pgsql';
    }

    private static function yearMonthSql(string $column): string
    {
        return self::isPostgres()
            ? "TO_CHAR({$column}, 'YYYY-MM')"
            : "DATE_FORMAT({$column}, '%Y-%m')";
    }

    private static function yearSql(string $column): string
    {
        return self::isPostgres()
            ? "EXTRACT(YEAR FROM {$column})::int"
            : "YEAR({$column})";
    }

    private static function monthSql(string $column): string
    {
        return self::isPostgres()
            ? "EXTRACT(MONTH FROM {$column})::int"
            : "MONTH({$column})";
    }

    private static function dateDiffSql(string $end, string $start): string
    {
        return self::isPostgres()
            ? "({$end}::date - {$start}::date)"
            : "DATEDIFF({$end}, {$start})";
    }

    private static function toCharSql(string $column, string $pgFormat, string $mysqlFormat): string
    {
        return self::isPostgres()
            ? "to_char({$column}, '{$pgFormat}')"
            : "DATE_FORMAT({$column}, '{$mysqlFormat}')";
    }

    // ───────────────────────────────────────────────
    //  Standardized metric definitions
    // ───────────────────────────────────────────────

    public function totalMembers(): int
    {
        return LoyaltyMember::count();
    }

    public function activeMembers(): int
    {
        return LoyaltyMember::where('is_active', true)->count();
    }

    public function engagedMembers(int $days = 30): int
    {
        return LoyaltyMember::where('is_active', true)
            ->where('last_activity_at', '>=', now()->subDays($days))
            ->count();
    }

    public function earningMembers(\DateTimeInterface $from, \DateTimeInterface $to): int
    {
        return LoyaltyMember::whereHas('pointsTransactions', function ($q) use ($from, $to) {
            $q->where('points', '>', 0)->whereBetween('created_at', [$from, $to]);
        })->count();
    }

    public function redeemingMembers(\DateTimeInterface $from, \DateTimeInterface $to): int
    {
        return LoyaltyMember::whereHas('pointsTransactions', function ($q) use ($from, $to) {
            $q->where('type', 'redeem')->whereBetween('created_at', [$from, $to]);
        })->count();
    }

    public function totalOutstandingPoints(): int
    {
        return (int) LoyaltyMember::where('is_active', true)->sum('current_points');
    }

    public function pointLiabilityCurrency(): float
    {
        $rate = LoyaltyTier::avg('points_to_currency_rate') ?: 0.01;
        return round($this->totalOutstandingPoints() * $rate, 2);
    }

    public function redemptionRate(\DateTimeInterface $from, \DateTimeInterface $to): float
    {
        $row = PointsTransaction::where('is_reversed', false)
            ->whereBetween('created_at', [$from, $to])
            ->selectRaw("SUM(CASE WHEN points > 0 THEN points ELSE 0 END) as earned")
            ->selectRaw("SUM(CASE WHEN type = 'redeem' THEN ABS(points) ELSE 0 END) as redeemed")
            ->first();

        $earned = (float) ($row->earned ?? 0);
        $redeemed = (float) ($row->redeemed ?? 0);
        $total = $earned + $redeemed;
        return $total > 0 ? round($redeemed / $total * 100, 1) : 0;
    }

    // ───────────────────────────────────────────────
    //  Dashboard KPIs — cached, uses standardized metrics
    // ───────────────────────────────────────────────

    public function getDashboardKpis(): array
    {
        // org-scoped cache key — see audit-fix wave comment
        return Cache::remember(self::orgKey('dashboard:loyalty_kpis'), self::TTL_SHORT, function () {
            $now = now();
            $monthStart = $now->copy()->startOfMonth();
            $lastMonthStart = $now->copy()->subMonth()->startOfMonth();
            $lastMonthEnd = $now->copy()->subMonth()->endOfMonth();
            $todayStart = $now->copy()->startOfDay();

            // Batch points queries: one query for month, one for today
            $monthPoints = PointsTransaction::where('is_reversed', false)
                ->where('created_at', '>=', $monthStart)
                ->selectRaw("SUM(CASE WHEN points > 0 THEN points ELSE 0 END) as issued")
                ->selectRaw("SUM(CASE WHEN type = 'redeem' THEN ABS(points) ELSE 0 END) as redeemed")
                ->first();

            $todayPoints = PointsTransaction::where('is_reversed', false)
                ->where('created_at', '>=', $todayStart)
                ->selectRaw("SUM(CASE WHEN points > 0 THEN points ELSE 0 END) as issued")
                ->selectRaw("SUM(CASE WHEN type = 'redeem' THEN ABS(points) ELSE 0 END) as redeemed")
                ->first();

            // Yesterday's points — needed so the Loyalty tab can render
            // "↑ 12% vs yesterday" delta pills on the Points / Redemptions
            // KPI cards. One query for both sums, bucketed to yesterday only.
            $yesterdayStart = $now->copy()->subDay()->startOfDay();
            $yesterdayPoints = PointsTransaction::where('is_reversed', false)
                ->whereBetween('created_at', [$yesterdayStart, $todayStart])
                ->selectRaw("SUM(CASE WHEN points > 0 THEN points ELSE 0 END) as issued")
                ->selectRaw("SUM(CASE WHEN type = 'redeem' THEN ABS(points) ELSE 0 END) as redeemed")
                ->first();

            // New members joined yesterday — same purpose as above.
            $newMembersYesterday = (int) LoyaltyMember::whereBetween('joined_at', [$yesterdayStart, $todayStart])->count();

            // Percent-change helper. Zero-floor to avoid +∞ / NaN.
            $pct = function ($now, $prev) {
                if ((float) $prev <= 0) return 0;
                return (int) round((($now - $prev) / $prev) * 100);
            };

            // Batch member counts in one query.
            //
            // "engaged" here means a member who has actually done something:
            // earned/holds points OR is linked to a Guest with at least one
            // recorded stay. Everyone else is a "passive_contact" — typically
            // an auto-Bronze record created from a single form fill. The
            // split keeps the dashboard from being misled by the flood of
            // form-fill members the auto-Bronze hook produces.
            $memberStats = LoyaltyMember::selectRaw("COUNT(*) as total")
                ->selectRaw("SUM(CASE WHEN is_active = true THEN 1 ELSE 0 END) as active")
                ->selectRaw("SUM(CASE WHEN is_active = true AND last_activity_at >= ? THEN 1 ELSE 0 END) as engaged_30d", [$now->copy()->subDays(30)])
                ->selectRaw("SUM(CASE WHEN
                        lifetime_points > 0
                        OR current_points > 0
                        OR EXISTS (SELECT 1 FROM guests WHERE guests.member_id = loyalty_members.id AND COALESCE(guests.total_stays, 0) > 0)
                    THEN 1 ELSE 0 END) as engaged_total")
                ->selectRaw("SUM(CASE WHEN joined_at >= ? THEN 1 ELSE 0 END) as new_month", [$monthStart])
                ->selectRaw("SUM(CASE WHEN joined_at BETWEEN ? AND ? THEN 1 ELSE 0 END) as new_last_month", [$lastMonthStart, $lastMonthEnd])
                ->selectRaw("SUM(CASE WHEN joined_at >= ? THEN 1 ELSE 0 END) as new_today", [$todayStart])
                ->selectRaw("AVG(CASE WHEN is_active = true THEN current_points END) as avg_points")
                ->first();

            $total      = (int) $memberStats->total;
            $engagedAll = (int) ($memberStats->engaged_total ?? 0);

            return [
                'total_members'              => $total,
                'active_members'             => (int) $memberStats->active,
                'engaged_members'            => $engagedAll,
                'passive_contacts'           => max(0, $total - $engagedAll),
                'engaged_members_30d'        => (int) ($memberStats->engaged_30d ?? 0),
                'new_members_this_month'     => (int) $memberStats->new_month,
                'new_members_last_month'     => (int) $memberStats->new_last_month,
                'points_issued_this_month'   => (int) ($monthPoints->issued ?? 0),
                'points_redeemed_this_month' => (int) ($monthPoints->redeemed ?? 0),
                'new_members_today'          => (int) $memberStats->new_today,
                'new_members_delta'          => $pct((int) $memberStats->new_today, $newMembersYesterday),
                'points_issued_today'        => (int) ($todayPoints->issued ?? 0),
                'points_issued_delta'        => $pct((int) ($todayPoints->issued ?? 0), (int) ($yesterdayPoints->issued ?? 0)),
                'points_redeemed_today'      => (int) ($todayPoints->redeemed ?? 0),
                'redemptions_delta'          => $pct((int) ($todayPoints->redeemed ?? 0), (int) ($yesterdayPoints->redeemed ?? 0)),
                'active_stays'               => Booking::where('status', 'checked_in')->count(),
                'revenue_this_month'         => Booking::where('created_at', '>=', $monthStart)->sum('total_amount'),
                'total_outstanding_points'   => $this->totalOutstandingPoints(),
                'point_liability_currency'   => $this->pointLiabilityCurrency(),
                'redemption_rate'            => $this->redemptionRate($monthStart, $now),
                'tier_distribution'          => $this->getTierDistribution(),
                'avg_points_per_member'      => round($memberStats->avg_points ?? 0),
            ];
        });
    }

    public function getTierDistribution(): array
    {
        // org-scoped cache key — see audit-fix wave comment
        return Cache::remember(self::orgKey('analytics:tier_distribution'), self::TTL_LONG, function () {
            return LoyaltyTier::leftJoin('loyalty_members', function ($join) {
                    $join->on('loyalty_tiers.id', '=', 'loyalty_members.tier_id')
                         ->where('loyalty_members.is_active', true);
                })
                ->select(
                    'loyalty_tiers.id',
                    'loyalty_tiers.name as tier',
                    'loyalty_tiers.color_hex as color',
                    DB::raw('COUNT(loyalty_members.id) as count')
                )
                ->where('loyalty_tiers.is_active', true)
                ->groupBy('loyalty_tiers.id', 'loyalty_tiers.name', 'loyalty_tiers.color_hex')
                ->orderBy('loyalty_tiers.sort_order')
                ->get()
                ->toArray();
        });
    }

    public function getPointsOverTime(int $days = 30): array
    {
        // org-scoped cache key — see audit-fix wave comment
        return Cache::remember(self::orgKey("analytics:points_over_time:{$days}"), self::TTL_SHORT, function () use ($days) {
            return PointsTransaction::select(
                    DB::raw('DATE(created_at) as date'),
                    DB::raw("SUM(CASE WHEN points > 0 AND is_reversed = false THEN points ELSE 0 END) as earned"),
                    DB::raw("SUM(CASE WHEN type = 'redeem' AND is_reversed = false THEN ABS(points) ELSE 0 END) as redeemed")
                )
                ->where('created_at', '>=', now()->subDays($days))
                ->groupBy('date')
                ->orderBy('date')
                ->get()
                ->toArray();
        });
    }

    public function getMemberGrowth(int $months = 12): array
    {
        // org-scoped cache key — see audit-fix wave comment
        return Cache::remember(self::orgKey("analytics:member_growth:{$months}"), self::TTL_MEDIUM, function () use ($months) {
            $yearSql = self::yearSql('joined_at');
            $monthSql = self::monthSql('joined_at');

            return LoyaltyMember::select(
                    DB::raw("{$yearSql} as year"),
                    DB::raw("{$monthSql} as month"),
                    DB::raw('COUNT(*) as new_members')
                )
                ->where('joined_at', '>=', now()->subMonths($months))
                ->groupBy('year', 'month')
                ->orderBy('year')
                ->orderBy('month')
                ->get()
                ->map(fn($row) => [
                    'date'        => sprintf('%d-%02d', $row->year, $row->month),
                    'new_members' => $row->new_members,
                ])
                ->toArray();
        });
    }

    /**
     * Cohort retention: for each of the last N join-months, what
     * fraction of those members had a points transaction in each
     * subsequent calendar month. The classic SaaS "100% in month 0,
     * 70% in month 1, 55% in month 2…" triangle.
     *
     * Returns:
     *   [
     *     ['cohort' => '2025-11', 'size' => 42, 'retention' => [
     *        ['month' => 0, 'pct' => 100, 'count' => 42],
     *        ['month' => 1, 'pct' => 67,  'count' => 28],
     *        ...
     *     ]],
     *     ...
     *   ]
     *
     * Computed in two queries (cohort sizes + transaction activity)
     * with PHP roll-up — keeps the SQL portable across Postgres /
     * MySQL and avoids generate_series gymnastics.
     */
    public function getCohortRetention(int $months = 6): array
    {
        // org-scoped cache key — see audit-fix wave comment
        return Cache::remember(self::orgKey("analytics:cohort_retention:{$months}"), self::TTL_LONG, function () use ($months) {
            $months = max(1, min(12, $months));
            $startOfWindow = now()->startOfMonth()->subMonths($months - 1);

            $yearJoined = self::yearSql('joined_at');
            $monthJoined = self::monthSql('joined_at');

            // 1. Cohort sizes per (year, month).
            $cohorts = LoyaltyMember::query()
                ->where('joined_at', '>=', $startOfWindow)
                ->selectRaw("{$yearJoined} AS y, {$monthJoined} AS m, COUNT(*) AS size")
                ->groupBy('y', 'm')
                ->orderBy('y')->orderBy('m')
                ->get()
                ->keyBy(fn ($r) => sprintf('%d-%02d', $r->y, $r->m));

            if ($cohorts->isEmpty()) return [];

            // 2. Active months per member (distinct year-month they
            //    had a transaction). One query covers everyone in the
            //    cohort window.
            $cohortMemberIds = LoyaltyMember::where('joined_at', '>=', $startOfWindow)->pluck('id');
            $yearTx = self::yearSql('created_at');
            $monthTx = self::monthSql('created_at');

            $activity = PointsTransaction::query()
                ->whereIn('member_id', $cohortMemberIds)
                ->where('created_at', '>=', $startOfWindow)
                ->selectRaw("member_id, {$yearTx} AS y, {$monthTx} AS m")
                ->groupBy('member_id', 'y', 'm')
                ->get();

            // member_id → set of "Y-M" they were active in
            $activeByMember = [];
            foreach ($activity as $row) {
                $key = sprintf('%d-%02d', $row->y, $row->m);
                $activeByMember[$row->member_id][$key] = true;
            }

            // Pre-fetch each member's cohort key (year-month of joined_at).
            $memberCohort = LoyaltyMember::whereIn('id', $cohortMemberIds)
                ->get(['id', 'joined_at'])
                ->mapWithKeys(fn ($m) => [$m->id => $m->joined_at?->format('Y-m')])
                ->filter();

            // 3. Roll up retention. For each cohort and each month
            //    offset, count members of that cohort active in that
            //    target month.
            $now = now()->startOfMonth();
            $result = [];
            foreach ($cohorts as $cohortKey => $cohort) {
                [$cy, $cm] = array_map('intval', explode('-', $cohortKey));
                $cohortStart = \Carbon\Carbon::create($cy, $cm, 1);
                $monthsSince = (int) $cohortStart->diffInMonths($now);

                $retentionRow = [];
                for ($offset = 0; $offset <= $monthsSince; $offset++) {
                    $target = $cohortStart->copy()->addMonths($offset);
                    $targetKey = $target->format('Y-m');
                    $count = 0;
                    foreach ($memberCohort as $mid => $mc) {
                        if ($mc !== $cohortKey) continue;
                        if (!empty($activeByMember[$mid][$targetKey])) $count++;
                    }
                    $retentionRow[] = [
                        'month' => $offset,
                        'count' => $count,
                        'pct'   => $cohort->size > 0 ? round($count * 100 / $cohort->size) : 0,
                    ];
                }

                $result[] = [
                    'cohort'    => $cohortKey,
                    'size'      => (int) $cohort->size,
                    'retention' => $retentionRow,
                ];
            }

            return $result;
        });
    }

    /**
     * At-risk member list: previously-active members who haven't
     * transacted in `days` days. Sorted by last_activity_at ascending
     * so the most-dormant appear first. Useful as a win-back target.
     */
    public function getAtRiskMembers(int $days = 60, int $limit = 50): array
    {
        $days = max(7, min(365, $days));
        $limit = max(10, min(200, $limit));
        $cutoff = now()->subDays($days);

        return LoyaltyMember::query()
            ->with(['user:id,name,email,phone', 'tier:id,name,color_hex'])
            ->where('is_active', true)
            ->whereNotNull('last_activity_at')
            ->where('last_activity_at', '<', $cutoff)
            // Was previously active enough to be worth saving — at
            // least one earn transaction in their lifetime. Filters
            // out members who joined and never engaged.
            ->whereHas('pointsTransactions', fn ($q) => $q->where('points', '>', 0))
            ->orderBy('last_activity_at')
            ->limit($limit)
            ->get()
            ->map(fn ($m) => [
                'id'                  => $m->id,
                'member_number'       => $m->member_number,
                'name'                => $m->user?->name,
                'email'               => $m->user?->email,
                'phone'               => $m->user?->phone,
                'tier'                => $m->tier?->name,
                'tier_color'          => $m->tier?->color_hex,
                'current_points'      => (int) $m->current_points,
                'lifetime_points'     => (int) $m->lifetime_points,
                'last_activity_at'    => $m->last_activity_at?->toIso8601String(),
                'days_since_activity' => $m->last_activity_at ? (int) $m->last_activity_at->diffInDays(now()) : null,
            ])
            ->toArray();
    }

    /**
     * Tier movement: count of upgrades / downgrades / unchanged
     * tier assessments over the last `days` days. Reads from
     * `tier_assessments` (the audit table the assessTier method
     * writes to) so this reflects what actually happened, not what
     * the current tier_id suggests.
     */
    public function getTierMovement(int $days = 90): array
    {
        $days = max(7, min(365, $days));
        $since = now()->subDays($days);

        // Up / down / lateral counts from the assessment table.
        // tier_assessments has no organization_id column — join through
        // loyalty_members so the count is properly tenant-scoped.
        $rows = DB::table('tier_assessments')
            ->join('loyalty_members', 'tier_assessments.member_id', '=', 'loyalty_members.id')
            ->where('loyalty_members.organization_id', app('current_organization_id'))
            ->where('tier_assessments.created_at', '>=', $since)
            ->whereNotNull('tier_assessments.old_tier_id')
            ->whereNotNull('tier_assessments.new_tier_id')
            ->select('tier_assessments.old_tier_id', 'tier_assessments.new_tier_id', DB::raw('COUNT(*) as count'))
            ->groupBy('tier_assessments.old_tier_id', 'tier_assessments.new_tier_id')
            ->get();

        $tierMap = LoyaltyTier::all(['id', 'name', 'color_hex', 'sort_order'])->keyBy('id');

        $upgrades = 0;
        $downgrades = 0;
        $lateral = 0;
        $flows = [];

        foreach ($rows as $r) {
            $from = $tierMap[$r->old_tier_id] ?? null;
            $to   = $tierMap[$r->new_tier_id] ?? null;
            if (!$from || !$to) continue;

            $delta = ($to->sort_order ?? 0) - ($from->sort_order ?? 0);
            if      ($delta > 0) $upgrades   += (int) $r->count;
            elseif  ($delta < 0) $downgrades += (int) $r->count;
            else                 $lateral    += (int) $r->count;

            $flows[] = [
                'from'       => $from->name,
                'from_color' => $from->color_hex,
                'to'         => $to->name,
                'to_color'   => $to->color_hex,
                'count'      => (int) $r->count,
                'direction'  => $delta > 0 ? 'up' : ($delta < 0 ? 'down' : 'lateral'),
            ];
        }

        // Sort flows: most-frequent first.
        usort($flows, fn ($a, $b) => $b['count'] - $a['count']);

        return [
            'days'        => $days,
            'upgrades'    => $upgrades,
            'downgrades'  => $downgrades,
            'lateral'     => $lateral,
            'flows'       => $flows,
        ];
    }

    public function getTopMembers(int $limit = 10): array
    {
        // org-scoped cache key — see audit-fix wave comment
        return Cache::remember(self::orgKey("analytics:top_members:{$limit}"), self::TTL_MEDIUM, function () use ($limit) {
            return LoyaltyMember::with(['user:id,name,email', 'tier:id,name,color_hex'])
                ->where('is_active', true)
                ->orderByDesc('lifetime_points')
                ->limit($limit)
                ->get()
                ->map(fn($m) => [
                    'id'              => $m->id,
                    'member_number'   => $m->member_number,
                    'name'            => $m->user->name,
                    'email'           => $m->user->email,
                    'tier'            => $m->tier->name,
                    'tier_color'      => $m->tier->color_hex,
                    'lifetime_points' => $m->lifetime_points,
                    'current_points'  => $m->current_points,
                    'qualifying_points' => $m->qualifying_points,
                ])
                ->toArray();
        });
    }

    public function getRevenueByRoomType(): array
    {
        // org-scoped cache key — see audit-fix wave comment
        return Cache::remember(self::orgKey('analytics:revenue_by_room_type'), self::TTL_MEDIUM, function () {
            return Booking::select('room_type', DB::raw('SUM(total_amount) as revenue'), DB::raw('COUNT(*) as stays'))
                ->whereNotNull('room_type')
                ->groupBy('room_type')
                ->orderByDesc('revenue')
                ->get()
                ->toArray();
        });
    }

    public function getWeeklyKpiSummary(): array
    {
        // org-scoped cache key — see audit-fix wave comment
        return Cache::remember(self::orgKey('analytics:weekly_kpi_summary'), self::TTL_SHORT, function () {
            $weekStart = now()->startOfWeek();
            $lastWeekStart = now()->subWeek()->startOfWeek();
            $lastWeekEnd = now()->subWeek()->endOfWeek();

            $buildPeriod = fn($from, $to) => [
                'new_members'      => LoyaltyMember::whereBetween('joined_at', [$from, $to])->count(),
                'points_issued'    => PointsTransaction::where('points', '>', 0)->where('is_reversed', false)->whereBetween('created_at', [$from, $to])->sum('points'),
                'points_redeemed'  => PointsTransaction::where('type', 'redeem')->where('is_reversed', false)->whereBetween('created_at', [$from, $to])->sum(DB::raw('ABS(points)')),
                'new_bookings'     => Booking::whereBetween('created_at', [$from, $to])->count(),
                'revenue'          => Booking::whereBetween('created_at', [$from, $to])->sum('total_amount'),
                'service_bookings' => \App\Models\ServiceBooking::whereBetween('created_at', [$from, $to])
                                        ->whereNotIn('status', ['cancelled', 'no_show'])
                                        ->count(),
            ];

            $week = $buildPeriod($weekStart, now());
            $last = $buildPeriod($lastWeekStart, $lastWeekEnd);

            // Percent change helper — returns 0 if the last period was zero
            // (no point dividing by 0; the mobile Dashboard hides the delta
            // pill when the change is 0 anyway).
            $pct = function ($now, $prev) {
                $now = (float) $now;
                $prev = (float) $prev;
                if ($prev <= 0) return 0;
                return round((($now - $prev) / $prev) * 100, 1);
            };

            // Flattened keys the mobile Dashboard reads directly — saves the
            // client from hand-unwrapping `week.*` / `last_week.*` and
            // computing deltas on every render.
            $flat = [
                'bookings_this_week'         => (int) $week['new_bookings'],
                'bookings_last_week'         => (int) $last['new_bookings'],
                'bookings_change'            => $pct($week['new_bookings'], $last['new_bookings']),

                'revenue_this_week'          => (float) $week['revenue'],
                'revenue_last_week'          => (float) $last['revenue'],
                'revenue_change'             => $pct($week['revenue'], $last['revenue']),

                'new_members_this_week'      => (int) $week['new_members'],
                'new_members_last_week'      => (int) $last['new_members'],
                'members_change'             => $pct($week['new_members'], $last['new_members']),

                'service_bookings_this_week' => (int) $week['service_bookings'],
                'service_bookings_last_week' => (int) $last['service_bookings'],
                'service_bookings_change'    => $pct($week['service_bookings'], $last['service_bookings']),
            ];

            return array_merge($flat, [
                'week'              => $week,
                'last_week'         => $last,
                'tier_distribution' => $this->getTierDistribution(),
                'top_members'       => $this->getTopMembers(5),
            ]);
        });
    }

    public function getExpiryForecast(int $months = 6): array
    {
        $ymSql = self::yearMonthSql('expires_at');
        // org-scoped cache key — see audit-fix wave comment
        return Cache::remember(self::orgKey("analytics:expiry_forecast:{$months}"), self::TTL_LONG, function () use ($months, $ymSql) {
            return PointExpiryBucket::where('is_expired', false)
                ->where('remaining_points', '>', 0)
                ->where('expires_at', '<=', now()->addMonths($months))
                ->selectRaw("{$ymSql} as month, SUM(remaining_points) as points, COUNT(DISTINCT member_id) as members")
                ->groupBy('month')
                ->orderBy('month')
                ->get()
                ->toArray();
        });
    }

    public function getRevenueTrend(int $months = 12): array
    {
        $ymSql = self::yearMonthSql('created_at');
        // org-scoped cache key — see audit-fix wave comment
        return Cache::remember(self::orgKey("analytics:revenue_trend:{$months}"), self::TTL_MEDIUM, function () use ($months, $ymSql) {
            return Booking::selectRaw("{$ymSql} as month, SUM(total_amount) as revenue, COUNT(*) as bookings")
                ->where('created_at', '>=', now()->subMonths($months))
                ->groupBy('month')
                ->orderBy('month')
                ->get()
                ->toArray();
        });
    }

    public function getBookingTrends(int $days = 30): array
    {
        // org-scoped cache key — see audit-fix wave comment
        return Cache::remember(self::orgKey("analytics:booking_trends:{$days}"), self::TTL_SHORT, function () use ($days) {
            return Booking::selectRaw("DATE(created_at) as date, COUNT(*) as bookings, SUM(total_amount) as revenue, SUM(nights) as nights")
                ->where('created_at', '>=', now()->subDays($days))
                ->groupBy('date')
                ->orderBy('date')
                ->get()
                ->toArray();
        });
    }

    /**
     * Daily service-booking count series, mirroring getBookingTrends shape
     * so the mobile Dashboard's "Services" chart tab can plot it the same
     * way as the "Bookings" tab. Cancelled / no-show rows excluded so the
     * chart reflects actual activity, not noise.
     */
    public function getServiceBookingTrends(int $days = 30): array
    {
        // org-scoped cache key — see audit-fix wave comment
        return Cache::remember(self::orgKey("analytics:service_booking_trends:{$days}"), self::TTL_SHORT, function () use ($days) {
            return \App\Models\ServiceBooking::selectRaw("DATE(start_at) as date, COUNT(*) as bookings")
                ->where('start_at', '>=', now()->subDays($days))
                ->whereNotIn('status', ['cancelled', 'no_show'])
                ->groupBy('date')
                ->orderBy('date')
                ->get()
                ->toArray();
        });
    }

    /**
     * Member engagement breakdown — single query with CASE aggregations.
     */
    public function getMemberEngagement(): array
    {
        // org-scoped cache key — see audit-fix wave comment
        return Cache::remember(self::orgKey('analytics:member_engagement'), self::TTL_MEDIUM, function () {
            $now = now();
            $d30 = $now->copy()->subDays(30);
            $d90 = $now->copy()->subDays(90);

            $stats = LoyaltyMember::selectRaw("COUNT(*) as total")
                ->selectRaw("SUM(CASE WHEN is_active = true AND last_activity_at >= ? THEN 1 ELSE 0 END) as active", [$d30])
                ->selectRaw("SUM(CASE WHEN is_active = true AND last_activity_at < ? AND last_activity_at >= ? THEN 1 ELSE 0 END) as at_risk", [$d30, $d90])
                ->selectRaw("SUM(CASE WHEN is_active = true AND (last_activity_at < ? OR last_activity_at IS NULL) THEN 1 ELSE 0 END) as dormant", [$d90])
                ->selectRaw("SUM(CASE WHEN joined_at >= ? THEN 1 ELSE 0 END) as new_members", [$d30])
                ->selectRaw("SUM(CASE WHEN is_active = false THEN 1 ELSE 0 END) as inactive")
                ->first();

            return [
                ['segment' => 'Active', 'count' => (int) $stats->active, 'color' => '#32d74b'],
                ['segment' => 'New (30d)', 'count' => (int) $stats->new_members, 'color' => '#6366f1'],
                ['segment' => 'At Risk', 'count' => (int) $stats->at_risk, 'color' => '#f59e0b'],
                ['segment' => 'Dormant', 'count' => (int) $stats->dormant, 'color' => '#ef4444'],
                ['segment' => 'Inactive', 'count' => (int) $stats->inactive, 'color' => '#636366'],
            ];
        });
    }

    /**
     * Points balance distribution — single query with CASE aggregations.
     */
    public function getPointsDistribution(): array
    {
        // org-scoped cache key — see audit-fix wave comment
        return Cache::remember(self::orgKey('analytics:points_distribution'), self::TTL_MEDIUM, function () {
            $stats = LoyaltyMember::where('is_active', true)
                ->selectRaw("SUM(CASE WHEN current_points = 0 THEN 1 ELSE 0 END) as r0")
                ->selectRaw("SUM(CASE WHEN current_points BETWEEN 1 AND 500 THEN 1 ELSE 0 END) as r1")
                ->selectRaw("SUM(CASE WHEN current_points BETWEEN 501 AND 2000 THEN 1 ELSE 0 END) as r2")
                ->selectRaw("SUM(CASE WHEN current_points BETWEEN 2001 AND 5000 THEN 1 ELSE 0 END) as r3")
                ->selectRaw("SUM(CASE WHEN current_points BETWEEN 5001 AND 10000 THEN 1 ELSE 0 END) as r4")
                ->selectRaw("SUM(CASE WHEN current_points > 10000 THEN 1 ELSE 0 END) as r5")
                ->first();

            return [
                ['range' => '0',      'members' => (int) $stats->r0],
                ['range' => '1-500',  'members' => (int) $stats->r1],
                ['range' => '501-2k', 'members' => (int) $stats->r2],
                ['range' => '2k-5k',  'members' => (int) $stats->r3],
                ['range' => '5k-10k', 'members' => (int) $stats->r4],
                ['range' => '10k+',   'members' => (int) $stats->r5],
            ];
        });
    }

    /**
     * Redemption rate over time — single query with monthly grouping.
     */
    public function getRedemptionTrend(int $months = 12): array
    {
        $ymSql = self::yearMonthSql('created_at');
        // org-scoped cache key — see audit-fix wave comment
        return Cache::remember(self::orgKey("analytics:redemption_trend:{$months}"), self::TTL_LONG, function () use ($months, $ymSql) {
            $rows = PointsTransaction::where('is_reversed', false)
                ->where('created_at', '>=', now()->subMonths($months)->startOfMonth())
                ->selectRaw("{$ymSql} as month")
                ->selectRaw("SUM(CASE WHEN points > 0 THEN points ELSE 0 END) as earned")
                ->selectRaw("SUM(CASE WHEN type = 'redeem' THEN ABS(points) ELSE 0 END) as redeemed")
                ->groupBy('month')
                ->orderBy('month')
                ->get();

            return $rows->map(function ($r) {
                $earned = (int) $r->earned;
                $redeemed = (int) $r->redeemed;
                $total = $earned + $redeemed;
                return [
                    'month'    => $r->month,
                    'earned'   => $earned,
                    'redeemed' => $redeemed,
                    'rate'     => $total > 0 ? round($redeemed / $total * 100, 1) : 0,
                ];
            })->toArray();
        });
    }

    public function getBookingMetrics(int $months = 12): array
    {
        $ymSql = self::yearMonthSql('created_at');
        // org-scoped cache key — see audit-fix wave comment
        return Cache::remember(self::orgKey("analytics:booking_metrics:{$months}"), self::TTL_MEDIUM, function () use ($months, $ymSql) {
            return Booking::selectRaw("{$ymSql} as month, AVG(nights) as avg_nights, AVG(total_amount) as avg_spend, COUNT(*) as bookings")
                ->where('created_at', '>=', now()->subMonths($months))
                ->groupBy('month')
                ->orderBy('month')
                ->get()
                ->map(fn($r) => [
                    'month' => $r->month,
                    'avg_nights' => round($r->avg_nights, 1),
                    'avg_spend' => round($r->avg_spend, 0),
                    'bookings' => $r->bookings,
                ])
                ->toArray();
        });
    }

    /**
     * Hotel ops KPIs over a rolling window — occupancy %, ADR, RevPAR.
     *
     * These are the standard hospitality metrics that revenue managers care
     * about, computed from the PMS booking_mirror table (the actual
     * operational data) rather than the CRM Booking model used by the
     * existing analytics — those measure stays + spend, this measures
     * room utilisation and revenue per available room-night.
     *
     * Inventory denominator: prefers the configured `booking_units` setting
     * (the catalogue admins maintain in Settings → Booking) and falls back
     * to count(distinct apartment_id) seen in mirror data so fresh installs
     * still get a sensible number before the catalogue is filled in.
     *
     * Revenue is pro-rated per booking by (nights-in-window / total-nights)
     * — a 7-night stay that straddles the window boundary contributes only
     * its overlap, not the full price.
     */
    public function getHotelOpsKpis(int $days = 30): array
    {
        // org-scoped cache key — see audit-fix wave comment
        return Cache::remember(self::orgKey("analytics:hotel_ops:{$days}"), self::TTL_SHORT, function () use ($days) {
            $winStart = now()->subDays($days - 1)->startOfDay();
            $winEnd   = now()->startOfDay(); // last counted *night*

            // Inventory: configured units > distinct apartments seen in mirror
            $unitsRaw = \App\Models\HotelSetting::getValue('booking_units');
            if (is_string($unitsRaw)) $unitsRaw = json_decode($unitsRaw, true);
            $totalRooms = is_array($unitsRaw) ? count($unitsRaw) : 0;
            if ($totalRooms === 0) {
                $totalRooms = (int) \App\Models\BookingMirror::whereNotNull('apartment_id')
                    ->distinct('apartment_id')->count('apartment_id');
            }

            $availableNights = max(0, $totalRooms * ($winStart->diffInDays($winEnd) + 1));

            // Bookings whose stay overlaps the window. departure_date is the
            // checkout day (guest does NOT sleep that night), so the overlap
            // condition uses strict-greater-than for departure_date.
            $bookings = \App\Models\BookingMirror::where('booking_state', '!=', 'cancelled')
                ->whereNotNull('arrival_date')->whereNotNull('departure_date')
                ->where('arrival_date', '<=', $winEnd->toDateString())
                ->where('departure_date', '>', $winStart->toDateString())
                ->get(['arrival_date', 'departure_date', 'price_total']);

            $occupiedNights = 0;
            $revenue = 0.0;
            foreach ($bookings as $b) {
                $arr = \Carbon\Carbon::parse($b->arrival_date);
                $dep = \Carbon\Carbon::parse($b->departure_date);
                $totalNights = $arr->diffInDays($dep);
                if ($totalNights <= 0) continue; // same-day, skip

                $effStart   = $arr->greaterThan($winStart) ? $arr : $winStart;
                $effEndExcl = $dep->lessThan($winEnd->copy()->addDay()) ? $dep : $winEnd->copy()->addDay();
                $nightsInWin = $effStart->diffInDays($effEndExcl);
                if ($nightsInWin <= 0) continue;

                $occupiedNights += $nightsInWin;
                $revenue        += ((float) ($b->price_total ?? 0)) * ($nightsInWin / $totalNights);
            }

            $occupancy = $availableNights > 0 ? ($occupiedNights / $availableNights) * 100 : 0.0;
            $adr       = $occupiedNights > 0  ? $revenue / $occupiedNights : 0.0;
            $revpar    = $availableNights > 0 ? $revenue / $availableNights : 0.0;

            return [
                'period_days'           => $days,
                'window_from'           => $winStart->toDateString(),
                'window_to'             => $winEnd->toDateString(),
                'total_rooms'           => $totalRooms,
                'occupied_room_nights'  => $occupiedNights,
                'available_room_nights' => $availableNights,
                'occupancy_pct'         => round($occupancy, 1),
                'adr'                   => round($adr, 2),
                'revpar'                => round($revpar, 2),
                'revenue'               => round($revenue, 2),
            ];
        });
    }

    /**
     * Bust dashboard-related caches. Call after points/member/booking changes.
     *
     * Every cached key in this file is org-scoped via self::orgKey() — the
     * forget list must match or the pre-bust value lingers until TTL.
     */
    public static function clearDashboardCache(): void
    {
        $keys = [
            'dashboard:loyalty_kpis',
            'dashboard:crm_kpis',
            'analytics:tier_distribution',
            'analytics:weekly_kpi_summary',
            'analytics:member_engagement',
            'analytics:points_distribution',
        ];
        foreach ($keys as $key) {
            Cache::forget(self::orgKey($key));
        }
    }

    /* ──────────────────────────────────────────────────────────────────────
     *  Channel attribution (2026-06-12)
     *
     *  Three new surfaces feed the Analytics page's Marketing/Chat/Bookings
     *  tabs. All read attribution columns that already exist:
     *      - visitors.referrer + .current_page  (chat-widget arrivals)
     *      - inquiries.source + .external_source + .lead_form_id  (leads)
     *      - chat_conversations.channel + .intent_tag + .page_url
     *      - booking_mirror.channel_name + .total_amount
     *
     *  Categorisation rules: parse the referrer URL (or UTM params encoded
     *  inside it) into ONE of 8 standard buckets so the SPA can render a
     *  consistent legend and stable colors across panels:
     *      google_search / google_ads / facebook / instagram /
     *      tiktok / email / direct / referral
     *
     *  The 8 buckets were chosen to cover ~95% of real-world traffic for
     *  service businesses without bloating the legend. "Other" was folded
     *  into "referral" intentionally — admins want fewer buckets, not more.
     * ────────────────────────────────────────────────────────────────────── */

    /**
     * Categorise a single referrer URL (with possible UTM params) into a
     * channel bucket. Be conservative: when we genuinely can't tell where
     * a visitor came from, return 'unknown' instead of guessing 'direct'.
     *
     * Honest classification matters: modern browsers + privacy policies +
     * Google's `referrerpolicy="no-referrer"` on ad links strip the Referer
     * header on a large share of paid traffic. Without the gclid query
     * param (which Google's auto-tagging adds when enabled), that paid
     * traffic arrives with NO referrer at all. The v2 categoriser bucketed
     * those as "direct", causing customers with mostly Google Ads spend to
     * see 80% of their traffic mis-labelled. v3 returns 'unknown' for
     * NULL referrers so the legend honestly reflects what we know.
     */
    public static function categorizeChannel(?string $referrer, ?string $hostHint = null): string
    {
        // No referrer at all — could be bookmark, typed URL, app-to-browser,
        // OR (most commonly for paid traffic) the referrer was stripped by
        // the browser / source's privacy policy. Don't pretend it's "direct".
        if (!$referrer) return 'unknown';

        // Try to parse — referrer might be raw URL OR a UTM-only fragment.
        $url = parse_url($referrer);
        $host = strtolower($url['host'] ?? '');
        // QueryString, never a bare parse_str(): a referrer is a stranger's text (Nightwatch #37).
        $params = \App\Support\QueryString::parse(is_array($url) ? ($url['query'] ?? '') : '');

        $utmSource  = strtolower(\App\Support\QueryString::text($params, 'utm_source'));
        $utmMedium  = strtolower(\App\Support\QueryString::text($params, 'utm_medium'));
        $gclid      = isset($params['gclid']);
        $fbclid     = isset($params['fbclid']);
        $ttclid     = isset($params['ttclid']);

        // Same-host = direct (verified intra-site navigation from the
        // customer's own domain). Rare on a landing referrer (which gets
        // set once and never updated) — usually means cross-subdomain.
        if ($hostHint && $host && str_contains($host, strtolower($hostHint))) {
            return 'direct';
        }

        // Google Ads — gclid present OR utm_medium=cpc/ppc/paidsearch.
        if ($gclid || in_array($utmMedium, ['cpc', 'ppc', 'paidsearch', 'paid'], true)) {
            return 'google_ads';
        }

        // Email — utm_medium=email OR known ESP utm_source.
        if ($utmMedium === 'email' || in_array($utmSource, ['email', 'mailchimp', 'sendgrid', 'postmark', 'resend'], true)) {
            return 'email';
        }

        // Facebook (organic + paid combined — hard to differentiate without per-org config).
        if ($fbclid || str_contains($host, 'facebook.') || str_contains($host, 'fb.com') ||
            $utmSource === 'facebook' || $utmSource === 'fb') {
            return 'facebook';
        }

        // Instagram.
        if (str_contains($host, 'instagram.') || $utmSource === 'instagram' || $utmSource === 'ig') {
            return 'instagram';
        }

        // TikTok.
        if ($ttclid || str_contains($host, 'tiktok.') || $utmSource === 'tiktok') {
            return 'tiktok';
        }

        // Google organic.
        if (str_contains($host, 'google.') || $utmSource === 'google') {
            return 'google_search';
        }

        // Real referrer host that didn't match any known pattern.
        // Empty host (shouldn't happen — we already returned 'unknown' for
        // null/empty refs) falls back to 'unknown' as a safety net.
        return $host ? 'referral' : 'unknown';
    }

    /**
     * Marketing channel attribution — visitors + leads + lead-to-booking
     * conversion sliced by the 8 standard channels. Powers the new Marketing
     * tab in the Analytics SPA.
     *
     * Reads `visitors.referrer` (chat-widget landing) + `inquiries.source` +
     * `inquiries.external_source` (API-integration leads via /v1/integrations/leads).
     */
    public function getMarketingChannels(int $days = 30): array
    {
        // :v2 cache key invalidates the v1 cache that bucketed same-host nav
        // as "referral". Brand-aware: if a brand is bound, scope to that brand.
        $brandId = app()->bound('current_brand_id') ? app('current_brand_id') : null;
        $cacheKey = "analytics:marketing_channels:{$days}:v3" . ($brandId ? ":brand:{$brandId}" : '');
        return Cache::remember(self::orgKey($cacheKey), self::TTL_MEDIUM, function () use ($days, $brandId) {
            $from = now()->subDays($days);
            $orgId = app('current_organization_id');

            // 1. Visitor channel distribution (chat-widget arrivals).
            // Pull current_page too so we can detect intra-site navigation —
            // a visitor moving from /rooms to /book has the previous page URL
            // as their referer, which (with the v1 categoriser) ended up in
            // the "referral" bucket instead of "direct" — the cause of the
            // 6700+ false referrals in the 2026-06-12 customer report.
            $visitorsQ = DB::table('visitors')
                ->where('organization_id', $orgId)
                ->where('created_at', '>=', $from);
            if ($brandId) $visitorsQ->where('brand_id', $brandId);
            $visitors = $visitorsQ
                ->select('referrer', 'current_page', 'is_lead', 'created_at')
                ->get();

            $buckets = [
                'google_search' => ['visitors' => 0, 'leads' => 0, 'bookings' => 0, 'revenue' => 0.0],
                'google_ads'    => ['visitors' => 0, 'leads' => 0, 'bookings' => 0, 'revenue' => 0.0],
                'facebook'      => ['visitors' => 0, 'leads' => 0, 'bookings' => 0, 'revenue' => 0.0],
                'instagram'     => ['visitors' => 0, 'leads' => 0, 'bookings' => 0, 'revenue' => 0.0],
                'tiktok'        => ['visitors' => 0, 'leads' => 0, 'bookings' => 0, 'revenue' => 0.0],
                'email'         => ['visitors' => 0, 'leads' => 0, 'bookings' => 0, 'revenue' => 0.0],
                'direct'        => ['visitors' => 0, 'leads' => 0, 'bookings' => 0, 'revenue' => 0.0],
                'referral'      => ['visitors' => 0, 'leads' => 0, 'bookings' => 0, 'revenue' => 0.0],
                'unknown'       => ['visitors' => 0, 'leads' => 0, 'bookings' => 0, 'revenue' => 0.0],
            ];

            foreach ($visitors as $v) {
                // Pass the visitor's own current_page host so categoriseChannel
                // can detect intra-site navigation and bucket it as 'direct'.
                $currentHost = $v->current_page ? (parse_url($v->current_page, PHP_URL_HOST) ?: '') : '';
                $bucket = self::categorizeChannel($v->referrer, $currentHost);
                $buckets[$bucket]['visitors']++;
                if ($v->is_lead) {
                    $buckets[$bucket]['leads']++;
                }
            }

            // 2. Inquiry source rollup — both explicit `source` and `external_source`.
            //    Map onto our 8 buckets via the same categorize helper (treating
            //    the source string as a pseudo-utm_source).
            $inquiriesQ = DB::table('inquiries')
                ->where('organization_id', $orgId)
                ->where('created_at', '>=', $from);
            if ($brandId) $inquiriesQ->where('brand_id', $brandId);
            $inquiries = $inquiriesQ->select('source', 'external_source')->get();

            $explicit = [];   // explicit-source raw rollup (preserved for the table view)
            foreach ($inquiries as $row) {
                $src = $row->source ?: $row->external_source;
                if (!$src) continue;
                $explicit[$src] = ($explicit[$src] ?? 0) + 1;

                // Best-effort: map the raw source into one of our buckets via UTM-like categorisation.
                $bucket = self::categorizeChannel('https://example.com/?utm_source=' . urlencode(strtolower($src)));
                if (isset($buckets[$bucket])) {
                    $buckets[$bucket]['leads']++;
                }
            }

            // 3. Top landing pages (chat-widget entry pages).
            $topPagesQ = DB::table('visitors')
                ->where('organization_id', $orgId)
                ->where('created_at', '>=', $from)
                ->whereNotNull('current_page');
            if ($brandId) $topPagesQ->where('brand_id', $brandId);
            $topPages = $topPagesQ
                ->select('current_page', DB::raw('COUNT(*) as visits'), DB::raw('SUM(CASE WHEN is_lead THEN 1 ELSE 0 END) as leads'))
                ->groupBy('current_page')
                ->orderByDesc('visits')
                ->limit(10)
                ->get()
                ->toArray();

            // Compute per-bucket conversion rate.
            $channelRows = [];
            foreach ($buckets as $key => $stats) {
                $rate = $stats['visitors'] > 0
                    ? round($stats['leads'] * 100 / $stats['visitors'], 2)
                    : 0.0;
                $channelRows[] = [
                    'channel'         => $key,
                    'visitors'        => $stats['visitors'],
                    'leads'           => $stats['leads'],
                    'conversion_rate' => $rate,
                ];
            }
            // Sort descending by visitors so the bar chart's top bar is
            // always the actual top-traffic channel; leads is the secondary
            // sort key (admins still want lead-heavy channels near the top).
            usort($channelRows, fn ($a, $b) => ($b['visitors'] <=> $a['visitors']) ?: ($b['leads'] <=> $a['leads']));

            arsort($explicit);
            $explicitRows = [];
            foreach (array_slice($explicit, 0, 20, true) as $src => $count) {
                $explicitRows[] = ['source' => $src, 'count' => $count];
            }

            return [
                'channels'         => $channelRows,
                'explicit_sources' => $explicitRows,
                'top_landing'      => $topPages,
                'period_days'      => $days,
            ];
        });
    }

    /**
     * Chat channel insights — chat_conversations.channel split, intent
     * distribution, AI-handled vs human-handled, top entry pages,
     * referrer breakdown of chatting visitors.
     */
    public function getChatChannelInsights(int $days = 30): array
    {
        $brandId = app()->bound('current_brand_id') ? app('current_brand_id') : null;
        $cacheKey = "analytics:chat_channel_insights:{$days}:v3" . ($brandId ? ":brand:{$brandId}" : '');
        return Cache::remember(self::orgKey($cacheKey), self::TTL_MEDIUM, function () use ($days, $brandId) {
            $from = now()->subDays($days);
            $orgId = app('current_organization_id');

            $baseFilter = function ($q) use ($orgId, $from, $brandId) {
                $q->where('organization_id', $orgId)->where('created_at', '>=', $from);
                if ($brandId) $q->where('brand_id', $brandId);
                return $q;
            };

            // Channel distribution (widget / messenger / etc.).
            $channelQ = DB::table('chat_conversations');
            $baseFilter($channelQ);
            $channels = $channelQ
                ->select('channel', DB::raw('COUNT(*) as conversations'))
                ->groupBy('channel')
                ->orderByDesc('conversations')
                ->get()
                ->toArray();

            // Intent tag distribution (booking_inquiry / info_request / etc.).
            // intent_tag is set lazily by EngagementAiService — many rows
            // will be NULL. We surface that as "untagged" so the legend
            // honestly represents the slice that DOESN'T have AI tagging.
            $intentQ = DB::table('chat_conversations');
            $baseFilter($intentQ);
            $intents = $intentQ
                ->select(DB::raw("COALESCE(intent_tag, 'untagged') as intent"), DB::raw('COUNT(*) as conversations'))
                ->groupBy('intent')
                ->orderByDesc('conversations')
                ->get()
                ->toArray();

            // AI-handled vs human-handled. assigned_to NULL = AI; populated = human took over.
            $assignQ = DB::table('chat_conversations');
            $baseFilter($assignQ);
            $assignment = $assignQ
                ->select(
                    DB::raw('SUM(CASE WHEN assigned_to IS NULL THEN 1 ELSE 0 END) as ai_handled'),
                    DB::raw('SUM(CASE WHEN assigned_to IS NOT NULL THEN 1 ELSE 0 END) as human_handled'),
                    DB::raw('COUNT(*) as total')
                )
                ->first();

            // Top entry pages (where conversations started).
            $entryPagesQ = DB::table('chat_conversations');
            $baseFilter($entryPagesQ);
            $entryPages = $entryPagesQ
                ->whereNotNull('page_url')
                ->select('page_url', DB::raw('COUNT(*) as conversations'))
                ->groupBy('page_url')
                ->orderByDesc('conversations')
                ->limit(10)
                ->get()
                ->toArray();

            // Referrer breakdown for visitors who chatted (via visitor_id JOIN).
            $chatVisitorsQ = DB::table('chat_conversations as c')
                ->join('visitors as v', 'c.visitor_id', '=', 'v.id')
                ->where('c.organization_id', $orgId)
                ->where('c.created_at', '>=', $from);
            if ($brandId) $chatVisitorsQ->where('c.brand_id', $brandId);
            $chatVisitors = $chatVisitorsQ->select('v.referrer', 'v.current_page')->get();

            $referrerBuckets = [
                'google_search' => 0, 'google_ads' => 0, 'facebook'  => 0,
                'instagram'     => 0, 'tiktok'     => 0, 'email'     => 0,
                'direct'        => 0, 'referral'   => 0, 'unknown'   => 0,
            ];
            foreach ($chatVisitors as $cv) {
                $currentHost = $cv->current_page ? (parse_url($cv->current_page, PHP_URL_HOST) ?: '') : '';
                $bucket = self::categorizeChannel($cv->referrer, $currentHost);
                if (isset($referrerBuckets[$bucket])) {
                    $referrerBuckets[$bucket]++;
                }
            }
            $referrerRows = [];
            foreach ($referrerBuckets as $key => $count) {
                $referrerRows[] = ['channel' => $key, 'conversations' => $count];
            }
            usort($referrerRows, fn ($a, $b) => $b['conversations'] <=> $a['conversations']);

            return [
                'by_channel'        => $channels,
                'by_intent'         => $intents,
                'ai_handled'        => (int) ($assignment->ai_handled ?? 0),
                'human_handled'     => (int) ($assignment->human_handled ?? 0),
                'total'             => (int) ($assignment->total ?? 0),
                'top_entry_pages'   => $entryPages,
                'visitor_referrers' => $referrerRows,
                'period_days'       => $days,
            ];
        });
    }

    /**
     * Booking source performance — revenue / count / ADR-equivalent split by
     * PMS channel_name (Direct / Airbnb / Booking.com / Expedia / etc.).
     * Reads booking_mirror.channel_name (set by Smoobu sync from the upstream
     * channel id mapping).
     */
    public function getBookingSourcePerformance(int $days = 90): array
    {
        $brandId = app()->bound('current_brand_id') ? app('current_brand_id') : null;
        $cacheKey = "analytics:booking_source_perf:{$days}:v3" . ($brandId ? ":brand:{$brandId}" : '');
        return Cache::remember(self::orgKey($cacheKey), self::TTL_MEDIUM, function () use ($days, $brandId) {
            $from = now()->subDays($days);
            $orgId = app('current_organization_id');

            // Per-channel revenue + booking count + avg value.
            // booking_mirror has no brand_id column (known gap per the
            // 2026-06-11 brand audit finding #8). For multi-brand orgs,
            // booking source numbers stay org-wide until that migration
            // ships. Skipping brand filter here is intentional.
            //
            // Column names: booking_mirror uses `price_total` (NOT
            // total_amount) and `arrival_date` (NOT check_in). The
            // 2026-06-13 Nightwatch error 'column "total_amount" does
            // not exist' surfaced when this endpoint first hit prod.
            $rowsQ = DB::table('booking_mirror')
                ->where('organization_id', $orgId)
                ->where('arrival_date', '>=', $from);
            $rows = $rowsQ
                ->select(
                    DB::raw("COALESCE(channel_name, 'Unknown') as channel"),
                    DB::raw('COUNT(*) as bookings'),
                    DB::raw('SUM(price_total) as revenue'),
                    DB::raw('AVG(price_total) as avg_value'),
                    DB::raw("SUM(CASE WHEN payment_status = 'cancelled' OR payment_status = 'refunded' THEN 1 ELSE 0 END) as cancellations")
                )
                ->groupBy('channel_name')
                ->orderByDesc('revenue')
                ->get()
                ->toArray();

            // Compute per-channel cancel rate.
            $channelRows = [];
            foreach ($rows as $r) {
                $cancelRate = $r->bookings > 0
                    ? round($r->cancellations * 100 / $r->bookings, 2)
                    : 0.0;
                $channelRows[] = [
                    'channel'           => $r->channel,
                    'bookings'          => (int) $r->bookings,
                    'revenue'           => round((float) $r->revenue, 2),
                    'avg_value'         => round((float) $r->avg_value, 2),
                    'cancellations'     => (int) $r->cancellations,
                    'cancellation_rate' => $cancelRate,
                ];
            }

            // Top-performing apartments per channel (top 5 by revenue).
            // Same brand_id gap — see comment above on $rowsQ.
            $topUnitsQ = DB::table('booking_mirror')
                ->where('organization_id', $orgId);
            $topUnits = $topUnitsQ
                ->where('arrival_date', '>=', $from)
                ->whereNotNull('apartment_name')
                ->select(
                    'apartment_name',
                    DB::raw("COALESCE(channel_name, 'Unknown') as channel"),
                    DB::raw('COUNT(*) as bookings'),
                    DB::raw('SUM(price_total) as revenue')
                )
                ->groupBy('apartment_name', 'channel_name')
                ->orderByDesc('revenue')
                ->limit(15)
                ->get()
                ->toArray();

            return [
                'by_channel'    => $channelRows,
                'top_units'     => $topUnits,
                'period_days'   => $days,
            ];
        });
    }
}
