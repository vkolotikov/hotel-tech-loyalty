<?php

namespace Tests\Unit\Content;

use App\Services\ContentPlanner\CalendarGenerationException;
use App\Services\ContentPlanner\ImageFailure;
use GuzzleHttp\Exception\ClientException;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Psr7\Request;
use GuzzleHttp\Psr7\Response;
use OpenAI\Exceptions\ErrorException;
use PHPUnit\Framework\TestCase;

/**
 * The reading of a failed picture, without the provider or a database (the provider's own answers, through the SDK:
 * tests/Feature/Content/ImageFailureReportTest).
 */
class ImageFailureTest extends TestCase
{
    public function test_the_providers_sentence_is_kept_for_the_log_without_a_key_a_token_an_address_or_the_description(): void
    {
        $description = 'A quiet terrace at dusk for Anna Example, soft light, two chairs, a view of the lake.';
        $said = "Incorrect API key provided: sk-proj-abcd****wxyz.\nAuthorization: Bearer abc.def-123 was sent for owner@example.com with prompt \"{$description}\" "
            . str_repeat('and more ', 60);

        $failure = ImageFailure::of(new ErrorException(['message' => $said, 'type' => 'invalid_request_error', 'code' => 'invalid_api_key'], new Response(401)), $description, 1.234);

        $this->assertSame('access', $failure->kind);
        $this->assertSame(1.2, $failure->seconds);
        $this->assertStringContainsString('sk-[removed]', $failure->message);
        foreach (['abcd', 'wxyz', 'abc.def-123', 'owner@example.com', 'Anna Example', "\n", '"'] as $gone) {
            $this->assertStringNotContainsString($gone, $failure->message);
        }
        $this->assertLessThanOrEqual(ImageFailure::MESSAGE_LENGTH + 1, mb_strlen($failure->message));
        $this->assertStringNotContainsString('Anna Example', $failure->line('gpt-image-2.6-sunburst'));
        $this->assertStringNotContainsString('Incorrect API key', $failure->summary(), 'the report names the kind, never the sentence');
    }

    public function test_a_description_repeated_only_in_part_is_cut_from_where_it_starts(): void
    {
        $description = 'A quiet terrace at dusk for Anna Example, soft light, two chairs, a view of the lake. Avoid: no watermarks.';
        $failure = ImageFailure::of(new \RuntimeException('Rejected: A quiet terrace at dusk for Anna Example, soft light, two…'), $description);

        $this->assertSame('Rejected: [description]', $failure->message);
    }

    public function test_a_type_or_a_code_that_is_not_one_short_word_is_not_repeated(): void
    {
        $failure = ImageFailure::of(new ErrorException(['message' => 'No.', 'type' => 'two words', 'code' => str_repeat('x', 80)], new Response(400)));

        $this->assertSame([null, null], [$failure->type, $failure->code]);
        $this->assertSame('Image generation failed: invalid_request (OpenAI\Exceptions\ErrorException; HTTP 400)', $failure->summary());
        $this->assertSame('ai_failed', $failure->staffCode());
        $this->assertTrue($failure->reportable());
    }

    public function test_this_runs_own_deadline_reads_as_a_timeout(): void
    {
        $failure = ImageFailure::of(new CalendarGenerationException('time_budget_exceeded', 'Calendar generation reached its time limit.'));

        $this->assertSame(['timeout', 'time_budget_exceeded', 'image_timeout'], [$failure->kind, $failure->code, $failure->staffCode()]);
    }

    public function test_a_picture_made_whose_file_cannot_be_fetched_is_the_providers_failure_whatever_the_status(): void
    {
        $request = new Request('GET', 'https://files.example.test/picture.png');
        $gone = ImageFailure::of(new ClientException('404 Not Found', $request, new Response(404)));
        $slow = ImageFailure::of(new ConnectException('cURL error 28: Operation timed out after 5000 milliseconds', $request, null, ['errno' => 28]));

        $this->assertSame(['provider_error', 404, 'download_failed', 'image_provider'], [$gone->kind, $gone->status, $gone->code, $gone->staffCode()]);
        $this->assertSame(['timeout', 'curl_28'], [$slow->kind, $slow->code]);
    }

    public function test_only_a_refused_description_is_not_an_incident(): void
    {
        $refused = ImageFailure::of(new ErrorException(['message' => 'Rejected by the safety system.', 'type' => 'image_generation_user_error', 'code' => 'moderation_blocked'], new Response(400)));
        // The same type answers a wrong size: the type alone never means the description was refused.
        $wrongSize = ImageFailure::of(new ErrorException(['message' => "Invalid size '1x1'.", 'type' => 'image_generation_user_error', 'code' => 'invalid_value'], new Response(400)));

        $this->assertSame(['refused', false, 'image_refused', 422], [$refused->kind, $refused->reportable(), $refused->refusal()->errorCode, $refused->refusal()->status]);
        $this->assertSame(['invalid_request', true], [$wrongSize->kind, $wrongSize->reportable()]);
    }

    public function test_every_code_a_failed_picture_answers_is_worded_in_all_five_languages(): void
    {
        $sent = [];
        foreach ((new \ReflectionClassConstant(ImageFailure::class, 'STAFF'))->getValue() as [$code]) {
            $sent[$code] = true;
        }
        $this->assertEqualsCanonicalizing([...ImageFailure::STAFF_CODES, 'ai_failed'], array_keys($sent));

        foreach (['en', 'ru', 'de', 'fr', 'es'] as $locale) {
            $bundle = json_decode((string) file_get_contents(dirname(__DIR__, 3) . "/frontend/src/content/i18n/content.{$locale}.json"), true);
            foreach (array_keys($sent) as $code) {
                $this->assertNotEmpty($bundle['ai']['error'][$code] ?? null, "content.ai.error.{$code} ({$locale})");
            }
        }
    }
}
