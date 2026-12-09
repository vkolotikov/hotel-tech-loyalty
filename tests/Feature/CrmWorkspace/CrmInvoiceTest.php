<?php

namespace Tests\Feature\CrmWorkspace;

use App\Models\Inquiry;
use App\Models\Organization;
use App\Services\Integrations\CrmInvoice;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Tests\Concerns\SetsUpCrmWorkspace;
use Tests\TestCase;

class CrmInvoiceTest extends TestCase
{
    use DatabaseTransactions, SetsUpCrmWorkspace;

    public function test_exact_customer_invoice_fills_the_record_once_and_preserves_a_verified_snapshot_on_timeout(): void
    {
        $this->buildCrmWorkspaceTables();
        if (!Schema::hasColumn('inquiries', 'qbo_invoice_id')) {
            (require database_path('migrations/2026_12_09_180000_add_quickbooks_invoice_to_inquiries.php'))->up();
        }
        $this->org = new Organization(['name' => 'FDS test', 'slug' => 'invoice-fixture']);
        $this->org->forceFill(['id' => 19])->saveQuietly();
        $this->brandId = 23;
        DB::table('brands')->insert(['id'=>23,'organization_id'=>19,'name'=>'FDS test','slug'=>'invoice-fixture','widget_token'=>'invoice-fixture','is_default'=>false,'created_at'=>now(),'updated_at'=>now()]);
        app()->instance('current_organization_id', 19);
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
        $history = $sync->history($read($a), 1);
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
}
