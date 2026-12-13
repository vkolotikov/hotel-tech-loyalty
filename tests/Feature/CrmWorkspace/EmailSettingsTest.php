<?php

namespace Tests\Feature\CrmWorkspace;

use App\Jobs\GenerateLeadAssistant;
use App\Models\Brand;
use App\Models\Organization;
use App\Services\Crm\EmailDraftPrompt;
use App\Services\Crm\EmailSettings;
use App\Services\Crm\LeadAssistantWriter;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Client\Request;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\Concerns\SetsUpCrmWorkspace;
use Tests\TestCase;

/**
 * A brand's email-assistant settings (owner 2026-12-05: "more control … more settings, more instructions, style …
 * some AI model and high / extra high"). Each setting is held to what it does: what the provider is asked, what the
 * writer is handed and told, and what the server does to the finished draft. A brand that set nothing is written
 * for exactly as before.
 */
class EmailSettingsTest extends TestCase
{
    use DatabaseTransactions, SetsUpCrmWorkspace;

    private const BODY = 'Send the artwork and we return a proof within two working days.';

    /** What the provider was asked, one entry a request. */
    private array $requests = [];

    /** What the provider answers next, in turn; with none left, the plain draft. */
    private array $answers = [];

    /** Efforts the provider answers HTTP 400 for, and what it says the refusal is about. */
    private array $refused = [];

    private array $refusal = ['code' => 'unsupported_value', 'param' => 'reasoning.effort'];

