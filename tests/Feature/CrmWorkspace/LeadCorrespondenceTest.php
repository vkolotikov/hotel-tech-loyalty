<?php

namespace Tests\Feature\CrmWorkspace;

use App\Models\Brand;
use App\Models\Inquiry;
use App\Models\Organization;
use App\Services\Crm\EuroReferenceRates;
use App\Services\Crm\LeadCorrespondenceSync;
use App\Services\Crm\LeadReplyBadges;
use App\Services\Crm\TeamEmailThreads;
use App\Services\Integrations\CrmWhatsApp;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Tests\Concerns\SetsUpCrmWorkspace;
use Tests\TestCase;

class LeadCorrespondenceTest extends TestCase
{
    use DatabaseTransactions, SetsUpCrmWorkspace;

    private array $email;
    private array $wa;
    private string $body = '';

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildCrmWorkspaceTables();
        $this->setUpLeadAssistantTables();
        if (! Schema::hasColumn('guests', 'mobile')) {
            Schema::table('guests', fn ($table) => $table->string('mobile')->nullable());
        }
        if (! Schema::hasTable('crm_correspondence_syncs')) {
            (require database_path('migrations/2026_11_25_210000_create_crm_correspondence_syncs.php'))->up();
        }
        // The organisation and brand the WhatsApp number and the FDS currency rules are for; its mailbox is a
        // connection like any brand's (the mail service names no organisation or brand), the bridge's default.
        $this->org = new Organization(['name' => 'Capture fixtures', 'slug' => 'fds-auto-test']);
        $this->org->forceFill(['id' => CrmWhatsApp::ORGANIZATION])->saveQuietly();
        app()->instance('current_organization_id', $this->org->id);
        $this->brandId = CrmWhatsApp::BRAND;
        foreach ([$this->brandId, 80000023] as $id) {
            $brand = new Brand(['organization_id' => $this->org->id, 'name' => 'Brand '.$id, 'slug' => 'capture-'.$id]);
            $brand->forceFill(['id' => $id, 'widget_token' => str()->random(32)])->saveQuietly();
        }
        $this->connectMailbox($this->brandId);
        $this->staffMember = $this->staffUser($this->org);
        $this->travelTo(now()->startOfMinute());
        config(['crm_mail.token' => str_repeat('t', 40)]);
        Http::preventStrayRequests();
        $this->email = ['threads' => [$this->thread('Artwork', 'inbound')], 'snapshot_at' => now()->toISOString(), 'next_cursor' => null];
        $this->wa = ['state' => 'connected', 'threads' => [$this->thread('Chat', 'outbound')]];
        Http::fake([
            '*/crm-mail/*' => function (Request $r) {
                if ($r['action'] === 'content') {
                    return Http::response(['body' => $this->body]);
                }
                $this->assertSame('capture', $r['action']);
                return Http::response($this->email, $this->email['http_status'] ?? 200);
            },
            '*/crm-whatsapp/*' => function (Request $r) {
                $this->assertTrue($r['summary']);
                return Http::response($this->wa);
            },
        ]);
    }

    private function thread(string $subject, string $direction): array
    {
        return ['subject_key' => hash('sha256', strtolower($subject)), 'message_id' => $subject.'-'.$direction, 'direction' => $direction, 'at' => now()->toISOString()];
    }

    public function test_fds_open_value_converts_known_amounts_and_lists_only_open_leads_missing_a_currency(): void
    {
        config(['cache.shared' => 'array']);
        $this->org->forceFill(['currency' => 'USD'])->saveQuietly();
        $day = now('Europe/Berlin')->toDateString();
        Http::fake([EuroReferenceRates::URL => Http::response('<Cube><Cube time="'.$day.'"><Cube currency="USD" rate="1.0975"/><Cube currency="GBP" rate="0.83755"/></Cube></Cube>')]);
        foreach (['EUR' => 6595, 'GBP' => 15292.80, 'USD' => 1577] as $code => $value) {
            $this->lead(['currency' => $code, 'total_value' => $value]);
        }
        $unknown = $this->lead(['total_value' => 17405]);
        $this->lead(['total_value' => 100, 'status' => 'Lost']);
        $this->lead(['total_value' => 0]);
        $this->lead(['total_value' => 200, 'brand_id' => 80000023]);
        $api = $this->adminApi('inquiries');
        $this->asStaffMember()->getJson($api.'/kpis?brand_id=23')->assertOk()
            ->assertJsonPath('open_value.currency', 'EUR')->assertJsonPath('open_value.amount', '26290.87')
            ->assertJsonPath('open_value.converted', true)->assertJsonPath('open_value.rate_date', $day)
            ->assertJsonPath('open_value.missing_currency', 1)->assertJsonPath('open_value.missing_rate', 0);
        $list = $api.'?brand_id=23&active_only=1&missing_currency=1';
        $this->getJson($list)->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $unknown);
        $this->getJson($this->crmApi('today?brand_id=23'))->assertOk()->assertJsonPath('pipeline.valuation.amount', '26290.87');
        $this->putJson($api.'/'.$unknown.'?brand_id=23', ['currency' => 'EUR', 'total_value' => 17405])->assertOk();
        $this->getJson($list)->assertOk()->assertJsonCount(0, 'data');
        $this->getJson($api.'/kpis?brand_id=23')->assertOk()->assertJsonPath('open_value.amount', '43695.87')
            ->assertJsonPath('open_value.missing_currency', 0);
        $this->getJson($api.'/kpis?brand_id=80000023')->assertOk()->assertJsonPath('open_value.currency', 'USD')->assertJsonPath('open_value.amount', '200.00');
    }

    public function test_team_queue_merges_verified_mail_with_staff_replies_only_for_the_same_subject(): void
    {
        $id = $this->lead();
        $this->email['threads'][] = $this->thread('Samples', 'inbound');
        app(LeadCorrespondenceSync::class)->run();
        $leads = Inquiry::with('guest')->whereKey($id)->get();
        DB::table('activities')->insert(['organization_id' => $this->org->id, 'brand_id' => $this->brandId, 'inquiry_id' => $id,
            'type' => 'email', 'direction' => 'outbound', 'subject' => 'Re: Artwork', 'occurred_at' => now()->addSecond()]);
        $heads = app(TeamEmailThreads::class)->heads($leads, $this->org->id, ['mail' => [$this->brandId], 'whatsapp' => $this->brandId])[$id];
        $this->assertSame(['outbound','activity'], [$heads[hash('sha256', 'artwork')]['direction'], $heads[hash('sha256', 'artwork')]['source']]);
        $this->assertSame('Samples-inbound', $heads[hash('sha256', 'samples')]['id']);
        $unconnected = app(TeamEmailThreads::class)->heads($leads, $this->org->id, ['mail' => [], 'whatsapp' => null])[$id];
        $this->assertCount(1, $unconnected);
    }

    private function badges(int $id): ?array
    {
        $lead = Inquiry::with('guest')->findOrFail($id);
        LeadReplyBadges::attach(collect([$lead]), $this->staffMember);

        return $lead->getAttribute('reply_status');
    }

    public function test_manual_refresh_checks_new_headers_immediately_without_losing_backfill_or_claims(): void
    {
        $lead = $this->lead();
        $guest = DB::table('inquiries')->where('id', $lead)->value('guest_id');
        DB::table('guests')->where('id', $guest)->update(['mobile' => '+44 7700 900123']);
        $this->email['next_cursor'] = 'older';
        app(LeadCorrespondenceSync::class)->run();
        $this->assertSame('needs_reply', $this->badges($lead)['email']);
        $this->email['threads'] = [$this->thread('Artwork', 'outbound')];
        $this->wa['threads'] = [$this->thread('Chat', 'inbound')];
        $url = $this->crmApi("refresh-lead/$lead?brand_id=23");
        $this->asStaffMember()->postJson($url)->assertOk()->assertJsonPath('status', 'updated');
        $this->assertSame(['email' => 'awaiting_customer', 'whatsapp' => 'needs_reply'], $this->badges($lead));
        $sync = DB::table('crm_correspondence_syncs')->where('guest_id', $guest);
        $this->assertSame('older', json_decode($sync->value('email'), true)['cursor']);
        $this->email['http_status'] = 503;
        $this->postJson($url)->assertOk()->assertJsonPath('status', 'partial');
        $this->assertSame('awaiting_customer', $this->badges($lead)['email']);
        $sync->update(['claim' => (string) str()->uuid(), 'due_at' => now()->addMinute()]);
        $this->postJson($url)->assertOk()->assertJsonPath('status', 'busy');
        $this->postJson($this->crmApi("refresh-lead/$lead?brand_id=80000023"))->assertNotFound();
        Http::assertSentCount(6);
    }

    public function test_background_capture_tracks_channels_and_threads_independently_and_preserves_stage(): void
    {
        $lead = $this->lead();
        $guest = DB::table('inquiries')->where('id', $lead)->value('guest_id');
        DB::table('guests')->where('id', $guest)->update(['mobile' => '+44 7700 900123']);
        $this->lead(['brand_id' => 80000023]);
        $this->artisan('crm:sync-lead-correspondence')->expectsOutput('Contacts checked: 1')->assertSuccessful();
        $this->assertSame(['email' => 'needs_reply', 'whatsapp' => 'awaiting_customer'], $this->badges($lead));
        $record = Inquiry::with('guest')->findOrFail($lead);
        $page = LeadReplyBadges::emailPage($record->guest, $record, ['connected' => true, 'messages' => [['id' => 'Artwork-inbound'], ['id' => 'older']]], $this->brandId);
        $this->assertSame('needs_reply', $page['messages'][0]['reply_status']);
        $this->assertArrayNotHasKey('reply_status', $page['messages'][1]);
        $this->assertSame(0, app(LeadCorrespondenceSync::class)->run());
        $this->email['threads'][] = $this->thread('Delivery', 'outbound');
        $this->wa['threads'] = [$this->thread('Chat', 'inbound')];
        $this->travel(6)->minutes();
        app(LeadCorrespondenceSync::class)->run();
        $this->assertSame(['email' => 'needs_reply', 'whatsapp' => 'needs_reply'], $this->badges($lead));
        $this->email['threads'][0] = $this->thread('Artwork', 'outbound');
        $this->travel(6)->minutes();
        app(LeadCorrespondenceSync::class)->run();
        $this->assertSame(['email' => 'awaiting_customer', 'whatsapp' => 'needs_reply'], $this->badges($lead));
        $this->assertSame('New', DB::table('inquiries')->where('id', $lead)->value('status'));
        DB::table('guests')->where('id', $guest)->update(['email' => 'changed@example.test', 'mobile' => null]);
        $this->assertNull($this->badges($lead));
        Http::assertSentCount(6);
    }

    public function test_a_confirmed_message_fills_an_empty_lead_value_once_in_its_original_currency(): void
    {
        $lead = $this->lead();
        $this->email['threads'][0]['message_id'] = (string) \Illuminate\Support\Str::uuid();
        $legacy = $this->lead(['total_value' => 15]);
        $this->assertSame('XXX', Inquiry::findOrFail($legacy)->value_currency);
        $this->assertSame('EUR', Inquiry::findOrFail($lead)->value_currency);
        $this->body = "Bonjour\nTotal TTC : 1 250,50 €\nCordialement";
        app(LeadCorrespondenceSync::class)->run();
        $this->assertDatabaseHas('inquiries', ['id' => $lead, 'total_value' => '1250.50', 'currency' => 'EUR']);
        DB::table('inquiries')->where('id', $lead)->update(['total_value' => null]);
        $this->travel(6)->minutes();
        app(LeadCorrespondenceSync::class)->run();
        $this->assertNull(DB::table('inquiries')->where('id', $lead)->value('total_value'));
    }

    public function test_only_explicit_unambiguous_incoming_details_fill_empty_configured_fields(): void
    {
        (require database_path('migrations/2026_05_10_130000_create_custom_fields.php'))->up();
        if (! Schema::hasColumn('inquiries', 'inquiry_type')) {
            Schema::table('inquiries', fn ($t) => $t->string('inquiry_type')->nullable());
        }
        if (! Schema::hasTable('crm_settings')) {
            Schema::create('crm_settings', function ($t) {
                $t->id(); $t->unsignedBigInteger('organization_id'); $t->string('key'); $t->json('value');
            });
        }
        foreach ([['project_type', 'Product', 'multiselect'], ['order_quantity', 'Quantity', 'number'], ['project_deadline', 'Deadline', 'date']] as [$key, $label, $type]) {
            DB::table('custom_fields')->insert(['organization_id' => $this->org->id, 'entity' => 'inquiry', 'key' => $key, 'label' => $label,
                'type' => $type, 'is_active' => true, 'config' => json_encode(['options' => ['Metal cards']])]);
        }
        $lead = $this->lead(['inquiry_type' => null, 'total_value' => 45, 'custom_data' => json_encode(['order_quantity' => 50])]);
        $this->email['threads'][0]['message_id'] = (string) str()->uuid();
        $this->body = "Product: Metal cards\nQuantity: 75\nDeadline: 2026-12-12\nDeadline: 2026-12-15\nEnquiry type: Repeat order\n\nOn Tue, buyer wrote:\nProduct: Obsolete item";
        app(LeadCorrespondenceSync::class)->run();
        $row = Inquiry::findOrFail($lead);
        $this->assertSame('Repeat order', $row->inquiry_type);
        $this->assertSame(50, $row->custom_data['order_quantity']);
        $this->assertSame(['Metal cards'], $row->custom_data['project_type']);
        $this->assertArrayNotHasKey('project_deadline', $row->custom_data);
        $this->body = "Deadline: 2026-12-12\nProduct: Metal cards";
        $this->email['threads'][0] = [...$this->thread('Artwork', 'outbound'), 'message_id' => (string) str()->uuid()];
        $this->travel(6)->minutes();
        app(LeadCorrespondenceSync::class)->run();
        $this->assertArrayNotHasKey('project_deadline', $row->fresh()->custom_data);
        $this->email['threads'][0] = [...$this->thread('Artwork', 'inbound'), 'message_id' => (string) str()->uuid()];
        $this->travel(6)->minutes();
        app(LeadCorrespondenceSync::class)->run();
        $this->assertSame('2026-12-12', $row->fresh()->custom_data['project_deadline']);
    }

    public function test_ambiguous_prices_cannot_become_an_order_value(): void
    {
        $this->assertSame(['total_value' => '62.50', 'currency' => 'GBP'], \App\Services\Crm\LeadMessageValue::total('Order total: 25 × GBP 2.50'));
        foreach (['Total: EUR 0', 'Each card: £5', 'Total: $100', "Total: €100\nTotal: £90", 'Total: EUR 50 per card', 'Total: €100–200', 'Total: EUR 1.245'] as $ambiguous) {
            $this->assertNull(\App\Services\Crm\LeadMessageValue::total($ambiguous));
        }
    }

    public function test_paging_transient_failures_and_lost_matches_do_not_clear_or_leak_reply_state(): void
    {
        $lead = $this->lead();
        $this->email['next_cursor'] = 'opaque-page-two';
        $sync = app(LeadCorrespondenceSync::class);
        $sync->run();
        $this->travel(2)->minutes();
        $this->email = ['http_status' => 502];
        $sync->run();
        $this->assertSame('needs_reply', $this->badges($lead)['email']);
        Http::assertSent(fn (Request $r) => $r['cursor'] === 'opaque-page-two');
        $this->travel(2)->minutes();
        $this->email = ['http_status' => 409];
        $sync->run();
        $this->assertNull($this->badges($lead));
    }

    public function test_a_shared_contact_requires_an_exclusive_project_subject_and_brand_access(): void
    {
        $one = $this->lead();
        $guest = DB::table('inquiries')->where('id', $one)->value('guest_id');
        DB::table('guests')->where('id', $guest)->update(['phone' => '+44 7700 900123']);
        $two = $this->lead(['guest_id' => $guest]);
        $this->email['threads'][] = $this->thread('Delivery', 'outbound');
        app(LeadCorrespondenceSync::class)->run();
        $this->assertNull($this->badges($one));
        foreach ([[$one, 'RE: Artwork'], [$two, 'Delivery']] as [$lead, $subject]) {
            DB::table('activities')->insert(['organization_id' => $this->org->id, 'brand_id' => $this->brandId, 'inquiry_id' => $lead,
                'guest_id' => $guest, 'type' => 'email', 'subject' => $subject, 'occurred_at' => now()]);
        }
        $this->assertSame(['email' => 'needs_reply'], $this->badges($one));
        $this->assertSame(['email' => 'awaiting_customer'], $this->badges($two));
        DB::table('brand_user')->insert(['brand_id' => 80000023, 'user_id' => $this->staffMember->id]);
        $this->assertNull($this->badges($one));
    }
}
