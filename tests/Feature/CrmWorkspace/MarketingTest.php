<?php

namespace Tests\Feature\CrmWorkspace;

use App\Models\Inquiry;
use App\Services\Crm\Marketing\Acquisition;
use App\Services\Crm\Marketing\Journey;
use App\Services\Crm\Marketing\Performance;
use App\Services\Crm\Marketing\Platforms;
use App\Services\Crm\Marketing\Profile;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Tests\Concerns\SetsUpCrmWorkspace;
use Tests\TestCase;

class MarketingTest extends TestCase
{
    use DatabaseTransactions, SetsUpCrmWorkspace;

    private array $scope;

    private array $settings;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpCrmWorkspace();
        $this->setUpLeadAssistantTables();
        foreach (['external_source', 'external_id', 'payment_status', 'fulfillment_stage', 'lost_reason_id', 'fulfillment_started_at', 'paid_amount'] as $key) {
            if (! Schema::hasColumn('inquiries', $key)) {
                Schema::table('inquiries', fn ($t) => $t->string($key)->nullable());
            }
        }
        foreach (['deal_product' => '2026_12_14_100000_add_deal_payment_sources', 'qbo_invoice_id' => '2026_12_09_180000_add_quickbooks_invoice_to_inquiries',
            'marketing' => '2026_12_16_100000_add_crm_marketing'] as $column => $file) {
            if (! Schema::hasColumn('inquiries', $column)) {
                (require database_path("migrations/$file.php"))->up();
            }
        }
        if (! Schema::hasColumn('chat_conversations', 'marketing_attribution')) {
            Schema::table('chat_conversations', fn ($t) => $t->json('marketing_attribution')->nullable());
        }
        $this->scope = ['organization_id' => $this->org->id, 'brand_id' => $this->brandId];
        $this->settings = ['currency' => 'EUR', 'sites' => [['host' => 'shop.de', 'country' => 'DE', 'property' => '123456']],
            'collect_clicks' => true, 'google_ads' => '1234567890', 'uploads' => false, 'payment_received' => '6132'];
        Profile::save($this->scope, $this->settings);
        Http::preventStrayRequests();
    }

    private function record(array $fields = []): Inquiry
    {
        $lead = Inquiry::findOrFail($this->lead($fields + ['created_at' => now()]));
        DB::table('guests')->where('id', $lead->guest_id)->update(['email' => 'customer@shop.de']);

        return $lead;
    }

    private function receive(Inquiry $lead, array $changes = []): Inquiry
    {
        $first = ['utm_source' => 'google', 'utm_medium' => 'cpc', 'website' => 'shop.de', 'utm_id' => '1289', 'utm_content' => '345',
            'utm_term' => 'metal cards', 'landing' => '/products', 'observed_at' => now()->subHour()->toIso8601String()];
        Journey::receive($lead, ['contact' => ['email' => 'customer@shop.de'], 'marketing' => $changes + ['first' => $first, 'last' => ['channel' => 'direct'],
            'analytics' => true, 'events' => ['builder_entered', 'quote_saved'], 'ad_user_data' => true, 'clicks' => ['gclid' => 'synthetic-click']]], $this->brandId);

        return $lead->refresh();
    }

    private function report(array $params = []): array
    {
        return app(Performance::class)->report($this->org->id, [$this->brandId], CarbonImmutable::now()->subDay(), CarbonImmutable::now()->addDay(), $params);
    }

    public function test_direct_return_duplicate_sync_payment_refund_cost_and_consent_revocation(): void
    {
        $row = $this->receive($this->record());
        $this->receive($row, ['first' => ['utm_source' => 'email', 'utm_medium' => 'email']]);
        $this->assertSame('google_ads', $row->marketing['last']['channel']);
        $this->assertSame('1289', $row->marketing['first']['campaign_id']);
        $this->assertSame('DE', $row->marketing['last']['country']);
        $this->assertSame(1, DB::table('crm_marketing_matches')->count());
        $this->assertStringNotContainsString('synthetic-click', json_encode($row));
        $this->assertStringNotContainsString('synthetic-click', DB::table('crm_marketing_matches')->value('encrypted'));
        $this->assertSame(0, $this->report()['summary']['paid']);
        $row->update(['status' => 'Qualified']);
        $row->forceFill(['payment_status' => 'paid', 'paid_amount' => 120, 'currency' => 'EUR'])->save();
        $row->marketing = $row->marketing + ['net_amount' => 100, 'costs' => ['production' => 40, 'shipping' => 4, 'packaging' => 2, 'processing' => 4]];
        $row->save();
        $spend = [['channel' => 'google_ads', 'account' => '1234567890', 'day' => now()->toDateString(), 'campaign_id' => '1289', 'campaign' => 'Search', 'currency' => 'EUR',
            'impressions' => 50, 'clicks' => 10, 'cost' => 20]];
        Profile::spend($this->scope, $spend);
        Profile::spend($this->scope, $spend);
        $report = $this->report(['group' => 'campaign']);
        $this->assertCount(1, $report['groups']);
        foreach (['paid' => 1, 'new' => 1, 'qualified' => 1, 'revenue' => 100, 'profit' => 50, 'after_ads' => 30, 'roas' => 5, 'cpc' => 2, 'cac' => 20, 'quotes' => 1] as $k => $expected) {
            $this->assertEquals($expected, $report['summary'][$k], $k);
        }
        $this->assertNull($this->report(['website' => 'shop.de'])['summary']['spend']);
        $this->assertSame(1, $this->report(['basis' => 'payment'])['summary']['paid']);
        $row->update(['payment_status' => 'refunded']);
        $this->assertSame(0, $this->report()['summary']['paid']);
        $this->assertSame(1, $this->report()['summary']['refunds']);
        $this->receive($row, ['analytics' => false]);
        $this->assertSame('denied', $row->marketing['consent']);
        $this->assertArrayNotHasKey('first', $row->marketing);
        $this->assertSame(0, DB::table('crm_marketing_matches')->count());
    }

    public function test_estimates_use_payment_day_product_and_currency_without_changing_actuals(): void
    {
        $rule = ['product' => 'Cards', 'currency' => 'EUR', 'from' => now()->toDateString(),
            'production' => 20, 'packaging' => 4, 'processing' => 1, 'shipping' => 5, 'percent' => '2.50'];
        $rules = [array_replace($rule, ['from' => now()->addDay()->toDateString(), 'shipping' => 20]),
            array_replace($rule, ['from' => now()->subDay()->toDateString(), 'production' => 15]), $rule];
        Profile::save($this->scope, $this->settings + ['cost_rules' => $rules]);
        Profile::save($this->scope, $this->settings);
        $lead = $this->receive($this->record());
        $lead->forceFill(['payment_status' => 'paid', 'paid_amount' => 120, 'currency' => 'EUR', 'deal_product' => ' cards '])->save();
        $this->assertSame(1, $this->report()['health']['missing_net']);
        $this->assertNull($this->report()['summary']['estimated_profit']);
        $lead->marketing = $lead->marketing + ['net_amount' => 100];
        $lead->save();
        $report = $this->report();
        $this->assertNull($report['summary']['profit']);
        $this->assertNull($report['summary']['estimated_after_ads']);
        $this->assertEquals(67, $report['summary']['estimated_profit']);
        $this->assertArrayNotHasKey('costs', $lead->refresh()->marketing);
        Profile::spend($this->scope, [['day' => now()->toDateString(), 'channel' => 'google_ads', 'campaign_id' => '1289',
            'account' => '1234567890', 'currency' => 'EUR', 'cost' => 20, 'clicks' => 4, 'impressions' => 20]]);
        $this->assertEquals(47, $this->report()['summary']['estimated_after_ads']);
        Profile::save($this->scope, $this->settings + ['cost_rules' => [array_replace($rule, ['currency' => 'GBP'])]]);
        $this->assertNull($this->report()['summary']['estimated_profit']);
        Profile::save($this->scope, $this->settings + ['cost_rules' => $rules]);
        $lead->marketing = $lead->marketing + ['costs' => ['production' => 15, 'packaging' => 0, 'processing' => 0, 'shipping' => 0]];
        $lead->save();
        $this->assertEquals(85, $this->report()['summary']['profit']);
        $this->assertNull($this->report()['summary']['estimated_profit']);
        $this->expectException(\Illuminate\Validation\ValidationException::class);
        Profile::validate($this->settings + ['cost_rules' => [$rule, array_replace($rule, ['product' => 'cards'])]]);
    }

    public function test_daily_import_health_tracks_empty_reports_failure_recovery_and_account_changes(): void
    {
        $settings = $this->settings + ['sync_daily' => true];
        Profile::save($this->scope, $settings);
        $this->assertSame('disconnected', $this->report()['imports'][0]['state']);
        Profile::save($this->scope, $settings + ['keys' => ['google_refresh' => 'synthetic-refresh']]);
        $this->assertSame('pending', $this->report()['imports'][0]['state']);
        $this->artisan('marketing:spend')->assertFailed();
        $this->assertSame(1, $this->report()['health']['sync_failures']);
        $today = now()->toDateString();
        \App\Services\Crm\Marketing\ReportingHealth::record($this->scope, $settings, 'google_ads', 0, $today);
        Profile::save($this->scope, $settings + ['daily_status' => []]);
        $this->assertSame('ok', $this->report()['imports'][0]['state']);
        $this->assertSame(0, $this->report()['imports'][0]['rows']);
        $this->travel(37)->hours();
        $this->assertSame('stale', $this->report()['imports'][0]['state']);
        Profile::save($this->scope, array_replace($settings, ['google_ads' => '1234567891']));
        \App\Services\Crm\Marketing\ReportingHealth::record($this->scope, $settings, 'google_ads', 10, $today);
        $this->assertNull($this->report()['imports'][0]['through']);
    }

    public function test_channel_evidence_and_untrusted_inputs(): void
    {
        foreach ([
            [['referrer' => 'google.de'], 'google_organic'], [['utm_source' => 'google'], 'unknown'], [['utm_source' => 'next'], 'unknown'],
            [['utm_source' => 'chatgpt', 'utm_medium' => 'paid'], 'chatgpt_ads'], [['referrer' => 'chatgpt.com'], 'chatgpt'],
            [['referrer' => 'perplexity.ai'], 'perplexity'], [['referrer' => 'bing.com'], 'bing'], [['referrer' => 'facebook.com'], 'social'],
            [['utm_medium' => 'paid_social', 'utm_source' => 'instagram'], 'meta_ads'], [['utm_medium' => 'affiliate'], 'affiliate'],
            [['referrer' => 'checkout.stripe.com'], 'unknown'], [['utm_source' => ['google'], 'landing' => '/pay/private?gclid=synthetic'], 'unknown'],
        ] as [$touch,$expected]) {
            $this->assertSame($expected, Acquisition::touch($touch, [], true)['channel']);
        }
        $this->assertSame(['channel' => 'unknown'], Acquisition::touch(['utm_term' => 'a@b.com', 'landing' => '/pay/token', 'ad_id' => ['oops']], [], true));
    }

    public function test_unknown_costs_legacy_qa_and_isolation(): void
    {
        $this->record();
        $this->receive($this->record(), ['test' => true]);
        $this->receive($this->record(), ['analytics' => false]);
        $this->receive($this->record())->forceFill(['payment_status' => 'paid', 'paid_amount' => 90, 'currency' => 'EUR'])->save();
        $this->assertSame(3, $this->report()['summary']['leads']);
        $this->assertSame(1, $this->report()['health']['excluded']);
        $this->assertNull($this->report()['summary']['profit']);
        $this->assertNull($this->report()['summary']['revenue']);
        $this->assertNull($this->report()['summary']['roas']);
        $this->assertSame(0, app(Performance::class)->report(999999, [$this->brandId], CarbonImmutable::now()->subDay(), CarbonImmutable::now()->addDay(), [])['total']);
    }

    public function test_conversion_dry_run_failure_retry_and_refund(): void
    {
        $lead = $this->receive($this->record());
        $lead->update(['status' => 'Qualified']);
        $lead->forceFill(['payment_status' => 'paid', 'paid_amount' => 110, 'currency' => 'EUR',
            'marketing' => $lead->marketing + ['net_amount' => 99]])->save();
        config(['crm_marketing.uploads' => false, 'crm_marketing.google_client' => 'fixture', 'crm_marketing.google_secret' => 'fixture']);
        $settings = array_replace($this->settings, ['uploads' => true, 'qualified_lead' => '12', 'enhanced' => true, 'keys' => ['google_refresh' => 'synthetic-fixture']]);
        Profile::save($this->scope, $settings);
        $this->artisan('marketing:conversions')->expectsOutput('Dry run 2')->assertSuccessful();
        $this->artisan('marketing:conversions --process')->assertSuccessful();
        $this->assertSame(0, DB::table('crm_conversion_outbox')->count());
        Http::assertNothingSent();
        config(['crm_marketing.uploads' => true]);
        $tx = 'hx-'.$lead->organization_id.'-'.$lead->brand_id.'-'.$lead->id.'-payment_received';
        Http::fake([
            'oauth2.googleapis.com/*' => Http::response(['access_token' => 'fixture']),
            'datamanager.googleapis.com/*' => Http::sequence()->push(['error' => 'not logged'], 400)->push(['requestId' => 'fixture'])->push(['requestId' => 'another']),
            'googleads.googleapis.com/*' => Http::sequence()->push(['partialFailureError' => ['code' => 3]])->push(['results' => [['orderId' => $tx]]]),
        ]);
        $outbox = DB::table('crm_conversion_outbox');
        $this->artisan('marketing:conversions --process')->assertSuccessful();
        $this->assertSame(1, (clone $outbox)->where('state', 'accepted')->count());
        $failed = (clone $outbox)->where('state', 'failed')->first();
        $this->assertSame('http_400', $failed->result);
        $this->artisan('marketing:conversions --process --retry='.$failed->id)->assertSuccessful();
        $this->artisan('marketing:conversions --process')->assertSuccessful();
        $this->assertSame(2, $outbox->count());
        Http::assertSent(fn ($req) => str_contains($req->url(), 'events:ingest') && ($req['events'][0]['transactionId'] ?? null) === $tx
            && $req['events'][0]['conversionValue'] == 99 && $req['events'][0]['currency'] === 'EUR'
            && $req['events'][0]['userData']['userIdentifiers'][0]['emailAddress'] === hash('sha256', 'customer@shop.de')
            && ! str_contains($req->body(), 'customer@shop.de'));
        DB::table('crm_marketing_matches')->update(['expires_at' => now()->subDay()]);
        $lead->update(['payment_status' => 'refunded']);
        $this->artisan('marketing:conversions --process')->assertSuccessful();
        $this->assertSame(0, DB::table('crm_marketing_matches')->count());
        $retract = (clone $outbox)->where('kind', 'undo_payment_received')->first();
        $this->assertSame('provider_review', $retract->result);
        $this->artisan('marketing:conversions --process --retry='.$retract->id)->assertSuccessful();
        $this->artisan('marketing:conversions --process')->assertSuccessful();
        $this->assertSame(3, (clone $outbox)->where('state', 'accepted')->count());
        Http::assertSentCount(10);
    }

    public function test_dry_run_and_recovery_only_match_exact_empty_records(): void
    {
        $lead = $this->record(['external_source' => 'fds_card_builder', 'external_id' => 'v2-'.Str::uuid()]);
        $file = tempnam(sys_get_temp_dir(), 'history');
        $item = ['channel' => 'google', 'campaign_id' => '123456', 'digest' => hash('sha256', 'fds_card_builder|'.$lead->external_id)];
        file_put_contents($file, json_encode([$item, ['digest' => hash('sha256', 'unrelated')] + $item]));
        $args = ['--org' => $this->org->id, '--brand' => $this->brandId, '--history' => $file];
        try {
            $this->artisan('marketing:setup', $args)->assertSuccessful();
            $this->assertNull($lead->refresh()->marketing);
            $this->artisan('marketing:setup', $args + ['--apply' => true])->assertSuccessful();
            $before = $lead->refresh()->marketing;
            $this->assertSame('google_ads', $before['first']['channel']);
            $this->assertSame('123456', $before['first']['campaign_id']);
            $this->artisan('marketing:setup', $args + ['--apply' => true])->assertSuccessful();
            $this->assertSame($before, $lead->refresh()->marketing);
        } finally {
            unlink($file);
        }
    }

    public function test_mixed_traffic_and_payment_date_do_not_inflate_roi(): void
    {
        $lead = $this->receive($this->record(), ['first' => ['referrer' => 'google.de', 'website' => 'shop.de']]);
        $lead->forceFill(['payment_status' => 'paid', 'paid_amount' => 110, 'currency' => 'EUR', 'marketing' => $lead->marketing + ['net_amount' => 90]])->save();
        Profile::spend($this->scope, [['channel' => 'google_ads', 'account' => '1234567890', 'day' => now()->toDateString(), 'campaign_id' => '1289',
            'currency' => 'EUR', 'impressions' => 50, 'clicks' => 10, 'cost' => 20]]);
        $this->assertNull($this->report()['summary']['roas']);
        $this->assertNull($this->report()['summary']['cpl']);
        $this->assertNull($this->report(['basis' => 'payment'])['summary']['rate']);
        $this->assertSame(1, $this->report()['health']['spend_days']);
        $this->assertSame(1, $this->report(['channel' => 'google_organic'])['summary']['paid']);
    }

    public function test_oauth_is_single_use_bound_to_manager_and_brand_and_imports_costs(): void
    {
        config(['cache.shared' => 'array', 'crm_marketing.origin' => 'https://crm.shop.de', 'crm_marketing.google_client' => 'fixture',
            'crm_marketing.google_secret' => 'fixture', 'crm_marketing.uploads' => false]);
        $path = $this->crmApi('marketing-profile/connect');
        $this->asStaffMember()->postJson($path, ['provider' => 'google'])->assertForbidden();
        $url = $this->asManager()->postJson($path, ['provider' => 'google'])->assertOk()->json('url');
        parse_str(parse_url($url, PHP_URL_QUERY), $args);
        $this->assertSame('https://crm.shop.de/marketing-connect.html', $args['redirect_uri']);
        $this->assertStringNotContainsString('datamanager', $args['scope']);
        $this->assertSame('S256', $args['code_challenge_method']);
        $this->asManager()->postJson($path, ['state' => str_repeat('c', 64), 'code' => 'fixture'])->assertStatus(422);
        Http::assertNothingSent();
        Http::fake([
            'oauth2.googleapis.com/*' => Http::sequence()->push(['refresh_token' => 'fixture-saved-secret'])->push(['access_token' => 'fixture']),
            'googleads.googleapis.com/*' => Http::response(['results' => [
                ['segments' => ['date' => now()->toDateString()], 'campaign' => ['id' => '42', 'name' => 'My campaign'], 'customer' => ['currencyCode' => 'EUR'],
                    'metrics' => ['impressions' => '20', 'clicks' => '2', 'costMicros' => '1522000']]]]),
        ]);
        $answer = ['state' => $args['state'], 'code' => 'fixture'];
        $this->asManager()->postJson($path, $answer)->assertOk()->assertExactJson(['connected' => true]);
        $this->asManager()->postJson($path, $answer)->assertStatus(422);
        $this->assertStringNotContainsString('fixture-saved-secret', DB::table('crm_marketing_profiles')->value('credentials'));
        $this->asManager()->getJson($this->crmApi('marketing-profile'))->assertJsonPath('connected.0', 'google_refresh');
        $this->asManager()->postJson($this->crmApi('marketing-profile/sync'), ['provider' => 'google_ads', 'from' => now()->toDateString(), 'to' => now()->toDateString()])
            ->assertOk()->assertJsonPath('imported', 1);
        $this->assertEquals(1.522, DB::table('crm_marketing_spend')->value('cost'));
        Http::assertSent(fn ($request) => str_starts_with($request->url(), 'https://googleads.googleapis.com/')
            && ! $request->hasHeader('developer-token'));
        Http::assertSentCount(3);
    }

    public function test_shared_account_exclusions_preserve_raw_costs_and_other_accounts_and_networks(): void
    {
        $item = ['channel' => 'google_ads', 'account' => '1234567890', 'campaign_id' => '1289',
            'day' => now()->toDateString(), 'currency' => 'EUR', 'cost' => 12, 'clicks' => 5, 'impressions' => 40];
        $rows = [$item, ['campaign_id' => '1290'] + $item, ['account' => '2234567890'] + $item, ['channel' => 'meta_ads'] + $item];
        Profile::spend($this->scope, $rows);
        Profile::save($this->scope, $this->settings + ['exclude_google_costs' => ['1234567890/1289']]);
        Profile::save($this->scope, $this->settings);
        Profile::spend($this->scope, $rows);
        $summary = $this->report()['summary'];
        $this->assertEquals(36, $summary['spend']);
        $this->assertEquals(15, $summary['clicks']);
        $this->assertEquals(120, $summary['impressions']);
        $this->assertSame(4, DB::table('crm_marketing_spend')->where($this->scope)->count());
        Profile::save($this->scope, $this->settings + ['exclude_google_costs' => []]);
        $this->assertEquals(48, $this->report()['summary']['spend']);
        $this->expectException(\Illuminate\Validation\ValidationException::class);
        Profile::validate($this->settings + ['exclude_google_costs' => ['*']]);
    }

    public function test_daily_sync_requires_opt_in_and_supports_meta_and_google_admin_checks(): void
    {
        config(['crm_marketing.google_client' => 'fixture', 'crm_marketing.google_secret' => 'fixture']);
        $s = $this->settings;
        $s['sites'][0]['container'] = 'GTM-ABCD123';
        unset($s['google_ads']);
        $s['keys'] = ['meta_token' => 'synthetic-meta', 'google_refresh' => 'synthetic-refresh'];
        $s['meta'] = '12345678';
        Profile::save($this->scope, $s);
        $this->artisan('marketing:spend')->assertSuccessful();
        Http::assertNothingSent();
        Profile::save($this->scope, $s + ['sync_daily' => true]);
        Http::fake([
            'graph.facebook.com/*' => Http::response(['data' => [['date_start' => now()->subDay()->toDateString(), 'campaign_id' => '123', 'campaign_name' => 'Social',
                'account_currency' => 'GBP', 'impressions' => '20', 'clicks' => '2', 'spend' => '1.11']]]),
            'oauth2.googleapis.com/*' => Http::response(['access_token' => 'fixture']),
            'analyticsadmin.googleapis.com/*' => Http::response(['googleAdsLinks' => [['customerId' => '1234567890']]]),
            'tagmanager.googleapis.com/tagmanager/v2/accounts' => Http::response(['account' => [['accountId' => '1234']]]),
            'tagmanager.googleapis.com/*' => Http::response(['container' => [['publicId' => 'GTM-ABCD123']]]),
        ]);
        $this->artisan('marketing:spend')->assertSuccessful();
        $this->artisan('marketing:spend')->assertSuccessful();
        $this->assertSame(1, DB::table('crm_marketing_spend')->where('channel', 'meta_ads')->count());
        Profile::save($this->scope, $s + ['google_ads' => '1234567890']);
        foreach (['analytics', 'gtm'] as $provider) {
            $result = Platforms::check($this->scope, $provider, now()->subDay()->toDateString(), now()->toDateString());
            $this->assertSame(['checked' => 1, 'missing' => []], $result);
        }
    }

    public function test_manager_connections_staff_and_analytics_rules(): void
    {
        $lead = $this->receive($this->record());
        $report = $this->crmApi('marketing').'?from='.now()->subDay()->toDateString().'&to='.now()->addDay()->toDateString();
        $this->asStaffMember()->getJson($report)->assertForbidden();
        $this->asStaffMember()->getJson($this->crmApi('marketing-profile'))->assertForbidden();
        $this->asStaffMember()->getJson($this->crmApi('marketing-lead/'.$lead->id))->assertOk()->assertJsonPath('first.channel','google_ads');
        $this->asManager()->getJson($report)->assertOk()->assertJsonPath('summary.leads',1);
        $this->asManager()->putJson($this->crmApi('marketing-profile'),$this->settings + ['keys' => ['google_refresh' => 'synthetic-example']])
            ->assertOk()->assertJsonMissing(['google_refresh' => 'synthetic-example']);
    }
}
