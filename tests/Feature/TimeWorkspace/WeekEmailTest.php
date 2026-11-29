<?php

namespace Tests\Feature\TimeWorkspace;

use App\Mail\TimeWeekEmail;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Mail;
use Tests\Concerns\SetsUpTimeWorkspace;
use Tests\TestCase;

/**
 * The Monday email (2026-11-29): last week in short, to a person who switched it on, on the venue's Monday at 8, once a
 * week, telling what the organisation's choice lets them see. The venue is in Riga (UTC+2 in November): 06:00 UTC on
 * Monday 9 November 2026 is 8 am there. Last week ran from Monday the 2nd.
 */
class WeekEmailTest extends TestCase
{
    use DatabaseTransactions, SetsUpTimeWorkspace;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpTimeWorkspace();
        config(['admin_access.mode' => 'enforce', 'app.url' => 'https://app.example.test']);
        $this->travelTo(CarbonImmutable::parse('2026-11-09 06:00:00', 'UTC'));
        Mail::fake();
        // Last week: Anna 16, Boris 10, Sam 9.
        $this->doneTask(['assigned_to_user_id' => $this->anna->id, 'task_date' => '2026-11-03'], 120);
        $this->doneTask(['assigned_to_user_id' => $this->boris->id, 'task_date' => '2026-11-03'], 30);
        $this->doneTask(['assigned_to_user_id' => $this->staffMember->id, 'task_date' => '2026-11-03'], 15);
    }

    private function optIn(User $user, array $more = []): void
    {
        $user->forceFill(['wants_time_week_email' => true] + $more)->save();
    }

    /** @return array<string, mixed> the one queued email's words */
    private function onlyEmail(): array
    {
        Mail::assertQueued(TimeWeekEmail::class, 1);
        $lines = [];
        Mail::assertQueued(TimeWeekEmail::class, function (TimeWeekEmail $mail) use (&$lines) {
            $lines = $mail->lines;

            return true;
        });

        return $lines;
    }

    public function test_on_monday_at_eight_on_the_venues_clock_it_tells_last_week_once(): void
    {
        $this->optIn($this->boris);

        $this->artisan('time:send-week-email')->assertSuccessful();

        Mail::assertQueued(TimeWeekEmail::class, fn (TimeWeekEmail $mail) => $mail->hasTo($this->boris->email));
        $lines = $this->onlyEmail();
        $this->assertSame('en', $lines['locale']);
        $this->assertSame('Your week in the planner: 2 November – 8 November', $lines['subject']);
        $this->assertSame('Good morning, Boris Ozols.', $lines['greeting']);
        $this->assertSame('Last week you earned 10 points: place 2 of 3.', $lines['mine']);
        $this->assertSame([[1, 'Anna Berzina', '16 points'], [2, 'You', '10 points'], [3, 'Sam Staff', '9 points']], array_map(fn ($w) => [$w['rank'], $w['name'], $w['points']], $lines['winners']));
        $this->assertSame('The team together: 35 points.', $lines['team']);
        $this->assertSame('You are at level 1', $lines['level']);
        $this->assertNull($lines['streak']);
        $this->assertSame('https://app.example.test/time/wins?span=past', $lines['openUrl']);
        // It renders, with every word escaped by the template.
        $html = (new TimeWeekEmail($lines))->render();
        $this->assertStringContainsString('Last week you earned 10 points: place 2 of 3.', $html);
        $this->assertStringContainsString('Anna Berzina', $html);

        // The same hour again, and later in the week: nothing more.
        $this->artisan('time:send-week-email')->assertSuccessful();
        $this->travelTo(CarbonImmutable::parse('2026-11-10 06:00:00', 'UTC'));
        $this->artisan('time:send-week-email')->assertSuccessful();
        Mail::assertQueued(TimeWeekEmail::class, 1);
        // Next Monday it goes again.
        $this->doneTask(['assigned_to_user_id' => $this->boris->id, 'task_date' => '2026-11-10'], 30);
        $this->travelTo(CarbonImmutable::parse('2026-11-16 06:00:00', 'UTC'));
        $this->artisan('time:send-week-email')->assertSuccessful();
        Mail::assertQueued(TimeWeekEmail::class, 2);
    }

    public function test_nobody_gets_it_who_did_not_switch_it_on_or_at_another_hour_or_day(): void
    {
        $this->artisan('time:send-week-email')->assertSuccessful();
        Mail::assertNothingQueued();

        $this->optIn($this->boris);
        foreach (['2026-11-09 05:00:00', '2026-11-09 07:00:00', '2026-11-10 06:00:00', '2026-11-08 06:00:00'] as $moment) {
            $this->travelTo(CarbonImmutable::parse($moment, 'UTC'));
            $this->artisan('time:send-week-email')->assertSuccessful();
        }
        Mail::assertNothingQueued();
        // Forced for one person (an operator's test), whatever the day and hour.
        $this->travelTo(CarbonImmutable::parse('2026-11-11 15:00:00', 'UTC'));
        $this->artisan('time:send-week-email', ['--force' => true, '--user' => $this->boris->id])->assertSuccessful();
        Mail::assertQueued(TimeWeekEmail::class, 1);
    }

    public function test_it_tells_only_what_the_organisations_choice_lets_the_person_see(): void
    {
        $this->optIn($this->boris, ['language' => 'de']);
        $this->setting('planner_recognition', 'own');

        $this->artisan('time:send-week-email')->assertSuccessful();

        $lines = $this->onlyEmail();
        $this->assertSame('de', $lines['locale']);
        $this->assertSame('Letzte Woche haben Sie 10 Punkte gesammelt.', $lines['mine']);
        $this->assertSame([[], null], [$lines['winners'], $lines['winnersTitle']]);
        $this->assertSame('Das Team gemeinsam: 35 Punkte.', $lines['team'], 'three people made the sum: it names nobody');
        $this->assertStringContainsString('2. November', $lines['subject']);
    }

    public function test_nothing_goes_when_there_is_nothing_to_tell_or_recognition_or_the_planner_is_off(): void
    {
        $dana = $this->person('Dana Eglite');
        $this->optIn($dana);
        $this->optIn($this->boris);
        // Where places are private, someone who earned nothing last week has nothing to be told.
        $this->setting('planner_recognition', 'own');
        $this->artisan('time:send-week-email', ['--user' => $dana->id])->assertSuccessful();
        Mail::assertNothingQueued();
        // … but where the winners are told, she is told them, with a fresh start.
        $this->setting('planner_recognition', 'podium');
        $this->artisan('time:send-week-email', ['--user' => $dana->id])->assertSuccessful();
        $this->assertSame('A new week, a fresh start.', $this->onlyEmail()['mine']);

        Mail::fake();
        $this->setting('planner_recognition', 'off');
        $this->artisan('time:send-week-email', ['--user' => $this->boris->id])->assertSuccessful();
        $this->setting('planner_recognition', 'podium');
        $this->org->forceFill(['plan_features' => ['time_management' => 'false']])->save();
        $this->artisan('time:send-week-email', ['--user' => $this->boris->id])->assertSuccessful();
        Mail::assertNothingQueued();
    }

    public function test_a_person_switches_it_on_and_off_for_themselves_and_the_bootstrap_says_which(): void
    {
        $this->actingAs($this->boris, 'sanctum')->getJson($this->timeApi('bootstrap'))->assertJsonPath('staff.week_email', false);
        $this->actingAs($this->boris, 'sanctum')->putJson($this->timeApi('week-email'), ['on' => true])->assertOk()->assertExactJson(['on' => true]);
        $this->assertTrue((bool) $this->boris->fresh()->wants_time_week_email);
        $this->assertFalse((bool) $this->anna->fresh()->wants_time_week_email, 'only one\'s own');
        $this->actingAs($this->boris, 'sanctum')->getJson($this->timeApi('bootstrap'))->assertJsonPath('staff.week_email', true);
        $this->actingAs($this->boris, 'sanctum')->putJson($this->timeApi('week-email'), ['on' => 'perhaps'])->assertStatus(422);
        $this->actingAs($this->boris, 'sanctum')->putJson($this->timeApi('week-email'), ['on' => false])->assertOk()->assertExactJson(['on' => false]);
        $this->app['auth']->forgetGuards();
        $this->putJson($this->timeApi('week-email'), ['on' => true])->assertStatus(401);
    }
}
