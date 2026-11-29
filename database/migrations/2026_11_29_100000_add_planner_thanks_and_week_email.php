<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * HexaTech Time Planner, 2026-11-29 (the owner: "let's do next steps or improvements"):
 *
 * - `planner_thanks`: a thank-you one colleague says to another — who, to whom, why (a code) and a short note, on a
 *   venue day. It is the one thing of recognition that is kept, because a person wrote it; points, levels and badges
 *   are still read from the tasks each time. One thank-you a day from one person to another (the unique index says so
 *   last; App\Services\Time\Thanks checks first).
 * - `users.wants_time_week_email` and `time_week_email_last_sent_at`: each person's opt-in to last week's summary by
 *   email on Monday, off by default, and when it last went (the Content morning email's pair of columns).
 */
return new class extends Migration
{
    public function up(): void
    {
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
                $t->index(['organization_id', 'to_user_id', 'thanked_on'], 'planner_thanks_received');
            });
        }
        Schema::table('users', function (Blueprint $t) {
            if (!Schema::hasColumn('users', 'wants_time_week_email')) {
                $t->boolean('wants_time_week_email')->default(false);
            }
            if (!Schema::hasColumn('users', 'time_week_email_last_sent_at')) {
                $t->timestamp('time_week_email_last_sent_at')->nullable();
            }
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $t) {
            foreach (['time_week_email_last_sent_at', 'wants_time_week_email'] as $column) {
                if (Schema::hasColumn('users', $column)) {
                    $t->dropColumn($column);
                }
            }
        });
        Schema::dropIfExists('planner_thanks');
    }
};
