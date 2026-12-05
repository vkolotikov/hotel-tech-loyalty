<?php

namespace Tests\Feature\Auth;

use App\Models\EmailVerificationCode;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Client\Request as OutgoingRequest;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Schema;
use Tests\Concerns\SetsUpAppointmentsSchema;
use Tests\TestCase;

/**
 * Which password signs a staff member in after they set a new one here.
 *
 * Sign-in falls back to billing when the local password does not match, and takes the password billing accepts as
 * the local one. Billing was never told of a reset made here: the password the person had just replaced kept working,
 * and signing in with it put it back over the new one (found 2 December 2026).
 */
class PasswordAuthorityTest extends TestCase
{
    use DatabaseTransactions, SetsUpAppointmentsSchema;

    private const BILLING = 'https://billing.example.test/api';
    private const SECRET = 'password-test-shared-secret-not-used-anywhere-else';

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpAppointments();
        config(['services.saas.api_url' => self::BILLING, 'services.saas.jwt_secret' => self::SECRET]);
        Http::preventStrayRequests();
        Mail::fake();
        if (Schema::hasIndex('users', 'users_email_unique')) {
            (require database_path('migrations/2026_05_25_120000_users_email_unique_per_org_for_staff.php'))->up();
        }
        foreach (['users' => 'email_verified_at', 'staff' => 'last_login_at'] as $table => $column) {
            if (!Schema::hasColumn($table, $column)) {
                Schema::table($table, fn ($t) => $t->timestamp($column)->nullable());
            }
        }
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
        $this->user = $this->staffUser($this->org, ['role' => 'super_admin']);
        $this->user->forceFill(['password' => Hash::make('The-old-password-1')])->save();
    }

    protected function tearDown(): void
    {
        foreach (['current_organization_id', 'current_brand_id'] as $bound) {
            if (app()->bound($bound)) { app()->forgetInstance($bound); }
        }
        parent::tearDown();
    }

    /** Billing as it stands: it still holds the old password and accepts it. */
    private function billingStillAcceptsTheOldPassword(): void
    {
        Http::fake([
            self::BILLING . '/auth/service-set-password' => Http::response(['error' => 'Not found'], 404),
            self::BILLING . '/auth/service-verify-password' => fn (OutgoingRequest $r) => $r['password'] === 'The-old-password-1'
                ? Http::response(['user' => ['email' => $this->user->email, 'name' => 'Owner'], 'organization' => ['id' => 'org_x', 'slug' => 'x', 'name' => 'X', 'role' => 'OWNER']])
                : Http::response(['error' => 'Invalid credentials'], 401),
        ]);
    }

    private function reset(string $password): void
    {
        $this->postJson('/api/v1/auth/forgot-password', ['email' => $this->user->email])->assertOk();
        $code = EmailVerificationCode::where('user_id', $this->user->id)->where('purpose', 'reset')->whereNull('verified_at')->firstOrFail()->code;
        $this->postJson('/api/v1/auth/reset-password', ['email' => $this->user->email, 'code' => $code,
            'password' => $password, 'password_confirmation' => $password])->assertOk();
        $this->app['auth']->forgetGuards();
    }

    private function signIn(string $password): \Illuminate\Testing\TestResponse
    {
        return $this->postJson('/api/v1/auth/login', ['email' => $this->user->email, 'password' => $password]);
    }

    public function test_after_a_reset_the_old_password_no_longer_signs_in_and_cannot_come_back(): void
    {
        $this->billingStillAcceptsTheOldPassword();
        $this->reset('The-new-password-2');

        $this->signIn('The-old-password-1')->assertStatus(422);

        $this->assertTrue(Hash::check('The-new-password-2', $this->user->fresh()->password), 'the new password was not written over');
        Http::assertNotSent(fn (OutgoingRequest $r) => str_ends_with($r->url(), '/auth/service-verify-password'));
        $this->signIn('The-new-password-2')->assertOk();
    }

    public function test_a_reset_tells_billing_the_new_password(): void
    {
        Http::fake([self::BILLING . '/auth/service-set-password' => Http::response(['ok' => true])]);

        $this->reset('The-new-password-2');

        Http::assertSent(fn (OutgoingRequest $r) => $r->url() === self::BILLING . '/auth/service-set-password'
            && $r['email'] === $this->user->email && $r['password'] === 'The-new-password-2'
            && $r->header('X-Service-Signature') === [hash_hmac('sha256', $this->user->email . '|set-password', self::SECRET)]);
    }

    public function test_billing_out_of_reach_does_not_fail_the_reset(): void
    {
        Http::fake([self::BILLING . '/auth/service-set-password' => fn () => throw new \Illuminate\Http\Client\ConnectionException('timed out')]);

        $this->reset('The-new-password-2');

        $this->assertTrue(Hash::check('The-new-password-2', $this->user->fresh()->password));
    }

    public function test_an_account_that_never_set_a_password_here_still_signs_in_with_billings(): void
    {
        // Created in billing with a password of its own; this application only has the row from an earlier session.
        $this->billingStillAcceptsTheOldPassword();
        $this->user->forceFill(['password' => Hash::make('Something-else-9')])->save();

        $this->signIn('The-old-password-1')->assertOk();
    }
}
