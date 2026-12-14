<?php

namespace Tests\Feature\Auth;

use App\Models\Organization;
use App\Models\User;
use App\Services\Crm\EuroReferenceRates;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Client\Request as ClientRequest;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Schema;
use Tests\Concerns\SetsUpAppointmentsSchema;
use Tests\TestCase;

/**
 * Buying HexaTech's workspaces one at a time (owner 2026-11-02): the catalogue the sign-up pages read, the sign-up of
 * a module, and Plan & products — what an organisation holds and adding one more product through billing.
 */
class PlanModulesControllerTest extends TestCase
{
    use DatabaseTransactions, SetsUpAppointmentsSchema;

    private const SAAS = 'https://saas.test/api';

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpAppointments();
        config(['services.saas.api_url' => null, 'admin_access.mode' => 'enforce']);
        Http::preventStrayRequests();
        Mail::fake();
        foreach (['trial_end', 'period_end', 'trial_started_at', 'entitlements_synced_at'] as $column) {
            if (!Schema::hasColumn('organizations', $column)) {
                Schema::table('organizations', fn ($t) => $t->timestamp($column)->nullable());
            }
        }
        if (!Schema::hasColumn('users', 'email_verified_at')) {
            Schema::table('users', fn ($t) => $t->timestamp('email_verified_at')->nullable());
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
        $this->org->forceFill(['entitled_products' => ['loyalty'], 'plan_slug' => 'loyalty', 'subscription_status' => 'TRIALING',
            'trial_end' => now()->addDays(5), 'saas_org_id' => 'saas-org-1'])->save();
    }

    private function withBilling(array $plans, array $subscriptions, array $bootstrapProducts = ['loyalty', 'content']): void
    {
        config(['services.saas.api_url' => self::SAAS, 'services.saas.jwt_secret' => 'plan-modules-test-secret']);
        Http::fake([
            self::SAAS . '/auth/service-token' => Http::response(['token' => 'jwt-for-org'], 200),
            self::SAAS . '/billing/plans' => Http::response(['plans' => $plans], 200),
            self::SAAS . '/billing/subscriptions' => Http::response(['subscriptions' => $subscriptions], 200),
            self::SAAS . '/billing/change-plan' => Http::response(['subscription' => ['id' => 'sub-1']], 200),
            self::SAAS . '/tools/bootstrap' => Http::response([
                'subscription' => ['status' => 'TRIALING', 'plan' => ['slug' => 'loyalty-content'], 'trialEnd' => now()->addDays(5)->toIso8601String(), 'currentPeriodEnd' => now()->addDays(5)->toIso8601String()],
                'entitled_product_slugs' => $bootstrapProducts,
                'features' => ['campaigns' => 'true'],
            ], 200),
        ]);
    }

    private function plan(string $slug, int $amount, ?string $price = null, ?string $yearlyPrice = null, array $features = []): array
    {
        return ['id' => "plan-{$slug}", 'slug' => $slug, 'name' => $slug, 'monthlyAmount' => $amount, 'yearlyAmount' => (int) round($amount * 12 * 0.85),
            'currency' => 'eur', 'trialDays' => 7, 'isActive' => true, 'monthlyPriceId' => $price, 'yearlyPriceId' => $yearlyPrice,
            'planFeatures' => array_map(fn ($k) => ['feature' => ['key' => $k], 'value' => $features[$k]], array_keys($features))];
    }

    private function manager(): static
    {
        return $this->actingAs($this->staff, 'sanctum');
    }

    private function exchangeRates(string $date): void
    {
        config(['cache.shared' => 'array']);
        Http::fake([EuroReferenceRates::URL => Http::response(
            "<Envelope><Cube><Cube time='{$date}'><Cube currency='USD' rate='1.25'/><Cube currency='GBP' rate='0.8'/></Cube></Cube></Envelope>"
        )]);
    }

    public function test_suite_estimates_use_the_bill_currency_and_leave_checkout_prices_unchanged(): void
    {
        $this->exchangeRates(now('Europe/Berlin')->toDateString());
        $this->withBilling([
            array_replace($this->plan('starter', 14900, 'monthly'), ['currency' => 'usd', 'yearlyAmount' => 149000]),
            array_replace($this->plan('growth', 26900), ['currency' => 'usd', 'yearlyAmount' => null]),
            $this->plan('appointments', 8500),
        ], []);
        $this->getJson('/api/v1/plans?display_prices=1')->assertOk()
            ->assertJsonPath('plans.0.currency', 'usd')->assertJsonPath('plans.0.monthlyAmount', 14900)
            ->assertJsonPath('plans.0.monthlyPriceId', 'monthly')->assertJsonPath('plans.0.yearlyAmount', 149000)
            ->assertJsonPath('plans.0.estimates.GBP.monthly_amount', 9536)->assertJsonPath('plans.0.estimates.GBP.yearly_amount', 95360)
            ->assertJsonPath('plans.0.estimates.EUR.monthly_amount', 11920)->assertJsonMissingPath('plans.0.estimates.USD')
            ->assertJsonPath('plans.1.estimates.GBP.yearly_amount', null)
            ->assertJsonPath('plans.2.estimates.GBP.monthly_amount', 6800);
    }

    public function test_product_cards_combined_prices_and_plan_changes_share_one_snapshot(): void
    {
        $this->exchangeRates(now('Europe/Berlin')->toDateString());
        $plans = collect($this->getJson('/api/v1/modules?display_prices=1')->assertOk()->json('plans'))->keyBy('slug');
        $this->assertSame(6800, $plans['loyalty']['estimates']['GBP']['monthly_amount']);
        $this->assertSame(13600, $plans['loyalty-content']['estimates']['GBP']['monthly_amount']);
        $state = $this->manager()->getJson('/api/v1/auth/modules?display_prices=1')->assertOk()->json();
        $this->assertSame('eur', $state['plan']['currency']);
        $this->assertSame(8500, $state['plan']['monthly_amount']);
        $this->assertSame(69360, $state['plan']['estimates']['GBP']['yearly_amount']);
        $products = collect($state['products'])->keyBy('key');
        $this->assertSame(10625, $products['loyalty']['tiers'][1]['estimates']['USD']['monthly_amount']);
        $this->assertSame(-2880, $products['loyalty']['options'][0]['estimates']['GBP']['extra_monthly_amount']);
        $this->assertSame(3120, $products['content']['options'][0]['estimates']['GBP']['extra_monthly_amount']);
        $this->assertSame(6800, $state['choices'][1]['estimates']['GBP']['monthly_amount']);
        Http::assertSentCount(1);
    }

