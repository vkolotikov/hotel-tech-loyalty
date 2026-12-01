<?php

namespace Tests\Feature\TimeWorkspace;

use App\Models\Organization;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\Concerns\SetsUpTimeWorkspace;
use Tests\TestCase;

/**
 * The planner's AI for any business (2026-12-01): the brand's shared company profile read and filled from the planner
 * through its one writer, the planner's own choice of which fields its AI reads, the business told to every prompt in
 * one shape (and never as the platform's default trade), a tool call the assistant cannot read answered instead of
 * failing the turn, the business draft, a provider failure in our words, and a day's note per organisation.
 */
class CompanyTest extends TestCase
{
    use DatabaseTransactions, SetsUpTimeWorkspace;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpTimeWorkspace();
        config(['admin_access.mode' => 'enforce']);
        $this->setting('planner_groups', json_encode([['name' => 'Production'], ['name' => 'Dispatch']]));
        $this->setting('planner_channels', json_encode([['key' => 'engrave', 'label' => 'Engrave cards', 'icon' => 'sparkles', 'color' => '#10b981', 'groups' => ['Production']]]));
        DB::table('brands')->where('id', $this->brandId)->update(['name' => 'Card Works']);
    }

    /** The brand's shared profile as another tool left it. @param array<string, mixed> $profile */
    private function profile(array $profile): void
    {
        DB::table('brands')->where('id', $this->brandId)->update(['crm_sales_profile' => json_encode($profile)]);
    }

    /** @return array<string, mixed> */
    private function stored(): array
    {
        return json_decode((string) DB::table('brands')->where('id', $this->brandId)->value('crm_sales_profile'), true) ?: [];
    }

    /** What was sent to Claude, as text, request by request. @return list<string> */
    private function sent(): array
    {
        return array_map(fn ($pair) => json_encode($pair[0]->data(), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), Http::recorded()->all());
    }

    public function test_a_manager_reads_and_fills_the_brands_shared_profile_through_its_one_writer(): void
    {
        $this->profile(['shared_fields' => ['overview'], 'revision' => 3, 'fields' => ['usp' => 'Next-day engraving'], 'sources' => [], 'goal_hash' => null]);

        $this->asStaffMember()->getJson($this->timeApi('company'))->assertStatus(403);
        $read = $this->asManager()->getJson($this->timeApi('company'))->assertOk()->json();
        $this->assertSame(['id' => $this->brandId, 'name' => 'Card Works'], $read['brand']);
        $this->assertSame(['name', 'website', 'overview', 'offerings', 'audiences', 'markets', 'terms', 'usp', 'values'], array_column($read['fields'], 'key'));
        $fields = collect($read['fields'])->keyBy('key');
        $this->assertSame(['Card Works', 'brand'], [$fields['name']['value'], $fields['name']['from']], 'the brand names itself until someone types a name');
        $this->assertSame(['Next-day engraving', 'own'], [$fields['usp']['value'], $fields['usp']['from']]);
        $this->assertSame(['', null, true], [$fields['overview']['value'], $fields['overview']['from'], $fields['overview']['public']], 'customers are told the overview: the chatbot’s choice');
        $this->assertSame(3, $read['revision']);
        $this->assertSame(['overview', 'offerings', 'audiences', 'markets', 'terms'], $read['use']);

        // A staff member may not change it; a manager changes only the fields sent.
        $body = ['revision' => 3, 'fields' => ['overview' => '  We engrave metal business cards.  ', 'offerings' => "Metal cards\nNFC cards"]];
        $this->asStaffMember()->putJson($this->timeApi('company'), $body)->assertStatus(403);
        $saved = $this->asManager()->putJson($this->timeApi('company'), $body)->assertOk()->json();
        $this->assertSame(4, $saved['revision']);
        $this->assertSame(['We engrave metal business cards.', 'own'], [collect($saved['fields'])->firstWhere('key', 'overview')['value'], collect($saved['fields'])->firstWhere('key', 'overview')['from']]);
        $stored = $this->stored();
        $this->assertSame(['usp' => 'Next-day engraving', 'overview' => 'We engrave metal business cards.', 'offerings' => "Metal cards\nNFC cards"], $stored['fields']);
        $this->assertSame(['overview'], $stored['shared_fields'], 'what customers are told is not the planner’s to change');
        $this->assertDatabaseHas('audit_logs', ['action' => 'planner.company_profile', 'organization_id' => $this->org->id]);

        // The profile changed elsewhere since it was read: nothing is overwritten.
        $this->asManager()->putJson($this->timeApi('company'), ['revision' => 3, 'fields' => ['overview' => 'Old page']])
            ->assertStatus(409)->assertJsonPath('error', 'company_changed');
        $this->assertSame('We engrave metal business cards.', $this->stored()['fields']['overview']);
        // The selling fields stay the CRM's.
        $this->asManager()->putJson($this->timeApi('company'), ['revision' => 4, 'fields' => ['goal' => 'Sell more']])->assertStatus(422);
        // A field emptied is taken out.
        $this->asManager()->putJson($this->timeApi('company'), ['revision' => 4, 'fields' => ['usp' => '']])->assertOk();
        $this->assertArrayNotHasKey('usp', $this->stored()['fields']);
    }

    public function test_the_planner_chooses_which_fields_its_ai_reads(): void
    {
        $this->asStaffMember()->putJson($this->timeApi('settings/planner_ai_company'), ['value' => ['use' => ['overview']]])->assertStatus(403);
        $this->asManager()->putJson($this->timeApi('settings/planner_ai_company'), ['value' => ['use' => ['values', 'overview', 'goal', 'name', 'website', 7]]])
            ->assertOk()->assertJsonPath('value.use', ['overview', 'values']);
        $this->assertSame(['overview', 'values'], $this->asManager()->getJson($this->timeApi('company'))->json('use'));
        $this->assertSame(['use' => ['overview', 'values']], $this->asStaffMember()->getJson($this->timeApi('settings'))->json('planner_ai_company'));
        // None at all is a choice too.
        $this->asManager()->putJson($this->timeApi('settings/planner_ai_company'), ['value' => ['use' => []]])->assertOk()->assertJsonPath('value.use', []);
        $this->assertSame([], $this->asManager()->getJson($this->timeApi('company'))->json('use'));
    }

    public function test_every_prompt_is_told_the_business_in_one_shape_and_never_a_default_trade(): void
    {
        $this->profile(['shared_fields' => [], 'revision' => 1, 'fields' => ['overview' => 'We engrave metal business cards.', 'offerings' => 'Metal and NFC cards', 'values' => 'Craft first'], 'sources' => [], 'goal_hash' => null]);
        $this->setting('planner_ai_context', json_encode(['about' => 'Two engravers, one packer.', 'rules' => 'No rush orders after 16:00', 'goals' => 'Ship the same day']));
        $this->setting('planner_type_notes', json_encode(['Production' => ['notes' => 'Engraving and finishing', 'typical_minutes' => 45, 'best_time' => 'morning']]));
        // An organisation that never chose its trade is not called a hotel.
        DB::table('organizations')->where('id', $this->org->id)->update(['industry' => null]);

        $this->claudeReplies([['text' => 'All clear.']]);
        $this->asManager()->postJson($this->timeApi('assistant'), ['messages' => [['role' => 'user', 'content' => 'How is today?']], 'lang' => 'en'])->assertOk()->assertJsonPath('reply', 'All clear.');
        $asked = $this->sent()[0];
        $this->assertStringContainsString('planning assistant of HexaTech Time Planner for Card Works.', $asked);
        $this->assertStringContainsString('\"organisation\":\"Harbour Clinic\"', $asked);
        $this->assertStringContainsString('\"company\":{\"overview\":\"We engrave metal business cards.\",\"offerings\":\"Metal and NFC cards\"}', $asked, 'the fields the planner reads, and only those');
        $this->assertStringNotContainsString('Craft first', $asked);
        $this->assertStringContainsString('\"rules\":\"No rush orders after 16:00\"', $asked);
        $this->assertStringContainsString('\"type_notes\":{\"Production\":{\"notes\":\"Engraving and finishing\",\"typical_minutes\":45,\"best_time\":\"morning\"}}', $asked);
        $this->assertStringNotContainsStringIgnoringCase('hotel', $asked);
        $this->assertStringNotContainsString('venue', $asked);
        $this->assertStringNotContainsString('\"kind\"', $asked);

    }

    public function test_a_days_plan_is_told_the_same_business_with_the_trade_the_organisation_chose(): void
    {
        $this->profile(['shared_fields' => [], 'revision' => 1, 'fields' => ['overview' => 'We engrave metal business cards.', 'values' => 'Craft first'], 'sources' => [], 'goal_hash' => null]);
        $this->setting('planner_ai_context', json_encode(['about' => 'Two engravers, one packer.', 'rules' => 'No rush orders after 16:00', 'goals' => 'Ship the same day']));
        // The trade an organisation chose is said in words; the planner's own choice of fields is kept.
        DB::table('organizations')->where('id', $this->org->id)->update(['industry' => 'real_estate']);
        $this->setting('planner_ai_company', json_encode(['use' => ['values']]));
        $this->task(['title' => 'Engrave order 12', 'task_group' => 'Production', 'duration_minutes' => 30]);
        $this->claudeAnswers('propose_day_plan', ['summary' => 'Fine', 'proposals' => []]);

        $this->asManager()->postJson($this->timeApi('plan'), ['date' => '2026-11-04', 'scope' => 'team'])->assertOk();
        $plan = $this->sent()[0];
        $this->assertStringContainsString('\"business\":{\"name\":\"Card Works\",\"organisation\":\"Harbour Clinic\",\"kind\":\"real estate\",\"company\":{\"values\":\"Craft first\"},\"about\":\"Two engravers, one packer.\",\"rules\":\"No rush orders after 16:00\",\"goals\":\"Ship the same day\"}', $plan);
        $this->assertStringContainsString('`business.rules`', $plan, 'the prompt names the path the facts use');
    }

    public function test_what_content_knows_stands_in_until_someone_types_the_profile(): void
    {
        foreach (['2026_07_08_000000_create_content_planner_tables', '2026_07_08_200000_upgrade_content_planner_tables', '2026_10_15_100100_create_content_planner_snippets_table'] as $migration) {
            if (!\Illuminate\Support\Facades\Schema::hasTable('content_planner_snippets')) {
                (require database_path("migrations/{$migration}.php"))->up();
            }
        }
        $this->org->setWorkspace('content', true);
        DB::table('content_planner_profiles')->insert(['organization_id' => $this->org->id, 'brand_id' => $this->brandId, 'name' => 'Card Works', 'brand_summary' => 'Cards that last.', 'usp' => 'Metal, not paper', 'created_at' => now(), 'updated_at' => now()]);

        $read = $this->asManager()->getJson($this->timeApi('company'))->assertOk()->json();
        $overview = collect($read['fields'])->firstWhere('key', 'overview');
        $this->assertSame(['Cards that last.', 'content'], [$overview['value'], $overview['from']]);
        $this->assertContains('content', $read['tools']);
        // Typed in the planner, it is the shared profile's own, for every tool.
        $this->asManager()->putJson($this->timeApi('company'), ['revision' => 0, 'fields' => ['overview' => 'We engrave cards.']])->assertOk();
        $this->assertSame('own', collect($this->asManager()->getJson($this->timeApi('company'))->json('fields'))->firstWhere('key', 'overview')['from']);
    }

    public function test_a_tool_call_the_assistant_cannot_read_is_answered_and_the_turn_goes_on(): void
    {
        $this->claudeReplies([
            ['tool' => 'get_day', 'input' => ['date' => ['2026-11-04', '2026-11-05']]],
            ['text' => 'Here is the day.'],
        ]);
        $this->asManager()->postJson($this->timeApi('assistant'), ['messages' => [['role' => 'user', 'content' => 'Show two days']], 'lang' => 'en'])
            ->assertOk()->assertJsonPath('reply', 'Here is the day.');
        $this->assertStringContainsString('could not be read', $this->sent()[1]);
    }

    public function test_the_business_draft_is_what_only_the_planner_needs_and_its_spend_is_recorded(): void
    {
        $this->profile(['shared_fields' => [], 'revision' => 1, 'fields' => ['overview' => 'We engrave metal business cards.'], 'sources' => [], 'goal_hash' => null]);
        $this->setting('planner_ai_context', json_encode(['about' => '', 'rules' => 'Proofs before engraving', 'goals' => '']));
        $this->claudeAnswers('save_drafts', ['about' => ' Two shifts. ', 'rules' => "Proofs before engraving\nPack before 16:00", 'goals' => 'Same-day dispatch', 'extra' => 'x']);

        $this->asStaffMember()->postJson($this->timeApi('coach/draft'), ['kind' => 'business'])->assertStatus(403);
        $draft = $this->asManager()->postJson($this->timeApi('coach/draft'), ['kind' => 'business'])->assertOk()->json();
        $this->assertSame(['kind' => 'business', 'context' => ['about' => 'Two shifts.', 'rules' => "Proofs before engraving\nPack before 16:00", 'goals' => 'Same-day dispatch']], $draft);
        $asked = collect($this->sent())->last();
        $this->assertStringContainsString('\"company\":{\"overview\":\"We engrave metal business cards.\"}', $asked);
        $this->assertStringContainsString('\"now\":{\"about\":\"\",\"rules\":\"Proofs before engraving\",\"goals\":\"\"}', $asked, 'what the manager already wrote is handed over to be kept');
        $this->assertStringContainsString('do not repeat', $asked);
        $this->assertDatabaseHas('ai_usage_logs', ['organization_id' => $this->org->id, 'feature' => 'time_draft']);
        // Nothing was saved: a person reviews the draft.
        $this->assertSame(['about' => '', 'rules' => 'Proofs before engraving', 'goals' => ''], $this->asManager()->getJson($this->timeApi('settings'))->json('planner_ai_context'));
    }

    public function test_a_provider_failure_is_said_in_our_words(): void
    {
        Http::fake(['api.anthropic.com/*' => Http::response(['type' => 'error', 'error' => ['type' => 'overloaded_error', 'message' => 'Overloaded']], 529)]);
        $this->asManager()->postJson($this->timeApi('assistant'), ['messages' => [['role' => 'user', 'content' => 'Plan tomorrow']], 'lang' => 'en'])
            ->assertStatus(502)->assertJsonPath('error', 'ai_failed');
        $this->asManager()->postJson($this->timeApi('coach/draft'), ['kind' => 'types'])->assertStatus(502)->assertJsonPath('error', 'ai_failed');
    }

    public function test_two_organisations_each_keep_a_note_for_the_same_day(): void
    {
        $other = Organization::create(['name' => 'Other House', 'slug' => 'org-' . uniqid('', true)]);
        DB::table('planner_day_notes')->insert(['organization_id' => $other->id, 'note_date' => '2026-11-04', 'note_text' => 'Theirs', 'created_at' => now(), 'updated_at' => now()]);

        $this->asManager()->postJson(rtrim((string) config('app.url'), '/') . '/api/v1/admin/planner/day-note?brand_id=all', ['note_date' => '2026-11-04', 'note_text' => 'Ours'])->assertSuccessful();
        $this->assertSame('Ours', DB::table('planner_day_notes')->where('organization_id', $this->org->id)->value('note_text'));
        $this->assertSame('Theirs', DB::table('planner_day_notes')->where('organization_id', $other->id)->value('note_text'));
        $this->assertSame(2, DB::table('planner_day_notes')->count());
    }
}
