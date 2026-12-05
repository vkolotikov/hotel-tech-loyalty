<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A brand's switches for its customer emails (owner 2026-12-05: "more control … more settings, more instructions,
 * style … some AI model and high / extra high"): the model, its effort and speed, length, tone, greeting, language,
 * the price policy, when a follow-up is due and the brand's own lines. One row a brand, written only by
 * App\Services\Crm\EmailSettings; `settings` holds only what differs from the defaults, so a brand without a row,
 * and a setting nobody touched, follow the defaults wherever they move.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('crm_email_settings', function (Blueprint $table) {
            $table->id();
            $table->foreignId('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignId('brand_id')->constrained()->cascadeOnDelete();
            $table->json('settings');
            $table->timestamps();
            $table->unique('brand_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('crm_email_settings');
    }
};
