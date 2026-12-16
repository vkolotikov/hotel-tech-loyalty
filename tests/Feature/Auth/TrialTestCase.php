<?php

namespace Tests\Feature\Auth;

use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Schema;
use Tests\Concerns\SetsUpAppointmentsSchema;
use Tests\TestCase;

abstract class TrialTestCase extends TestCase
{
    use DatabaseTransactions, SetsUpAppointmentsSchema;

    protected const TRIAL = '/api/v1/auth/trial';
    protected const BILLING = 'https://billing.example.test/api';
    protected const SECRET = 'signup-test-shared-secret-not-used-anywhere-else';

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpAppointments();
        config(['services.saas.api_url' => null, 'services.saas.jwt_secret' => self::SECRET]);
        Http::preventStrayRequests();
        Mail::fake();
        if (Schema::hasIndex('users', 'users_email_unique')) {
            (require database_path('migrations/2026_05_25_120000_users_email_unique_per_org_for_staff.php'))->up();
        }
        if (!Schema::hasColumn('users', 'email_verified_at')) {
            Schema::table('users', fn ($t) => $t->timestamp('email_verified_at')->nullable());
        }
        if (!Schema::hasColumn('staff', 'last_login_at')) {
            Schema::table('staff', fn ($t) => $t->timestamp('last_login_at')->nullable());
        }
        $this->addColumnsIfMissing('organizations', [
            'saas_org_id'            => fn ($t) => $t->string('saas_org_id')->nullable(),
            'subscription_status'    => fn ($t) => $t->string('subscription_status')->nullable(),
            'trial_end'              => fn ($t) => $t->timestamp('trial_end')->nullable(),
            'period_end'             => fn ($t) => $t->timestamp('period_end')->nullable(),
            'trial_started_at'       => fn ($t) => $t->timestamp('trial_started_at')->nullable(),
            'plan_features'          => fn ($t) => $t->text('plan_features')->nullable(),
            'entitlements_synced_at' => fn ($t) => $t->timestamp('entitlements_synced_at')->nullable(),
        ]);
        if (!Schema::hasTable('email_verification_codes')) {
            Schema::create('email_verification_codes', function ($t) {
                $t->id(); $t->unsignedBigInteger('user_id')->nullable(); $t->string('purpose', 16)->nullable();
                $t->string('email'); $t->string('code', 6); $t->timestamp('expires_at');
                $t->timestamp('verified_at')->nullable(); $t->timestamps();
            });
        }
        if (!Schema::hasTable('personal_access_tokens')) {
            Schema::create('personal_access_tokens', function ($t) {
                $t->id(); $t->morphs('tokenable'); $t->string('name'); $t->string('token', 64)->unique();
                $t->text('abilities')->nullable(); $t->timestamp('last_used_at')->nullable();
                $t->timestamp('expires_at')->nullable(); $t->timestamps();
            });
        }
        // organizations.slug is unique in production; the minimal schema has no such index.
        if (!Schema::hasIndex('organizations', 'organizations_slug_unique')) {
            Schema::table('organizations', fn ($t) => $t->unique('slug', 'organizations_slug_unique'));
        }
        app()->forgetInstance('current_organization_id');
        app()->forgetInstance('current_brand_id');
    }

    protected function tearDown(): void
    {
        foreach (['current_organization_id', 'current_brand_id'] as $bound) {
            if (app()->bound($bound)) { app()->forgetInstance($bound); }
        }
        parent::tearDown();
    }
}
