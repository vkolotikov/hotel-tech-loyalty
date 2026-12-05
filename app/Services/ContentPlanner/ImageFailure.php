<?php

namespace App\Services\ContentPlanner;

use App\Services\Content\ContentRefused;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Exception\RequestException;
use OpenAI\Exceptions\ErrorException;
use OpenAI\Exceptions\RateLimitException;
use OpenAI\Exceptions\ServerException;
use OpenAI\Exceptions\TransporterException;
use OpenAI\Exceptions\UnserializableResponse;
use Psr\Http\Client\ClientExceptionInterface;
use Psr\Http\Message\ResponseInterface;

/**
 * What kind of failure a picture's provider call was (Nightwatch #43, 2026-12-04: three failures that said only
 * "Image generation failed").
 *
 * One reading of the provider's exception serves three readers: the error report (the kind, the exception's class, the
 * HTTP status, the provider's own type and code — never its sentence, which changes with every request), the log line
 * (those, the time it took and the sentence shortened and cleaned), and the person who asked for the picture (a code
 * the Content workspace words, and whether trying again is theirs to do).
 *
 * Nothing here carries the API key, the picture's description or a person's details: the provider's sentence is cut,
 * a key, a token and an email address are taken out of it, and a description it repeats is replaced.
 */
final class ImageFailure
{
    /** The provider's own content rules refused the description: the person's to change, not a fault of ours. */
    public const REFUSED = 'refused';

    /** No answer in the time allowed (the provider's, the transport's or this run's own). */
    public const TIMEOUT = 'timeout';

    public const RATE_LIMITED = 'rate_limited';

    /** The account's quota or billing limit. */
    public const BILLING = 'billing';

    /** The key, the model's access or the organisation's verification. */
    public const ACCESS = 'access';

    /** The provider refused the request as we wrote it (a size, a parameter): ours to fix. */
    public const INVALID = 'invalid_request';

    /** The provider failed: a 5xx, an answer that cannot be read, or no picture in it. */
    public const PROVIDER = 'provider_error';

    /** The connection failed before an answer. */
    public const NETWORK = 'network';

    public const UNKNOWN = 'unknown';

    /** The longest the provider's sentence is kept in a log line. */
    public const MESSAGE_LENGTH = 200;

    /**
     * What the person is told, by kind: the code the Content workspace words (`content.ai.error.<code>`), our own
     * sentence for an older client, and the HTTP status on the synchronous endpoint.
     */
    private const STAFF = [
        self::REFUSED => ['image_refused', 'The image provider refused this description. Change the guidance or make a new visual brief, then try again.', 422],
        self::TIMEOUT => ['image_timeout', 'The image took too long to make. Please try again.', 502],
        self::RATE_LIMITED => ['image_busy', 'The image provider is busy. Please try again in a minute.', 502],
        self::PROVIDER => ['image_provider', 'The image provider had a problem. Please try again in a few minutes.', 502],
        self::NETWORK => ['image_provider', 'The image provider had a problem. Please try again in a few minutes.', 502],
        self::BILLING => ['image_setup', 'Images cannot be made right now. Ask an administrator to check the AI setup.', 502],
        self::ACCESS => ['image_setup', 'Images cannot be made right now. Ask an administrator to check the AI setup.', 502],
        self::INVALID => ['ai_failed', 'The AI could not finish this. Please try again.', 502],
        self::UNKNOWN => ['ai_failed', 'The AI could not finish this. Please try again.', 502],
    ];

    /** The codes a failed picture may answer with, beside `ai_failed`. */
    public const STAFF_CODES = ['image_refused', 'image_timeout', 'image_busy', 'image_provider', 'image_setup'];

    private function __construct(
        public readonly string $kind,
        /** The class of the exception that failed. */
        public readonly string $class,
        public readonly ?int $status,
        /** The provider's own `error.type`. */
        public readonly ?string $type,
        /** The provider's own `error.code`, or the transport's (`curl_28`, `download_failed`), or this run's (`time_budget_exceeded`). */
        public readonly ?string $code,
        /** The provider's sentence, shortened and cleaned. */
        public readonly string $message,
        /** How long the attempt took. */
        public readonly ?float $seconds,
    ) {}

