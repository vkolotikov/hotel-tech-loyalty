<?php

namespace App\Http\Controllers\Api\V1\Member\Concerns;

use App\Models\LoyaltyMember;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Request;

/**
 * For a member endpoint that has nothing to say to an account without a membership (a staff member's account
 * opened in the members' app, or a member whose row was never made).
 *
 * The member route group has no member-only middleware, so each endpoint meets such an account itself. The ones
 * that read `$request->user()->loyaltyMember` and went on answered 500 (Nightwatch #22, June to November 2026: "Call to a
 * member function pointsTransactions() on null"), or asked the database for rows whose member id is null. With
 * this they answer 404 in a sentence, the same status and keys as `member/credit`.
 */
trait RequiresMembership
{
    /** The signed-in account's membership, or the 404 that says there is none. Nothing is written before it. */
    protected function membershipOf(Request $request): LoyaltyMember
    {
        $member = $request->user()?->loyaltyMember;

        if (! $member instanceof LoyaltyMember) {
            throw new HttpResponseException(response()->json([
                'error' => 'not_found',
                'message' => 'Your membership is not set up yet.',
            ], 404));
        }

        return $member;
    }
}
