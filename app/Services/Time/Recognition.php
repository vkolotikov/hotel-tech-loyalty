<?php

namespace App\Services\Time;

use App\Models\CrmSetting;
use App\Models\PlannerTask;
use App\Models\User;
use App\Services\Appointments\VenueClock;
use Carbon\CarbonImmutable;

/**
 * Recognition (HexaTech Time Planner, 2026-11-28, the owner: "animated stimulus to employees, like badges … when they
 * finish important tasks, finish day minimum tasks, do more than others, fill calendar … a week rating system … so they
 * are interested to fill and do tasks"): points, a daily goal, a streak, badges and the week's ranking.
 *
 * Everything here is read from the planner's own tasks each time it is asked and nothing is stored: a task un-done takes
 * its points back, a day re-planned is judged as it now stands, and there is no award anybody can keep for work that is
 * no longer there. Only good things are counted — nobody's late or unfinished work is shown to anyone.
 *
 * - **Points for a finished task** (POINTS), credited on the venue day it was finished: a base, one per planned quarter
 *   of an hour (capped), more when it was high priority, finished on or before its day, or timed with Start and Finish.
 *   At most DAY_TASK_CAP tasks a day earn points (the best ones), so a day of made-up small tasks buys little.
 * - **Points for a day** (its own tasks, `task_date`): the daily goal (`planner_daily_goal` finished — or everything
 *   finished on a well-filled day, for work that comes in few long tasks), a clean sweep (everything planned finished,
 *   on a day that had at least the goal's number of tasks or was well filled) and a filled calendar (at least
 *   PLANNED_SHARE per cent of the person's working time planned; WorkWindow::capacityFor, the day board's own rule).
 * - **The streak**: days in a row with the daily goal met; a day without tasks is skipped, and today does not break it
 *   until it is over.
 * - **Badges** (BADGES: code → what it takes) for the week's work, the streak, last week's places, and — the one that
 *   is not read from the tasks — the thank-yous colleagues said (Thanks).
 * - **A goal of one's own**: a manager may give a person their own daily goal (`planner_profile.daily_goal`); the
 *   organisation's holds for everyone else.
 * - **The week's ranking** (Monday to Sunday, the venue's days) of everyone with an account who has work that week, by
 *   points, then finished tasks, then name; equal points share a place.
 *
 * Who sees the ranking is the organisation's choice (`planner_recognition`, a manager's, written only by
 * `PUT admin/time/settings/…`): `ranking` (everyone sees the week's whole table), `podium` (the top three and one's
 * own place), `own` (only one's own points and badges) or `off` (none of it). A manager sees the whole table in every
 * mode but `off`. Where nobody chose, it is `podium`: the best are celebrated and everyone knows their own place, but
 * nobody's last place is put before the whole team until a manager decides it should be.
 *
 * Beside the week's race (the second release of 2026-11-28, "develop even more this"):
 * - **Levels** (Levels): each person's level from every task they ever finished, and what their character wears at it
 *   (Buddies::GEAR).
 * - **The team's week**: everyone's points together against last week's total — the one goal the whole team shares,
 *   shown to everyone in every choice but `off`, because a sum names nobody.
 * - **Who moved up** since yesterday (never who moved down).
 * - **Last week's winners**, and on request (`history()`) the month's ranking and the past weeks' podiums, each as far
 *   as the organisation's choice lets a person see places.
 */
final class Recognition
{
    public const KEY = 'planner_recognition';

    public const GOAL_KEY = 'planner_daily_goal';

    public const RANKING = 'ranking';

    public const PODIUM = 'podium';

    public const OWN = 'own';

    public const OFF = 'off';

    public const MODES = [self::RANKING, self::PODIUM, self::OWN, self::OFF];

    public const GOAL_DEFAULT = 3;

    public const GOAL_MAX = 20;

    /** What earns points. The workspace shows these as they are; it never has numbers of its own. */
    public const POINTS = [
        'task'         => 5,
        'quarter_hour' => 1,
        'time_cap'     => 12,
        'important'    => 8,
        'on_time'      => 3,
        'clocked'      => 2,
        'daily_goal'   => 20,
        'clean_sweep'  => 25,
        'day_planned'  => 10,
    ];