    /** Efforts whose thinking uses up the output limit: the provider answers them incomplete, and bills the tokens. */
    private array $cutOff = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpCrmWorkspace();
        $this->org->forceFill(['entitled_products' => ['crm_chat']])->save();
        $this->setUpLeadAssistantTables();
        config(['openai.api_key' => 'fake-key-for-the-email-settings', 'openai.crm_email_search_planner' => false]);
        Http::preventStrayRequests();
        Queue::fake();
        Mail::fake();
        // One stand-in answers every request: it says, as the provider does, which service tier it served.
        Http::fake(['api.openai.com/v1/responses' => function (Request $request) {
            $this->requests[] = ['model' => $request['model'], 'tier' => $request['service_tier'], 'effort' => $request['reasoning']['effort'],
                'tokens' => $request['max_output_tokens'], 'instructions' => $request['instructions'], 'input' => json_decode($request['input'], true), 'raw' => $request['input']];
            if (in_array($request['reasoning']['effort'], $this->refused, true)) {
                return Http::response(['error' => ['type' => 'invalid_request_error', 'message' => 'The provider\'s own sentence about this request.'] + $this->refusal], 400);
            }
            if (in_array($request['reasoning']['effort'], $this->cutOff, true)) {
                return Http::response(['status' => 'incomplete', 'incomplete_details' => ['reason' => 'max_output_tokens'], 'service_tier' => $request['service_tier'],
                    'usage' => ['input_tokens' => 2040, 'output_tokens' => $request['max_output_tokens']], 'output' => []]);
            }

            return Http::response(['status' => 'completed', 'service_tier' => $request['service_tier'], 'usage' => ['input_tokens' => 2040, 'output_tokens' => 230],
                'output' => [['type' => 'message', 'content' => [['type' => 'output_text', 'text' => json_encode((array_shift($this->answers) ?? [])
                    + ['subject' => 'Steel cards', 'body' => self::BODY, 'review_notes' => [], 'email_language' => 'en'], JSON_THROW_ON_ERROR)]]]]]);
        }]);
    }

    public function test_everyone_reads_the_settings_and_a_manager_changes_only_what_is_sent(): void
    {
        $path = $this->crmApi('email-settings');
        $this->asStaffMember()->getJson($path)->assertOk()->assertJsonPath('brand.id', $this->brandId)
            ->assertExactJson(['brand' => ['id' => $this->brandId, 'name' => Brand::findOrFail($this->brandId)->name],
                'settings' => EmailSettings::DEFAULTS, 'defaults' => EmailSettings::DEFAULTS,
                'options' => ['models' => [['id' => 'gpt-6.2-sol', 'input' => 2, 'output' => 10], ['id' => 'gpt-5.6-terra', 'input' => 2, 'output' => 12],
                    ['id' => 'gpt-5.6-luna', 'input' => 0.2, 'output' => 1.2], ['id' => 'gpt-6.2-astra', 'input' => 8, 'output' => 40]],
                    'efforts' => ['low', 'medium', 'high', 'xhigh'], 'speeds' => ['fast', 'standard'],
                    'lengths' => ['as_instructed' => null, 'brief' => [60, 120], 'standard' => [120, 220], 'detailed' => [220, 350]],
                    'formalities' => ['as_customer', 'formal', 'neutral', 'friendly'], 'greetings' => ['as_customer', 'first_name', 'title_surname'],
                    'styles' => ['reply_style' => ['auto', 'direct', 'consultative', 'personal'],
                        'proposal_style' => ['auto', 'recommend', 'compare', 'summary'],
                        'follow_up_style' => ['auto', 'gentle', 'helpful', 'decision']],
                    'languages' => ['customer', 'en', 'de', 'fr', 'es', 'ru', 'lv', 'et', 'lt', 'it', 'pl'],
                    'price_policies' => ['state_supported', 'link_only', 'manager_only']],
                'limits' => ['follow_up_after_days' => [2, 14], 'open_points_named' => [1, 3], 'closing_line' => 160, 'always_mention' => 300, 'never_say' => 10, 'phrase' => 60]]);
        // The defaults are the writer as it was: its own model, high effort, priority service, three days, three points.
        $this->assertSame([LeadAssistantWriter::EMAIL_MODEL, 'high', 'fast', 3, 3], [EmailSettings::DEFAULTS['model'], EmailSettings::DEFAULTS['effort'],
            EmailSettings::DEFAULTS['speed'], EmailSettings::DEFAULTS['follow_up_after_days'], EmailSettings::DEFAULTS['open_points_named']]);
        $this->putJson($path, ['length' => 'brief'])->assertForbidden();
        $this->assertSame(0, DB::table('crm_email_settings')->count());

        // What is kept is tidy: one line, each phrase once, and only what differs from the default.
        $this->asManager()->putJson($path, ['length' => 'brief', 'closing_line' => "  Looking forward \n to your reply. ",
            'never_say' => [' “Unfortunately” ', 'unfortunately', 'do not  hesitate', '«как сказал»']])->assertOk()
            ->assertJsonPath('settings.length', 'brief')->assertJsonPath('settings.closing_line', 'Looking forward to your reply.')
            // The marks around a phrase come off as whole characters: a Cyrillic last letter shares a byte with » and stays.
            ->assertJsonPath('settings.never_say', ['Unfortunately', 'do not hesitate', 'как сказал'])->assertJsonPath('settings.effort', 'high');
        $this->assertSame(['length', 'closing_line', 'never_say'], array_keys($this->stored()));

        // Only the settings a request names change; one put back to its default follows the default again.
        $this->putJson($path, ['effort' => 'xhigh', 'follow_up_after_days' => '5'])->assertOk()->assertJsonPath('settings.length', 'brief')
            ->assertJsonPath('settings.effort', 'xhigh')->assertJsonPath('settings.follow_up_after_days', 5);
        $this->putJson($path, ['length' => 'as_instructed', 'closing_line' => null, 'never_say' => []])->assertOk()
            ->assertJsonPath('settings.length', 'as_instructed')->assertJsonPath('settings.closing_line', '')->assertJsonPath('settings.never_say', []);
        $this->assertSame(['effort' => 'xhigh', 'follow_up_after_days' => 5], $this->stored());
        $this->asStaffMember()->getJson($path)->assertOk()->assertJsonPath('settings.effort', 'xhigh');

        // A key that is no setting is refused, never ignored, and nothing else of that request is kept.
        $this->asManager()->putJson($path, ['effort' => 'low', 'tone' => 'formal'])->assertStatus(422)->assertJsonValidationErrors(['tone']);
        foreach ([['effort' => 'max'], ['effort' => null], ['speed' => 'slow'], ['length' => 'long'], ['formality' => 'rude'], ['greeting' => 'hey'],
            ['language' => 'xx'], ['price_policy' => 'none'], ['follow_up_after_days' => 1], ['follow_up_after_days' => 15], ['follow_up_after_days' => 2.5],
            ['open_points_named' => 0], ['open_points_named' => 4], ['closing_line' => str_repeat('x', 161)], ['always_mention' => str_repeat('x', 301)],
            ['never_say' => array_map(fn ($n) => "phrase $n", range(1, 11))], ['never_say' => [str_repeat('x', 61)]], ['never_say' => ['']], ['never_say' => ['"a"']], ['never_say' => ['“”']],
            ['never_say' => 'unfortunately'], ['never_say' => ['a' => 'unfortunately']], ['model' => 'gpt-4o'], ['model' => 'claude-sonnet-5-5']] as $refused) {
            $fields = array_keys((array) $this->putJson($path, $refused)->assertStatus(422)->json('errors'));
            $this->assertStringStartsWith(array_key_first($refused), $fields[0] ?? '', json_encode($refused));
        }
        $this->assertSame(['effort' => 'xhigh', 'follow_up_after_days' => 5], $this->stored());

        // A setting says how to write: a line of the brand's own cannot stand behind an amount or a change of terms.
        $this->putJson($path, ['closing_line' => 'Cards from only €99 this month.'])->assertStatus(422)->assertJsonPath('error', 'email_setting_money');
        $this->putJson($path, ['always_mention' => 'Every reorder gets a 10% discount.'])->assertStatus(422)->assertJsonPath('error', 'email_setting_money');
        $this->putJson($path, ['always_mention' => 'We will refund the deposit whenever a customer asks.'])->assertStatus(422)->assertJsonPath('error', 'email_setting_terms');
        $this->putJson($path, ['always_mention' => 'Our portfolio is at https://example.test/work, with 100% recycled steel.'])->assertOk()
            ->assertJsonPath('settings.always_mention', 'Our portfolio is at https://example.test/work, with 100% recycled steel.');
    }

    public function test_each_brand_keeps_its_own_settings(): void
    {
        $other = DB::table('brands')->insertGetId(['organization_id' => $this->org->id, 'name' => 'Pens brand', 'slug' => 'pens-brand',
            'widget_token' => (string) Str::uuid(), 'created_at' => now(), 'updated_at' => now()]);
        $path = $this->crmApi('email-settings?brand_id=all');
        $this->asManager()->putJson($path, ['formality' => 'formal'])->assertOk()->assertJsonPath('brand.id', $this->brandId);
        $this->putJson($path.'&for_brand='.$other, ['formality' => 'friendly', 'language' => 'de'])->assertOk()->assertJsonPath('brand.id', $other);
        $this->putJson($path.'&for_brand='.$other, ['language' => 'customer'])->assertOk();

        $this->getJson($path)->assertOk()->assertJsonPath('settings.formality', 'formal')->assertJsonPath('settings.language', 'customer');
        $this->getJson($path.'&for_brand='.$other)->assertOk()->assertJsonPath('settings.formality', 'friendly');
        $this->assertSame(2, DB::table('crm_email_settings')->where('organization_id', $this->org->id)->count());
        $this->assertSame('formal', EmailSettings::forWriter(Brand::findOrFail($this->brandId), $this->org)['formality']);
        $this->assertSame('friendly', EmailSettings::forWriter(Brand::findOrFail($other), $this->org)['formality']);

        // Another organisation's brand is not there to read or to change.
        $foreign = Organization::create(['name' => 'Elsewhere', 'slug' => 'org-'.uniqid('', true)]);
        $theirs = (int) Brand::withoutGlobalScopes()->where('organization_id', $foreign->id)->value('id');
        $this->getJson($path.'&for_brand='.$theirs)->assertNotFound();
        $this->putJson($path.'&for_brand='.$theirs, ['formality' => 'neutral'])->assertNotFound();
        $this->getJson($path.'&for_brand=abc')->assertStatus(422);
        $this->assertSame(0, DB::table('crm_email_settings')->where('organization_id', $foreign->id)->count());
    }

    public function test_a_model_outside_the_plan_is_refused_and_a_plan_that_changed_never_stops_a_draft(): void
    {
        $path = $this->crmApi('email-settings');
        $plan = fn (array $models) => $this->org->forceFill(['plan_features' => ['chatbot' => 'true', 'engagement' => 'true', 'ai_allowed_models' => $models]])->save();
        $plan(['gpt-5.6-luna', 'claude-haiku-5-5']);

        // The writer's own model is always there: it is what writes when nothing was chosen, whatever the plan lists.
        $this->asManager()->getJson($path)->assertOk()->assertJsonPath('options.models.*.id', ['gpt-6.2-sol', 'gpt-5.6-luna']);
        $this->putJson($path, ['model' => 'gpt-6.2-astra'])->assertStatus(422)->assertJsonPath('error', 'model_not_allowed');
        $this->assertSame(0, DB::table('crm_email_settings')->count());
        $this->putJson($path, ['model' => 'gpt-5.6-luna'])->assertOk()->assertJsonPath('settings.model', 'gpt-5.6-luna');
        $draft = $this->draft($this->lead(['notes' => 'What do 100 steel cards cost?']));
        $this->assertSame('gpt-5.6-luna', $this->requests[0]['model']);
        $this->assertSame('gpt-5.6-luna', $draft['coverage']['model']);

        // The plan no longer includes the chosen model: the next draft is written by the writer's own, and the page says so.
        $plan(['gpt-5.6-terra']);
        $this->getJson($path)->assertOk()->assertJsonPath('settings.model', 'gpt-6.2-sol')->assertJsonPath('options.models.*.id', ['gpt-6.2-sol', 'gpt-5.6-terra']);
        $draft = $this->draft($this->lead(['notes' => 'Do you engrave pens?'], 'Grace Hopper'));
        $this->assertSame('gpt-6.2-sol', $this->requests[1]['model']);
        $this->assertSame('gpt-6.2-sol', $draft['coverage']['model']);
        $this->putJson($path, ['model' => 'gpt-6.2-sol'])->assertOk();
        $this->assertSame([], $this->stored());
    }

    public function test_a_brand_that_set_nothing_is_written_for_exactly_as_before(): void
    {
        $lead = $this->lead(['notes' => 'What do 100 steel cards cost?']);
        $draft = $this->draft($lead);
        $asked = $this->requests[0];
        $this->assertSame(['gpt-6.2-sol', 'priority', 'high', 6000], [$asked['model'], $asked['tier'], $asked['effort'], $asked['tokens']]);
        $this->assertStringContainsString("\n".EmailDraftPrompt::instructions()."\n", $asked['instructions']);
        $this->assertStringNotContainsString('email_settings', $asked['instructions']);
        $this->assertStringNotContainsString('email_settings', $asked['raw']);
        $this->assertArrayNotHasKey('policy', $asked['input']['pricing'] ?? []);
        $this->assertSame(self::BODY, $draft['body']);
        $this->assertSame([], $draft['review_notes']);
        // Which model wrote the draft, and how hard it thought, is shown with the sources.
        $this->assertSame(['gpt-6.2-sol', 'high'], [$draft['coverage']['model'], $draft['coverage']['effort']]);
        // Priority service is twice the Standard rate: 2040 and 230 tokens of Sol are 0.64 cents, 1 cent and 1 more.
        $this->assertDatabaseHas('ai_usage_logs', ['model' => 'gpt-6.2-sol', 'feature' => 'crm_sales_assistant', 'cost_cents' => 2]);

        // A row whose every setting is at its default changes nothing either: the same words go to the provider.
        $this->asManager()->putJson($this->crmApi('email-settings'), ['effort' => 'high', 'speed' => 'fast', 'never_say' => []])->assertOk();
        $this->assertSame([], $this->stored());
        $this->draft($lead);
        $this->assertSame($asked['instructions'], $this->requests[1]['instructions']);
        $this->assertSame($asked['input']['writing_style'] ?? null, $this->requests[1]['input']['writing_style'] ?? null);
        $this->assertSame(array_keys($asked['input']), array_keys($this->requests[1]['input']));
    }

    public function test_the_model_the_effort_and_the_speed_reach_the_provider_and_the_spend_is_counted_for_them(): void
    {
        $path = $this->crmApi('email-settings');
        $this->asManager()->putJson($path, ['model' => 'gpt-6.2-astra', 'effort' => 'xhigh', 'speed' => 'standard'])->assertOk();
        $lead = $this->lead(['notes' => 'What do 100 steel cards cost?']);
        $draft = $this->draft($lead);
        $this->assertSame(['gpt-6.2-astra', 'default', 'xhigh'], [$this->requests[0]['model'], $this->requests[0]['tier'], $this->requests[0]['effort']]);
        $this->assertSame(['gpt-6.2-astra', 'xhigh'], [$draft['coverage']['model'], $draft['coverage']['effort']]);
        // Thinking counts against the output limit: an effort above the default is given twice the room, no other is.
        $this->assertSame(12000, $this->requests[0]['tokens']);
        // Standard speed is the Standard rate: 2040 and 230 tokens of Astra are 2.552 cents, counted as 3.
        $this->assertSame([3], DB::table('ai_usage_logs')->where('organization_id', $this->org->id)->where('model', 'gpt-6.2-astra')->pluck('cost_cents')->all());

        // Fast is the provider's priority tier, at twice the rate for whichever model the brand chose.
        $this->putJson($path, ['speed' => 'fast', 'effort' => 'medium'])->assertOk();
        $this->draft($lead);
        $this->assertSame(['gpt-6.2-astra', 'priority', 'medium', 6000], [$this->requests[1]['model'], $this->requests[1]['tier'], $this->requests[1]['effort'], $this->requests[1]['tokens']]);
        $this->assertSame([3, 6], DB::table('ai_usage_logs')->where('organization_id', $this->org->id)->where('model', 'gpt-6.2-astra')->orderBy('id')->pluck('cost_cents')->all());

        // The settings are for customer emails: a brief and a strategy are asked as they always were.
        $this->answers = [['summary' => 'The customer wants steel cards.', 'sections' => [], 'review_notes' => [],
            'signals' => ['intent' => 'info_request', 'win_probability' => 50, 'going_cold_risk' => 'low', 'suggested_action' => 'Send the price.']],
            ['summary' => 'Lead with the proof.', 'sections' => [], 'review_notes' => []]];
        $assistant = $this->crmApi("leads/$lead/assistant?brand_id=all");
        foreach (['brief', 'sales_strategy'] as $mode) {
            $this->postJson($assistant, ['mode' => $mode, 'language' => 'en'])->assertAccepted();
            $this->runLatest();
        }
        $this->assertSame(['gpt-6.2-sol', 'default', 'medium'], [$this->requests[2]['model'], $this->requests[2]['tier'], $this->requests[2]['effort']]);
        $this->assertSame(['gpt-6.2-astra', 'default', 'high'], [$this->requests[3]['model'], $this->requests[3]['tier'], $this->requests[3]['effort']]);
        $this->getJson($assistant)->assertOk()->assertJsonMissingPath('results.brief.coverage.model')->assertJsonMissingPath('results.sales_strategy.coverage.effort');
    }

    public function test_the_full_admins_proposal_screen_keeps_the_time_its_request_has(): void
    {
        // That screen waits for the draft inside its own web request: no effort above the default and priority service
        // there, whatever the brand chose for the drafts the workspace writes on the queue. What the email says is the brand's.
        $this->asManager()->putJson($this->crmApi('email-settings'), ['model' => 'gpt-6.2-astra', 'effort' => 'xhigh', 'speed' => 'standard',
            'closing_line' => 'Kind regards, the studio'])->assertOk();
        $lead = $this->lead(['notes' => 'What do 100 steel cards cost?']);
        $this->postJson($this->adminApi("inquiries/$lead/draft-proposal?brand_id=all"))->assertOk()->assertJsonPath('body', self::BODY."\n\nKind regards, the studio");
        $this->assertSame(['gpt-6.2-astra', 'priority', 'high', 6000], [$this->requests[0]['model'], $this->requests[0]['tier'], $this->requests[0]['effort'], $this->requests[0]['tokens']]);

        // An effort at or below the default is the brand's there too.
        $this->putJson($this->crmApi('email-settings'), ['effort' => 'low'])->assertOk();
        $this->postJson($this->adminApi("inquiries/$lead/draft-proposal?brand_id=all"))->assertOk();
        $this->assertSame(['priority', 'low'], [$this->requests[1]['tier'], $this->requests[1]['effort']]);

        // The workspace's own draft of the same lead is queued and keeps every setting.
        $this->putJson($this->crmApi('email-settings'), ['effort' => 'xhigh'])->assertOk();
        $this->draft($lead, 'asManager', 'proposal');
        $this->assertSame(['default', 'xhigh', 12000], [$this->requests[2]['tier'], $this->requests[2]['effort'], $this->requests[2]['tokens']]);
    }

    public function test_an_effort_the_provider_refuses_is_asked_once_more_at_high_and_never_costs_the_draft(): void
    {
        $logged = [];
        Event::listen(MessageLogged::class, function (MessageLogged $event) use (&$logged) {
            if ($event->level === 'error' && str_starts_with($event->message, 'CRM email effort refused')) {
                $logged[] = $event->context;
            }
        });
        $this->asManager()->putJson($this->crmApi('email-settings'), ['effort' => 'xhigh', 'model' => 'gpt-5.6-luna'])->assertOk();
        $this->refused = ['xhigh'];
        $draft = $this->draft($this->lead(['notes' => 'What do 100 steel cards cost?']));

        $this->assertSame(['xhigh', 'high'], array_column($this->requests, 'effort'));
        $this->assertSame(['gpt-5.6-luna', 'gpt-5.6-luna'], array_column($this->requests, 'model'));
        $this->assertSame(self::BODY, $draft['body']);
        $this->assertSame('high', $draft['coverage']['effort']);
        // One line says what happened, by the provider's own codes and never in its words.
        $this->assertSame([['organization_id' => $this->org->id, 'brand_id' => $this->brandId, 'model' => 'gpt-5.6-luna', 'effort' => 'xhigh',
            'provider_type' => 'invalid_request_error', 'provider_code' => 'unsupported_value', 'provider_param' => 'reasoning.effort']], $logged);

        // A refusal at the default effort is no setting's doing: it fails as it did, asked once.
        $this->putJson($this->crmApi('email-settings'), ['effort' => 'high'])->assertOk();
        [$this->requests, $this->refused] = [[], ['high']];
        $lead = $this->lead(['notes' => 'Do you engrave pens?'], 'Grace Hopper');
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('run.error', 'ai_failed')->assertJsonMissingPath('results.reply');
        $this->assertCount(1, $this->requests);
        $this->assertCount(1, $logged);

        // Nor is a 400 that names something else (the schema, the input): it would be refused at any effort, so it is
        // asked once and fails as it did.
        $this->putJson($this->crmApi('email-settings'), ['effort' => 'xhigh'])->assertOk();
        [$this->requests, $this->refused, $this->refusal] = [[], ['xhigh'], ['code' => 'invalid_json_schema', 'param' => 'text.format.schema']];
        $lead = $this->lead(['notes' => 'Do you print on wood?'], 'Katherine Johnson');
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('run.error', 'ai_failed')->assertJsonMissingPath('results.reply');
        $this->assertSame(['xhigh'], array_column($this->requests, 'effort'));
        $this->assertCount(1, $logged);
    }

    public function test_a_refused_effort_is_remembered_for_the_run_and_a_correction_keeps_its_low_effort(): void
    {
        $logged = 0;
        Event::listen(MessageLogged::class, function (MessageLogged $event) use (&$logged) {
            $logged += (int) ($event->level === 'error' && str_starts_with($event->message, 'CRM email effort refused'));
        });
        $this->asManager()->putJson($this->crmApi('email-settings'), ['effort' => 'xhigh'])->assertOk();

        // A follow-up that is due and answered "wait" is asked again: the second request starts at high, with one line.
        $this->refused = ['xhigh'];
        $this->answers = [['decision' => 'wait', 'reason' => 'No follow-up was requested.'], []];
        $draft = $this->draft($this->followUpLead(), 'asManager', 'follow_up');
        $this->assertSame(['xhigh', 'high', 'high'], array_column($this->requests, 'effort'));
        $this->assertSame(['draft', 'high'], [$draft['decision'], $draft['coverage']['effort']]);
        $this->assertSame(1, $logged);

        // The correction pass is asked at low, whatever the brand chose, and "Sources used" names the draft's effort.
        [$this->requests, $this->refused] = [[], []];
        $this->answers = [['body' => 'The cards are £111 each.'], ['body' => 'Send the artwork and the price follows with the proof.']];
        $draft = $this->draft($this->lead(['notes' => 'What do 100 steel cards cost?'], 'Grace Hopper'));
        $this->assertSame(['xhigh', 'low'], array_column($this->requests, 'effort'));
        $this->assertSame([12000, 6000], array_column($this->requests, 'tokens'));
        $this->assertArrayHasKey('candidate_to_correct', $this->asked(1)['input']);
        $this->assertSame('Send the artwork and the price follows with the proof.', $draft['body']);
        $this->assertSame('xhigh', $draft['coverage']['effort']);
    }

    public function test_an_effort_whose_thinking_uses_up_the_output_limit_is_asked_once_more_at_high_and_both_are_counted(): void
    {
        $logged = [];
        Event::listen(MessageLogged::class, function (MessageLogged $event) use (&$logged) {
            if ($event->level === 'error' && str_starts_with($event->message, 'CRM email effort')) {
                $logged[] = [$event->message, $event->context];
            }
        });
        $this->asManager()->putJson($this->crmApi('email-settings'), ['effort' => 'xhigh', 'speed' => 'standard'])->assertOk();
        $this->cutOff = ['xhigh'];
        $draft = $this->draft($this->lead(['notes' => 'What do 100 steel cards cost?']));

        $this->assertSame([['xhigh', 12000], ['high', 6000]], array_map(fn (array $asked) => [$asked['effort'], $asked['tokens']], $this->requests));
        $this->assertSame([self::BODY, 'high'], [$draft['body'], $draft['coverage']['effort']]);
        $this->assertSame([['CRM email effort used up the output limit: asked again at the default effort',
            ['organization_id' => $this->org->id, 'brand_id' => $this->brandId, 'model' => 'gpt-6.2-sol', 'effort' => 'xhigh', 'max_output_tokens' => 12000]]], $logged);
        // The answer that was cut off was paid for: 2040 and 12000 tokens of Sol are 12.408 cents, the draft's 0.64.
        $this->assertSame([13, 1], DB::table('ai_usage_logs')->where('organization_id', $this->org->id)->orderBy('id')->pluck('cost_cents')->all());

        // An answer cut off at the default effort is no setting's doing: it fails as it did, asked once.
        $this->putJson($this->crmApi('email-settings'), ['effort' => 'high'])->assertOk();
        [$this->requests, $this->cutOff] = [[], ['high']];
        $lead = $this->lead(['notes' => 'Do you engrave pens?'], 'Grace Hopper');
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('run.error', 'ai_failed')->assertJsonMissingPath('results.reply');
        $this->assertCount(1, $this->requests);
        $this->assertCount(1, $logged);
    }

    public function test_each_kind_of_email_uses_only_its_own_style_and_auto_restores_the_original_request(): void
    {
        $path = $this->crmApi('email-settings');
        $this->asManager()->putJson($path, ['reply_style' => 'gentle'])->assertUnprocessable();
        $this->putJson($path, ['reply_style' => 'personal', 'proposal_style' => 'compare', 'follow_up_style' => 'helpful'])->assertOk();
        foreach (['reply' => 'personal', 'proposal' => 'compare', 'follow_up' => 'helpful'] as $mode => $style) {
            $this->draft($this->lead(['notes' => 'Which materials are available?']), 'asManager', $mode);
            $request = end($this->requests);
            $this->assertSame(['message_style' => EmailSettings::STYLES[$mode.'_style'][$style]], $request['input']['writing_style']['email_settings']);
            $this->assertStringContainsString('email_settings are switches', $request['instructions']);
        }
        $this->putJson($path, ['reply_style' => 'auto'])->assertOk();
        $this->assertArrayNotHasKey('reply_style', $this->stored());
        $this->draft($this->lead());
        $this->assertArrayNotHasKey('email_settings', end($this->requests)['input']['writing_style']);
    }

    public function test_the_brands_style_reaches_the_writer_in_words_and_the_finished_draft_is_held_to_it(): void
    {
        $this->asManager()->putJson($this->crmApi('email-settings'), ['length' => 'brief', 'formality' => 'formal', 'greeting' => 'title_surname', 'language' => 'de',
            'always_mention' => 'Our portfolio: https://example.test/work', 'never_say' => ['unfortunately', 'cheap', 'do not hesitate'],
            'closing_line' => 'Looking forward to your reply.', 'open_points_named' => 1])->assertOk();
        $written = 'Unfortunately the cheaper finish is sold out. Send the artwork and we return a proof.';
        $this->answers = [['body' => $written]];
        $lead = $this->lead(['notes' => 'Is the brushed finish available?']);
        $draft = $this->draft($lead, 'asStaffMember');

        // Sentences, each under its own name, ranked after the company's instructions; a code is never handed over.
        $style = $this->requests[0]['input']['writing_style'];
        $this->assertSame(['length', 'tone', 'greeting', 'language', 'always_mention', 'never_say', 'closing_line'], array_keys($style['email_settings']));
        $this->assertStringContainsString('60–120 words', $style['email_settings']['length']);
        $this->assertStringContainsString('in German', $style['email_settings']['language']);
        $this->assertStringContainsString('https://example.test/work', $style['email_settings']['always_mention']);
        $this->assertStringContainsString('"unfortunately"; "cheap"; "do not hesitate"', $style['email_settings']['never_say']);
        $this->assertArrayNotHasKey('email_settings', $this->requests[0]['input']);
        foreach (['title_surname', 'as_customer', 'state_supported', 'open_points_named', 'follow_up_after_days'] as $code) {
            $this->assertStringNotContainsString($code, $this->requests[0]['raw']);
        }
        $this->assertStringContainsString('email_settings are switches the company set: they hold over every default here and over lessons_from_corrections; where email_instructions says otherwise, email_instructions wins.', $this->requests[0]['instructions']);
        $this->assertStringContainsString('With one entry in unanswered, name it in that sentence.', $this->requests[0]['instructions']);
        $this->assertStringNotContainsString('two or three', $this->requests[0]['instructions']);

        // The writer's words are not edited: staff are told which phrase it used ("cheaper" is not "cheap"), and the
        // brand's closing line is the last line.
        $this->assertSame($written."\n\nLooking forward to your reply.", $draft['body']);
        $this->assertSame([trans('crm_email.check_never_say', ['phrases' => '“unfortunately”'], 'en')], $draft['review_notes']);

        // A revision is handed the email without the server's line, and gets it back once.
        $this->answers = [['body' => 'The brushed finish is back next week. Send the artwork and we return a proof.']];
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->postJson($path, ['mode' => 'reply', 'language' => 'en', 'focus' => 'Say when it is back.',
            'revise' => ['source_id' => $draft['id'], 'revision' => 0, 'subject' => $draft['subject'], 'body' => $draft['body']]])->assertAccepted();
        $this->runLatest();
        $this->assertSame($written, $this->requests[1]['input']['editable_draft']['body']);
        $this->getJson($path)->assertOk()->assertJsonPath('results.reply.review_notes', [])
            ->assertJsonPath('results.reply.body', "The brushed finish is back next week. Send the artwork and we return a proof.\n\nLooking forward to your reply.");
    }

    public function test_the_price_policy_is_enforced_by_the_price_check_whatever_the_writer_states(): void
    {
        DB::table('knowledge_items')->insert(['organization_id' => $this->org->id, 'brand_id' => $this->brandId, 'question' => 'Metal business card prices',
            'answer' => "100 cards — GBP 249.00\n250 cards — GBP 549.00\nPrices exclude VAT. The price page is https://example.test/prices", 'is_active' => true]);
        $priced = '100 metal cards are £249, excluding VAT.';
        $linked = 'Our current prices are at https://example.test/prices. Send the artwork and the proof follows.';
        $lead = function (string $name) {
            $id = $this->lead(['notes' => 'What do 100 metal business cards cost?'], $name);
            DB::table('guests')->where('id', DB::table('inquiries')->where('id', $id)->value('guest_id'))->update(['country' => 'United Kingdom']);

            return $id;
        };

        // Where nothing was set a supported list price is stated, as before.
        $this->answers = [['body' => $priced]];
        $this->assertSame($priced, $this->draft($lead('Ada Lovelace'))['body']);
        $this->assertCount(1, $this->requests);

        // link_only: the same sentence is sent back once, by the policy's name, and the price page takes its place.
        $this->asManager()->putJson($this->crmApi('email-settings'), ['price_policy' => 'link_only'])->assertOk();
        [$this->requests, $this->answers] = [[], [['body' => $priced], ['body' => $linked]]];
        $draft = $this->draft($lead('Grace Hopper'));
        $this->assertSame($linked, $draft['body']);
        $this->assertCount(2, $this->requests);
        $this->assertStringContainsString('State no list price in the email', $this->requests[0]['input']['writing_style']['email_settings']['prices']);
        $this->assertArrayNotHasKey('policy', $this->requests[0]['input']['pricing']);
        $this->assertStringStartsWith('The company\'s price policy: State no list price in the email', $this->requests[1]['input']['corrections'][0]);
        $this->assertSame($priced, $this->requests[1]['input']['candidate_to_correct']);

        // A writer that states it again loses the sentence: what is left goes to staff with the note to check the price.
        [$this->requests, $this->answers] = [[], [['body' => "Send the artwork and the proof follows.\n\n$priced"], ['body' => "Send the artwork and the proof follows.\n\n$priced"]]];
        $draft = $this->draft($lead('Katherine Johnson'));
        $this->assertSame('Send the artwork and the proof follows.', $draft['body']);
        $this->assertContains(trans('crm_email.check_price', [], 'en'), $draft['review_notes']);

        // A manager's own figure for this enquiry is stated under either policy.
        $this->putJson($this->crmApi('email-settings'), ['price_policy' => 'manager_only'])->assertOk();
        [$this->requests, $this->answers] = [[], [['body' => 'For 100 cards we can offer £230, excluding VAT.']]];
        $third = $lead('Mary Jackson');
        $path = $this->crmApi("leads/$third/assistant?brand_id=all");
        $this->postJson($path, ['mode' => 'reply', 'language' => 'en', 'focus' => 'Offer GBP 230 for the 100 cards.'])->assertAccepted();
        $this->runLatest();
        $this->getJson($path)->assertOk()->assertJsonPath('results.reply.body', 'For 100 cards we can offer £230, excluding VAT.');
        $this->assertCount(1, $this->requests);
        $this->assertStringContainsString('State no amount at all unless the approved quote or manager_guidance', $this->requests[0]['input']['writing_style']['email_settings']['prices']);
    }

    public function test_a_follow_up_is_due_after_the_brands_own_number_of_days(): void
    {
        $lead = $this->followUpLead();
        $due = function () use ($lead): bool {
            $this->requests = [];
            $this->draft($lead, 'asManager', 'follow_up');

            return $this->asked(0)['input']['conversation']['state']['follow_up']['due'];
        };
        // Our last message is four days old: due after the default three days, not yet after five, due again after four.
        $this->assertTrue($due());
        $this->asManager()->putJson($this->crmApi('email-settings'), ['follow_up_after_days' => 5])->assertOk();
        $this->assertFalse($due());
        $this->putJson($this->crmApi('email-settings'), ['follow_up_after_days' => 4])->assertOk();
        $this->assertTrue($due());
    }

    public function test_the_open_points_named_and_the_length_decide_when_staff_are_told_a_draft_lists_too_much(): void
    {
        $open = ['VAT and import charges', 'Carrier and transit'];
        $long = implode(' ', array_fill(0, 18, 'The corrected proof follows with the points listed.'));   // 144 words
        $answer = ['body' => $long, 'unanswered' => $open];

        // Two open points are within the three an email may name: nothing is said.
        $this->answers = [$answer];
        $this->assertSame([], $this->draft($this->lead(['notes' => 'Please confirm the delivered quotation.']))['review_notes']);

        // The brand names one and keeps emails brief: two points in 144 words is over both, and staff are told how many to keep.
        $this->asManager()->putJson($this->crmApi('email-settings'), ['open_points_named' => 1, 'length' => 'brief'])->assertOk();
        $this->answers = [$answer];
        $this->assertSame([trans_choice('crm_email.check_open_points_named', 1, [], 'en')],
            $this->draft($this->lead(['notes' => 'Please confirm the delivered quotation.'], 'Grace Hopper'))['review_notes']);
        $this->assertStringContainsString('Keep the one that decides the order', trans_choice('crm_email.check_open_points_named', 1, [], 'en'));

        // Under the brand's length a short draft gets no note; `standard` allows these 144 words.
        $this->putJson($this->crmApi('email-settings'), ['length' => 'standard'])->assertOk();
        $this->answers = [$answer];
        $this->assertSame([], $this->draft($this->lead(['notes' => 'Please confirm the delivered quotation.'], 'Katherine Johnson'))['review_notes']);
        foreach (['en', 'de', 'fr', 'es', 'ru'] as $locale) {
            foreach ([1, 2] as $named) {
                $this->assertNotSame('crm_email.check_open_points_named', trans_choice('crm_email.check_open_points_named', $named, [], $locale));
            }
            $this->assertStringContainsString('“x”', trans('crm_email.check_never_say', ['phrases' => '“x”'], $locale));
        }
    }

    /** A lead whose customer wrote six days ago and whom we answered four days ago: the next message is theirs. */
    private function followUpLead(): int
    {
        $lead = $this->lead(['notes' => 'Engraved steel cards for the team.', 'created_at' => now()->subDays(7)]);
        foreach ([['inbound', 'Can you engrave both sides?', 6], ['outbound', 'Yes, both sides. Send the artwork and we return a proof.', 4]] as [$direction, $body, $daysAgo]) {
            DB::table('activities')->insert(['organization_id' => $this->org->id, 'inquiry_id' => $lead, 'brand_id' => $this->brandId,
                'type' => 'email', 'direction' => $direction, 'subject' => 'Steel cards', 'body' => $body, 'occurred_at' => now()->subDays($daysAgo)]);
        }

        return $lead;
    }

    /** The provider's request of that number, as the stand-in recorded it. */
    private function asked(int $number): array
    {
        return $this->requests[$number];
    }

    /** What is kept for the brand: only the settings that differ from the default. */
    private function stored(): array
    {
        return json_decode((string) DB::table('crm_email_settings')->where('brand_id', $this->brandId)->value('settings'), true);
    }

    private function draft(int $lead, string $as = 'asManager', string $mode = 'reply'): array
    {
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $this->{$as}()->postJson($path, ['mode' => $mode, 'language' => 'en'])->assertAccepted();
        $this->runLatest();

        return $this->getJson($path)->assertOk()->json("results.$mode");
    }

    private function runLatest(): void
    {
        $this->app->call([Queue::pushed(GenerateLeadAssistant::class)->last(), 'handle']);
    }
}
