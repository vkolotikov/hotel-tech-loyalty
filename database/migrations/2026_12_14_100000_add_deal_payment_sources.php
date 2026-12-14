<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('inquiries', function (Blueprint $table) {
            $table->string('deal_product', 255)->nullable();
            $table->timestamp('builder_paid_at')->nullable();
            $table->json('qbo_payment_before')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('inquiries', function (Blueprint $table) {
            $table->dropColumn(['deal_product', 'builder_paid_at', 'qbo_payment_before']);
        });
    }
};
