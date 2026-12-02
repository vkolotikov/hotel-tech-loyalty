<?php

namespace Tests\Feature\Auth;

use App\Mail\PasswordResetCodeMail;
use App\Models\EmailVerificationCode;
use App\Models\Organization;
use App\Models\User;
use App\Support\SharedCache;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Client\Request as OutgoingRequest;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Schema;
use Tests\Concerns\SetsUpAppointmentsSchema;
use Tests\TestCase;

/**
 * POST /v1/auth/trial and the code that precedes it: the ways a sign-up failed or was let through when it should not
 * have been, found by the review of 2 December 2026.
 */
class TrialSignupTest extends TestCase
{
    use DatabaseTransactions, SetsUpAppointmentsSchema;

    private const TRIAL = '/api/v1/auth/trial';
    private const BILLING = 'https://billing.example.test/api';
    private const SECRET = 'signup-test-shared-secret-not-used-anywhere-else';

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

    private function form(string $email, array $over = []): array
    {
        return $over + ['email' => $email, 'name' => 'Signe Owner', 'phone' => '+371 2000 0000',
            'hotel_name' => 'Sunrise Spa', 'password' => 'A-new-password-1'];
    }

    private function verified(string $email): void
    {
        EmailVerificationCode::create(['email' => $email, 'purpose' => 'verify', 'code' => '482913',
            'expires_at' => now()->addMinutes(15), 'verified_at' => now()]);
    }

    /** Billing registers whoever asks, each under a new organisation id. */
    private function billingRegisters(): void
    {
        config(['services.saas.api_url' => self::BILLING]);
        $n = 0;
        Http::fake([
            self::BILLING . '/auth/register' => function () use (&$n) {
                $n++;

                return Http::response(['token' => 'billing.jwt.' . $n, 'organization' => ['id' => 'org_billing_' . $n]], 201);
            },
            self::BILLING . '/tools/bootstrap' => Http::response([
                'subscription' => ['status' => 'TRIALING', 'plan' => ['slug' => 'starter'], 'trialEnd' => now()->addDays(7)->toIso8601String(),
                    'currentPeriodEnd' => now()->addDays(7)->toIso8601String()],
                'entitled_product_slugs' => ['loyalty'], 'features' => ['max_team_members' => '5'],
            ]),
        ]);
    }

    public function test_a_second_business_of_the_same_name_signs_up_like_the_first(): void
    {
        $this->billingRegisters();

        $this->postJson(self::TRIAL, $this->form('first@example.test'))->assertCreated();
        $this->app['auth']->forgetGuards();
        app()->forgetInstance('current_organization_id');
        // It answered 500 with the raw SQL error of organizations_slug_unique, after billing had registered it.
        $second = $this->postJson(self::TRIAL, $this->form('second@example.test'))->assertCreated();

        $this->assertSame(['sunrise-spa', 'sunrise-spa-2'], Organization::whereIn('saas_org_id', ['org_billing_1', 'org_billing_2'])
            ->orderBy('id')->pluck('slug')->all());
        $this->assertSame('org_billing_2', $second->json('org_id'), 'the second organisation is linked to its billing record');
    }

    public function test_a_phone_and_a_business_name_as_long_as_the_form_allows_are_saved(): void
    {
        // On PostgreSQL users.phone was varchar(20) while the form allows 30: the sign-up failed half-way, after
        // billing had registered it (scripts/test-pg.sh shows it; SQLite ignores the lengths). A business name may
        // be 100 characters, which every table it is copied into holds.
        $phone = '+44 (0) 20 7946 0958 ext. 4321';
        $name = substr(str_repeat('Harbour Light Wellness and Spa ', 4), 0, 100);
        $this->assertSame(30, strlen($phone));
        $this->assertSame(100, strlen($name));

        $this->postJson(self::TRIAL, $this->form('long@example.test', ['phone' => $phone, 'hotel_name' => $name]))->assertCreated();

        $user = User::where('email', 'long@example.test')->firstOrFail();
        $this->assertSame($phone, $user->phone);
        $this->assertSame($name, \App\Models\Staff::withoutGlobalScopes()->where('user_id', $user->id)->value('hotel_name'));
    }

    public function test_a_longer_business_name_is_refused_with_a_sentence_before_anything_is_created(): void
    {
        $this->postJson(self::TRIAL, $this->form('toolong@example.test', ['hotel_name' => str_repeat('n', 101)]))
            ->assertStatus(422)->assertJsonValidationErrors('hotel_name');

        $this->assertFalse(User::where('email', 'toolong@example.test')->exists());
    }

    public function test_a_free_slug_is_found_whatever_the_name(): void
    {
        Organization::create(['name' => 'Taken', 'slug' => 'harbour-cards']);
        Organization::create(['name' => 'Taken too', 'slug' => 'harbour-cards-2']);

        $this->assertSame('harbour-cards-3', Organization::freeSlug('Harbour Cards'));
        $this->assertSame('organisation', Organization::freeSlug('★★★'));
        $this->assertSame('kafe-ritc', Organization::freeSlug('Кафе Ритц'));
    }

    public function test_a_failure_does_not_show_the_database_error(): void
    {
        Schema::table('users', fn ($t) => $t->renameColumn('phone', 'phone_gone'));

        $answer = $this->postJson(self::TRIAL, $this->form('unlucky@example.test'))->assertStatus(500);

        $this->assertSame('We could not create your account just now. Please try again in a moment.', $answer->json('error'));
        $this->assertStringNotContainsString('SQLSTATE', (string) $answer->getContent());
        $this->assertStringNotContainsString('phone', (string) $answer->getContent());
    }

