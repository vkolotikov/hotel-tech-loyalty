<?php

namespace App\Http\Controllers\Api\V1\Auth;

use App\Http\Controllers\Controller;
use App\Models\Organization;
use App\Models\Staff;
use App\Services\Billing\PaymentGrace;
use App\Services\Billing\SaasBilling;
use App\Support\AdminAccess\AccessMap;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

final class SubscriptionAccountController extends Controller
{
    public function __construct(private readonly SaasBilling $billing) {}

    public function show(Request $request): JsonResponse
    {
        return $this->account($request);
    }

    public function renewal(Request $request): JsonResponse
    {
        $input = $request->validate([
            'id' => ['required', 'string', 'regex:/^[A-Za-z0-9_-]{1,120}$/D'],
            'action' => 'required|in:cancel,resume',
            'immediately' => 'prohibited',
        ]);

        return $this->account($request, $input);
    }

    private function account(Request $request, ?array $change = null): JsonResponse
    {
        $user = $request->user();
        $org = Organization::find($user->organization_id);
        $role = Staff::where('organization_id', $user->organization_id)->where('user_id', $user->id)
            ->where('is_active', true)->value('role');
        if (! $user->isPlatformAdmin() && ! in_array($role, AccessMap::MANAGER_ROLES, true)) {
            return $this->error(403);
        }
        $base = rtrim((string) config('services.saas.api_url'), '/');
        if (! $org?->saas_org_id || ! $base) {
            return $this->error(409);
        }

        // Keep member access sync independent of permission to read invoices or alter renewal.
        // Only a local owner may use the existing second-owner fallback.
        $token = $this->billing->getSaasToken($request, $role === 'super_admin');
        if (! $token) {
            return $this->error($request->attributes->get('billing_membership_missing') ? 403 : 503);
        }
        try {
            if (! $change) {
                $reply = Http::withToken($token)->timeout(12)->get($base.'/billing/account');
                if (! $reply->successful()) {
                    return $this->error($reply->status() === 403 ? 403 : 503);
                }
                if ($reply->json('organizationId') !== $org->saas_org_id) {
                    return $this->error(403);
                }
                $sub = $reply->json('subscription');
                $grace = ($sub['status'] ?? '') === 'PAST_DUE' ? PaymentGrace::until($org)->toIso8601String() : null;

                return response()->json([
                    'name' => $reply->json('name'), 'subscription' => $sub,
                    'graceUntil' => $grace, 'invoices' => $reply->json('invoices', []),
                ])->header('Cache-Control', 'private, no-store');
            }

            // Resolve the current contract again. Never apply an old tab's action to its replacement.
            $current = Http::withToken($token)->timeout(6)->get($base.'/billing/subscriptions');
            if (! $current->successful()) {
                return $this->error($current->status() === 403 ? 403 : 503);
            }
            $sub = collect($current->json('subscriptions', []))->first(fn ($row) => ($row['organizationId'] ?? null) === $org->saas_org_id && ($row['id'] ?? null) === $change['id']
                && in_array($row['status'] ?? '', ['ACTIVE', 'TRIALING'], true)
            );
            $ending = $change['action'] === 'cancel';
            if (! $sub || empty($sub['stripeSubscriptionId']) || (bool) ($sub['cancelAtPeriodEnd'] ?? false) === $ending) {
                return $this->error(409);
            }
            $result = Http::withToken($token)->timeout(12)
                ->post($base.'/billing/subscriptions/'.$sub['id'].'/'.$change['action'], []);
            if (! $result->successful()) {
                return $this->error($result->status() === 403 ? 403 : 502);
            }
            if ($result->json('subscription.id') !== $sub['id']
                || $result->json('subscription.cancelAtPeriodEnd') !== $ending) {
                return $this->error(502);
            }
            Cache::forget('subscription_status:'.$org->saas_org_id);
            $this->billing->syncEntitlementsFromSaas($request, $token);

            return response()->json(['ending' => $ending, 'id' => $sub['id']]);
        } catch (\Throwable $e) {
            report($e);

            return $this->error(503);
        }
    }

    private function error(int $status): JsonResponse
    {
        return response()->json(['error' => $status === 403 ? 'owner_required' : 'billing_unconfirmed'], $status)
            ->header('Cache-Control', 'private, no-store');
    }
}
