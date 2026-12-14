<?php

namespace Tests\Feature\CrmWorkspace;

use App\Services\Integrations\CrmWhatsApp;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\Concerns\SetsUpCrmWorkspace;
use Tests\TestCase;

class WhatsAppCaptureTest extends TestCase
{
    use DatabaseTransactions, SetsUpCrmWorkspace;

    public function test_exact_search_needs_no_contact_and_its_private_permit_expires_after_the_read(): void
    {
        $this->setUpCrmWorkspace();
        $feed = str_repeat('f', 40);
        config(['crm_mail.token' => str_repeat('m', 40), 'contacts_feed.token_hash' => hash('sha256', $feed), 'contacts_feed.brand_id' => 23]);
        DB::table('brands')->insert([
            'id' => 23, 'organization_id' => $this->org->id, 'name' => 'FDS Test', 'slug' => 'fds-test',
            'is_default' => false, 'widget_token' => 'fds-test-whatsapp', 'created_at' => now(), 'updated_at' => now(),
        ]);
        $before = DB::table('guests')->count();
        $input = ['phone' => '0044 7700 900123', 'page' => 2];
        $permit = null;
        Http::preventStrayRequests();
        Http::fake(['*/crm-whatsapp/0' => function (Request $request) use (&$permit) {
            $permit = $request['permit'];
            $this->assertSame(['447700900123'], $request['phones']);
            $this->assertSame(2, $request['page']);
            $this->assertTrue(CrmWhatsApp::authorized('0', $request['phones'], $permit));
            $this->assertFalse(CrmWhatsApp::authorized('1', $request['phones'], $permit));
            $this->assertFalse(CrmWhatsApp::authorized('0', ['447700900124'], $permit));
            return Http::response(['state' => 'connected', 'messages' => [['direction' => 'outbound']]]);
        }]);
        $url = $this->crmApi('whatsapp-lookup?brand_id=23');
        $this->asStaffMember()->postJson($this->crmApi('whatsapp-lookup?brand_id='.$this->brandId), $input)->assertForbidden();
        $this->postJson($url, ['phone' => '07700900123'])->assertOk()->assertJsonPath('state', 'phone_required');
        $this->postJson($url, $input)->assertOk()->assertJsonPath('messages.0.direction', 'outbound')->assertJsonMissingPath('permit');
        Http::assertSentCount(1);
        $this->assertSame($before, DB::table('guests')->count());
        $path = '/api/v1/integrations/contacts-feed/whatsapp-lookup';
        $proof = ['permit' => $permit, 'guest' => '0', 'phones' => ['447700900123']];
        $this->postJson($path, $proof)->assertUnauthorized();
        $this->withToken($feed)->postJson($path, $proof)->assertOk()->assertJsonPath('authorized', false);
    }

    public function test_only_fds_cards_records_call_the_contacts_bridge_with_saved_phone_numbers(): void
    {
        $this->setUpCrmWorkspace();
        config(['crm_mail.token' => 'test-token-for-local-whatsapp-outbound-fake']);
        DB::table('brands')->insert([
            'id' => 23, 'organization_id' => $this->org->id, 'name' => 'FDS Test', 'slug' => 'fds-test',
            'is_default' => false, 'widget_token' => 'fds-test-whatsapp', 'created_at' => now(), 'updated_at' => now(),
        ]);
        $lead = $this->lead(['brand_id' => 23]);
        $other = $this->lead();
        $guest = DB::table('inquiries')->where('id', $lead)->value('guest_id');
        DB::table('guests')->where('id', $guest)->update(['phone' => '+32 470 82 60 01']);
        Http::preventStrayRequests();
        Http::fake(['contacts.hexa-tech.uk/api/integrations/crm-whatsapp/*' => Http::response(['state' => 'connected', 'messages' => [['body' => 'Private test message']]])]);

        $this->asStaffMember()->getJson($this->adminApi("inquiries/$lead/whatsapp-history?brand_id=23&phones[]=12025550132"))
            ->assertOk()->assertJsonPath('messages.0.body', 'Private test message');
        $this->getJson($this->adminApi("inquiries/$other/whatsapp-history?brand_id=23"))->assertOk()->assertJsonPath('available', false);
        $this->getJson($this->adminApi("guests/$guest/whatsapp-history?brand_id=".$this->brandId))->assertOk()->assertJsonPath('available', false);
        $this->getJson($this->crmApi('whatsapp-status?brand_id=23'))->assertForbidden();
        Http::assertSentCount(1);
        Http::assertSent(fn (Request $request): bool => str_ends_with($request->url(), '/'.$guest)
            && $request['phones'] === ['32470826001'] && $request['page'] === 1);
        $this->asManager()->getJson($this->crmApi('whatsapp-status?brand_id=23'))->assertOk()->assertJsonPath('state', 'connected');
    }
}