    public function test_no_current_rate_keeps_original_prices_and_unrequested_estimates_do_not_fetch(): void
    {
        $this->exchangeRates(now('Europe/Berlin')->subDays(10)->toDateString());
        $this->getJson('/api/v1/modules')->assertOk()->assertJsonMissingPath('plans.0.estimates');
        Http::assertNothingSent();
        $this->getJson('/api/v1/modules?display_prices=1')->assertOk()->assertJsonMissingPath('plans.0.estimates')
            ->assertJsonPath('plans.0.currency', 'eur')->assertJsonPath('plans.0.monthly_amount', 4900);
        Http::assertSentCount(1);
    }

    public function test_the_catalogue_shows_the_built_in_prices_when_there_is_no_billing(): void
    {
        $plans = collect($this->getJson('/api/v1/modules')->assertOk()->json('plans'))->keyBy('slug');

        // Each of the five products in three packages, then every pair of two products' packages: 15 + 10 × 9. No plan
        // of three (2026-11-04; HexaTech CRM the fourth product since 2026-11-07, HexaTech Time Planner the fifth since
        // 2026-11-09).
        $this->assertCount(105, $plans);
        $this->assertSame(['appointments_lite', 'appointments', 'appointments_pro', 'loyalty_lite', 'loyalty', 'loyalty_pro', 'content_lite', 'content', 'content_pro', 'crm_lite', 'crm', 'crm_pro', 'time_lite', 'time', 'time_pro'], $plans->keys()->take(15)->all());
        $this->assertSame([4900, 8500, 14900], [$plans['time_lite']['monthly_amount'], $plans['time']['monthly_amount'], $plans['time_pro']['monthly_amount']], 'the Time Planner at CRM\'s prices');
        $this->assertSame(['true', '10', '1500'], [$plans['time']['features']['time_management'], $plans['time']['features']['max_team_members'], $plans['time']['features']['ai_monthly_cost_cents']]);
        $this->assertSame([23400, '7500', 'true', 'true'], [$plans['crm_pro-time']['monthly_amount'], $plans['crm_pro-time']['features']['ai_monthly_cost_cents'], $plans['crm_pro-time']['features']['chatbot'], $plans['crm_pro-time']['features']['time_management']]);
        $this->assertArrayNotHasKey('time-crm', $plans->all(), 'a slug names its products in module order');
        $this->assertSame('false', $plans['loyalty']['features']['time_management'], 'only the Time Planner adds the planner');
        $this->assertSame([4900, 8500, 14900], [$plans['crm_lite']['monthly_amount'], $plans['crm']['monthly_amount'], $plans['crm_pro']['monthly_amount']], 'CRM at Loyalty\'s prices');
        $this->assertSame(['true', 'true', '2500'], [$plans['crm']['features']['chatbot'], $plans['crm']['features']['engagement'], $plans['crm']['features']['ai_monthly_cost_cents']]);
        $this->assertSame('4500', $plans['content-crm']['features']['ai_monthly_cost_cents'], 'two AI allowances add up');
        $this->assertSame(['loyalty' => 'standard', 'crm' => 'pro'], $plans['loyalty-crm_pro']['packages']);
        $this->assertArrayNotHasKey('loyalty-content-crm', $plans->all());
        $this->assertSame([4900, 8500, 14900], [$plans['appointments_lite']['monthly_amount'], $plans['appointments']['monthly_amount'], $plans['appointments_pro']['monthly_amount']], 'Appointments at Loyalty\'s prices');
        $this->assertSame([13400, '2'], [$plans['appointments_lite-loyalty']['monthly_amount'], $plans['appointments_lite-loyalty']['features']['max_booking_staff']]);
        $this->assertArrayNotHasKey('appointments-loyalty-content', $plans->all());
        $this->assertSame([8500, 86700, 'eur', true, 'built_in'], [$plans['loyalty']['monthly_amount'], $plans['loyalty']['yearly_amount'], $plans['loyalty']['currency'], $plans['loyalty']['available'], $plans['loyalty']['source']]);
        $this->assertSame([4900, 14900, 3900], [$plans['loyalty_lite']['monthly_amount'], $plans['loyalty_pro']['monthly_amount'], $plans['content_lite']['monthly_amount']]);
        $this->assertSame(17000, $plans['loyalty-content']['monthly_amount']);
        $this->assertSame(['loyalty' => 'pro', 'content' => 'lite'], $plans['loyalty_pro-content_lite']['packages']);
        $this->assertSame('500', $plans['loyalty_lite']['features']['max_loyalty_members']);
        $this->assertSame(15, $this->getJson('/api/v1/modules')->json('yearly_discount_percent'));
    }

    public function test_the_catalogue_shows_what_billing_sells_and_only_module_plans(): void
    {
        $this->withBilling([$this->plan('loyalty', 8900, null, null, ['max_loyalty_members' => '3000']), $this->plan('growth', 26900), $this->plan('content-loyalty', 1)], []);

        $plans = collect($this->getJson('/api/v1/modules')->assertOk()->json('plans'))->keyBy('slug');
        $this->assertCount(105, $plans, 'no full plan, no non-canonical slug');
        $this->assertArrayNotHasKey('growth', $plans->all());
        $this->assertSame([8900, 90780, true, 'billing'], [$plans['loyalty']['monthly_amount'], $plans['loyalty']['yearly_amount'], $plans['loyalty']['available'], $plans['loyalty']['source']]);
        $this->assertSame(['max_loyalty_members' => '3000'], $plans['loyalty']['features'], 'billing\'s features');
        $this->assertFalse($plans['content']['available'], 'billing was read and does not sell it');
    }