    /**
     * @param string|null $prompt  the description sent, so that a sentence repeating it does not carry it into a log
     * @param float|null  $seconds how long the attempt took
     */
    public static function of(\Throwable $e, ?string $prompt = null, ?float $seconds = null): self
    {
        $status = null;
        $type = null;
        $code = null;
        $message = $e->getMessage();

        if ($e instanceof ErrorException) {
            $status = $e->getStatusCode();
            $type = self::word($e->getErrorType());
            $code = self::word($e->getErrorCode());
        } elseif ($e instanceof RateLimitException || $e instanceof ServerException) {
            // The SDK keeps only the response for these two: the provider's reason is still in its body.
            $status = $e->response->getStatusCode();
            [$type, $code, $said] = self::body($e->response);
            $message = $said ?? $message;
        } elseif ($e instanceof UnserializableResponse) {
            $status = $e->response->getStatusCode();
        } elseif ($e instanceof CalendarGenerationException) {
            $code = self::word($e->reason);
        } else {
            [$status, $code] = self::transport($e);
        }

        $kind = self::kind($e, $status, $type, $code, $message);

        return new self($kind, $e::class, $status, $type, $code, self::clean($message, $prompt), $seconds === null ? null : round($seconds, 1));
    }

    /** Whether this is an incident to report. A refused description is the person's to change, every time. */
    public function reportable(): bool
    {
        return $this->kind !== self::REFUSED;
    }

    /** The code the person's screen words. */
    public function staffCode(): string
    {
        return self::STAFF[$this->kind][0];
    }

    /** What the person is answered: a refusal in our words, never the provider's. */
    public function refusal(): ContentRefused
    {
        [$code, $sentence, $status] = self::STAFF[$this->kind];

        return new ContentRefused($code, $sentence, $status);
    }

    /**
     * The report's own sentence. Only what repeats from one failure of a kind to the next, so that the same fault
     * stays one issue: no provider sentence, no duration.
     */
    public function summary(): string
    {
        $parts = [$this->class];
        if ($this->status !== null) {
            $parts[] = 'HTTP ' . $this->status;
        }
        if ($this->type !== null) {
            $parts[] = 'type ' . $this->type;
        }
        if ($this->code !== null) {
            $parts[] = 'code ' . $this->code;
        }

        return 'Image generation failed: ' . $this->kind . ' (' . implode('; ', $parts) . ')';
    }

    /** One line that reads without its context beside it. */
    public function line(string $model): string
    {
        return 'Content image failed: kind=' . $this->kind
            . ' class=' . $this->class
            . ' status=' . ($this->status ?? '-')
            . ' type=' . ($this->type ?? '-')
            . ' code=' . ($this->code ?? '-')
            . ' seconds=' . ($this->seconds ?? '-')
            . ' model=' . $model
            . ' message="' . $this->message . '"';
    }

    /** @return array<string, string|int|float|null> */
    public function context(): array
    {
        return [
            'kind' => $this->kind,
            'class' => $this->class,
            'status' => $this->status,
            'type' => $this->type,
            'code' => $this->code,
            'seconds' => $this->seconds,
            'message' => $this->message,
        ];
    }

    private static function kind(\Throwable $e, ?int $status, ?string $type, ?string $code, string $message): string
    {
        $said = strtolower($message);

        // The provider's content rules: by its code, or by its sentence on the status that carries one. Never by its
        // type: `image_generation_user_error` is also what a wrong size or an unknown model answers (read 2026-12-04).
        if (in_array($code, ['moderation_blocked', 'content_policy_violation'], true)
            || ($status === 400 && (str_contains($said, 'safety system') || str_contains($said, 'content policy')))) {
            return self::REFUSED;
        }
        if (in_array($code, ['insufficient_quota', 'billing_hard_limit_reached', 'billing_not_active', 'account_deactivated'], true)
            || $type === 'insufficient_quota' || ($type !== null && str_contains($type, 'billing'))
            || ($e instanceof ErrorException && $code === null && (str_contains($said, 'quota') || str_contains($said, 'billing')))) {
            return self::BILLING;
        }
        // The picture was made and its file could not be fetched: the provider's, whatever the status says.
        if ($code === 'download_failed') {
            return self::PROVIDER;
        }
        if ($status === 429 || $code === 'rate_limit_exceeded') {
            return self::RATE_LIMITED;
        }
        if ($code === 'time_budget_exceeded' || $code === 'curl_28' || $status === 408 || $status === 504) {
            return self::TIMEOUT;
        }
        if ($status !== null && $status >= 500) {
            return self::PROVIDER;
        }
        // An unknown model answers 400 `invalid_value` like any wrong parameter; only its sentence names the model.
        if (in_array($status, [401, 403, 404], true)
            || in_array($code, ['invalid_api_key', 'model_not_found', 'model_access_denied', 'organization_verification_required'], true)
            || ($status === 400 && str_contains($said, 'model') && str_contains($said, 'does not exist'))) {
            return self::ACCESS;
        }
        if ($status !== null && $status >= 400) {
            return self::INVALID;
        }
        if ($e instanceof UnserializableResponse || $e instanceof \UnexpectedValueException) {
            return self::PROVIDER;
        }
        if (self::transported($e)) {
            return str_contains($said, 'timed out') || str_contains($said, 'timeout') ? self::TIMEOUT : self::NETWORK;
        }

        return self::UNKNOWN;
    }

