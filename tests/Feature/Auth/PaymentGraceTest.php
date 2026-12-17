<?php

namespace Tests\Feature\Auth;

use App\Models\Organization;
use App\Models\Staff;
use App\Services\Billing\PaymentGrace;
use App\Services\Billing\SaasBilling;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Client\Request as OutgoingRequest;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Tests\Concerns\SetsUpContentSchema;
use Tests\TestCase;

/**
 * What this application believes about an organisation's subscription when a payment is late, a plan has ended, or
 * billing does not answer the question (review of 2 December 2026).
 */
class PaymentGraceTest extends TestCase
{
    use DatabaseTransactions, SetsUpContentSchema;

    private const BILLING = 'https://billing.example.test/api';

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpContent();
        config(['services.saas.api_url' => null, 'services.saas.jwt_secret' => 'grace-test-secret',
            'services.saas.platform_admin_emails' => '', 'admin_access.mode' => 'enforce']);
        Http::preventStrayRequests();
        if (!Schema::hasColumn('users', 'email_verified_at')) {
            Schema::table('users', fn ($table) => $table->timestamp('email_verified_at')->nullable());
        }
        foreach (['saas_org_id' => 'string', 'trial_end' => 'timestamp', 'period_end' => 'timestamp',
            'plan_features' => 'text', 'entitlements_synced_at' => 'timestamp'] as $column => $type) {
            if (!Schema::hasColumn('organizations', $column)) {
                Schema::table('organizations', fn ($table) => $table->{$type}($column)->nullable());
            }
        }
        $this->org->forceFill(['subscription_status' => 'ACTIVE', 'entitled_products' => ['content'], 'plan_slug' => 'content',
            'saas_org_id' => 'org_billing_grace'])->save();
    }

    private function posts(): \Illuminate\Testing\TestResponse
    {
        return $this->actingAs($this->manager, 'sanctum')->getJson($this->api('posts'));
    }

    public function test_a_failed_renewal_keeps_the_organisation_working_for_three_days_and_no_longer(): void
    {
        // The trial this customer once had ended long ago; they have paid since.
        $this->org->forceFill(['subscription_status' => 'PAST_DUE', 'trial_end' => now()->subMonths(2)])->save();

        $this->posts()->assertOk();
        $this->assertSame('PAST_DUE', $this->org->fresh()->subscription_status, 'a late payment is not an expired trial');

        $this->travel(2)->days();
        $this->posts()->assertOk();

        $this->travel(2)->days();
        $this->posts()->assertForbidden()->assertJsonPath('error', 'subscription_required')
            ->assertJsonPath('message', 'Your most recent payment failed. Please update your payment method to restore access.');
    }

    public function test_paying_again_ends_the_grace_clock_so_a_later_failure_gets_its_own_three_days(): void
    {
        SaasBilling::noteLateOrEnded($this->org, ['subscription' => ['status' => 'PAST_DUE']]);
        $this->travel(10)->days();
        $this->assertFalse(PaymentGrace::running($this->org));

        SaasBilling::noteLateOrEnded($this->org, ['subscription' => ['status' => 'ACTIVE']]);
        SaasBilling::noteLateOrEnded($this->org, ['subscription' => ['status' => 'PAST_DUE']]);

        $this->assertTrue(PaymentGrace::running($this->org));
    }

    public function test_a_plan_that_ended_at_billing_ends_here_too(): void
    {
        // Billing: no live subscription, the last one was cancelled. The local row kept "ACTIVE" for ever.
        SaasBilling::noteLateOrEnded($this->org, ['subscription' => null, 'subscription_status' => 'CANCELED']);
        $this->assertSame('CANCELED', $this->org->subscription_status);

        // A trial that ran out unpaid is CANCELED at billing and EXPIRED here.
        $this->org->subscription_status = 'TRIALING';
        SaasBilling::noteLateOrEnded($this->org, ['subscription' => null, 'subscription_status' => 'CANCELED']);
        $this->assertSame('EXPIRED', $this->org->subscription_status);
    }

    public function test_an_older_billing_that_does_not_say_leaves_the_status_as_it_is(): void
    {
        SaasBilling::noteLateOrEnded($this->org, ['subscription' => null]);

        $this->assertSame('ACTIVE', $this->org->subscription_status);
    }

    public function test_a_teammate_billing_does_not_know_refreshes_the_plan_through_the_organisations_owner(): void
    {
        config(['services.saas.api_url' => self::BILLING]);
        $owner = $this->staffUser($this->org, ['role' => 'super_admin']);
        Staff::where('user_id', $this->manager->id)->update(['role' => 'staff']);
        // The trial became a paid plan while only the teammate was signing in.
        $this->org->forceFill(['subscription_status' => 'TRIALING', 'trial_end' => now()->subDay()])->save();

        Http::fake([
            self::BILLING . '/auth/service-token' => fn (OutgoingRequest $r) => $r['email'] === $owner->email
                ? Http::response(['token' => 'owner.jwt'])
                : Http::response(['error' => 'User not found'], 404),
            self::BILLING . '/tools/bootstrap' => Http::response([
                'subscription' => ['status' => 'ACTIVE', 'plan' => ['slug' => 'content'], 'trialEnd' => null,
                    'currentPeriodEnd' => now()->addMonth()->toIso8601String()],
                'subscription_status' => 'ACTIVE', 'entitled_product_slugs' => ['content'], 'features' => ['content_planner' => true],
            ]),
        ]);

        $request = Request::create('/api/v1/auth/subscription');
        $request->setUserResolver(fn () => $this->manager);
        $billing = app(SaasBilling::class);
        $token = $billing->getSaasToken($request);

        $this->assertSame('owner.jwt', $token);
        Http::assertSent(fn (OutgoingRequest $r) => $r->url() === self::BILLING . '/auth/service-token' && $r['email'] === $owner->email
            && $r->header('X-Service-Signature') === [hash_hmac('sha256', $owner->email . '|org_billing_grace', 'grace-test-secret')]);

        $billing->syncEntitlementsFromSaas($request, (string) $token);
        $this->assertSame('ACTIVE', Organization::findOrFail($this->org->id)->subscription_status);
    }

    /**
     * Owner 2026-12-04: the breaker is each organisation's own. It was one key for the whole container, so one
     * organisation's call that timed out made the Billing page of every other say "could not connect" for a minute.
     */
    public function test_billing_timing_out_for_one_organisation_does_not_stop_anothers(): void
    {
        config(['services.saas.api_url' => self::BILLING]);
        $slowOrg = Organization::create(['name' => 'Slow Org', 'slug' => 'slow-org-' . uniqid(), 'saas_org_id' => 'org_billing_slow']);
        $slowOwner = $this->staffUser($slowOrg, ['role' => 'super_admin']);
        // Counted here: a call that fails to connect is not among the requests Http::fake records.
        $asked = ['org_billing_slow' => 0, 'org_billing_grace' => 0];
        Http::fake([self::BILLING . '/auth/service-token' => function (OutgoingRequest $r) use (&$asked) {
            $asked[$r['orgId']]++;
            if ($r['orgId'] === 'org_billing_slow') {
                throw new \Illuminate\Http\Client\ConnectionException('cURL error 28: Operation timed out');
            }

            return Http::response(['token' => 'mine.jwt']);
        }]);
        $asking = function (\App\Models\User $user): ?string {
            $request = Request::create('/api/v1/auth/subscription');
            $request->setUserResolver(fn () => $user);

            return app(SaasBilling::class)->getSaasToken($request);
        };

        $this->assertNull($asking($slowOwner));
        $this->assertSame('mine.jwt', $asking($this->manager), 'another organisation is still answered');
        $this->assertSame(['org_billing_slow' => 1, 'org_billing_grace' => 1], $asked);

        // The organisation that timed out is still spared a second wait for the minute.
        $this->assertNull($asking($slowOwner));
        $this->assertSame(1, $asked['org_billing_slow']);
        $this->travel(61)->seconds();
        $this->assertNull($asking($slowOwner));
        $this->assertSame(2, $asked['org_billing_slow']);
    }

    public function test_an_owner_billing_knows_is_asked_for_directly(): void
    {
        config(['services.saas.api_url' => self::BILLING]);
        Http::fake([self::BILLING . '/auth/service-token' => Http::response(['token' => 'mine.jwt'])]);
        $request = Request::create('/api/v1/auth/subscription');
        $request->setUserResolver(fn () => $this->manager);

        $this->assertSame('mine.jwt', app(SaasBilling::class)->getSaasToken($request));
        Http::assertSentCount(1);
    }

    public function test_billing_summary_uses_first_failure_for_grace_and_never_grants_grace_to_unpaid(): void
    {
        $this->org->forceFill(['subscription_status' => 'PAST_DUE', 'period_end' => now()->addMonth()])->save();
        $url = '/api/v1/auth/subscription';
        $this->actingAs($this->manager, 'sanctum')->getJson($url)
            ->assertOk()->assertJsonPath('active', true)->assertJsonPath('status', 'PAST_DUE_GRACE');
        $this->travel(4)->days();
        $this->getJson($url)->assertOk()->assertJsonPath('active', false)->assertJsonPath('status', 'PAST_DUE');
        $this->org->update(['subscription_status' => 'UNPAID']);
        $this->getJson($url)->assertOk()->assertJsonPath('active', false)->assertJsonPath('graceUntil', null);
    }

    public function test_a_scheduled_end_and_interval_survive_a_local_sign_in(): void
    {
        SaasBilling::noteLateOrEnded($this->org, ['subscription' => ['status'=>'ACTIVE', 'billingInterval'=>'YEARLY',
            'cancelAtPeriodEnd'=>true, 'providerLinked'=>true, 'checkoutReference'=>'not-a-cached-confirmation']]);
        $this->actingAs($this->manager, 'sanctum')->getJson('/api/v1/auth/subscription')
            ->assertOk()->assertJsonPath('billingInterval','YEARLY')->assertJsonPath('cancelAtPeriodEnd',true)
            ->assertJsonMissingPath('checkoutReference');
    }
}
