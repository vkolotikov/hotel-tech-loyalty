<?php

namespace App\Http\Controllers\Api\V1\Member;

use App\Http\Controllers\Api\V1\Member\Concerns\RequiresMembership;
use App\Http\Controllers\Controller;
use App\Services\Loyalty\Credit\CreditLedger;
use App\Services\Loyalty\Members\MemberErasure;
use App\Services\LoyaltyService;
use App\Services\QrCodeService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\ValidationException;

class MemberController extends Controller
{
    use RequiresMembership;

    public function __construct(
        protected LoyaltyService $loyaltyService,
        protected QrCodeService $qrService,
    ) {}

    public function profile(Request $request): JsonResponse
    {
        $user = $request->user();

        // Finds the existing loyalty_member row, or heals a member-type user
        // that should have one but doesn't — legacy accounts that predate
        // the transactional register flow, or a User an admin created
        // without enrolling them. Without this, the mobile app shows a hard
        // 404. Null for a non-member token, same as the plain lookup did.
        $member = app(\App\Services\MemberProvisioner::class)->ensureForUser($user);

        if (!$member) {
            return response()->json([
                'message' => 'Your membership is not set up yet. Please contact reception.',
            ], 404);
        }

        $summary = $this->loyaltyService->getMemberSummary($member);

        // Surface the org's widget_token so the mobile app can deep-link into
        // the public booking / services / chat widgets (which all key off
        // widget_token in the URL). The token isn't a secret — it appears in
        // every embed snippet on the hotel's public site.
        $org = \App\Models\Organization::find($user->organization_id);

        return response()->json([
            'user'    => $user->only('id', 'name', 'email', 'phone', 'date_of_birth', 'nationality', 'language', 'avatar_url'),
            'member'  => $summary,
            'org'     => $org ? [
                'id'           => $org->id,
                'name'         => $org->name,
                'widget_token' => $org->widget_token,
                // Support contacts. The mobile Help screen previously shipped
                // a hard-coded support@hotel-loyalty.com and +1 (800) 123-4567
                // — a mailbox that bounces and a phone number that belongs to
                // nobody — to every tenant's members. Send the venue's own
                // details so "Email us" reaches the venue the member is
                // actually a member of; the client hides the row when null.
                'email'        => $org->email,
                'phone'        => $org->phone,
            ] : null,
        ]);
    }

