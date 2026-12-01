<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A day's note is one per organisation, not one for the whole platform (found 2026-12-01 while checking the Time
 * Planner). The table was made before organisations (2026-03-28) with `note_date` unique on its own, and
 * `organization_id` was added beside it without touching that index: the second organisation to write a note for a
 * date another had already used was refused by the database. The index becomes (organization_id, note_date).
 * Nothing is deleted: under the old index no two rows share a date, so the new one cannot be violated.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('planner_day_notes')) {
            return;
        }
        if (Schema::hasIndex('planner_day_notes', 'planner_day_notes_note_date_unique')) {
            Schema::table('planner_day_notes', fn (Blueprint $t) => $t->dropUnique('planner_day_notes_note_date_unique'));
        }
        if (!Schema::hasIndex('planner_day_notes', 'planner_day_notes_org_date_unique')) {
            Schema::table('planner_day_notes', fn (Blueprint $t) => $t->unique(['organization_id', 'note_date'], 'planner_day_notes_org_date_unique'));
        }
    }

    public function down(): void
    {
        // The old index cannot come back once two organisations hold a note for the same date; this one stays.
    }
};
