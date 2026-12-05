<?php

namespace App\Http\Controllers\Api\V1\Member;

use App\Http\Controllers\Api\V1\Member\Concerns\RequiresMembership;
use App\Http\Controllers\Controller;
use App\Models\MemberOffer;
use App\Models\SpecialOffer;
use App\Services\Loyalty\Offers\OfferBonus;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class OfferController extends Controller
{
    use RequiresMembership;

    public function index(Request $request): JsonResponse
    {
        $member = $request->user()->loyaltyMember()->with('tier')->firstOrFail();

        // General offers available to this tier
        $offers = SpecialOffer::active()
            ->forTier($member->tier_id)
            ->orderByDesc('is_featured')
            ->orderByDesc('created_at')
            ->get()->filter(fn (SpecialOffer $offer) => $offer->allowsMembership($member))->values()
            ->each(fn (SpecialOffer $offer) => $offer->setAttribute('attachment', \App\Services\Loyalty\Offers\OfferFiles::metadata($offer)));

        // The member's own offers: AI-personalised ones they haven't acted
        // on yet, AND anything they have actually claimed.
        //
        // This filtered on status='available' alone, so the moment a member
        // claimed an offer it vanished from their list — the claim existed
        // in the database, was valid, and was invisible to the only person
        // who needed to see it. Recently-used claims stay in the list too,
        // greyed out, so "did I already use that?" has an answer.
        $personalizedOffers = $member->memberOffers()
            ->whereIn('status', ['available', 'claimed', 'used'])
            ->where(function ($q) {
                $q->whereNull('expires_at')->orWhere('expires_at', '>', now());
            })
            ->where(function ($q) {
                $q->whereNull('used_at')->orWhere('used_at', '>', now()->subDays(30));
            })
            ->with('offer')
            ->orderByRaw('used_at IS NULL DESC')
            ->orderByDesc('claimed_at')
            ->get()->each(function (MemberOffer $claim) use ($member) {
                $offer = $claim->getRelation('offer');
                $claim->setAttribute('usable_now', $offer instanceof SpecialOffer && $offer->allowsMembership($member));
                if ($offer instanceof SpecialOffer && $offer->allowsRecipient($member)) $offer->setAttribute('attachment', \App\Services\Loyalty\Offers\OfferFiles::metadata($offer));
                elseif ($offer) $claim->setRelation('offer', null);
            });

        return response()->json([
            'general'      => $offers,
            'personalized' => $personalizedOffers,
        ]);
    }

    /**
     * Claims an offer for the member. Release 7 (spec 2026-10-25 §4.1): a `bonus_points` offer pays its points here
     * (OfferBonus, key `offer_bonus_{claim id}`) and the claim is used at once; claiming it again answers the same
     * claim and pays nothing more. The answer carries `points_awarded` (0 for every other kind of offer).
     */
    public function claim(Request $request, int $offerId): JsonResponse
    {
        $member = $this->membershipOf($request);
        \App\Services\Loyalty\Members\MemberStatus::assertActive($member);
        $offer = SpecialOffer::active()->findOrFail($offerId);
        abort_unless($offer->allowsRecipient($member), 404);

        // tier_ids null/empty = open to every tier; otherwise the member's
        // tier must be one of the listed ones. This was never checked here,
        // so a bronze member could claim a gold-only offer by id.
        $tierIds = array_map('intval', (array) ($offer->tier_ids ?? []));
        if ($tierIds !== []) \App\Services\Loyalty\Members\MemberStatus::assertMembershipBenefits($member);
        if ($tierIds !== [] && !in_array((int) $member->tier_id, $tierIds, true)) {
            return response()->json(['error' => 'wrong_tier', 'message' => 'This offer is for another membership level.'], 422);
        }

        $bonus = app(OfferBonus::class);
        $points = 0;
        try {
            $memberOffer = DB::transaction(function () use ($member, $offer, $offerId, $bonus, &$points) {
                // Lock the offer row before reading the counter. `times_used`
                // was previously incremented unconditionally with no check at
                // all, so a capped promotion had no cap — a "first 100 guests"
                // offer would sail past 100 and the admin list would read
                // "4,812 / 100 used". Under load, two claims could also both
                // read 99 and both proceed.
                $locked = SpecialOffer::whereKey($offer->id)->lockForUpdate()->firstOrFail();
                abort_unless($locked->allowsRecipient($member), 404);

                // Release 7: the member's own bonus_points claim, before the
                // limits (which count it). One held from before release 7, or
                // offered to the member and not yet claimed, pays now; one
                // already paid answers again, paying nothing more (its key).
                $held = OfferBonus::paysPoints($locked)
                    ? MemberOffer::where('member_id', $member->id)->where('offer_id', $offerId)->first()
                    : null;
                if ($held) {
                    $paid = OfferBonus::paidLine($held);
                    if ($paid === null && $held->used_at !== null) {
                        abort(422, 'You have already used this offer.');
                    }
                    $points = (int) ($paid ?? $bonus->pay($held, $locked, $member))->points;

                    return $held;
                }

                if ($locked->usage_limit !== null && (int) $locked->times_used >= (int) $locked->usage_limit) {
                    abort(422, 'This offer has been fully claimed.');
                }

                $existingClaims = MemberOffer::where('member_id', $member->id)
                    ->where('offer_id', $offerId)
                    ->count();

                if ($locked->per_member_limit && $existingClaims >= $locked->per_member_limit) {
                    abort(422, 'You have already claimed this offer.');
                }

                // A previously-used claim must not be silently revived into a
                // fresh one: updateOrCreate on (member_id, offer_id) — which
                // is a unique pair — meant a member could re-claim the same
                // offer forever, so `per_member_limit` above 1 could never
                // actually be reached.
                $existing = MemberOffer::where('member_id', $member->id)
                    ->where('offer_id', $offerId)
                    ->first();

                if ($existing && $existing->used_at === null) {
                    return $existing; // already holding an unused claim
                }
                if ($existing) {
                    abort(422, 'You have already used this offer.');
                }

                $claim = MemberOffer::create([
                    'member_id'  => $member->id,
                    'offer_id'   => $offerId,
                    'status'     => 'claimed',
                    'claimed_at' => now(),
                    'expires_at' => $locked->end_date?->endOfDay(),
                ]);

                $locked->increment('times_used');

                // Release 7: a bonus_points offer gives its points now, and
                // there is nothing left to show at the desk.
                $points = (int) ($bonus->pay($claim, $locked, $member)?->points ?? 0);

                return $claim;
            });
        } catch (\Symfony\Component\HttpKernel\Exception\HttpException $e) {
            return response()->json(['message' => $e->getMessage()], $e->getStatusCode());
        }

        return response()->json(['message' => 'Offer claimed!', 'member_offer' => $memberOffer, 'points_awarded' => $points]);
    }
}
