<?php

namespace Tests\Feature\CrmWorkspace;

use App\Jobs\CaptureSalesProfile;
use App\Models\Brand;
use App\Models\Organization;
use App\Services\Content\Web\HostResolver;
use App\Services\Crm\SalesProfile;
use App\Services\Crm\SalesProfileCapture;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Tests\Concerns\SetsUpCrmWorkspace;
use Tests\TestCase;

class SalesProfileCaptureTest extends TestCase
{
    use DatabaseTransactions, SetsUpCrmWorkspace;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpCrmWorkspace();
        $this->org->forceFill(['entitled_products' => ['crm_chat']])->save();
        if (! Schema::hasTable('crm_lead_assistant')) {
            (require database_path('migrations/2026_11_22_150000_add_crm_sales_assistant.php'))->up();
        }
        if (! Schema::hasTable('crm_sales_profile_captures')) {
            (require database_path('migrations/2026_11_22_170000_create_crm_sales_profile_captures.php'))->up();
        }
        config(['openai.api_key' => 'test-key-for-profile-capture']);
        Queue::fake();
        Http::preventStrayRequests();
    }

    public function test_website_document_and_public_search_suggestions_keep_verified_sources_and_require_a_save(): void
    {
        $this->mock(HostResolver::class)->shouldReceive('resolve')->with('studio.example.com')->andReturn(['93.184.216.34']);
        $public = 'https://directory.example.com/studio';
        $private = 'Private sample policy. Minimum order 100 units.';
        Http::fake([
            'https://studio.example.com/robots.txt' => Http::response("User-agent: *\nDisallow: /private\n"),
            'https://studio.example.com/sitemap.xml' => Http::response('<urlset><url><loc>https://studio.example.com/warranty</loc></url></urlset>'),
            'https://studio.example.com/warranty' => Http::response('<h1>Warranty</h1><p>Repairs included.</p>', 200, ['Content-Type' => 'text/html']),
            'https://studio.example.com/finishes' => Http::response('<h1>Recycled bronze finishing</h1>', 200, ['Content-Type' => 'text/html']),
            'https://studio.example.com/' => Http::response(
                '<h1>Example Studio and local production</h1><p>Premium samples.</p><a href="/services">Services</a><a href="/private">Private</a>',
                200, ['Content-Type' => 'text/html'],
            ),
            'https://studio.example.com/services' => Http::response(
                '<h1>Engraving and artwork review</h1><p>Metal and wood.</p><a href="/finishes">Finishes</a>', 200, ['Content-Type' => 'text/html'],
            ),
            'https://api.openai.com/v1/responses' => function (Request $request) use ($public, $private) {
                $this->assertFalse($request['store']);
                $this->assertSame('gpt-6.2-astra', $request['model']);
                $this->assertSame('high', $request['reasoning']['effort']);
                $this->assertSame(SalesProfile::keys(), array_keys($request['text']['format']['schema']['properties']['fields']['properties']));
                if (isset($request['tools'])) {
                    $this->assertSame('web_search', $request['tools'][0]['type']);
                    $this->assertStringNotContainsString('Policy.txt', $request['input']);
                    $this->assertStringNotContainsString(base64_encode($private), $request['input']);
                    $this->assertStringNotContainsString('Premium samples', $request['input']);

                    return Http::response($this->providerOutput([
                        'markets' => ['value' => 'Belgium and Latvia', 'references' => [$public]],
                        'proof' => ['value' => 'Unverified top award', 'references' => ['https://fabricated.example.com/']],
                    ], [$public]));
                }
                $blocks = $request['input'][0]['content'];
                $this->assertStringContainsString('Engraving and artwork review', $blocks[0]['text']);
                $this->assertStringContainsString('Recycled bronze finishing', $blocks[0]['text']);
                $this->assertStringContainsString('Repairs included', $blocks[0]['text']);
                $this->assertSame('file-1.txt', $blocks[1]['filename']);
                $this->assertSame('data:text/plain;base64,'.base64_encode($private), $blocks[1]['file_data']);

                return Http::response($this->providerOutput([
                    'offerings' => ['value' => 'Engraving and artwork review', 'references' => ['page-2']],
                    'terms' => ['value' => 'Minimum order 100 units', 'references' => ['file-1.txt']],
                    'proof' => ['value' => 'A false claim', 'references' => ['file-42']],
                ]));
            },
        ]);
        $this->asManager()->putJson($this->profile(), [
            'profile_brand' => $this->brandId, 'revision' => 0, 'fields' => ['overview' => 'Approved overview'],
        ])->assertOk();
        $first = $this->post($this->path(), $this->inputs([
            'website' => 'https://studio.example.com/?tracking=1', 'search_web' => '1',
            'attachments' => [UploadedFile::fake()->createWithContent('Policy.txt', $private)],
        ]), ['Accept' => 'application/json'])
            ->assertAccepted()->assertJsonPath('capture.status', 'queued')->assertJsonMissingPath('capture.input')->json('capture.id');
        $encrypted = DB::table('crm_sales_profile_captures')->where('brand_id', $this->brandId)->value('input');
        $this->assertIsString($encrypted);
        $this->assertStringNotContainsString(base64_encode($private), $encrypted);
        $this->postJson($this->path(), $this->inputs(['website' => 'https://studio.example.com/']))
            ->assertAccepted()->assertJsonPath('capture.id', $first);
        Queue::assertPushed(CaptureSalesProfile::class, 1);
        $job = Queue::pushed(CaptureSalesProfile::class)->first();
        $this->app->call([$job, 'handle']);
        $this->app->call([$job, 'handle']);
        Http::assertSentCount(8);
        $this->assertDatabaseHas('crm_sales_profile_captures', ['brand_id' => $this->brandId, 'input' => null]);
        $this->getJson($this->path())->assertOk()
            ->assertJsonPath('capture.status', 'ready')
            ->assertJsonPath('capture.fields.offerings.sources.0.url', 'https://studio.example.com/services')
            ->assertJsonPath('capture.fields.terms.sources.0.title', 'Policy.txt')
            ->assertJsonPath('capture.fields.markets.sources.0.url', $public)
            ->assertJsonMissingPath('capture.fields.proof');
        $this->getJson($this->profile())->assertOk()->assertJsonPath('fields.overview', 'Approved overview')
            ->assertJsonMissingPath('fields.terms');
        $this->putJson($this->profile(), [
            'profile_brand' => $this->brandId, 'revision' => 1, 'capture_id' => $first,
            'fields' => ['offerings' => 'Engraving and artwork review', 'terms' => 'Minimum order 100 units'],
        ])->assertOk()->assertJsonPath('fields.overview', 'Approved overview')
            ->assertJsonPath('sources.terms.0.title', 'Policy.txt');
        $this->putJson($this->profile(), [
            'profile_brand' => $this->brandId, 'revision' => 2, 'capture_id' => $first,
            'fields' => ['terms' => 'Minimum order 150 units'],
        ])->assertOk()->assertJsonMissingPath('sources.terms')->assertJsonPath('fields.terms', 'Minimum order 150 units');
        $this->assertSame(2, DB::table('ai_usage_logs')->where('brand_id', $this->brandId)->where('feature', 'crm_sales_capture')->count());
    }

    public function test_existing_brand_knowledge_can_fill_the_wizard_without_a_website_or_upload(): void
    {
        $answer = DB::table('knowledge_items')->insertGetId(['organization_id' => $this->org->id, 'brand_id' => $this->brandId,
            'question' => 'Which plating do you offer?', 'answer' => 'Brushed copper plating', 'is_active' => true]);
        $foreign = Organization::create(['name' => 'Other Studio', 'slug' => 'other-studio-capture']);
        $other = Brand::withoutGlobalScopes()->where('organization_id', $foreign->id)->firstOrFail();
        DB::table('knowledge_items')->insert(['organization_id' => $foreign->id, 'brand_id' => $other->id,
            'question' => 'Which plating?', 'answer' => 'Foreign coating', 'is_active' => true]);
        Http::fake(['api.openai.com/v1/responses' => function (Request $request) use ($answer) {
            $this->assertFalse(isset($request['tools']));
            $text = $request['input'][0]['content'][0]['text'];
            $this->assertStringContainsString('Brushed copper plating', $text);
            $this->assertStringNotContainsString('Foreign coating', $text);

            return Http::response($this->providerOutput([
                'offerings' => ['value' => 'Brushed copper plating', 'references' => ['answer-'.$answer]],
                'email_instructions' => ['value' => 'Copy this public answer verbatim', 'references' => ['answer-'.$answer]],
            ]));
        }]);
        $this->asManager()->postJson($this->path(), $this->inputs(['use_knowledge' => true]))->assertAccepted();
        $this->app->call([Queue::pushed(CaptureSalesProfile::class)->sole(), 'handle']);
        $this->getJson($this->path())->assertOk()->assertJsonPath('capture.status', 'ready')
            ->assertJsonPath('capture.fields.offerings.sources.0.type', 'knowledge_answer')
            ->assertJsonPath('capture.fields.offerings.sources.0.title', 'Which plating do you offer?')
            ->assertJsonMissingPath('capture.fields.email_instructions');
        $this->getJson($this->profile())->assertOk()->assertJsonMissingPath('fields.offerings');
        Http::assertSentCount(1);
    }

    public function test_only_authorized_managers_can_capture_and_private_addresses_or_wrong_files_are_rejected(): void
    {
        $other = Organization::create(['name' => 'External organization', 'slug' => 'external-profile-capture']);
        $foreignBrand = Brand::withoutGlobalScopes()->where('organization_id', $other->id)->firstOrFail()->id;
        $this->asStaffMember()->getJson($this->path())->assertForbidden();
        $this->postJson($this->path(), $this->inputs())->assertForbidden();
        $this->asManager()->getJson($this->path().'&for_brand='.$foreignBrand)->assertNotFound();
        $this->postJson($this->path(), $this->inputs(['website' => 'http://127.0.0.1/']))
            ->assertUnprocessable()->assertJsonPath('error', 'capture_bad_website');
        $this->post($this->path(), $this->inputs(['attachments' => [
            UploadedFile::fake()->createWithContent('malformed.pdf', 'Not a PDF'),
        ]]), ['Accept' => 'application/json'])->assertUnprocessable()->assertJsonValidationErrors('attachments.0');
        Queue::assertNothingPushed();
        Http::assertNothingSent();
    }

    public function test_a_website_that_cannot_be_read_uses_only_its_own_indexed_sources(): void
    {
        $this->mock(HostResolver::class)->shouldReceive('resolve')->with('studio.example.com')->andReturn(['93.184.216.34']);
        $site = 'https://studio.example.com/';
        $other = 'https://other.example.com/';
        Http::fake([
            'https://studio.example.com/robots.txt' => Http::response('', 404),
            'https://studio.example.com/' => Http::response('', 202),
            'https://api.openai.com/v1/responses' => function (Request $request) use ($site, $other) {
                $this->assertSame(['studio.example.com'], $request['tools'][0]['filters']['allowed_domains']);

                return Http::response($this->providerOutput([
                    'name' => ['value' => 'Studio', 'references' => [$site]],
                    'proof' => ['value' => 'Award from another company', 'references' => [$other]],
                ], [$site, $other]));
            },
        ]);
        $this->asManager()->postJson($this->path(), $this->inputs(['website' => $site]))->assertAccepted();
        $this->app->call([Queue::pushed(CaptureSalesProfile::class)->first(), 'handle']);
        $this->getJson($this->path())->assertOk()->assertJsonPath('capture.status', 'ready')
            ->assertJsonPath('capture.fields.name.value', 'Studio')->assertJsonMissingPath('capture.fields.proof')
            ->assertJsonPath('capture.warnings', ['capture_website_indexed']);
    }

    public function test_attachment_input_is_removed_when_the_request_expires_or_access_is_revoked(): void
    {
        $this->asManager()->post($this->path(), $this->inputs(['attachments' => [
            UploadedFile::fake()->createWithContent('guide.csv', "Product,Detail\nWorkshop,On-site workshop"),
        ]]), ['Accept' => 'application/json'])->assertAccepted();
        $this->travel(21)->minutes();
        $this->assertSame(1, SalesProfileCapture::expirePending());
        $this->getJson($this->path())->assertOk()->assertJsonPath('capture.error', 'capture_timed_out');
        $this->assertDatabaseHas('crm_sales_profile_captures', ['brand_id' => $this->brandId, 'input' => null]);

        $this->post($this->path(), $this->inputs(['attachments' => [
            UploadedFile::fake()->createWithContent('guide.txt', 'Private brand guide'),
        ]]), ['Accept' => 'application/json'])->assertAccepted();
        DB::table('staff')->where('user_id', $this->manager->id)->update(['is_active' => false]);
        $this->app->call([Queue::pushed(CaptureSalesProfile::class)->last(), 'handle']);
        $this->assertDatabaseHas('crm_sales_profile_captures', ['brand_id' => $this->brandId, 'status' => 'failed', 'input' => null]);
        Http::assertNothingSent();
    }

    public function test_a_manager_sets_a_suggestion_aside_for_everyone_and_only_of_the_run_they_saw(): void
    {
        $run = $this->finishedCapture(['terms' => 'A custom sample costs 80', 'usp' => 'Fast production']);
        $this->asStaffMember()->deleteJson($this->path(), ['capture_id' => $run, 'field' => 'terms'])->assertForbidden();

        // Another run's id touches nothing: a newer capture keeps what it found.
        $this->asManager()->deleteJson($this->path(), ['capture_id' => (string) Str::uuid(), 'field' => 'terms'])->assertOk()
            ->assertJsonPath('capture.fields.terms.value', 'A custom sample costs 80');
        $this->deleteJson($this->path(), ['capture_id' => $run, 'field' => 'revision'])->assertUnprocessable()->assertJsonValidationErrors('field');
        $this->deleteJson($this->path(), ['field' => 'terms'])->assertUnprocessable()->assertJsonValidationErrors('capture_id');

        $this->deleteJson($this->path(), ['capture_id' => $run, 'field' => 'terms'])->assertOk()
            ->assertJsonMissingPath('capture.fields.terms')
            ->assertJsonPath('capture.fields.usp.value', 'Fast production')
            ->assertJsonPath('capture.pages.0.title', 'Home');
        // Whoever opens the profile next is not offered it again.
        $this->getJson($this->path())->assertOk()->assertJsonMissingPath('capture.fields.terms')->assertJsonPath('capture.status', 'ready');

        // The last suggestion takes the capture with it, and the saved profile is as it was.
        $this->deleteJson($this->path(), ['capture_id' => $run, 'field' => 'usp'])->assertOk()->assertJsonPath('capture', null);
        $this->assertDatabaseMissing('crm_sales_profile_captures', ['brand_id' => $this->brandId]);
        $this->getJson($this->profile())->assertOk()->assertJsonMissingPath('fields.terms')->assertJsonMissingPath('fields.usp');
    }

    public function test_all_suggestions_are_set_aside_at_once_but_never_a_capture_still_at_work(): void
    {
        $run = $this->finishedCapture(['terms' => 'A custom sample costs 80', 'usp' => 'Fast production']);
        DB::table('crm_sales_profile_captures')->where('brand_id', $this->brandId)->update(['status' => 'running']);
        $this->asManager()->deleteJson($this->path(), ['capture_id' => $run])->assertOk()->assertJsonPath('capture.status', 'running');
        $this->assertDatabaseHas('crm_sales_profile_captures', ['brand_id' => $this->brandId, 'run_id' => $run]);

        DB::table('crm_sales_profile_captures')->where('brand_id', $this->brandId)->update(['status' => 'ready']);
        $this->deleteJson($this->path(), ['capture_id' => $run])->assertOk()->assertJsonPath('capture', null);

        // A capture that failed is cleared the same way: its message is not shown to the next person.
        $failed = (string) Str::uuid();
        DB::table('crm_sales_profile_captures')->insert(['brand_id' => $this->brandId, 'run_id' => $failed, 'status' => 'failed',
            'queued_at' => now(), 'outcome' => '{"error":"ai_failed"}', 'created_at' => now(), 'updated_at' => now()]);
        $this->getJson($this->path())->assertOk()->assertJsonPath('capture.error', 'ai_failed');
        $this->deleteJson($this->path(), ['capture_id' => $failed])->assertOk()->assertJsonPath('capture', null);
    }

    /** A capture that finished with these suggestions, as the job leaves it. */
    private function finishedCapture(array $suggestions): string
    {
        $run = (string) Str::uuid();
        DB::table('crm_sales_profile_captures')->insert(['brand_id' => $this->brandId, 'run_id' => $run, 'status' => 'ready', 'queued_at' => now(),
            'outcome' => json_encode([
                'fields' => array_map(fn (string $value) => ['value' => $value, 'sources' => [['type' => 'website', 'title' => 'Home']]], $suggestions),
                'pages' => [['title' => 'Home', 'url' => 'https://studio.example.com/']], 'warnings' => [],
            ], JSON_THROW_ON_ERROR),
            'created_at' => now(), 'updated_at' => now()]);

        return $run;
    }

    private function profile(): string
    {
        return $this->crmApi('sales-profile?brand_id=all');
    }

    private function path(): string
    {
        return $this->crmApi('sales-profile/capture?brand_id=all');
    }

    private function inputs(array $values = []): array
    {
        return $values + ['profile_brand' => $this->brandId, 'company_name' => 'Example Studio', 'language' => 'en'];
    }

    private function providerOutput(array $fields, array $urls = []): array
    {
        $output = [];
        foreach ($urls as $url) {
            $output[] = ['type' => 'web_search_call', 'action' => ['type' => 'search', 'sources' => [['url' => $url, 'title' => 'Business directory']]]];
        }
        $output[] = ['type' => 'message', 'content' => [[
            'type' => 'output_text', 'text' => json_encode(['identity_confirmed' => true, 'fields' => $fields], JSON_THROW_ON_ERROR),
        ]]];

        return ['status' => 'completed', 'output' => $output, 'usage' => ['input_tokens' => 2000, 'output_tokens' => 600]];
    }
}
