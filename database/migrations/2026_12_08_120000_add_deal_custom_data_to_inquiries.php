<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('inquiries', fn (Blueprint $table) => $table->json('deal_custom_data')->nullable());
    }

    public function down(): void
    {
        Schema::table('inquiries', fn (Blueprint $table) => $table->dropColumn('deal_custom_data'));
    }
};