    public function test_the_full_plan_list_leaves_the_module_plans_to_their_own_pages(): void
    {
        $this->withBilling([$this->plan('starter', 14900), $this->plan('loyalty', 8500), $this->plan('loyalty-content', 17000),
            $this->plan('appointments', 4900), $this->plan('content', 8500)], []);

        $this->assertSame(['starter', 'appointments'], collect($this->getJson('/api/v1/plans')->assertOk()->json('plans'))->pluck('slug')->all());
    }

    public function test_plan_and_products_shows_what_the_organisation_holds_and_what_adding_costs(): void
    {
        $state = $this->manager()->getJson('/api/v1/auth/modules')->assertOk()->json();

        $this->assertTrue($state['on_modules']);
        $this->assertSame(['loyalty'], $state['modules']);
        $this->assertSame('loyalty', $state['landing']);
        $this->assertTrue($state['can_manage']);
        $this->assertSame(['loyalty' => 'standard'], $state['packages']);
        $this->assertSame(['loyalty', 8500, 86700, 'eur'], [$state['plan']['slug'], $state['plan']['monthly_amount'], $state['plan']['yearly_amount'], $state['plan']['currency']]);
        $this->assertSame(15, $state['yearly_discount_percent']);
        $products = collect($state['products'])->keyBy('key');
        $this->assertSame([true, 'standard', false], [$products['loyalty']['held'], $products['loyalty']['package'], $products['loyalty']['can_remove']]);
        $change = collect($products['loyalty']['options'])->keyBy('package');
        $this->assertSame(['lite', 'pro'], $change->keys()->all(), 'the other packages');
        $this->assertSame(['loyalty_pro', true, 14900, 6400], [$change['pro']['plan_slug'], $change['pro']['available'], $change['pro']['monthly_amount'], $change['pro']['extra_monthly_amount']]);
        $this->assertSame(-3600, $change['lite']['extra_monthly_amount']);
        $this->assertFalse($products['content']['held']);
        $add = collect($products['content']['options'])->keyBy('package');
        $this->assertSame(['lite', 'standard', 'pro'], $add->keys()->all());
        $this->assertSame(['loyalty-content', true, 17000, 8500], [$add['standard']['plan_slug'], $add['standard']['available'], $add['standard']['monthly_amount'], $add['standard']['extra_monthly_amount']]);
        $this->assertSame(['loyalty-content_lite', 3900], [$add['lite']['plan_slug'], $add['lite']['extra_monthly_amount']]);
        $appointments = collect($products['appointments']['options'])->keyBy('package');
        $this->assertSame(['lite', 'standard', 'pro'], $appointments->keys()->all(), 'Appointments added in any of its packages (2026-11-04)');
        $this->assertSame(['appointments_lite-loyalty', true, 13400, 4900], [$appointments['lite']['plan_slug'], $appointments['lite']['available'], $appointments['lite']['monthly_amount'], $appointments['lite']['extra_monthly_amount']]);
    }

    public function test_a_full_customer_is_told_its_plan_has_everything(): void
    {
        $this->org->forceFill(['entitled_products' => ['crm', 'loyalty', 'booking', 'chat'], 'plan_slug' => 'growth'])->save();

        $state = $this->manager()->getJson('/api/v1/auth/modules')->assertOk()->json();
        $this->assertFalse($state['on_modules']);
        $this->assertTrue(collect($state['products'])->every(fn ($p) => $p['held'] === true));
        $this->manager()->postJson('/api/v1/auth/modules/add', ['module' => 'content'])->assertStatus(422)->assertJsonPath('error', 'not_on_modules');
    }

    public function test_without_billing_adding_a_product_changes_the_organisations_own_plan(): void
    {
        $this->manager()->postJson('/api/v1/auth/modules/add', ['module' => 'content'])->assertOk()
            ->assertJsonPath('done', 'added')->assertJsonPath('module', 'content')->assertJsonPath('modules', ['loyalty', 'content']);

        $org = $this->org->fresh();
        $this->assertSame('loyalty-content', $org->plan_slug);
        $this->assertSame(['loyalty', 'content'], $org->entitled_products);
        $this->assertTrue($org->workspaceEnabled('content'));
        $this->assertTrue($org->hasFeature('campaigns'));
        $this->assertDatabaseHas('audit_logs', ['action' => 'plan.module_added']);

        $this->manager()->postJson('/api/v1/auth/modules/add', ['module' => 'content'])->assertStatus(422)->assertJsonPath('error', 'already_held');
    }

    public function test_without_billing_a_package_changes_and_a_product_comes_off(): void
    {
        $this->manager()->postJson('/api/v1/auth/modules/add', ['module' => 'content', 'package' => 'lite'])->assertOk();
        $this->assertSame('loyalty-content_lite', $this->org->fresh()->plan_slug);
        $this->assertSame(['loyalty' => 'standard', 'content' => 'lite'], $this->org->fresh()->planTiers());

        $this->manager()->postJson('/api/v1/auth/modules/package', ['module' => 'loyalty', 'package' => 'pro'])->assertOk()
            ->assertJsonPath('done', 'package')->assertJsonPath('packages', ['loyalty' => 'pro', 'content' => 'lite']);
        $this->assertSame('10000', $this->org->fresh()->plan_features['max_loyalty_members']);
        $this->manager()->postJson('/api/v1/auth/modules/package', ['module' => 'loyalty', 'package' => 'pro'])->assertStatus(422)->assertJsonPath('error', 'same_package');
        $this->manager()->postJson('/api/v1/auth/modules/package', ['module' => 'appointments', 'package' => 'pro'])->assertStatus(422)->assertJsonPath('error', 'not_held');

        $this->manager()->postJson('/api/v1/auth/modules/remove', ['module' => 'content'])->assertOk()->assertJsonPath('modules', ['loyalty']);
        $org = $this->org->fresh();
        $this->assertSame(['loyalty_pro', ['loyalty']], [$org->plan_slug, $org->entitled_products]);
        $this->assertFalse($org->workspaceEnabled('content'));
        $this->manager()->postJson('/api/v1/auth/modules/remove', ['module' => 'loyalty'])->assertStatus(422)->assertJsonPath('error', 'last_product');
        $this->assertDatabaseHas('audit_logs', ['action' => 'plan.module_removed']);
        $this->assertDatabaseHas('audit_logs', ['action' => 'plan.module_package']);
    }

