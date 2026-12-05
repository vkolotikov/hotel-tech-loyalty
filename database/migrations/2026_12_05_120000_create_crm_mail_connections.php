<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Which mailbox a brand's customer email is read from (App\Services\Crm\MailConnections, its one writer).
 * Until now one organisation's one brand was named in code; a brand without a row here has no mailbox, and
 * nothing reads another brand's in its place.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('crm_mail_connections', function (Blueprint $table) {
            $table->id();
            $table->foreignId('organization_id')->constrained()->cascadeOnDelete();
            // One mailbox a brand.
            $table->foreignId('brand_id')->unique()->constrained()->cascadeOnDelete();
            // How the mailbox is reached (MailConnections::DRIVERS).
            $table->string('driver', 32)->default('bridge');
            // The address to read; null is the service's own default mailbox.
            $table->string('mailbox', 320)->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestamps();
            $table->index(['organization_id', 'is_active']);
        });

        // The connection that was a constant in code: it keeps reading the default mailbox, as it did.
        $brand = DB::table('brands')->where('id', 23)->where('organization_id', 19)
            ->when(Schema::hasColumn('brands', 'deleted_at'), fn ($query) => $query->whereNull('deleted_at'));
        if ($brand->exists()) {
            DB::table('crm_mail_connections')->insert(['organization_id' => 19, 'brand_id' => 23, 'driver' => 'bridge',
                'mailbox' => null, 'is_active' => true, 'created_at' => now(), 'updated_at' => now()]);
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('crm_mail_connections');
    }
};
