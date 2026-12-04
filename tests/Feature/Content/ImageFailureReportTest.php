<?php

namespace Tests\Feature\Content;

use App\Jobs\RunContentWork;
use App\Models\ContentPlannerAiGeneration;
use App\Models\ContentPlannerVisualBrief;
use App\Models\ContentWork;
use App\Services\Content\ContentExecution;
use App\Services\Content\ContentRefused;
use App\Services\ContentPlanner\CalendarGenerationBudget;
use App\Services\ContentPlanner\ImageFailure;
use App\Services\ContentPlanner\ImageGenerationFailed;
use App\Services\ContentPlanner\ImageGenerationService;
use App\Services\ContentPlanner\ImageUsageTransport;
use App\Services\ContentVisualBriefService;
use GuzzleHttp\Client as GuzzleClient;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Psr7\Response;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Exceptions;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use OpenAI\Contracts\ClientContract;
use PHPUnit\Framework\Attributes\DataProvider;
use Psr\Http\Client\ClientInterface;
use Psr\Http\Message\RequestInterface;
use Psr\Http\Message\ResponseInterface;
use Tests\Concerns\SetsUpContentSchema;
use Tests\TestCase;

/**
 * A picture the provider did not make says why (Nightwatch #43, 2026-12-04: three failures that read only "Image
 * generation failed. Please try again.").
 *
 * Every case goes through the real SDK over the service's own HTTP seam, so the exception classified is the one the
 * SDK builds from that answer; nothing here reaches the provider. The shapes are the provider's own: the 400 of an
 * invalid value was read from it on 2026-12-04, the others are as it documents them.
 */
class ImageFailureReportTest extends TestCase
{
    use DatabaseTransactions, SetsUpContentSchema;

    /** What a description holds that no report may repeat. */
    private const SCENE = 'PRIVATE_SCENE a guest named Anna Example on the terrace at dusk';

