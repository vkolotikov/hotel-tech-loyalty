<?php

use App\Services\Crm\CustomerIdentity;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    // Release the schema lock before reading existing contacts. Each batch can safely be retried.
    public $withinTransaction = false;

    public function up(): void
    {
        if (! Schema::hasColumn('guests', 'website')) {
            Schema::table('guests', function (Blueprint $table) {
                $table->string('website', 2048)->nullable();
                $table->boolean('website_inferred')->default(false);
                $table->boolean('country_inferred')->default(false);
            });
        }

        DB::table('guests')->select('id', 'email', 'phone', 'mobile', 'website', 'country')->chunkById(300, function (Collection $guests) {
            $profiles = DB::table('guest_business_profiles')->whereIn('guest_id', $guests->pluck('id'))->pluck('fields', 'guest_id');
            foreach ($guests as $guest) {
                $updates = [];
                $site = $guest->website;
                if (blank($site)) {
                    $reviewed = json_decode($profiles[$guest->id] ?? '{}', true);
                    $site = CustomerIdentity::website($reviewed['website_url'] ?? null);
                    if (! $site && $domain = CustomerIdentity::businessDomain($guest->email)) {
                        $site = 'https://'.$domain;
                        $updates['website_inferred'] = true;
                    }
                    if ($site) {
                        $updates['website'] = $site;
                    }
                }
                if (blank($guest->country) && $country = CustomerIdentity::country($guest->email, $site, $guest->phone, $guest->mobile)) {
                    $updates['country'] = $country;
                    $updates['country_inferred'] = true;
                }
                if ($updates) {
                    // A staff edit between the read and write takes precedence.
                    DB::table('guests')->where((array) $guest)->update($updates);
                }
            }
        });
    }

    public function down(): void
    {
        DB::table('guests')->where('country_inferred', true)->update(['country' => null]);
        Schema::table('guests', fn (Blueprint $table) => $table->dropColumn(['website', 'website_inferred', 'country_inferred']));
    }
};