    /** How many finished tasks of one day earn points (the best ones). */
    public const DAY_TASK_CAP = 15;

    /** The share of a person's working time that makes a day "well filled", in per cent. */
    public const PLANNED_SHARE = 60;

    /** How far back the streak (and last week) is read, in days. */
    public const LOOK_BACK = 35;

    /** The share of the week's finished tasks that must be on time for the on-time badge, in per cent. */
    public const ON_TIME_SHARE = 90;

    /** Each badge and what it takes (a count of the thing its code names). */
    public const BADGES = [
        'priority_hero' => 3,
        'goal_getter'   => 3,
        'clean_sweep'   => 1,
        'well_planned'  => 3,
        'on_time'       => 5,
        'timekeeper'    => 5,
        'streak_3'      => 3,
        'streak_7'      => 7,
        'podium'        => 1,
        'champion'      => 1,
        // Thank-yous received from colleagues in the week (Thanks): the one badge that is not read from the tasks.
        'team_player'   => 3,
    ];

    /** @var array<string, array<string, array{planned: int, done: int, minutes: int}>> person → day → the day's own tasks */
    private array $days = [];

    /** @var array<string, array<string, list<array{points: int, important: bool, on_time: bool, clocked: bool}>>> person → day finished → tasks */
    private array $earned = [];

    /** @var array<string, array<string, mixed>> the people with an account, by key */
    private array $people = [];

    /** @var array{start: int, end: int} */
    private array $orgWindow = ['start' => 0, 'end' => 0];

    private int $standard = 480;

    private int $goal = self::GOAL_DEFAULT;

    private string $today = '';

    /** @var array<string, int> every finished task ever, by person (Levels) */
    private array $xp = [];

    /** Whether the organisation shows characters (Buddies). */
    private bool $buddies = true;

    /** @var array<string, int> thank-yous received this week, by person (Thanks) */
    private array $thanked = [];

    /** How many past weeks `history()` answers. */
    public const HISTORY_WEEKS = 8;

    /**
     * How many people must have earned something before their points together are told to someone who is told no
     * places: with fewer, a sum would give one colleague's points away.
     */
    public const TEAM_MIN = 3;

    /** The most tasks one answer reads (the newest): the week's view, and the longer one. */
    private const READ_LIMIT = 20000;

    private const HISTORY_READ_LIMIT = 60000;

    public function __construct(private readonly Team $team, private readonly PlannerCatalogue $catalogue, private readonly Levels $levels)
    {
    }

    /** Where no manager chose: the top three and one's own place. */
    public const DEFAULT_MODE = self::PODIUM;

    /** The organisation's choice (the current tenant's row); anything unreadable is the default. */
    public static function mode(): string
    {
        return self::readMode(CrmSetting::query()->where('key', self::KEY)->value('value'));
    }

    public static function readMode(mixed $value): string
    {
        if (is_string($value)) {
            $decoded = json_decode($value, true);
            $value = is_string($decoded) ? $decoded : $value;
        }

        return in_array($value, self::MODES, true) ? $value : self::DEFAULT_MODE;
    }

    /** How many of a day's tasks make the daily goal: 1 to GOAL_MAX, else the default. */
    public static function goal(): int
    {
        return self::readGoal(CrmSetting::query()->where('key', self::GOAL_KEY)->value('value'));
    }

    /**
     * The organisation's choices in one read (the bootstrap asks every minute): who sees the ranking, the daily goal,
     * and whether characters are shown (Buddies).
     *
     * @return array{mode: string, goal: int, buddies: bool}
     */
    public static function settings(): array
    {
        $rows = CrmSetting::query()->whereIn('key', [self::KEY, self::GOAL_KEY, Buddies::KEY])->pluck('value', 'key');

        return [
            'mode'    => self::readMode($rows[self::KEY] ?? null),
            'goal'    => self::readGoal($rows[self::GOAL_KEY] ?? null),
            'buddies' => Buddies::readEnabled($rows[Buddies::KEY] ?? null),
        ];
    }

