<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('staff_sign_in_identities', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->unsignedBigInteger('organization_id');
            $table->string('provider', 16);
            $table->char('subject_hash', 64);
            $table->char('email_hash', 64);
            $table->timestamp('created_at');
            $table->unique(['provider', 'subject_hash'], 'staff_signin_subject');
            $table->unique(['user_id', 'provider'], 'staff_signin_provider');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('staff_sign_in_identities');
    }
};
