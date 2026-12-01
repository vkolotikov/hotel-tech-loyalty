<?php

namespace Tests\Concerns;

use App\Models\User;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Everything a HexaTech Time Planner test needs (2026-11-09), on top of the CRM workspace's set-up (Harbour Clinic in
 * Europe/Riga, a manager and a staff member, the clock fixed at Wednesday 4 November 2026, 10:00 UTC = 12:00 at the
 * venue): the planner's tables as the migrations build them, the staff planner columns, `crm_settings`, the plan's
 * `time_management`, and two more people — Anna (staff, Housekeeping only) and Boris (staff, any type).
 *
 * Tasks are written with DB::table and plain `Y-m-d` days, as PostgreSQL holds them.
 */
trait SetsUpTimeWorkspace
{
    use SetsUpCrmWorkspace;

    protected User $anna;
    protected User $boris;

    protected function setUpTimeWorkspace(): void
    {
        $this->setUpCrmWorkspace();
        $this->buildTimeTables();

        $this->org->forceFill(['plan_features' => ['time_management' => 'true', 'ai_monthly_cost_cents' => '1000']])->save();
        // The shared company profile also reads what Content knows; these tests have no Content tables, so its
        // workspace is off unless a test builds them and switches it on (CompanyTest).
        $this->org->setWorkspace('content', false);
        DB::table('users')->where('id', $this->manager->id)->update(['name' => 'Maria Manager']);
        DB::table('users')->where('id', $this->staffMember->id)->update(['name' => 'Sam Staff']);
        $this->manager->refresh();
        $this->staffMember->refresh();
        $this->anna = $this->person('Anna Berzina', ['planner_skills' => json_encode(['Housekeeping'])]);
        $this->boris = $this->person('Boris Ozols');
        config(['services.anthropic.api_key' => 'test-key-not-real', 'services.anthropic.model' => 'claude-sonnet-test']);
    }

    /** Another active staff member of the organisation. */
    protected function person(string $name, array $staff = []): User
    {
        $user = $this->staffUser($this->org, ['role' => 'staff'] + $staff);
        DB::table('users')->where('id', $user->id)->update(['name' => $name]);

        return $user->refresh();
    }

    /** On the admin host, as an absolute address. */
    protected function timeApi(string $path): string
    {
        return rtrim((string) config('app.url'), '/') . '/api/v1/admin/time/' . ltrim($path, '/');
    }

    /** A planner task of this organisation. */
    protected function task(array $attributes = []): int
    {
        return DB::table('planner_tasks')->insertGetId($attributes + [
            'organization_id' => $this->org->id,
            'title'           => 'Task ' . uniqid(),
            'task_date'       => '2026-11-04',
            'status'          => 'todo',
            'priority'        => 'Normal',
            'completed'       => false,
            'created_at'      => now()->subDay(),
            'updated_at'      => now()->subDay(),
        ]);
    }

    protected function setting(string $key, mixed $value): void
    {
        DB::table('crm_settings')->updateOrInsert(
            ['organization_id' => $this->org->id, 'key' => $key],
            ['value' => json_encode($value), 'created_at' => now(), 'updated_at' => now()],
        );
    }

    /** A Claude reply that calls `$tool` with `$input`. */
    protected function claudeAnswers(string $tool, array $input): void
    {
        \Illuminate\Support\Facades\Http::fake([
            'api.anthropic.com/*' => \Illuminate\Support\Facades\Http::response([
                'id' => 'msg_test', 'type' => 'message', 'role' => 'assistant', 'model' => 'claude-sonnet-test',
                'content' => [['type' => 'tool_use', 'id' => 'toolu_test', 'name' => $tool, 'input' => $input]],
                'stop_reason' => 'tool_use',
                'usage' => ['input_tokens' => 900, 'output_tokens' => 200],
            ], 200),
        ]);
    }