    public static function readGoal(mixed $value): int
    {
        if (is_string($value)) {
            $decoded = json_decode($value, true);
            $value = is_numeric($decoded) ? $decoded : $value;
        }
        $n = is_numeric($value) ? (int) $value : 0;

        return $n >= 1 && $n <= self::GOAL_MAX ? $n : self::GOAL_DEFAULT;
    }

    /**
     * What this person sees: their own day, week, streak, badges and level, the week's ranking as far as the
     * organisation's choice lets them see it, and the team's week.
     *
     * @return array<string, mixed>
     */
    public function for(int $orgId, User $user): array
    {
        $settings = self::settings();
        $mode = $settings['mode'];
        $manager = TimeAccess::isManager($user);
        if ($mode === self::OFF) {
            return ['mode' => $mode, 'manager' => $manager];
        }

        $day = $this->begin($orgId, $settings);
        $monday = $day->startOfWeek(CarbonImmutable::MONDAY);
        $weekFrom = $monday->toDateString();
        $weekTo = $monday->addDays(6)->toDateString();
        $this->read($day->subDays(self::LOOK_BACK)->toDateString(), VenueClock::zone($orgId));
        $this->xp = $this->levels->counts($this->people);
        $this->thanked = Thanks::receivedBetween($weekFrom, $this->today);

        $ranking = $this->ranking($weekFrom, $this->today);
        $last = $this->ranking($monday->subDays(7)->toDateString(), $monday->subDay()->toDateString());
        $key = 'u' . $user->id;
        $mine = collect($ranking)->firstWhere('person', $key);
        $mineLast = collect($last)->firstWhere('person', $key);
        // A staff member in `own` mode is told no place: neither theirs nor anyone's.
        $placed = $manager || $mode !== self::OWN;
        // Last week's place counts only for someone who earned something that week.
        $lastRanks = [];
        foreach ($last as $r) {
            if ($r['points'] > 0) {
                $lastRanks[$r['person']] = $r['rank'];
            }
        }
        $lastRank = $lastRanks[$key] ?? null;
        // Where everyone stood when yesterday ended, to say who moved up today (nothing on a Monday).
        $before = [];
        if ($this->today > $weekFrom) {
            foreach ($this->ranking($weekFrom, $day->subDay()->toDateString()) as $r) {
                if ($r['points'] > 0) {
                    $before[$r['person']] = $r['rank'];
                }
            }
        }

        $me = null;
        if (isset($this->people[$key])) {
            $week = $this->score($key, $weekFrom, $this->today);
            $state = $this->dayState($key, $this->today);
            $streak = $this->streak($key);
            $looks = $this->looks($key);
            $me = [
                'person' => $key,
                'name'   => $this->people[$key]['name'],
                // The character shown with this person, and what they chose themselves (a kind, `none`, or nothing yet).
                'buddy'        => $looks['buddy'],
                'buddy_choice' => Buddies::choice($this->people[$key]['profile']['buddy'] ?? null),
                // What it wears at the person's level, and their own choice of it.
                'gear'         => $looks['gear'],
                'gear_choice'  => Buddies::gearChoice($this->people[$key]['profile']['gear'] ?? null),
                // The level every finished task ever made (Levels), and the way to the next.
                'level'        => Levels::of($this->xp[$key] ?? 0),
                'today'  => [
                    'planned'        => $state['planned'],
                    'done'           => $state['done'],
                    // The person's own goal where a manager set one for them, else the organisation's.
                    'goal'           => $this->goalOf($key),
                    'goal_met'       => $state['goal_met'],
                    'sweep'          => $state['sweep'],
                    'day_planned'    => $state['day_planned'],
                    'planned_pct'    => $state['planned_pct'],
                    'important_done' => count(array_filter($this->earned[$key][$this->today] ?? [], fn ($t) => $t['important'])),
                    'points'         => $state['points'],
                ],
                'week'   => [
                    'points'       => $week['points'],
                    'done'         => $week['done'],
                    'important'    => $week['important'],
                    'on_time_pct'  => $week['done'] > 0 ? (int) round($week['on_time'] / $week['done'] * 100) : null,
                    'clocked'      => $week['clocked'],
                    'days_goal'    => $week['days_goal'],
                    'days_sweep'   => $week['days_sweep'],
                    'days_planned' => $week['days_planned'],
                    'rank'         => $placed ? ($mine['rank'] ?? null) : null,
                    'of'           => $placed ? count($ranking) : null,
                ],
                'streak' => $streak,
                'badges' => $this->badges($week, $streak, $placed ? $lastRank : null, $placed, $this->thanked[$key] ?? 0),
                // The best day of the weeks read (before today), to beat: nothing kept, the tasks say it.
                'best_day' => $this->bestDay($key, $day),
                // Thank-yous received from colleagues this week (Thanks); they are worth no points.
                'thanks' => $this->thanked[$key] ?? 0,
                'last_week' => $mineLast ? [
                    'points'  => $mineLast['points'],
                    'rank'    => $placed ? $mineLast['rank'] : null,
                    'of'      => $placed ? count($last) : null,
                ] : null,
                'days'   => array_map(function (int $i) use ($monday, $key) {
                    $date = $monday->addDays($i)->toDateString();
                    $future = $date > $this->today;
                    $s = $future ? null : $this->dayState($key, $date);

                    return [
                        'date'        => $date,
                        'future'      => $future,
                        'points'      => $s['points'] ?? 0,
                        'planned'     => $s['planned'] ?? 0,
                        'done'        => $s['done'] ?? 0,
                        'goal_met'    => $s['goal_met'] ?? false,
                        'sweep'       => $s['sweep'] ?? false,
                        'day_planned' => $s['day_planned'] ?? false,
                    ];
                }, range(0, 6)),
            ];
        }

        $shown = $this->visible($ranking, $mode, $manager, $key);

        return [
            'mode'    => $mode,
            'manager' => $manager,
            'buddies' => $this->buddies,
            'today'   => $this->today,
            'week'    => ['from' => $weekFrom, 'to' => $weekTo],
            'rules'   => [
                'points'        => self::POINTS,
                'daily_goal'    => $this->goal,
                'planned_share' => self::PLANNED_SHARE,
                'day_task_cap'  => self::DAY_TASK_CAP,
                'on_time_share' => self::ON_TIME_SHARE,
                // What a character may wear, and the level that unlocks each (Buddies).
                'gear'          => Buddies::GEAR,
            ],
            'me'      => $me,
            'ranking' => array_map(function (array $r) use ($placed, $lastRanks, $key, $before) {
                $streak = $this->streak($r['person']);

                return $this->row($r, $placed, $key) + [
                    'streak' => $streak,
                    // The same badges the person's own page counts (last week's places only where places are told).
                    'badges' => count(array_filter(
                        $this->badges($r['score'], $streak, $placed ? ($lastRanks[$r['person']] ?? null) : null, $placed, $this->thanked[$r['person']] ?? 0),
                        fn ($b) => $b['earned'],
                    )),
                    // Places gained since yesterday ended; never places lost.
                    'moved'  => $placed && isset($before[$r['person']]) ? max(0, $before[$r['person']] - $r['rank']) : 0,
                ];
            }, $shown),
            'hidden'  => count($ranking) - count($shown),
            // Everyone's points together against last week's whole: a sum names nobody, so everyone sees it.
            'team'    => ['points' => $this->together($ranking, $placed), 'last_week' => $this->together($last, $placed)],
            // Last week's first three, where places are told: the recap of a new week.
            'last_week_winners' => $placed
                ? array_map(fn (array $r) => $this->row($r, true, $key), array_slice(array_values(array_filter($last, fn ($r) => $r['points'] > 0 && $r['rank'] <= 3)), 0, 3))
                : [],
        ];
    }

