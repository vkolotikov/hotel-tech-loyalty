<?php

namespace Tests\Feature\CrmWorkspace;

use App\Http\Controllers\Api\V1\Integrations\LeadIntakeController;
use App\Models\Inquiry;
use App\Models\Organization;
use App\Services\Crm\DealListQuery;
use App\Services\Integrations\CrmInvoice;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Tests\Concerns\SetsUpCrmWorkspace;
use Tests\TestCase;

class CrmInvoiceTest extends TestCase
{
    use DatabaseTransactions, SetsUpCrmWorkspace;

    private function fixture(): void
    {
        $this->buildCrmWorkspaceTables();
        $this->setUpCrmPresetSchema();
        $this->setUpLeadAssistantTables();
        foreach (['external_source','external_id','payment_status','fulfillment_stage','lost_reason_id','fulfillment_started_at'] as $key) {
            if (!Schema::hasColumn('inquiries', $key)) {
                Schema::table('inquiries', fn ($t) => $t->string($key)->nullable());
            }
        }
        if (!Schema::hasColumn('inquiries', 'deal_product')) {
            (require database_path('migrations/2026_12_14_100000_add_deal_payment_sources.php'))->up();
        }
        if (!Schema::hasColumn('inquiries', 'qbo_invoice_id')) {
            (require database_path('migrations/2026_12_09_180000_add_quickbooks_invoice_to_inquiries.php'))->up();
        }
        if (!Schema::hasColumn('inquiries', 'marketing')) {
            (require database_path('migrations/2026_12_16_100000_add_crm_marketing.php'))->up();
        }
        $this->org = new Organization(['name' => 'FDS test', 'slug' => 'invoice-fixture']);
        $this->org->forceFill(['id' => 19])->saveQuietly();
        $this->brandId = 23;
        DB::table('brands')->insert(['id'=>23,'organization_id'=>19,'name'=>'FDS test','slug'=>'invoice-fixture','widget_token'=>'invoice-fixture','is_default'=>false,'created_at'=>now(),'updated_at'=>now()]);
        app()->instance('current_organization_id', 19);
        config(['crm_mail.token'=>str_repeat('t',40)]);
        Http::preventStrayRequests();
    }

    public function test_exact_customer_invoice_fills_the_record_once_and_preserves_a_verified_snapshot_on_timeout(): void
    {
        $this->fixture();
        $a = $this->lead(['qbo_invoice_number'=>'FDS-101']);
        $b = $this->lead(['qbo_invoice_number'=>'FDS-101']);
        $invoice = ['id'=>'100','number'=>'FDS-101','currency'=>'GBP','total'=>125,'balance'=>50,'applied'=>75,'paid'=>75,'sent'=>true,'status'=>'partial'];
        config(['crm_mail.token'=>str_repeat('t',40)]);
        Http::preventStrayRequests();
        Http::fake(['contacts.hexa-tech.uk/*'=>Http::sequence()->push(['state'=>'matched','invoice'=>$invoice])->push(['state'=>'matched','invoice'=>$invoice])->push([],503)
            ->push(['state'=>'matched','checked'=>now()->toIso8601String(),'count'=>1,'has_payments'=>true,'invoices'=>[$invoice], 'unapplied'=>['GBP'=>20]])
            ->push(['state'=>'ambiguous','invoices'=>[$invoice]])]);
        $sync=app(CrmInvoice::class);
        $read = fn ($id) => Inquiry::withoutGlobalScopes()->findOrFail($id);
        $updated = $read($a)->updated_at;
        $sync->sync($read($a));
        $this->assertSame('partial', $read($a)->qbo_payment_status);
        $this->assertEquals(75, $read($a)->qbo_invoice['paid']);
        $this->assertEquals($updated, $read($a)->updated_at);
        $sync->sync($read($b));
        $this->assertSame('assigned_elsewhere', $read($b)->qbo_sync_state);
        $this->assertNull($read($b)->qbo_invoice);
        $sync->sync($read($a));
        $this->assertSame('unavailable',$read($a)->qbo_sync_state);
        $this->assertEquals(50,$read($a)->qbo_invoice['balance']);
        $read($a)->forceFill(['qbo_invoice_number'=>'FDS-102'])->save();
        $this->assertNull($read($a)->qbo_invoice);
        $history = $sync->history($read($a), 1, true);
        Http::assertSent(fn ($request) => ($request['scan'] ?? false) && ($request['discovery'] ?? false));
        $this->assertEquals(75, $history['invoices'][0]['paid']);
        $this->assertEquals(20, $history['unapplied']->GBP);
        $this->assertSame(['state'=>'ambiguous'], $sync->history($read($b), 1));
        $this->assertNull($read($a)->qbo_payment_status);
    }

