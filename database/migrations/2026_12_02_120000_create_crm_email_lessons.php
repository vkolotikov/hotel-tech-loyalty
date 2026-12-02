<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * What a brand's email writer was taught by a manager's comment on a draft ("shorter, lead with the price"),
 * kept so the next draft for any customer is written that way. One row is one instruction about how to write.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('crm_email_lessons', function (Blueprint $table) {
            $table->id();
            $table->foreignId('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignId('brand_id')->constrained()->cascadeOnDelete();
            $table->string('text', 300);
            // comment: taken from a manager's comment on a draft; manual: written on the settings page.
            $table->string('source', 16)->default('comment');
            // Where it was learned. No constraint: the lesson outlives the lead.
            $table->unsignedBigInteger('inquiry_id')->nullable();
            $table->unsignedBigInteger('created_by')->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestamps();
            $table->index(['organization_id', 'brand_id', 'is_active']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('crm_email_lessons');
    }
};
