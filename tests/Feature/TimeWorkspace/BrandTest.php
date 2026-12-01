<?php

namespace Tests\Feature\TimeWorkspace;

use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\Concerns\SetsUpTimeWorkspace;
use Tests\TestCase;

/**
 * Brands in the planner (2026-12-01): the brands in the bootstrap, a task that is a brand's or every brand's, the
 * brand's people, a brand's own set-up beside the organisation's, giving unbranded work to a brand, a day's note per
 * brand, and who may do any of it.
 */
class BrandTest extends TestCase
{
    use DatabaseTransactions, SetsUpTimeWorkspace;

    private int $studio;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpTimeWorkspace();
        config(['admin_access.mode' => 'enforce']);
        DB::table('brands')->where('id', $this->brandId)->update(['name' => 'Card Works', 'is_default' => true]);
        $this->studio = DB::table('brands')->insertGetId(['organization_id' => $this->org->id, 'name' => 'Card Academy', 'slug' => 'card-academy',
            'widget_token' => Str::random(40), 'is_default' => false, 'primary_color' => '#2255aa', 'created_at' => now(), 'updated_at' => now()]);
        $this->setting('planner_groups', json_encode([['name' => 'Production'], ['name' => 'Dispatch']]));
    }

    private function at(string $path, int|string $brand): string
    {
        return rtrim((string) config('app.url'), '/') . '/api/v1/admin/' . $path . (str_contains($path, '?') ? '&' : '?') . 'brand_id=' . $brand;
    }

    /** The titles of a day's tasks as the workspace shows them for a brand. @return list<string> */
    private function titles(int|string $brand, string $date = '2026-11-04'): array
    {
        $board = $this->asManager()->getJson($this->at("time/day?date={$date}", $brand))->assertOk()->json();
        $titles = array_merge(...array_map(fn ($p) => array_column($p['tasks'], 'title'), $board['people']), ...[array_map(fn ($u) => $u['task']['title'] ?? $u['title'], $board['untimed'] ?? [])]);
        sort($titles);

        return array_values(array_unique($titles));
    }

    public function test_the_bootstrap_names_the_brands_and_the_one_asked_for(): void
    {
        $all = $this->asManager()->getJson($this->at('time/bootstrap', 'all'))->assertOk()->json();
        $this->assertSame([['Card Works', true], ['Card Academy', false]], array_map(fn ($b) => [$b['name'], $b['is_default']], $all['brands']));
        $this->assertSame([true, null, 'shared'], [$all['all_brands'], $all['brand_id'], $all['brand_setup']]);
        $one = $this->asManager()->getJson($this->at('time/bootstrap', $this->studio))->assertOk()->json();
        $this->assertSame([$this->studio, 'shared'], [$one['brand_id'], $one['brand_setup']]);

        // Someone the platform keeps to one brand is in that brand and is not offered the rest.
        DB::table('brand_user')->insert(['brand_id' => $this->studio, 'user_id' => $this->staffMember->id, 'created_at' => now(), 'updated_at' => now()]);
        $kept = $this->asStaffMember()->getJson($this->at('time/bootstrap', 'all'))->assertOk()->json();
        $this->assertSame([['Card Academy'], false, $this->studio], [array_column($kept['brands'], 'name'), $kept['all_brands'], $kept['brand_id']]);
        $this->asStaffMember()->getJson($this->at('time/bootstrap', $this->brandId))->assertStatus(403);
    }

    public function test_a_task_added_under_a_brand_is_that_brands_and_one_without_a_brand_is_every_brands(): void
    {
        $old = $this->task(['title' => 'From before brands', 'start_time' => '09:00', 'duration_minutes' => 30, 'assigned_to_user_id' => $this->anna->id]);
        $body = ['title' => 'Engrave order 12', 'task_date' => '2026-11-04', 'start_time' => '10:00', 'duration_minutes' => 30, 'priority' => 'Normal', 'assigned_to_user_id' => $this->anna->id];
        $made = $this->asManager()->postJson($this->at('planner/tasks', $this->brandId), $body)->assertSuccessful()->json();
        $shared = $this->asManager()->postJson($this->at('planner/tasks', 'all'), ['title' => 'Team meeting'] + $body)->assertSuccessful()->json();

        $this->assertSame($this->brandId, (int) DB::table('planner_tasks')->where('id', $made['id'])->value('brand_id'));
        $this->assertNull(DB::table('planner_tasks')->where('id', $shared['id'])->value('brand_id'));
        $this->assertNull(DB::table('planner_tasks')->where('id', $old)->value('brand_id'));
        $this->assertSame(['Engrave order 12', 'From before brands', 'Team meeting'], $this->titles($this->brandId));
        $this->assertSame(['From before brands', 'Team meeting'], $this->titles($this->studio), 'another brand sees what is every brand’s, never the first brand’s own');
        $this->assertSame(['Engrave order 12', 'From before brands', 'Team meeting'], $this->titles('all'));
        // The other brand cannot open, change or finish it either.
        $this->asManager()->putJson($this->at("planner/tasks/{$made['id']}", $this->studio), ['title' => 'Mine now'])->assertStatus(404);
        $this->asManager()->putJson($this->at("planner/tasks/{$made['id']}", $this->brandId), ['title' => 'Engrave order 12b'])->assertSuccessful();
        // A move keeps the task with its brand.
        $this->asManager()->patchJson($this->at("planner/tasks/{$made['id']}/move", $this->brandId), ['task_date' => '2026-11-05', 'start_time' => '11:00'])->assertSuccessful();
        $this->assertSame($this->brandId, (int) DB::table('planner_tasks')->where('id', $made['id'])->value('brand_id'));
    }

    public function test_a_brand_plans_for_its_own_people(): void
    {
        // A manager's; the brands named must be this organisation's.
        $this->asStaffMember()->putJson($this->at('time/people/' . $this->anna->id, 'all'), ['brands' => [$this->studio]])->assertStatus(403);
        $other = DB::table('organizations')->insertGetId(['name' => 'Other', 'slug' => 'o-' . uniqid(), 'created_at' => now(), 'updated_at' => now()]);
        $theirs = DB::table('brands')->insertGetId(['organization_id' => $other, 'name' => 'Theirs', 'slug' => 'theirs', 'widget_token' => Str::random(40), 'created_at' => now(), 'updated_at' => now()]);
        $this->asManager()->putJson($this->at('time/people/' . $this->anna->id, 'all'), ['brands' => [$theirs]])->assertStatus(422);
        $this->asManager()->putJson($this->at('time/people/' . $this->anna->id, 'all'), ['brands' => [$this->studio, $this->studio]])
            ->assertOk()->assertJsonPath('person.profile.brands', [$this->studio]);
        // What a person chose for themselves stays when a manager saves, and the other way round.
        $this->actingAs($this->anna, 'sanctum')->putJson($this->at('time/buddy', 'all'), ['buddy' => 'pip'])->assertOk();
        $names = fn (int|string $brand) => array_column($this->asManager()->getJson($this->at('time/people', $brand))->assertOk()->json('people'), 'name');

        $this->assertContains('Anna Berzina', $names('all'));
        $this->assertContains('Anna Berzina', $names($this->studio));
        $this->assertNotContains('Anna Berzina', $names($this->brandId), 'she is another brand’s');
        $this->assertContains('Boris Ozols', $names($this->brandId), 'someone given to no brand is in every brand');
        $firstBrand = $this->asManager()->getJson($this->at('time/people', $this->brandId))->json();
        $this->assertSame([['Anna Berzina', [$this->studio]]], array_map(fn ($o) => [$o['name'], $o['brands']], $firstBrand['others']), 'a manager sees who could be added');
        $this->assertSame([], $this->asStaffMember()->getJson($this->at('time/people', $this->brandId))->json('others'));
        $this->assertSame([], $this->asManager()->getJson($this->at('time/people', 'all'))->json('others'));
        // The day's lanes are the brand's people.
        $lanes = fn (int|string $brand) => array_column($this->asManager()->getJson($this->at('time/day?date=2026-11-04', $brand))->json('people'), 'name');
        $this->assertNotContains('Anna Berzina', $lanes($this->brandId));
        $this->assertContains('Anna Berzina', $lanes($this->studio));
        // The CRM's day plan is the organisation's under any brand, as before: her lane is still there.
        $crm = $this->asManager()->getJson($this->at('crm/team-day-plan?date=2026-11-04', $this->brandId));
        if ($crm->status() === 200) {
            $this->assertContains('Anna Berzina', array_column($crm->json('people') ?? [], 'name'));
        }
        // Every brand again.
        $this->asManager()->putJson($this->at('time/people/' . $this->anna->id, $this->studio), ['brands' => []])->assertOk()->assertJsonPath('person.profile.brands', []);
        $this->assertContains('Anna Berzina', $names($this->brandId));
        // Someone the platform keeps to another brand is never in this one, whatever their planner profile says.
        DB::table('brand_user')->insert(['brand_id' => $this->studio, 'user_id' => $this->boris->id, 'created_at' => now(), 'updated_at' => now()]);
        $this->assertNotContains('Boris Ozols', $names($this->brandId));
        $this->assertContains('Boris Ozols', $names($this->studio));
    }

    public function test_a_brand_shares_the_organisations_set_up_or_keeps_its_own(): void
    {
        $groups = fn (int|string $brand) => array_column($this->asManager()->getJson($this->at('time/bootstrap', $brand))->json('settings.groups'), 'name');
        $this->assertSame(['Production', 'Dispatch'], $groups($this->studio), 'a brand shares the organisation’s types until it goes its own way');

        $this->asStaffMember()->putJson($this->at("time/brands/{$this->studio}/setup", 'all'), ['setup' => 'own'])->assertStatus(403);
        $this->asManager()->putJson($this->at("time/brands/{$this->studio}/setup", 'all'), ['setup' => 'separate'])->assertStatus(422);
        $answer = $this->asManager()->putJson($this->at("time/brands/{$this->studio}/setup", 'all'), ['setup' => 'own'])->assertOk()->json();
        $this->assertSame(['shared', 'own'], array_column($answer['brands'], 'setup'));
        $this->assertSame('own', $this->asManager()->getJson($this->at('time/bootstrap', $this->studio))->json('brand_setup'));
        $this->assertSame(['Production', 'Dispatch'], $groups($this->studio), 'it starts from the organisation’s set-up');
        $this->assertDatabaseHas('audit_logs', ['action' => 'planner.brand_setup', 'organization_id' => $this->org->id]);

        // Its changes are its own: the organisation and the other brand keep theirs, and the other way round.
        $this->asManager()->putJson($this->at('time/settings/planner_groups', $this->studio), ['value' => json_encode([['name' => 'Lessons'], ['name' => 'Exams']])])->assertOk();
        $this->asManager()->putJson($this->at('time/settings/planner_ai_context', $this->studio), ['value' => ['about' => 'Evening classes', 'rules' => '', 'goals' => '']])->assertOk();
        $this->asManager()->putJson($this->at('time/settings/planner_groups', $this->brandId), ['value' => json_encode([['name' => 'Production'], ['name' => 'Dispatch'], ['name' => 'Sales']])])->assertOk();
        $this->assertSame(['Lessons', 'Exams'], $groups($this->studio));
        $this->assertSame(['Production', 'Dispatch', 'Sales'], $groups($this->brandId));
        $this->assertSame(['Production', 'Dispatch', 'Sales'], $groups('all'));
        $this->assertSame('Evening classes', $this->asManager()->getJson($this->at('time/settings', $this->studio))->json('planner_ai_context.about'));
        $this->assertSame('', $this->asManager()->getJson($this->at('time/settings', 'all'))->json('planner_ai_context.about'));
        // The working day, the planning mode and recognition stay the organisation's for every brand.
        $this->asManager()->putJson($this->at('time/settings/planner_daily_goal', $this->studio), ['value' => 7])->assertOk();
        $this->assertSame(7, $this->asManager()->getJson($this->at('time/settings', $this->brandId))->json('planner_daily_goal'));

        // Sharing again shows the organisation's; going its own way again gives back what it had.
        $this->asManager()->putJson($this->at("time/brands/{$this->studio}/setup", 'all'), ['setup' => 'shared'])->assertOk();
        $this->assertSame(['Production', 'Dispatch', 'Sales'], $groups($this->studio));
        $this->asManager()->putJson($this->at("time/brands/{$this->studio}/setup", 'all'), ['setup' => 'own'])->assertOk();
        $this->assertSame(['Lessons', 'Exams'], $groups($this->studio));
        // Another organisation's brand is not there.
        $other = DB::table('organizations')->insertGetId(['name' => 'Other', 'slug' => 'o-' . uniqid(), 'created_at' => now(), 'updated_at' => now()]);
        $theirs = DB::table('brands')->insertGetId(['organization_id' => $other, 'name' => 'Theirs', 'slug' => 'theirs', 'widget_token' => Str::random(40), 'created_at' => now(), 'updated_at' => now()]);
        $this->asManager()->putJson($this->at("time/brands/{$theirs}/setup", 'all'), ['setup' => 'own'])->assertStatus(404);
    }

    public function test_work_without_a_brand_can_be_given_to_one(): void
    {
        $this->task(['title' => 'Old order', 'start_time' => '09:00', 'duration_minutes' => 30, 'assigned_to_user_id' => $this->boris->id]);
        $this->task(['title' => 'Old pool task', 'task_date' => null]);
        DB::table('planner_templates')->insert(['organization_id' => $this->org->id, 'name' => 'Daily check', 'title' => 'Daily check', 'created_at' => now(), 'updated_at' => now()]);
        $theirs = $this->asManager()->postJson($this->at('planner/tasks', $this->studio), ['title' => 'Lesson plan', 'task_date' => '2026-11-04', 'priority' => 'Normal'])->assertSuccessful()->json('id');
        $other = DB::table('organizations')->insertGetId(['name' => 'Other', 'slug' => 'o-' . uniqid(), 'created_at' => now(), 'updated_at' => now()]);
        $foreign = DB::table('planner_tasks')->insertGetId(['organization_id' => $other, 'title' => 'Not ours', 'status' => 'todo', 'priority' => 'Normal', 'completed' => false, 'created_at' => now(), 'updated_at' => now()]);

        $index = $this->asManager()->getJson($this->at('time/brands', 'all'))->assertOk()->json();
        $this->assertSame(['tasks' => 2, 'templates' => 1], $index['unbranded']);
        $this->assertSame([0, 1], array_column($index['brands'], 'tasks'));
        $this->asStaffMember()->getJson($this->at('time/brands', 'all'))->assertStatus(403);
        $this->asStaffMember()->postJson($this->at("time/brands/{$this->brandId}/adopt", 'all'))->assertStatus(403);

        $answer = $this->asManager()->postJson($this->at("time/brands/{$this->brandId}/adopt", 'all'))->assertOk()->json();
        $this->assertSame(['tasks' => 2, 'templates' => 1], $answer['moved']);
        $this->assertSame(['tasks' => 0, 'templates' => 0], $answer['unbranded']);
        $this->assertSame([2, 1], array_column($answer['brands'], 'tasks'));
        $this->assertSame($this->studio, (int) DB::table('planner_tasks')->where('id', $theirs)->value('brand_id'), 'what had a brand keeps it');
        $this->assertNull(DB::table('planner_tasks')->where('id', $foreign)->value('brand_id'), 'another organisation’s work is never touched');
        $this->assertNotContains('Old order', $this->titles($this->studio), 'the other brand no longer sees it');
        $this->assertContains('Old order', $this->titles($this->brandId));
        $this->assertContains('Old order', $this->titles('all'));
        $this->assertDatabaseHas('audit_logs', ['action' => 'planner.brand_adopt', 'organization_id' => $this->org->id]);
    }

    public function test_a_days_note_is_the_brands_or_the_organisations(): void
    {
        $save = fn (int|string $brand, string $text) => $this->asManager()->postJson($this->at('planner/day-note', $brand), ['note_date' => '2026-11-04', 'note_text' => $text])->assertSuccessful();
        $read = fn (int|string $brand) => $this->asManager()->getJson($this->at('planner/day-note?date=2026-11-04', $brand))->assertOk()->json('note_text');
        $save('all', 'Everyone: fire drill at 11');
        $save($this->brandId, 'Card Works: big order');
        $save($this->brandId, 'Card Works: two big orders');

        $this->assertSame('Everyone: fire drill at 11', $read('all'));
        $this->assertSame('Card Works: two big orders', $read($this->brandId));
        $this->assertNull($read($this->studio));
        $this->assertSame(2, DB::table('planner_day_notes')->where('organization_id', $this->org->id)->count());
    }
}
