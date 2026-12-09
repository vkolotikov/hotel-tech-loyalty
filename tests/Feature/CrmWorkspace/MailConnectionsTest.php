<?php

namespace Tests\Feature\CrmWorkspace;

use App\Jobs\GenerateLeadAssistant;
use App\Models\Brand;
use App\Models\CrmLeadAssistant;
use App\Models\CrmMailConnection;
use App\Models\Guest;
use App\Models\Organization;
use App\Models\User;
use App\Services\Crm\EmailDraftBrief;
use App\Services\Crm\LeadCorrespondenceSync;
use App\Services\Crm\MailConnections;
use App\Services\Integrations\CrmMail;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Arr;
use Illuminate\Support\Env;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Tests\Concerns\SetsUpCrmWorkspace;
use Tests\TestCase;

/**
 * A brand's mailbox is its connection (MailConnections), not a constant in code: which organisation may have one,
 * which mailbox each brand's leads are read through, what a brand without one sees, and that a mail bridge which
 * knows none of the new fields (`mailbox`, `mailboxes`, `attachments`) is read exactly as before.
 *
 * The bridge here is a fake that keeps every question it was asked: "the bridge was not asked" is read from that.
 */
class MailConnectionsTest extends TestCase
{
    use DatabaseTransactions, SetsUpCrmWorkspace;

    private const BRIDGE = 'contacts.hexa-tech.uk/api/integrations/crm-mail/';
    private const FIRST = 'sales@first.example.test';
    private const SECOND = 'hello@second.example.test';

    /** Every question the bridge got: the contact in its address, the action, the mailbox named (null: none named). */
    private array $asked = [];

    /** The brand each question named, in the order they were asked. */
    private array $brands = [];