    /** A key in the form the provider's own 401 repeats it. Not a real one. */
    private const KEY_ECHO = 'sk-proj-PRIVATEKEYTAIL';

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpContent();
        if (! Schema::hasTable('content_work')) {
            (require database_path('migrations/2026_11_13_110000_create_content_work.php'))->up();
        }
        Http::preventStrayRequests();
        Queue::fake();
        Storage::fake('public');
        config(['filesystems.media_disk' => 'public', 'openai.api_key' => 'test-only', 'openai.image_fallback_model' => '']);
    }

    /**
     * The provider's answers, and what each is taken for: kind, the code the person's screen words, the status of
     * the synchronous endpoint, and what the report's sentence must name.
     *
     * @return array<string, array{0: int|string, 1: array<string, mixed>|string, 2: string, 3: string, 4: int, 5: list<string>}>
     */
    public static function failures(): array
    {
        $error = fn (string $message, ?string $type, ?string $code) => ['error' => ['message' => $message, 'type' => $type, 'param' => null, 'code' => $code]];

        return [
            'the description is refused (current models)' => [400, $error('Your request was rejected by the safety system. If you believe this is an error, contact us and include the request ID req_PRIVATE_SENTINEL.', 'image_generation_user_error', 'moderation_blocked'), 'refused', 'image_refused', 422, []],
            'the description is refused (the older shape)' => [400, $error('Your request was rejected as a result of our safety system. PRIVATE_SENTINEL', 'invalid_request_error', 'content_policy_violation'), 'refused', 'image_refused', 422, []],
            'the description is refused, said in words only' => [400, $error('This request violates our content policy. PRIVATE_SENTINEL', 'invalid_request_error', null), 'refused', 'image_refused', 422, []],
            'too many requests' => [429, $error('Rate limit reached for images per minute in organization org-PRIVATE_SENTINEL. Limit: 5/1min.', 'requests', 'rate_limit_exceeded'), 'rate_limited', 'image_busy', 502, ['OpenAI\Exceptions\RateLimitException', 'HTTP 429', 'type requests', 'code rate_limit_exceeded']],
            'the quota is used up' => [429, $error('You exceeded your current quota, please check your plan and billing details. PRIVATE_SENTINEL', 'insufficient_quota', 'insufficient_quota'), 'billing', 'image_setup', 502, ['HTTP 429', 'code insufficient_quota']],
            'the billing limit is reached' => [400, $error('Billing hard limit has been reached. PRIVATE_SENTINEL', 'image_generation_user_error', 'billing_hard_limit_reached'), 'billing', 'image_setup', 502, ['OpenAI\Exceptions\ErrorException', 'HTTP 400', 'code billing_hard_limit_reached']],
            'the provider fails' => [500, $error('The server had an error processing your request. Sorry about that! PRIVATE_SENTINEL', 'server_error', null), 'provider_error', 'image_provider', 502, ['OpenAI\Exceptions\ServerException', 'HTTP 500', 'type server_error']],
            'a gateway in front of the provider fails' => [502, '<html><body>502 Bad Gateway PRIVATE_SENTINEL</body></html>', 'provider_error', 'image_provider', 502, ['OpenAI\Exceptions\ServerException', 'HTTP 502']],
            'the provider is overloaded' => [503, $error('The engine is currently overloaded, please try again later. PRIVATE_SENTINEL', 'server_error', null), 'provider_error', 'image_provider', 502, ['HTTP 503']],
            'the key is refused' => [401, $error('Incorrect API key provided: ' . self::KEY_ECHO . '. You can find your API key at the provider. PRIVATE_SENTINEL', 'invalid_request_error', 'invalid_api_key'), 'access', 'image_setup', 502, ['HTTP 401', 'code invalid_api_key']],
            'the organisation is not verified' => [403, $error('Your organization must be verified to use the model. PRIVATE_SENTINEL', 'invalid_request_error', null), 'access', 'image_setup', 502, ['HTTP 403']],
            'the model is not known' => [400, $error("The model 'PRIVATE_SENTINEL' does not exist.", 'image_generation_user_error', 'invalid_value'), 'access', 'image_setup', 502, ['HTTP 400', 'type image_generation_user_error', 'code invalid_value']],
            'a value of ours is refused' => [400, $error("Invalid size 'PRIVATE_SENTINEL'. Width and height must both be divisible by 16.", 'image_generation_user_error', 'invalid_value'), 'invalid_request', 'ai_failed', 502, ['HTTP 400', 'type image_generation_user_error', 'code invalid_value']],
            'the description comes back in the refusal' => [400, $error('Invalid prompt: ' . self::SCENE . ' PRIVATE_SENTINEL', 'invalid_request_error', 'invalid_prompt'), 'invalid_request', 'ai_failed', 502, ['HTTP 400', 'code invalid_prompt']],
            'no answer in time' => ['timeout', 'cURL error 28: Operation timed out after 30001 milliseconds with 0 bytes received (see https://curl.haxx.se/libcurl/c/libcurl-errors.html) for https://api.openai.com/v1/images/generations', 'timeout', 'image_timeout', 502, ['OpenAI\Exceptions\TransporterException', 'code curl_28']],
            'the connection fails' => ['connect', 'cURL error 6: Could not resolve host: api.openai.com', 'network', 'image_provider', 502, ['OpenAI\Exceptions\TransporterException', 'code curl_6']],
            'an answer without a picture' => [200, ['created' => 1, 'data' => []], 'provider_error', 'image_provider', 502, ['UnexpectedValueException']],
            'an answer that is no JSON' => [200, 'PRIVATE_SENTINEL not json', 'provider_error', 'image_provider', 502, ['OpenAI\Exceptions\UnserializableResponse', 'HTTP 200']],
        ];
    }

    #[DataProvider('failures')]
    public function test_a_queued_picture_that_fails_says_which_kind_where_it_is_reported(int|string $status, array|string $body, string $kind, string $code, int $http, array $named): void
    {
        Exceptions::fake();
        Log::spy();
        $post = $this->makePost();
        ContentPlannerVisualBrief::create(['post_id' => $post->id, 'scene' => self::SCENE]);
        $id = $this->asManager()->postJson($this->api('work'), ['action' => 'image', 'post_id' => $post->id, 'request_key' => 'picture', 'instructions' => 'PRIVATE_GUIDANCE'])
            ->assertStatus(202)->json('work.id');
        $transport = $this->provider($status, $body);

        (new RunContentWork($id))->handle();

        $this->assertSame(1, $transport->calls, 'one request, never a second try');
        $work = ContentWork::findOrFail($id);
        $this->assertSame(['failed', $code], [$work->status, $work->error]);
        $brief = $post->fresh()->visualBrief;
        $this->assertSame(['failed', $code], [$brief->image_status, $brief->image_error]);
        $this->assertSame('error', ContentPlannerAiGeneration::latest('id')->firstOrFail()->status);

        // What the person's screen is answered: our code, none of the provider's words.
        $this->getJson($this->api("work/{$id}"))->assertOk()->assertJsonPath('work.error', $code)
            ->assertDontSee('PRIVATE_')->assertDontSee('safety system');
        $this->getJson($this->api("posts/{$post->id}"))->assertOk()->assertJsonPath('post.visual_brief.image_error', 'ai_failed');

        $line = $this->saidInTheLog($kind === ImageFailure::REFUSED ? 'info' : 'warning');
        $this->assertStringContainsString("kind={$kind} ", $line);
        $this->assertMatchesRegularExpression('/ seconds=\d+(\.\d)? /', $line);
        $this->assertNothingPrivate($line);

        if ($kind === ImageFailure::REFUSED) {
            // The person's to change, not a fault of the application: no issue is opened.
            Exceptions::assertNothingReported();

            return;
        }
        Exceptions::assertReported(function (ImageGenerationFailed $e) use ($kind, $named) {
            $this->assertStringStartsWith("Image generation failed: {$kind} (", $e->getMessage());
            foreach ($named as $part) {
                $this->assertStringContainsString($part, $e->getMessage());
            }
            $this->assertNothingPrivate($e->getMessage());
            $this->assertStringNotContainsString('PRIVATE_SENTINEL', $e->getMessage(), 'the provider\'s sentence changes with every request: it is for the log line');
            $this->assertNothingPrivate(json_encode($e->context()));
            $this->assertSame($kind, $e->context()['content_image']['kind']);
            $this->assertNotNull($e->getPrevious(), 'the provider\'s own exception stays with the report, for the log');

            return true;
        });
        Exceptions::assertReportedCount(1);
    }

    #[DataProvider('failures')]
    public function test_the_synchronous_endpoint_answers_the_same_code_in_our_words(int|string $status, array|string $body, string $kind, string $code, int $http, array $named): void
    {
        Exceptions::fake();
        $post = $this->makePost();
        ContentPlannerVisualBrief::create(['post_id' => $post->id, 'scene' => self::SCENE]);
        $this->provider($status, $body);

        $answer = $this->asManager()->postJson($this->api("posts/{$post->id}/image"))->assertStatus($http)->assertJsonPath('error', $code);

        $this->assertNothingPrivate($answer->getContent());
        $this->assertStringNotContainsString('safety system', $answer->getContent());
        // The answer itself passes the handler too (a ContentRefused, which reports nothing): count the reports of a failure.
        $reports = 0;
        Exceptions::assertNotReported(function (ImageGenerationFailed $e) use (&$reports, $kind) {
            $reports++;

            return $e->failure->kind !== $kind;
        });
        $this->assertSame($kind === ImageFailure::REFUSED ? 0 : 1, $reports);
    }

    public function test_a_failure_nobody_foresaw_is_reported_by_its_class_and_answered_as_before(): void
    {
        Exceptions::fake();
        $post = $this->makePost();
        ContentPlannerVisualBrief::create(['post_id' => $post->id, 'scene' => self::SCENE]);
        $this->provider('throw', 'PRIVATE_SENTINEL something else');

        try {
            app(ImageGenerationService::class)->generateForPost($post);
            $this->fail('the picture was not made');
        } catch (ContentRefused $e) {
            $this->assertSame(['ai_failed', 502], [$e->errorCode, $e->status]);
        }
        Exceptions::assertReported(fn (ImageGenerationFailed $e) => $e->getMessage() === 'Image generation failed: unknown (LogicException)');
    }

    public function test_a_refusal_of_ours_is_passed_on_untouched_and_never_reported(): void
    {
        Exceptions::fake();
        config(['openai.image_model' => 'PRIVATE_UNPRICED']);
        $post = $this->makePost();
        ContentPlannerVisualBrief::create(['post_id' => $post->id, 'scene' => self::SCENE]);
        $transport = $this->provider(200, []);

        try {
            app(ImageGenerationService::class)->generateForPost($post);
            $this->fail('an unpriced model is refused');
        } catch (ContentRefused $e) {
            $this->assertSame('ai_model_unpriced', $e->errorCode);
        }
        $this->assertSame(0, $transport->calls);
        Exceptions::assertNothingReported();
    }

    /**
     * The cause of #43. The service's constructor had an optional `ClientContract`; the container fills an optional
     * argument whose class is bound, and the OpenAI package binds that one to the shared client with its 30 seconds.
     * So the service's own client — up to 90 seconds on the queue, and the usage transport — was never built, and a
     * picture that took longer than 30 seconds failed.
     */
    public function test_the_container_hands_the_service_no_client_so_its_own_limit_is_the_one_used(): void
    {
        $this->assertTrue($this->app->bound(ClientContract::class), 'the OpenAI package binds the shared client');
        $this->assertFalse($this->app->bound(ClientInterface::class), 'a bound PSR client would be handed to the service as its transport');
        $this->assertSame(30, (int) config('openai.request_timeout'), 'the shared client\'s limit, too short for a picture');

        $service = $this->app->make(ImageGenerationService::class);
        $this->assertNull((new \ReflectionProperty($service, 'client'))->getValue($service));
        $this->assertNull((new \ReflectionProperty($service, 'http'))->getValue($service));

        $timeout = function () use ($service): float {
            $client = (new \ReflectionMethod($service, 'client'))->invoke($service);
            $transporter = (new \ReflectionProperty($client, 'transporter'))->getValue($client);
            $outer = (new \ReflectionProperty($transporter, 'client'))->getValue($transporter);
            $this->assertInstanceOf(ImageUsageTransport::class, $outer);
            $inner = (new \ReflectionProperty($outer, 'http'))->getValue($outer);
            $this->assertInstanceOf(GuzzleClient::class, $inner);

            return (float) $inner->getConfig('timeout');
        };

        // Queued work: 100 seconds in all, at most 90 for one request.
        $queued = new ContentExecution($this->org->id, $this->brandId, $this->manager->id, false, null, new CalendarGenerationBudget(null, 100));
        $seconds = $queued->run($timeout);
        $this->assertGreaterThan(80, $seconds);
        $this->assertLessThanOrEqual(90, $seconds);

        // A synchronous request: 45 seconds, below the platform's own limit for a request.
        $seconds = $timeout();
        $this->assertGreaterThan(30, $seconds);
        $this->assertLessThanOrEqual(45, $seconds);
    }

    /** The provider, played: one answer for the service's own transport, wherever the container makes the service. */
    private function provider(int|string $status, array|string $body): object
    {
        $transport = new class($status, $body) implements ClientInterface
        {
            public int $calls = 0;

            public function __construct(private int|string $status, private array|string $body) {}

            public function sendRequest(RequestInterface $request): ResponseInterface
            {
                $this->calls++;
                if ($this->status === 'timeout') {
                    throw new ConnectException((string) $this->body, $request, null, ['errno' => 28]);
                }
                if ($this->status === 'connect') {
                    throw new ConnectException((string) $this->body, $request, null, ['errno' => 6]);
                }
                if ($this->status === 'throw') {
                    throw new \LogicException((string) $this->body);
                }
                $json = is_array($this->body);

                return new Response((int) $this->status, ['Content-Type' => $json ? 'application/json' : 'text/html'], $json ? json_encode($this->body) : $this->body);
            }
        };
        $this->app->bind(ImageGenerationService::class, fn ($app) => new ImageGenerationService($app->make(ContentVisualBriefService::class), $transport));

        return $transport;
    }

    /** The one line the service wrote about the failure, at the level given. */
    private function saidInTheLog(string $level): string
    {
        $found = null;
        Log::shouldHaveReceived($level)->withArgs(function ($line, $context = []) use (&$found) {
            if (! is_string($line) || ! str_starts_with($line, 'Content image failed: ')) {
                return false;
            }
            $found = $line . ' ' . json_encode($context);

            return true;
        })->once();

        return (string) $found;
    }

    private function assertNothingPrivate(string $text): void
    {
        foreach (['PRIVATE_SCENE', 'Anna Example', 'PRIVATE_GUIDANCE', 'PRIVATEKEYTAIL', 'test-only'] as $private) {
            $this->assertStringNotContainsString($private, $text);
        }
    }
}