    /** Whether the failure is the transport's: the request never came back with an answer. */
    private static function transported(\Throwable $e): bool
    {
        for ($at = $e; $at !== null; $at = $at->getPrevious()) {
            if ($at instanceof TransporterException || $at instanceof ClientExceptionInterface) {
                return true;
            }
        }

        return false;
    }

    /**
     * The status and the transport's own number from a failure below the SDK (a connection, or the picture's download).
     *
     * @return array{0: ?int, 1: ?string}
     */
    private static function transport(\Throwable $e): array
    {
        for ($at = $e; $at !== null; $at = $at->getPrevious()) {
            if ($at instanceof RequestException && $at->getResponse() !== null) {
                return [$at->getResponse()->getStatusCode(), 'download_failed'];
            }
            if ($at instanceof ConnectException || $at instanceof RequestException) {
                $errno = $at->getHandlerContext()['errno'] ?? null;
                if (is_int($errno) && $errno > 0) {
                    return [null, 'curl_' . $errno];
                }
            }
            if (preg_match('/cURL error (\d+)/', $at->getMessage(), $found)) {
                return [null, 'curl_' . $found[1]];
            }
        }

        return [null, null];
    }

    /**
     * The provider's `error` object from a response the SDK did not read.
     *
     * @return array{0: ?string, 1: ?string, 2: ?string} type, code, message
     */
    private static function body(ResponseInterface $response): array
    {
        try {
            $body = $response->getBody();
            if ($body->isSeekable()) {
                $body->rewind();
            }
            $data = json_decode(substr((string) $body, 0, 20000), true);
        } catch (\Throwable) {
            return [null, null, null];
        }
        $error = is_array($data) ? ($data['error'] ?? null) : null;
        if (! is_array($error)) {
            return [null, null, null];
        }
        $message = $error['message'] ?? null;

        return [self::word($error['type'] ?? null), self::word($error['code'] ?? null), is_string($message) && $message !== '' ? $message : null];
    }

    /** A type or a code as one short word, or nothing: whatever else the provider put there is not repeated. */
    private static function word(mixed $value): ?string
    {
        if (is_int($value)) {
            return (string) $value;
        }
        if (! is_string($value) || ! preg_match('/^[A-Za-z0-9_.\-]{1,60}$/', $value)) {
            return null;
        }

        return $value;
    }

    /** The provider's sentence for a log line: one line, no key, no token, no address, no description, cut short. */
    private static function clean(string $message, ?string $prompt): string
    {
        $prompt = trim((string) $prompt);
        if ($prompt !== '') {
            $message = str_replace($prompt, '[description]', $message);
            // A description repeated only in part: everything from where it starts.
            $head = mb_substr($prompt, 0, 40);
            if (mb_strlen($head) >= 20 && ($at = mb_strpos($message, $head)) !== false) {
                $message = mb_substr($message, 0, $at) . '[description]';
            }
        }
        $message = (string) preg_replace('/\b(sk|rk|pk|sess)-[A-Za-z0-9_\-*.]{4,}/', '$1-[removed]', $message);
        $message = (string) preg_replace('/\bBearer\s+\S+/i', 'Bearer [removed]', $message);
        $message = (string) preg_replace('/[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/', '[email]', $message);
        $message = trim((string) preg_replace('/[\s"]+/u', ' ', $message));

        return mb_strlen($message) > self::MESSAGE_LENGTH ? mb_substr($message, 0, self::MESSAGE_LENGTH) . '…' : $message;
    }
}