    /**
     * The longer view, asked only when a person opens it: this month's ranking and the podiums of the past weeks, each
     * as far as the organisation's choice lets them see places. A week nobody earned anything in is left out.
     *
     * @return array<string, mixed>
     */
    public function history(int $orgId, User $user): array
    {
        $settings = self::settings();
        $mode = $settings['mode'];
        $manager = TimeAccess::isManager($user);
        if ($mode === self::OFF) {
            return ['mode' => $mode, 'manager' => $manager];
        }

        $day = $this->begin($orgId, $settings);
        $monday = $day->startOfWeek(CarbonImmutable::MONDAY);
        $monthFrom = $day->startOfMonth()->toDateString();
        $oldest = $monday->subDays(7 * self::HISTORY_WEEKS)->toDateString();
        $this->read(min($oldest, $monthFrom), VenueClock::zone($orgId), self::HISTORY_READ_LIMIT);
        $this->xp = $this->levels->counts($this->people);
        $key = 'u' . $user->id;
        $placed = $manager || $mode !== self::OWN;

        $weeks = [];
        for ($i = 1; $i <= self::HISTORY_WEEKS; $i++) {
            $from = $monday->subDays(7 * $i);
            $earned = array_values(array_filter($this->ranking($from->toDateString(), $from->addDays(6)->toDateString()), fn ($r) => $r['points'] > 0));
            if ($earned === []) {
                continue;
            }
            $mine = collect($earned)->firstWhere('person', $key);
            $weeks[] = [
                'from'   => $from->toDateString(),
                'to'     => $from->addDays(6)->toDateString(),
                'me'     => $mine ? ['points' => $mine['points'], 'rank' => $placed ? $mine['rank'] : null, 'of' => $placed ? count($earned) : null] : null,
                'podium' => $placed ? array_map(fn (array $r) => $this->row($r, true, $key), array_slice(array_values(array_filter($earned, fn ($r) => $r['rank'] <= 3)), 0, 3)) : [],
                'team'   => $this->together($earned, $placed),
            ];
        }

        $month = $this->ranking($monthFrom, $this->today);
        $mine = collect($month)->firstWhere('person', $key);
        $shown = $this->visible($month, $mode, $manager, $key);

        return [
            'mode'    => $mode,
            'manager' => $manager,
            'buddies' => $this->buddies,
            'today'   => $this->today,
            'month'   => [
                'from'    => $monthFrom,
                'to'      => $day->endOfMonth()->toDateString(),
                'me'      => $mine ? ['points' => $mine['points'], 'rank' => $placed ? $mine['rank'] : null, 'of' => $placed ? count($month) : null] : null,
                'ranking' => array_map(fn (array $r) => $this->row($r, $placed, $key), $shown),
                'hidden'  => count($month) - count($shown),
                'team'    => $this->together($month, $placed),
            ],
            'weeks'   => $weeks,
        ];
    }

