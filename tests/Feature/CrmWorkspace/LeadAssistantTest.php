<?php

namespace Tests\Feature\CrmWorkspace;

use App\Jobs\GenerateLeadAssistant;
use App\Models\ContentPlannerAudience;
use App\Models\ContentPlannerBrandVoice;
use App\Models\ContentPlannerProfile;
use App\Models\GuestBusinessProfile;
use App\Models\Organization;
use App\Services\Crm\EmailPriceCheck;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Client\Request;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Tests\Concerns\SetsUpCrmWorkspace;
use Tests\TestCase;

class LeadAssistantTest extends TestCase
{
    use DatabaseTransactions, SetsUpCrmWorkspace;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpCrmWorkspace();
        $this->org->forceFill(['entitled_products' => ['crm_chat']])->save();
        $this->setUpLeadAssistantTables();
        // The search plan is one more provider request; the tests that are not about it fake only the writer's.
        config(['openai.api_key' => 'fake-key-for-sales-assistant', 'openai.crm_email_search_planner' => false]);
        Http::preventStrayRequests();
        Queue::fake();
        Mail::fake();
    }

    public function test_the_richer_brief_also_updates_the_existing_pipeline_signals(): void
    {
        $lead = $this->lead(['notes' => 'Customer asked about lead time and sample options.']);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        Http::fake(['api.openai.com/v1/responses' => Http::response($this->providerOutput([
            'summary' => 'The client is reviewing a sample.', 'sections' => [], 'review_notes' => [],
            'signals' => ['intent' => 'info_request', 'win_probability' => 72, 'going_cold_risk' => 'low',
                'suggested_action' => 'Confirm the sample lead time.'],
        ]))]);

        $this->asStaffMember()->postJson($path, ['mode' => 'brief', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('results.brief.signals.win_probability', 72)
            ->assertJsonPath('results.brief.signals.going_cold_risk', 'low');
        $this->assertDatabaseHas('inquiries', [
            'id' => $lead, 'ai_brief' => 'The client is reviewing a sample.', 'ai_intent' => 'info_request',
            'ai_win_probability' => 72, 'ai_going_cold_risk' => 'low', 'ai_suggested_action' => 'Confirm the sample lead time.',
        ]);
    }

    public function test_reviewed_strategies_and_customer_context_feed_drafts_for_the_right_brand(): void
    {
        $lead = $this->lead(['notes' => 'Customer needs 100 engraved samples.']);
        $guest = DB::table('inquiries')->where('id', $lead)->value('guest_id');
        GuestBusinessProfile::create(['guest_id' => $guest, 'fields' => ['target_audience' => ['Independent design shops']],
            'discovery' => ['fields' => ['service_opportunities' => ['Unreviewed AI idea']]]]);
        $this->chat(['inquiry_id' => $lead], [['visitor', 'Please prioritise a matte finish.', 15]]);
        $otherBrand = $this->brand();
        $this->chat(['inquiry_id' => $lead, 'brand_id' => $otherBrand], [['visitor', 'Another brand chat', 15]]);
        $this->activity($lead, $this->brandId, 'Asked for recyclable packaging by email.');
        $this->activity($lead, $otherBrand, 'Another brand email');
        $this->asManager()->putJson($this->crmApi('sales-profile?brand_id='.$this->brandId), [
            'profile_brand' => $this->brandId, 'revision' => 0, 'fields' => ['offerings' => 'Engraving and recyclable packaging', 'usp' => 'Local production'],
        ])->assertOk();
        $this->putJson($this->crmApi('sales-profile?brand_id='.$otherBrand), [
            'profile_brand' => $otherBrand, 'revision' => 0, 'fields' => ['offerings' => 'Another brand offering'],
        ])->assertOk();
        Http::fake(['api.openai.com/v1/responses' => Http::sequence()
            ->push($this->providerOutput(['summary' => 'Customer needs samples', 'sections' => [['title' => 'Priorities', 'body' => 'AI recommendation only']], 'review_notes' => []]))
            ->push($this->providerOutput(['subject' => 'Engraved sample proposal', 'body' => 'Here is the draft.', 'review_notes' => ['Check sample turnaround.']]))
            ->push($this->providerOutput(['summary' => 'Growing in Belgian shops', 'sections' => [], 'review_notes' => []]))]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->asStaffMember()->getJson($path)->assertOk()->assertJsonPath('brand.id', $this->brandId);
        $this->putJson($path, ['mode' => 'marketing_strategy', 'revision' => 0, 'body' => 'Approved marketing approach'])->assertOk();
        $run = $this->postJson($path, ['mode' => 'sales_strategy', 'language' => 'en', 'focus' => 'Include packaging.'])
            ->assertAccepted()->assertJsonPath('run.status', 'queued')->assertJsonMissingPath('run.focus')->json('run.id');
        $this->postJson($path, ['mode' => 'proposal', 'language' => 'en'])->assertAccepted()->assertJsonPath('run.id', $run);
        Queue::assertPushed(GenerateLeadAssistant::class, 1);
        $job = Queue::pushed(GenerateLeadAssistant::class)->first();
        $this->app->call([$job, 'handle']);
        $this->app->call([$job, 'handle']);
        Http::assertSentCount(1);
        $this->getJson($path)->assertOk()->assertJsonPath('results.sales_strategy.summary', 'Customer needs samples')
            ->assertJsonPath('results.sales_strategy.coverage.chats', 1)
            ->assertJsonPath('results.sales_strategy.coverage.activities', 1)
            ->assertJsonMissingPath('strategies.sales_strategy');

        $this->putJson($path, ['mode' => 'sales_strategy', 'revision' => 1, 'body' => 'Discuss the approved sample plan'])
            ->assertOk()->assertJsonPath('revision', 2);
        $this->putJson($path, ['mode' => 'sales_strategy', 'revision' => 1, 'body' => 'Stale write'])
            ->assertConflict()->assertJsonPath('error', 'strategy_changed');
        $this->postJson($path, ['mode' => 'proposal', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('results.proposal.subject', 'Engraved sample proposal')
            ->assertJsonPath('results.proposal.coverage.strategies', ['marketing_strategy', 'sales_strategy'])
            ->assertJsonPath('results.proposal.coverage.email_state', 'not_connected');
        $this->postJson($path, ['mode' => 'marketing_strategy', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('results.marketing_strategy.summary', 'Growing in Belgian shops')
            ->assertJsonPath('strategies.marketing_strategy.body', 'Approved marketing approach');
        $recorded = Http::recorded();
        $input = $recorded[1][0]['input'];
        $this->assertSame('gpt-6.2-astra', $recorded[0][0]['model']);
        $this->assertSame('gpt-6.2-sol', $recorded[1][0]['model']);
        $this->assertSame('priority', $recorded[1][0]['service_tier']);
        foreach (['Customer needs 100 engraved samples.', 'matte finish', 'recyclable packaging by email', 'Independent design shops',
            'Engraving and recyclable packaging', 'Local production', 'Discuss the approved sample plan', 'Approved marketing approach'] as $fact) {
            $this->assertStringContainsString($fact, $input);
        }
        foreach (['Another brand', 'Unreviewed AI idea', 'AI recommendation only', '@example.test'] as $absent) {
            $this->assertStringNotContainsString($absent, $input);
        }
        $this->assertFalse($recorded[1][0]['store']);
        $this->assertArrayNotHasKey('tools', $recorded[1][0]->data());
        $this->assertDatabaseHas('ai_usage_logs', ['organization_id' => $this->org->id, 'brand_id' => $this->brandId,
            'user_id' => $this->staffMember->id, 'feature' => 'crm_sales_assistant']);
        Mail::assertNothingSent();
    }

    public function test_company_knowledge_is_live_in_both_directions_and_private_email_instructions_stay_in_crm(): void
    {
        $lead = $this->lead(['notes' => 'Can the enamel proof be supplied on a bronze card?']);
        $other = $this->brand();
        foreach ([[$this->brandId, 'The enamel code is Cobalt-18.', true], [$other, 'Wrong brand finish.', true],
            [$this->brandId, 'Withdrawn finish.', false]] as [$brand, $answer, $active]) {
            DB::table('knowledge_items')->insert(['organization_id' => $this->org->id, 'brand_id' => $brand,
                'question' => 'Which enamel finish?', 'answer' => $answer, 'is_active' => $active]);
        }
        DB::table('knowledge_documents')->insert(['organization_id' => $this->org->id, 'brand_id' => $this->brandId,
            'file_name' => 'Material guide', 'file_path' => 'guide.txt', 'mime_type' => 'text/plain', 'size_bytes' => 5000,
            'processing_status' => 'completed', 'extracted_text' => str_repeat('Introduction. ', 250).'Bronze enamel uses finish B72.']);
        $profile = $this->crmApi('sales-profile?brand_id='.$this->brandId);
        $this->asManager()->putJson($profile, ['profile_brand' => $this->brandId, 'revision' => 0,
            'fields' => ['offerings' => 'Recycled bronze cards', 'goal' => 'Help buyers compare samples', 'email_instructions' => 'Always lead with the finish code'],
            'shared_fields' => ['offerings']])->assertOk()->assertJsonPath('knowledge.answers', 1);
        $this->assertDatabaseHas('chatbot_behavior_configs', ['brand_id' => $this->brandId, 'goal' => 'Help buyers compare samples']);
        $kb = app(\App\Services\KnowledgeService::class);
        $public = $kb->getKnowledgeContext('enamel', $this->org->id, $this->brandId);
        $this->assertStringContainsString('Recycled bronze cards', $public);
        $this->assertStringContainsString('Cobalt-18', $public);
        $this->assertStringNotContainsString('lead with the finish', $public);
        $this->assertStringNotContainsString('Recycled bronze', $kb->getKnowledgeContext('enamel', $this->org->id, $other));

        $this->asManager()->putJson($profile, ['profile_brand' => $this->brandId, 'revision' => 1, 'fields' => ['goal' => 'Outdated'],
            'expected_goal' => 'A stale goal'])->assertConflict();
        $this->putJson($this->adminApi('chatbot-config/behavior?brand_id='.$this->brandId), ['goal' => 'Check artwork before quoting'])->assertOk();
        $this->getJson($profile)->assertOk()->assertJsonPath('fields.goal', 'Check artwork before quoting');
        Http::fake(['api.openai.com/v1/responses' => Http::response($this->providerOutput([
            'subject' => 'Bronze proof', 'body' => "The finish is Cobalt-18.\n\nBest regards,\nAnne\nSales Team", 'review_notes' => [],
        ]))]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        foreach (['reply', 'proposal'] as $mode) {
            $this->asStaffMember()->postJson($path, ['mode' => $mode, 'language' => 'en'])->assertAccepted();
            $this->runLatest();
            $this->getJson($path)->assertOk()->assertJsonPath("results.$mode.coverage.knowledge_answers", 1)
                ->assertJsonPath("results.$mode.coverage.knowledge_documents", 1)->assertJsonPath("results.$mode.body", 'The finish is Cobalt-18.');
        }
        foreach (Http::recorded() as [$request]) {
            foreach (['Cobalt-18', 'B72', 'Check artwork before quoting', 'Always lead with the finish code'] as $value) {
                $this->assertStringContainsString($value, $request['input']);
            }
            foreach (['Wrong brand finish', 'Withdrawn finish'] as $value) {
                $this->assertStringNotContainsString($value, $request['input']);
            }
        }
        $this->asManager()->putJson($profile, ['profile_brand' => $this->brandId, 'revision' => 1, 'fields' => [],
            'shared_fields' => []])->assertOk();
        $this->assertStringNotContainsString('Recycled bronze cards', $kb->getKnowledgeContext('enamel', $this->org->id, $this->brandId));
    }

    public function test_reply_includes_matched_email_bodies_and_whatsapp_from_the_existing_bridges(): void
    {
        $brand = $this->brand(23);
        $lead = $this->lead(['brand_id' => $brand]);
        $guest = DB::table('inquiries')->where('id', $lead)->value('guest_id');
        $email = DB::table('guests')->where('id', $guest)->value('email');
        DB::table('guests')->where('id', $guest)->update(['phone' => '+32 470 82 60 01']);
        config(['crm_mail.token' => 'fake-crm-mail-token-for-sales-assistant']);
        $inbound = (string) Str::uuid();
        $outbound = (string) Str::uuid();
        Http::fake([
            'contacts.hexa-tech.uk/api/integrations/crm-mail/*' => function (Request $request) use ($email, $inbound, $outbound) {
                $this->assertSame($email, $request['email']);
                $this->assertContains($request['action'], ['list', 'content']);

                return $request['action'] === 'list' ? Http::response(['connected' => true, 'messages' => [
                    ['id' => $outbound, 'subject' => 'Our initial reply', 'delivery_state' => 'sent', 'participants' => ['from' => ['desk@example.test']]],
                    ['id' => $inbound, 'subject' => 'Prototype timing', 'participants' => ['from' => ["Customer <$email>"]]],
                ]]) : Http::response(['body' => $request['message_id'] === $inbound
                    ? "Please confirm prototype timing\n\nOn Tue, our sales desk wrote:\n> Staff boilerplate." : 'We are checking.']);
            },
            'contacts.hexa-tech.uk/api/integrations/crm-whatsapp/*' => Http::response(['state' => 'connected', 'messages' => [
                ['direction' => 'inbound', 'body' => 'I can approve the artwork Friday.'],
            ]]),
            'api.openai.com/v1/responses' => Http::response($this->providerOutput([
                'subject' => 'Re: Prototype timing', 'body' => 'Thanks for the update. We will confirm the production schedule.', 'review_notes' => [],
            ])),
        ]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->asStaffMember()->postJson($path, ['mode' => 'reply', 'language' => 'fr'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()
            ->assertJsonPath('results.reply.coverage.reply_to.subject', 'Prototype timing')
            ->assertJsonPath('results.reply.coverage.writing_samples', 2)
            ->assertJsonPath('results.reply.coverage.emails', 2)->assertJsonPath('results.reply.coverage.whatsapp', 1);
        Http::assertSent(fn (Request $request) => $request->url() === 'https://api.openai.com/v1/responses'
            && str_contains($request['input'], 'Please confirm prototype timing')
            && str_contains($request['input'], 'We are checking.')
            && str_contains($request['input'], 'I can approve the artwork Friday.')
            && json_decode($request['input'], true)['language'] === 'fr'
            && json_decode($request['input'], true)['conversation']['customer_writing_samples'] === [
                ['channel' => 'email', 'words' => 'Please confirm prototype timing'],
                ['channel' => 'whatsapp', 'words' => 'I can approve the artwork Friday.'],
            ]);
        $this->assertDatabaseHas('ai_usage_logs', ['model' => 'gpt-6.2-sol', 'feature' => 'crm_sales_assistant', 'cost_cents' => 1]);
        Mail::assertNothingSent();
    }

    public function test_customer_history_and_sourced_discovery_stay_distinct_from_the_current_request(): void
    {
        $lead = $this->lead(['notes' => 'Current matte sample']);
        $guest = DB::table('inquiries')->where('id', $lead)->value('guest_id');
        $earlier = $this->lead(['guest_id' => $guest]);
        $this->activity($earlier, $this->brandId, 'Prior order was glossy.');
        $this->activity($this->lead(), $this->brandId, 'Another contact order.');
        $this->activity($this->lead(['guest_id' => $guest, 'brand_id' => $this->brand()]), $this->brandId, 'Wrong parent brand.');
        $this->chat(['inquiry_id' => $lead], [['visitor', 'Friday works for the matte proof.', 5], ['agent', 'Desk wording', 2]]);
        GuestBusinessProfile::create(['guest_id' => $guest, 'fields' => ['industry' => 'Design studio'],
            'discovery' => ['status' => 'ready', 'fields' => ['industry' => 'Wrong industry', 'services' => ['Letterpress'], 'markets' => ['Unsourced market']],
                'sources' => ['industry' => [['url' => 'https://example.org/about']], 'services' => [['url' => 'https://example.org/studio']]]]]);
        Http::fake(['api.openai.com/v1/responses' => Http::response($this->providerOutput([
            'subject' => 'Matte proof', 'body' => 'Friday works.', 'review_notes' => [],
        ]))]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->asStaffMember()->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('results.reply.coverage.reply_to.channel', 'chat')
            ->assertJsonPath('results.reply.coverage.other_logged_emails', 1)->assertJsonPath('results.reply.coverage.discovery_fields', 1);
        $input = json_decode(Http::recorded()->sole()[0]['input'], true);
        $this->assertSame(['services' => ['value' => ['Letterpress'], 'sources' => ['https://example.org/studio']]], $input['unreviewed_discovery']);
        $this->assertSame('Design studio', $input['reviewed_customer_business']['industry']);
        $this->assertSame(['Prior order was glossy.'], array_column($input['conversation']['other_logged_customer_emails'], 'body'));
        $this->assertSame([['channel' => 'chat', 'words' => 'Friday works for the matte proof.']], $input['conversation']['customer_writing_samples']);
    }

    public function test_an_inbound_email_on_an_older_page_is_the_target_even_when_newer_messages_are_all_outgoing(): void
    {
        $brand = $this->brand(23);
        $lead = $this->lead(['brand_id' => $brand]);
        $guest = DB::table('inquiries')->where('id', $lead)->value('guest_id');
        $email = DB::table('guests')->where('id', $guest)->value('email');
        config(['crm_mail.token' => 'fake-crm-mail-token-for-sales-assistant']);
        $out = collect(range(1, 25))->map(fn ($i) => ['id' => (string) Str::uuid(), 'subject' => "Update $i", 'delivery_state' => 'sent', 'participants' => ['from' => ['desk@example.test']]])->all();
        $in = ['id' => (string) Str::uuid(), 'subject' => 'New print run', 'participants' => ['from' => [$email]]];
        Http::fake([
            'contacts.hexa-tech.uk/api/integrations/crm-mail/*' => function (Request $req) use ($out, $in) {
                if ($req['action'] === 'list') {
                    return Http::response(['connected' => true, 'total' => 26, 'messages' => $req['page'] === 1 ? $out : [$in]]);
                }

                return $req['message_id'] === $in['id'] ? Http::response([], 502) : Http::response(['body' => 'A staff update.']);
            },
            'api.openai.com/v1/responses' => Http::response($this->providerOutput(['subject' => 'New print run', 'body' => 'Could you confirm the run size?', 'review_notes' => []])),
        ]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->asStaffMember()->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('results.reply.coverage.reply_to.subject', 'New print run')
            ->assertJsonPath('results.reply.coverage.emails', 16)->assertJsonPath('results.reply.coverage.email_state', 'partial')
            ->assertJsonPath('results.reply.coverage.writing_samples', 0)->assertJsonPath('results.reply.coverage.history_limited', true);
        Http::assertSent(fn (Request $req) => $req->url() === 'https://api.openai.com/v1/responses'
            && json_decode($req['input'], true)['conversation']['reply_target']['body'] === '');
    }

    public function test_whatsapp_only_reply_uses_the_latest_customer_text_and_keeps_older_confirmations(): void
    {
        $lead = $this->lead(['brand_id' => $this->brand(23)]);
        $guest = DB::table('inquiries')->where('id', $lead)->value('guest_id');
        DB::table('guests')->where('id', $guest)->update(['phone' => '+32 470 82 60 01']);
        config(['crm_mail.token' => 'fake-crm-mail-token-for-sales-assistant']);
        Http::fake([
            'contacts.hexa-tech.uk/api/integrations/crm-mail/*' => Http::response(['connected' => true, 'messages' => []]),
            'contacts.hexa-tech.uk/api/integrations/crm-whatsapp/*' => Http::sequence()
                ->push(['state' => 'connected', 'has_more' => true, 'messages' => [
                    ['direction' => 'inbound', 'body' => '[image message - open WhatsApp for the original]'],
                    ['direction' => 'outbound', 'body' => 'Desk phrasing'],
                    ['direction' => 'inbound', 'body' => 'Friday please.', 'sent_at' => '2026-11-03T09:00:00Z'],
                ]])->push(['state' => 'connected', 'has_more' => false, 'messages' => [
                    ['direction' => 'inbound', 'body' => 'Already approved the matte finish.', 'sent_at' => '2026-11-02T09:00:00Z'],
                ]]),
            'api.openai.com/v1/responses' => Http::response($this->providerOutput(['subject' => 'Matte proof', 'body' => 'Friday works.', 'review_notes' => []])),
        ]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->asStaffMember()->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('results.reply.coverage.reply_to.channel', 'whatsapp')
            ->assertJsonPath('results.reply.coverage.whatsapp', 3)->assertJsonPath('results.reply.coverage.writing_samples', 2);
        $input = json_decode(Http::recorded()->last()[0]['input'], true);
        $this->assertSame('Friday please.', $input['conversation']['reply_target']['body']);
        $this->assertSame(['Friday please.', 'Already approved the matte finish.'], array_column($input['conversation']['customer_writing_samples'], 'words'));
    }

    public function test_a_failed_amount_check_can_recover_a_useful_scope_reply_and_drop_only_the_unverified_sentence(): void
    {
        $lead = $this->lead(['notes' => "Customer wants a feasibility check before a quote.\nPassword: sample-test-private"]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $writes = 0;
        Http::fake(['api.openai.com/v1/responses' => function (Request $request) use (&$writes) {
            $writes++;
            $this->assertStringNotContainsString('sample-test-private', $request['input']);
            $input = json_decode($request['input'], true);
            if ($writes % 2 === 0) {
                $this->assertStringContainsString('could not be verified', $input['corrections'][0]);
            }
            $body = 'We can review the specified finish for your quote.';
            if ($input['staff_focus'] !== '' || ! isset($input['corrections'])) {
                $body .= ' Your total is USD 9837.';
            }

            return Http::response($this->providerOutput(['decision' => 'draft', 'subject' => 'Finish options',
                'body' => $body, 'review_notes' => [], 'email_language' => 'en', 'unsafe_statement' => '']));
        }]);
        $this->asManager()->postJson($path, ['mode' => 'proposal', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertJsonPath('results.proposal.body', 'We can review the specified finish for your quote.');
        $this->postJson($path, ['mode' => 'proposal', 'language' => 'en', 'focus' => 'Review the amount.'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertJsonPath('results.proposal.decision', 'draft')
            ->assertJsonPath('results.proposal.body', 'We can review the specified finish for your quote.')
            ->assertJsonPath('results.proposal.review_notes.0', trans('crm_email.check_price'));
        $this->assertSame(4, $writes);
        Mail::assertNothingSent();
    }

    public function test_a_custom_quote_can_be_pending_but_an_unsupported_promise_must_be_fixed(): void
    {
        $lead = $this->lead(['notes' => 'The buyer wants a fitted presentation box. Its minimum and price are pending.']);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $issue = 'One box is guaranteed.';
        $draft = fn ($body, $defect) => $this->providerOutput(['decision' => 'draft', 'subject' => 'Fitted box',
            'body' => $body, 'review_notes' => ['Obtain the box minimum and unit price.'], 'unsafe_statement' => $defect]);
        $unsafe = $draft('We can review the fitted box from your mockup. '.$issue, $issue);
        $safe = 'We can quote the fitted box from your mockup and show its minimum and unit price separately.';
        Http::fake(['api.openai.com/v1/responses' => Http::sequence()->push($unsafe)->push($draft($safe, ''))->push($unsafe)->push($unsafe)]);
        $run = fn () => $this->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->asManager();
        $run();
        $this->runLatest();
        $this->getJson($path)->assertJsonPath('results.reply.body', $safe)
            ->assertJsonPath('results.reply.review_notes.0', 'Obtain the box minimum and unit price.');
        Http::assertSent(fn (Request $request) => (json_decode($request['input'], true)['corrections'][0] ?? '') === $issue);
        $run();
        $this->runLatest();
        $this->getJson($path)->assertJsonPath('results.reply.decision', 'draft')
            ->assertJsonPath('results.reply.body', 'We can review the fitted box from your mockup.')
            ->assertJsonMissingPath('results.reply.reason_code');
        Mail::assertNothingSent();
    }

    public function test_a_failed_correction_logs_its_stage_and_returns_the_safe_part_of_the_first_draft(): void
    {
        $lead = $this->lead(['notes' => 'Review the finish before pricing.']);
        $diagnostics = [];
        Event::listen(MessageLogged::class, static function (MessageLogged $event) use (&$diagnostics) {
            if ($event->level === 'error' && $event->message === 'CRM assistant correction unavailable') {
                $diagnostics[] = $event->context;
            }
        });
        Http::fake(['api.openai.com/v1/responses' => Http::sequence()
            ->push($this->providerOutput(['subject' => 'Finish', 'body' => "We can quote from your artwork.\n\nYour price is USD 9837.", 'email_language' => 'en', 'review_notes' => []]))
            ->push(['status' => 'incomplete', 'incomplete_details' => ['reason' => 'private provider diagnostic'],
                'usage' => ['input_tokens' => 100, 'output_tokens' => 50]])]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->asManager()->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->assertSame([['organization_id' => $this->org->id, 'brand_id' => $this->brandId, 'stage' => 'correction',
            'reason' => 'provider_incomplete', 'http_status' => 200]], $diagnostics);
        $this->getJson($path)->assertJsonPath('run.status', 'ready')->assertJsonPath('run.error', null)
            ->assertJsonPath('results.reply.body', 'We can quote from your artwork.');
        Mail::assertNothingSent();
    }

    /** The final check of 2026-12-06: one answer in thirty did not come in time, and the whole draft was lost with it. */
    public function test_a_call_the_provider_did_not_answer_in_time_is_asked_once_more_on_the_queue_and_only_once(): void
    {
        $lead = $this->lead(['notes' => 'Review the finish before pricing.']);
        $said = [];
        Event::listen(MessageLogged::class, static function (MessageLogged $event) use (&$said) {
            if ($event->message === 'CRM assistant provider did not answer in time: asked once more') {
                $said[] = [$event->level, array_keys($event->context)];
            }
        });
        $calls = 0;
        $silentFor = 1;
        Http::fake(['api.openai.com/v1/responses' => function () use (&$calls, &$silentFor) {
            if (++$calls <= $silentFor) {
                throw new \Illuminate\Http\Client\ConnectionException('cURL error 28: Operation timed out after 90001 milliseconds');
            }

            return Http::response($this->providerOutput(['subject' => 'Finish', 'body' => 'We can quote from your artwork.', 'email_language' => 'en', 'review_notes' => []]));
        }]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->asManager()->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->assertSame(2, $calls);
        // Said as an error, so that a log level of `error` keeps it, and without a word of the provider's or the customer's.
        $this->assertSame([['error', ['organization_id', 'brand_id', 'model', 'effort', 'seconds']]], $said);
        $this->getJson($path)->assertJsonPath('run.status', 'ready')->assertJsonPath('run.error', null)
            ->assertJsonPath('results.reply.body', 'We can quote from your artwork.');

        // A second silence is the run's failure, as one silence was before: two calls, never a third.
        [$calls, $silentFor] = [0, 9];
        $this->postJson($path, ['mode' => 'follow_up', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->assertSame(2, $calls);
        $this->getJson($path)->assertOk()->assertJsonPath('run.error', 'ai_failed');

        // The full admin's proposal screen waits inside its own request, which has no time for a second call.
        [$calls, $silentFor] = [0, 1];
        $this->postJson($this->adminApi("inquiries/$lead/draft-proposal?brand_id=all"));
        $this->assertSame(1, $calls);
        Mail::assertNothingSent();
    }

    public function test_provider_usage_is_recorded_for_an_incomplete_paid_email_generation(): void
    {
        $lead = $this->lead();
        Http::fake(['api.openai.com/v1/responses' => Http::response(['status' => 'incomplete', 'service_tier' => 'fast', 'usage' => ['input_tokens' => 1000, 'output_tokens' => 1000]])]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->asStaffMember()->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('run.error', 'ai_failed')->assertJsonMissingPath('results.reply');
        $this->assertDatabaseHas('ai_usage_logs', ['model' => 'gpt-6.2-sol', 'feature' => 'crm_sales_assistant', 'cost_cents' => 3]);
        Mail::assertNothingSent();
    }

    public function test_crm_profile_reuses_the_current_brands_content_and_manual_values_take_precedence(): void
    {
        if (! Schema::hasTable('content_planner_profiles')) {
            (require database_path('migrations/2026_07_08_000000_create_content_planner_tables.php'))->up();
            (require database_path('migrations/2026_07_08_200000_upgrade_content_planner_tables.php'))->up();
            (require database_path('migrations/2026_10_15_100100_create_content_planner_snippets_table.php'))->up();
        }
        $this->org->forceFill(['entitled_products' => null])->save();
        $this->org->setWorkspace('content', true);
        $profile = ContentPlannerProfile::create(['brand_id' => $this->brandId, 'name' => 'Planner business', 'usp' => 'Planner USP']);
        $profile->audiences()->save(new ContentPlannerAudience(['brand_id' => $this->brandId, 'name' => 'Studio owners', 'country' => 'BE']));
        $profile->audiences()->save(new ContentPlannerAudience(['brand_id' => $this->brandId, 'name' => 'Assumed group', 'is_ai_assumed' => true]));
        $profile->brandVoices()->save(new ContentPlannerBrandVoice(['brand_id' => $this->brandId, 'name' => 'Voice', 'tone' => 'Plain-language']));
        $other = $this->brand();
        ContentPlannerProfile::create(['brand_id' => $other, 'name' => 'Separate brand', 'usp' => 'Other USP']);
        $path = $this->crmApi('sales-profile?brand_id=all');
        $this->asStaffMember()->getJson($path)->assertOk()->assertJsonPath('brand.id', $this->brandId)
            ->assertJsonPath('fields.usp', 'Planner USP')->assertJsonPath('fields.audiences', 'Studio owners')
            ->assertJsonPath('fields.markets', 'BE')->assertJsonPath('fields.voice', 'Plain-language');
        $data = ['profile_brand' => $this->brandId, 'revision' => 0, 'fields' => ['usp' => 'Reviewed CRM USP', 'offerings' => 'Brand workshop']];
        $this->putJson($path, $data)->assertForbidden();
        $this->asManager()->putJson($path, $data)->assertOk()->assertJsonPath('fields.usp', 'Reviewed CRM USP')
            ->assertJsonPath('inherited.usp', 'Planner USP')->assertJsonPath('fields.offerings', 'Brand workshop');
        $this->putJson($path, $data)->assertConflict()->assertJsonPath('error', 'sales_profile_changed');
        $this->putJson($path, ['profile_brand' => $this->brandId, 'revision' => 1, 'fields' => ['usp' => null]])
            ->assertOk()->assertJsonPath('fields.usp', 'Planner USP')->assertJsonPath('fields.offerings', 'Brand workshop');
        $this->assertSame('Planner USP', $profile->fresh()->usp);
        $this->getJson($this->crmApi('sales-profile?brand_id='.$other))->assertOk()->assertJsonPath('fields.usp', 'Other USP')
            ->assertJsonMissingPath('fields.offerings');
        $this->getJson($path.'&for_brand='.$other)->assertOk()->assertJsonPath('brand.id', $other);
    }

    public function test_access_and_budget_are_rechecked_before_a_queued_job_can_run(): void
    {
        $lead = $this->lead(['brand_id' => $this->brand()]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $other = Organization::create(['name' => 'Other tenant', 'slug' => 'other-lead-assistant-test']);
        $otherGuest = DB::table('guests')->insertGetId(['organization_id' => $other->id, 'full_name' => 'Other Contact']);
        $outside = DB::table('inquiries')->insertGetId([
            'organization_id' => $other->id, 'guest_id' => $otherGuest, 'source' => 'website', 'status' => 'New',
        ]);
        $this->asStaffMember()->getJson($this->crmApi("leads/$outside/assistant?brand_id=all"))->assertNotFound();
        $this->postJson($path, ['mode' => 'brief', 'language' => 'en'])->assertAccepted();
        $this->staffMember->brands()->attach($this->brandId);
        $this->runLatest();
        $this->asManager()->getJson($path)->assertOk()->assertJsonPath('run.error', 'assistant_access_changed');
        $this->asStaffMember()->getJson($path)->assertNotFound();
        $this->org->forceFill(['plan_features' => ['ai_monthly_cost_cents' => 1]])->save();
        DB::table('ai_usage_logs')->insert(['organization_id' => $this->org->id, 'model' => 'gpt-5-mini',
            'feature' => 'crm_sales_assistant', 'cost_cents' => 2, 'created_at' => now()]);
        Cache::forget('ai_usage:month:'.$this->org->id.':'.now()->format('Y-m'));
        $this->asManager()->postJson($path, ['mode' => 'brief', 'language' => 'en'])
            ->assertForbidden()->assertJsonPath('error', 'ai_budget_used_up');
        Queue::assertPushed(GenerateLeadAssistant::class, 1);
        Http::assertNothingSent();
    }

    public function test_a_manager_can_approve_a_batch_total_without_a_reference_or_expiry(): void
    {
        $id = $this->lead();
        $path = $this->crmApi("leads/$id/assistant/quote?brand_id=all");
        $payload = ['revision' => 0, 'quote' => ['quantity' => 3, 'total' => '100.00', 'currency' => 'EUR']];
        $this->asStaffMember()->putJson($path, $payload)->assertForbidden();
        $this->asManager()->putJson($path, ['revision' => 0, 'quote' => [...$payload['quote'], 'currency' => 'QZZ']])->assertUnprocessable();
        $this->putJson($path, ['revision' => 0, 'quote' => [...$payload['quote'], 'unit_price' => '2']])->assertUnprocessable();
        $response = $this->putJson($path, $payload)->assertOk()->assertJsonPath('quote.total', '100.00')->assertJsonMissingPath('quote.unit_price');
        $quote = \App\Services\Crm\LeadQuote::forDraft($response->json('quote'), '2050-01-01');
        $this->assertSame('valid', $quote['status']);
        $this->assertSame('EUR 100.00', \App\Services\Crm\LeadQuote::fillAmounts('{{quote.total}}', $quote));
        $this->assertNull(\App\Services\Crm\LeadQuote::fillAmounts('{{quote.charges}}', $quote));
        $this->assertNull(\App\Services\Crm\LeadQuote::fillAmounts('{{quote.unit_price}}', $quote));
        $context = ['project_evidence' => ['approved_quote' => $quote]];
        $this->assertTrue(EmailPriceCheck::supported('The total for 3 cards is EUR 100.', $context));
        $this->assertFalse(EmailPriceCheck::supported('The total for 5 cards is EUR 100.', $context));
        $this->assertFalse(EmailPriceCheck::supported('The price is EUR 100 per card.', $context));
        $this->putJson($path, $payload)->assertConflict();
        $this->putJson($path, ['revision' => $response->json('revision'), 'quote' => ['quantity' => 150, 'total' => '1140', 'currency' => 'EUR']])
            ->assertOk()->assertJsonPath('quote.unit_price', '7.6')->assertJsonMissingPath('quote.charges');
    }

    public function test_a_reviewed_quote_is_scoped_calculated_and_rechecked_before_reuse(): void
    {
        $lead = $this->lead(['notes' => 'Buyer requested a EUR 40 budget.']);
        $url = fn ($suffix = '') => $this->crmApi("leads/$lead/assistant$suffix?brand_id=all");
        $quote = ['reference' => 'Q-203', 'scope' => 'Three facade samples', 'currency' => 'EUR', 'quantity' => 3,
            'unit_price' => '19.95', 'charges' => '5', 'valid_until' => '2026-11-05', 'tax_basis' => 'excluded'];
        $this->asStaffMember()->putJson($url('/quote'), ['revision' => 0, 'quote' => $quote])->assertForbidden();
        $this->asManager()->putJson($url('/quote'), ['revision' => 0, 'quote' => []])->assertUnprocessable();
        $this->putJson($url('/quote'), ['revision' => 0, 'quote' => $quote])->assertOk()->assertJsonPath('quote.total', '64.85');
        $this->putJson($url('/quote'), ['revision' => 0, 'quote' => null])->assertConflict();
        DB::table('inquiry_attachments')->insert(['organization_id' => $this->org->id, 'inquiry_id' => $lead,
            'filename' => 'drawings.pdf', 'url' => '/private/signed-download?access=fixture', 'note' => 'Received, awaiting engineering review']);
        $draft = ['subject' => 'Facade samples', 'body' => 'The quoted total is €64.85 before tax.', 'review_notes' => []];
        Http::fake(['api.openai.com/v1/responses' => Http::sequence()
            ->push($this->providerOutput([...$draft, 'body' => 'The quoted total is {{quote.total}} before tax.']))->push($this->providerOutput([...$draft, 'body' => 'We can offer EUR 40.']))
            ->push($this->providerOutput($draft))]);
        $this->postJson($url(), ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $response = $this->getJson($url())->assertOk()->assertJsonPath('results.reply.decision', 'draft')->assertJsonPath('results.reply.coverage.project_files', 1);
        $response->assertJsonPath('results.reply.body', 'The quoted total is EUR 64.85 before tax.');
        $id = $response->json('results.reply.id');
        $review = ['mode' => 'reply', 'revision' => 1, 'source_id' => $id, 'subject' => 'Your facade samples', 'body' => 'The three samples come to EUR 64.85 before tax.'];
        $this->asStaffMember()->putJson($url('/review'), $review)->assertForbidden();
        $this->asManager()->putJson($url('/review'), $review)->assertOk()->assertJsonPath('reviews.reply.body', $review['body']);
        $this->putJson($url('/review'), $review)->assertConflict();
        $this->postJson($url(), ['mode' => 'proposal', 'language' => 'en', 'focus' => 'Offer EUR 40.'])->assertAccepted();
        $this->runLatest();
        $this->getJson($url())->assertOk()->assertJsonPath('results.proposal.decision', 'draft')
            ->assertJsonPath('results.proposal.body', trans('crm_email.confirm_details'))->assertJsonPath('results.proposal.review_notes.0', trans('crm_email.check_agreement'));
        $input = json_decode(Http::recorded()[1][0]['input'], true);
        $evidence = $input['project_evidence'];
        $this->assertSame('64.85', $evidence['approved_quote']['total']);
        $this->assertSame('drawings.pdf', $evidence['lead_files_metadata_only'][0]['filename']);
        $this->assertSame([], $evidence['attachments_in_outgoing_email']);
        // Wording a manager approved is an example of style, handed over with the company's other writing rules.
        $this->assertSame($review['body'], $input['writing_style']['reviewed_examples'][0]['reviewed_wording']);
        $this->assertArrayNotHasKey('approved_writing_examples_this_lead', $evidence);
        $this->assertStringNotContainsString('signed-download', json_encode($evidence));
        $this->travel(2)->days();
        $this->getJson($url())->assertOk()->assertJsonPath('results.reply.reason_code', 'quote_changed')
            ->assertJsonPath('results.reply.body', '')->assertJsonMissingPath('reviews.reply');
        $this->postJson($this->adminApi("inquiries/$lead/draft-proposal?brand_id=all"))->assertOk()
            ->assertJsonPath('decision', 'draft')->assertJsonPath('body', trans('crm_email.confirm_details'));
        $expired = json_decode(Http::recorded()[2][0]['input'], true)['project_evidence']['approved_quote'];
        $this->assertSame('expired', $expired['status']);
        $this->assertArrayNotHasKey('total', $expired);
        Mail::assertNothingSent();
    }

    public function test_early_reply_and_follow_up_can_be_prepared_and_revised_without_sending_or_changing_the_clock(): void
    {
        $seen = [];
        Http::fake(['api.openai.com/v1/responses' => function (Request $request) use (&$seen) {
            $choices = $request['text']['format']['schema']['properties']['decision']['enum'];
            $seen[] = [$choices, $request['instructions'], json_decode($request['input'], true)];
            $answer = in_array('wait', $choices, true)
                ? ['decision' => 'wait', 'reason' => 'We sent a reminder yesterday.', 'subject' => '', 'body' => '']
                : ['decision' => 'draft', 'subject' => 'Artwork proof', 'body' => 'Would a PDF proof be useful?', 'review_notes' => []];
            return Http::response($this->providerOutput($answer));
        }]);
        $lead = $this->lead(['notes' => 'Please send the artwork proof.']);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->asStaffMember();
        foreach (['reply', 'follow_up'] as $mode) {
            $base = ['mode' => $mode, 'language' => 'en'];
            $this->postJson($path, $base)->assertAccepted();
            $this->runLatest();
            $initial = $this->getJson($path)->assertJsonPath("results.$mode.can_prepare", true)
                ->assertJsonPath("results.$mode.body", '')->json();
            $source = ['revision' => $initial['revision'], 'source_id' => $initial['results'][$mode]['id']];
            $this->postJson($path, $base + ['prepare_draft' => [...$source, 'source_id' => (string) Str::uuid()]])->assertConflict();
            $this->postJson($path, $base + ['prepare_draft' => $source, 'focus' => 'Ask about the proof.'])->assertAccepted();
            $this->runLatest();
            $draft = $this->getJson($path)->assertJsonPath("results.$mode.decision", 'draft')
                ->assertJsonPath("results.$mode.timing_advice", 'We sent a reminder yesterday.')
                ->assertJsonPath("results.$mode.body", 'Would a PDF proof be useful?')
                ->assertJsonMissingPath("results.$mode.can_prepare")->json();
            [$choices, $instructions, $context] = end($seen);
            $this->assertSame(['draft', 'stop'], $choices);
            $this->assertStringContainsString('editable draft for later review', $instructions);
            $this->assertSame('Ask about the proof.', $context['staff_focus']);
            $this->assertSame($seen[count($seen) - 2][2]['conversation']['state'], $context['conversation']['state']);
            $this->postJson($path, $base + ['prepare_draft' => $source])->assertConflict();
            $this->postJson($path, $base + ['focus' => 'Make this shorter.', 'revise' => [
                'source_id' => $draft['results'][$mode]['id'], 'revision' => $draft['revision'],
                'subject' => 'A proof', 'body' => 'Edited email.',
            ]])->assertAccepted();
            $this->runLatest();
            $this->assertSame(['draft', 'stop'], end($seen)[0]);
            $this->getJson($path)->assertJsonPath("results.$mode.timing_advice", 'We sent a reminder yesterday.');
        }
        Http::assertSentCount(6);
        Mail::assertNothingSent();
        Mail::assertNothingQueued();
    }

    public function test_preparing_a_wait_cannot_override_a_stop_or_a_restriction_added_before_the_job_runs(): void
    {
        $lead = $this->lead();
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $base = ['mode' => 'reply', 'language' => 'en'];
        Http::fake(['api.openai.com/v1/responses' => Http::response($this->providerOutput([
            'decision' => 'wait', 'reason' => 'Recent email.', 'subject' => '', 'body' => '', 'review_notes' => [],
        ]))]);
        $this->asManager()->postJson($path, $base)->assertAccepted();
        $this->runLatest();
        $first = $this->getJson($path)->json();
        $request = $base + ['prepare_draft' => ['revision' => $first['revision'], 'source_id' => $first['results']['reply']['id']]];
        $this->postJson($path, $request + ['source_message' => 'Replacement'])->assertUnprocessable();
        $this->postJson($path, $request)->assertAccepted();
        DB::table('inquiries')->where('id', $lead)->update(['status' => 'Lost']);
        $this->runLatest();
        $stop = $this->getJson($path)->assertJsonPath('results.reply.decision', 'stop')
            ->assertJsonPath('results.reply.reason_code', 'declined')->assertJsonMissingPath('results.reply.can_prepare')->json();
        $this->postJson($path, $base + ['prepare_draft' => ['revision' => $stop['revision'], 'source_id' => $stop['results']['reply']['id']]])->assertConflict();
        Http::assertSentCount(1);
        Mail::assertNothingSent();
    }

    public function test_follow_up_holds_and_suppression_never_offer_an_email_to_send(): void
    {
        $lead = $this->lead();
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->activity($lead, $this->brandId, 'Please wait until our board meets next month.');
        Http::fake(['api.openai.com/v1/responses' => Http::response($this->providerOutput([
            'decision' => 'wait', 'reason' => 'Their board meets next month.', 'next_step' => 'Revisit after the board meeting.',
            'subject' => 'Discard this', 'body' => 'Checking in early', 'review_notes' => [],
        ]))]);
        $this->asStaffMember()->postJson($path, ['mode' => 'follow_up', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('results.follow_up.decision', 'wait')->assertJsonPath('results.follow_up.subject', '')
            ->assertJsonPath('results.follow_up.body', '')->assertJsonPath('results.follow_up.reason', 'Their board meets next month.');
        DB::table('inquiries')->where('id', $lead)->update(['status' => 'Lost']);
        $this->postJson($path, ['mode' => 'follow_up', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('results.follow_up.reason_code', 'declined');
        $contact = DB::table('inquiries')->where('id', $lead)->value('guest_id');
        $email = DB::table('guests')->where('id', $contact)->value('email');
        \App\Models\EmailSuppression::create(['email' => $email, 'organization_id' => $this->org->id, 'reason' => 'unsubscribe', 'source' => 'test']);
        $this->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('results.reply.reason_code', 'suppressed')->assertJsonPath('results.reply.body', '');
        Http::assertSentCount(1);
        Mail::assertNothingSent();
    }

    public function test_multi_project_mail_is_filtered_before_reading_message_bodies(): void
    {
        $brand = $this->brand(23);
        $lead = $this->lead(['brand_id' => $brand]);
        $guest = DB::table('inquiries')->where('id', $lead)->value('guest_id');
        $email = DB::table('guests')->where('id', $guest)->value('email');
        $other = $this->lead(['guest_id' => $guest, 'brand_id' => $brand]);
        foreach ([[$lead, 'Studio fit-out'], [$other, 'Reception'], [$lead, 'Proposal'], [$other, 'Proposal']] as [$id, $name]) {
            DB::table('activities')->insert(['organization_id' => $this->org->id, 'inquiry_id' => $id, 'brand_id' => $brand,
                'type' => 'email', 'direction' => 'outbound', 'subject' => $name, 'occurred_at' => now()]);
        }
        $ids = [(string) Str::uuid(), (string) Str::uuid(), (string) Str::uuid()];
        $headers = [];
        foreach (['Re: Reception', 'Re: Proposal', 'AW: Studio fit-out'] as $i => $subject) {
            $headers[] = ['id' => $ids[$i], 'participants' => ['from' => [$email]], 'subject' => $subject, 'sent_at' => now()->subHours($i)->toISOString()];
        }
        config(['crm_mail.token' => str_repeat('x', 40)]);
        Http::fake([
            'contacts.hexa-tech.uk/api/integrations/crm-mail/*' => function (Request $req) use ($headers, $ids) {
                if ($req['action'] === 'list') {
                    return Http::response(['connected' => true, 'total' => 3, 'messages' => $headers]);
                }
                $this->assertSame($ids[2], $req['message_id']);

                return Http::response(['body' => 'Could we review the studio drawings?']);
            },
            'api.openai.com/v1/responses' => Http::response($this->providerOutput(['subject' => 'Studio', 'body' => 'Which day suits you?', 'review_notes' => []])),
        ]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->asStaffMember()->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('results.reply.coverage.emails', 1)
            ->assertJsonPath('results.reply.coverage.reply_to.subject', 'AW: Studio fit-out')->assertJsonPath('results.reply.coverage.project_history_limited', true);
    }

    /**
     * The final check of 2026-12-07: an enquiry by email became an order through the builder, which made a second
     * record for the same customer. The team answers from its mailbox, so neither record had an email logged, and
     * "only the subjects this record logged" handed both assistants an empty mailbox of twenty messages.
     */
    public function test_a_customers_second_record_does_not_empty_the_mailbox_their_assistants_read(): void
    {
        $brand = $this->brand(23);
        $enquiry = $this->lead(['brand_id' => $brand, 'source' => 'Email']);
        $guest = DB::table('inquiries')->where('id', $enquiry)->value('guest_id');
        $email = DB::table('guests')->where('id', $guest)->value('email');
        $order = $this->lead(['guest_id' => $guest, 'brand_id' => $brand, 'source' => 'fds_card_builder', 'notes' => 'Builder order FDS2-000001, paid.']);
        $ids = [(string) Str::uuid(), (string) Str::uuid(), (string) Str::uuid()];
        $headers = [
            ['id' => $ids[0], 'delivery_state' => 'sent', 'participants' => ['from' => ['desk@example.test'], 'to' => [$email]], 'subject' => 'Payment received — FDS2-000001', 'sent_at' => now()->subHours(2)->toISOString()],
            ['id' => $ids[1], 'delivery_state' => 'sent', 'participants' => ['from' => ['desk@example.test'], 'to' => [$email]], 'subject' => 'Re: Metal cards', 'sent_at' => now()->subDay()->toISOString()],
            ['id' => $ids[2], 'participants' => ['from' => [$email]], 'subject' => 'Re: Metal cards', 'sent_at' => now()->subDays(2)->toISOString()],
        ];
        $bodies = [$ids[0] => 'We have received your payment for order FDS2-000001.', $ids[1] => 'Yes, pay the saved order and we start production.',
            $ids[2] => 'The design is confirmed. Do I pay the saved order?'];
        $handed = [];
        config(['crm_mail.token' => str_repeat('x', 40)]);
        Http::fake([
            'contacts.hexa-tech.uk/api/integrations/crm-mail/*' => fn (Request $req) => $req['action'] === 'list'
                ? Http::response(['connected' => true, 'total' => 3, 'messages' => $headers]) : Http::response(['body' => $bodies[$req['message_id']]]),
            'api.openai.com/v1/responses' => function (Request $request) use (&$handed) {
                $handed[] = json_decode($request['input'], true)['conversation'];

                return Http::response($this->providerOutput(['decision' => 'wait', 'reason' => 'They have paid and we answered.', 'subject' => '', 'body' => '', 'review_notes' => []]));
            },
        ]);
        $this->asStaffMember();
        foreach ([$enquiry, $order] as $index => $lead) {
            $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
            $this->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
            $this->runLatest();
            $this->getJson($path)->assertOk()->assertJsonPath('results.reply.coverage.emails', 3)
                ->assertJsonPath('results.reply.coverage.email_state', 'captured')->assertJsonPath('results.reply.coverage.project_history_limited', true);
            // The writer reads the whole conversation on either record, the payment included, and that it was answered.
            $said = implode("\n", array_column($handed[$index]['timeline'], 'body'));
            $this->assertStringContainsString('Do I pay the saved order?', $said);
            $this->assertStringContainsString('We have received your payment', $said);
            $this->assertSame('already_answered', $handed[$index]['state']['reply_is']);
        }

        // A thread one record has on file is that record's: the other's assistant is not shown it, and keeps the rest.
        DB::table('activities')->insert(['organization_id' => $this->org->id, 'inquiry_id' => $enquiry, 'brand_id' => $brand,
            'type' => 'email', 'direction' => 'outbound', 'subject' => 'Metal cards', 'occurred_at' => now()->subDay()]);
        foreach ([[$enquiry, 3], [$order, 1]] as [$lead, $emails]) {
            $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
            $this->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
            $this->runLatest();
            $this->getJson($path)->assertOk()->assertJsonPath('results.reply.coverage.emails', $emails);
        }
        $this->assertSame(['We have received your payment for order FDS2-000001.'],
            array_values(array_filter(array_column(end($handed)['timeline'], 'body'), fn ($body) => in_array($body, $bodies, true))));
        // What counts keeps the stricter reading: a thread is one record's or nobody's (reply badges, team threads, values).
        $subjects = \App\Services\Crm\LeadProjectSubjects::forGuests((int) $this->org->id, [$guest])[$guest];
        $this->assertCount(2, $subjects);
        $this->assertSame(['metal cards' => true], $subjects[$enquiry]);
        $this->assertSame([], $subjects[$order]);
        $this->assertNull(\App\Services\Crm\LeadProjectSubjects::heldBackFrom((int) $this->org->id, DB::table('inquiries')->where('id', $this->lead())->value('guest_id'), 0));
    }

    /**
     * The final check's second holdout (2026-12-07). The team answered a first enquiry with a new email of its own
     * and the conversation went on there; the enquiry waits for a reply in its own thread for good, so three weeks
     * later it was handed to the writer as the message to answer, marked as waiting, and what we had quoted in the
     * real conversation was "another thread".
     */
    public function test_an_enquiry_answered_by_a_new_email_of_ours_is_not_the_message_to_answer_once_they_wrote_back_in_it(): void
    {
        $brand = $this->brand(23);
        $lead = $this->lead(['brand_id' => $brand, 'source' => 'Email']);
        $guest = DB::table('inquiries')->where('id', $lead)->value('guest_id');
        $email = DB::table('guests')->where('id', $guest)->value('email');
        $ids = array_map(fn () => (string) Str::uuid(), range(0, 3));
        $at = fn (int $days) => now()->subDays($days)->toISOString();
        $headers = [
            ['id' => $ids[0], 'delivery_state' => 'sent', 'participants' => ['from' => ['desk@example.test'], 'to' => [$email]], 'subject' => 'RE: Atb.: metal cards', 'sent_at' => $at(1)],
            // They wrote back in our email, from a mail program that heads a reply "Atb.:".
            ['id' => $ids[1], 'participants' => ['from' => [$email]], 'subject' => 'Atb.: metal cards', 'sent_at' => $at(2)],
            ['id' => $ids[2], 'delivery_state' => 'sent', 'participants' => ['from' => ['desk@example.test'], 'to' => [$email]], 'subject' => 'metal cards', 'sent_at' => $at(10)],
            ['id' => $ids[3], 'participants' => ['from' => [$email]], 'subject' => 'Bespoke metal business cards', 'sent_at' => $at(12)],
        ];
        $bodies = [$ids[0] => 'The proof follows on Monday.', $ids[1] => 'Black, please, with the logo engraved.',
            $ids[2] => 'Thank you for your enquiry. 100 cards are EUR 292.', $ids[3] => 'What would 100 bespoke metal cards cost?'];
        // The sync marks the last message of each thread as the bridge keys them: the enquiry still waits in its own.
        $head = fn (int $i, string $key, string $direction) => ['subject_key' => hash('sha256', $key), 'message_id' => $ids[$i], 'direction' => $direction, 'at' => $headers[$i]['sent_at']];
        DB::table('crm_correspondence_syncs')->insert(['organization_id' => $this->org->id, 'brand_id' => $brand, 'guest_id' => $guest, 'due_at' => now()->addHour(),
            'email' => json_encode(['identity' => hash('sha256', strtolower($email)), 'threads' => [$head(0, 'atb.: metal cards', 'outbound'),
                $head(2, 'metal cards', 'outbound'), $head(3, 'bespoke metal business cards', 'inbound')]])]);
        $handed = [];
        config(['crm_mail.token' => str_repeat('x', 40)]);
        Http::fake([
            'contacts.hexa-tech.uk/api/integrations/crm-mail/*' => fn (Request $req) => $req['action'] === 'list'
                ? Http::response(['connected' => true, 'total' => 4, 'messages' => $headers]) : Http::response(['body' => $bodies[$req['message_id']]]),
            'api.openai.com/v1/responses' => function (Request $request) use (&$handed) {
                $handed[] = json_decode($request['input'], true)['conversation'];

                return Http::response($this->providerOutput(['decision' => 'wait', 'reason' => 'We answered on the proof.', 'subject' => '', 'body' => '', 'review_notes' => []]));
            },
        ]);
        $this->asStaffMember();
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('results.reply.coverage.emails', 4)
            ->assertJsonPath('results.reply.coverage.reply_to.subject', 'Atb.: metal cards');

        // Their latest is the message to answer and has our answer; the enquiry is a part of the conversation.
        $this->assertSame(['Atb.: metal cards', 'Black, please, with the logo engraved.'], [$handed[0]['reply_target']['subject'], $handed[0]['reply_target']['body']]);
        $this->assertSame(['already_answered', 'customer'], [$handed[0]['state']['reply_is'], $handed[0]['state']['next_message_owed_by']]);
        $enquiry = collect($handed[0]['timeline'])->firstWhere('body', 'What would 100 bespoke metal cards cost?');
        $this->assertSame('customer', $enquiry['from']);
        $this->assertArrayNotHasKey('awaiting_our_reply', $enquiry);

        // The mailbox reading itself: the choice is carried on the row, the sync's mark on the enquiry is not handed on,
        // and our own email that began the exchange belongs to the thread being answered.
        $rows = collect(app(\App\Services\Integrations\CrmMail::class)->assistantHistory(\App\Models\Guest::withoutGlobalScopes()->findOrFail($guest),
            app(\App\Services\Crm\MailConnections::class)->active((int) $this->org->id, $brand))['messages'])->keyBy('subject');
        $this->assertSame(['Atb.: metal cards'], $rows->where('to_answer', true)->keys()->all());
        $this->assertSame(['RE: Atb.: metal cards' => 'awaiting_customer', 'metal cards' => 'awaiting_customer'], $rows->pluck('reply_status', 'subject')->filter()->all());
        $this->assertSame(['RE: Atb.: metal cards' => true, 'Atb.: metal cards' => true, 'metal cards' => true, 'Bespoke metal business cards' => false],
            $rows->pluck('same_thread', 'subject')->all());
    }

    /** The final check's third holdout: their mail program's notice was the message to answer, and they "waited" for us. */
    #[\PHPUnit\Framework\Attributes\DataProvider('automaticMail')]
    public function test_an_automatic_notice_is_not_the_customers_message_and_leaves_the_dates_alone(string $noticeSubject, string $noticeBody): void
    {
        $brand = $this->brand(23);
        $lead = $this->lead(['brand_id' => $brand, 'source' => 'Email']);
        $guest = DB::table('inquiries')->where('id', $lead)->value('guest_id');
        $email = DB::table('guests')->where('id', $guest)->value('email');
        $ids = array_map(fn () => (string) Str::uuid(), range(0, 2));
        $quoted = now()->subDays(5);
        $headers = [
            // Their mail program answered our quotation a minute after it arrived; nobody has written since.
            ['id' => $ids[0], 'participants' => ['from' => [$email], 'to' => ['desk@example.test']], 'subject' => $noticeSubject,
                'sent_at' => $quoted->copy()->addMinute()->toISOString()],
            ['id' => $ids[1], 'delivery_state' => 'sent', 'participants' => ['from' => ['desk@example.test'], 'to' => [$email]], 'subject' => 'Re: metal cards', 'sent_at' => $quoted->toISOString()],
            ['id' => $ids[2], 'participants' => ['from' => [$email]], 'subject' => 'metal cards', 'sent_at' => $quoted->copy()->subDay()->toISOString()],
        ];
        $bodies = [$ids[0] => $noticeBody, $ids[1] => '100 cards are EUR 292.', $ids[2] => 'What would 100 metal cards cost?'];
        // The sync has the notice as a thread of its own whose last word is theirs, and as the newest message of all.
        $head = fn (int $i, string $key, string $direction) => ['subject_key' => hash('sha256', $key), 'message_id' => $ids[$i], 'direction' => $direction, 'at' => $headers[$i]['sent_at']];
        DB::table('crm_correspondence_syncs')->insert(['organization_id' => $this->org->id, 'brand_id' => $brand, 'guest_id' => $guest, 'due_at' => now()->addHour(),
            'email' => json_encode(['identity' => hash('sha256', strtolower($email)), 'threads' => [$head(0, mb_strtolower($noticeSubject), 'inbound'),
                $head(1, 'metal cards', 'outbound')]])]);
        $handed = [];
        config(['crm_mail.token' => str_repeat('x', 40)]);
        Http::fake([
            'contacts.hexa-tech.uk/api/integrations/crm-mail/*' => fn (Request $req) => $req['action'] === 'list'
                ? Http::response(['connected' => true, 'total' => 3, 'messages' => $headers]) : Http::response(['body' => $bodies[$req['message_id']]]),
            'api.openai.com/v1/responses' => function (Request $request) use (&$handed) {
                $handed[] = json_decode($request['input'], true)['conversation'];

                return Http::response($this->providerOutput(['decision' => 'wait', 'reason' => 'They are away until 8 January.', 'subject' => '', 'body' => '', 'review_notes' => []]));
            },
        ]);
        $this->asStaffMember();
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->postJson($path, ['mode' => 'follow_up', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('results.follow_up.coverage.emails', 3);

        // Their own message is the one the conversation turns on, we answered it, and a follow-up is due.
        $state = $handed[0]['state'];
        $this->assertSame(['customer', ['number' => 1, 'due' => true]], [$state['next_message_owed_by'], $state['follow_up']]);
        $this->assertArrayNotHasKey('customer_waiting_days', $state);
        $notice = collect($handed[0]['timeline'])->firstWhere('body', $noticeBody);
        $this->assertSame(['unknown', true], [$notice['from'], $notice['automatic_reply']]);
        $this->assertArrayNotHasKey('awaiting_our_reply', $notice);

        // The mailbox reading itself: the notice is nobody's and carries no mark of the sync's; their enquiry is the
        // message to answer, with our answer in its thread.
        $rows = collect(app(\App\Services\Integrations\CrmMail::class)->assistantHistory(\App\Models\Guest::withoutGlobalScopes()->findOrFail($guest),
            app(\App\Services\Crm\MailConnections::class)->active((int) $this->org->id, $brand))['messages'])->keyBy('subject');
        $this->assertSame([$noticeSubject => 'other', 'Re: metal cards' => 'to_customer', 'metal cards' => 'from_customer'], $rows->pluck('direction', 'subject')->all());
        $this->assertSame([$noticeSubject], $rows->where('automatic', true)->keys()->all());
        $this->assertSame(['metal cards'], $rows->where('to_answer', true)->keys()->all());
        $this->assertSame(['Re: metal cards' => 'awaiting_customer'], $rows->pluck('reply_status', 'subject')->filter()->all());

        // Asked for a reply instead: the message to answer is theirs, and it has our answer.
        $this->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('results.reply.coverage.reply_to.subject', 'metal cards');
        $this->assertSame(['metal cards', 'already_answered'], [$handed[1]['reply_target']['subject'], $handed[1]['state']['reply_is']]);
    }

    public static function automaticMail(): array
    {
        return [
            'out of office' => ['Automatic reply: Re: metal cards', 'I am out of the office until 8 January.'],
            'plain-subject receipt' => ['Your enquiry reached our desk', "We have received your message and will reply shortly.\n\nThis is an automated acknowledgement."],
        ];
    }

    /** The final check's round six: a reply nobody answered twenty months ago was the message to answer beside a new order. */
    public function test_a_message_from_an_exchange_the_customer_left_behind_is_not_the_message_to_answer(): void
    {
        $brand = $this->brand(23);
        $lead = $this->lead(['brand_id' => $brand, 'source' => 'Email']);
        $guest = DB::table('inquiries')->where('id', $lead)->value('guest_id');
        $email = DB::table('guests')->where('id', $guest)->value('email');
        $ids = array_map(fn () => (string) Str::uuid(), range(0, 4));
        $ordered = now()->subDays(3);
        $message = fn (int $i, bool $theirs, string $subject, $at) => ['id' => $ids[$i], 'subject' => $subject, 'sent_at' => $at->toISOString(),
            'delivery_state' => $theirs ? 'received' : 'sent', 'participants' => $theirs ? ['from' => [$email], 'to' => ['desk@example.test']] : ['from' => ['desk@example.test'], 'to' => [$email]]];
        $headers = [
            // A new order, which they began and we answered message for message.
            $message(0, false, 'Re: Invoice 30817', $ordered->copy()->addHours(3)),
            $message(1, true, 'Re: Invoice 30817', $ordered->copy()->addHours(2)),
            $message(2, false, 'Re: Invoice 30817', $ordered->copy()->addHour()),
            $message(3, true, 'Invoice 30817', $ordered),
            // Twenty months before it: their reply to an offer of ours, which nobody answered.
            $message(4, true, 'Re: Luxury metal cards', $ordered->copy()->subDays(600)),
        ];
        $bodies = [$ids[0] => 'The cards leave us on Thursday.', $ids[1] => 'Thank you. When will they be sent?', $ids[2] => 'Payment received, thank you.',
            $ids[3] => 'Please find our payment for invoice 30817.', $ids[4] => 'Could you tell me your event dates and budget?'];
        // The sync has the old thread waiting for our reply to this day.
        $head = fn (int $i, string $key, string $direction) => ['subject_key' => hash('sha256', $key), 'message_id' => $ids[$i], 'direction' => $direction, 'at' => $headers[$i]['sent_at']];
        DB::table('crm_correspondence_syncs')->insert(['organization_id' => $this->org->id, 'brand_id' => $brand, 'guest_id' => $guest, 'due_at' => now()->addHour(),
            'email' => json_encode(['identity' => hash('sha256', strtolower($email)), 'threads' => [$head(0, 'invoice 30817', 'outbound'),
                $head(4, 'luxury metal cards', 'inbound')]])]);
        $handed = [];
        $listed = $headers;
        config(['crm_mail.token' => str_repeat('x', 40)]);
        Http::fake([
            'contacts.hexa-tech.uk/api/integrations/crm-mail/*' => function (Request $req) use (&$listed, $bodies) {
                return $req['action'] === 'list' ? Http::response(['connected' => true, 'total' => count($listed), 'messages' => $listed])
                    : Http::response(['body' => $bodies[$req['message_id']]]);
            },
            'api.openai.com/v1/responses' => function (Request $request) use (&$handed) {
                $handed[] = json_decode($request['input'], true)['conversation'];

                return Http::response($this->providerOutput(['decision' => 'wait', 'reason' => 'We answered on the same day.', 'subject' => '', 'body' => '', 'review_notes' => []]));
            },
        ]);
        $this->asStaffMember();
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();

        // The message to answer is their newest of the new order, and it has our answer: nothing is owed.
        $this->getJson($path)->assertOk()->assertJsonPath('results.reply.coverage.emails', 5)
            ->assertJsonPath('results.reply.coverage.reply_to.subject', 'Re: Invoice 30817');
        $this->assertSame(['Thank you. When will they be sent?', 'already_answered', 'customer'],
            [$handed[0]['reply_target']['body'], $handed[0]['state']['reply_is'], $handed[0]['state']['next_message_owed_by']]);
        $this->assertArrayNotHasKey('customer_waiting_days', $handed[0]['state']);

        // The mailbox reading itself. The old message is still theirs and still unanswered, as the sync has it: it is
        // read, and the writer sees it; it is only not the one to answer.
        $rows = collect(app(\App\Services\Integrations\CrmMail::class)->assistantHistory(\App\Models\Guest::withoutGlobalScopes()->findOrFail($guest),
            app(\App\Services\Crm\MailConnections::class)->active((int) $this->org->id, $brand))['messages'])->keyBy('body');
        $this->assertSame([$bodies[$ids[1]]], $rows->where('to_answer', true)->keys()->all());
        $this->assertSame(['from_customer', 'needs_reply'], [$rows[$bodies[$ids[4]]]['direction'], $rows[$bodies[$ids[4]]]['reply_status']]);
        $old = collect($handed[0]['timeline'])->firstWhere('body', 'Could you tell me your event dates and budget?');
        $this->assertSame(['customer', true], [$old['from'], $old['awaiting_our_reply']]);

        // Had they written nothing since, the old message would be the one, whatever its age.
        $listed = [$headers[4]];
        $alone = app(\App\Services\Integrations\CrmMail::class)->assistantHistory(\App\Models\Guest::withoutGlobalScopes()->findOrFail($guest),
            app(\App\Services\Crm\MailConnections::class)->active((int) $this->org->id, $brand));
        $this->assertSame(['Re: Luxury metal cards', [true]], [$alone['reply_to'], array_column($alone['messages'], 'to_answer')]);
    }

    public function test_linked_reservations_obey_booking_entitlement_and_the_opportunity_contact(): void
    {
        $id = $this->lead();
        $lead = \App\Models\Inquiry::findOrFail($id);
        $brand = \App\Models\Brand::findOrFail($this->brandId);
        DB::table('reservations')->insert($this->reservationRequired(['organization_id' => $this->org->id,
            'inquiry_id' => $id, 'guest_id' => $lead->guest_id, 'brand_id' => $this->brandId, 'room_type' => 'Studio room']));
        $this->assertSame([], \App\Services\Crm\LeadEmailEvidence::collect($lead, $brand, $this->org)['linked_reservations']);
        $this->org->forceFill(['entitled_products' => null])->save();
        $rows = \App\Services\Crm\LeadEmailEvidence::collect($lead, $brand, $this->org)['linked_reservations'];
        $this->assertSame(['Studio room'], array_column($rows, 'room_type'));
        $this->assertArrayNotHasKey('confirmation_no', $rows[0]);
    }

    public function test_amount_checks_distinguish_currency_tax_and_reviewed_facts_from_a_budget(): void
    {
        $context = ['lead' => ['currency' => 'EUR', 'notes' => 'The buyer requested EUR 520. Approved current fee is EUR 1250.50.'],
            'brand_knowledge' => ['answers' => [], 'documents' => []], 'project_evidence' => []];
        $this->assertTrue(\App\Services\Crm\EmailPriceCheck::supported('The fee is 1 250,50 €.', $context));
        $this->assertFalse(\App\Services\Crm\EmailPriceCheck::supported('We can do this for EUR 520.', $context));
        $this->assertFalse(\App\Services\Crm\EmailPriceCheck::supported('We can do this for USD 1250.50.', $context));
        $quote = ['status' => 'valid', 'currency' => 'EUR', 'charges' => '5', 'subtotal' => '59.85',
            'unit_price' => '19.95', 'total' => '64.85', 'tax_basis' => 'excluded'];
        $context['project_evidence']['approved_quote'] = $quote;
        $this->assertTrue(\App\Services\Crm\EmailPriceCheck::supported('{{quote.total}} before tax.', $context));
        $this->assertFalse(\App\Services\Crm\EmailPriceCheck::supported('{{quote.total}} including VAT.', $context));
        $localized = \App\Services\Crm\LeadQuote::fillAmounts('{{quote.total}}', $quote, 'fr-FR');
        $this->assertMatchesRegularExpression('/64,85\s*€/u', $localized);
        $this->assertNull(\App\Services\Crm\LeadQuote::fillAmounts('We offer {{quote.discount}}.', $quote));
        $this->assertNull(\App\Services\Crm\LeadQuote::fillAmounts('Total {{quote.total}}.', [...$quote, 'status' => 'expired']));
    }

    public function test_brand_knowledge_prioritises_exact_models_and_matches_commercial_topics_across_languages(): void
    {
        $brand = \App\Models\Brand::findOrFail($this->brandId);
        $rows = [
            ['XR-10 limits', 'Outdoor unit only', 10],
            ['XR-1 limits', 'Dry indoor spaces only', 1],
            ['Shipping', 'Allow three days in transit after dispatch.', 1],
            ['Cleaning', 'Use a clean cloth.', 10],
        ];
        foreach ($rows as [$question, $answer, $priority]) {
            DB::table('knowledge_items')->insert(['organization_id' => $this->org->id, 'brand_id' => $brand->id,
                'question' => $question, 'answer' => $answer, 'priority' => $priority, 'is_active' => true]);
        }
        $service = app(\App\Services\KnowledgeService::class);
        $this->assertSame(['XR-1 limits'], array_column($service->forSales('XR-1', $brand)['answers'], 'question'));
        $this->assertSame(['Shipping'], array_column($service->forSales('Livraison ?', $brand)['answers'], 'question'));
    }

    public function test_a_new_message_marks_the_saved_draft_stale_without_generating_another(): void
    {
        $this->travelTo(now()->startOfMinute());
        $lead = $this->lead(['notes' => 'Please send the design.']);
        $this->activity($lead, $this->brandId, 'Please send the design.');
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        Http::fake(['api.openai.com/v1/responses' => Http::response($this->providerOutput(['subject' => 'Your design', 'body' => 'We can prepare the design.', 'review_notes' => []]))]);
        $this->asStaffMember()->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertJsonPath('results.reply.new_correspondence', false);
        $this->travel(2)->minutes();
        $this->activity($lead, $this->brandId, 'Use the new design instead.');
        $this->getJson($path)->assertJsonPath('results.reply.new_correspondence', true)->assertJsonPath('results.reply.body', 'We can prepare the design.');
        $state = \App\Models\CrmLeadAssistant::findOrFail($lead);
        $state->update(['results' => ['reply' => [...$state->results['reply'], 'decision' => 'wait', 'body' => '']]]);
        $this->getJson($path)->assertJsonPath('results.reply.decision', 'internal_action')->assertJsonPath('results.reply.reason_code', 'conversation_changed');
        Http::assertSentCount(1);
        Mail::assertNothingSent();
    }

    public function test_only_manager_guidance_authorises_opportunity_prices_and_revisions_cannot_invent_them(): void
    {
        $lead = $this->lead();
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $focus = 'Offer EUR 187.50 for this batch. The buyer’s budget is EUR 95.';
        $body = 'This batch is EUR 187.50. We can send an artwork proof.';
        $captured = [];
        Http::fake(['api.openai.com/v1/responses' => function (Request $request) use (&$captured, $body) {
            $captured[] = json_decode($request['input'], true);
            return Http::response($this->providerOutput(['subject' => 'Your batch', 'body' => $body, 'review_notes' => [], 'email_language' => 'en']));
        }]);
        $base = ['mode' => 'reply', 'language' => 'en'];
        $this->asManager()->postJson($path, $base + ['focus' => $focus])->assertAccepted();
        $this->runLatest();
        $draft = $this->getJson($path)->assertJsonPath('results.reply.body', $body)->assertJsonMissingPath('results.reply.manager_guidance')->json('results.reply');
        $this->assertSame([$focus], $captured[0]['manager_guidance']);
        $this->assertFalse(\App\Services\Crm\EmailPriceCheck::supported('The price is EUR 95.', $captured[0]));
        $this->asStaffMember()->postJson($path, $base + ['focus' => 'Shorten it.', 'revise' => [
            'source_id' => $draft['id'], 'revision' => 0, 'subject' => $draft['subject'], 'body' => $body,
        ]])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertJsonPath('results.reply.body', $body);
        $this->assertSame([$focus], $captured[1]['manager_guidance']);
        $this->postJson($path, $base + ['focus' => $focus, 'prior_guidance' => [$focus], 'manager_guidance' => [$focus]])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertJsonPath('results.reply.body', 'We can send an artwork proof.');
        $this->assertSame([], $captured[2]['manager_guidance']);
        $this->assertSame([], $captured[3]['manager_guidance']);
        $this->assertDatabaseMissing('knowledge_items', ['answer' => $focus]);
        Mail::assertNothingSent();
    }
    public function test_a_comment_revises_the_current_edited_email_and_a_fresh_draft_discards_it(): void
    {
        $lead = $this->lead(['notes' => 'Please send an artwork proof.']);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $seen = [];
        Http::fake(['api.openai.com/v1/responses' => function (Request $request) use (&$seen) {
            $ctx = json_decode($request['input'], true);
            $seen[] = $ctx;
            return Http::response($this->providerOutput(['subject' => 'Artwork proof', 'body' => isset($ctx['editable_draft']) ? 'Edited proof reply.' : 'New proof reply.', 'review_notes' => []]));
        }]);
        $base = ['mode' => 'reply', 'language' => 'en'];
        $this->asStaffMember()->postJson($path, $base)->assertAccepted();
        $this->runLatest();
        $original = $this->getJson($path)->json('results.reply');
        $edit = ['source_id' => $original['id'], 'revision' => 0, 'subject' => 'My edited subject', 'body' => 'Please preserve my opening.'];
        $this->postJson($path, $base + ['revise' => $edit])->assertUnprocessable();
        $this->postJson($path, $base + ['focus' => 'Shorten the ending.', 'revise' => $edit])->assertAccepted()
            ->assertJsonMissingPath('run.revise')->assertJsonMissingPath('run.focus');
        $this->runLatest();
        $this->assertSame(['subject' => $edit['subject'], 'body' => $edit['body']], $seen[1]['editable_draft']);
        $this->assertSame('Shorten the ending.', $seen[1]['staff_focus']);
        $this->getJson($path)->assertJsonPath('results.reply.body', 'Edited proof reply.');
        $this->postJson($path, $base + ['focus' => 'Use the old version', 'revise' => $edit])->assertConflict();
        $this->postJson($path, $base + ['focus' => 'Lead with the proof.'])->assertAccepted();
        $this->runLatest();
        $this->assertArrayNotHasKey('editable_draft', $seen[2]);
        $this->assertSame('Lead with the proof.', $seen[2]['staff_focus']);
        $proposal = $this->adminApi("inquiries/$lead/draft-proposal?brand_id=all");
        $handle = $this->asManager()->postJson($proposal, ['focus' => 'We can quote EUR 75.'])->assertOk()->json('source_id');
        $editing = ['focus' => 'Keep the proof.', 'revise' => ['source_id' => $handle, 'subject' => 'Proof', 'body' => 'Keep my changes.']];
        $this->postJson($proposal, $editing)->assertOk()->assertJsonPath('body', 'Edited proof reply.');
        $this->assertContains('We can quote EUR 75.', $seen[4]['manager_guidance']);
        $other = $this->lead();
        $this->postJson($this->adminApi("inquiries/$other/draft-proposal?brand_id=all"), $editing)->assertConflict();
        Mail::assertNothingSent();
    }

    public function test_an_old_commercial_hold_is_replaced_by_the_new_editable_draft_and_survives_a_failed_revision(): void
    {
        $lead = $this->lead();
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        \App\Models\CrmLeadAssistant::create(['inquiry_id' => $lead, 'brand_id' => $this->brandId, 'revision' => 0,
            'results' => ['reply' => [...\App\Services\Crm\LeadEmailEvidence::hold('commercial_review', 'en'),
                'id' => (string) Str::uuid(), 'review_notes' => ['q2 needs a verbatim passage']]]]);
        $this->asManager()->getJson($path)->assertOk()->assertJsonMissingPath('results.reply');
        Http::fake(['api.openai.com/v1/responses' => Http::sequence()->push($this->providerOutput([
            'decision' => 'internal_action', 'reason' => 'q2 needs a verbatim passage', 'subject' => 'Your artwork',
            'body' => 'We can start the artwork proof.', 'review_notes' => ['q2 needs a verbatim passage', 'Confirm Friday’s collection.'],
        ]))->pushStatus(503)]);
        $this->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $draft = $this->getJson($path)->assertJsonPath('results.reply.decision', 'draft')->assertJsonPath('results.reply.reason', '')
            ->assertJsonPath('results.reply.review_notes', ['Confirm Friday’s collection.'])->assertJsonPath('run.error', null)->json('results.reply');
        $this->postJson($path, ['mode' => 'reply', 'language' => 'en', 'focus' => 'Shorten.', 'revise' => [
            'source_id' => $draft['id'], 'revision' => 0, 'subject' => $draft['subject'], 'body' => $draft['body'],
        ]])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertJsonPath('run.error', 'ai_failed')->assertJsonPath('results.reply.id', $draft['id'])
            ->assertJsonPath('results.reply.body', 'We can start the artwork proof.');
        Mail::assertNothingSent();
    }

    public function test_a_multipart_reseller_enquiry_retrieves_the_right_brand_and_returns_one_draft_with_an_open_question(): void
    {
        // Illustrative approved fixture terms. These rows are created only inside the test transaction.
        $fixture = [
            ['partner_pricing', 'Programme enrolment and referral', 'reseller enrollment referral commission', 'The programme has no joining fee. Qualifying referrals earn 10% commission.'],
            ['partner_pricing', 'Direct purchase pricing for PVC and metal', 'wholesale PVC metal tier', 'Direct purchases receive a 5% discount from the second order.'],
            ['capability', 'Single card artwork', 'single card artwork', 'One card can be made with its own artwork.'],
            ['operations', 'Neutral parcels and invoices', 'blind parcels packing slips', ''],
            ['capability', 'External NFC hosting', 'external NFC hosting', 'We encode your own URL without a hosted profile or subscription.'],
            ['capability', 'Matching QR codes', 'matching QR codes', 'The printed QR can use the same URL as the chip.'],
            ['operations', 'Manual artwork approval', 'manual artwork approval', 'Email the artwork for a proof before production.'],
            ['operations', 'US freight and customs', 'US freight customs', 'Standard US shipping is included.'],
            ['samples', 'Reseller samples and human support', 'reseller samples human support', 'A partner sample pack is available through your reseller contact.'],
        ];
        $lead = $this->lead(['notes' => 'KinForge is a US reseller. We own client relationships, artwork and hosting. Please cover '.implode('; ', array_column($fixture, 1))]);
        $refs = [];
        foreach ($fixture as $index => [$scope, $need, $words, $answer]) {
            if ($answer !== '') {
                $refs[$index] = 'faq-'.DB::table('knowledge_items')->insertGetId(['organization_id' => $this->org->id, 'brand_id' => $this->brandId,
                    'question' => $need, 'answer' => $answer, 'is_active' => true]);
            }
        }
        DB::table('knowledge_items')->insert(['organization_id' => $this->org->id, 'brand_id' => $this->brandId, 'is_active' => true,
            'question' => 'PVC and metal NFC cards retail price', 'answer' => 'The public unit price for a retail card is USD 65.']);
        $other = $this->brand();
        foreach ([[$other, true], [$this->brandId, false]] as [$brand, $active]) {
            DB::table('knowledge_items')->insert(['organization_id' => $this->org->id, 'brand_id' => $brand, 'is_active' => $active,
                'question' => 'Wholesale PVC metal tier', 'answer' => 'Private negotiated 80% discount.']);
        }
        $captured = [];
        Http::fake(['api.openai.com/v1/responses' => function (Request $req) use (&$captured) {
            $captured[] = json_decode($req['input'], true);
            $this->assertSame('crm_lead_assistant', $req['text']['format']['name']);
            $this->assertArrayNotHasKey('commercial_check', $req['text']['format']['schema']['properties']);
            return Http::response($this->providerOutput(['decision' => 'draft', 'subject' => 'Your trial order',
                'body' => 'We can encode your own URL. I’ll confirm whether the invoice can be unbranded.',
                'review_notes' => ['Confirm the packing slip and invoice options.']]));
        }]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->asManager()->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $result = $this->getJson($path)->assertJsonPath('results.reply.decision', 'draft')
            ->assertJsonPath('results.reply.review_notes.0', 'Confirm the packing slip and invoice options.')->json('results.reply');
        $this->assertCount(1, $captured);
        $sourceIds = array_column($result['knowledge_trace']['sources'], 'id');
        foreach ($refs as $ref) {
            $this->assertContains($ref, $sourceIds);
        }
        $this->assertStringNotContainsString('80%', json_encode($captured));
        $this->assertStringNotContainsString('USD 65', json_encode($captured));
        $this->assertArrayNotHasKey('plan', $captured[0]['brand_knowledge']);
        $this->assertSame([], $result['knowledge_trace']['questions']);
        Mail::assertNothingSent();
    }
    public function test_the_local_search_prioritises_the_requested_prototype_without_assuming_a_fallback(): void
    {
        $rows = ['Standard swatch sample' => 'Stock swatch sample, EUR 5.',
            'Assembled enclosure sample' => 'The assembled enclosure proof needs an individual quote.'];
        $ids = [];
        foreach ($rows as $title => $answer) {
            $ids[] = 'faq-'.DB::table('knowledge_items')->insertGetId(['organization_id' => $this->org->id,
                'brand_id' => $this->brandId, 'question' => $title, 'answer' => $answer, 'is_active' => true]);
        }
        $request = 'Please price the assembled enclosure sample. A feasibility answer is enough for now.';
        $plan = \App\Services\Crm\EmailQuestionPlan::searches($request);
        $brand = \App\Models\Brand::findOrFail($this->brandId);
        $knowledge = app(\App\Services\KnowledgeService::class)->forSalesQuestions($brand, $plan);
        $this->assertSame($ids[1], $knowledge['plan']['questions'][0]['matches'][0]['id']);
        $this->assertArrayNotHasKey('accepted_fallback', $knowledge['plan']);
    }
    public function test_a_referral_percentage_does_not_authorise_a_reseller_discount(): void
    {
        $context = ['brand_knowledge' => ['answers' => [
            ['question' => 'Affiliate referrals', 'answer' => 'Qualifying referrals earn 10% commission.'],
            ['question' => 'Direct orders', 'answer' => 'Resellers receive a 5% discount starting with the second order.'],
        ]]];
        $this->assertTrue(\App\Services\Crm\EmailPriceCheck::supported('From the second order the discount is 5%. Referrals earn 10% commission.', $context));
        $this->assertFalse(\App\Services\Crm\EmailPriceCheck::supported('We offer a 10% discount on your order.', $context));
        $this->assertFalse(\App\Services\Crm\EmailPriceCheck::supported('We offer a 30% commission.', $context));
    }

    public function test_an_email_is_planned_before_it_is_written_from_one_conversation_and_the_companys_own_style(): void
    {
        $pipeline = DB::table('pipelines')->insertGetId(['organization_id' => $this->org->id, 'name' => 'Sales', 'slug' => 'sales-'.Str::random(6), 'created_at' => now(), 'updated_at' => now()]);
        $stages = [];
        foreach ([['New enquiry', 'open'], ['Proposal sent', 'open'], ['Won', 'won'], ['Lost', 'lost']] as $order => [$name, $kind]) {
            $stages[$name] = DB::table('pipeline_stages')->insertGetId(['organization_id' => $this->org->id, 'pipeline_id' => $pipeline,
                'name' => $name, 'slug' => Str::slug($name), 'kind' => $kind, 'sort_order' => $order, 'created_at' => now(), 'updated_at' => now()]);
        }
        $lead = $this->lead(['notes' => 'Wants 200 brushed steel cards.', 'pipeline_id' => $pipeline, 'pipeline_stage_id' => $stages['New enquiry'],
            'created_at' => now()->subDays(9)]);
        foreach ([['inbound', 'email', 'How long does delivery to Riga take?', 6], ['outbound', 'email', 'We replied about the finish.', 8],
            [null, 'note', 'Margin is tight on steel.', 7]] as [$direction, $type, $body, $daysAgo]) {
            DB::table('activities')->insert(['organization_id' => $this->org->id, 'inquiry_id' => $lead, 'brand_id' => $this->brandId,
                'type' => $type, 'direction' => $direction, 'body' => $body, 'occurred_at' => now()->subDays($daysAgo)]);
        }
        $this->asManager()->putJson($this->crmApi('sales-profile?brand_id='.$this->brandId), ['profile_brand' => $this->brandId, 'revision' => 0,
            'fields' => ['offerings' => 'Steel cards', 'voice' => 'Direct and warm', 'email_instructions' => 'Open with the delivery date']])->assertOk();
        $captured = [];
        Http::fake(['api.openai.com/v1/responses' => function (Request $request) use (&$captured) {
            if (isset($request['text']['format']['schema']['properties']['summary'])) {
                return Http::response($this->providerOutput(['summary' => 'Waiting on us.', 'sections' => [], 'review_notes' => [],
                    'signals' => ['intent' => 'info_request', 'win_probability' => null, 'going_cold_risk' => null, 'suggested_action' => 'Reply today.']]));
            }
            $captured[] = $request;

            return Http::response($this->providerOutput(['decision' => 'draft', 'reason' => '', 'email_language' => 'en',
                'intent' => 'Needs the delivery time to Riga to place the order.', 'unanswered' => ['Transit time to Riga'],
                'next_step' => 'Ask for the artwork file.', 'subject' => 'Delivery to Riga',
                'body' => 'Production takes five working days. Could you send the artwork?', 'review_notes' => [], 'unsafe_statement' => '']));
        }]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        foreach (['reply', 'proposal', 'follow_up'] as $mode) {
            $this->asStaffMember()->postJson($path, ['mode' => $mode, 'language' => 'en'])->assertAccepted();
            $this->runLatest();
            $this->getJson($path)->assertOk()->assertJsonPath("results.$mode.intent", 'Needs the delivery time to Riga to place the order.')
                ->assertJsonPath("results.$mode.unanswered", ['Transit time to Riga'])->assertJsonPath("results.$mode.next_step", 'Ask for the artwork file.')
                ->assertJsonPath("results.$mode.coverage.style_fields", 2);
        }
        $this->assertCount(3, $captured);
        foreach ($captured as $request) {
            // The provider fills the fields in schema order: the reading of the buyer comes before the email.
            $fields = array_keys($request['text']['format']['schema']['properties']);
            $this->assertSame(['decision', 'reason', 'email_language', 'intent', 'confirmed_points', 'unanswered', 'next_step', 'subject', 'body', 'review_notes', 'unsafe_statement'], $fields);
            $this->assertSame($fields, $request['text']['format']['schema']['required']);
            $this->assertStringContainsString('Plan before you write.', $request['instructions']);
            $input = json_decode($request['input'], true);
            $this->assertSame(['Open with the delivery date', 'Direct and warm'], [$input['writing_style']['email_instructions'], $input['writing_style']['brand_voice']]);
            $this->assertEqualsCanonicalizing(['name', 'offerings'], array_keys($input['our_business']));
            $this->assertSame([['us', 'We replied about the finish.'], ['internal', 'Margin is tight on steel.'], ['customer', 'How long does delivery to Riga take?']],
                array_map(fn ($row) => [$row['from'], $row['body']], $input['conversation']['timeline']));
            $this->assertSame(['reply_is' => 'continuation', 'next_message_owed_by' => 'us', 'customer_waiting_days' => 6, 'days_since_customer_last_wrote' => 6,
                'days_since_our_last_message' => 8, 'our_messages_since_customer_last_wrote' => 0, 'we_have_written_to_this_customer' => true,
                'enquiry_received_days_ago' => 9], $input['conversation']['state']);
            $this->assertSame('How long does delivery to Riga take?', $input['conversation']['reply_target']['body']);
            $this->assertSame(['New enquiry', 'Proposal sent', 'Won (won)', 'Lost (lost)'], $input['lead']['pipeline_stages_in_order']);
            $this->assertSame('New enquiry', $input['lead']['pipeline_stage']['name']);
            foreach (['recent_activities', 'recent_matched_emails', 'verified_latest'] as $replaced) {
                $this->assertArrayNotHasKey($replaced, $input['conversation']);
            }
            foreach (['chatbot_guidance', 'reviewed_profile_evidence', 'customer_sources', 'content_planner_fields'] as $gone) {
                $this->assertArrayNotHasKey($gone, $input);
            }
        }
        // A brief keeps the context as it was collected.
        $this->postJson($path, ['mode' => 'brief', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('results.brief.summary', 'Waiting on us.');
        $brief = json_decode(Http::recorded()->last()[0]['input'], true);
        $this->assertArrayHasKey('recent_activities', $brief['conversation']);
        $this->assertArrayNotHasKey('writing_style', $brief);
        Mail::assertNothingSent();
    }

    public function test_a_request_in_other_words_than_the_librarys_finds_its_answers_through_planned_search_phrases(): void
    {
        config(['openai.crm_email_search_planner' => true]);
        $lead = $this->lead(['notes' => 'Labdien! Cik ilgā laikā varat izgatavot 200 metāla kartes ar gravējumu? Vai var saņemt paraugu?']);
        foreach (['Opening hours', 'Payment terms', 'Returns', 'File formats', 'Company address', 'Careers'] as $title) {
            DB::table('knowledge_items')->insert(['organization_id' => $this->org->id, 'brand_id' => $this->brandId,
                'question' => $title, 'answer' => "General note on $title.", 'is_active' => true]);
        }
        DB::table('knowledge_items')->insert([
            ['organization_id' => $this->org->id, 'brand_id' => $this->brandId, 'question' => 'Production time for engraved metal cards',
                'answer' => 'Engraved metal cards leave production in five working days.', 'is_active' => true],
            ['organization_id' => $this->org->id, 'brand_id' => $this->brandId, 'question' => 'Samples',
                'answer' => 'One finished sample per material is available before an order.', 'is_active' => true],
        ]);
        $plans = $drafts = [];
        Http::fake(['api.openai.com/v1/responses' => function (Request $request) use (&$plans, &$drafts) {
            if ($request['text']['format']['name'] === 'crm_email_search') {
                $plans[] = $request;

                return Http::response($this->providerOutput(['phrases' => ['production time engraved metal cards', 'sample availability', 'sample availability', '']]));
            }
            $drafts[] = json_decode($request['input'], true);

            return Http::response($this->providerOutput(['subject' => 'Metāla kartes', 'body' => 'Izgatavošana aizņem piecas darba dienas.', 'review_notes' => []]));
        }]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->asStaffMember()->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('results.reply.decision', 'draft')->assertJsonPath('results.reply.coverage.knowledge_answers', 2);
        $this->assertCount(1, $plans);
        $asked = json_decode($plans[0]['input'], true);
        $this->assertStringContainsString('Cik ilgā laikā', $asked['request']);
        $this->assertContains('Production time for engraved metal cards', $asked['library_titles']);
        $this->assertFalse($asked['conversation_continues']);
        $this->assertSame('low', $plans[0]['reasoning']['effort']);
        $this->assertFalse($plans[0]['store']);
        $this->assertSame(['Engraved metal cards leave production in five working days.', 'One finished sample per material is available before an order.'],
            array_column($drafts[0]['brand_knowledge']['answers'], 'answer'));
        // The phrases are search terms only: the writer is not handed them as a request or a fact.
        $this->assertStringNotContainsString('sample availability', json_encode(array_diff_key($drafts[0], ['brand_knowledge' => true])));
        $this->assertSame(2, DB::table('ai_usage_logs')->where('organization_id', $this->org->id)->where('feature', 'crm_sales_assistant')->count());

        // A follow-up and a brief answer no new question and plan no search.
        foreach (['follow_up', 'brief'] as $mode) {
            $this->postJson($path, ['mode' => $mode, 'language' => 'en'])->assertAccepted();
            $this->runLatest();
        }
        $this->assertCount(1, $plans);
        Mail::assertNothingSent();
    }

    public function test_a_draft_is_still_written_from_the_local_search_when_the_search_plan_cannot_be_made(): void
    {
        config(['openai.crm_email_search_planner' => true]);
        $lead = $this->lead(['notes' => 'Can the enamel proof be supplied on a bronze card?']);
        DB::table('knowledge_items')->insert(['organization_id' => $this->org->id, 'brand_id' => $this->brandId,
            'question' => 'Which enamel finish?', 'answer' => 'The enamel code is Cobalt-18.', 'is_active' => true]);
        $asked = [];
        Http::fake(['api.openai.com/v1/responses' => function (Request $request) use (&$asked) {
            $asked[] = $request['text']['format']['name'];
            if ($request['text']['format']['name'] === 'crm_email_search') {
                return count($asked) === 1 ? Http::response(['error' => 'private provider diagnostic'], 500)
                    : Http::response($this->providerOutput(['phrases' => 'not a list']));
            }

            return Http::response($this->providerOutput(['subject' => 'Enamel proof', 'review_notes' => [],
                'body' => str_contains($request['input'], 'Cobalt-18') ? 'The finish is Cobalt-18.' : 'We will check the finish.']));
        }]);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        foreach (['reply', 'proposal'] as $mode) {
            $this->asStaffMember()->postJson($path, ['mode' => $mode, 'language' => 'en'])->assertAccepted();
            $this->runLatest();
            $this->getJson($path)->assertOk()->assertJsonPath("results.$mode.body", 'The finish is Cobalt-18.')->assertJsonPath('run.error', null);
        }
        $this->assertSame(['crm_email_search', 'crm_lead_assistant', 'crm_email_search', 'crm_lead_assistant'], $asked);

        // With an empty library there is nothing to look up, and nothing is asked.
        DB::table('knowledge_items')->where('organization_id', $this->org->id)->delete();
        $this->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('results.reply.body', 'We will check the finish.');
        $this->assertSame('crm_lead_assistant', $asked[4]);
        $this->assertCount(5, $asked);
    }

    public function test_planned_phrases_are_looked_up_first_and_a_topic_is_still_read_by_the_local_rules(): void
    {
        $plan = \App\Services\Crm\EmailQuestionPlan::searches('Hinnapakkumine 500 kaardile?', 'Kaardid', ['wholesale price 500 metal cards', 'sample set']);
        $this->assertTrue($plan['partner_purchase']);
        $this->assertSame(['wholesale price 500 metal cards', 'sample set', 'Hinnapakkumine 500 kaardile?', 'Kaardid'], array_column($plan['questions'], 'need'));
        $this->assertSame(['partner_pricing', 'samples', 'operations', 'operations'], array_column($plan['questions'], 'scope'));
        $this->assertFalse(\App\Services\Crm\EmailQuestionPlan::searches('Hinnapakkumine 500 kaardile?', 'Kaardid')['partner_purchase']);
    }

    /** Another brand of the organisation. One made with an id is the cards brand: the WhatsApp number's, with its mailbox connected. */
    private function brand(?int $id = null): int
    {
        $brand = DB::table('brands')->insertGetId(array_filter(['id' => $id]) + [
            'organization_id' => $this->org->id, 'name' => 'Other brand', 'slug' => 'other-brand',
            'widget_token' => (string) Str::uuid(), 'created_at' => now(), 'updated_at' => now(),
        ]);
        if ($id !== null) {
            $this->connectMailbox($brand);
        }

        return $brand;
    }

    private function activity(int $lead, int $brand, string $body): void
    {
        DB::table('activities')->insert(['organization_id' => $this->org->id, 'inquiry_id' => $lead, 'brand_id' => $brand,
            'type' => 'email', 'direction' => 'inbound', 'body' => $body, 'occurred_at' => now()]);
    }

    private function runLatest(): void
    {
        $this->app->call([Queue::pushed(GenerateLeadAssistant::class)->last(), 'handle']);
    }

    private function providerOutput(array $result): array
    {
        return [
            'status' => 'completed',
            'output' => [['type' => 'message', 'content' => [['type' => 'output_text', 'text' => json_encode($result, JSON_THROW_ON_ERROR)]]]],
            'usage' => ['input_tokens' => 2040, 'output_tokens' => 230],
        ];
    }
}
