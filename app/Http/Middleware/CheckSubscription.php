<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Symfony\Component\HttpFoundation\Response;

/**
 * Verifies the organization has an active or trialing subscription on the SaaS platform.
 * Caches the result for 5 minutes to avoid excessive cross-service calls.
 */
class CheckSubscription
{
    public function handle(Request $request, Closure $next): Response
    {
        // Only HexaTech operators bypass billing; a customer's owner still needs a subscription.
        $user = $request->user();
        if ($user?->isPlatformAdmin()) {
            $request->attributes->set('subscription_status', 'ACTIVE');
            $request->attributes->set('subscription_plan', 'enterprise');
            return $next($request);
        }

        // ── Defence in depth: regardless of which auth path matched below,
        // if we have a local Organization whose `trial_end` is in the past
        // and the cached status hasn't been demoted yet, flip it to EXPIRED
        // *before* any cache check can grant access.
        //
        // Previously this only fired when subscription_status was the literal
        // string 'TRIALING'. That left a hole: when SaaS expired the trial
        // and bootstrap returned no subscription, maybeSyncEntitlements set
        // local subscription_status to NULL (line 120 of SaasAuthMiddleware
        // does `$sub['status'] ?? null`). The defence then skipped, the
        // cached trial-status row in the SaaS-side cache could still answer
        // ACTIVE/TRIALING, and the user kept working. Widening the trigger
        // to "trial_end in the past AND not already EXPIRED" closes that.
        //
        // We resolve the org from BOTH sources of truth: the authed user's
        // organization_id (Sanctum path) and the saas_org_id attribute set
        // by SaasAuthMiddleware (JWT path). Either one suffices.
        $authedUser = $user;
        $org = null;
        if ($authedUser?->organization_id) {
            $org = \App\Models\Organization::find($authedUser->organization_id);
        }
        $saasOrgIdAttr = $request->attributes->get('saas_org_id');
        if (!$org && $saasOrgIdAttr) {
            $org = \App\Models\Organization::where('saas_org_id', $saasOrgIdAttr)->first();
        }

        if ($org
            && $org->trial_end
            && $org->trial_end->isPast()
            // A trial only: a subscription that was paid for (ACTIVE, or PAST_DUE and the other states a paid one
            // passes through) keeps its old trial_end for ever, and is not a trial that ran out. PAST_DUE was
            // flipped to EXPIRED here, which took the grace days away before they began.
            && !in_array($org->subscription_status, ['EXPIRED', 'ACTIVE', 'PAST_DUE', 'UNPAID', 'PAUSED', 'CANCELED'], true)
        ) {
            $org->update(['subscription_status' => 'EXPIRED']);
            // Bust any cached "TRIALING"/"ACTIVE" so downstream paths can't re-grant.
            if ($org->saas_org_id) {
                Cache::forget("subscription_status:{$org->saas_org_id}");
            }
        }

        // Path 1: SaaS JWT-authenticated request — check live from SaaS API.
        // Cache reduced from 5min → 60s so a fresh upgrade or expiry is
        // reflected within a minute, not five.
        $saasOrgId = $request->attributes->get('saas_org_id');
        if ($saasOrgId) {
            $cacheKey = "subscription_status:{$saasOrgId}";
            $status = Cache::get($cacheKey);

            if ($status === null) {
                $status = $this->fetchSubscriptionStatus($saasOrgId, $request);
                Cache::put($cacheKey, $status, now()->addSeconds(60));
            }

            // Belt-and-braces: if the SaaS payload says TRIALING but the
            // trialEnd is in the past, treat as EXPIRED. SaaS *should* have
            // demoted it via the daily sweep, but a stale crontab on prod
            // would leave the status untouched indefinitely.
            $effectiveStatus = $status['status'] ?? '';
            $trialEnd = $status['trialEnd'] ?? null;
            if ($effectiveStatus === 'TRIALING' && $trialEnd && strtotime($trialEnd) < time()) {
                $effectiveStatus = 'EXPIRED';
                $status['status'] = 'EXPIRED';
                Cache::put($cacheKey, $status, now()->addSeconds(60));
                if ($org) $org->update(['subscription_status' => 'EXPIRED']);
            }

            // ── PAST_DUE grace period ──────────────────────────────
            // When a paid customer's card fails, Stripe sets PAST_DUE
            // and retries 4 times over ~7 days. Pre-fix we instantly
            // 403'd them — locking them OUT of /billing → couldn't
            // update card → service dead until they emailed support.
            //
            // We now grant access for 3 days after the failed-charge
            // period started, so Stripe's smart retries have time to
            // succeed AND the customer can fix their card themselves.
            // The wall-banner UI uses `grace_until` to show a warning
            // instead of a full lockout during this window.
            // The clock is App\Services\Billing\PaymentGrace's: three days from the first sight of PAST_DUE.
            // (It was Stripe's period end + 3 days — but a failed renewal has already moved the period a month
            // on, so that was a month of grace; and nothing ever reached this branch, see fetchSubscriptionStatus.)
            if ($effectiveStatus === 'PAST_DUE' && $org) {
                $graceUntil = \App\Services\Billing\PaymentGrace::until($org);
                $status['grace_until'] = $graceUntil->toIso8601String();
                if ($graceUntil->isFuture()) {
                    // Inside the grace window — let the request through
                    // but mark the status so the frontend shows a banner.
                    $request->attributes->set('subscription_status', 'PAST_DUE_GRACE');
                    $request->attributes->set('subscription_plan', $status['plan'] ?? null);
                    $request->attributes->set('subscription_trial_end', $trialEnd);
                    Cache::put($cacheKey, $status, now()->addSeconds(60));
                    return $next($request);
                }
            }

            if (!in_array($effectiveStatus, ['ACTIVE', 'TRIALING'])) {
                $msg = match ($effectiveStatus) {
                    'PAST_DUE', 'UNPAID' => 'Your most recent payment failed. Please update your payment method to restore access.',
                    'CANCELED'           => 'Your subscription was canceled. Please reactivate to restore access.',
                    'PAUSED'             => 'Your subscription is paused. Resume it to restore access.',
                    'EXPIRED'            => 'Your free trial has expired. Please choose a plan to continue.',
                    default              => 'Your subscription has expired. Please renew to continue using the platform.',
                };
                return response()->json([
                    'error' => 'subscription_required',
                    'message' => $msg,
                    'subscription' => $status,
                ], 403);
            }

            $request->attributes->set('subscription_status', $effectiveStatus);
            $request->attributes->set('subscription_plan', $status['plan'] ?? null);
            $request->attributes->set('subscription_trial_end', $trialEnd);

            return $next($request);
        }

        // Path 2: Sanctum-only auth (trial users) — check cached org entitlements
        if ($org && $org->subscription_status) {
            if (in_array($org->subscription_status, ['ACTIVE', 'TRIALING'], true)) {
                $request->attributes->set('subscription_status', $org->subscription_status);
                $request->attributes->set('subscription_plan', $org->plan_slug);
                return $next($request);
            }
            // A failed renewal: the days of grace, as for a session from billing (Path 1).
            if ($org->subscription_status === 'PAST_DUE' && \App\Services\Billing\PaymentGrace::running($org)) {
                $request->attributes->set('subscription_status', 'PAST_DUE_GRACE');
                $request->attributes->set('subscription_plan', $org->plan_slug);
                return $next($request);
            }

            return response()->json([
                'error' => 'subscription_required',
                'message' => match ($org->subscription_status) {
                    'EXPIRED'            => 'Your trial has expired. Please upgrade to continue.',
                    'PAST_DUE', 'UNPAID' => 'Your most recent payment failed. Please update your payment method to restore access.',
                    default              => 'Your subscription has expired. Please renew to continue using the platform.',
                },
            ], 403);
        }

        // Path 3: No SaaS config at all (pure local dev) — allow through.
        // In production, treat missing SaaS config as a misconfiguration and
        // fail closed — otherwise an accidentally-blanked SAAS_API_URL on
        // prod would unlock every user.
        $saasApi = config('services.saas.api_url');
        if (!$saasApi) {
            if (app()->environment('production')) {
                \Log::critical('CheckSubscription: SAAS_API_URL not configured in production — failing closed');
                return response()->json([
                    'error' => 'subscription_required',
                    'message' => 'Subscription service is temporarily unavailable. Please try again shortly.',
                ], 503);
            }
            return $next($request);
        }

        // SaaS configured but no subscription data — block access
        return response()->json([
            'error' => 'subscription_required',
            'message' => 'No active subscription found. Please select a plan.',
        ], 403);
    }

