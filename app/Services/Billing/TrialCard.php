<?php

namespace App\Services\Billing;

use App\Models\Organization;
use App\Support\SharedCache;

/**
 * Whether a module customer in a free trial has already saved a card (owner 2026-12-04).
 *
 * Neither the local copy of the subscription nor billing's status says it: a trial paid for through Checkout still
 * reads TRIALING until the first payment. Billing's own subscription row does (it carries Stripe's subscription),
 * and Plan & products reads it there (PlanModulesController::cardOnFile). What it learned is kept here, so the
 * sign-in answer — read on every sign-in, never worth a call to billing — can leave the trial notice out for a
 * customer who has nothing left to do. A lost mark only shows the notice again until Plan & products is opened.
 */
final class TrialCard
{
    /** Kept until the trial's end and a little past it; after that nobody is in this trial. */
    public static function note(Organization $org, bool $saved): void
    {
        try {
            if (!$saved) {
                SharedCache::store()->forget(self::key($org));

                return;
            }
            $until = $org->trial_end && $org->trial_end->isFuture() ? $org->trial_end->copy()->addDay() : now()->addDay();
            SharedCache::store()->put(self::key($org), true, $until);
        } catch (\Throwable $e) {
            // A cache that cannot be written: the notice stays, nothing else depends on it.
        }
    }

    public static function saved(Organization $org): bool
    {
        try {
            return SharedCache::store()->get(self::key($org)) === true;
        } catch (\Throwable $e) {
            return false;
        }
    }

    private static function key(Organization $org): string
    {
        return "modules:trial_card:{$org->id}";
    }
}