    public function test_a_smaller_package_is_refused_when_the_organisation_has_more_than_it_allows(): void
    {
        foreach (range(1, 3) as $i) {
            $this->staffUser($this->org, ['role' => 'staff']);
        }
        $this->manager()->postJson('/api/v1/auth/modules/package', ['module' => 'loyalty', 'package' => 'lite'])->assertStatus(422)
            ->assertJsonPath('error', 'over_limit')->assertJsonPath('limit_key', 'max_team_members')->assertJsonPath('limit', 2);
        $this->assertSame('loyalty', $this->org->fresh()->plan_slug);
    }

    public function test_content_lite_can_be_chosen_with_one_active_and_three_inactive_colleagues(): void
    {
        $this->org->forceFill(['entitled_products' => ['content'], 'plan_slug' => 'content'])->save();
        foreach (range(1, 3) as $unused) $this->staffUser($this->org, ['role' => 'staff', 'is_active' => false]);
        $this->manager()->postJson('/api/v1/auth/modules/package', ['module' => 'content', 'package' => 'lite'])
            ->assertOk()->assertJsonPath('done', 'package');
        $this->assertSame('content_lite', $this->org->fresh()->plan_slug);
        $this->assertSame('2', $this->org->fresh()->plan_features['max_team_members']);
    }

    public function test_a_trial_on_a_yearly_subscription_changes_package_on_the_yearly_price(): void
    {
        $this->withBilling([$this->plan('loyalty', 8500, 'price_l', 'price_l_y'), $this->plan('loyalty_pro', 14900, 'price_lp', 'price_lp_y', ['max_loyalty_members' => '10000'])],
            [['id' => 'sub-1', 'status' => 'ACTIVE', 'stripeSubscriptionId' => 'sub_stripe_1', 'billingInterval' => 'YEARLY']]);

        $this->manager()->postJson('/api/v1/auth/modules/package', ['module' => 'loyalty', 'package' => 'pro'])->assertOk()->assertJsonPath('charged', 'prorated');
        Http::assertSent(fn (ClientRequest $r) => $r->url() === self::SAAS . '/billing/change-plan' && $r['planId'] === 'plan-loyalty_pro' && $r['interval'] === 'YEARLY');
    }

    public function test_paying_yearly_needs_the_plans_yearly_price(): void
    {
        config(['app.url' => 'https://app.test']);
        $this->withBilling([$this->plan('loyalty', 8500, 'price_l')], [['id' => 'sub-1', 'status' => 'TRIALING']]);
        $this->manager()->postJson('/api/v1/auth/modules/activate', ['interval' => 'YEARLY'])->assertStatus(422)->assertJsonPath('error', 'not_available');
        Http::assertNotSent(fn (ClientRequest $r) => str_ends_with($r->url(), '/billing/activate'));
    }

    public function test_paying_yearly_asks_billing_for_the_yearly_checkout(): void
    {
        config(['app.url' => 'https://app.test']);
        $this->withBilling([$this->plan('loyalty', 8500, 'price_l', 'price_l_y')], [['id' => 'sub-1', 'status' => 'TRIALING']]);
        Http::fake([self::SAAS . '/billing/activate' => Http::response(['checkoutUrl' => 'https://checkout.stripe.test/c/1'], 200)]);

        $this->manager()->postJson('/api/v1/auth/modules/activate', ['interval' => 'YEARLY'])->assertOk()->assertJsonPath('checkoutUrl', 'https://checkout.stripe.test/c/1');
        Http::assertSent(fn (ClientRequest $r) => $r->url() === self::SAAS . '/billing/activate' && $r['interval'] === 'YEARLY' && $r['planSlug'] === 'loyalty'
            && $r['successUrl'] === 'https://app.test/account/products?success=1');
    }

    public function test_plan_and_products_shows_each_package_and_every_choice_that_can_be_paid_for(): void
    {
        $state = $this->manager()->getJson('/api/v1/auth/modules')->assertOk()->json();

        $tiers = collect(collect($state['products'])->firstWhere('key', 'loyalty')['tiers'])->keyBy('package');
        $this->assertSame(['lite', 'standard', 'pro'], $tiers->keys()->all(), 'every package, the one held included');
        $this->assertSame([4900, 8500, 14900], $tiers->pluck('monthly_amount')->values()->all());
        $this->assertSame(['500', '2500', '10000'], $tiers->map(fn ($t) => $t['features']['max_loyalty_members'])->values()->all());
        $this->assertSame([86700, 'eur'], [$tiers['standard']['yearly_amount'], $tiers['standard']['currency']]);
        $crm = collect(collect($state['products'])->firstWhere('key', 'crm')['tiers'])->keyBy('package');
        $this->assertSame([4900, '1000'], [$crm['lite']['monthly_amount'], $crm['lite']['features']['ai_monthly_cost_cents']], 'a product not held shows its packages too');

        $this->assertSame(['loyalty_lite', 'loyalty', 'loyalty_pro'], array_column($state['choices'], 'plan_slug'));
        $this->assertSame([['loyalty' => 'lite'], ['loyalty' => 'standard'], ['loyalty' => 'pro']], array_column($state['choices'], 'packages'));
        $this->assertSame([4900, 8500, 14900], array_column($state['choices'], 'monthly_amount'));
        $this->assertSame([true, true, true], array_column($state['choices'], 'available'));
    }