    public function updateProfile(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name'              => 'sometimes|string|max:191',
            'phone'             => 'sometimes|nullable|string|max:20',
            'date_of_birth'     => 'sometimes|nullable|date',
            'nationality'       => 'sometimes|nullable|string|max:100',
            'language'          => 'sometimes|nullable|string|max:10',
            'email_notifications' => 'sometimes|boolean',
            'push_notifications'  => 'sometimes|boolean',
            'marketing_consent'   => 'sometimes|boolean',
            // Per-category opt-in. Mobile sends a partial object — we
            // merge with whatever is already there so a Settings screen
            // can ship one toggle at a time without clobbering the rest.
            'notification_preferences'           => 'sometimes|array',
            'notification_preferences.offers'    => 'sometimes|boolean',
            'notification_preferences.points'    => 'sometimes|boolean',
            'notification_preferences.tier'      => 'sometimes|boolean',
            'notification_preferences.stays'     => 'sometimes|boolean',
            // "Offers by SMS" (HexaTech Loyalty release 4, R4-4): the member's own SMS opt-in, off until they turn it on.
            'sms_consent'         => 'sometimes|boolean',
        ]);

        $user = $request->user();
        // The membership first: this used to save the account's half and only then fail on the missing membership,
        // so the person was shown an error for a change that had been kept (the class of Nightwatch #22).
        $member = $this->membershipOf($request);

        $user->update(array_filter($validated, fn($k) => in_array($k, ['name', 'phone', 'date_of_birth', 'nationality', 'language']), ARRAY_FILTER_USE_KEY));

        $memberFields = array_filter($validated, fn($k) => in_array($k, ['email_notifications', 'push_notifications', 'marketing_consent']), ARRAY_FILTER_USE_KEY);

        if (array_key_exists('notification_preferences', $validated)) {
            $existing = $member->notification_preferences ?: [];
            $memberFields['notification_preferences'] = array_merge($existing, $validated['notification_preferences']);
        }
        // Written by name, not through the model's fillable list (which the column postdates); kept as a boolean.
        if (array_key_exists('sms_consent', $validated)) {
            $member->forceFill(['sms_consent' => (bool) $validated['sms_consent']]);
        }

        $member->update($memberFields);

        return response()->json([
            'message' => 'Profile updated',
            'user'    => $user->only('id', 'name', 'email', 'phone', 'date_of_birth', 'nationality', 'language', 'avatar_url'),
            'member'  => $member,
        ]);
    }

    /**
     * PUT /v1/member/password — change the signed-in member's password.
     *
     * This did not exist. The mobile Settings screen sent current_password /
     * password / password_confirmation to PUT /v1/member/profile, whose
     * validate() call lists none of those keys — so Laravel dropped all three,
     * the endpoint returned 200 "Profile updated", and the app cheerfully
     * reported "Password updated successfully" while the password was never
     * touched. A member rotating a password they believe is compromised was
     * left with the old one still live.
     */
    public function updatePassword(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'current_password' => 'required|string',
            'password'         => 'required|string|min:8|confirmed',
        ]);

        $user = $request->user();

        // Hash::check throws on a hash it cannot parse, and CSV-imported
        // members carry a deliberately unusable '!imported:...' placeholder
        // rather than a bcrypt hash. Guard it, exactly as
        // AuthController::passwordMatches does, so a 500 never leaks out of a
        // wrong-password attempt.
        $matches = false;
        if ($user->password) {
            try {
                $matches = Hash::check($validated['current_password'], $user->password);
            } catch (\Throwable) {
                $matches = false;
            }
        }

        if (!$matches) {
            // 422 with a field-scoped error so the client can highlight the
            // right input; deliberately does not distinguish "wrong password"
            // from "no usable password set".
            throw ValidationException::withMessages([
                'current_password' => ['That password is incorrect.'],
            ]);
        }

        // The User model casts `password` as 'hashed', so assigning the plain
        // value hashes it once. Do NOT wrap in Hash::make here or it is hashed
        // twice and the member can never sign in again.
        $user->password = $validated['password'];
        $user->save();

        // Every other session for this member is now stale. Revoking them is
        // the point of a password change when the old one was compromised —
        // but keep the CURRENT token alive so the member is not signed out of
        // the app they just used to fix their security.
        try {
            $currentId = $request->user()->currentAccessToken()?->id;
            $query = $user->tokens();
            if ($currentId) {
                $query->where('id', '!=', $currentId);
            }
            $query->delete();
        } catch (\Throwable $e) {
            // Never fail the password change over session cleanup.
            Log::warning('Could not revoke other tokens after password change', [
                'user_id' => $user->id,
                'error'   => $e->getMessage(),
            ]);
        }

        return response()->json(['message' => 'Password updated']);
    }

    public function uploadAvatar(Request $request): JsonResponse
    {
        $request->validate([
            'avatar' => 'required|image|mimes:jpeg,png,jpg,webp|max:5120',
        ]);

        $user = $request->user();

        $org = (int) $user->organization_id;
        abort_unless($org > 0 && (int) app('current_organization_id') === $org, 403);
        $folder = 'avatars/user-'.$user->id;
        $previous = $user->avatar_url;
        $url = \App\Services\MediaService::upload($request->file('avatar'), $folder);
        $user->update(['avatar_url' => $url]);
        \App\Services\Loyalty\App\OwnMedia::forget($previous, $org, $folder);

        return response()->json([
            'message'    => 'Avatar updated',
            'avatar_url' => $url,
        ]);
    }

    public function card(Request $request): JsonResponse
    {
        $member = $request->user()->loyaltyMember()->with('tier')->firstOrFail();

        // Static QR encodes the member_number — permanent, scannable by staff.
        // Member number is unique per org and safe to encode (not a secret).
        //
        // We try PNG first (renders directly via the mobile <Image>) but PNG
        // requires the GD or Imagick PHP extension. On servers without it the
        // PngWriter throws — fall back to SVG (pure PHP, no extension) so the
        // mobile app always has something to render. The mobile side prefers
        // qr_svg when present and falls back to qr_image.
        $qrImage = null;
        try {
            $qrImage = 'data:image/png;base64,' . $this->qrService->generateStaticQr($member->member_number);
        } catch (\Throwable $e) {
            \Log::info('QR PNG generation failed, falling back to SVG', ['error' => $e->getMessage()]);
        }

        $qrSvg = null;
        try {
            $qrSvg = $this->qrService->generateStaticQrSvg($member->member_number);
        } catch (\Throwable $e) {
            \Log::warning('QR SVG generation failed', ['error' => $e->getMessage()]);
        }

        return response()->json([
            'member_number' => $member->member_number,
            'qr_image'      => $qrImage,
            'qr_svg'        => $qrSvg,
            'nfc_uid'       => $member->nfc_uid,
            'tier'          => $member->tier,
            'current_points'=> $member->current_points,
        ]);
    }

    /**
     * DELETE /v1/member/account
     *
     * Members can delete their own account from the mobile app. We
     * anonymize rather than hard-delete so the append-only points ledger
     * and related audit records remain intact (required for compliance +
     * analytics). The user's login is permanently revoked.
     *
     * Requires password re-confirmation to prevent accidental deletion
     * and to confirm account ownership on a device that may be shared.
     */
    public function deleteAccount(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'password'      => 'required|string',
            'confirmation'  => 'required|string|in:DELETE',
        ]);

        $user = $request->user();

        // Same guard as login: a non-bcrypt stored value (imported member
        // who has never claimed their account) must read as "wrong
        // password", not throw.
        $matches = false;
        try { $matches = Hash::check($validated['password'], (string) $user->password); }
        catch (\Throwable) { $matches = false; }

        if (!$matches) {
            throw ValidationException::withMessages([
                'password' => ['Incorrect password.'],
            ]);
        }

        $member = $user->loyaltyMember;

        try {
            DB::transaction(function () use ($user, $member) {
                // Release 7 (spec 2026-10-25 §3): the cashback credit is forfeited, as at a staff erasure — an `adjust`
                // line to zero, audited `credit.forfeited_on_erasure` — written by the ledger under the member row's
                // lock, in a savepoint of this transaction: a deletion that fails keeps the balance. The ledger rows stay.
                if ($member && Schema::hasTable('credit_transactions') && Schema::hasColumn('loyalty_members', 'credit_balance')) {
                    app(CreditLedger::class)->forfeitOnErasure($member, $user, byTheMember: true);
                }

                // Anonymize user-identifying fields. Keep the row so FKs
                // (points_transactions, bookings, audit_logs) stay valid.
                // The stub address is MemberErasure's, which the credit ledger recognises as a member's own deletion.
                $deletedEmail = MemberErasure::selfDeletedEmail((int) $user->id);
                $user->update([
                    'name'          => 'Deleted Member',
                    'email'         => $deletedEmail,
                    'phone'         => null,
                    'date_of_birth' => null,
                    'nationality'   => null,
                    'avatar_url'    => null,
                    'password'      => Hash::make(\Illuminate\Support\Str::random(64)),
                ]);

                if ($member) {
                    $member->update([
                        'is_active'       => false,
                        // NOT NULL and unique in production: a fresh random value retires the old QR code (null was
                        // refused by PostgreSQL, so the deletion failed and the member stayed).
                        'qr_code_token'   => 'erased-' . \Illuminate\Support\Str::random(48),
                        'last_activity_at'=> now(),
                    ]);
                }

                // Revoke all Sanctum tokens — immediate logout everywhere.
                $user->tokens()->delete();
            });
        } catch (\Throwable $e) {
            Log::error('Account deletion failed', [
                'user_id' => $user->id,
                'error'   => $e->getMessage(),
            ]);
            return response()->json([
                'message' => 'Could not delete account: ' . $e->getMessage(),
            ], 500);
        }

        // Release 9: the places the member held at events go back, as at a staff erasure (never failing the deletion).
        if ($member) {
            try {
                app(\App\Services\Loyalty\Events\EventSignUp::class)->releaseAll($member, \App\Services\Loyalty\Events\EventSignUp::PORTAL, $user);
            } catch (\Throwable $e) {
                Log::warning('account deletion: event sign-ups not released', ['member_id' => $member->id, 'error' => $e->getMessage()]);
            }
        }

        return response()->json([
            'message' => 'Your account has been deleted. We are sorry to see you go.',
        ]);
    }

    /**
     * Generate a QR code image for a member by ID (admin use).
     */
    public function memberQr(Request $request, int $memberId): JsonResponse
    {
        $member = \App\Models\LoyaltyMember::findOrFail($memberId);

        $qrImage = null;
        try {
            $qrImage = 'data:image/png;base64,' . $this->qrService->generateStaticQr($member->member_number);
        } catch (\Throwable $e) {
            return response()->json(['message' => 'Could not generate QR image'], 500);
        }

        return response()->json([
            'member_number' => $member->member_number,
            'qr_image'      => $qrImage,
        ]);
    }
}