    /**
     * Claude's replies in order (the assistant's rounds): each `['tool' => name, 'input' => [...]]` (a tool call) or
     * `['text' => '...']` (an answer).
     *
     * @param  list<array<string, mixed>>  $replies
     */
    protected function claudeReplies(array $replies): void
    {
        $sequence = \Illuminate\Support\Facades\Http::sequence();
        foreach ($replies as $i => $r) {
            $sequence->push([
                'id' => 'msg_' . $i, 'type' => 'message', 'role' => 'assistant', 'model' => 'claude-sonnet-test',
                'content' => isset($r['tool'])
                    ? [['type' => 'tool_use', 'id' => 'toolu_' . $i, 'name' => $r['tool'], 'input' => (object) ($r['input'] ?? [])]]
                    : [['type' => 'text', 'text' => (string) $r['text']]],
                'stop_reason' => isset($r['tool']) ? 'tool_use' : 'end_turn',
                'usage' => ['input_tokens' => 1000, 'output_tokens' => 100],
            ], 200);
        }
        \Illuminate\Support\Facades\Http::fake(['api.anthropic.com/*' => $sequence]);
    }

    /** A finished task of this organisation: planned `minutes`, clocked `real` (or none), done on its day unless `late`. */
    protected function doneTask(array $attributes, int $minutes, ?int $real = null, bool $late = false): int
    {
        $day = $attributes['task_date'] ?? '2026-11-02';

        return $this->task($attributes + [
            'duration_minutes' => $minutes,
            'actual_minutes'   => $real,
            'completed'        => true,
            'status'           => 'done',
            'completed_at'     => $late ? \Carbon\CarbonImmutable::parse($day . ' 10:00:00', 'UTC')->addDays(2) : \Carbon\CarbonImmutable::parse($day . ' 10:00:00', 'UTC'),
        ]);
    }