    public function test_a_plan_of_two_products_lists_all_nine_choices_with_the_pairs_price(): void
    {
        $this->org->forceFill(['entitled_products' => ['loyalty', 'crm_chat'], 'plan_slug' => 'loyalty-crm_pro'])->save();

        $state = $this->manager()->getJson('/api/v1/auth/modules')->assertOk()->json();
        $this->assertSame(['loyalty' => 'standard', 'crm' => 'pro'], $state['packages']);
        $choices = collect($state['choices'])->keyBy('plan_slug');
        $this->assertCount(9, $choices);
        $this->assertSame([9800, ['loyalty' => 'lite', 'crm' => 'lite']], [$choices['loyalty_lite-crm_lite']['monthly_amount'], $choices['loyalty_lite-crm_lite']['packages']]);
        $this->assertSame(23400, $choices['loyalty-crm_pro']['monthly_amount']);
        $this->assertSame(29800, $choices['loyalty_pro-crm_pro']['monthly_amount']);
    }

    public function test_a_full_customer_has_no_choices(): void
    {
        $this->org->forceFill(['entitled_products' => ['crm', 'loyalty', 'booking', 'chat'], 'plan_slug' => 'growth'])->save();

        $state = $this->manager()->getJson('/api/v1/auth/modules')->assertOk()->json();
        $this->assertSame([], $state['choices']);
        $this->assertArrayNotHasKey('tiers', $state['products'][0]);
    }

    public function test_a_trial_is_paid_for_in_the_package_chosen(): void
    {
        config(['app.url' => 'https://app.test']);
        $this->withBilling([$this->plan('loyalty', 8500, 'price_l', 'price_l_y'), $this->plan('loyalty_pro', 14900, 'price_lp', 'price_lp_y')],
            [['id' => 'sub-1', 'status' => 'TRIALING']]);
        Http::fake([self::SAAS . '/billing/activate' => Http::response(['checkoutUrl' => 'https://checkout.stripe.test/c/pro'], 200)]);

        $this->manager()->postJson('/api/v1/auth/modules/activate', ['interval' => 'MONTHLY', 'packages' => ['loyalty' => 'pro']])
            ->assertOk()->assertJsonPath('checkoutUrl', 'https://checkout.stripe.test/c/pro');

        Http::assertSent(fn (ClientRequest $r) => $r->url() === self::SAAS . '/billing/activate' && $r['planSlug'] === 'loyalty_pro'
            && $r['interval'] === 'MONTHLY' && !isset($r['amount']) && $r['successUrl'] === 'https://app.test/account/products?success=1');
        $this->assertSame('loyalty', $this->org->fresh()->plan_slug, 'the plan changes when the payment arrives, not here');
    }

    public function test_paying_without_naming_a_package_pays_for_the_plan_as_it_stands(): void
    {
        config(['app.url' => 'https://app.test']);
        $this->org->forceFill(['plan_slug' => 'loyalty_lite'])->save();
        $this->withBilling([$this->plan('loyalty', 8500, 'price_l'), $this->plan('loyalty_lite', 4900, 'price_ll')], [['id' => 'sub-1', 'status' => 'TRIALING']]);
        Http::fake([self::SAAS . '/billing/activate' => Http::response(['checkoutUrl' => 'https://checkout.stripe.test/c/lite'], 200)]);

        $this->manager()->postJson('/api/v1/auth/modules/activate', [])->assertOk();
        Http::assertSent(fn (ClientRequest $r) => $r->url() === self::SAAS . '/billing/activate' && $r['planSlug'] === 'loyalty_lite');
    }

    public function test_a_plan_that_ended_is_started_again_in_the_package_chosen_and_stripe_returns_here(): void
    {
        config(['app.url' => 'https://app.test']);
        $this->org->forceFill(['subscription_status' => 'EXPIRED', 'trial_end' => now()->subDays(2)])->save();
        $this->withBilling([$this->plan('loyalty', 8500, 'price_l'), $this->plan('loyalty_lite', 4900, 'price_ll', 'price_ll_y')],
            [['id' => 'sub-1', 'status' => 'EXPIRED']]);
        Http::fake([self::SAAS . '/billing/subscribe' => Http::response(['checkoutUrl' => 'https://checkout.stripe.test/c/again'], 200)]);

        $this->manager()->postJson('/api/v1/auth/modules/activate', ['interval' => 'YEARLY', 'packages' => ['loyalty' => 'lite']])
            ->assertOk()->assertJsonPath('checkoutUrl', 'https://checkout.stripe.test/c/again');

        // Before 2026-12-04 neither address was sent, and Stripe returned the customer to the billing application.
        Http::assertSent(fn (ClientRequest $r) => $r->url() === self::SAAS . '/billing/subscribe' && $r['planId'] === 'plan-loyalty_lite'
            && $r['interval'] === 'YEARLY' && $r['successUrl'] === 'https://app.test/account/products?success=1'
            && $r['cancelUrl'] === 'https://app.test/account/products?canceled=1' && !isset($r['amount']));
        Http::assertNotSent(fn (ClientRequest $r) => str_ends_with($r->url(), '/billing/activate'));
    }

    public function test_a_plan_that_ended_and_names_no_package_starts_again_as_it_was_with_the_way_back(): void
    {
        config(['app.url' => 'https://app.test']);
        $this->org->forceFill(['subscription_status' => 'EXPIRED', 'trial_end' => now()->subDays(2)])->save();
        $this->withBilling([$this->plan('loyalty', 8500, 'price_l')], []);
        Http::fake([self::SAAS . '/billing/subscribe' => Http::response(['checkoutUrl' => 'https://checkout.stripe.test/c/same'], 200)]);

        $this->manager()->postJson('/api/v1/auth/modules/activate', ['interval' => 'MONTHLY'])->assertOk()->assertJsonPath('checkoutUrl', 'https://checkout.stripe.test/c/same');
        Http::assertSent(fn (ClientRequest $r) => $r->url() === self::SAAS . '/billing/subscribe' && $r['planId'] === 'plan-loyalty'
            && $r['successUrl'] === 'https://app.test/account/products?success=1');
    }

