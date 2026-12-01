<?php

namespace App\Services\Time;

use App\Models\PlannerTask;
use Illuminate\Support\Facades\DB;

/**
 * Levels (HexaTech Time Planner, 2026-11-28, the owner: "develop even more this"): the long road beside the week's
 * race. A person's level comes from every task they ever finished in the planner — their experience — so it only
 * grows with work done, and a new colleague starts at level 1 whenever they join.
 *
 * Like the points, a level is read from the tasks each time and nothing is stored: a task set back to not done takes
 * its experience with it. One grouped count answers the whole team. As with the points, at most DAY_CAP tasks of one
 * day count, so a day of made-up small tasks buys no level.
 *
 * FLOORS[n - 1] is the experience level n starts at. TITLES names a level by the level its title starts at; the
 * workspace words each code. What a level unlocks for a person's character is Buddies::GEAR.
 */
final class Levels
{
    /** The finished tasks each level starts at: level 1 at none, each step a little longer than the last. */
    public const FLOORS = [0, 5, 15, 30, 50, 80, 120, 170, 230, 300, 380, 470, 570, 680, 800, 950, 1100, 1300, 1500, 1750];

    /** A level's title, by the level it starts at. */
    public const TITLES = [1 => 'rookie', 3 => 'regular', 5 => 'pro', 8 => 'expert', 12 => 'master', 16 => 'legend'];

    /** How many finished tasks of one day count (the points' own cap). */
    public const DAY_CAP = Recognition::DAY_TASK_CAP;

    /**
     * The level a number of finished tasks makes, and the way to the next one.
     *
     * @return array{level: int, xp: int, floor: int, next: ?int, pct: int, title: string}
     */
    public static function of(int $xp): array
    {
        $xp = max(0, $xp);
        $level = 1;
        foreach (self::FLOORS as $i => $floor) {
            if ($xp >= $floor) {
                $level = $i + 1;
            }
        }
        $floor = self::FLOORS[$level - 1];
        $next = self::FLOORS[$level] ?? null;
        $title = 'rookie';
        foreach (self::TITLES as $from => $code) {
            if ($level >= $from) {
                $title = $code;
            }
        }

        return [
            'level' => $level,
            'xp'    => $xp,
            'floor' => $floor,
            'next'  => $next,
            // How far between this level's floor and the next (full at the last level).
            'pct'   => $next === null ? 100 : (int) floor(($xp - $floor) * 100 / max(1, $next - $floor)),
            'title' => $title,
        ];
    }

    /**
     * The finished tasks of this organisation, counted by whose they are: the account a task names, or — naming none —
     * the person of that name (as Team::ownerKey reads a task). Each day (the task's own, or the day it was finished
     * for one that has none) counts at most DAY_CAP. People without a finished task are left out.
     *
     * @param  array<string, array<string, mixed>>  $people  the people with an account, by key (`u<id>`)
     * @return array<string, int>
     */
    public function counts(array $people): array
    {
        $byName = [];
        foreach ($people as $key => $person) {
            $byName[mb_strtolower(trim((string) $person['name']))] ??= $key;
        }

        // One row a person and day, then the days added up, each at most DAY_CAP: the database does the counting.
        $day = 'coalesce(task_date, date(completed_at))';
        // A level is the person's, whatever brand the page is showing: every task they ever finished.
        $perDay = PlannerTask::query()->withoutGlobalScope(\App\Scopes\BrandScope::class)
            ->where(fn ($q) => $q->where('completed', true)->orWhere('status', 'done'))
            ->selectRaw('assigned_to_user_id, employee_name, count(*) as finished')
            ->groupByRaw('assigned_to_user_id, employee_name, ' . $day);
        $rows = DB::query()->fromSub($perDay, 'days')
            ->selectRaw(sprintf('assigned_to_user_id, employee_name, sum(case when finished > %1$d then %1$d else finished end) as finished', self::DAY_CAP))
            ->groupBy('assigned_to_user_id', 'employee_name')
            ->get();

        $out = [];
        foreach ($rows as $row) {
            $key = $row->assigned_to_user_id
                ? 'u' . (int) $row->assigned_to_user_id
                : ($byName[mb_strtolower(trim((string) $row->employee_name))] ?? null);
            if ($key !== null && isset($people[$key])) {
                $out[$key] = ($out[$key] ?? 0) + (int) $row->finished;
            }
        }

        return $out;
    }
}