    /** The level every task a person ever finished makes (for a writer that must know what is unlocked). */
    public function levelOf(User $user): int
    {
        $people = [];
        foreach ($this->team->people() as $p) {
            if ($p['has_account']) {
                $people[$p['key']] = $p;
            }
        }

        return Levels::of($this->levels->counts($people)['u' . $user->id] ?? 0)['level'];
    }

    /**
     * The day's facts every answer starts from: the venue's today, the goal, whether characters are shown, the hours.
     *
     * @param  array{mode: string, goal: int, buddies: bool}  $settings
     */
    private function begin(int $orgId, array $settings): CarbonImmutable
    {
        $this->today = VenueClock::today($orgId);
        $this->goal = $settings['goal'];
        $this->buddies = $settings['buddies'];
        $this->orgWindow = WorkWindow::resolve();
        $this->standard = $this->catalogue->minutesPerDay();

        return CarbonImmutable::createFromFormat('!Y-m-d', $this->today, 'UTC');
    }

    /**
     * The rows of a ranking a person may see: all of them for a manager or where everyone sees the ranking, the first
     * three and their own where the podium is shown, only their own otherwise.
     *
     * @param  list<array<string, mixed>>  $ranking
     * @return list<array<string, mixed>>
     */
    private function visible(array $ranking, string $mode, bool $manager, string $key): array
    {
        return match (true) {
            $manager, $mode === self::RANKING => $ranking,
            $mode === self::PODIUM             => array_values(array_filter($ranking, fn ($r) => $r['rank'] <= 3 || $r['person'] === $key)),
            default                            => array_values(array_filter($ranking, fn ($r) => $r['person'] === $key)),
        };
    }

