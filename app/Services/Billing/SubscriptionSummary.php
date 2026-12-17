<?php

namespace App\Services\Billing;

use App\Models\Organization;
use App\Support\SharedCache;

/** Only display fields are cached here. A checkout is confirmed from a fresh billing response. */
final class SubscriptionSummary
{
    public static function fields(array $sub): array
    {
        return [
            'billingInterval' => $sub['billingInterval'] ?? null,
            'cancelAtPeriodEnd' => $sub['cancelAtPeriodEnd'] ?? null,
            'providerLinked' => $sub['providerLinked'] ?? (array_key_exists('stripeSubscriptionId', $sub)
                ? !empty($sub['stripeSubscriptionId']) : null),
        ];
    }

    public static function remember(Organization $org, ?array $sub): void
    {
        $key = 'billing-summary:'.$org->id;
        if (!$sub) {
            SharedCache::store()->forget($key);
            TrialCard::note($org, false);
            return;
        }
        $fields = self::fields($sub);
        SharedCache::store()->put($key, $fields, now()->addMinutes(10));
        if ($fields['providerLinked'] !== null) {
            TrialCard::note($org, $sub['status'] === 'TRIALING' && $fields['providerLinked'] === true);
        }
    }

    public static function cached(Organization $org): array
    {
        try {
            return SharedCache::store()->get('billing-summary:'.$org->id, []);
        } catch (\Throwable) {
            return [];
        }
    }

    /** The same deadline as CheckSubscription, irrespective of how the user signed in. */
    public static function access(?Organization $org, string $status): array
    {
        $until = $org && $status === 'PAST_DUE' ? PaymentGrace::until($org) : null;
        if ($until?->isFuture()) $status = 'PAST_DUE_GRACE';

        return [
            'status' => $status,
            'active' => in_array($status, ['ACTIVE','TRIALING','PAST_DUE_GRACE'], true),
            'graceUntil'=> $until?->toIso8601String(),
        ];
    }
}
