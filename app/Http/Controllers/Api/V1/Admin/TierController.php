<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\LoyaltyMember;
use App\Models\LoyaltyTier;
use App\Services\AnalyticsService;
use App\Services\Loyalty\Programme\TierNames;
use App\Services\LoyaltyService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class TierController extends Controller
{
    public function index(): JsonResponse
    {
        $tiers = LoyaltyTier::orderBy('sort_order')->get();

        $tiersWithStats = $tiers->map(function (LoyaltyTier $tier) {
            $memberCount = LoyaltyMember::where('tier_id', $tier->id)->where('is_active', true)->count();
            return array_merge($tier->toArray(), ['member_count' => $memberCount]);
        });

        return response()->json(['tiers' => $tiersWithStats]);
    }

    /**
     * POST /v1/admin/tiers/preview
     *
     * Read-only "if a member had X points / Y nights / Z spend, what
     * tier would the assess sweep put them in?" tool. Lets admins
     * sanity-check tier-rule changes without creating a synthetic
     * member.
     */
    public function preview(Request $request, LoyaltyService $loyalty): JsonResponse
    {
        $validated = $request->validate([
            'model'  => 'sometimes|string|in:points,nights,stays,spend,hybrid',
            'points' => 'sometimes|integer|min:0',
            'nights' => 'sometimes|integer|min:0',
            'stays'  => 'sometimes|integer|min:0',
            'spend'  => 'sometimes|numeric|min:0',
        ]);
        $model = $validated['model'] ?? 'points';
        $tier = $loyalty->previewTier($model, $validated);

        return response()->json([
            'tier' => $tier ? [
                'id'     => $tier->id,
                'name'   => $tier->name,
                'color'  => $tier->color_hex,
                'perks'  => $tier->perks,
                'min_points' => $tier->min_points,
                'min_nights' => $tier->min_nights,
                'min_stays'  => $tier->min_stays,
                'min_spend'  => $tier->min_spend,
            ] : null,
            'model' => $model,
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            // A name another live tier has is refused here, in a sentence (TierNames; Nightwatch #34: it used to
            // reach the unique index and answer 500).
            'name'                 => ['required', 'string', 'max:255', TierNames::free(null)],
            'min_points'           => 'required|integer|min:0',
            'max_points'           => 'nullable|integer',
            'earn_rate'            => 'required|numeric|min:0',
            'color_hex'            => 'nullable|string|max:7',
            'icon'                 => 'nullable|string|max:50',
            'description'          => 'nullable|string',
            'min_nights'           => 'nullable|integer|min:0',
            'min_stays'            => 'nullable|integer|min:0',
            'min_spend'            => 'nullable|numeric|min:0',
            'qualification_window' => 'nullable|in:rolling_12,calendar_year,anniversary_year',
            'grace_period_days'    => 'nullable|integer|min:0',
            'soft_landing'         => 'boolean',
            'invitation_only'      => 'boolean',
            'sort_order'           => 'nullable|integer',
        ]);

        // Place the tier at the end of the ladder unless the admin said
        // otherwise. The form used to default this to 0, which put every
        // new tier at the bottom regardless of its points threshold — see
        // the direction comment in LoyaltyService::assessTier.
        if (!isset($validated['sort_order']) || $validated['sort_order'] === null) {
            $validated['sort_order'] = (int) LoyaltyTier::max('sort_order') + 1;
        }

        $tier = TierNames::writing($validated['name'], null, fn () => LoyaltyTier::create($validated));

        AuditLog::record('tier_created', $tier, $validated, [], $request->user(), "Tier '{$tier->name}' created");
        AnalyticsService::clearDashboardCache();

        return response()->json(['message' => 'Tier created', 'tier' => $tier], 201);
    }

    public function update(Request $request, int $id): JsonResponse
    {
        $tier = LoyaltyTier::findOrFail($id);

        // Asked only when the name changes: a tier saved under the name it already has is never refused for it.
        $renamed = $request->filled('name') && $request->input('name') !== $tier->name;

        $validated = $request->validate([
            'name'                 => array_merge(['sometimes', 'string', 'max:255'], $renamed ? [TierNames::free($tier->id)] : []),
            'min_points'           => 'sometimes|integer|min:0',
            'max_points'           => 'nullable|integer',
            'earn_rate'            => 'sometimes|numeric|min:0',
            'color_hex'            => 'nullable|string|max:7',
            'icon'                 => 'nullable|string|max:50',
            'description'          => 'nullable|string',
            'min_nights'           => 'nullable|integer|min:0',
            'min_stays'            => 'nullable|integer|min:0',
            'min_spend'            => 'nullable|numeric|min:0',
            'qualification_window' => 'nullable|in:rolling_12,calendar_year,anniversary_year',
            'grace_period_days'    => 'nullable|integer|min:0',
            'soft_landing'         => 'sometimes|boolean',
            'invitation_only'      => 'sometimes|boolean',
            'is_active'            => 'sometimes|boolean',
            'sort_order'           => 'nullable|integer',
        ]);

        $oldValues = $tier->only(array_keys($validated));
        TierNames::writing($renamed ? (string) $validated['name'] : null, $tier->id, fn () => $tier->update($validated));

        AuditLog::record('tier_updated', $tier, $validated, $oldValues, $request->user(), "Tier '{$tier->name}' updated");
        AnalyticsService::clearDashboardCache();

        return response()->json(['message' => 'Tier updated', 'tier' => $tier]);
    }
}
