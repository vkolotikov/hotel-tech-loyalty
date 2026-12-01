<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Brands in the Time Planner (owner 2026-12-01: "make a brand selection on top, as some companies manage few brands and
 * each of them have their employees"). Until now nothing of the planner knew a brand.
 *
 * - `planner_tasks.brand_id`, `planner_templates.brand_id`: whose the task or template is; NULL is every brand's (all
 *   that exists today, so nothing disappears from anyone's view).
 * - `planner_day_notes.brand_id`: a day's note is one per organisation and brand (NULL: the organisation's own, as
 *   every note is today). The one-per-organisation index of this morning's migration becomes two, because a unique
 *   index treats NULLs as different from each other.
 * - `planner_brand_settings`: a brand's own set-up (its task types, tasks, names without an account and what the AI
 *   is taught), for a brand that does not share the organisation's (App\Services\Time\PlannerSettings).
 */
return new class extends Migration
{
    public function up(): void
    {
        foreach (['planner_tasks', 'planner_templates', 'planner_day_notes'] as $table) {
            if (Schema::hasTable($table) && !Schema::hasColumn($table, 'brand_id')) {
                Schema::table($table, function (Blueprint $t) use ($table) {
                    $t->unsignedBigInteger('brand_id')->nullable();
                    $t->index(['organization_id', 'brand_id'], "{$table}_org_brand_index");
                });
            }
        }
        if (Schema::hasTable('planner_day_notes')) {
            if (Schema::hasIndex('planner_day_notes', 'planner_day_notes_org_date_unique')) {
                Schema::table('planner_day_notes', fn (Blueprint $t) => $t->dropUnique('planner_day_notes_org_date_unique'));
            }
            if (!Schema::hasIndex('planner_day_notes', 'planner_day_notes_org_date_own_unique')) {
                DB::statement('CREATE UNIQUE INDEX planner_day_notes_org_date_own_unique ON planner_day_notes (organization_id, note_date) WHERE brand_id IS NULL');
                DB::statement('CREATE UNIQUE INDEX planner_day_notes_org_brand_date_unique ON planner_day_notes (organization_id, brand_id, note_date) WHERE brand_id IS NOT NULL');
            }
        }
        if (!Schema::hasTable('planner_brand_settings')) {
            Schema::create('planner_brand_settings', function (Blueprint $t) {
                $t->id();
                $t->unsignedBigInteger('organization_id');
                $t->unsignedBigInteger('brand_id');
                $t->string('key', 100);
                $t->json('value')->nullable();
                $t->timestamps();
                $t->unique(['organization_id', 'brand_id', 'key'], 'planner_brand_settings_org_brand_key_unique');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('planner_brand_settings');
        if (Schema::hasTable('planner_day_notes')) {
            DB::statement('DROP INDEX IF EXISTS planner_day_notes_org_brand_date_unique');
            DB::statement('DROP INDEX IF EXISTS planner_day_notes_org_date_own_unique');
        }
        foreach (['planner_tasks', 'planner_templates', 'planner_day_notes'] as $table) {
            if (Schema::hasTable($table) && Schema::hasColumn($table, 'brand_id')) {
                Schema::table($table, function (Blueprint $t) use ($table) {
                    $t->dropIndex("{$table}_org_brand_index");
                    $t->dropColumn('brand_id');
                });
            }
        }
    }
};
