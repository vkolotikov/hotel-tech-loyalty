<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('inquiries', function (Blueprint $table) {
            $table->string('qbo_invoice_number', 21)->nullable();
            $table->string('qbo_invoice_id', 32)->nullable();
            $table->json('qbo_invoice')->nullable();
            $table->string('qbo_sync_state', 24)->nullable();
            $table->string('qbo_payment_status', 20)->nullable();
            $table->timestamp('qbo_checked_at')->nullable();
            $table->unique(['organization_id', 'brand_id', 'qbo_invoice_id'], 'inquiries_qbo_invoice_unique');
        });
    }

    public function down(): void
    {
        Schema::table('inquiries', function (Blueprint $table) {
            $table->dropUnique('inquiries_qbo_invoice_unique');
            $table->dropColumn(['qbo_invoice_number', 'qbo_invoice_id', 'qbo_invoice', 'qbo_sync_state', 'qbo_payment_status', 'qbo_checked_at']);
        });
    }
};
