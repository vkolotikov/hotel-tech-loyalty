<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * A document is either what holds today (a price list, the house rules) or background: history and marketing
     * the assistant may read for context and never quotes a price, a lead time or a promise from.
     */
    public function up(): void
    {
        if (! Schema::hasColumn('knowledge_documents', 'reference_only')) {
            Schema::table('knowledge_documents', function (Blueprint $table) {
                $table->boolean('reference_only')->default(false);
            });
        }
        // A document that could not be read has supported no answer so far. When it becomes readable it is
        // background until a manager says it is current: nobody has yet looked at what it would start to say.
        DB::table('knowledge_documents')->where('processing_status', 'failed')->update(['reference_only' => true]);
    }

    public function down(): void
    {
        if (Schema::hasColumn('knowledge_documents', 'reference_only')) {
            Schema::table('knowledge_documents', function (Blueprint $table) {
                $table->dropColumn('reference_only');
            });
        }
    }
};
