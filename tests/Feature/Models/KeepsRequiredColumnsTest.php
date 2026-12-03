<?php

namespace Tests\Feature\Models;

use App\Models\CorporateAccount;
use App\Models\Inquiry;
use App\Models\PlannerTask;
use App\Traits\KeepsRequiredColumns;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * A required column sent empty keeps what it has (App\Traits\KeepsRequiredColumns).
 *
 * Nightwatch, 26 November 2026: a lead's form sent `inquiry_type: null` and the save answered 500 eleven times in two
 * hours. On 3 December the same request still failed on PostgreSQL for a lead's priority, a company's payment terms
 * and a planner task's status: their rules accept null, their columns do not.
 */
class KeepsRequiredColumnsTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();
        if (!Schema::hasTable('kept_things')) {
            Schema::create('kept_things', function ($t) {
                $t->id();
                $t->string('name');
                $t->string('priority', 20)->default('Medium');
                $t->integer('seats')->default(1);
                $t->boolean('done')->default(false);
                $t->string('note')->nullable();
                $t->timestamps();
            });
        }
    }

    public function test_an_existing_rows_required_column_sent_empty_keeps_its_value_and_the_rest_is_saved(): void
    {
        $thing = KeptThing::create(['name' => 'Desk', 'priority' => 'High', 'seats' => 4, 'done' => true]);

        $thing->update(['priority' => null, 'seats' => null, 'done' => null, 'note' => 'moved']);

        $row = DB::table('kept_things')->where('id', $thing->id)->first();
        $this->assertSame(['High', 4, 'moved'], [$row->priority, (int) $row->seats, $row->note]);
        $this->assertTrue((bool) $row->done);
    }

    public function test_a_new_row_sent_with_empty_required_columns_gets_the_tables_defaults(): void
    {
        $thing = KeptThing::create(['name' => 'Bench', 'priority' => null, 'seats' => null, 'done' => null]);

        $row = DB::table('kept_things')->where('id', $thing->id)->first();
        $this->assertSame(['Medium', 1], [$row->priority, (int) $row->seats]);
        $this->assertFalse((bool) $row->done);
    }

    public function test_an_optional_column_can_still_be_emptied_and_an_unlisted_required_one_still_fails_loudly(): void
    {
        $thing = KeptThing::create(['name' => 'Shelf', 'note' => 'old']);
        $thing->update(['note' => null]);
        $this->assertNull(DB::table('kept_things')->where('id', $thing->id)->value('note'));

        // `name` is required and NOT in the list: a null there is a mistake that must not pass quietly.
        $this->expectException(\Illuminate\Database\QueryException::class);
        $thing->update(['name' => null]);
    }

    public function test_the_three_forms_that_failed_name_the_columns_that_failed(): void
    {
        foreach ([
            Inquiry::class => ['status', 'priority', 'num_rooms', 'num_adults', 'num_children', 'catering_required', 'av_required', 'next_task_completed'],
            CorporateAccount::class => ['payment_terms', 'status'],
            PlannerTask::class => ['status', 'priority', 'completed'],
        ] as $model => $columns) {
            $this->assertContains(KeepsRequiredColumns::class, class_uses_recursive($model), $model);
            $this->assertSame([], array_values(array_diff($columns, $model::REQUIRED)), $model);
        }
    }

    public function test_on_the_real_tables_emptying_those_columns_saves(): void
    {
        if (DB::connection()->getDriverName() !== 'pgsql') {
            $this->markTestSkipped('Production\'s NOT NULL columns exist only in the migrated PostgreSQL database (scripts/test-pg.sh).');
        }
        $org = DB::table('organizations')->insertGetId(['name' => 'Kept Org', 'slug' => 'kept-org-' . uniqid(), 'created_at' => now(), 'updated_at' => now()]);
        app()->instance('current_organization_id', $org);
        try {
            $company = CorporateAccount::create(['organization_id' => $org, 'company_name' => 'Kept Company', 'payment_terms' => 'Net 14']);
            $company->update(['payment_terms' => null, 'status' => null]);
            $this->assertSame(['Net 14', 'Active'], [$company->fresh()->payment_terms, $company->fresh()->status]);

            $task = PlannerTask::create(['organization_id' => $org, 'title' => 'Kept task', 'task_date' => '2026-12-04', 'priority' => 'High']);
            $task->update(['status' => null, 'priority' => null, 'completed' => null]);
            $this->assertSame(['Pending', 'High'], [$task->fresh()->status, $task->fresh()->priority]);
            $this->assertFalse((bool) $task->fresh()->completed);
        } finally {
            app()->forgetInstance('current_organization_id');
        }
    }
}

class KeptThing extends Model
{
    use KeepsRequiredColumns;

    public const REQUIRED = ['priority', 'seats', 'done'];

    protected $table = 'kept_things';
    protected $guarded = [];
}
