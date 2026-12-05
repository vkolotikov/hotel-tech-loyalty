<?php

namespace App\Services\Billing;

use App\Models\Organization;
use App\Support\SharedCache;
use Carbon\CarbonImmutable;

/**
 * The days an organisation keeps working after a renewal charge failed.
 *
 * Stripe marks the subscription PAST_DUE and retries the card for about a week. The subscription check meant to give
 * three days of grace, but nothing ever reached it: billing's bootstrap left a past-due subscription out, so ONE
 * failed charge emptied the organisation's features at once, and a session from billing read as "trial expired"
 * (found 2026-12-02). Billing now answers PAST_DUE with the plan; this class says how long the grace runs.
 *
 * The clock starts when this application first sees PAST_DUE (Stripe's period end has already moved a month on by
 * then, so it cannot be the anchor) and is kept in the shared cache: every replica reads the same start, and nothing
 * needs a column. Paying again clears it.
 */
final class PaymentGrace
{
    public const DAYS = 3;

    private static function key(Organization $org): string
    {
        return 'payment-past-due-since:' . $org->id;
    }

    /** First sight of PAST_DUE starts the clock; later sights leave it alone. */
    public static function mark(Organization $org): void
    {
        SharedCache::store()->add(self::key($org), now()->getTimestamp(), now()->addDays(60));
    }

    public static function clear(Organization $org): void
    {
        SharedCache::store()->forget(self::key($org));
    }

    /** When the grace ends. An organisation seen past due for the first time right here starts its clock now. */
    public static function until(Organization $org): CarbonImmutable
    {
        self::mark($org);
        $since = (int) SharedCache::store()->get(self::key($org), now()->getTimestamp());

        return CarbonImmutable::createFromTimestamp($since)->addDays(self::DAYS);
    }

    public static function running(Organization $org): bool
    {
        return self::until($org)->isFuture();
    }
}
