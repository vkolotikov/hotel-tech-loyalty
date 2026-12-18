<?php

namespace Tests\Feature\Auth;

use App\Models\Staff;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Client\Request as OutgoingRequest;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Tests\Concerns\SetsUpContentSchema;
use Tests\TestCase;

class SubscriptionAccountTest extends TestCase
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
        if (! Schema::hasColumn('users', 'email_verified_at')) {
            Schema::table('users', fn ($table) => $table->timestamp('email_verified_at')->nullable());
        }
        foreach (['saas_org_id' => 'string', 'trial_end' => 'timestamp', 'period_end' => 'timestamp',
            'plan_features' => 'text', 'entitlements_synced_at' => 'timestamp'] as $column => $type) {
            if (! Schema::hasColumn('organizations', $column)) {
                Schema::table('organizations', fn ($table) => $table->{$type}($column)->nullable());
            }
        }
        config(['services.saas.api_url' => self::BILLING]);
        $this->org->forceFill(['subscription_status' => 'ACTIVE', 'entitled_products' => ['content'], 'plan_slug' => 'content',
            'saas_org_id' => 'org_billing_grace'])->save();
    }

    private const PATH = '/api/v1/auth/subscription/account';

    public function test_an_owner_can_review_their_own_recent_payments_without_cache_or_an_upstream_identifier(): void
    {
        $owner = $this->staffUser($this->org, ['role' => 'super_admin']);
        Http::fake([
            self::BILLING.'/auth/service-token' => Http::response(['token' => 'test-billing-owner']),
            self::BILLING.'/billing/account' => Http::response(['organizationId' => $this->org->saas_org_id, 'name' => 'Example',
                'subscription' => ['status' => 'PAST_DUE', 'interval' => 'YEARLY'], 'invoices' => [['amount' => 81300]]]),
        ]);
        $answer = $this->actingAs($owner, 'sanctum')->getJson(self::PATH)->assertOk()
            ->assertJsonPath('subscription.interval', 'YEARLY')->assertJsonPath('invoices.0.amount', 81300)
            ->assertJsonMissingPath('organizationId');
        $this->assertNotNull($answer->json('graceUntil'));
        $this->assertTrue($answer->headers->hasCacheControlDirective('no-store'));
    }

    public function test_staff_cannot_read_invoices_or_change_renewal(): void
    {
        Staff::where('user_id', $this->manager->id)->update(['role' => 'staff']);
        $this->actingAs($this->manager, 'sanctum')->getJson(self::PATH)->assertForbidden();
        $this->postJson(self::PATH.'/renewal', ['id' => 'sub_fixture', 'action' => 'cancel'])->assertForbidden();
    }

    public function test_a_manager_without_a_billing_identity_cannot_borrow_the_owners_payment_access(): void
    {
        $this->staffUser($this->org, ['role' => 'super_admin']);
        Http::fake([self::BILLING.'/auth/service-token' => Http::response([], 404)]);
        $this->actingAs($this->manager, 'sanctum')->getJson(self::PATH)->assertForbidden();
        $this->postJson(self::PATH.'/renewal', ['id' => 'sub_fixture', 'action' => 'cancel'])->assertForbidden();
        Http::assertNotSent(fn (OutgoingRequest $r) => str_contains($r->url(), '/billing/')
            || $r['email'] !== $this->manager->email);
    }

    public function test_billing_data_for_a_different_organisation_is_never_returned(): void
    {
        Http::fake([
            self::BILLING.'/auth/service-token' => Http::response(['token' => 'test-billing-owner']),
            self::BILLING.'/billing/account' => Http::response(['organizationId' => 'another_org', 'invoices' => [['amount' => 81300]]]),
        ]);
        $this->actingAs($this->manager, 'sanctum')->getJson(self::PATH)->assertForbidden()->assertDontSee('81300');
    }

    public function test_only_confirmed_period_end_changes_are_accepted(): void
    {
        $contract = ['id' => 'sub_fixture', 'organizationId' => $this->org->saas_org_id, 'status' => 'ACTIVE', 'stripeSubscriptionId' => 'sub_linked'];
        $endpoint = self::BILLING.'/billing/subscriptions';
        Http::fake([
            self::BILLING.'/auth/service-token' => Http::response(['token' => 'test-billing-owner']),
            $endpoint => Http::sequence()
                ->push(['subscriptions' => [$contract]])
                ->push(['subscriptions' => [$contract]])
                ->push(['subscriptions' => [$contract + ['cancelAtPeriodEnd' => true]]]),
            $endpoint.'/sub_fixture/cancel' => Http::response(['subscription' => $contract + ['cancelAtPeriodEnd' => true]]),
            $endpoint.'/sub_fixture/resume' => Http::response(['subscription' => $contract + ['cancelAtPeriodEnd' => false]]),
            self::BILLING.'/tools/bootstrap' => Http::response(['subscription' => $contract + ['plan' => ['slug' => 'content']],
                'entitled_product_slugs' => ['content'], 'subscription_status' => 'ACTIVE', 'features' => []]),
        ]);
        $this->actingAs($this->manager, 'sanctum');
        $path = self::PATH.'/renewal';
        $this->postJson($path, ['id' => 'sub_fixture', 'action' => 'cancel', 'immediately' => true])->assertStatus(422);
        $this->postJson($path, ['id' => 'sub_stale', 'action' => 'cancel'])->assertStatus(409);
        $this->postJson($path, ['id' => 'sub_fixture', 'action' => 'cancel'])->assertOk()->assertJsonPath('ending', true);
        $this->postJson($path, ['id' => 'sub_fixture', 'action' => 'resume'])->assertOk()->assertJsonPath('ending', false);
        Http::assertSent(fn (OutgoingRequest $r) => $r->url() === $endpoint.'/sub_fixture/cancel' && $r->data() === []);
    }
}