    private function fetchSubscriptionStatus(string $orgId, Request $request): array
    {
        $saasApiUrl = config('services.saas.api_url');
        if (!$saasApiUrl) {
            // SaaS not configured — fine for local dev, dangerous on prod.
            // In production this means a misconfigured deploy; fail closed.
            if (app()->environment('production')) {
                \Log::critical('CheckSubscription::fetchSubscriptionStatus: SAAS_API_URL not configured in production');
                return ['status' => 'EXPIRED', 'fallback' => 'misconfigured'];
            }
            return ['status' => 'ACTIVE', 'plan' => 'dev'];
        }

        try {
            // Forward the bearer token to the SaaS API
            $token = $request->bearerToken();
            $response = Http::withToken($token)
                ->timeout(5)
                ->get("{$saasApiUrl}/billing/subscriptions");

            if ($response->successful()) {
                $subs = $response->json('subscriptions', []);
                // Find first active/trialing subscription
                foreach ($subs as $sub) {
                    if (in_array($sub['status'] ?? '', ['ACTIVE', 'TRIALING'])) {
                        return [
                            'status'   => $sub['status'],
                            'plan'     => $sub['plan']['slug'] ?? $sub['plan']['name'] ?? 'unknown',
                            'planName' => $sub['plan']['name'] ?? 'Unknown',
                            'trialEnd' => $sub['trialEnd'] ?? null,
                            'periodEnd'=> $sub['currentPeriodEnd'] ?? null,
                        ];
                    }
                }
                // None is live: say how the newest one stands (billing lists them newest first). PAST_DUE has its
                // days of grace and CANCELED, UNPAID and PAUSED their own words; all of them read "your free trial
                // has expired" until 2 December 2026. A trial that ran out unpaid is CANCELED at billing with no
                // Stripe subscription behind it: that one IS an expired trial.
                foreach ($subs as $sub) {
                    $state = $sub['status'] ?? '';
                    if (in_array($state, ['PAST_DUE', 'UNPAID', 'PAUSED', 'CANCELED'], true)) {
                        return [
                            'status'   => $state === 'CANCELED' && empty($sub['stripeSubscriptionId']) ? 'EXPIRED' : $state,
                            'plan'     => $sub['plan']['slug'] ?? $sub['plan']['name'] ?? 'unknown',
                            'planName' => $sub['plan']['name'] ?? 'Unknown',
                            'trialEnd' => $sub['trialEnd'] ?? null,
                            'periodEnd'=> $sub['currentPeriodEnd'] ?? null,
                        ];
                    }
                }
                return ['status' => 'EXPIRED'];
            }

            // Billing answered, but not with the plan: 403 (an older billing lets only an owner read it), 429, 5xx.
            // That says nothing about the subscription — it read as "trial expired" for the member AND, through the
            // per-organisation cache, for the owner too. What we last knew stands, as when billing cannot be reached.
            return $this->lastKnownStatus($orgId) ?? ['status' => 'EXPIRED', 'fallback' => 'unknown'];
        } catch (\Throwable $e) {
            // On network error, fall back to the cached org status rather
            // than fail-open. The previous behaviour returned a synthetic
            // "ACTIVE" which let any expired trial keep working as long as
            // the SaaS API was unreachable — a hole big enough for an
            // unscrupulous user to weaponise (even a brief SaaS outage
            // would unlock everyone).
            report($e);
            // No cached state to fall back on — fail closed.
            return $this->lastKnownStatus($orgId) ?? ['status' => 'EXPIRED', 'fallback' => 'unknown'];
        }
    }

    /** The organisation's subscription as this application last mirrored it, or null when it never did. */
    private function lastKnownStatus(string $saasOrgId): ?array
    {
        $org = \App\Models\Organization::where('saas_org_id', $saasOrgId)->first();
        if (!$org || !$org->subscription_status) {
            return null;
        }

        return [
            'status'   => $org->subscription_status,
            'plan'     => $org->plan_slug,
            'trialEnd' => $org->trial_end?->toIso8601String(),
            'periodEnd'=> $org->period_end?->toIso8601String(),
            'fallback' => 'cached',
        ];
    }
}
