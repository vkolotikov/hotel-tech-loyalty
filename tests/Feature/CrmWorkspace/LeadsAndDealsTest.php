<?php

namespace Tests\Feature\CrmWorkspace;

use App\Services\Crm\EuroReferenceRates;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Tests\Concerns\SetsUpCrmWorkspace;
use Tests\TestCase;

/**
 * The full admin's lead endpoints the CRM works on (2026-11-08): the list sorts only by real columns; bulk status
 * changes move the stage too; a new lead lands in the default pipeline; follow-up days are the venue's; the deals'
 * `total` counts deals only. The clock: Wednesday 4 November 2026, 12:00 in Riga (10:00 UTC).
 */
class LeadsAndDealsTest extends TestCase
{
    use DatabaseTransactions, SetsUpCrmWorkspace;

    private int $pipeline;

    /** @var array<string, int> */
    private array $stages = [];

    public function test_reviewed_mail_capture_only_fills_empty_contact_details_on_the_matching_address(): void
    {
        $lead = $this->lead([]);
        $guest = DB::table('inquiries')->where('id', $lead)->value('guest_id');
        DB::table('guests')->where('id', $guest)->update(['email' => 'known@example.test', 'phone' => 'Existing phone']);
        $input = ['guest_id' => $guest, 'notes' => 'Reviewed summary', 'captured_contact' => [
            'email' => 'known@example.test', 'phone' => 'Another phone', 'company' => 'Sample Studio']];
        $this->asStaffMember()->postJson($this->adminApi('inquiries'), $input)->assertCreated();
        $this->assertDatabaseHas('guests', ['id' => $guest, 'company' => 'Sample Studio', 'phone' => 'Existing phone']);
        DB::table('guests')->where('id', $guest)->update(['phone' => null]);
        $input['captured_contact']['phone'] = '+371 2000 0000';
        $this->postJson($this->adminApi('inquiries'), $input)->assertCreated();
        $this->assertDatabaseHas('guests', ['id' => $guest, 'phone_key' => \App\Models\Guest::normalizePhoneKey('+371 2000 0000')]);
        $before = DB::table('inquiries')->count();
        $input['captured_contact']['email'] = 'changed@example.test';
        $this->postJson($this->adminApi('inquiries'), $input)->assertConflict();
        $this->assertSame($before, DB::table('inquiries')->count());
    }

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpCrmWorkspace();
        $this->setUpCrmPresetSchema();
        $this->setUpRealtimeEventsSchema();
        $this->widenTables();
        if (!Schema::hasColumn('inquiries', 'deal_product')) {
            (require database_path('migrations/2026_12_14_100000_add_deal_payment_sources.php'))->up();
        }

