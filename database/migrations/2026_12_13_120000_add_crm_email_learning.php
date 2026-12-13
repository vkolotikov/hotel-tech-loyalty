<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('crm_email_lessons', function (Blueprint $table) {
            $table->string('applies_to', 16)->default('all');
        });

        // One review per brand. No addresses, contact ids, subjects or message bodies.
        Schema::create('crm_email_learning', function (Blueprint $table) {
            $table->foreignId('brand_id')->primary()->constrained()->cascadeOnDelete();
            $table->foreignId('organization_id')->constrained()->cascadeOnDelete();
            $table->uuid('run_id');
            $table->unsignedBigInteger('requested_by');
            $table->string('mailbox_hash', 64);
            $table->string('status', 16);
            $table->timestamp('started_at');
            $table->json('report')->nullable();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('crm_email_learning');
        Schema::table('crm_email_lessons', fn (Blueprint $table) => $table->dropColumn('applies_to'));
    }
};
