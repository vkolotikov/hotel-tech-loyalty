<?php

namespace App\Services\ContentPlanner;

/**
 * The report of a picture the provider did not make. Its sentence names the kind of failure, the provider's exception,
 * the HTTP status and the provider's own type and code (ImageFailure::summary), because an error report shows the
 * outer exception only; the provider's exception itself is the `previous`, for the application's log.
 *
 * It is reported, never thrown: the person is answered with ImageFailure::refusal().
 */
final class ImageGenerationFailed extends \RuntimeException
{
    public function __construct(public readonly ImageFailure $failure, \Throwable $previous)
    {
        parent::__construct($failure->summary(), 0, $previous);
    }

    /**
     * Laravel's handler adds this to the report's log record.
     *
     * @return array<string, mixed>
     */
    public function context(): array
    {
        return ['content_image' => $this->failure->context()];
    }
}
