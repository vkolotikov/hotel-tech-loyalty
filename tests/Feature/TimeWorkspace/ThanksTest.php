<?php

namespace Tests\Feature\TimeWorkspace;

use App\Models\User;
use App\Services\Time\Thanks;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\SetsUpTimeWorkspace;
use Tests\TestCase;

/**
 * Thanks (2026-11-29): one colleague says thank you to another — kept as said, worth no points, three a day at most
 * and one a day to the same colleague, taken back only on its day, this organisation's team only; three in a week earn
 * the Team player badge. Today is Friday 6 November 2026, 12:00 in Riga.
 */
class ThanksTest extends TestCase
{
    use DatabaseTransactions, SetsUpTimeWorkspace;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpTimeWorkspace();
        config(['admin_access.mode' => 'enforce']);
        $this->travelTo(CarbonImmutable::parse('2026-11-06 10:00:00', 'UTC'));
    }

    private function say(User $from, User|int $to, string $reason = 'help', ?string $note = null)
    {
        return $this->actingAs($from, 'sanctum')->postJson($this->timeApi('thanks'), ['to' => $to instanceof User ? $to->id : $to, 'reason' => $reason] + ($note === null ? [] : ['note' => $note]));
    }

    private function seenBy(User $user): array
    {
        return $this->actingAs($user, 'sanctum')->getJson($this->timeApi('thanks'))->assertOk()->json();
    }

    private function recognition(User $user): array
    {
        return $this->actingAs($user, 'sanctum')->getJson($this->timeApi('recognition'))->assertOk()->json();
    }

    public function test_a_colleague_says_thanks_and_the_other_sees_it_with_its_reason_and_note(): void
    {
        $empty = $this->seenBy($this->anna);
        $this->assertSame([true, '2026-11-06', Thanks::REASONS, 3, 3, [], []], [$empty['on'], $empty['today'], $empty['reasons'], $empty['limit'], $empty['left'], $empty['received'], $empty['given']]);
        $this->assertSame(['Boris Ozols', 'Maria Manager', 'Sam Staff'], array_column($empty['people'], 'name'), 'everyone on the team with an account but herself');

        $id = $this->say($this->anna, $this->boris, 'help', "  Covered my  rooms\nwhile I was at the dentist ")->assertCreated()->json('id');

        $row = DB::table('planner_thanks')->where('id', $id)->first();
        $this->assertSame([$this->org->id, $this->anna->id, $this->boris->id, 'help', 'Covered my rooms while I was at the dentist'], [(int) $row->organization_id, (int) $row->from_user_id, (int) $row->to_user_id, $row->reason, $row->note]);
        $this->assertStringStartsWith('2026-11-06', (string) $row->thanked_on);
        $got = $this->seenBy($this->boris)['received'];
        $this->assertCount(1, $got);
        $this->assertSame([$id, 'Anna Berzina', 'u' . $this->anna->id, 'help', 'Covered my rooms while I was at the dentist', '2026-11-06'], [$got[0]['id'], $got[0]['from']['name'], $got[0]['from']['person'], $got[0]['reason'], $got[0]['note'], $got[0]['on']]);
        $this->assertArrayHasKey('buddy', $got[0]['from']);
        // The sender sees what she said today, who is thanked already, and how many are left.
        $mine = $this->seenBy($this->anna);
        $this->assertSame([2, 'Boris Ozols', 'help'], [$mine['left'], $mine['given'][0]['to']['name'], $mine['given'][0]['reason']]);
        $this->assertSame(['Boris Ozols' => true, 'Maria Manager' => false, 'Sam Staff' => false], array_column($mine['people'], 'thanked', 'name'));
        $this->assertSame([], $mine['received']);
        // Nobody else is told: Sam sees nothing of it.
        $this->assertSame([[], []], [$this->seenBy($this->staffMember)['received'], $this->seenBy($this->staffMember)['given']]);
        // It is worth no points and moves nobody's place.
        $this->assertSame([0, 1], [$this->recognition($this->boris)['me']['week']['points'], $this->recognition($this->boris)['me']['thanks']]);
        $this->assertSame([], $this->recognition($this->boris)['ranking']);
    }

    public function test_three_a_day_at_most_one_a_day_to_the_same_colleague_and_never_to_oneself(): void
    {
        $dana = $this->person('Dana Eglite');
        $this->say($this->anna, $this->boris)->assertCreated();
        $this->say($this->anna, $this->boris, 'idea')->assertStatus(422)->assertJson(['error' => 'thanked_today']);
        $this->say($this->anna, $this->anna)->assertStatus(422)->assertJson(['error' => 'no_person']);
        $this->say($this->anna, $this->staffMember)->assertCreated();
        $this->say($this->anna, $this->manager, 'quality')->assertCreated();
        $this->say($this->anna, $dana)->assertStatus(422)->assertJson(['error' => 'thanks_limit', 'limit' => 3]);
        $this->assertSame(0, $this->seenBy($this->anna)['left']);
        $this->assertSame(3, DB::table('planner_thanks')->count());

        // The table itself says "one a day from one person to another" last.
        $this->expectException(\Illuminate\Database\UniqueConstraintViolationException::class);
        DB::table('planner_thanks')->insert(['organization_id' => $this->org->id, 'from_user_id' => $this->anna->id, 'to_user_id' => $this->boris->id,
            'reason' => 'help', 'thanked_on' => '2026-11-06', 'created_at' => now(), 'updated_at' => now()]);
    }

    public function test_a_new_day_brings_three_more_and_the_same_colleague_can_be_thanked_again(): void
    {
        $this->say($this->anna, $this->boris)->assertCreated();
        $this->travelTo(CarbonImmutable::parse('2026-11-07 10:00:00', 'UTC'));

        $this->assertSame([3, []], [$this->seenBy($this->anna)['left'], $this->seenBy($this->anna)['given']]);
        $this->say($this->anna, $this->boris, 'speed')->assertCreated();
        $this->assertSame(['speed', 'help'], array_column($this->seenBy($this->boris)['received'], 'reason'), 'the newest first');
        // The venue's day, not UTC's: at 22:30 UTC on Saturday it is Sunday in Riga.
        $this->travelTo(CarbonImmutable::parse('2026-11-07 22:30:00', 'UTC'));
        $this->say($this->anna, $this->boris, 'idea')->assertCreated();
        $this->assertStringStartsWith('2026-11-08', (string) DB::table('planner_thanks')->orderByDesc('id')->value('thanked_on'));
    }

    public function test_only_a_reason_there_is_a_colleague_of_this_team_and_a_signed_in_person(): void
    {
        $other = DB::table('organizations')->insertGetId(['name' => 'Other', 'slug' => 'o-' . uniqid(), 'created_at' => now(), 'updated_at' => now()]);
        $stranger = DB::table('users')->insertGetId(['organization_id' => $other, 'name' => 'Stranger', 'email' => 's' . uniqid() . '@example.test', 'password' => 'x', 'user_type' => 'staff', 'created_at' => now(), 'updated_at' => now()]);
        DB::table('staff')->insert(['organization_id' => $other, 'user_id' => $stranger, 'role' => 'staff', 'is_active' => true, 'created_at' => now(), 'updated_at' => now()]);
        DB::table('planner_thanks')->insert(['organization_id' => $other, 'from_user_id' => $stranger, 'to_user_id' => $this->boris->id, 'reason' => 'help', 'thanked_on' => '2026-11-06', 'created_at' => now(), 'updated_at' => now()]);

        $this->say($this->anna, $stranger)->assertStatus(422)->assertJson(['error' => 'no_person']);
        $this->say($this->anna, 999999)->assertStatus(422);
        $this->say($this->anna, $this->boris, 'money')->assertStatus(422);
        $this->say($this->anna, $this->boris, 'help', str_repeat('x', 201))->assertStatus(422);
        $this->actingAs($this->anna, 'sanctum')->postJson($this->timeApi('thanks'), ['reason' => 'help'])->assertStatus(422);
        $this->assertSame(1, DB::table('planner_thanks')->count(), 'only the other organisation\'s own row');
        // Another organisation's thank-you is not Boris's here, and counts for nothing.
        $this->assertSame([], $this->seenBy($this->boris)['received']);
        $this->assertSame(0, $this->recognition($this->boris)['me']['thanks']);

        $this->app['auth']->forgetGuards();
        $this->postJson($this->timeApi('thanks'), ['to' => $this->boris->id, 'reason' => 'help'])->assertStatus(401);
        $this->getJson($this->timeApi('thanks'))->assertStatus(401);
    }

    public function test_the_sender_takes_a_thank_you_back_on_its_day_and_nobody_else_ever(): void
    {
        $id = $this->say($this->anna, $this->boris)->assertCreated()->json('id');

        $this->actingAs($this->boris, 'sanctum')->deleteJson($this->timeApi("thanks/{$id}"))->assertStatus(404);
        $this->actingAs($this->manager, 'sanctum')->deleteJson($this->timeApi("thanks/{$id}"))->assertStatus(404);
        $this->actingAs($this->anna, 'sanctum')->deleteJson($this->timeApi("thanks/{$id}"))->assertOk();
        $this->assertSame(0, DB::table('planner_thanks')->count());
        $this->assertSame(3, $this->seenBy($this->anna)['left'], 'taken back, it is hers to say again');

        // Said yesterday, it stays.
        $kept = $this->say($this->anna, $this->boris)->assertCreated()->json('id');
        $this->travelTo(CarbonImmutable::parse('2026-11-07 10:00:00', 'UTC'));
        $this->actingAs($this->anna, 'sanctum')->deleteJson($this->timeApi("thanks/{$kept}"))->assertStatus(422)->assertJson(['error' => 'thanks_kept']);
        $this->assertSame(1, DB::table('planner_thanks')->count());
    }

    public function test_three_thank_yous_in_a_week_earn_the_team_player_badge_and_last_weeks_do_not_count(): void
    {
        $badge = fn (User $user) => collect($this->recognition($user)['me']['badges'])->firstWhere('code', 'team_player');
        $this->assertSame(['code' => 'team_player', 'earned' => false, 'have' => 0, 'need' => 3], $badge($this->boris));

        // Last Friday's does not count for this week; two this week are not three yet.
        DB::table('planner_thanks')->insert(['organization_id' => $this->org->id, 'from_user_id' => $this->manager->id, 'to_user_id' => $this->boris->id, 'reason' => 'help', 'thanked_on' => '2026-10-30', 'created_at' => now(), 'updated_at' => now()]);
        $this->say($this->anna, $this->boris)->assertCreated();
        $this->say($this->staffMember, $this->boris, 'teamwork')->assertCreated();
        $this->assertSame([false, 2], [$badge($this->boris)['earned'], $badge($this->boris)['have']]);

        $third = $this->say($this->manager, $this->boris, 'quality')->assertCreated()->json('id');
        $this->assertSame([true, 3], [$badge($this->boris)['earned'], $badge($this->boris)['have']]);
        $this->assertSame(3, $this->recognition($this->boris)['me']['thanks']);
        // Where only one's own points are shown the badge is still his: it tells nobody's place.
        $this->setting('planner_recognition', 'own');
        $this->assertTrue($badge($this->boris)['earned']);
        // Taken back, the badge goes with it: it is read from the rows each time.
        $this->actingAs($this->manager, 'sanctum')->deleteJson($this->timeApi("thanks/{$third}"))->assertOk();
        $this->assertFalse($badge($this->boris)['earned']);
        // The ranking's row counts the same badges as his own page.
        $this->setting('planner_recognition', 'ranking');
        $this->doneTask(['assigned_to_user_id' => $this->boris->id, 'task_date' => '2026-11-06'], 30);
        $this->say($this->manager, $this->boris, 'quality')->assertCreated();
        $seen = $this->recognition($this->anna);
        $this->assertSame(collect($this->recognition($this->boris)['me']['badges'])->where('earned', true)->count(), $seen['ranking'][0]['badges']);
    }

    public function test_with_recognition_switched_off_there_are_no_thanks(): void
    {
        $id = $this->say($this->anna, $this->boris)->assertCreated()->json('id');
        $this->setting('planner_recognition', 'off');

        $this->assertSame(['on' => false], $this->seenBy($this->boris));
        $this->say($this->boris, $this->anna)->assertStatus(409)->assertJson(['error' => 'recognition_off']);
        $this->actingAs($this->anna, 'sanctum')->deleteJson($this->timeApi("thanks/{$id}"))->assertStatus(409);
        // What was said is kept for the day it is switched on again.
        $this->setting('planner_recognition', 'podium');
        $this->assertCount(1, $this->seenBy($this->boris)['received']);
    }
}