        $this->pipeline = DB::table('pipelines')->insertGetId(['organization_id' => $this->org->id, 'name' => 'Sales', 'slug' => 'sales', 'is_default' => true, 'created_at' => now(), 'updated_at' => now()]);
        foreach ([['New', 'open', 1], ['Contacted', 'open', 2], ['Booked', 'won', 3], ['Gone', 'lost', 4]] as [$name, $kind, $order]) {
            $this->stages[$name] = DB::table('pipeline_stages')->insertGetId(['organization_id' => $this->org->id, 'pipeline_id' => $this->pipeline, 'name' => $name, 'slug' => strtolower($name), 'kind' => $kind, 'sort_order' => $order, 'created_at' => now(), 'updated_at' => now()]);
        }
    }

    public function test_deal_price_and_product_can_be_set_together_without_losing_payments_or_overwriting_newer_prices(): void
    {
        $id = $this->lead(['status'=>'Confirmed','total_value'=>null]);
        $url = $this->adminApi("deals/$id/payment");
        $input = ['deal_product'=>'Presentation boxes','total_value'=>240.50,'currency'=>'GBP','previous_value'=>null];
        $this->asStaffMember()->patchJson($url, $input)->assertOk();
        $this->assertDatabaseHas('inquiries', ['id'=>$id, 'deal_product'=>'Presentation boxes', 'currency'=>'GBP','total_value'=>240.5]);
        $this->patchJson($url, $input)->assertConflict();
        $this->patchJson($url, ['paid_amount'=>50,'payment_status'=>'partial'])->assertOk();
        $this->patchJson($url, ['total_value'=>45])->assertUnprocessable();
        $this->patchJson($url, ['total_value'=>90,'currency'=>'EUR'])->assertUnprocessable();
        $this->patchJson($url, ['total_value'=>90,'currency'=>'GBP','previous_value'=>240.5])->assertOk();
        $this->assertDatabaseHas('inquiries', ['id'=>$id, 'paid_amount'=>50,'total_value'=>90]);
        DB::table('inquiries')->where('id', $id)->update(['builder_paid_at'=>now(),'paid_amount'=>90,'payment_status'=>'paid']);
        $this->patchJson($url, ['total_value'=>91])->assertConflict();
        $this->putJson($this->adminApi("inquiries/$id"), ['total_value'=>91])->assertConflict();
        $this->patchJson($url, ['paid_amount'=>0])->assertConflict();
        $this->patchJson($url, ['deal_product'=>'Boxes'])->assertOk();
    }

    public function test_workflow_keys_survive_renames_and_reordering_and_cannot_be_removed_while_used(): void
    {
        $url = $this->adminApi('crm-settings/deal_steps');
        $defaults = $this->asManager()->getJson($this->adminApi('crm-settings'))->assertOk()->json('deal_steps');
        $custom = ['key' => 'step_1234567890abcdef', 'label' => 'Quality check'];
        $steps = [$custom, ['key' => 'design_needed', 'label' => 'Prepare order']];
        $body = ['previous' => $defaults, 'steps' => $steps];
        $this->asStaffMember()->putJson($url, $body)->assertForbidden();
        $this->asManager()->putJson($url, $body)->assertOk()->assertJsonPath('0.label', 'Quality check');
        $this->putJson($url, $body)->assertConflict();
        $id = $this->lead(['status' => 'Confirmed']);
        $this->asStaffMember()->patchJson($this->adminApi("deals/$id/stage"), ['stage' => $custom['key']])->assertOk();
        $this->patchJson($this->adminApi("deals/$id/stage"), ['stage' => 'design_sent'])->assertUnprocessable();
        $this->getJson($this->adminApi('deals?focus=active&stage='.$custom['key']))->assertOk()->assertJsonPath('data.0.id', $id);
        $this->getJson($this->adminApi('deals/kpis'))->assertOk()->assertJsonPath('step_counts.'.$custom['key'], 1);
        $this->asManager()->putJson($url, ['previous' => $steps, 'steps' => [$steps[1]]])->assertUnprocessable()->assertJsonValidationErrors('in_use');
        $updated = [$steps[1], ['key' => $custom['key'], 'label' => 'Inspect']];
        $this->putJson($url, ['previous' => $steps, 'steps' => $updated])->assertOk();
        $this->assertSame($custom['key'], $this->row($id)->fulfillment_stage);
    }

    public function test_deal_fields_can_share_a_name_with_lead_fields_and_keep_separate_values(): void
    {
        $field = ['label' => 'Quantity', 'type' => 'number', 'required' => true, 'is_active' => true, 'show_in_list' => true];
        $this->asManager()->postJson($this->adminApi('custom-fields'), $field + ['entity' => 'deal'])->assertCreated();
        $id = $this->lead(['custom_data' => json_encode(['quantity' => 3])]);
        $this->asStaffMember()->postJson($this->adminApi("inquiries/$id/won"), ['deal_custom_data' => []])->assertUnprocessable();
        $this->postJson($this->adminApi("inquiries/$id/won"), ['deal_custom_data' => ['quantity' => 12]])->assertOk();
        $this->patchJson($this->adminApi("deals/$id/fields"), ['custom_data' => ['quantity' => 15]])->assertOk()->assertJsonPath('deal_custom_data.quantity', 15);
        $this->getJson($this->adminApi('deals'))->assertOk()->assertJsonPath('data.0.deal_custom_data.quantity', 15)->assertJsonPath('data.0.custom_data.quantity', 3);
    }

    public function test_deal_sort_direction_and_step_visibility_apply_before_pagination(): void
    {
        $a = $this->lead(['status' => 'Confirmed', 'total_value' => 10], 'Alpha');
        $b = $this->lead(['fulfillment_stage' => 'design_needed', 'total_value' => 20], 'Bravo');
        $c = $this->lead(['fulfillment_stage' => 'design_sent', 'total_value' => null], 'Charlie');
        $read = fn ($query) => $this->asStaffMember()->getJson($this->adminApi("deals?focus=active&$query"))->assertOk()->json('data');
        $this->assertSame([$a, $b, $c], array_column($read('sort=amount&direction=asc'), 'id'));
        $this->assertSame([$b, $a, $c], array_column($read('sort=amount&direction=desc'), 'id'));
        $this->assertSame($b, $read('sort=name&direction=desc&hidden_steps=design_sent&per_page=1')[0]['id']);
        $this->assertSame([$c], array_column($read('hidden_steps=design_needed,unstarted'), 'id'));
    }

    public function test_recent_orders_allow_custom_enquiry_types_clearing_and_an_explicit_currency(): void
    {
        $id = $this->lead(['inquiry_type' => 'Room Reservation']);
        $url = $this->adminApi('inquiries/'.$id);
        $this->asStaffMember()->putJson($url, ['inquiry_type' => 'Bespoke production'])->assertOk()->assertJsonPath('inquiry_type', 'Bespoke production');
        $this->putJson($url, ['inquiry_type' => null, 'currency' => 'EUR', 'total_value' => 78.5])->assertOk()->assertJsonPath('inquiry_type', null)->assertJsonPath('value_currency', 'EUR');
        $this->putJson($url, ['currency' => 'XXX', 'total_value' => 78.5])->assertUnprocessable();
    }

    public function test_emptying_a_field_the_table_requires_keeps_its_value_and_never_fails_the_save(): void
    {
        // Nightwatch, 26 November 2026: the lead form sent `inquiry_type: null` and the save answered 500 eleven times
        // in two hours (a NOT NULL column). That column is optional since; these eight are still required, the rules
        // accept null for every one of them, and the same request failed the same way.
        $this->requiredLeadColumns();
        $id = $this->lead(['priority' => 'High', 'num_rooms' => 3, 'num_adults' => 2, 'num_children' => 1,
            'catering_required' => true, 'av_required' => true]);
        $url = $this->adminApi('inquiries/'.$id);

        foreach (['priority', 'status', 'num_rooms', 'num_adults', 'num_children', 'catering_required', 'av_required', 'next_task_completed'] as $field) {
            $this->asStaffMember()->putJson($url, [$field => null])->assertOk();
        }
        // Emptied together with a real change, as the form sends it: the change is saved.
        $this->putJson($url, ['priority' => null, 'num_rooms' => null, 'notes' => 'Called back'])->assertOk()->assertJsonPath('notes', 'Called back');

        $row = DB::table('inquiries')->where('id', $id)->first();
        $this->assertSame(['High', 'New', 3, 2, 1], [$row->priority, $row->status, (int) $row->num_rooms, (int) $row->num_adults, (int) $row->num_children]);
        $this->assertTrue((bool) $row->catering_required && (bool) $row->av_required);
        $this->assertFalse((bool) $row->next_task_completed);
    }

    public function test_a_new_lead_sent_with_empty_required_fields_gets_the_tables_own_defaults(): void
    {
        $this->requiredLeadColumns();
        $guest = DB::table('inquiries')->where('id', $this->lead())->value('guest_id');

        $id = $this->asStaffMember()->postJson($this->adminApi('inquiries'), ['guest_id' => $guest, 'priority' => null, 'status' => null,
            'num_rooms' => null, 'num_adults' => null, 'num_children' => null, 'catering_required' => null, 'av_required' => null])
            ->assertCreated()->json('id');

        $row = DB::table('inquiries')->where('id', $id)->first();
        $this->assertSame([1, 1, 0], [(int) $row->num_rooms, (int) $row->num_adults, (int) $row->num_children]);
        $this->assertFalse((bool) $row->catering_required);
        // The stage and the priority have their defaults in production's table; the tests' SQLite table has none.
        if (DB::connection()->getDriverName() === 'pgsql') {
            $this->assertSame(['New', 'Medium'], [$row->status, $row->priority]);
        }
    }

    /** The columns production's table requires, on the tests' own schema too (SQLite then refuses a null as PostgreSQL does). */
    private function requiredLeadColumns(): void
    {
        foreach ([
            'num_rooms' => fn ($t) => $t->integer('num_rooms')->default(1),
            'num_adults' => fn ($t) => $t->integer('num_adults')->default(1),
            'num_children' => fn ($t) => $t->integer('num_children')->default(0),
            'catering_required' => fn ($t) => $t->boolean('catering_required')->default(false),
            'av_required' => fn ($t) => $t->boolean('av_required')->default(false),
            'notes' => fn ($t) => $t->text('notes')->nullable(),
        ] as $column => $add) {
            if (!Schema::hasColumn('inquiries', $column)) {
                Schema::table('inquiries', $add);
            }
        }
    }

    public function test_open_value_handles_missing_rates_and_uses_the_venues_currency_for_unlabelled_venue_amounts(): void
    {
        config(['cache.shared' => 'array']);
        Http::fake([EuroReferenceRates::URL => Http::response('', 503)]);
        $this->org->forceFill(['currency' => 'CAD'])->saveQuietly();
        $this->lead(['total_value' => '150', 'currency' => 'GBP']);
        $url = $this->adminApi('inquiries/kpis');
        $this->asStaffMember()->getJson($url)->assertOk()->assertJsonPath('open_value.amount', null)
            ->assertJsonPath('open_value.missing_rate', 1)->assertJsonPath('open_value.groups.0.included', false);
        $this->lead(['total_value' => 90]);
        $this->getJson($url)->assertOk()->assertJsonPath('open_value.currency', 'CAD')->assertJsonPath('open_value.amount', '90.00')
            ->assertJsonPath('open_value.converted', false)->assertJsonPath('open_value.missing_currency', 0);
        Http::assertSentCount(1);
    }

    public function test_row_headers_order_the_entire_result_before_pagination(): void
    {
        $z = $this->lead(['pipeline_stage_id' => $this->stages['Booked'], 'phone_calls_made' => 2, 'assigned_to' => 'Anna'], 'zeta');
        $a = $this->lead(['pipeline_stage_id' => $this->stages['Contacted'], 'emails_sent' => 4], 'Alba');
        $this->asStaffMember();
        foreach (['lead_name' => $a, 'stage_name' => $z, 'touch_count' => $z] as $sort => $first) {
            $url = $this->adminApi('inquiries?per_page=1&sort='.$sort);
            $this->getJson($url.'&dir=asc')->assertOk()->assertJsonPath('data.0.id', $first);
            $last = $first === $a ? $z : $a;
            $this->getJson($url.'&dir=asc&page=2')->assertOk()->assertJsonPath('data.0.id', $last);
            $this->getJson($url.'&dir=desc')->assertOk()->assertJsonPath('data.0.id', $last);
        }
    }

    private function widenTables(): void
    {
        foreach ([
            'mobile' => fn ($t) => $t->string('mobile')->nullable(),
            'phone_key' => fn ($t) => $t->string('phone_key')->nullable(),
            'vip_level' => fn ($t) => $t->string('vip_level')->nullable(),
            'nationality' => fn ($t) => $t->string('nationality')->nullable(),
        ] as $column => $add) {
            if (!Schema::hasColumn('guests', $column)) {
                Schema::table('guests', $add);
            }
        }
        foreach ([
            'notes' => fn ($t) => $t->text('notes')->nullable(),
            'priority' => fn ($t) => $t->string('priority', 20)->nullable(),
            'inquiry_type' => fn ($t) => $t->string('inquiry_type', 50)->nullable(),
            'property_id' => fn ($t) => $t->unsignedBigInteger('property_id')->nullable(),
            'corporate_account_id' => fn ($t) => $t->unsignedBigInteger('corporate_account_id')->nullable(),
            'event_name' => fn ($t) => $t->string('event_name')->nullable(),
            'room_type_requested' => fn ($t) => $t->string('room_type_requested')->nullable(),
            'check_in' => fn ($t) => $t->date('check_in')->nullable(),
            'check_out' => fn ($t) => $t->date('check_out')->nullable(),
            'lost_reason_id' => fn ($t) => $t->unsignedBigInteger('lost_reason_id')->nullable(),
            'ai_win_probability' => fn ($t) => $t->integer('ai_win_probability')->nullable(),
            'emails_sent' => fn ($t) => $t->integer('emails_sent')->default(0),
            'phone_calls_made' => fn ($t) => $t->integer('phone_calls_made')->default(0),
            'last_contacted_at' => fn ($t) => $t->date('last_contacted_at')->nullable(),
            'deal_custom_data' => fn ($t) => $t->json('deal_custom_data')->nullable(),
            'custom_data' => fn ($t) => $t->text('custom_data')->nullable(),
            'fulfillment_started_at' => fn ($t) => $t->timestamp('fulfillment_started_at')->nullable(),
            'paid_amount' => fn ($t) => $t->decimal('paid_amount', 12, 2)->nullable(),
            'qbo_payment_status' => fn ($t) => $t->string('qbo_payment_status', 20)->nullable(),
            'fulfillment_stage' => fn ($t) => $t->string('fulfillment_stage', 32)->nullable(),
            'fulfillment_completed_at' => fn ($t) => $t->timestamp('fulfillment_completed_at')->nullable(),
            'payment_status' => fn ($t) => $t->string('payment_status', 32)->nullable(),
        ] as $column => $add) {
            if (!Schema::hasColumn('inquiries', $column)) {
                Schema::table('inquiries', $add);
            }
        }
        foreach ([
            'num_nights' => fn ($t) => $t->integer('num_nights')->nullable(),
            'num_rooms' => fn ($t) => $t->integer('num_rooms')->default(1),
            'num_adults' => fn ($t) => $t->integer('num_adults')->default(1),
            'num_children' => fn ($t) => $t->integer('num_children')->default(0),
            'rate_offered' => fn ($t) => $t->decimal('rate_offered', 10, 2)->nullable(),
            'special_requests' => fn ($t) => $t->text('special_requests')->nullable(),
        ] as $column => $add) {
            if (!Schema::hasColumn('inquiries', $column)) {
                Schema::table('inquiries', $add);
            }
        }
        // The timeline and the draft reservation a lead closed as won gets (production's columns and nullability).
        if (!Schema::hasTable('activities')) {
            Schema::create('activities', fn ($t) => [$t->bigIncrements('id'), $t->unsignedBigInteger('organization_id'), $t->unsignedBigInteger('brand_id')->nullable(),
                $t->unsignedBigInteger('inquiry_id')->nullable(), $t->unsignedBigInteger('guest_id')->nullable(), $t->unsignedBigInteger('corporate_account_id')->nullable(),
                $t->string('type', 32), $t->string('direction', 16)->nullable(), $t->string('subject')->nullable(), $t->text('body')->nullable(),
                $t->integer('duration_minutes')->nullable(), $t->text('metadata')->nullable(), $t->unsignedBigInteger('created_by')->nullable(),
                $t->timestamp('occurred_at')->nullable(), $t->timestamps()]);
        }
        if (!Schema::hasTable('reservations')) {
            Schema::create('reservations', fn ($t) => [$t->bigIncrements('id'), $t->unsignedBigInteger('organization_id')->nullable(), $t->unsignedBigInteger('brand_id')->nullable(),
                $t->unsignedBigInteger('guest_id'), $t->unsignedBigInteger('inquiry_id')->nullable(), $t->unsignedBigInteger('corporate_account_id')->nullable(),
                $t->unsignedBigInteger('property_id'), $t->string('confirmation_no', 50)->nullable(), $t->date('check_in'), $t->date('check_out'),
                $t->integer('num_nights')->nullable(), $t->integer('num_rooms')->default(1), $t->integer('num_adults')->default(1), $t->integer('num_children')->default(0),
                $t->string('room_type', 100)->nullable(), $t->decimal('rate_per_night', 10, 2)->nullable(), $t->decimal('total_amount', 12, 2)->nullable(),
                $t->string('payment_status', 30)->default('Pending'), $t->string('status', 30)->default('Confirmed'), $t->string('source', 100)->nullable(),
                $t->text('special_requests')->nullable(), $t->timestamps()]);
        }
        if (!Schema::hasTable('properties')) {
            Schema::create('properties', fn ($t) => [$t->bigIncrements('id'), $t->unsignedBigInteger('organization_id')->nullable(), $t->string('name'), $t->string('code')->nullable(), $t->timestamps()]);
        }
        if (!Schema::hasTable('corporate_accounts')) {
            Schema::create('corporate_accounts', fn ($t) => [$t->bigIncrements('id'), $t->unsignedBigInteger('organization_id')->nullable(), $t->string('company_name'), $t->timestamps()]);
        }
    }

    private function row(int $lead): object
    {
        return DB::table('inquiries')->where('id', $lead)->first();
    }

    public function test_the_list_sorts_by_real_columns_only(): void
    {
        $small = $this->lead(['total_value' => 100, 'pipeline_id' => $this->pipeline], 'Small');
        $large = $this->lead(['total_value' => 900, 'pipeline_id' => $this->pipeline], 'Large');

        $ids = fn (string $query) => collect($this->asStaffMember()->getJson($this->adminApi("inquiries?{$query}"))->assertOk()->json('data'))->pluck('id')->all();
        $this->assertSame([$large, $small], $ids('sort=total_value&dir=desc'));
        $this->assertSame([$small, $large], $ids('sort=total_value&dir=asc'));
        // Names the table lacks fall back to the newest first instead of a database error.
        foreach (['value_estimated', 'guest_name', 'win_probability'] as $missing) {
            $this->asStaffMember()->getJson($this->adminApi("inquiries?sort={$missing}"))->assertOk();
        }
    }

    public function test_leads_without_a_value_come_last_in_either_direction(): void
    {
        $none = $this->lead(['total_value' => null], 'No value');
        $small = $this->lead(['total_value' => 100], 'Small');
        $large = $this->lead(['total_value' => 900], 'Large');

        $ids = fn (string $dir) => collect($this->asStaffMember()->getJson($this->adminApi("inquiries?sort=total_value&dir={$dir}"))->assertOk()->json('data'))->pluck('id')->all();
        $this->assertSame([$large, $small, $none], $ids('desc'));
        $this->assertSame([$small, $large, $none], $ids('asc'));
    }

    public function test_bulk_status_changes_move_the_stage_of_the_leads_pipeline(): void
    {
        $a = $this->lead(['pipeline_id' => $this->pipeline, 'pipeline_stage_id' => $this->stages['New']]);
        $b = $this->lead(['pipeline_id' => $this->pipeline, 'pipeline_stage_id' => $this->stages['New']], 'Grace Hopper');
        $loose = $this->lead([], 'No Pipeline');
        $bulk = fn (string $action, ?string $value = null) => $this->asStaffMember()
            ->postJson($this->adminApi('inquiries/bulk'), ['ids' => [$a, $b, $loose], 'action' => $action, 'value' => $value])->assertOk();

        $bulk('set_status', 'Contacted');
        $this->assertSame(['Contacted', $this->stages['Contacted']], [$this->row($a)->status, (int) $this->row($a)->pipeline_stage_id]);

        $bulk('mark_won');
        $this->assertSame(['Confirmed', $this->stages['Booked']], [$this->row($b)->status, (int) $this->row($b)->pipeline_stage_id]);

        $bulk('mark_lost');
        $this->assertSame(['Lost', $this->stages['Gone']], [$this->row($a)->status, (int) $this->row($a)->pipeline_stage_id]);
        $this->assertSame(['Lost', null], [$this->row($loose)->status, $this->row($loose)->pipeline_stage_id], 'a lead without a pipeline keeps none');
    }

    public function test_bulk_won_closes_each_lead_as_marking_one_won_does(): void
    {
        $property = DB::table('properties')->insertGetId(['organization_id' => $this->org->id, 'name' => 'Harbour House', 'code' => 'HBR', 'created_at' => now(), 'updated_at' => now()]);
        $stay = $this->lead(['pipeline_id' => $this->pipeline, 'pipeline_stage_id' => $this->stages['New'], 'property_id' => $property,
            'check_in' => '2026-12-01', 'check_out' => '2026-12-04', 'num_nights' => 3, 'total_value' => 600], 'Stay Guest');
        $plain = $this->lead(['pipeline_id' => $this->pipeline, 'pipeline_stage_id' => $this->stages['Contacted']], 'Plain Lead');

        $this->asStaffMember()->postJson($this->adminApi('inquiries/bulk'), ['ids' => [$stay, $plain], 'action' => 'mark_won'])
            ->assertOk()->assertJsonPath('updated', 2);

        foreach ([$stay, $plain] as $lead) {
            $this->assertSame(['Confirmed', $this->stages['Booked']], [$this->row($lead)->status, (int) $this->row($lead)->pipeline_stage_id]);
            $this->assertSame(1, DB::table('activities')->where('inquiry_id', $lead)->where('subject', 'Marked Won')->count(), 'the timeline says it was won');
        }
        // The lead with a property and dates has its draft reservation, as `/won` makes one; the other has none.
        $this->assertSame(['HBR-' . str_pad((string) $stay, 5, '0', STR_PAD_LEFT), '2026-12-01'],
            [DB::table('reservations')->where('inquiry_id', $stay)->value('confirmation_no'), substr((string) DB::table('reservations')->where('inquiry_id', $stay)->value('check_in'), 0, 10)]);
        $this->assertSame(0, DB::table('reservations')->where('inquiry_id', $plain)->count());

        // Won again: no second reservation.
        $this->asStaffMember()->postJson($this->adminApi('inquiries/bulk'), ['ids' => [$stay], 'action' => 'mark_won'])->assertOk();
        $this->assertSame(1, DB::table('reservations')->where('inquiry_id', $stay)->count());
    }

    public function test_the_list_shows_the_leads_nobody_owns(): void
    {
        $nobody = $this->lead(['assigned_to' => null], 'Nobody');
        $empty = $this->lead(['assigned_to' => ''], 'Empty');
        $this->lead(['assigned_to' => 'Anna'], 'Annas');

        $ids = fn (string $query) => collect($this->asStaffMember()->getJson($this->adminApi("inquiries?{$query}"))->assertOk()->json('data'))->pluck('id')->sort()->values()->all();
        $this->assertSame([$nobody, $empty], $ids('unassigned=1'));
        $this->assertCount(3, $ids('unassigned=0'));
    }

    public function test_the_deals_figures_count_the_awaiting_payment_step_itself(): void
    {
        $this->lead(['status' => 'Confirmed', 'fulfillment_stage' => 'payment_pending', 'total_value' => 200, 'payment_status' => 'pending']);
        $this->lead(['status' => 'Confirmed', 'fulfillment_stage' => 'in_production', 'total_value' => 300, 'payment_status' => 'partial']);

        $kpis = $this->asStaffMember()->getJson($this->adminApi('deals/kpis'))->assertOk()->json();
        // Not paid in full: both; the step "Awaiting payment", what `?stage=payment_pending` lists: one.
        $this->assertSame(2, $kpis['awaiting_payment']['count']);
        $this->assertSame([1, 200], [$kpis['payment_pending']['count'], (int) $kpis['payment_pending']['value']]);
    }

    public function test_a_new_lead_goes_into_the_default_pipeline(): void
    {
        $guest = DB::table('guests')->insertGetId(['organization_id' => $this->org->id, 'full_name' => 'Ada', 'created_at' => now(), 'updated_at' => now()]);

        $matching = $this->asStaffMember()->postJson($this->adminApi('inquiries'), ['guest_id' => $guest, 'status' => 'Contacted'])->assertCreated()->json('id');
        $this->assertSame([$this->pipeline, $this->stages['Contacted'], 'Contacted'], [(int) $this->row($matching)->pipeline_id, (int) $this->row($matching)->pipeline_stage_id, $this->row($matching)->status]);

        $unknown = $this->asStaffMember()->postJson($this->adminApi('inquiries'), ['guest_id' => $guest, 'status' => 'Waiting for the board'])->assertCreated()->json('id');
        $this->assertSame([$this->stages['New'], 'Waiting for the board'], [(int) $this->row($unknown)->pipeline_stage_id, $this->row($unknown)->status]);

        $none = $this->asStaffMember()->postJson($this->adminApi('inquiries'), ['guest_id' => $guest])->assertCreated()->json('id');
        $this->assertSame([$this->stages['New'], 'New'], [(int) $this->row($none)->pipeline_stage_id, $this->row($none)->status]);
    }

    public function test_follow_up_days_are_the_venues(): void
    {
        // 00:30 on Thursday in Riga is 22:30 on Wednesday in UTC: the venue's day is already Thursday.
        $this->travelTo(\Carbon\CarbonImmutable::parse('2026-11-04 22:30:00'));
        $thursday = $this->lead(['next_task_due' => '2026-11-05'], 'Due Thursday');
        $wednesday = $this->lead(['next_task_due' => '2026-11-04'], 'Due Wednesday');

        $ids = fn (string $filter) => collect($this->asStaffMember()->getJson($this->adminApi("inquiries?task_due={$filter}"))->assertOk()->json('data'))->pluck('id')->all();
        $this->assertSame([$thursday], $ids('today'));
        $this->assertSame([$wednesday], $ids('overdue'));

        $kpis = $this->asStaffMember()->getJson($this->adminApi('inquiries/kpis'))->assertOk()->json();
        $this->assertSame([1, 1], [$kpis['due_today'], $kpis['overdue']]);
        $today = $this->asStaffMember()->getJson($this->adminApi('inquiries/today'))->assertOk()->json();
        $this->assertSame(['2026-11-05', 1, 1], [$today['date'], $today['today']['count'], $today['overdue']['count']]);
    }

    public function test_the_created_date_filters_are_the_venues_days(): void
    {
        // 00:30 on 5 November in Riga is 22:30 on the 4th in UTC; 23:30 on the 5th in Riga is 21:30 UTC.
        $early = $this->lead(['created_at' => '2026-11-04 22:30:00'], 'Early on the fifth');
        $late = $this->lead(['created_at' => '2026-11-05 21:30:00'], 'Late on the fifth');
        $sixth = $this->lead(['created_at' => '2026-11-05 22:30:00'], 'Early on the sixth');

        $ids = fn (string $query) => collect($this->asStaffMember()->getJson($this->adminApi("inquiries?{$query}"))->assertOk()->json('data'))->pluck('id')->sort()->values()->all();
        $this->assertSame([$early, $late], $ids('date_from=2026-11-05&date_to=2026-11-05'));
        $this->assertSame([$sixth], $ids('date_from=2026-11-06'));
        $this->assertSame([$early, $late], $ids('date_to=2026-11-05'));
        $this->assertSame([$early, $late, $sixth], $ids('date_from=not-a-day'), 'a value that is not a day is ignored');
    }

    /** The first column of both enquiry and deal CSVs is the record id. */
    private function exportedIds(string $query): array
    {
        $csv = $this->get($this->adminApi('inquiries/export?format=csv&'.$query))->assertOk()->streamedContent();
        $lines = array_slice(preg_split('/\r?\n/', trim($csv)), 1);
        return array_map(fn ($line) => (int) str_getcsv($line, ',', '"', '')[0], $lines);
    }

    public function test_deal_search_filters_and_order_match_the_export_including_legacy_wins(): void
    {
        $fields = ['fulfillment_stage' => 'design_sent', 'payment_status' => 'partial', 'assigned_to' => 'Alex'];
        $first = $this->lead($fields + ['total_value' => 900], 'Birch Press');
        $second = $this->lead($fields + ['status' => 'Confirmed', 'total_value' => 300], 'Birch Works');
        $won = $this->lead(['pipeline_stage_id' => $this->stages['Booked']], 'Birch legacy');
        $this->lead(['payment_status' => 'paid'] + $fields, 'Birch Shop');
        $this->lead(['assigned_to' => 'Pat'] + $fields, 'Birch East');
        $this->lead([], 'Birch open');
        $query = 'stage=design_sent&payment=partial&owner=Alex&search=birch&sort=amount';
        $this->asStaffMember();
        $this->assertSame([$first, $second], collect($this->getJson($this->adminApi('deals?'.$query))->assertOk()->json('data'))->pluck('id')->all());
        $this->assertSame([$first, $second], $this->exportedIds('list=deals&'.$query));
        $this->assertSame([$won], $this->exportedIds('list=deals&search=legacy'));
        $guest = DB::table('inquiries')->where('id', $first)->value('guest_id');
        DB::table('guests')->where('id', $guest)->update(['email' => 'sales@birch.example', 'mobile' => '+44 (7700) 900-123']);
        $lookalike = $this->lead(['status' => 'Confirmed'], 'Other customer');
        DB::table('guests')->where('id', DB::table('inquiries')->where('id', $lookalike)->value('guest_id'))->update(['phone' => '555-2000']);
        $this->getJson($this->adminApi('deals?search=2000%40unrelated.example'))->assertOk()->assertJsonPath('total', 0);
        foreach (['deals', 'inquiries', 'guests'] as $list) {
            foreach (['900123', 'sales%40birch'] as $term) {
                $this->getJson($this->adminApi($list.'?search='.$term))->assertOk()->assertJsonPath('total', 1)
                    ->assertJsonPath('data.0.id', $list === 'guests' ? $guest : $first);
            }
        }
    }

    public function test_bulk_deals_validate_the_whole_selection_before_writing_and_record_each_completion(): void
    {
        $a = $this->lead(['status' => 'Confirmed']);
        $b = $this->lead(['fulfillment_stage' => 'design_needed']);
        $other = DB::table('organizations')->insertGetId(['name' => 'Elsewhere', 'slug' => 'elsewhere-' . uniqid()]);
        $foreign = $this->lead(['status' => 'Confirmed', 'organization_id' => $other, 'brand_id' => null]);
        $closed = $this->lead(['fulfillment_stage' => 'cancelled']);
        $lead = $this->lead([]);
        $url = $this->adminApi('deals/bulk');
        $this->asStaffMember();
        foreach ([$foreign, $closed, $lead] as $unavailable) {
            $this->patchJson($url, ['ids' => [$a, $unavailable], 'action' => 'step', 'value' => 'completed'])
                ->assertConflict()->assertJsonPath('code', 'selection_changed');
        }
        $this->assertDatabaseHas('inquiries', ['id' => $a, 'fulfillment_stage' => null]);
        $this->patchJson($url, ['ids' => [$a, $b], 'action' => 'step', 'value' => 'cancelled'])->assertUnprocessable();
        $this->patchJson($url, ['ids' => [$a, $b], 'action' => 'step', 'value' => 'design_sent'])->assertOk()->assertJsonPath('updated', 2);
        $this->patchJson($url, ['ids' => [$a, $b], 'action' => 'step', 'value' => 'completed'])->assertOk();
        $this->patchJson($url, ['ids' => [$a, $b], 'action' => 'step', 'value' => 'completed'])->assertConflict();
        foreach ([$a, $b] as $id) {
            $this->assertDatabaseHas('inquiries', ['id' => $id, 'fulfillment_stage' => 'completed']);
            $this->assertSame(1, DB::table('activities')->where('inquiry_id', $id)->where('subject', 'Deal completed')->count());
        }
        $this->patchJson($url, ['ids' => [$a, $closed], 'action' => 'owner', 'value' => 'Anna'])->assertOk();
        $this->assertDatabaseHas('inquiries', ['id' => $closed, 'assigned_to' => 'Anna']);
        $this->patchJson($url, ['ids' => [$a, $closed], 'action' => 'owner', 'value' => null])->assertOk();
        $this->assertDatabaseHas('inquiries', ['id' => $a, 'assigned_to' => null]);
    }

    public function test_fulfilment_and_payment_apply_only_after_a_win_and_completed_deals_can_reopen(): void
    {
        $open = $this->lead([]);
        $won = $this->lead(['pipeline_stage_id' => $this->stages['Booked']]);
        $this->asStaffMember();
        foreach (['stage' => ['stage' => 'completed'], 'payment' => ['payment_status' => 'paid']] as $path => $body) {
            $this->patchJson($this->adminApi('deals/'.$open.'/'.$path), $body)->assertNotFound();
        }
        $this->patchJson($this->adminApi('deals/'.$won.'/stage'), ['stage' => 'completed'])->assertOk();
        $this->patchJson($this->adminApi('deals/'.$won.'/payment'), ['payment_status' => 'partial', 'paid_amount' => 70])->assertOk();
        $this->assertDatabaseHas('inquiries', ['id' => $won, 'fulfillment_stage' => 'completed', 'paid_amount' => 70, 'payment_status' => 'partial']);
        $this->patchJson($this->adminApi('deals/'.$won.'/stage'), ['stage' => 'design_sent'])->assertOk()->assertJsonPath('fulfillment_completed_at', null);
        $this->assertDatabaseHas('inquiries', ['id' => $open, 'status' => 'New', 'payment_status' => null]);
    }

    public function test_deal_card_currency_and_month_boundary_match_the_drill_down(): void
    {
        $this->travelTo(\Carbon\CarbonImmutable::parse('2026-11-30 23:00:00 UTC'));
        app()->forgetScopedInstances();
        $this->org->forceFill(['currency' => 'EUR'])->saveQuietly();
        config(['cache.shared' => 'array']);
        Http::fake([EuroReferenceRates::URL => Http::response('', 503)]);
        $this->lead(['fulfillment_stage' => 'ready_to_ship', 'currency' => 'EUR', 'total_value' => 150]);
        $this->lead(['fulfillment_stage' => 'ready_to_ship', 'currency' => 'GBP', 'total_value' => 90, 'payment_status' => 'paid']);
        $completed = $this->lead(['fulfillment_stage' => 'completed', 'fulfillment_completed_at' => now()->subMinutes(20)]);
        $this->lead(['fulfillment_stage' => 'completed', 'fulfillment_completed_at' => now()->subHours(2)]);
        $this->lead([]);
        $this->asStaffMember()->getJson($this->adminApi('deals/kpis'))->assertOk()->assertJsonPath('total', 2)
            ->assertJsonPath('ready_to_ship.valuation.amount', '150.00')->assertJsonPath('ready_to_ship.valuation.currency', 'EUR')
            ->assertJsonPath('ready_to_ship.valuation.missing_rate', 1)->assertJsonPath('completed_month.count', 1)->assertJsonPath('awaiting_payment.count', 1);
        $this->getJson($this->adminApi('deals?focus=completed_month'))->assertOk()->assertJsonPath('total', 1)->assertJsonPath('data.0.id', $completed);
        $this->getJson($this->adminApi('deals?focus=unpaid'))->assertOk()->assertJsonPath('total', 1);
        $this->getJson($this->adminApi('deals?focus=active'))->assertOk()->assertJsonPath('total', 2);
    }

    public function test_a_cancelled_or_lost_deal_leaves_the_active_list_and_its_figures(): void
    {
        // Owner 2026-12-06: "when deal canceled or finished, dont show it in main screen". A cancelled step and a lead
        // marked lost after its win are both called off; completed is done; the three are the Closed view.
        $working = $this->lead(['status' => 'Confirmed', 'fulfillment_stage' => 'in_production']);
        $cancelled = $this->lead(['status' => 'Confirmed', 'fulfillment_stage' => 'in_production']);
        $lost = $this->lead(['status' => 'Lost', 'fulfillment_stage' => 'design_needed', 'next_task_due' => '2026-11-01']);
        $done = $this->lead(['status' => 'Confirmed', 'fulfillment_stage' => 'completed', 'fulfillment_completed_at' => now()]);
        $this->asStaffMember()->patchJson($this->adminApi('deals/'.$cancelled.'/stage'), ['stage' => 'cancelled', 'note' => 'The client went elsewhere'])
            ->assertOk()->assertJsonPath('fulfillment_stage', 'cancelled')->assertJsonPath('fulfillment_completed_at', null);

        $ids = fn (string $query) => collect($this->getJson($this->adminApi('deals?'.$query))->assertOk()->json('data'))->pluck('id')->sort()->values()->all();
        $this->assertSame([$working], $ids('focus=active'));
        $this->assertSame([$working], $ids('focus=active&stage=in_production'));
        $this->assertSame([], $ids('focus=overdue'));
        $this->assertSame(collect([$cancelled, $lost, $done])->sort()->values()->all(), $ids('focus=closed'));
        $this->assertSame(collect([$cancelled, $lost])->sort()->values()->all(), $ids('focus=cancelled'));
        $this->getJson($this->adminApi('deals/kpis'))->assertOk()->assertJsonPath('total', 1)->assertJsonPath('closed.count', 3)
            ->assertJsonPath('cancelled.count', 2)->assertJsonPath('in_production.count', 1)->assertJsonPath('design_needed.count', 0)
            ->assertJsonPath('awaiting_payment.count', 1);

        // The lead's timeline says so, with the note; a step between the working ones writes nothing.
        $line = DB::table('activities')->where('inquiry_id', $cancelled)->latest('id')->first();
        $this->assertSame('Deal cancelled', $line->subject);
        $this->assertStringContainsString('The client went elsewhere', $line->body);
        $this->patchJson($this->adminApi('deals/'.$working.'/stage'), ['stage' => 'ready_to_ship'])->assertOk();
        $this->assertSame(0, DB::table('activities')->where('inquiry_id', $working)->count());

        // Opened again, it is active again.
        $this->patchJson($this->adminApi('deals/'.$cancelled.'/stage'), ['stage' => 'design_needed'])->assertOk();
        $this->assertSame('Deal reopened', DB::table('activities')->where('inquiry_id', $cancelled)->latest('id')->value('subject'));
        $this->assertSame(collect([$working, $cancelled])->sort()->values()->all(), $ids('focus=active'));
        $this->patchJson($this->adminApi('deals/'.$working.'/stage'), ['stage' => 'shipped'])->assertUnprocessable();
    }

    public function test_due_now_export_uses_the_venue_day_and_ignores_finished_tasks(): void
    {
        $this->travelTo(\Carbon\CarbonImmutable::parse('2026-11-04 23:30:00 UTC'));
        app()->forgetScopedInstances();
        $overdue = $this->lead(['next_task_due' => '2026-11-04']);
        $today = $this->lead(['next_task_due' => '2026-11-05']);
        $this->lead(['next_task_due' => '2026-11-06']);
        $this->lead(['next_task_due' => '2026-11-02', 'next_task_completed' => true]);
        $this->asStaffMember();
        $this->assertSame([$overdue, $today], $this->exportedIds('task_due=now&sort=next_task_due&dir=asc'));
    }

    public function test_the_deals_total_counts_deals_only(): void
    {
        $this->lead(['status' => 'Confirmed', 'fulfillment_stage' => 'in_production']);
        $this->lead(['status' => 'Confirmed']);
        $this->lead(['status' => 'Confirmed', 'fulfillment_stage' => 'completed', 'fulfillment_completed_at' => now()]);
        $this->lead(['status' => 'New']);
        $this->lead(['status' => 'Contacted']);

        $this->asStaffMember()->getJson($this->adminApi('deals/kpis'))->assertOk()->assertJsonPath('total', 2);
    }

    public function test_an_overdue_deal_is_overdue_by_the_venues_day(): void
    {
        // 23:30 UTC on Wednesday is 01:30 on Thursday in Riga: Wednesday's follow-up is overdue there already.
        $this->travelTo(\Carbon\CarbonImmutable::parse('2026-11-04 23:30:00'));
        app()->forgetScopedInstances();
        $late = $this->lead(['status' => 'Confirmed', 'next_task_due' => '2026-11-04']);
        $this->lead(['status' => 'Confirmed', 'next_task_due' => '2026-11-05']);

        $ids = collect($this->asStaffMember()->getJson($this->adminApi('deals?focus=overdue'))->assertOk()->json('data'))->pluck('id')->all();
        $this->assertSame([$late], $ids);
    }
}