    protected function buildTimeTables(): void
    {
        foreach ([
            'planner_skills'  => fn (Blueprint $t) => $t->text('planner_skills')->nullable(),
            'planner_profile' => fn (Blueprint $t) => $t->text('planner_profile')->nullable(),
            'last_login_at'   => fn (Blueprint $t) => $t->timestamp('last_login_at')->nullable(),
        ] as $column => $add) {
            if (!Schema::hasColumn('staff', $column)) {
                Schema::table('staff', $add);
            }
        }
        if (!Schema::hasColumn('users', 'avatar_url')) {
            Schema::table('users', fn (Blueprint $t) => $t->string('avatar_url')->nullable());
        }
        // The brand's shared company profile (CompanyProfile over Crm\SalesProfile, 2026-12-01).
        foreach ([
            'description'       => fn (Blueprint $t) => $t->text('description')->nullable(),
            'domain'            => fn (Blueprint $t) => $t->string('domain')->nullable(),
            'crm_sales_profile' => fn (Blueprint $t) => $t->text('crm_sales_profile')->nullable(),
        ] as $column => $add) {
            if (!Schema::hasColumn('brands', $column)) {
                Schema::table('brands', $add);
            }
        }
        if (!Schema::hasTable('planner_tasks')) {
            Schema::create('planner_tasks', function (Blueprint $t) {
                $t->bigIncrements('id');
                $t->unsignedBigInteger('organization_id');
                $t->string('employee_name', 150)->nullable();
                $t->unsignedBigInteger('assigned_to_user_id')->nullable();
                $t->string('title', 200);
                $t->date('task_date')->nullable();
                $t->string('start_time', 8)->nullable();
                $t->string('end_time', 8)->nullable();
                $t->string('status', 20)->default('Pending');
                $t->string('priority', 10)->default('Medium');
                $t->string('task_group', 80)->nullable();
                $t->string('task_category', 120)->nullable();
                $t->integer('duration_minutes')->nullable();
                $t->boolean('completed')->default(false);
                $t->text('description')->nullable();
                $t->string('recurring', 16)->nullable();
                $t->date('recurring_until')->nullable();
                $t->unsignedBigInteger('recurring_parent_id')->nullable();
                $t->string('pool_horizon', 16)->nullable();
                $t->date('pool_due_date')->nullable();
                $t->timestamp('completed_at')->nullable();
                $t->timestamp('started_at')->nullable();
                $t->unsignedInteger('actual_minutes')->nullable();
                $t->timestamps();
            });
        }
        if (!Schema::hasTable('planner_subtasks')) {
            Schema::create('planner_subtasks', function (Blueprint $t) {
                $t->bigIncrements('id');
                $t->unsignedBigInteger('organization_id');
                $t->unsignedBigInteger('task_id');
                $t->string('title', 200);
                $t->boolean('is_done')->default(false);
                $t->timestamp('created_at')->nullable();
            });
        }
        if (!Schema::hasTable('planner_templates')) {
            Schema::create('planner_templates', function (Blueprint $t) {
                $t->bigIncrements('id');
                $t->unsignedBigInteger('organization_id');
                $t->string('name');
                $t->string('title')->nullable();
                $t->string('task_group')->nullable();
                $t->string('task_category')->nullable();
                $t->string('priority')->nullable();
                $t->integer('duration_minutes')->nullable();
                $t->text('description')->nullable();
                $t->string('category')->nullable();
                $t->integer('sort_order')->default(0);
                $t->timestamps();
            });
        }
        // Brands in the planner (2026-12-01): whose a task or a template is, and a brand's own set-up.
        foreach (['planner_tasks', 'planner_templates'] as $table) {
            if (Schema::hasTable($table) && !Schema::hasColumn($table, 'brand_id')) {
                Schema::table($table, fn (Blueprint $t) => $t->unsignedBigInteger('brand_id')->nullable());
            }
        }
        if (!Schema::hasTable('planner_brand_settings')) {
            Schema::create('planner_brand_settings', function (Blueprint $t) {
                $t->bigIncrements('id');
                $t->unsignedBigInteger('organization_id');
                $t->unsignedBigInteger('brand_id');
                $t->string('key', 100);
                $t->text('value')->nullable();
                $t->timestamps();
                $t->unique(['organization_id', 'brand_id', 'key'], 'planner_brand_settings_org_brand_key_unique');
            });
        }
        if (!Schema::hasTable('planner_day_notes')) {
            Schema::create('planner_day_notes', function (Blueprint $t) {
                $t->bigIncrements('id');
                $t->unsignedBigInteger('organization_id');
                $t->date('note_date');
                $t->text('note_text')->nullable();
                $t->timestamps();
                $t->unsignedBigInteger('brand_id')->nullable();
            });
            // One note a day for the organisation and one for each brand, as the migrations of 2026-12-01 build it.
            DB::statement('CREATE UNIQUE INDEX planner_day_notes_org_date_own_unique ON planner_day_notes (organization_id, note_date) WHERE brand_id IS NULL');
            DB::statement('CREATE UNIQUE INDEX planner_day_notes_org_brand_date_unique ON planner_day_notes (organization_id, brand_id, note_date) WHERE brand_id IS NOT NULL');
        }
        // Thanks (2026-11-29), with the index that says "one a day from one person to another", as the migration builds it.
        if (!Schema::hasTable('planner_thanks')) {
            Schema::create('planner_thanks', function (Blueprint $t) {
                $t->bigIncrements('id');
                $t->unsignedBigInteger('organization_id');
                $t->unsignedBigInteger('from_user_id');
                $t->unsignedBigInteger('to_user_id');
                $t->string('reason', 20);
                $t->string('note', 200)->nullable();
                $t->date('thanked_on');
                $t->timestamps();
                $t->unique(['organization_id', 'from_user_id', 'to_user_id', 'thanked_on'], 'planner_thanks_once_a_day');
            });
        }
        foreach (['wants_time_week_email' => fn (Blueprint $t) => $t->boolean('wants_time_week_email')->default(false),
            'time_week_email_last_sent_at' => fn (Blueprint $t) => $t->timestamp('time_week_email_last_sent_at')->nullable(),
            'language' => fn (Blueprint $t) => $t->string('language', 5)->nullable()] as $column => $add) {
            if (!Schema::hasColumn('users', $column)) {
                Schema::table('users', $add);
            }
        }
        if (!Schema::hasTable('crm_settings')) {
            Schema::create('crm_settings', function (Blueprint $t) {
                $t->bigIncrements('id');
                $t->unsignedBigInteger('organization_id');
                $t->string('key', 100);
                $t->text('value')->nullable();
                $t->timestamps();
            });
        }
    }
}
