<?php

namespace Tests\Feature\TimeWorkspace;

use App\Models\User;
use App\Services\Time\Buddies;
use App\Services\Time\Levels;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\SetsUpTimeWorkspace;
use Tests\TestCase;

/**
 * Levels (2026-11-28, the second release): a person's level comes from every task they ever finished in the planner —
 * read from the tasks each time, for this organisation only, a day counting at most fifteen — and never from anything
 * stored.
 *
 * Today is Friday 6 November 2026, 12:00 in Riga.
 */
class LevelsTest extends TestCase
{
    use DatabaseTransactions, SetsUpTimeWorkspace;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpTimeWorkspace();
        config(['admin_access.mode' => 'enforce']);
        $this->travelTo(CarbonImmutable::parse('2026-11-06 10:00:00', 'UTC'));
    }

    private function seenBy(User $user): array
    {
        return $this->actingAs($user, 'sanctum')->getJson($this->timeApi('recognition'))->assertOk()->json();
    }

    /** `$count` tasks of `$user` finished on `$day`. */
    private function finished(User $user, string $day, int $count = 1): void
    {
        for ($i = 0; $i < $count; $i++) {
            $this->doneTask(['assigned_to_user_id' => $user->id, 'task_date' => $day], 30);
        }
    }

    public function test_a_level_is_the_floor_reached_with_its_title_and_the_way_to_the_next(): void
    {
        $this->assertSame(['level' => 1, 'xp' => 0, 'floor' => 0, 'next' => 5, 'pct' => 0, 'title' => 'rookie'], Levels::of(0));
        $this->assertSame(['level' => 1, 'xp' => 4, 'floor' => 0, 'next' => 5, 'pct' => 80, 'title' => 'rookie'], Levels::of(4));
        $this->assertSame(['level' => 2, 'xp' => 5, 'floor' => 5, 'next' => 15, 'pct' => 0, 'title' => 'rookie'], Levels::of(5));
        $this->assertSame(['level' => 2, 'xp' => 10, 'floor' => 5, 'next' => 15, 'pct' => 50, 'title' => 'rookie'], Levels::of(10));
        foreach ([15 => [3, 'regular'], 50 => [5, 'pro'], 170 => [8, 'expert'], 470 => [12, 'master'], 950 => [16, 'legend']] as $xp => [$level, $title]) {
            $this->assertSame([$level, $title], [Levels::of($xp)['level'], Levels::of($xp)['title']], "at $xp");
            $this->assertSame($level - 1, Levels::of($xp - 1)['level'], "one short of $xp");
        }
        // The last level has no next one and is full, however much more is done.
        $this->assertSame(['level' => 20, 'xp' => 1750, 'floor' => 1750, 'next' => null, 'pct' => 100, 'title' => 'legend'], Levels::of(1750));
        $this->assertSame([20, 100], [Levels::of(99999)['level'], Levels::of(99999)['pct']]);
        $this->assertSame([1, 0], [Levels::of(-3)['level'], Levels::of(-3)['xp']]);

        // Each level starts higher than the one before, and every title and outfit names a level there is.
        $floors = Levels::FLOORS;
        $sorted = $floors;
        sort($sorted);
        $this->assertSame($sorted, $floors);
        $this->assertSame(count($floors), count(array_unique($floors)));
        foreach ([...array_keys(Levels::TITLES), ...array_values(Buddies::GEAR)] as $level) {
            $this->assertArrayHasKey($level - 1, $floors);
        }
        $this->assertSame(1, array_key_first(Levels::TITLES), 'level 1 has a title');
        $this->assertGreaterThan(1, min(Buddies::GEAR), 'nobody starts with an outfit: the first is earned');
    }

    public function test_every_task_a_person_ever_finished_counts_by_account_or_by_name_and_only_this_organisations(): void
    {
        // Three by her account a year ago, two by her name (however it was typed) this week; one still open.
        $this->finished($this->anna, '2025-10-14', 3);
        $this->doneTask(['employee_name' => 'anna berzina', 'task_date' => '2026-11-03'], 30);
        $this->doneTask(['employee_name' => ' Anna Berzina ', 'task_date' => '2026-11-04'], 30);
        $this->task(['assigned_to_user_id' => $this->anna->id, 'task_date' => '2026-11-05']);
        // Done by its status alone, as the full admin's planner writes some.
        $this->task(['assigned_to_user_id' => $this->boris->id, 'task_date' => '2026-11-03', 'status' => 'done']);
        // Nobody's: a name without an account, and another organisation's task that names her account.
        $this->doneTask(['employee_name' => 'Outside Cleaner', 'task_date' => '2026-11-03'], 30);
        $other = DB::table('organizations')->insertGetId(['name' => 'Other', 'slug' => 'o-' . uniqid(), 'created_at' => now(), 'updated_at' => now()]);
        for ($i = 0; $i < 40; $i++) {
            DB::table('planner_tasks')->insert(['organization_id' => $other, 'title' => 'Not ours', 'task_date' => '2026-10-0' . ($i % 9 + 1), 'assigned_to_user_id' => $this->anna->id,
                'status' => 'done', 'completed' => true, 'priority' => 'Normal', 'created_at' => now(), 'updated_at' => now()]);
        }

        $seen = $this->seenBy($this->anna);

        $this->assertSame(['level' => 2, 'xp' => 5, 'floor' => 5, 'next' => 15, 'pct' => 0, 'title' => 'rookie'], $seen['me']['level']);
        $this->setting('planner_recognition', 'ranking');
        $rows = collect($this->seenBy($this->manager)['ranking'])->keyBy('person');
        $this->assertSame([2, 1], [$rows['u' . $this->anna->id]['level'], $rows['u' . $this->boris->id]['level']]);
        $this->assertSame(1, $this->seenBy($this->boris)['me']['level']['xp']);
        // Someone who never finished anything starts at level 1.
        $this->assertSame(['level' => 1, 'xp' => 0, 'floor' => 0, 'next' => 5, 'pct' => 0, 'title' => 'rookie'], $this->seenBy($this->staffMember)['me']['level']);
    }

    public function test_a_task_set_back_takes_its_experience_with_it_and_nothing_is_stored(): void
    {
        $this->finished($this->anna, '2026-10-20', 4);
        $last = $this->doneTask(['assigned_to_user_id' => $this->anna->id, 'task_date' => '2026-11-06'], 30);
        $this->assertSame([2, 5], [$this->seenBy($this->anna)['me']['level']['level'], $this->seenBy($this->anna)['me']['level']['xp']]);

        DB::table('planner_tasks')->where('id', $last)->update(['completed' => false, 'status' => 'todo', 'completed_at' => null]);

        $this->assertSame(['level' => 1, 'xp' => 4, 'floor' => 0, 'next' => 5, 'pct' => 80, 'title' => 'rookie'], $this->seenBy($this->anna)['me']['level']);
        // A person's profile holds no level, points or badges: only what they chose.
        $this->assertNull(DB::table('staff')->where('user_id', $this->anna->id)->value('planner_profile'));
    }

    public function test_at_most_fifteen_tasks_of_one_day_count(): void
    {
        // Twenty on one day count fifteen; two on another count two; three without a day count by the day they were finished.
        $this->finished($this->anna, '2026-10-20', 20);
        $this->finished($this->anna, '2026-10-21', 2);
        for ($i = 0; $i < 3; $i++) {
            $this->task(['assigned_to_user_id' => $this->anna->id, 'task_date' => null, 'completed' => true, 'status' => 'done',
                'completed_at' => CarbonImmutable::parse('2026-10-22 09:00:00', 'UTC')]);
        }

        $this->assertSame(Levels::DAY_CAP + 2 + 3, $this->seenBy($this->anna)['me']['level']['xp']);
        $this->assertSame(15, Levels::DAY_CAP);
    }
}