    public function test_paying_for_a_smaller_package_than_the_organisation_fills_is_refused_before_billing_is_asked(): void
    {
        config(['app.url' => 'https://app.test']);
        $this->withBilling([$this->plan('loyalty', 8500, 'price_l'), $this->plan('loyalty_lite', 4900, 'price_ll', null, ['max_team_members' => '2'])],
            [['id' => 'sub-1', 'status' => 'TRIALING']]);
        foreach (range(1, 3) as $unused) {
            $this->staffUser($this->org, ['role' => 'staff']);
        }

        $this->manager()->postJson('/api/v1/auth/modules/activate', ['packages' => ['loyalty' => 'lite']])
            ->assertStatus(422)->assertJsonPath('error', 'over_limit')->assertJsonPath('limit_key', 'max_team_members')->assertJsonPath('limit', 2);
        Http::assertNotSent(fn (ClientRequest $r) => str_ends_with($r->url(), '/billing/activate'));

        // The package held is paid for whatever the organisation holds: nobody is locked out of paying.
        Http::fake([self::SAAS . '/billing/activate' => Http::response(['checkoutUrl' => 'https://checkout.stripe.test/c/std'], 200)]);
        $this->manager()->postJson('/api/v1/auth/modules/activate', ['packages' => ['loyalty' => 'standard']])->assertOk();
    }

    public function test_a_trial_whose_card_is_saved_is_not_offered_a_second_payment(): void
    {
        config(['app.url' => 'https://app.test']);
        $this->withBilling([$this->plan('loyalty', 8500, 'price_l')],
            [['id' => 'sub-1', 'status' => 'TRIALING', 'stripeSubscriptionId' => 'sub_stripe_1', 'billingInterval' => 'MONTHLY']]);

        $this->assertTrue($this->manager()->getJson('/api/v1/auth/modules')->assertOk()->json('subscription.card_on_file'));
        $this->manager()->postJson('/api/v1/auth/modules/activate', ['interval' => 'MONTHLY'])
            ->assertStatus(422)->assertJsonPath('error', 'card_on_file');
        Http::assertNotSent(fn (ClientRequest $r) => str_ends_with($r->url(), '/billing/activate'));
    }

    public function test_a_trial_without_a_card_says_so_and_staff_or_no_billing_are_not_told(): void
    {
        $this->assertNull($this->manager()->getJson('/api/v1/auth/modules')->assertOk()->json('subscription.card_on_file'), 'no billing: not known');

        $this->withBilling([$this->plan('loyalty', 8500, 'price_l')], [['id' => 'sub-1', 'status' => 'TRIALING', 'stripeSubscriptionId' => null]]);
        $this->assertFalse($this->manager()->getJson('/api/v1/auth/modules')->assertOk()->json('subscription.card_on_file'));

        $staff = $this->staffUser($this->org, ['role' => 'staff']);
        $this->assertNull($this->actingAs($staff, 'sanctum')->getJson('/api/v1/auth/modules')->assertOk()->json('subscription.card_on_file'), 'only whoever may pay is asked about');
    }

    public function test_the_sign_in_answer_names_the_trials_end_until_a_card_is_saved(): void
    {
        $end = $this->org->fresh()->trial_end->toIso8601String();
        $this->assertSame($end, $this->manager()->getJson('/api/v1/auth/me')->assertOk()->json('workspaces.loyalty.trial_end'));

        // Plan & products learns from billing that Stripe has the subscription: the notice has nothing left to offer.
        $this->withBilling([$this->plan('loyalty', 8500, 'price_l')],
            [['id' => 'sub-1', 'status' => 'TRIALING', 'stripeSubscriptionId' => 'sub_stripe_1']]);
        $this->manager()->getJson('/api/v1/auth/modules')->assertOk()->assertJsonPath('subscription.card_on_file', true);
        $this->assertNull($this->manager()->getJson('/api/v1/auth/me')->assertOk()->json('workspaces.loyalty.trial_end'));
    }

    public function test_a_card_billing_no_longer_has_brings_the_trials_end_back(): void
    {
        \App\Services\Billing\TrialCard::note($this->org, true);
        $this->assertNull($this->manager()->getJson('/api/v1/auth/me')->assertOk()->json('workspaces.loyalty.trial_end'));

        $this->withBilling([$this->plan('loyalty', 8500, 'price_l')], [['id' => 'sub-1', 'status' => 'TRIALING', 'stripeSubscriptionId' => null]]);
        $this->manager()->getJson('/api/v1/auth/modules')->assertOk()->assertJsonPath('subscription.card_on_file', false);
        $this->assertSame($this->org->fresh()->trial_end->toIso8601String(),
            $this->manager()->getJson('/api/v1/auth/me')->assertOk()->json('workspaces.loyalty.trial_end'));
    }

    public function test_no_trial_end_is_named_once_the_trial_is_over_or_the_plan_is_paid(): void
    {
        $this->org->forceFill(['subscription_status' => 'TRIALING', 'trial_end' => now()->subHour()])->save();
        $this->assertNull($this->manager()->getJson('/api/v1/auth/me')->assertOk()->json('workspaces.loyalty.trial_end'));

        $this->org->forceFill(['subscription_status' => 'ACTIVE', 'trial_end' => now()->addDays(3)])->save();
        $this->assertNull($this->manager()->getJson('/api/v1/auth/me')->assertOk()->json('workspaces.loyalty.trial_end'));
    }

    public function test_billings_refusal_is_said_in_its_sentence_never_as_its_code(): void
    {
        config(['app.url' => 'https://app.test']);
        $this->withBilling([$this->plan('loyalty', 8500, 'price_l')], [['id' => 'sub-1', 'status' => 'TRIALING']]);
        Http::fake([self::SAAS . '/billing/activate' => Http::sequence()
            ->push(['error' => 'already_subscribed', 'message' => 'A card is already on file for this subscription.'], 409)
            ->push(['error' => 'already_subscribed'], 409)
            ->push(['error' => 'Selected plan has no Stripe price configured for this interval'], 400)]);

        $this->manager()->postJson('/api/v1/auth/modules/activate', [])->assertStatus(502)->assertJsonPath('message', 'A card is already on file for this subscription.');
        $this->manager()->postJson('/api/v1/auth/modules/activate', [])->assertStatus(502)->assertJsonPath('message', 'Billing could not start the payment.');
        $this->manager()->postJson('/api/v1/auth/modules/activate', [])->assertStatus(502)->assertJsonPath('message', 'Selected plan has no Stripe price configured for this interval');
    }

