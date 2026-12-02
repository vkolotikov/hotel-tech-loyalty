<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Sign-up accepts a phone of up to 30 characters and a business name of up to 191, but `users.phone` was
 * varchar(20) and `staff.hotel_name` varchar(100). On PostgreSQL a longer value failed AFTER billing had registered
 * the account and the organisation existed here: a 500 on every try, another orphan organisation each time
 * (2026-12-02). SQLite ignores the lengths, so no test could see it.
 *
 * Widening a varchar on PostgreSQL changes the catalogue only: no table rewrite, no row touched.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (DB::getDriverName() !== 'pgsql') {
            return;
        }
        DB::statement('ALTER TABLE users ALTER COLUMN phone TYPE varchar(50)');
        DB::statement('ALTER TABLE staff ALTER COLUMN hotel_name TYPE varchar(191)');
    }

    public function down(): void
    {
        // Left wide: narrowing would fail on any value saved since.
    }
};