    /** How many finished tasks make a person's daily goal: their own where a manager set one, else the organisation's. */
    private function goalOf(string $key): int
    {
        return PlannerProfiles::goal($this->people[$key]['profile']['daily_goal'] ?? null) ?? $this->goal;
    }

    /**
     * A person's best day before today among the days read, or none.
     *
     * @return array{date: string, points: int}|null
     */
    private function bestDay(string $key, CarbonImmutable $today): ?array
    {
        $best = null;
        for ($i = 1; $i <= self::LOOK_BACK; $i++) {
            $date = $today->subDays($i)->toDateString();
            if (!isset($this->days[$key][$date]) && !isset($this->earned[$key][$date])) {
                continue;
            }
            $points = $this->dayState($key, $date)['points'];
            if ($points > 0 && ($best === null || $points > $best['points'])) {
                $best = ['date' => $date, 'points' => $points];
            }
        }

        return $best;
    }

    /**
     * Everyone's points together; null for someone who is told no places while fewer than TEAM_MIN people earned
     * anything (a sum of two would tell the other's points).
     *
     * @param  list<array<string, mixed>>  $rows
     */
    private function together(array $rows, bool $placed): ?int
    {
        $earners = count(array_filter($rows, fn ($r) => $r['points'] > 0));

        return $placed || $earners >= self::TEAM_MIN ? array_sum(array_column($rows, 'points')) : null;
    }

    /**
     * A person as everyone is shown them: their character (where the organisation shows any), their level, and what
     * the character wears at it.
     *
     * @return array{buddy: ?string, level: int, gear: ?string}
     */
    private function looks(string $key): array
    {
        $level = Levels::of($this->xp[$key] ?? 0)['level'];
        $person = $this->people[$key] ?? null;

        return [
            'buddy' => $this->buddies && $person ? Buddies::shown($person) : null,
            'level' => $level,
            'gear'  => $this->buddies && $person ? Buddies::worn($person, $level) : null,
        ];
    }

    /**
     * A row of a ranking as it is answered; `rank` is null for someone who is told no place.
     *
     * @param  array<string, mixed>  $r
     * @return array<string, mixed>
     */
    private function row(array $r, bool $placed, string $key): array
    {
        return [
            'person'  => $r['person'],
            'name'    => $r['name'],
            'manager' => $r['manager'],
            'points'  => $r['points'],
            'done'    => $r['done'],
            'rank'    => $placed ? $r['rank'] : null,
            'me'      => $r['person'] === $key,
        ] + $this->looks($r['person']);
    }

    /** Reads the tasks of the window once: each account's days (their own tasks) and what they finished, by day. */
    private function read(string $since, string $zone, int $limit = self::READ_LIMIT): void
    {
        $this->days = [];
        $this->earned = [];
        $this->people = [];
        foreach ($this->team->people() as $p) {
            if ($p['has_account']) {
                $this->people[$p['key']] = $p;
            }
        }
        $sinceUtc = CarbonImmutable::createFromFormat('!Y-m-d', $since, $zone)->utc();
        $today = $this->today;
        $tasks = PlannerTask::query()
            ->where(function ($q) use ($since, $today, $sinceUtc) {
                $q->where(fn ($d) => $d->whereDate('task_date', '>=', $since)->whereDate('task_date', '<=', $today))
                    ->orWhere('completed_at', '>=', $sinceUtc);
            })
            // The newest first, so a planner with more rows than the limit still counts this week whole.
            ->orderByDesc('id')
            ->limit($limit)
            ->select(['id', 'task_date', 'duration_minutes', 'start_time', 'end_time', 'actual_minutes', 'completed_at',
                'assigned_to_user_id', 'employee_name', 'completed', 'status', 'priority'])
            // One model at a time: the longer view reads weeks of a whole team's work.
            ->cursor();

        foreach ($tasks as $t) {
            $owner = $this->team->ownerKey($t);
            if ($owner === null || !isset($this->people[$owner])) {
                continue;
            }
            $date = TaskView::date($t);
            $done = TaskView::isDone($t);
            $minutes = TaskView::minutes($t);
            if ($date !== null && $date >= $since && $date <= $today) {
                $this->days[$owner][$date] ??= ['planned' => 0, 'done' => 0, 'minutes' => 0];
                $this->days[$owner][$date]['planned']++;
                $this->days[$owner][$date]['minutes'] += $minutes;
                if ($done) {
                    $this->days[$owner][$date]['done']++;
                }
            }
            if (!$done) {
                continue;
            }
            // Credited on the venue day it was finished (a row from before that was recorded: its own day).
            $finished = $t->completed_at ? $t->completed_at->copy()->setTimezone($zone)->toDateString() : $date;
            if ($finished === null || $finished < $since || $finished > $today) {
                continue;
            }
            $important = TaskView::priorityRank($t->priority) === 0;
            $onTime = $date !== null && $finished <= $date;
            $clocked = $t->actual_minutes !== null && (int) $t->actual_minutes > 0;
            $this->earned[$owner][$finished][] = [
                'points'    => self::POINTS['task']
                    + min(self::POINTS['time_cap'], (int) round($minutes / 15) * self::POINTS['quarter_hour'])
                    + ($important ? self::POINTS['important'] : 0)
                    + ($onTime ? self::POINTS['on_time'] : 0)
                    + ($clocked ? self::POINTS['clocked'] : 0),
                'important' => $important,
                'on_time'   => $onTime,
                'clocked'   => $clocked,
            ];
        }
    }