    public function test_paying_names_only_products_the_plan_holds_in_packages_they_are_sold_in(): void
    {
        config(['app.url' => 'https://app.test']);
        $this->withBilling([$this->plan('loyalty', 8500, 'price_l')], [['id' => 'sub-1', 'status' => 'TRIALING']]);

        $this->manager()->postJson('/api/v1/auth/modules/activate', ['packages' => ['content' => 'lite']])->assertStatus(422)->assertJsonPath('error', 'not_held');
        $this->manager()->postJson('/api/v1/auth/modules/activate', ['packages' => ['loyalty' => 'gold']])->assertStatus(422);
        $this->manager()->postJson('/api/v1/auth/modules/activate', ['packages' => 'pro'])->assertStatus(422);
        $this->manager()->postJson('/api/v1/auth/modules/activate', ['packages' => ['loyalty' => 'pro']])->assertStatus(422)->assertJsonPath('error', 'not_available');
        Http::assertNotSent(fn (ClientRequest $r) => str_ends_with($r->url(), '/billing/activate'));
    }

    public function test_a_trial_moves_to_the_larger_plan_in_billing(): void
    {
        $this->withBilling([$this->plan('loyalty', 8500), $this->plan('loyalty-content', 17000)],
            [['id' => 'sub-1', 'status' => 'TRIALING', 'stripeSubscriptionId' => null, 'billingInterval' => 'MONTHLY']]);

        $this->manager()->postJson('/api/v1/auth/modules/add', ['module' => 'content'])->assertOk()
            ->assertJsonPath('charged', 'none')->assertJsonPath('modules', ['loyalty', 'content']);

        Http::assertSent(fn (ClientRequest $r) => $r->url() === self::SAAS . '/billing/change-plan'
            && $r['planId'] === 'plan-loyalty-content' && $r['interval'] === 'MONTHLY' && !isset($r['amount']));
        $this->assertSame(['loyalty', 'content'], $this->org->fresh()->entitled_products, 'synced from billing');
    }

    private const PAID = [['id' => 'sub-1', 'status' => 'ACTIVE', 'stripeSubscriptionId' => 'sub_stripe_1', 'billingInterval' => 'MONTHLY']];

    public function test_a_paid_subscription_does_not_move_to_a_plan_stripe_cannot_charge(): void
    {
        $this->withBilling([$this->plan('loyalty', 8500, 'price_l'), $this->plan('loyalty-content', 17000)], self::PAID);
        $this->manager()->postJson('/api/v1/auth/modules/add', ['module' => 'content'])->assertStatus(422)->assertJsonPath('error', 'not_available');
        Http::assertNotSent(fn (ClientRequest $r) => str_ends_with($r->url(), '/billing/change-plan'));
        $this->assertSame(['loyalty'], $this->org->fresh()->entitled_products);
    }

    public function test_a_paid_subscription_moves_to_a_plan_with_its_own_price_and_is_prorated(): void
    {
        $this->withBilling([$this->plan('loyalty', 8500, 'price_l'), $this->plan('loyalty-content', 17000, 'price_lc')], self::PAID);
        $this->manager()->postJson('/api/v1/auth/modules/add', ['module' => 'content'])->assertOk()->assertJsonPath('charged', 'prorated');
        Http::assertSent(fn (ClientRequest $r) => $r->url() === self::SAAS . '/billing/change-plan' && $r['planId'] === 'plan-loyalty-content');
    }

    public function test_a_product_billing_does_not_sell_cannot_be_added(): void
    {
        $this->withBilling([$this->plan('loyalty', 8500)], [['id' => 'sub-1', 'status' => 'TRIALING']]);
        $this->manager()->postJson('/api/v1/auth/modules/add', ['module' => 'content'])->assertStatus(422)->assertJsonPath('error', 'not_available');
        Http::assertNotSent(fn (ClientRequest $r) => str_ends_with($r->url(), '/billing/change-plan'));
    }

    public function test_a_product_cannot_be_added_to_a_plan_that_ended(): void
    {
        $this->withBilling([$this->plan('loyalty-content', 17000)], [['id' => 'sub-1', 'status' => 'CANCELED']]);
        $this->manager()->postJson('/api/v1/auth/modules/add', ['module' => 'content'])->assertStatus(422)->assertJsonPath('error', 'subscription_inactive');
        Http::assertNotSent(fn (ClientRequest $r) => str_ends_with($r->url(), '/billing/change-plan'));
        $this->assertSame(['loyalty'], $this->org->fresh()->entitled_products);
    }

    public function test_only_owners_and_managers_add_a_product(): void
    {
        $staff = $this->staffUser($this->org, ['role' => 'staff']);
        $this->actingAs($staff, 'sanctum')->getJson('/api/v1/auth/modules')->assertOk()->assertJsonPath('can_manage', false);
        $this->actingAs($staff, 'sanctum')->postJson('/api/v1/auth/modules/add', ['module' => 'content'])->assertForbidden()->assertJsonPath('error', 'not_allowed');
        $this->assertSame(['loyalty'], $this->org->fresh()->entitled_products);
    }

    public function test_signing_up_for_loyalty_alone_lands_in_its_workspace(): void
    {
        $response = $this->postJson('/api/v1/auth/trial', ['name' => 'New Owner', 'email' => 'loyalty-owner@example.test', 'phone' => '+12025550123',
            'hotel_name' => 'Loyal Cafe', 'password' => 'NewAccount123!', 'plan' => 'loyalty', 'industry' => 'restaurant'])->assertCreated();

        // The new trial's end rides with it (2026-12-04): the workspace says it at its top.
        $response->assertJsonPath('user.workspaces.loyalty.landing', true)->assertJsonPath('user.workspaces.loyalty.only', true);
        $this->assertArrayNotHasKey('content', $response->json('user.workspaces'));
        $org = Organization::findOrFail(User::findOrFail($response->json('user.id'))->organization_id);
        $this->assertSame($org->trial_end->toIso8601String(), $response->json('user.workspaces.loyalty.trial_end'));
        $this->assertSame(['loyalty'], $org->planModules());
        $this->assertSame('loyalty', $org->plan_slug);
        $this->assertSame('TRIALING', $org->subscription_status);
    }

