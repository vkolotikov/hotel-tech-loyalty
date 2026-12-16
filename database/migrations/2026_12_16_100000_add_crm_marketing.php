<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    // Persist UTC wall times like inquiries.created_at. Local database sessions may use a different time zone.
    public function up(): void
    {
        Schema::table('inquiries', function (Blueprint $t) {
            $t->json('marketing')->nullable();
            $t->timestamp('marketing_paid_at')->nullable();
            $t->index(['organization_id', 'marketing_paid_at']);
        });
        Schema::create('crm_marketing_profiles', function (Blueprint $t) {
            $t->id();
            $t->unsignedBigInteger('organization_id');
            $t->unsignedBigInteger('brand_id');
            $t->json('settings');
            $t->text('credentials')->nullable();
            $t->timestamps();
            $t->unique(['organization_id', 'brand_id']);
        });
        Schema::create('crm_marketing_spend', function (Blueprint $t) {
            $t->id();
            $t->unsignedBigInteger('organization_id');
            $t->unsignedBigInteger('brand_id');
            $t->date('day');
            $t->string('channel', 40);
            $t->string('account', 50);
            $t->string('campaign_id', 100);
            $t->string('campaign')->nullable();
            $t->char('currency', 3);
            $t->decimal('cost', 18, 6);
            $t->unsignedBigInteger('clicks');
            $t->unsignedBigInteger('impressions');
            $t->unique(['organization_id', 'brand_id', 'day', 'channel', 'account', 'campaign_id'], 'crm_market_spend_key');
        });
        Schema::create('crm_marketing_matches', function (Blueprint $t) {
            $t->id();
            $t->unsignedBigInteger('organization_id');
            $t->unsignedBigInteger('brand_id');
            $t->foreignId('inquiry_id')->unique()->constrained('inquiries')->cascadeOnDelete();
            $t->text('encrypted');
            $t->timestamp('expires_at')->index();
        });
        Schema::create('crm_conversion_outbox', function (Blueprint $t) {
            $t->id();
            $t->unsignedBigInteger('organization_id');
            $t->unsignedBigInteger('brand_id');
            $t->foreignId('inquiry_id')->constrained('inquiries')->cascadeOnDelete();
            $t->string('kind', 32);
            $t->string('account', 20);
            $t->string('action', 30);
            $t->timestamp('occurred_at');
            $t->string('state', 24)->default('pending');
            $t->unsignedInteger('attempts')->default(0);
            $t->timestamp('next_attempt')->nullable();
            $t->string('result', 64)->nullable();
            $t->string('request_id', 200)->nullable();
            $t->timestamps();
            $t->unique(['inquiry_id', 'kind']);
            $t->index(['state', 'next_attempt']);
        });
    }

    public function down(): void
    {
        foreach (['crm_conversion_outbox', 'crm_marketing_matches', 'crm_marketing_spend', 'crm_marketing_profiles'] as $name) {
            Schema::dropIfExists($name);
        }
        Schema::table('inquiries', function (Blueprint $t) {
            $t->dropIndex(['organization_id', 'marketing_paid_at']);
            $t->dropColumn(['marketing', 'marketing_paid_at']);
        });
    }
};