    public function test_recognizes_existing_custom_fields_and_leaves_conflicting_numbers_for_review(): void
    {
        $lead = new Inquiry;
        $lead->deal_custom_data = ['invoice_number'=>'FDS-100'];
        $this->assertSame('FDS-100', CrmInvoice::number($lead));
        $lead->custom_data = ['invoice_no'=>'FDS-101'];
        $this->assertNull(CrmInvoice::number($lead));
        $lead->qbo_invoice_number = 'FDS-102';
        $this->assertSame('FDS-102', CrmInvoice::number($lead));
    }

    public function test_only_verified_cash_wins_once_and_moves_past_the_payment_step(): void
    {
        $this->fixture();
        $pipeline = DB::table('pipelines')->insertGetId(['organization_id'=>19,'name'=>'Sales','slug'=>'sales','is_default'=>true,'created_at'=>now(),'updated_at'=>now()]);
        $won = DB::table('pipeline_stages')->insertGetId(['organization_id'=>19,'pipeline_id'=>$pipeline,'kind'=>'won','slug'=>'won','name'=>'Sold','sort_order'=>3,'created_at'=>now(),'updated_at'=>now()]);
        $id = $this->lead(['pipeline_id'=>$pipeline,'qbo_invoice_number'=>'Q1','payment_status'=>'pending']);
        $invoice = ['id'=>'29','number'=>'Q1','currency'=>'GBP','total'=>275.5,'balance'=>0,'applied'=>275.5,'paid'=>275.5,'sent'=>true,'status'=>'paid',
            'items'=>[['name'=>'Foil cards','quantity'=>100,'unit_price'=>2.45,'amount'=>245,'private'=>'omit']]];
        $response = fn (array $changes = []) => ['state'=>'matched','invoice'=>$changes + $invoice];
        Http::fake(['contacts.hexa-tech.uk/*'=>Http::sequence()
            ->push($response(['status'=>'settled','paid'=>null]))
            ->push($response(['paid'=>null]))
            ->push($response())->push($response())->push($response())
            ->push($response(['status'=>'open','paid'=>0,'applied'=>0,'balance'=>275.5]))]);
        $row = Inquiry::findOrFail($id);
        $sync = app(CrmInvoice::class);
        $sync->sync($row);
        $this->assertSame('settled', $row->refresh()->qbo_payment_status);
        $sync->sync($row);
        $this->assertSame('New', $row->refresh()->status);
        $sync->sync($row);
        $sync->sync($row->refresh());
        $this->assertSame('Confirmed', $row->refresh()->status);
        $this->assertEquals($won, $row->pipeline_stage_id);
        $this->assertSame('design_needed', $row->fulfillment_stage);
        $this->assertSame('paid', $row->payment_status);
        $this->assertEquals(275.5, $row->paid_amount);
        $this->assertEquals(275.5, $row->total_value);
        $this->assertSame('GBP', $row->currency);
        $this->assertSame('Foil cards', $row->deal_product);
        $this->assertArrayNotHasKey('private', $row->qbo_invoice['items'][0]);
        $this->assertTrue(DealListQuery::active(DealListQuery::deals(Inquiry::query()))->whereKey($id)->exists());
        $this->assertDatabaseCount('activities', 1);
        $row->forceFill(['fulfillment_stage'=>'completed'])->saveQuietly();
        $sync->sync($row->refresh());
        $this->assertSame('completed', $row->refresh()->fulfillment_stage);
        $sync->sync($row);
        $this->assertSame('pending', $row->refresh()->payment_status);
        $this->assertNull($row->paid_amount);
        $this->assertSame('completed', $row->fulfillment_stage);
    }

    public function test_import_rechecks_the_invoice_and_preserves_the_old_link_when_a_selection_changes(): void
    {
        $this->fixture();
        $id = $this->lead(['total_value'=>50,'currency'=>'EUR','deal_product'=>'Estimate']);
        $invoice = ['id'=>'33','number'=>'Q2','currency'=>'GBP','total'=>100,'balance'=>65,'applied'=>35,'paid'=>35,'sent'=>true,'status'=>'partial',
            'items'=>[['name'=>'Cards'],['name'=>'Boxes']]];
        Http::fake(['contacts.hexa-tech.uk/*'=>Http::sequence()->push(['state'=>'matched','invoice'=>$invoice])->push(['state'=>'matched','invoice'=>$invoice])
            ->push(['state'=>'matched','invoice'=>$invoice])->push(['state'=>'unmatched'])]);
        $row = Inquiry::findOrFail($id);
        $sync = app(CrmInvoice::class);
        $import = ['number'=>'Q2','import'=>true,'invoice_id'=>'33','currency'=>'GBP','total'=>100];
        $this->assertSame('changed', $sync->sync($row, ['total'=>99]+$import));
        $this->assertSame('changed', $sync->sync($row, ['previous_value'=>49]+$import));
        $this->assertSame('Estimate', $row->refresh()->deal_product);
        $this->assertNull($sync->sync($row, $import));
        $this->assertSame('Cards, Boxes', $row->refresh()->deal_product);
        $this->assertEquals(100, $row->total_value);
        $this->assertSame('GBP', $row->currency);
        $this->assertSame('New', $row->status);
        $this->assertSame('unmatched', $sync->sync($row, ['number'=>'Q3']));
        $this->assertSame('Q2', $row->refresh()->qbo_invoice_number);
    }