    /** Appointments sold on its own like Loyalty and Content (owner 2026-11-04): its trial starts on Standard. */
    public function test_signing_up_for_appointments_alone_lands_in_its_workspace_on_standard(): void
    {
        $response = $this->postJson('/api/v1/auth/trial', ['name' => 'New Owner', 'email' => 'salon-owner@example.test', 'phone' => '+44 7700 900123',
            'hotel_name' => 'Seaside Salon', 'password' => 'NewAccount123!', 'plan' => 'appointments', 'industry' => 'beauty'])->assertCreated();

        $response->assertJsonPath('user.workspaces.appointments.only', true);
        $this->assertArrayNotHasKey('loyalty', $response->json('user.workspaces'));
        $org = Organization::findOrFail(User::findOrFail($response->json('user.id'))->organization_id);
        $this->assertSame(['appointments'], $org->planModules());
        $this->assertSame(['appointments' => 'standard'], $org->planTiers());
        $this->assertSame(['appointments', 'TRIALING', '5'], [$org->plan_slug, $org->subscription_status, $org->plan_features['max_booking_staff'] ?? null]);
        Mail::assertQueued(\App\Mail\WelcomeTrialMail::class, fn ($mail) => str_ends_with($mail->loginUrl, '/appointments/login') && $mail->planName === 'HexaTech Appointments');
    }

    /** 4 Nov 2026: billing's register refused `other` and `services` (422), leaving the trial with no billing record. */
    public function test_an_industry_billing_does_not_know_is_left_out_of_billings_register_and_kept_locally(): void
    {
        config(['services.saas.api_url' => self::SAAS]);
        Http::fake([
            self::SAAS . '/billing/plans' => Http::response(['plans' => [$this->plan('loyalty', 8500)]], 200),
            self::SAAS . '/auth/register' => fn (ClientRequest $r) => in_array($r['industry'] ?? null, [null, 'hotel', 'beauty', 'medical', 'restaurant', 'legal', 'real_estate', 'education', 'fitness', 'hospitality'], true)
                // Its own billing organisation per sign-up, as billing makes one for each register.
                ? Http::response(['token' => 'saas-token', 'organization' => ['id' => 'saas-org-' . $r['email']]], 201)
                : Http::response(['error' => 'Validation failed', 'errors' => ['industry' => ['The selected industry is invalid.']]], 422),
            self::SAAS . '/tools/bootstrap' => Http::response(['subscription' => ['status' => 'TRIALING', 'plan' => ['slug' => 'loyalty']], 'entitled_product_slugs' => ['loyalty']], 200),
        ]);

        foreach (['other' => 'something-else@example.test', 'services' => 'other-services@example.test'] as $industry => $email) {
            $response = $this->postJson('/api/v1/auth/trial', ['name' => 'New Owner', 'email' => $email, 'phone' => '+44 7700 900123',
                'hotel_name' => "Studio {$industry}", 'password' => 'NewAccount123!', 'plan' => 'loyalty', 'industry' => $industry])->assertCreated();

            $org = Organization::findOrFail(User::findOrFail($response->json('user.id'))->organization_id);
            $this->assertSame("saas-org-{$email}", $org->saas_org_id, "the {$industry} trial has its billing record");
            $this->assertSame($industry, $org->industry);
        }
        Http::assertSent(fn (ClientRequest $r) => str_ends_with($r->url(), '/auth/register') && array_key_exists('industry', $r->data()) && $r['industry'] === null);
    }

    public function test_an_industry_billing_knows_is_still_sent_to_it(): void
    {
        config(['services.saas.api_url' => self::SAAS]);
        Http::fake([
            self::SAAS . '/billing/plans' => Http::response(['plans' => [$this->plan('loyalty', 8500)]], 200),
            self::SAAS . '/auth/register' => Http::response(['token' => 'saas-token', 'organization' => ['id' => 'saas-org-spa']], 201),
            self::SAAS . '/tools/bootstrap' => Http::response(['subscription' => ['status' => 'TRIALING', 'plan' => ['slug' => 'loyalty']], 'entitled_product_slugs' => ['loyalty']], 200),
        ]);

        $this->postJson('/api/v1/auth/trial', ['name' => 'New Owner', 'email' => 'spa-owner@example.test', 'phone' => '+44 7700 900123',
            'hotel_name' => 'Seaside Spa', 'password' => 'NewAccount123!', 'plan' => 'loyalty', 'industry' => 'beauty'])->assertCreated();

        Http::assertSent(fn (ClientRequest $r) => str_ends_with($r->url(), '/auth/register') && $r['industry'] === 'beauty' && $r['planSlug'] === 'loyalty');
    }

    public function test_signing_up_for_a_module_billing_does_not_sell_is_refused_before_anything_is_made(): void
    {
        config(['services.saas.api_url' => self::SAAS]);
        Http::fake([self::SAAS . '/billing/plans' => Http::response(['plans' => [$this->plan('loyalty', 8500), $this->plan('growth', 26900)]], 200)]);

        $this->postJson('/api/v1/auth/trial', ['name' => 'New Owner', 'email' => 'content-owner@example.test', 'phone' => '+12025550123',
            'hotel_name' => 'Content Studio', 'password' => 'NewAccount123!', 'plan' => 'content'])
            ->assertStatus(422)->assertJsonPath('error', 'not_available');

        $this->assertDatabaseMissing('users', ['email' => 'content-owner@example.test']);
        Http::assertNotSent(fn (ClientRequest $r) => str_ends_with($r->url(), '/auth/register'));
    }
}
