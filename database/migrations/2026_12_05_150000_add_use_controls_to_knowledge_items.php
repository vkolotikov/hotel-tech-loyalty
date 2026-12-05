<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Four controls over a knowledge answer (owner 2026-12-05, "more control of knowledge"): the markets it is for,
 * where it is used, whether every email draft is handed it, and the days it holds. Every one is optional and
 * every existing answer reads as before: every market, used everywhere, not pinned, no dates.
 * The rule that reads them is App\Models\KnowledgeItem::usableFor(); the runbook is docs/crm-knowledge-controls.md.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('knowledge_items', function (Blueprint $table) {
            // ISO 3166-1 alpha-2 codes, upper-case; NULL is every market.
            $table->json('markets')->nullable();
            // 'all', 'email' (CRM email drafts and inbox reply drafts) or 'chat' (the website's assistant only).
            $table->string('use_in', 8)->default('all');
            $table->boolean('always_in_emails')->default(false);
            // The venue's calendar days, both inclusive; outside them the answer is used nowhere.
            $table->date('valid_from')->nullable();
            $table->date('valid_until')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('knowledge_items', function (Blueprint $table) {
            $table->dropColumn(['markets', 'use_in', 'always_in_emails', 'valid_from', 'valid_until']);
        });
    }
};
