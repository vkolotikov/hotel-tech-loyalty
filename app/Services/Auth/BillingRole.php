<?php

namespace App\Services\Auth;

/**
 * What a role in the billing application means here, in one place (owner 2026-12-04).
 *
 * Three doors let somebody billing knows into an organisation — a session from billing (SaasAuthMiddleware),
 * sign-in with a password billing confirmed (AuthController::provisionLocalUserFromSaas) and billing's
 * activation link (AuthController::activateAccount) — and each had its own copy of this: a billing MANAGER
 * became a `manager` through the link and a `receptionist` through the other two, and the first door gave a
 * new receptionist other rights than the second.
 *
 * Billing has four roles (its `MemberRole`): OWNER, ADMIN, MANAGER, STAFF. Anything else, an empty role
 * included, is read as STAFF: an unknown word never makes an owner.
 *
 * The answer is for the moment somebody arrives. After that the Team page decides: only billing's OWNER is
 * still raised to `super_admin` by a later session (see `keepsOwner`), so the person who pays is never shut
 * out of their own organisation.
 */
final class BillingRole
{
    public static function local(mixed $billingRole): string
    {
        return match (self::read($billingRole)) {
            'OWNER' => 'super_admin',
            'ADMIN', 'MANAGER' => 'manager',
            default => 'receptionist',
        };
    }

    /**
     * The four rights of a staff row made for somebody who arrives from billing: everyone awards points;
     * redeeming, offers and analytics are a manager's (the sign-in's rule, and the Team page's for an
     * invitation).
     *
     * @return array{can_award_points: bool, can_redeem_points: bool, can_manage_offers: bool, can_view_analytics: bool}
     */
    public static function rights(string $localRole): array
    {
        $manages = in_array($localRole, ['super_admin', 'manager'], true);

        return [
            'can_award_points'   => true,
            'can_redeem_points'  => $manages,
            'can_manage_offers'  => $manages,
            'can_view_analytics' => $manages,
        ];
    }

    /** Billing's owner whose row here says something less: the one role a later session still corrects. */
    public static function keepsOwner(mixed $billingRole, ?string $localRole): bool
    {
        return self::read($billingRole) === 'OWNER' && $localRole !== 'super_admin';
    }

    private static function read(mixed $billingRole): string
    {
        return is_string($billingRole) ? strtoupper(trim($billingRole)) : '';
    }
}
