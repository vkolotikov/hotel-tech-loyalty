<?php

namespace Tests\Feature\Auth;

use App\Models\Organization;
use App\Models\Staff;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Client\Request as OutgoingRequest;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Schema;
use Tests\Concerns\SetsUpAppointmentsSchema;
use Tests\TestCase;

/**
 * POST /v1/auth/activate — billing's "set your password" link (a user or a company's owner added in the billing
 * application). Billing sets the password and names the account; this application then makes the local user and staff
 * records and signs the person in.
 *
 * The endpoint had no test, and from 27 November to 2 December 2026 the activation page never called it (it sent the
 * link's 64-character token to /v1/auth/claim as a six-character code): `frontend/src/pages/activation.test.ts` holds
 * the page to this endpoint, this file holds the endpoint.
 */
class BillingActivationTest extends TestCase
{
    use DatabaseTransactions, SetsUpAppointmentsSchema;

    private const ACTIVATE = '/api/v1/auth/activate';
    private const BILLING = 'https://billing.example.test/api';

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpAppointments();
        Mail::fake();
        Http::preventStrayRequests();
        config(['services.saas.api_url' => self::BILLING]);
        foreach (['users' => 'email_verified_at', 'staff' => 'last_login_at'] as $table => $column) {
            if (!Schema::hasColumn($table, $column)) {
                Schema::table($table, fn ($t) => $t->timestamp($column)->nullable());
            }
        }
        $this->addColumnsIfMissing('organizations', [
            'saas_org_id'            => fn ($t) => $t->string('saas_org_id')->nullable(),
            'subscription_status'    => fn ($t) => $t->string('subscription_status')->nullable(),
            'trial_end'              => fn ($t) => $t->timestamp('trial_end')->nullable(),
            'period_end'             => fn ($t) => $t->timestamp('period_end')->nullable(),
            'plan_features'          => fn ($t) => $t->text('plan_features')->nullable(),
            'entitlements_synced_at' => fn ($t) => $t->timestamp('entitlements_synced_at')->nullable(),
        ]);
        if (!Schema::hasTable('personal_access_tokens')) {
            Schema::create('personal_access_tokens', function ($t) {
                $t->bigIncrements('id'); $t->string('tokenable_type'); $t->unsignedBigInteger('tokenable_id');
                $t->text('name'); $t->string('token', 64)->unique(); $t->text('abilities')->nullable();
                $t->timestamp('last_used_at')->nullable(); $t->timestamp('expires_at')->nullable(); $t->timestamps();
            });
        }
        $this->org->forceFill(['saas_org_id' => 'org_billing_1'])->save();
    }

    protected function tearDown(): void
    {
        foreach (['current_organization_id', 'current_brand_id'] as $bound) {
            if (app()->bound($bound)) { app()->forgetInstance($bound); }
        }
        parent::tearDown();
    }

    /** Billing accepts the link and names the account; its bootstrap answers no subscription. */
    private function billingAccepts(string $email, string $role, string $orgId = 'org_billing_1', string $orgName = 'Riga Studio'): void
    {
        Http::fake([
            self::BILLING . '/auth/reset-password' => Http::response([
                'ok' => true, 'token' => 'billing.jwt.value',
                'user' => ['id' => 'usr_1', 'email' => $email, 'name' => 'New Colleague', 'isSuperAdmin' => false],
                'organization' => ['id' => $orgId, 'slug' => 'riga-studio', 'name' => $orgName, 'role' => $role],
            ]),
            self::BILLING . '/tools/bootstrap' => Http::response(['subscription' => null, 'entitled_product_slugs' => [], 'features' => []]),
        ]);
    }

    private function activate(string $email, string $token = 'tok'): \Illuminate\Testing\TestResponse
    {
        return $this->postJson(self::ACTIVATE, [
            'email' => $email, 'token' => str_pad($token, 64, 'x'), 'password' => 'A-new-password-1',
        ]);
    }

    public function test_a_billing_link_sets_the_password_there_and_signs_the_colleague_in_here(): void
    {
        $this->billingAccepts('colleague@example.test', 'STAFF');

        $answer = $this->activate('Colleague@Example.test')->assertOk()->assertJsonStructure(['token', 'user', 'staff']);

        Http::assertSent(fn (OutgoingRequest $r) => $r->url() === self::BILLING . '/auth/reset-password'
            && $r['email'] === 'colleague@example.test' && strlen((string) $r['token']) === 64 && $r['password'] === 'A-new-password-1');
        $user = User::where('email', 'colleague@example.test')->firstOrFail();
        $this->assertSame('staff', $user->user_type);
        $this->assertSame($this->org->id, (int) $user->organization_id);
        $this->assertNotNull($user->email_verified_at, 'billing accepted the link emailed to this address');
        $this->assertTrue(\Illuminate\Support\Facades\Hash::check('A-new-password-1', $user->password));
        $this->assertSame($user->email, $answer->json('user.email'));
        $this->assertArrayNotHasKey('password', $answer->json('user'));

        $staff = Staff::withoutGlobalScopes()->where('user_id', $user->id)->firstOrFail();
        $this->assertSame($this->org->id, (int) $staff->organization_id);
        $this->assertNotNull($staff->last_login_at, 'an activated colleague is not shown as an open invitation');
    }

    public function test_a_colleague_added_as_staff_gets_no_managers_rights(): void
    {
        $this->billingAccepts('desk@example.test', 'STAFF');

        $this->activate('desk@example.test')->assertOk();

        $staff = Staff::withoutGlobalScopes()->whereHas('user', fn ($q) => $q->where('email', 'desk@example.test'))->firstOrFail();
        $this->assertSame('receptionist', $staff->role);
        $this->assertTrue((bool) $staff->can_award_points);
        $this->assertFalse((bool) $staff->can_redeem_points);
        $this->assertFalse((bool) $staff->can_manage_offers);
        $this->assertFalse((bool) $staff->can_view_analytics);
    }

    public function test_an_owner_of_a_company_new_to_this_application_gets_its_organisation(): void
    {
        $this->billingAccepts('owner@example.test', 'OWNER', 'org_billing_new', 'Harbour Cards');

        $this->activate('owner@example.test')->assertOk();

        $org = Organization::where('saas_org_id', 'org_billing_new')->firstOrFail();
        $this->assertSame('Harbour Cards', $org->name);
        $staff = Staff::withoutGlobalScopes()->where('organization_id', $org->id)->firstOrFail();
        $this->assertSame('super_admin', $staff->role);
        $this->assertTrue((bool) $staff->can_manage_offers);
        $this->assertTrue((bool) $staff->can_view_analytics);
    }

    public function test_a_link_billing_refuses_activates_nothing_and_says_why(): void
    {
        Http::fake([self::BILLING . '/auth/reset-password' => Http::response(['error' => 'Invalid or expired reset link.'], 400)]);

        $this->activate('late@example.test')->assertStatus(400)->assertJson(['error' => 'Invalid or expired reset link.']);

        $this->assertFalse(User::where('email', 'late@example.test')->exists());
    }

    public function test_billing_out_of_reach_is_said_as_such(): void
    {
        Http::fake([self::BILLING . '/auth/reset-password' => fn () => throw new \Illuminate\Http\Client\ConnectionException('timed out')]);

        $this->activate('wait@example.test')->assertStatus(502)
            ->assertJson(['error' => 'Could not reach the account service. Please try again in a moment.']);
    }

    public function test_an_answer_for_another_address_is_not_trusted(): void
    {
        $this->billingAccepts('someone-else@example.test', 'OWNER');

        $this->activate('asked@example.test')->assertStatus(500);

        $this->assertFalse(User::where('email', 'asked@example.test')->exists());
        $this->assertFalse(User::where('email', 'someone-else@example.test')->exists());
    }
}