    /**
     * One day of one person: their own tasks, how full their calendar was, what the day earned.
     *
     * @return array{planned: int, done: int, planned_pct: ?int, day_planned: bool, goal_met: bool, sweep: bool, points: int}
     */
    private function dayState(string $key, string $date): array
    {
        $d = $this->days[$key][$date] ?? ['planned' => 0, 'done' => 0, 'minutes' => 0];
        $weekday = (int) CarbonImmutable::createFromFormat('!Y-m-d', $date, 'UTC')->isoWeekday();
        $capacity = WorkWindow::capacityFor($this->orgWindow, $this->people[$key], $weekday, $this->standard);
        $dayPlanned = $capacity > 0 && $d['minutes'] * 100 >= $capacity * self::PLANNED_SHARE;
        $everything = $d['planned'] >= 1 && $d['done'] === $d['planned'];
        // A day of few long tasks reaches the goal by finishing all of them, when the day was well filled.
        $goal = $this->goalOf($key);
        $goalMet = $d['done'] >= $goal || ($everything && $dayPlanned);
        $sweep = $everything && ($d['planned'] >= $goal || $dayPlanned);

        $tasks = array_column($this->earned[$key][$date] ?? [], 'points');
        rsort($tasks);
        $points = array_sum(array_slice($tasks, 0, self::DAY_TASK_CAP))
            + ($goalMet ? self::POINTS['daily_goal'] : 0)
            + ($sweep ? self::POINTS['clean_sweep'] : 0)
            + ($dayPlanned ? self::POINTS['day_planned'] : 0);

        return [
            'planned'     => $d['planned'],
            'done'        => $d['done'],
            'planned_pct' => $capacity > 0 ? (int) round($d['minutes'] / $capacity * 100) : null,
            'day_planned' => $dayPlanned,
            'goal_met'    => $goalMet,
            'sweep'       => $sweep,
            'points'      => $points,
        ];
    }

