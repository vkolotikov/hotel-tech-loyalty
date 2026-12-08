<?php

namespace Tests\Feature\CrmWorkspace;

use App\Jobs\DiscoverGuestBusiness;
use App\Models\Guest;
use App\Models\GuestBusinessProfile;
use App\Services\Crm\CustomerIdentity;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Schema;
use Tests\Concerns\SetsUpCrmWorkspace;
use Tests\TestCase;

class CustomerIdentityTest extends TestCase
{
    use DatabaseTransactions, SetsUpCrmWorkspace;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpCrmWorkspace();
        $this->setUpLeadAssistantTables();
        config(['openai.api_key' => 'fake-for-queued-job']);
        Queue::fake();
        Http::preventStrayRequests();
    }

    public function test_a_contact_and_its_lead_share_an_editable_identity_and_research_uses_only_the_public_site(): void
    {
        $lead = $this->lead();
        $id = DB::table('inquiries')->where('id', $lead)->value('guest_id');
        $guest = Guest::findOrFail($id);
        $guest->update(['email' => 'customer@studio-kite.lv']);
        $this->assertSame('https://studio-kite.lv', $guest->website);
        $this->assertSame('Latvia', $guest->country);
        $path = $this->adminApi("guests/$id");
        $record = $this->adminApi("inquiries/$lead");
        $this->asStaffMember()->getJson($record)->assertOk()->assertJsonPath('guest.country', 'Latvia')->assertJsonPath('guest.website', 'https://studio-kite.lv');
        $this->getJson("$path/business-profile")->assertOk()->assertJsonPath('suggested_website', 'https://studio-kite.lv');
        Queue::assertNothingPushed();
        $this->postJson("$record/business-profile", ['language' => 'en'])->assertAccepted();
        Queue::assertPushed(DiscoverGuestBusiness::class, 1);
        $this->assertSame(['company_name' => null, 'website_url' => 'https://studio-kite.lv', 'language' => 'en'],
            GuestBusinessProfile::findOrFail($id)->discovery['identity']);

        $guest->update(['email' => 'customer@kite-studio.de']);
        $this->assertSame('Germany', $guest->country);
        $this->putJson($path, ['website' => 'our-studio.fr/about', 'country' => 'France'])->assertOk()
            ->assertJsonPath('website', 'https://our-studio.fr/about');
        $guest->refresh()->update(['email' => 'customer@kite-studio.lv']);
        $this->assertSame('France', $guest->country);
        $this->getJson("$record/business-profile")->assertOk()->assertJsonPath('suggested_website', 'https://our-studio.fr/about');
        $this->putJson("$path/business-profile", ['revision' => 0, 'fields' => ['website_url' => 'https://our-studio.fr/team']])->assertOk();
        $this->assertSame('https://our-studio.fr/team', $guest->refresh()->website);
        $this->putJson($path, ['website' => null, 'country' => null])->assertOk()->assertJsonPath('website', null)->assertJsonPath('country', null);
        $this->getJson("$record/business-profile")->assertOk()->assertJsonPath('suggested_website', null)->assertJsonMissingPath('fields.website_url');
        $this->putJson($path, ['website' => 'javascript:alert(1)'])->assertUnprocessable();
        Http::assertNothingSent();
    }

    public function test_only_clear_customer_domains_numbers_or_identified_websites_supply_suggestions(): void
    {
        foreach (['gmail.com', 'outlook.co.uk', 'yahoo.fr', 'hotmail.de', 'gmx.net', 'inbox.lv', 'privaterelay.appleid.com', 'example.test'] as $provider) {
            $this->assertNull(CustomerIdentity::businessDomain('name@'.$provider));
            $this->assertNull(CustomerIdentity::country('name@'.$provider, null, null));
        }
        $this->assertSame('United Kingdom', CustomerIdentity::country('a@kite-studio.co.uk', null, null));
        $this->assertSame('Latvia', CustomerIdentity::country('a@gmail.com', null, '00 371 21234567'));
        $this->assertNull(CustomerIdentity::country('a@studio-kite.de', null, '+371 21234567'));
        foreach (['+1', '+1 800 555 1234', '+7', '07700 900000', '123', '+800 12345678'] as $phone) {
            $this->assertNull(CustomerIdentity::country('a@studio-kite.io', null, $phone));
        }
        $data = ['email' => 'rita@gmail.com', 'website' => 'https://invented.fr'];
        $this->assertSame(['email' => $data['email']], CustomerIdentity::capture($data, 'Download your invoice at https://pay-kite.fr/receipt'));
        $this->assertSame('https://kite-studio.lv', CustomerIdentity::capture($data, 'Our website is https://kite-studio.lv/work?ref=mail')['website']);
        $this->assertSame('Latvia', CustomerIdentity::capture($data, "Thank you!\nWebsite: kite-studio.lv")['country']);
        $this->assertSame('https://www.kite-studio.lv', CustomerIdentity::messageWebsite("Best regards,\nRita\nwww.kite-studio.lv"));
        $this->assertSame(['email' => $data['email']], CustomerIdentity::capture($data + ['country' => 'France', 'phone' => '+371 21234567'], 'Please send a quote.'));
        $this->assertSame('https://xn--bcher-kva.de', CustomerIdentity::website('bücher.de'));
        $pasted = CustomerIdentity::pasted(['email' => 'wrong@other.fr'], "From: Rita <rita@studio-kite.lv>\nSent: Monday\nTo: sales@team.de\n\nWebsite: studio-kite.lv\n\nOn Monday sales wrote:\nWebsite: team.de");
        $this->assertSame(['email' => 'rita@studio-kite.lv', 'website' => 'https://studio-kite.lv', 'country' => 'Latvia'], $pasted);
        $this->assertSame('France', CustomerIdentity::capture($data + ['country' => 'France'], "We are based in France.\nWebsite: kite-studio.lv")['country']);
        $this->assertNull(CustomerIdentity::messageWebsite('Website: https://drive.google.com/folder'));
    }

    public function test_backfill_prefers_reviewed_sites_and_can_run_again_without_replacing_manual_fields(): void
    {
        if (! Schema::hasColumn('guests', 'mobile')) {
            Schema::table('guests', fn ($table) => $table->string('mobile')->nullable());
        }
        $lead = $this->lead();
        $id = DB::table('inquiries')->where('id', $lead)->value('guest_id');
        DB::table('guests')->where('id', $id)->update(['email' => 'rita@work-kite.com', 'country' => 'France']);
        GuestBusinessProfile::create(['guest_id' => $id, 'fields' => ['website_url' => 'https://official-kite.fr/about']]);
        $migration = require database_path('migrations/2026_12_08_160000_add_customer_identity_to_guests.php');
        $migration->up();
        $migration->up();
        $this->assertDatabaseHas('guests', ['id' => $id, 'country' => 'France', 'website' => 'https://official-kite.fr/about', 'website_inferred' => false]);
        Queue::assertNothingPushed();
    }

    public function test_a_reviewed_mail_summary_fills_missing_contact_fields_as_the_activity_is_saved(): void
    {
        $lead = $this->lead();
        $id = DB::table('inquiries')->where('id', $lead)->value('guest_id');
        $guest = Guest::findOrFail($id);
        $guest->update(['country' => 'Latvia']);
        $path = $this->adminApi("inquiries/$lead/activities");
        $note = ['type' => 'note', 'body' => 'Customer introduced their studio.'];
        $details = ['email' => $guest->email, 'website' => 'kite-design.lv', 'country' => 'France'];
        $this->asStaffMember()->postJson($path, $note + ['captured_contact' => $details])->assertCreated();
        $this->assertDatabaseHas('guests', ['id' => $id, 'website' => 'https://kite-design.lv', 'country' => 'Latvia']);
        $details['email'] = 'another@kite-design.lv';
        $this->postJson($path, $note + ['captured_contact' => $details])->assertConflict();
        $this->assertSame(1, DB::table('activities')->where('inquiry_id', $lead)->where('body', $note['body'])->count());
        Queue::assertNothingPushed();
    }
}