    public function test_a_first_delivery_can_already_be_a_paid_order(): void
    {
        $this->fixture();
        foreach (['priority','inquiry_type','notes','external_url','external_submitted_at'] as $column) {
            if (!Schema::hasColumn('inquiries', $column)) {
                Schema::table('inquiries', fn ($t) => $t->string($column)->nullable());
            }
        }
        $guest = Inquiry::findOrFail($this->lead([]))->guest;
        $request = Request::create('/api/v1/integrations/leads', 'POST', [
            'external_source'=>'fds_card_builder', 'external_id'=>'parker-'.\Illuminate\Support\Str::uuid(),
            'contact'=>['name'=>'Buyer','email'=>$guest->email], 'amount'=>150, 'currency'=>'EUR',
            'payment_status'=>'paid', 'paid_amount'=>150, 'product'=>'Pens',
        ]);
        $request->setUserResolver(fn () => (object) ['organization_id'=>19]);
        $response = app(LeadIntakeController::class)->store($request);
        $this->assertSame(201, $response->getStatusCode());
        $this->assertDatabaseHas('inquiries', ['id'=>$response->getData()->id, 'brand_id'=>23, 'status'=>'Confirmed',
            'paid_amount'=>150,'payment_status'=>'paid','deal_product'=>'Pens']);
    }

    public function test_paid_builder_redelivery_links_the_order_not_other_leads_and_ignores_free_text(): void
    {
        $this->fixture();
        $key = 'v2-'.\Illuminate\Support\Str::uuid();
        $id = $this->lead(['external_id'=>$key,'external_source'=>'fds_card_builder','total_value'=>50,'currency'=>'EUR']);
        $row = Inquiry::findOrFail($id);
        $other = $this->lead(['guest_id'=>$row->guest_id]);
        $body = ['external_source'=>'fds_card_builder','external_id'=>$key,'amount'=>199.99,'currency'=>'GBP',
            'description'=>'Builder V2 order — PAID £199.99','contact'=>['name'=>'Ada','email'=>$row->guest->email]];
        $post = function (array $values) use ($body) {
            $request = Request::create('/api/v1/integrations/leads','POST',$values+$body);
            $request->setUserResolver(fn () => (object) ['organization_id'=>19]);
            return app(LeadIntakeController::class)->store($request)->getStatusCode();
        };
        $this->assertSame(200, $post(['marketing'=>['analytics'=>true,'events'=>['quote_saved'],
            'first'=>['website'=>'shop.de','utm_medium'=>'cpc','utm_source'=>'google','campaign_id'=>'123456','observed_at'=>now()->subDay()->toIso8601String()]]]));
        $this->assertSame('New', $row->refresh()->status);
        $paidAt = now()->subHour()->startOfSecond();
        $payment = ['payment_status'=>'paid','paid_amount'=>199.99,'product'=>'Metal cards',
            'marketing'=>['analytics'=>true,'events'=>['checkout_started'],'first'=>['channel'=>'direct'],
                'net_amount'=>165.25,'paid_at'=>$paidAt->toIso8601String()]];
        $this->assertSame(200, $post($payment));
        $this->assertSame('Confirmed', $row->refresh()->status);
        $this->assertSame('paid', $row->payment_status);
        $this->assertSame('GBP', $row->currency);
        $this->assertEquals(199.99, $row->paid_amount);
        $this->assertSame('Metal cards', $row->deal_product);
        $this->assertSame('123456',$row->marketing['last']['campaign_id']);
        $this->assertEquals(165.25,$row->marketing['net_amount']);
        $this->assertSame($paidAt->timestamp,$row->marketing_paid_at->timestamp);
        $this->assertArrayHasKey('quote_saved',$row->marketing['events']);
        $this->assertArrayHasKey('payment_received',$row->marketing['events']);
        $this->assertSame('New', Inquiry::findOrFail($other)->status);
        $row->forceFill(['fulfillment_stage'=>'cancelled'])->saveQuietly();
        $post($payment);
        $this->assertSame('cancelled', $row->refresh()->fulfillment_stage);
        $this->assertDatabaseCount('activities', 1);
        $post(['payment_status'=>'refunded']);
        $post($payment);
        $this->assertSame('refunded', $row->refresh()->payment_status);
        $this->assertEquals(0, $row->paid_amount);
    }
}