    /**
     * A person's days from `from` to `to` added up.
     *
     * @return array{points: int, done: int, important: int, on_time: int, clocked: int, days_goal: int, days_sweep: int, days_planned: int, planned: int}
     */
    private function score(string $key, string $from, string $to): array
    {
        $sum = ['points' => 0, 'done' => 0, 'important' => 0, 'on_time' => 0, 'clocked' => 0, 'days_goal' => 0, 'days_sweep' => 0, 'days_planned' => 0, 'planned' => 0];
        for ($day = CarbonImmutable::createFromFormat('!Y-m-d', $from, 'UTC'); $day->toDateString() <= $to; $day = $day->addDay()) {
            $date = $day->toDateString();
            $state = $this->dayState($key, $date);
            $finished = $this->earned[$key][$date] ?? [];
            $sum['points'] += $state['points'];
            $sum['planned'] += $state['planned'];
            $sum['done'] += count($finished);
            $sum['important'] += count(array_filter($finished, fn ($t) => $t['important']));
            $sum['on_time'] += count(array_filter($finished, fn ($t) => $t['on_time']));
            $sum['clocked'] += count(array_filter($finished, fn ($t) => $t['clocked']));
            $sum['days_goal'] += $state['goal_met'] ? 1 : 0;
            $sum['days_sweep'] += $state['sweep'] ? 1 : 0;
            $sum['days_planned'] += $state['day_planned'] ? 1 : 0;
        }

        return $sum;
    }

    /** Days in a row with the daily goal met: a day without tasks is skipped, and today counts only once it is met. */
    private function streak(string $key): int
    {
        $streak = 0;
        $day = CarbonImmutable::createFromFormat('!Y-m-d', $this->today, 'UTC');
        for ($i = 0; $i <= self::LOOK_BACK; $i++) {
            $date = $day->subDays($i)->toDateString();
            if (($this->days[$key][$date]['planned'] ?? 0) < 1) {
                continue;
            }
            if ($this->dayState($key, $date)['goal_met']) {
                $streak++;
            } elseif ($i > 0) {
                break;
            }
        }

        return $streak;
    }

    /**
     * Everyone with an account who has work in the days from `from` to `to`, best first; equal points share a place.
     *
     * @return list<array{person: string, name: string, manager: bool, points: int, done: int, rank: int, score: array<string, int>}>
     */
    private function ranking(string $from, string $to): array
    {
        $rows = [];
        foreach ($this->people as $key => $p) {
            $score = $this->score($key, $from, $to);
            if ($score['points'] > 0 || $score['planned'] > 0) {
                $rows[] = ['person' => $key, 'name' => $p['name'], 'manager' => $p['manager'], 'points' => $score['points'], 'done' => $score['done'], 'rank' => 0, 'score' => $score];
            }
        }
        usort($rows, fn ($a, $b) => [$b['points'], $b['done'], $a['name']] <=> [$a['points'], $a['done'], $b['name']]);
        $rank = 0;
        $before = null;
        foreach ($rows as $i => $row) {
            if ($row['points'] !== $before) {
                $rank++;
                $before = $row['points'];
            }
            $rows[$i]['rank'] = $rank;
        }

        return $rows;
    }

    /**
     * The badges and how far each has got. Last week's places are left out for someone who is told no place.
     *
     * @param  array<string, int>  $week
     * @return list<array{code: string, earned: bool, have: int, need: int}>
     */
    private function badges(array $week, int $streak, ?int $lastRank, bool $placed, int $thanked = 0): array
    {
        $badge = fn (string $code, int $have, ?bool $earned = null) => [
            'code'   => $code,
            'earned' => $earned ?? $have >= self::BADGES[$code],
            'have'   => min($have, self::BADGES[$code]),
            'need'   => self::BADGES[$code],
        ];
        $onTime = $week['done'] >= self::BADGES['on_time'] && $week['on_time'] * 100 >= $week['done'] * self::ON_TIME_SHARE;
        $out = [
            $badge('priority_hero', $week['important']),
            $badge('goal_getter', $week['days_goal']),
            $badge('clean_sweep', $week['days_sweep']),
            $badge('well_planned', $week['days_planned']),
            // Not earned until the share holds too: a count that reads "5 of 5" would say otherwise.
            $badge('on_time', $onTime ? $week['on_time'] : min($week['on_time'], self::BADGES['on_time'] - 1), $onTime),
            $badge('timekeeper', $week['clocked']),
            $badge('streak_3', $streak),
            $badge('streak_7', $streak),
        ];
        if ($placed) {
            $out[] = $badge('podium', $lastRank !== null && $lastRank <= 3 ? 1 : 0);
            $out[] = $badge('champion', $lastRank === 1 ? 1 : 0);
        }
        $out[] = $badge('team_player', $thanked);

        return $out;
    }
}