    public function test_the_visitor_is_named_to_billing_so_its_trial_guard_counts_them_and_not_this_server(): void
    {
        $this->billingRegisters();

        $this->withServerVariables(['REMOTE_ADDR' => '203.0.113.77'])
            ->postJson(self::TRIAL, $this->form('visitor@example.test'), ['User-Agent' => 'Visitor Browser/1.0'])->assertCreated();

        Http::assertSent(fn (OutgoingRequest $r) => $r->url() === self::BILLING . '/auth/register'
            && $r->header('X-Signup-Ip') === ['203.0.113.77']
            && $r->header('X-Signup-User-Agent') === ['Visitor Browser/1.0']
            && $r->header('X-Signup-Signature') === [hash_hmac('sha256', 'visitor@example.test|203.0.113.77', self::SECRET)]);
    }

    public function test_billings_refusal_of_a_trial_is_said_and_no_trial_is_started_without_a_billing_record(): void
    {
        config(['services.saas.api_url' => self::BILLING]);
        Http::fake([self::BILLING . '/auth/register' => Http::response([
            'error' => 'Disposable email addresses are not allowed. Please use a permanent email.', 'reason' => 'trial_guard'], 422)]);

        $this->postJson(self::TRIAL, $this->form('someone@mailinator.com'))->assertStatus(422)
            ->assertJson(['error' => 'not_available', 'message' => 'Disposable email addresses are not allowed. Please use a permanent email.']);

        $this->assertFalse(User::where('email', 'someone@mailinator.com')->exists());
        $this->assertFalse(Organization::where('name', 'Sunrise Spa')->exists());
    }

    public function test_another_billing_refusal_still_starts_the_trial_here_as_before(): void
    {
        config(['services.saas.api_url' => self::BILLING]);
        Http::fake([self::BILLING . '/auth/register' => Http::response(['error' => 'Validation failed', 'errors' => ['email' => ['taken']]], 422)]);

        $this->postJson(self::TRIAL, $this->form('known@example.test'))->assertCreated();
    }

    public function test_with_a_real_mail_service_nobody_signs_up_an_address_they_did_not_verify(): void
    {
        config(['mail.default' => 'smtp']);

        // Straight to the endpoint, no code ever requested: this created the account until 2 December 2026.
        $this->postJson(self::TRIAL, $this->form('victim@example.test'))->assertStatus(422)
            ->assertJson(['error' => 'Email not verified. Please verify your email first.']);
        $this->assertFalse(User::where('email', 'victim@example.test')->exists());

        $this->verified('mine@example.test');
        $this->postJson(self::TRIAL, $this->form('mine@example.test'))->assertCreated();
        $this->assertNotNull(User::where('email', 'mine@example.test')->firstOrFail()->email_verified_at);
    }

    public function test_when_the_code_could_not_be_sent_the_sign_up_goes_through_and_is_recorded_unverified(): void
    {
        config(['mail.default' => 'smtp']);
        Mail::shouldReceive('to')->andThrow(new \RuntimeException('Connection could not be established'));
        // An older, unverified code for the address used to turn this fallback into "Email not verified".
        EmailVerificationCode::create(['email' => 'outage@example.test', 'purpose' => 'verify', 'code' => '111111', 'expires_at' => now()->subHour()])
            ->forceFill(['created_at' => now()->subHours(2)])->save();

        $this->postJson('/api/v1/auth/send-code', ['email' => 'outage@example.test', 'name' => 'Signe'])->assertStatus(502);
        $this->postJson(self::TRIAL, $this->form('outage@example.test'))->assertCreated();

        $this->assertNull(User::where('email', 'outage@example.test')->firstOrFail()->email_verified_at);
    }

    public function test_asking_for_a_code_again_too_soon_says_whether_one_is_on_its_way(): void
    {
        $this->postJson('/api/v1/auth/send-code', ['email' => 'soon@example.test'])->assertOk();
        $this->postJson('/api/v1/auth/send-code', ['email' => 'soon@example.test'])->assertStatus(429)->assertJson(['code_sent' => true]);

        // The lock is held, but the request that took it sent nothing (it failed before it got that far).
        SharedCache::store()->add('verification-send:verify:' . sha1('never@example.test'), true, now()->addMinute());
        $this->postJson('/api/v1/auth/send-code', ['email' => 'never@example.test'])->assertStatus(429)->assertJson(['code_sent' => false]);
    }

    public function test_asking_for_a_password_reset_twice_keeps_the_first_emails_code_working(): void
    {
        $user = $this->staffUser($this->org, ['role' => 'manager']);

        $this->postJson('/api/v1/auth/forgot-password', ['email' => $user->email])->assertOk();
        $first = EmailVerificationCode::where('user_id', $user->id)->where('purpose', 'reset')->firstOrFail();
        $this->travel(2)->minutes();
        $this->postJson('/api/v1/auth/forgot-password', ['email' => $user->email])->assertOk();

        $this->assertSame([$first->code], EmailVerificationCode::where('user_id', $user->id)->where('purpose', 'reset')
            ->whereNull('verified_at')->pluck('code')->all(), 'one code, the same in both emails');
        $this->assertTrue($first->fresh()->expires_at->equalTo($first->expires_at), 'and no new lifetime');
        Mail::assertQueued(PasswordResetCodeMail::class, 2);

        $this->postJson('/api/v1/auth/reset-password', ['email' => $user->email, 'code' => $first->code,
            'password' => 'Another-password-2', 'password_confirmation' => 'Another-password-2'])->assertOk();
    }
}