    /** How the bridge answers a question; a test sets it and may change it on the way. */
    private \Closure $bridge;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpCrmWorkspace();
        $this->org->forceFill(['entitled_products' => ['crm_chat'], 'currency' => 'USD'])->save();
        $this->setUpLeadAssistantTables();
        if (! Schema::hasColumn('guests', 'mobile')) {
            Schema::table('guests', fn ($table) => $table->string('mobile')->nullable());
        }
        // Only this test's organisation may use the bridge, whatever id the database gave it.
        config(['crm_mail.token' => 'testing-mail-bridge-token-for-the-connection-cases', 'crm_mail.bridge_organizations' => [(int) $this->org->id],
            'openai.api_key' => 'fake-key-for-the-connection-cases', 'openai.crm_email_search_planner' => false]);
        Http::preventStrayRequests();
        Queue::fake();
        Mail::fake();
        $this->bridge = fn (Request $request) => Http::response(['connected' => true, 'messages' => [], 'total' => 0]);
        Http::fake([
            self::BRIDGE.'*' => function (Request $request) {
                $this->asked[] = ['contact' => basename((string) parse_url($request->url(), PHP_URL_PATH)), 'action' => $request['action'],
                    'mailbox' => $request->data()['mailbox'] ?? null, 'named' => array_key_exists('mailbox', $request->data())];
                $this->brands[] = $request->data()['brand'] ?? null;

                return ($this->bridge)($request);
            },
            'api.openai.com/v1/responses' => fn () => Http::response(['status' => 'completed', 'usage' => ['input_tokens' => 2000, 'output_tokens' => 200],
                'output' => [['type' => 'message', 'content' => [['type' => 'output_text', 'text' => json_encode([
                    'summary' => 'A customer asking about cards.', 'sections' => [], 'review_notes' => [],
                    'subject' => 'Re: Steel cards', 'body' => 'Thank you for your message. We will come back to you about the cards tomorrow.', 'email_language' => 'en',
                    'signals' => ['intent' => 'info_request', 'win_probability' => 40, 'going_cold_risk' => 'low', 'suggested_action' => 'Reply.'],
                ], JSON_THROW_ON_ERROR)]]]]]),
        ]);
    }

    public function test_an_organisation_outside_the_bridges_list_has_no_mailbox_can_create_none_and_the_bridge_is_never_asked_for_it(): void
    {
        [$other, $theirManager, $theirBrand, $theirLead, $theirGuest] = $this->elsewhere();
        // A row left behind from a time the list was wider gives nobody a mailbox.
        DB::table('crm_mail_connections')->insert(['organization_id' => $other->id, 'brand_id' => $theirBrand, 'driver' => 'bridge',
            'mailbox' => self::FIRST, 'is_active' => true, 'created_at' => now(), 'updated_at' => now()]);
        DB::table('crm_correspondence_syncs')->insert(['organization_id' => $other->id, 'brand_id' => $theirBrand, 'guest_id' => $theirGuest, 'due_at' => now()->subHour()]);
        $settings = $this->crmApi('mail-connection?brand_id=all');

        $this->actingAs($theirManager, 'sanctum')->getJson($settings)->assertOk()->assertExactJson(['brand' => ['id' => $theirBrand, 'name' => Brand::withoutGlobalScopes()->findOrFail($theirBrand)->name],
            'can_connect' => false, 'connection' => null, 'mailboxes' => [], 'mailboxes_listed' => false]);
        foreach ([null, self::FIRST] as $mailbox) {
            $this->putJson($settings, ['mailbox' => $mailbox, 'is_active' => true])->assertStatus(403)->assertJsonPath('error', 'mailbox_not_available');
        }
        $this->assertSame([self::FIRST], DB::table('crm_mail_connections')->where('organization_id', $other->id)->pluck('mailbox')->all());
        $this->getJson($this->adminApi("inquiries/$theirLead/email-history?brand_id=all"))->assertOk()->assertExactJson(['available' => false]);
        $this->getJson($this->adminApi("guests/$theirGuest/email-history?brand_id=all"))->assertOk()->assertExactJson(['available' => false]);
        $this->postJson($this->adminApi("inquiries/$theirLead/email-history?brand_id=all"))->assertOk()->assertExactJson(['available' => false]);

        // The lead assistant reads their record with the mailbox "not connected".
        $assistant = $this->crmApi("leads/$theirLead/assistant?brand_id=all");
        $this->postJson($assistant, ['mode' => 'brief', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($assistant)->assertOk()->assertJsonPath('results.brief.coverage.email_state', 'not_connected')->assertJsonPath('results.brief.coverage.emails', 0);

        // Asked directly, every reader says the same — even one handed the row that was left behind.
        app()->instance('current_organization_id', $other->id);
        app()->instance('current_brand_id', null);
        $mail = app(CrmMail::class);
        $guest = Guest::withoutGlobalScopes()->findOrFail($theirGuest);
        $stale = CrmMailConnection::query()->where('brand_id', $theirBrand)->firstOrFail();
        $this->assertSame([], $mail->readable($theirManager));
        $this->assertFalse($mail->available($theirManager, $theirBrand));
        $this->assertNull(app(MailConnections::class)->active((int) $other->id, $theirBrand));
        $this->assertFalse(app(MailConnections::class)->mayConnect((int) $other->id));
        $this->assertSame(['available' => false], $mail->read($guest, $stale, ['action' => 'list']));
        $this->assertSame('not_connected', $mail->assistantHistory($guest, $stale)['state']);

        // The background capture passes their contacts by, due or not.
        $this->assertSame(0, app(LeadCorrespondenceSync::class)->run());
        $this->artisan('crm:sync-lead-correspondence')->expectsOutput('Contacts checked: 0')->assertSuccessful();
        $this->assertNull(DB::table('crm_correspondence_syncs')->where('guest_id', $theirGuest)->value('email'));

        $this->assertSame([], $this->asked, 'the bridge is asked nothing for an organisation that is not on its list');

        // The same code, for the organisation that is on the list.
        app()->instance('current_organization_id', $this->org->id);
        $this->asManager()->getJson($settings)->assertOk()->assertJsonPath('can_connect', true)->assertJsonPath('connection', null);
        $this->putJson($settings, ['mailbox' => null, 'is_active' => true])->assertOk()->assertJsonPath('connection.is_active', true);
        // Nor can one organisation's manager name another's brand.
        $this->putJson($this->crmApi('mail-connection?brand_id=all&for_brand='.$theirBrand), ['mailbox' => null, 'is_active' => true])->assertNotFound();
        $this->actingAs($theirManager, 'sanctum')->getJson($this->crmApi('mail-connection?brand_id=all&for_brand='.$this->brandId))->assertNotFound();

        // The row that was left behind is theirs to take away: that only narrows, and the bridge is asked nothing for it.
        $asked = count($this->asked);
        $this->putJson($settings, ['remove' => true])->assertOk()->assertJsonPath('can_connect', false)->assertJsonPath('connection', null);
        $this->assertSame(0, DB::table('crm_mail_connections')->where('organization_id', $other->id)->count());
        $this->assertSame(1, DB::table('crm_mail_connections')->where('organization_id', $this->org->id)->count());
        $this->assertCount($asked, $this->asked);
    }

    public function test_two_brands_of_one_organisation_are_each_read_through_their_own_mailbox(): void
    {
        $first = $this->brandId;
        $second = $this->brand('Second brand');
        $third = $this->brand('Third brand');
        $this->connectMailbox($first, self::FIRST);
        $this->connectMailbox($second, self::SECOND);
        // One contact with a lead in each connected brand, and another contact in the brand without a mailbox.
        $leadA = $this->lead(['brand_id' => $first, 'notes' => 'Steel cards for the first brand.']);
        $guest = (int) DB::table('inquiries')->where('id', $leadA)->value('guest_id');
        $leadB = (int) DB::table('inquiries')->insertGetId(['organization_id' => $this->org->id, 'brand_id' => $second, 'guest_id' => $guest, 'status' => 'New',
            'source' => 'website', 'notes' => 'A training course from the second brand.', 'next_task_completed' => false, 'created_at' => now()->subDay(), 'updated_at' => now()]);
        $leadC = $this->lead(['brand_id' => $third], 'Grace Hopper');
        $this->bridge = fn (Request $request) => $request['action'] === 'capture'
            ? Http::response(['threads' => [$this->thread('From '.$request['mailbox'], 'inbound')], 'snapshot_at' => now()->toISOString(), 'next_cursor' => null])
            : Http::response(['connected' => true, 'messages' => [], 'total' => 0]);
        $history = fn (string $record, string $brand = 'all') => $this->adminApi("$record/email-history?brand_id=$brand");

        // A lead is read through its own brand's mailbox, whichever brand is in view.
        $this->asStaffMember()->getJson($history("inquiries/$leadA"))->assertOk()->assertJsonPath('available', true)->assertJsonPath('connected', true);
        $this->assertSame([['contact' => (string) $guest, 'action' => 'list', 'mailbox' => self::FIRST, 'named' => true]], $this->asked());
        $this->getJson($history("inquiries/$leadB"))->assertOk()->assertJsonPath('available', true);
        $this->postJson($history("inquiries/$leadB", (string) $second))->assertOk();
        $this->assertSame([[self::SECOND, 'list'], [self::SECOND, 'refresh']], array_map(fn ($r) => [$r['mailbox'], $r['action']], $this->asked()));
        // The contact's own page: the brand in view, and with none chosen the brand of their newest lead.
        $this->getJson($history("guests/$guest", (string) $first))->assertOk()->assertJsonPath('available', true);
        $this->getJson($history("guests/$guest", (string) $second))->assertOk();
        $this->getJson($history("guests/$guest"))->assertOk();
        $this->assertSame([self::FIRST, self::SECOND, self::SECOND], array_column($this->asked(), 'mailbox'));
        // The brand without a connection has no mailbox, and nobody else's is read in its place.
        $this->getJson($history("inquiries/$leadC"))->assertOk()->assertExactJson(['available' => false]);
        $this->getJson($history("inquiries/$leadC", (string) $third))->assertOk()->assertExactJson(['available' => false]);
        $this->assertSame([], $this->asked());

        // The lead assistant asks the mailbox of the lead it is working on.
        foreach ([[$leadA, self::FIRST], [$leadB, self::SECOND]] as [$lead, $mailbox]) {
            $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
            $this->postJson($path, ['mode' => 'brief', 'language' => 'en'])->assertAccepted();
            $this->runLatest();
            $this->getJson($path)->assertOk()->assertJsonPath('results.brief.coverage.email_state', 'empty');
            $asked = $this->asked();
            $this->assertNotSame([], $asked);
            $this->assertSame([$mailbox], array_values(array_unique(array_column($asked, 'mailbox'))));
            $this->assertSame([(string) $guest], array_values(array_unique(array_column($asked, 'contact'))));
        }
        $path = $this->crmApi("leads/$leadC/assistant?brand_id=all");
        $this->postJson($path, ['mode' => 'brief', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('results.brief.coverage.email_state', 'not_connected');
        $this->assertSame([], $this->asked());

        // The background capture reads the contact once for each brand, each from that brand's mailbox, and keeps them apart.
        $this->artisan('crm:sync-lead-correspondence')->expectsOutput('Contacts checked: 2')->assertSuccessful();
        $captured = $this->asked();
        $this->assertEqualsCanonicalizing([self::FIRST, self::SECOND], array_column($captured, 'mailbox'));
        $this->assertSame([['capture', (string) $guest]], array_values(array_unique(array_map(fn ($r) => [$r['action'], $r['contact']], $captured), SORT_REGULAR)));
        foreach ([$first => self::FIRST, $second => self::SECOND] as $brand => $mailbox) {
            $kept = json_decode((string) DB::table('crm_correspondence_syncs')->where('brand_id', $brand)->where('guest_id', $guest)->value('email'), true);
            $this->assertSame([hash('sha256', strtolower('From '.$mailbox))], array_column($kept['threads'], 'subject_key'));
        }
        $this->assertSame(0, DB::table('crm_correspondence_syncs')->where('brand_id', $third)->count());

        // Someone who works in the first brand only is given the first brand's mailbox only.
        DB::table('brand_user')->insert(['brand_id' => $first, 'user_id' => $this->staffMember->id]);
        app()->instance('current_organization_id', $this->org->id);
        app()->instance('current_brand_id', null);
        $this->assertSame([$first], array_keys(app(CrmMail::class)->readable($this->staffMember)));
        $this->assertSame([$first, $second], array_keys(app(CrmMail::class)->readable($this->manager)));
        $this->asStaffMember()->getJson($history("inquiries/$leadB"))->assertOk()->assertExactJson(['available' => false]);
        $this->assertSame([], $this->asked());
    }

    public function test_a_brand_with_no_connection_or_one_switched_off_is_not_connected_and_the_bridge_is_not_asked(): void
    {
        $lead = $this->lead(['notes' => 'Steel cards with our logo.']);
        $guest = Guest::findOrFail(DB::table('inquiries')->where('id', $lead)->value('guest_id'));
        $settings = $this->crmApi('mail-connection?brand_id=all');
        foreach (['never connected', 'switched off'] as $state) {
            if ($state === 'switched off') {
                $this->connectMailbox($this->brandId, self::FIRST, false);
            }
            $this->asStaffMember()->getJson($this->adminApi("inquiries/$lead/email-history?brand_id=all"))->assertOk()->assertExactJson(['available' => false]);
            $this->getJson($this->adminApi("guests/$guest->id/email-history?brand_id=all"))->assertOk()->assertExactJson(['available' => false]);
            $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
            $this->postJson($path, ['mode' => 'reply', 'language' => 'en', 'focus' => 'Thank them: '.$state])->assertAccepted();
            $this->runLatest();
            $this->getJson($path)->assertOk()->assertJsonPath('results.reply.coverage.email_state', 'not_connected');
            app()->instance('current_organization_id', $this->org->id);
            app()->instance('current_brand_id', null);
            $this->assertFalse(app(CrmMail::class)->available($this->manager, $this->brandId), $state);
            $this->assertSame(['state' => 'not_connected', 'messages' => [], 'reply_to' => null], app(CrmMail::class)->assistantHistory($guest, null), $state);
            $this->assertSame(0, app(LeadCorrespondenceSync::class)->run(), $state);
            $this->assertSame([], $this->asked(), 'no question reaches the bridge for a brand that is '.$state);
        }
        // The settings page says which of the two it is; reading it asks the bridge only for its list of mailboxes.
        $this->asStaffMember()->getJson($settings)->assertOk()->assertJsonPath('can_connect', true)
            ->assertJsonPath('connection.mailbox', self::FIRST)->assertJsonPath('connection.is_active', false);
        $this->assertSame([['contact' => '0', 'action' => 'mailboxes', 'mailbox' => null, 'named' => false]], $this->asked());
    }

    public function test_an_older_bridge_keeps_its_inbound_mail_and_requires_evidence_of_a_send(): void
    {
        // As production's row stands after the migration: the bridge's default mailbox, no address named.
        $this->connectMailbox($this->brandId);
        $lead = $this->lead(['notes' => 'Steel cards with our logo.']);
        $guest = Guest::findOrFail(DB::table('inquiries')->where('id', $lead)->value('guest_id'));
        $rows = [
            $this->row('Re: Steel cards', $guest->email, 'desk@cards.example.test', 'Please see the attached logo for the cards.', 1),
            $this->row('Steel cards', 'desk@cards.example.test', $guest->email, 'Please send the logo as a vector file.', 5),
        ];
        $this->bridge = fn (Request $request) => match ($request['action']) {
            // Today's bridge refuses an action it does not know.
            'mailboxes' => Http::response(['message' => 'The selected action is invalid.'], 422),
            'capture' => Http::response(['threads' => [$this->thread('Steel cards', 'inbound')], 'snapshot_at' => now()->toISOString(), 'next_cursor' => null]),
            'content' => Http::response(['body' => collect($rows)->firstWhere('id', $request['message_id'])['body']]),
            default => Http::response(['connected' => true, 'total' => 2, 'messages' => array_map(fn ($row) => array_diff_key($row, ['body' => true]), $rows)]),
        };

        $this->asStaffMember()->getJson($this->adminApi("inquiries/$lead/email-history?brand_id=all"))->assertOk()
            ->assertJsonPath('available', true)->assertJsonPath('connected', true)->assertJsonCount(2, 'messages');
        app()->instance('current_organization_id', $this->org->id);
        $history = app(CrmMail::class)->assistantHistory($guest, app(MailConnections::class)->active((int) $this->org->id, $this->brandId));
        $this->assertSame(['captured', ['from_customer']], [$history['state'], array_column($history['messages'], 'direction')]);
        $this->assertSame([], array_filter($history['messages'], fn ($row) => array_key_exists('attachments', $row)));
        $this->assertSame(1, app(LeadCorrespondenceSync::class)->run());
        // No question named a mailbox: the bridge reads its default one, as it always did.
        $asked = $this->asked();
        $this->assertSame(['capture', 'content', 'list'], array_values(array_unique(Arr::sort(array_column($asked, 'action')))));
        $this->assertSame([], array_filter($asked, fn ($r) => $r['named']));

        // With no files named, the customer's own words still say that one came.
        $timeline = EmailDraftBrief::timeline(['recent_matched_emails' => $history['messages']]);
        $this->assertSame([[null, true]], $this->files($timeline));
        $this->assertTrue(EmailDraftBrief::unseenAttachment($timeline, null));
        $this->assertSame([], CrmMail::unansweredFiles($history['messages']));
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $draft = $this->getJson($path)->assertOk()->assertJsonPath('results.reply.coverage.email_state', 'captured')->json('results.reply');
        $this->assertTrue($draft['coverage']['unseen_attachment']);
        $this->assertArrayNotHasKey('attachments', $draft['coverage']);
        $this->assertContains(trans('crm_email.check_attachment', [], 'en'), $draft['review_notes']);
        $this->asked();

        // The settings page: connected to the default mailbox, the list of mailboxes not to be had — said, not an error.
        $settings = $this->crmApi('mail-connection?brand_id=all');
        $this->asManager()->getJson($settings)->assertOk()->assertJsonPath('can_connect', true)->assertJsonPath('mailboxes', [])
            ->assertJsonPath('mailboxes_listed', false)->assertJsonPath('connection.driver', 'bridge')->assertJsonPath('connection.mailbox', null)
            ->assertJsonPath('connection.is_active', true)->assertJsonPath('connection.last_synced_at', null)->assertJsonPath('connection.offered', null);
        // A bridge that lists no mailbox can be given none to read: only its default.
        $this->putJson($settings, ['mailbox' => self::FIRST, 'is_active' => true])->assertStatus(422)->assertJsonPath('error', 'mailbox_list_unavailable');
        $this->assertNull(DB::table('crm_mail_connections')->where('brand_id', $this->brandId)->value('mailbox'));
        $this->putJson($settings, ['mailbox' => null, 'is_active' => true])->assertOk()->assertJsonPath('connection.mailbox', null);
        $this->assertSame(['mailboxes'], array_values(array_unique(array_column($this->asked(), 'action'))));
    }

    public function test_an_unsent_reply_does_not_answer_the_lead_or_keep_an_old_wait_recommendation(): void
    {
        $this->connectMailbox($this->brandId, self::FIRST);
        $lead = $this->lead(['notes' => 'Two material options at three quantities.']);
        $guest = Guest::findOrFail(DB::table('inquiries')->where('id', $lead)->value('guest_id'));
        $incoming = [...$this->row('Preventivo', $guest->email, self::FIRST, 'Please quote both materials.', 4), 'delivery_state' => 'received'];
        $draft = [...$this->row('Re: Preventivo', self::FIRST, $guest->email, 'Private unfinished quotation.', 3), 'delivery_state' => 'draft'];
        $rows = [
            [...$this->row('Re: Preventivo', self::FIRST, $guest->email, 'Unverified copy.', 1), 'delivery_state' => 'unconfirmed'],
            [...$this->row('Re: Preventivo', self::FIRST, $guest->email, 'Scheduled for later.', 2), 'delivery_state' => 'queued'],
            $draft, $incoming,
        ];
        $bodies = [];
        $this->bridge = function (Request $request) use (&$rows, &$bodies) {
            if ($request['action'] === 'content') {
                $bodies[] = $request['message_id'];
                return Http::response(['body' => collect($rows)->firstWhere('id', $request['message_id'])['body']]);
            }
            return Http::response(['connected' => true, 'total' => count($rows),
                'messages' => array_map(fn ($row) => array_diff_key($row, ['body' => true]), $rows)]);
        };
        $this->asStaffMember();
        app()->instance('current_organization_id', $this->org->id);
        $mail = app(CrmMail::class);
        $connection = app(MailConnections::class)->active((int) $this->org->id, $this->brandId);
        $history = $mail->assistantHistory($guest, $connection);
        $this->assertSame([$incoming['id']], $bodies);
        $this->assertSame(['from_customer'], array_column($history['messages'], 'direction'));
        Http::assertSent(fn (Request $request) => $request['action'] === 'list' && $request['correspondence_only'] === true);

        $wait = ['decision' => 'wait', 'reason' => 'We sent the quotation.', 'language' => 'en', 'contact_id' => $guest->id,
            'generated_at' => now()->toISOString(), 'coverage' => ['message_times' => ['email' => strtotime($draft['sent_at'])]]];
        CrmLeadAssistant::create(['inquiry_id' => $lead, 'brand_id' => $this->brandId, 'revision' => 1, 'results' => ['reply' => $wait]]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->getJson($path)->assertOk()->assertJsonPath('results.reply.decision', 'internal_action')
            ->assertJsonPath('results.reply.reason_code', 'delivery_changed');
        $this->assertSame([$incoming['id']], $bodies);

        $rows[2] = [...$draft, 'delivery_state' => 'sent', 'body' => 'The final quote for both materials.'];
        $bodies = [];
        $history = $mail->assistantHistory($guest, $connection);
        $this->assertEqualsCanonicalizing([$draft['id'], $incoming['id']], $bodies);
        $this->assertSame(['to_customer', 'from_customer'], array_column($history['messages'], 'direction'));
        $this->getJson($path)->assertOk()->assertJsonPath('results.reply.decision', 'wait');
    }

    public function test_a_manager_connects_a_mailbox_the_bridge_lists_switches_it_off_and_disconnects_and_staff_only_read(): void
    {
        $listed = [['address' => 'Sales@First.example.test', 'enabled' => true, 'last_synced_at' => '2026-11-04T09:30:00Z'],
            ['address' => 'old@first.example.test', 'enabled' => false, 'last_synced_at' => null],
            ['address' => 'not an address', 'enabled' => true], 'nonsense'];
        $this->bridge = fn (Request $request) => $request['action'] === 'mailboxes' ? Http::response(['mailboxes' => $listed])
            : Http::response(['connected' => true, 'messages' => [], 'total' => 0]);
        $lead = $this->lead();
        $guest = (int) DB::table('inquiries')->where('id', $lead)->value('guest_id');
        $settings = $this->crmApi('mail-connection?brand_id=all');
        $offered = [['address' => self::FIRST, 'enabled' => true, 'default' => false, 'last_synced_at' => '2026-11-04T09:30:00Z'],
            ['address' => 'old@first.example.test', 'enabled' => false, 'default' => false, 'last_synced_at' => null]];

        // A staff member sees the state; which other mailboxes the service holds is a manager's to see, and to choose from.
        $this->asStaffMember()->getJson($settings)->assertOk()->assertHeader('Cache-Control', 'no-store, private')
            ->assertExactJson(['brand' => ['id' => $this->brandId, 'name' => Brand::findOrFail($this->brandId)->name], 'can_connect' => true,
                'connection' => null, 'mailboxes' => [], 'mailboxes_listed' => true]);
        $this->putJson($settings, ['mailbox' => self::FIRST, 'is_active' => true])->assertStatus(403);
        $this->assertDatabaseCount('crm_mail_connections', 0);
        $this->asManager()->getJson($settings)->assertOk()->assertJsonPath('mailboxes', $offered);
        // The bridge is asked for its list about no contact, and told nothing but the question.
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/crm-mail/0') && $request->data() === ['action' => 'mailboxes']
            && $request->hasHeader('Authorization', 'Bearer '.config('crm_mail.token')));

        // What a save must say, and which mailboxes it may name.
        $this->putJson($settings, ['is_active' => true])->assertStatus(422);
        $this->putJson($settings, ['mailbox' => 'not an address', 'is_active' => true])->assertStatus(422);
        $this->putJson($settings, ['mailbox' => self::FIRST])->assertStatus(422);
        foreach (['old@first.example.test', 'someone@elsewhere.example.test'] as $mailbox) {
            $this->putJson($settings, ['mailbox' => $mailbox, 'is_active' => true])->assertStatus(422)->assertJsonPath('error', 'mailbox_not_listed');
        }
        $this->assertDatabaseCount('crm_mail_connections', 0);

        // The default mailbox first: with one enabled mailbox listed, that is the one being read.
        $this->putJson($settings, ['mailbox' => null, 'is_active' => true])->assertOk()->assertJsonPath('connection.mailbox', null)
            ->assertJsonPath('connection.offered', null)->assertJsonPath('connection.last_synced_at', '2026-11-04T09:30:00Z');
        DB::table('crm_correspondence_syncs')->insert(['organization_id' => $this->org->id, 'brand_id' => $this->brandId, 'guest_id' => $guest,
            'due_at' => now()->addMinutes(4), 'claim' => (string) Str::uuid(), 'email' => json_encode(['threads' => [$this->thread('Old mailbox', 'inbound')]])]);
        // Then a named one, however it is typed. What was captured from the mailbox before is forgotten.
        $this->putJson($settings, ['mailbox' => ' Sales@FIRST.example.test', 'is_active' => true])->assertOk()->assertJsonPath('connection.mailbox', self::FIRST)
            ->assertJsonPath('connection.is_active', true)->assertJsonPath('connection.offered', true)->assertJsonPath('connection.driver', 'bridge');
        $this->assertSame([[null, null]], DB::table('crm_correspondence_syncs')->where('brand_id', $this->brandId)->get(['email', 'claim'])->map(fn ($row) => [$row->email, $row->claim])->all());
        $this->assertSame(1, DB::table('crm_mail_connections')->where('organization_id', $this->org->id)->where('brand_id', $this->brandId)->count());
        $saved = DB::table('audit_logs')->where('action', 'crm.mail_connection.saved')->orderByDesc('id')->first();
        $this->assertStringContainsString(self::FIRST, (string) $saved->new_values);
        $this->asked();
        $this->asStaffMember()->getJson($this->adminApi("inquiries/$lead/email-history?brand_id=all"))->assertOk()->assertJsonPath('available', true);
        $this->assertSame([self::FIRST], array_column($this->asked(), 'mailbox'));
        $this->asStaffMember()->getJson($settings)->assertOk()->assertJsonPath('connection.mailbox', self::FIRST)->assertJsonPath('mailboxes', []);

        // Switched off and on again while the bridge is away: the mailbox is the same, so nothing has to be asked.
        $this->bridge = fn () => Http::response('down', 503);
        DB::table('crm_correspondence_syncs')->where('brand_id', $this->brandId)->update(['email' => json_encode(['threads' => []])]);
        $this->asManager()->putJson($settings, ['mailbox' => self::FIRST, 'is_active' => false])->assertOk()->assertJsonPath('connection.is_active', false)
            ->assertJsonPath('mailboxes_listed', false)->assertJsonPath('connection.offered', null);
        $this->assertNotNull(DB::table('crm_correspondence_syncs')->where('brand_id', $this->brandId)->value('email'), 'the same mailbox keeps what was captured');
        $this->asked();
        $this->asStaffMember()->getJson($this->adminApi("inquiries/$lead/email-history?brand_id=all"))->assertOk()->assertExactJson(['available' => false]);
        $this->assertSame([], $this->asked());
        $this->asManager()->putJson($settings, ['mailbox' => self::FIRST, 'is_active' => true])->assertOk()->assertJsonPath('connection.is_active', true);
        // Another mailbox cannot be named while the list cannot be read.
        $this->putJson($settings, ['mailbox' => self::SECOND, 'is_active' => true])->assertStatus(422)->assertJsonPath('error', 'mailbox_list_unavailable');

        // Disconnected: the row goes, with what was captured, and the brand reads as never connected.
        $this->putJson($settings, ['remove' => true])->assertOk()->assertJsonPath('connection', null)->assertJsonPath('can_connect', true);
        $this->assertDatabaseCount('crm_mail_connections', 0);
        $this->assertNull(DB::table('crm_correspondence_syncs')->where('brand_id', $this->brandId)->value('email'));
        $this->assertSame(1, $this->audited('crm.mail_connection.removed'));
        $this->putJson($settings, ['remove' => true])->assertOk()->assertJsonPath('connection', null);
        $this->assertSame(1, $this->audited('crm.mail_connection.removed'));
        $this->asStaffMember()->putJson($settings, ['remove' => true])->assertStatus(403);
    }

    public function test_the_settings_are_the_brands_own_and_a_brand_has_one_connection(): void
    {
        $second = $this->brand('Second brand');
        $this->bridge = fn () => Http::response(['mailboxes' => [['address' => self::FIRST, 'enabled' => true, 'last_synced_at' => null],
            ['address' => self::SECOND, 'enabled' => true, 'last_synced_at' => '2026-11-03T08:00:00Z']]]);
        $for = fn (int $brand) => $this->crmApi('mail-connection?brand_id=all&for_brand='.$brand);
        $this->asManager()->putJson($for($this->brandId), ['mailbox' => self::FIRST, 'is_active' => true])->assertOk()->assertJsonPath('brand.id', $this->brandId);
        $this->putJson($for($second), ['mailbox' => self::SECOND, 'is_active' => true])->assertOk()->assertJsonPath('brand.id', $second)
            ->assertJsonPath('connection.last_synced_at', '2026-11-03T08:00:00Z');
        $this->putJson($for($second), ['mailbox' => self::SECOND, 'is_active' => true])->assertOk();
        $this->assertSame([$this->brandId => self::FIRST, $second => self::SECOND], DB::table('crm_mail_connections')->orderBy('brand_id')->pluck('mailbox', 'brand_id')->all());
        $this->getJson($for($this->brandId))->assertOk()->assertJsonPath('connection.mailbox', self::FIRST);
        // With a brand in view, the settings are that brand's, and no other brand can be named.
        $this->getJson($this->crmApi('mail-connection?brand_id='.$second))->assertOk()->assertJsonPath('brand.id', $second)->assertJsonPath('connection.mailbox', self::SECOND);
        $this->getJson($this->crmApi('mail-connection?brand_id='.$second.'&for_brand='.$this->brandId))->assertNotFound();
        $this->getJson($this->crmApi('mail-connection?brand_id=all&for_brand=nothing'))->assertStatus(422);
        // The table holds one mailbox a brand.
        $this->expectException(\Illuminate\Database\UniqueConstraintViolationException::class);
        DB::table('crm_mail_connections')->insert(['organization_id' => $this->org->id, 'brand_id' => $second, 'driver' => 'bridge', 'is_active' => true]);
    }

    public function test_a_mailbox_the_bridge_no_longer_allows_reads_as_needing_set_up_never_as_another_mailbox(): void
    {
        $this->connectMailbox($this->brandId, self::FIRST);
        $lead = $this->lead();
        $guest = Guest::findOrFail(DB::table('inquiries')->where('id', $lead)->value('guest_id'));
        $this->bridge = fn () => Http::response(['code' => 'mailbox_not_allowed', 'message' => 'This mailbox is not allowed.'], 403);
        $this->asStaffMember()->getJson($this->adminApi("inquiries/$lead/email-history?brand_id=all"))->assertOk()
            ->assertJsonPath('available', true)->assertJsonPath('code', 'mail_setup_required')->assertJsonPath('messages', []);
        app()->instance('current_organization_id', $this->org->id);
        $connection = app(MailConnections::class)->active((int) $this->org->id, $this->brandId);
        $this->assertSame(['state' => 'not_connected', 'messages' => [], 'reply_to' => null], app(CrmMail::class)->assistantHistory($guest, $connection));
        // The capture keeps nothing from a mailbox it was refused.
        $this->assertSame(1, app(LeadCorrespondenceSync::class)->run());
        $this->assertSame([], json_decode((string) DB::table('crm_correspondence_syncs')->where('guest_id', $guest->id)->value('email'), true)['threads']);
        $this->assertSame([self::FIRST], array_values(array_unique(array_column($this->asked(), 'mailbox'))));
    }

    public function test_the_files_the_bridge_names_reach_the_draft_by_name_and_say_that_a_file_was_not_seen(): void
    {
        $this->connectMailbox($this->brandId, self::FIRST);
        $lead = $this->lead(['notes' => 'Steel cards with our logo.']);
        $guest = Guest::findOrFail(DB::table('inquiries')->where('id', $lead)->value('guest_id'));
        $desk = 'desk@cards.example.test';
        // Nothing in the customer's words says that a file came: only the bridge's metadata does.
        $rows = [
            $this->row('Re: Steel cards', $guest->email, $desk, 'Is this what you need for the proof?', 1),
            $this->row('Re: Steel cards', $guest->email, $desk, 'And the second version of it.', 2),
            $this->row('Re: Steel cards', $desk, $guest->email, 'Please send the logo as a vector file.', 5),
            $this->row('Steel cards', $guest->email, $desk, 'We would like 100 steel cards.', 6),
        ];
        // The newest message's files come with its content, the second one's with the list, our own message's too.
        $rows[1]['attachments'] = [['id' => 'att-2', 'name' => 'logo-v2.ai', 'mime' => 'application/postscript', 'size' => 2048, 'inline' => false]];
        $rows[2]['delivery_state'] = 'sent';
        $rows[2]['attachments'] = [['id' => 'att-3', 'name' => 'price-list.pdf', 'mime' => 'application/pdf', 'size' => 100, 'inline' => false]];
        $rows[3]['attachments'] = [['id' => 'att-4', 'name' => 'old-brief.pdf', 'mime' => 'application/pdf', 'size' => 100, 'inline' => false]];
        $files = [['id' => 'att-1', 'name' => "Our logo\u{202E} final\n.PDF", 'mime' => 'Application/PDF', 'size' => 34567, 'inline' => false],
            ['id' => 'sig-1', 'name' => 'signature-logo.png', 'mime' => 'image/png', 'size' => 900, 'inline' => true],
            ['id' => '../../etc/passwd', 'name' => str_repeat('n', 200).'.zip', 'mime' => 'not a type', 'size' => '12', 'inline' => 'false'],
            ['id' => 'no-name', 'name' => '  ', 'mime' => 'application/pdf', 'size' => 1], 'nonsense'];
        $this->bridge = fn (Request $request) => match ($request['action']) {
            'content' => Http::response(['body' => collect($rows)->firstWhere('id', $request['message_id'])['body'],
                ...($request['message_id'] === $rows[0]['id'] ? ['attachments' => $files] : [])]),
            default => Http::response(['connected' => true, 'total' => 4, 'messages' => array_map(fn ($row) => array_diff_key($row, ['body' => true]), $rows)]),
        };
        app()->instance('current_organization_id', $this->org->id);
        $history = app(CrmMail::class)->assistantHistory($guest, app(MailConnections::class)->active((int) $this->org->id, $this->brandId));

        // What is kept of a file: its id, name, type and size — a picture set into the body is not a file, and a name is cut and cleaned.
        $this->assertSame('captured', $history['state']);
        $this->assertSame([
            ['id' => 'att-1', 'name' => 'Our logo final .PDF', 'mime' => 'application/pdf', 'size' => 34567],
            ['id' => '', 'name' => str_repeat('n', 120), 'mime' => '', 'size' => null],
        ], $history['messages'][0]['attachments']);
        $this->assertSame(['logo-v2.ai'], array_column($history['messages'][1]['attachments'], 'name'));
        $this->assertCount(8, CrmMail::files(array_fill(0, 12, ['id' => 'a', 'name' => 'file.pdf'])));
        $this->assertSame([], CrmMail::files('nonsense'));

        // The writer's timeline carries the names, and a customer's message with a file says that one came.
        $timeline = EmailDraftBrief::timeline(['recent_matched_emails' => $history['messages']]);
        $this->assertSame([[['old-brief.pdf'], true], [['price-list.pdf'], false], [['logo-v2.ai'], true],
            [['Our logo final .PDF', str_repeat('n', 120)], true]], $this->files($timeline));
        $this->assertTrue(EmailDraftBrief::unseenAttachment($timeline, null));
        $this->assertFalse(EmailDraftBrief::unseenAttachment(array_slice($timeline, 0, 2), null), 'a file we answered for is not waiting');
        // Sources used: the files of the messages we have not answered, the one being answered first; not ours, not the old one.
        $this->assertSame(['Our logo final .PDF', str_repeat('n', 120), 'logo-v2.ai'], CrmMail::unansweredFiles($history['messages']));

        $seen = [];
        Http::fake(['api.openai.com/v1/responses' => function (Request $request) use (&$seen) {
            $seen[] = json_decode($request['input'], true);
        }]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->asStaffMember()->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $draft = $this->getJson($path)->assertOk()->assertJsonPath('results.reply.coverage.email_state', 'captured')->json('results.reply');
        $this->assertSame(['Our logo final .PDF', str_repeat('n', 120), 'logo-v2.ai'], $draft['coverage']['attachments']);
        $this->assertTrue($draft['coverage']['unseen_attachment']);
        $this->assertContains(trans('crm_email.check_attachment', [], 'en'), $draft['review_notes']);
        // The writer is told the names and that the file was not seen — never an id to fetch it by.
        $this->assertNotSame([], $seen);
        $told = $seen[0]['conversation'];
        $this->assertTrue($told['state']['unseen_attachment']);
        $this->assertSame(['Our logo final .PDF', str_repeat('n', 120)], collect($told['timeline'])->last()['attachments']);
        $this->assertStringNotContainsString('att-1', json_encode($seen[0]['conversation']['timeline']));
        // Every question of the draft went to the brand's own mailbox, and none asked for a file.
        $asked = $this->asked();
        $this->assertSame([self::FIRST], array_values(array_unique(array_column($asked, 'mailbox'))));
        $this->assertSame(['content', 'list'], array_values(array_unique(Arr::sort(array_column($asked, 'action')))));
    }

    public function test_the_capture_reads_every_connected_brand_of_every_allowed_organisation_and_no_other(): void
    {
        [$other, , $theirBrand, , $theirGuest] = $this->elsewhere();
        $second = $this->brand('Second brand');
        $off = $this->brand('Switched off');
        $this->connectMailbox($this->brandId);
        $this->connectMailbox($second, self::SECOND);
        $this->connectMailbox($off, self::FIRST, false);
        DB::table('crm_mail_connections')->insert(['organization_id' => $other->id, 'brand_id' => $theirBrand, 'driver' => 'bridge',
            'mailbox' => null, 'is_active' => true, 'created_at' => now(), 'updated_at' => now()]);
        $guests = [];
        foreach ([$this->brandId, $second, $off] as $index => $brand) {
            $guests[$brand] = (int) DB::table('inquiries')->where('id', $this->lead(['brand_id' => $brand], 'Contact '.$index))->value('guest_id');
        }
        $this->bridge = fn () => Http::response(['threads' => [$this->thread('Steel cards', 'inbound')], 'snapshot_at' => now()->toISOString(), 'next_cursor' => null]);

        $this->artisan('crm:sync-lead-correspondence')->expectsOutput('Contacts checked: 2')->assertSuccessful();
        $this->assertEqualsCanonicalizing([['contact' => (string) $guests[$this->brandId], 'action' => 'capture', 'mailbox' => null, 'named' => false],
            ['contact' => (string) $guests[$second], 'action' => 'capture', 'mailbox' => self::SECOND, 'named' => true]], $this->asked());
        $this->assertEqualsCanonicalizing([$this->brandId, $second], DB::table('crm_correspondence_syncs')->whereNotNull('email')->pluck('brand_id')->all());
        // Nothing is due again for five minutes; then every connected brand's contacts are read again.
        $this->artisan('crm:sync-lead-correspondence')->expectsOutput('Contacts checked: 0')->assertSuccessful();
        $this->travel(6)->minutes();
        // Once the other organisation is on the list, its connection is read like any other; without the token nothing is.
        config(['crm_mail.bridge_organizations' => [(int) $this->org->id, (int) $other->id]]);
        $this->artisan('crm:sync-lead-correspondence')->expectsOutput('Contacts checked: 3')->assertSuccessful();
        $this->assertContains((string) $theirGuest, array_column($this->asked(), 'contact'));
        $this->travel(6)->minutes();
        config(['crm_mail.token' => '']);
        $this->artisan('crm:sync-lead-correspondence')->expectsOutput('Contacts checked: 0')->assertSuccessful();
        $this->assertSame([], $this->asked());
    }

    public function test_the_migration_keeps_the_one_connection_that_was_a_constant_and_only_where_that_brand_exists(): void
    {
        if (DB::table('brands')->where('id', 23)->exists() || DB::table('organizations')->where('id', 19)->exists()) {
            $this->markTestSkipped('This database already holds an organisation 19 or a brand 23.');
        }
        $migration = require database_path('migrations/2026_12_05_170000_create_crm_mail_connections.php');
        $again = function () use ($migration): array {
            Schema::dropIfExists('crm_mail_connections');
            $migration->up();

            return DB::table('crm_mail_connections')->get(['organization_id', 'brand_id', 'driver', 'mailbox', 'is_active'])->map(fn ($row) => (array) $row)->all();
        };
        // Any other installation: the table, and no row.
        $this->assertSame([], $again());
        // A brand 23 of another organisation is not it.
        DB::table('brands')->insert(['id' => 23, 'organization_id' => $this->org->id, 'name' => 'Another 23', 'slug' => 'another-23', 'widget_token' => (string) Str::uuid()]);
        $this->assertSame([], $again());
        DB::table('brands')->where('id', 23)->delete();
        // Production: organisation 19's brand 23 keeps reading the bridge's default mailbox.
        app()->forgetInstance('current_organization_id');
        (new Organization(['name' => 'The cards company', 'slug' => 'cards-'.uniqid()]))->forceFill(['id' => 19])->saveQuietly();
        Brand::withoutGlobalScopes()->where('organization_id', 19)->forceDelete();
        (new Brand(['organization_id' => 19, 'name' => 'Cards', 'slug' => 'cards-'.uniqid()]))->forceFill(['id' => 23, 'widget_token' => (string) Str::uuid()])->saveQuietly();
        $rows = $again();
        $this->assertCount(1, $rows);
        $this->assertEquals(['organization_id' => 19, 'brand_id' => 23, 'driver' => 'bridge', 'mailbox' => null, 'is_active' => 1], $rows[0]);
        // A brand that was deleted is not connected.
        DB::table('brands')->where('id', 23)->update(['deleted_at' => now()]);
        $this->assertSame([], $again());
        // The list of organisations that may use the bridge is that one unless the environment says otherwise.
        if (Env::get('CRM_MAIL_BRIDGE_ORGANIZATIONS') === null) {
            $this->assertSame([19], (require config_path('crm_mail.php'))['bridge_organizations']);
        }
        app()->instance('current_organization_id', $this->org->id);
    }

    public function test_the_default_mailbox_is_named_by_its_address_where_the_bridge_marks_it(): void
    {
        $listed = [['address' => self::FIRST, 'enabled' => true, 'default' => true, 'last_synced_at' => '2026-11-04T09:30:00Z'],
            ['address' => self::SECOND, 'enabled' => true, 'default' => false, 'last_synced_at' => '2026-11-05T10:00:00Z']];
        $this->bridge = fn (Request $request) => Http::response(['mailboxes' => $listed]);
        $second = $this->brand('Second brand');
        $this->connectMailbox($this->brandId);
        $this->connectMailbox($second, self::SECOND);
        $settings = fn (int $brand) => $this->crmApi('mail-connection?brand_id='.$brand);

        // A connection on the default reads the mailbox the bridge marks, and everyone is told which that is.
        $this->asStaffMember()->getJson($settings($this->brandId))->assertOk()->assertJsonPath('connection.mailbox', null)
            ->assertJsonPath('connection.address', self::FIRST)->assertJsonPath('connection.last_synced_at', '2026-11-04T09:30:00Z')->assertJsonPath('mailboxes', []);
        $this->asManager()->getJson($settings($second))->assertOk()->assertJsonPath('connection.address', self::SECOND)
            ->assertJsonPath('connection.last_synced_at', '2026-11-05T10:00:00Z')->assertJsonPath('mailboxes', $listed);
        // A bridge that marks none, with two mailboxes switched on, does not say which is its default: no guess is made.
        $unmarked = array_map(fn (array $box) => array_diff_key($box, ['default' => true]), $listed);
        $this->bridge = fn (Request $request) => Http::response(['mailboxes' => $unmarked]);
        $this->getJson($settings($this->brandId))->assertOk()->assertJsonPath('connection.address', null)->assertJsonPath('connection.last_synced_at', null);
        $this->getJson($settings($second))->assertOk()->assertJsonPath('connection.address', self::SECOND);
    }

    public function test_every_question_about_a_contact_names_the_brand_whose_contact_it_is(): void
    {
        $second = $this->brand('Second brand');
        $this->connectMailbox($this->brandId);
        $this->connectMailbox($second, self::SECOND);
        $leadA = $this->lead(['brand_id' => $this->brandId]);
        $leadB = $this->lead(['brand_id' => $second], 'Grace Hopper');
        $history = fn (int $lead) => $this->adminApi("inquiries/$lead/email-history?brand_id=all");

        $this->asManager()->getJson($history($leadA))->assertOk();
        $this->postJson($history($leadB))->assertOk();
        // The bridge checks a contact it does not know against this application, and has to say whose it is.
        $this->assertSame([$this->brandId, $second], $this->brands);
        // A question about no contact (the mailboxes) names no brand.
        $this->getJson($this->crmApi('mail-connection?brand_id='.$second))->assertOk();
        $this->assertSame([$this->brandId, $second, null], $this->brands);
    }

    public function test_the_mail_service_can_check_a_contact_of_a_connected_brand_and_of_no_other(): void
    {
        $token = 'testing-contacts-token-for-the-identity-cases';
        $first = $this->brandId;
        $second = $this->brand('Second brand');
        $third = $this->brand('Third brand');
        config(['contacts_feed.brand_id' => $first, 'contacts_feed.token_hash' => hash('sha256', $token)]);
        $this->connectMailbox($first);
        $this->connectMailbox($second, self::SECOND);
        $theirs = $this->lead(['brand_id' => $second], 'Grace Hopper');
        $guest = (int) DB::table('inquiries')->where('id', $theirs)->value('guest_id');
        DB::table('guests')->where('id', $guest)->update(['email' => '  Grace.Hopper@Example.TEST ']);
        $ours = (int) DB::table('inquiries')->where('id', $this->lead(['brand_id' => $first]))->value('guest_id');
        [$other, , $theirBrand, , $theirGuest] = $this->elsewhere();
        $url = fn (int $guest, int $brand) => "/api/v1/integrations/contacts-feed/mail-identity?guest_id=$guest&brand_id=$brand";

        // It is the contacts application's own bearer, and nothing else opens it.
        $this->getJson($url($guest, $second))->assertUnauthorized();
        $this->withToken('another-token-of-the-same-length-as-the-right-one')->getJson($url($guest, $second))->assertUnauthorized();
        $this->withToken($token);

        // A contact of the brand: the id and the address, and nothing else of them.
        $this->getJson($url($guest, $second))->assertOk()->assertExactJson(['account_id' => 'hexatech:brand:'.$second,
            'contacts' => [['external_id' => 'guest:'.$guest, 'emails' => ['grace.hopper@example.test'], 'active' => true]]])
            ->assertHeader('Cache-Control', 'no-store, private');
        // A contact of another brand of ours, of another organisation, and one that does not exist are nobody of this brand's.
        foreach ([$ours, $theirGuest, 99999999] as $stranger) {
            $this->getJson($url($stranger, $second))->assertOk()->assertExactJson(['account_id' => 'hexatech:brand:'.$second, 'contacts' => []]);
        }
        // A task or an activity of the brand's makes a contact the brand's too, as it does for the feed.
        DB::table('activities')->insert(['organization_id' => $this->org->id, 'brand_id' => $second, 'guest_id' => $ours, 'type' => 'note', 'occurred_at' => now()]);
        $this->getJson($url($ours, $second))->assertOk()->assertJsonPath('contacts.0.external_id', 'guest:'.$ours);
        // An address that is no address is not handed over as one.
        DB::table('guests')->where('id', $guest)->update(['email' => 'not an address']);
        $this->getJson($url($guest, $second))->assertOk()->assertJsonPath('contacts.0.emails', []);

        // Only a brand whose mailbox is connected is answered for: not one without a connection, not one switched
        // off, not another organisation's (though it holds a row and is on the bridge's list).
        $this->getJson($url($guest, $third))->assertForbidden();
        $this->connectMailbox($second, self::SECOND, false);
        $this->getJson($url($guest, $second))->assertForbidden();
        $this->connectMailbox($second, self::SECOND);
        DB::table('crm_mail_connections')->insert(['organization_id' => $other->id, 'brand_id' => $theirBrand, 'driver' => 'bridge',
            'mailbox' => null, 'is_active' => true, 'created_at' => now(), 'updated_at' => now()]);
        config(['crm_mail.bridge_organizations' => [(int) $this->org->id, (int) $other->id]]);
        $this->getJson($url($theirGuest, $theirBrand))->assertForbidden();
        // An organisation taken off the bridge's list is answered for no longer.
        config(['crm_mail.bridge_organizations' => [(int) $other->id]]);
        $this->getJson($url($guest, $second))->assertForbidden();
        config(['crm_mail.bridge_organizations' => [(int) $this->org->id]]);

        // Both are needed, as numbers; and with the feed's own brand gone there is no organisation to answer for.
        $this->getJson('/api/v1/integrations/contacts-feed/mail-identity?guest_id='.$guest)->assertUnprocessable();
        $this->getJson('/api/v1/integrations/contacts-feed/mail-identity?brand_id='.$second)->assertUnprocessable();
        $this->getJson('/api/v1/integrations/contacts-feed/mail-identity?guest_id=abc&brand_id='.$second)->assertUnprocessable();
        config(['contacts_feed.brand_id' => 0]);
        $this->getJson($url($guest, $second))->assertForbidden();
        $this->assertSame([], $this->asked, 'the check asks the mail service nothing');
    }

    public function test_what_a_mail_program_attaches_by_itself_is_nobodys_file(): void
    {
        $files = [['id' => 'a1', 'name' => 'smime.p7s', 'size' => 4000], ['id' => 'a2', 'name' => 'winmail.dat', 'size' => 9000],
            ['id' => 'a3', 'name' => 'ATT00001.htm', 'size' => 300], ['id' => 'a4', 'name' => 'Jane Doe.vcf', 'size' => 500],
            ['id' => 'a5', 'name' => 'logo-final.pdf', 'size' => 120000], ['id' => 'a6', 'name' => 'signature.png', 'size' => 2000, 'inline' => true],
            ['id' => 'a7', 'name' => 'attendees.txt', 'size' => 100]];

        $this->assertSame(['logo-final.pdf', 'attendees.txt'], array_column(CrmMail::files($files), 'name'));
    }

    /** Each timeline row's files by name, and whether it says that a file came (the timeline leaves out what is empty). */
    private function files(array $timeline): array
    {
        return array_map(fn (array $row) => [$row['attachments'] ?? null, $row['says_a_file_came_with_it'] ?? false], $timeline);
    }

    /**
     * How many times an action was audited, read from the table each time it is asked.
     *
     * @phpstan-impure
     */
    private function audited(string $action): int
    {
        return DB::table('audit_logs')->where('action', $action)->count();
    }

    /** What the bridge was asked since this was last read. */
    private function asked(): array
    {
        [$asked, $this->asked] = [$this->asked, []];

        return $asked;
    }

    /** Another brand of this organisation, with no mailbox until one is connected. */
    private function brand(string $name): int
    {
        return (int) DB::table('brands')->insertGetId(['organization_id' => $this->org->id, 'name' => $name, 'slug' => Str::slug($name).'-'.uniqid(),
            'widget_token' => (string) Str::uuid(), 'created_at' => now(), 'updated_at' => now()]);
    }

    /**
     * Another organisation with the CRM, which is not on the bridge's list: its manager, its brand, a lead and the lead's contact.
     *
     * @return array{Organization, User, int, int, int}
     */
    private function elsewhere(): array
    {
        app()->forgetInstance('current_organization_id');
        $other = Organization::create(['name' => 'Elsewhere', 'slug' => 'else-'.uniqid('', true), 'industry' => 'medical', 'timezone' => 'Europe/Riga']);
        $other->forceFill(['entitled_products' => ['crm_chat'], 'plan_features' => ['chatbot' => 'true', 'engagement' => 'true']])->save();
        $brand = (int) Brand::withoutGlobalScopes()->where('organization_id', $other->id)->where('is_default', true)->value('id');
        $manager = $this->staffUser($other);
        $guest = (int) DB::table('guests')->insertGetId(['organization_id' => $other->id, 'full_name' => 'Their Customer', 'email' => uniqid().'@example.test',
            'created_at' => now(), 'updated_at' => now()]);
        $lead = (int) DB::table('inquiries')->insertGetId(['organization_id' => $other->id, 'brand_id' => $brand, 'guest_id' => $guest, 'status' => 'New',
            'source' => 'website', 'notes' => 'They asked about a course.', 'next_task_completed' => false, 'created_at' => now()->subDays(2), 'updated_at' => now()]);
        app()->instance('current_organization_id', $this->org->id);

        return [$other, $manager, $brand, $lead, $guest];
    }

    /** A message as the bridge lists it, with its body for the `content` answer. */
    private function row(string $subject, string $from, string $to, string $body, int $daysAgo): array
    {
        return ['id' => (string) Str::uuid(), 'subject' => $subject, 'sent_at' => now()->subDays($daysAgo)->toISOString(),
            'participants' => ['from' => [$from], 'to' => [$to]], 'body' => $body];
    }

    private function thread(string $subject, string $direction): array
    {
        return ['subject_key' => hash('sha256', strtolower($subject)), 'message_id' => $subject.'-'.$direction, 'direction' => $direction, 'at' => now()->toISOString()];
    }

    private function runLatest(): void
    {
        $this->app->call([Queue::pushed(GenerateLeadAssistant::class)->last(), 'handle']);
    }
}
