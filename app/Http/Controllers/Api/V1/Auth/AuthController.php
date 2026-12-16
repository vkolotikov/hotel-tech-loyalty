<?php

namespace App\Http\Controllers\Api\V1\Auth;

use App\Http\Controllers\Controller;
use App\Mail\VerificationCodeMail;
use App\Mail\WelcomeTrialMail;
use App\Models\AuditLog;
use App\Models\EmailVerificationCode;
use App\Models\LoyaltyMember;
use App\Models\Organization;
use App\Models\Staff;
use App\Models\User;
use App\Services\Auth\StaffSignIn;
use App\Services\Billing\PlanDisplayPrices;
use App\Services\GuestMemberLinkService;
use App\Services\Loyalty\Programme\ProgrammeOptions;
use App\Services\Loyalty\Visits\ReferralRewards;
use App\Services\LoyaltyService;
use App\Services\QrCodeService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Validation\ValidationException;

class AuthController extends Controller
{
    public function __construct(
        protected LoyaltyService $loyaltyService,
        protected QrCodeService $qrService,
        protected GuestMemberLinkService $linkService,
        protected ReferralRewards $referrals,
    ) {}

    public function register(Request $request): JsonResponse
    {
        $request->merge(['email' => strtolower(trim((string) $request->input('email')))]);
        $validated = $request->validate([
            'name'          => 'required|string|max:191',
            'email'         => ['required', 'email', \Illuminate\Validation\Rule::unique('users', 'email')->where('user_type', 'member')],
            'password'      => 'required|string|min:8|confirmed',
            'phone'         => 'nullable|string|max:20',
            'date_of_birth' => 'nullable|date',
            'nationality'   => 'nullable|string|max:100',
            'language'      => 'nullable|string|max:10',
            'referral_code' => 'nullable|string|max:20',
            // NOTE: `organization_id` is deliberately NOT accepted here.
            //
            // This endpoint is public and anonymous, and organization ids are
            // sequential, so accepting a caller-supplied id let anyone enrol
            // themselves into ANY tenant's loyalty programme just by counting
            // 1, 2, 3. Nothing legitimate sent it — the web portal has always
            // used org_token, and the only client that referenced it was a
            // mobile fallback gated on an env var that was set in no .env and
            // no eas.json profile.
            //
            // Public sign-up passes the org's widget_token instead: an
            // unguessable 32-char random string that is also revocable, and
            // the same token the booking/services/chat widgets use, so a venue
            // can put one link on their website.
            'org_token'     => 'nullable|string|max:191',
        ]);

        $validated['email'] = strtolower(trim($validated['email']));

        if (User::isPlatformOperatorEmail($validated['email'])) {
            throw ValidationException::withMessages(['email' => 'This address cannot be used for public registration.']);
        }

        // Bind org context for tenant-scoped queries (tier lookup, settings, etc.).
        // Resolvable only from the public token or an already-bound tenant —
        // never from a caller-supplied id, see the validation block above.
        $orgId = null;

        if (!$orgId && !empty($validated['org_token'])) {
            // resolveByToken also binds brand context, so the member lands
            // in the right brand of a multi-brand org.
            $brand = \App\Models\Brand::resolveByToken($validated['org_token']);
            $orgId = $brand?->organization_id;
        }

        if (!$orgId && app()->bound('current_organization_id')) {
            $orgId = app('current_organization_id');
        }

        // Fail here, clearly, rather than deep inside the transaction.
        // Without an org the tier lookup below runs unscoped and can pick
        // another tenant's tier, and the user row is written with a null
        // organization_id that TenantScope then fails closed on — a member
        // who can sign in and then sees an empty app. In practice it
        // surfaced as a 500 reading "No query results for model
        // [LoyaltyMember]", which tells the person signing up nothing.
        if (!$orgId) {
            return response()->json([
                'message' => 'We could not tell which loyalty programme you are joining. '
                           . 'Please use the sign-up link provided by the hotel.',
            ], 422);
        }

        if (!app()->bound('current_organization_id')) {
            app()->instance('current_organization_id', $orgId);
        }

        // Without the Loyalty module there is no programme to join (Part C; modules 2026-11-02), whatever tiers exist.
        if (\App\Models\Organization::lacksModule((int) $orgId, 'loyalty')) {
            return response()->json([
                'message' => 'Loyalty program is not configured for this hotel yet. Please contact reception.',
            ], 422);
        }

        // Resolve default tier up-front so we can fail cleanly before creating
        // any rows. Previously a missing tier would 500 on a null->id access
        // after the user row was already written, leaving an orphan.
        $tierQuery = \App\Models\LoyaltyTier::withoutGlobalScopes()
            ->where('is_active', true);
        if ($orgId) {
            $tierQuery->where('organization_id', $orgId);
        }
        $defaultTier = (clone $tierQuery)->where('min_points', 0)->first()
            ?? $tierQuery->orderBy('min_points')->first();

        if (!$defaultTier) {
            return response()->json([
                'message' => 'Loyalty program is not configured for this hotel yet. Please contact reception.',
            ], 422);
        }

        // Find referrer if code provided — scoped to same org. Release 7: a venue
        // whose referrals are off ignores the code (ReferralRewards::referrerFor).
        $referredBy = $this->referrals->referrerFor((int) $orgId, $validated['referral_code'] ?? null);

        try {
            $result = \DB::transaction(function () use ($validated, $orgId, $defaultTier, $referredBy) {
                $user = User::create([
                    'name'            => $validated['name'],
                    'email'           => $validated['email'],
                    'password'        => Hash::make($validated['password']),
                    'phone'           => $validated['phone'] ?? null,
                    'date_of_birth'   => $validated['date_of_birth'] ?? null,
                    'nationality'     => $validated['nationality'] ?? null,
                    'language'        => $validated['language'] ?? 'en',
                    'user_type'       => 'member',
                    'organization_id' => $orgId,
                ]);

                $member = LoyaltyMember::create([
                    'user_id'            => $user->id,
                    'member_number'      => $this->qrService->generateMemberNumber(),
                    'tier_id'            => $defaultTier->id,
                    'qr_code_token'      => hash_hmac('sha256', $user->id . now()->timestamp, config('app.key')),
                    'referral_code'      => $this->qrService->generateReferralCode(),
                    'referred_by'        => $referredBy?->id,
                    'joined_at'          => now(),
                    // Null when the venue's points never expire (release 7: expiry 0 = never).
                    'points_expiry_date' => $this->loyaltyService->expiresOn((int) $orgId),
                ]);

                // Award welcome bonus inside the same transaction — if it
                // fails, the whole registration rolls back instead of
                // leaving a zero-point orphan.
                $welcomeBonus = (int) ProgrammeOptions::get((int) $orgId, 'welcome_bonus_points');
                if ($welcomeBonus > 0) {
                    $this->loyaltyService->awardPoints($member, $welcomeBonus, 'Welcome bonus points', 'bonus');
                }

                // Record the referral in the ledger so the member-side
                // /v1/member/referral endpoint (which reads from
                // `referrals`) shows total_referrals + earnings, and
                // staff can see the network in the admin referrals page.
                // Pre-fix this row was never written — the bonuses
                // landed in points_transactions but the loyalty_members
                // referrals() relation was always empty.
                //
                // Release 7 (spec 2026-10-25 §4.5): the row starts
                // `pending` and both bonuses are paid at the friend's
                // first visit (ReferralRewards::qualify), unless the
                // venue's `referral_reward_on` is `signup` — then they
                // are paid here, inside this transaction, as before.
                if ($referredBy) {
                    $this->referrals->signedUp($member, $referredBy);
                }

                return ['user' => $user, 'member' => $member];
            });
        } catch (\Throwable $e) {
            \Log::error('Member register failed', [
                'email' => $validated['email'],
                'error' => $e->getMessage(),
                'file'  => $e->getFile() . ':' . $e->getLine(),
            ]);
            return response()->json([
                'message' => 'Registration failed: ' . $e->getMessage(),
            ], 500);
        }

        $user = $result['user'];
        $member = $result['member'];

        // Non-critical side effects — don't fail registration if they throw
        try { $this->linkService->linkMemberToGuests($member); }
        catch (\Throwable $e) { \Log::warning('linkMemberToGuests failed', ['member_id' => $member->id, 'error' => $e->getMessage()]); }

        $token = $user->createToken('mobile-app')->plainTextToken;

        return response()->json([
            'token'  => $token,
            'user'   => $user->fresh(),
            'member' => $member->fresh()->load('tier'),
        ], 201);
    }

    /**
     * Does this plaintext match the stored hash?
     *
     * Returns false — never throws — when the stored value is not a bcrypt
     * hash, which is the case for imported members whose password is
     * intentionally unusable until they claim the account.
     */
    private function passwordMatches(string $plain, ?string $hash): bool
    {
        if (!$hash) {
            return false;
        }

        try {
            return Hash::check($plain, $hash);
        } catch (\Throwable) {
            return false;
        }
    }

    public function login(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'email'    => 'required|email',
            'password' => 'required|string',
            'device'   => 'nullable|string|max:50',
            'user_type' => 'nullable|in:member,staff',
            'organization_id' => 'nullable|integer|min:1',
        ]);

        $validated['email'] = strtolower(trim($validated['email']));

        // No tenant context at login — bypass global scopes
        $candidates = User::withoutGlobalScopes()->where('email', $validated['email'])
            ->when($validated['user_type'] ?? null, fn ($q, $type) => $q->where('user_type', $type))
            ->when($validated['organization_id'] ?? null, fn ($q, $id) => $q->where('organization_id', $id))->get();
        $matching = $candidates->filter(fn (User $candidate) => $this->passwordMatches($validated['password'], $candidate->password));
        if ($matching->count() > 1) {
            throw ValidationException::withMessages(['email' => 'More than one account matches. Use your organisation sign-in link or reset the password for the account you need.']);
        }
        $user = $matching->first();
        // Guarded: BcryptHasher::check() THROWS on a stored value that is
        // not a bcrypt hash, and imported members deliberately carry one
        // that nothing can match (see MemberImportService). Unguarded, a
        // customer who tried to sign in before claiming their account got
        // a 500 reading "This password does not use the Bcrypt algorithm"
        // instead of "invalid credentials". A hash bcrypt cannot parse is
        // a hash no password matches.
        $localOk = $user !== null;

        // SaaS fallback: when local lookup fails, ask SaaS whether this
        // email+password combo is valid. Covers the case where a
        // super-admin created the user in the SaaS Companies / Users
        // page so the row only exists on the SaaS side. On success,
        // provision the local user (or sync the existing one's
        // password) so subsequent logins go straight to the local DB.
        if (!$localOk) {
            // A staff account whose password was SET HERE (a reset, an accepted invitation) signs in with that
            // password only. The fallback would otherwise accept the password billing still holds — the one just
            // replaced — and write it back over the new one (2026-12-02).
            $staffIds = $candidates->where('user_type', 'staff')->pluck('id');
            if ($staffIds->isNotEmpty() && EmailVerificationCode::whereIn('user_id', $staffIds)
                ->whereIn('purpose', ['reset', 'claim'])->whereNotNull('verified_at')->exists()) {
                throw ValidationException::withMessages([
                    'email' => ['The provided credentials are incorrect.'],
                ]);
            }
            $saasResult = $this->verifyAgainstSaas($validated['email'], $validated['password']);
            if (!$saasResult || ($validated['user_type'] ?? null) === 'member'
                || strtolower(trim($saasResult['user']['email'] ?? '')) !== $validated['email']
                || (isset($validated['organization_id']) && !Organization::whereKey($validated['organization_id'])
                    ->where('saas_org_id', $saasResult['organization']['id'] ?? '')->exists())) {
                throw ValidationException::withMessages([
                    'email' => ['The provided credentials are incorrect.'],
                ]);
            }
            $user = $this->provisionLocalUserFromSaas($saasResult, $validated['password']);
            if (isset($validated['organization_id']) && (int) $user->organization_id !== (int) $validated['organization_id']) {
                throw ValidationException::withMessages(['email' => 'The provided credentials are incorrect.']);
            }
        }

        return $this->loginResponse($user, $validated['device'] ?? 'api');
    }

    /** Password, mailbox and linked provider sign-ins all use the same local access checks and session payload. */
    public function loginResponse(User $user, string $device): JsonResponse
    {
        if ($user->isStaff() && !$user->isPlatformAdmin() && !Staff::withoutGlobalScopes()->where('organization_id', $user->organization_id)
            ->where('user_id', $user->id)->where('is_active', true)->exists()) {
            throw ValidationException::withMessages(['email' => 'Access to this organisation has been switched off.']);
        }

        // Bind org context so subsequent scoped queries work
        if ($user->organization_id) {
            app()->instance('current_organization_id', $user->organization_id);
        }

        $token = $user->createToken($device)->plainTextToken;

        // Industry Platform Plan mobile follow-up — the login response
        // mirrors /v1/auth/me's industry payload so the mobile app gets
        // industry + has_loyalty + industry_explicit at login time
        // without a second round-trip. The User Eloquent model gets the
        // extra fields appended; ->fresh() reload happens implicitly
        // via the JSON serialization picking up the appended array.
        $industry = \App\Models\Organization::DEFAULT_INDUSTRY;
        $industryExplicit = false;
        $org = null;
        if ($user->organization_id) {
            $org = \App\Models\Organization::find($user->organization_id);
            if ($org) {
                $industry = $org->resolved_industry;
                $industryExplicit = $org->hasExplicitIndustry();
            }
        }
        $userArray = $user->toArray();
        $userArray['loyalty_scan_only'] = \App\Services\Loyalty\Partners\PartnerAccess::authHint($user);
        $userArray['industry'] = $industry;
        $userArray['industry_explicit'] = $industryExplicit;
        // HexaTech's own operators (services.saas.platform_admin_emails), not
        // an organisation's owner: staff role super_admin is every owner's.
        $userArray['is_platform_admin'] = $user->isPlatformAdmin();
        $userArray['has_loyalty'] = app(\App\Services\IndustryPrompts\IndustryPromptService::class)
            ->for($industry)->hasLoyalty;

        // Workspaces beside the full admin (the appointments workspace): for
        // a staff user whose organisation has one — every organisation
        // unless switched off. The organisation is the one read above for
        // the industry: no second query.
        if ($user->isStaff() && ($workspaces = $org?->workspacesPayload())) {
            $userArray['workspaces'] = $workspaces;
        }

        $response = ['token' => $token, 'user' => $userArray];

        if ($user->isMember()) {
            $response['member'] = LoyaltyMember::withoutGlobalScopes()
                ->where('user_id', $user->id)->with('tier')->first();
        } elseif ($user->isStaff()) {
            $staff = Staff::withoutGlobalScopes()->where('user_id', $user->id)->first();
            try {
                $staff?->update(['last_login_at' => now()]);
            } catch (\Exception $e) {
                report($e);
            }
            $response['staff'] = $staff;
        }

        return response()->json($response, 200, ['Cache-Control' => 'no-store']);
    }

    /**
     * HMAC-signed call to SaaS /auth/service-verify-password. Returns
     * the SaaS-side user + primary-org payload on success, or null
     * when SaaS rejects or is unreachable. Fail-closed: any exception
     * or non-200 → null, so the caller still throws "credentials
     * incorrect" rather than leaking a partial signal.
     */
    private function verifyAgainstSaas(string $email, string $password): ?array
    {
        $saasApi = config('services.saas.api_url');
        $secret  = config('services.saas.jwt_secret', '');
        if (!$saasApi || !$secret) return null;

        $signature = hash_hmac('sha256', $email . '|verify-password', $secret);

        try {
            $res = Http::connectTimeout(2)->timeout(5)
                ->withHeaders(['X-Service-Signature' => $signature])
                ->post(rtrim($saasApi, '/') . '/auth/service-verify-password', [
                    'email'    => $email,
                    'password' => $password,
                ]);
        } catch (\Throwable $e) {
            \Log::warning('SaaS verify-password unreachable', ['error' => $e->getMessage()]);
            return null;
        }

        return $res->successful() ? $res->json() : null;
    }

    /**
     * After SaaS confirmed the password, make sure a local User row
     * (and the linking Organization + Staff row) exist, then sync the
     * local password to whatever the caller just typed so the next
     * login goes straight to the local DB without an extra round trip.
     *
     * Re-uses the same role-mapping that SaasAuthMiddleware does so a
     * user who logs in directly here ends up with the same admin role
     * they would have via the SSO handoff.
     */
    private function provisionLocalUserFromSaas(array $saasData, string $plainPassword): User
    {
        $email   = strtolower(trim($saasData['user']['email'] ?? ''));
        $name    = $saasData['user']['name'] ?? $email;
        $phone   = $saasData['user']['phone'] ?? null;
        $saasOrg = $saasData['organization'] ?? null;
        // One rule for every door somebody billing knows comes in by (BillingRole, 2026-12-04).
        $localRole = \App\Services\Auth\BillingRole::local($saasOrg['role'] ?? null);

        // Find-or-create the local org linked to SaaS.
        $org = null;
        if ($saasOrg && !empty($saasOrg['id'])) {
            $org = Organization::where('saas_org_id', $saasOrg['id'])->first();
            if (!$org) {
                $baseSlug = $saasOrg['slug'] ?? \Illuminate\Support\Str::slug((string) $saasOrg['id']);
                $slug = $baseSlug;
                $i = 1;
                while (Organization::where('slug', $slug)->exists()) {
                    $slug = $baseSlug . '-' . $i++;
                }
                // Phase 2 — stamp industry on the local org BEFORE
                // setupDefaults runs. `setupDefaults()` reads
                // `$org->resolved_industry` to decide whether to seed
                // Bronze→Diamond tiers + hotel benefits; without this
                // stamp the accessor falls back to 'hotel' on a fresh
                // org and a beauty / medical / restaurant org would
                // silently get hotel loyalty defaults. The SaaS-side
                // `service-verify-password` response carries the org's
                // industry exactly for this purpose.
                $org = Organization::create([
                    'saas_org_id' => $saasOrg['id'],
                    'name'        => $saasOrg['name'] ?? 'Organization',
                    'slug'        => $slug,
                    'industry'    => Organization::normaliseIndustry($saasOrg['industry'] ?? null),
                ]);
                try {
                    app(\App\Services\OrganizationSetupService::class)->setupDefaults($org);
                } catch (\Throwable $e) {
                    \Log::warning('OrganizationSetupService::setupDefaults failed during SaaS-fallback login', [
                        'org_id' => $org->id,
                        'error'  => $e->getMessage(),
                    ]);
                }
            }
        }

        // Find-or-create the local user.
        if (!$org || $email === '') {
            throw ValidationException::withMessages(['email' => 'The account service did not identify an organisation.']);
        }
        // Creation hooks must use the verified tenant, even if a prior context
        // was bound earlier in this request (or in a long-lived worker).
        app()->instance('current_organization_id', $org->id);
        app()->forgetInstance('current_brand_id');
        $user = User::withoutGlobalScopes()->where('email', $email)->where('user_type', 'staff')
            ->where('organization_id', $org->id)->first();
        if (!$user) {
            $user = User::create([
                'name'            => $name,
                'email'           => $email,
                'phone'           => $phone,
                'password'        => Hash::make($plainPassword),
                'user_type'       => 'staff',
                'organization_id' => $org?->id,
            ]);
        } else {
            // Sync the local password to the just-verified one so the
            // next login bypasses the SaaS roundtrip. Safe: SaaS just
            // confirmed the user knows this password.
            $user->password = Hash::make($plainPassword);
            if (!$user->organization_id && $org) {
                $user->organization_id = $org->id;
            }
            $user->save();
        }

        // Ensure a Staff row exists for admin access. Use the SaaS-mapped
        // role on creation; don't downgrade an existing one (an admin in
        // loyalty may have been promoted locally beyond their SaaS role).
        if ($org) {
            $staff = Staff::withoutGlobalScopes()
                ->where('user_id', $user->id)
                ->where('organization_id', $org->id)
                ->first();
            if (!$staff) {
                try {
                    Staff::withoutGlobalScopes()->create([
                        'organization_id' => $org->id,
                        'user_id'         => $user->id,
                        'role'            => $localRole,
                        ...\App\Services\Auth\BillingRole::rights($localRole),
                    ]);
                } catch (\Throwable $e) {
                    \Log::warning('Staff seed failed during SaaS-fallback login', [
                        'user_id' => $user->id,
                        'org_id'  => $org->id,
                        'error'   => $e->getMessage(),
                    ]);
                }
            }
        }

        return $user;
    }

    public function me(Request $request): JsonResponse
    {
        $user = $request->user();
        // Bypass scopes for relationship loading — user may not have tenant context yet
        $member = LoyaltyMember::withoutGlobalScopes()
            ->where('user_id', $user->id)->with('tier')->first();
        $staff = Staff::withoutGlobalScopes()
            ->where('user_id', $user->id)->first();

        // Industry Platform Plan Phase 1 — surface the resolved industry on
        // the bootstrap payload so the SPA can immediately apply
        // industry-aware behaviour (sidebar gating, dashboard KPIs, AI
        // vocabulary, mobile theme). Reads via the fallback chain on
        // Organization (column → crm_settings.industry_preset → 'hotel')
        // so legacy hotel orgs return a sensible value before the Phase 10
        // backfill writes the column. `industry_explicit` distinguishes a
        // real choice from a defaulted-to-hotel fallback — Phase 4's
        // mismatch banner uses this to avoid prompting orgs that have
        // never explicitly picked an industry yet.
        // Organization model is the tenant root — does NOT use
        // BelongsToOrganization itself, so no global scope to bypass.
        $industry = \App\Models\Organization::DEFAULT_INDUSTRY;
        $industryExplicit = false;
        $org = null;
        if ($user->organization_id) {
            $org = \App\Models\Organization::find($user->organization_id);
            if ($org) {
                $industry = $org->resolved_industry;
                $industryExplicit = $org->hasExplicitIndustry();
            }
        }

        $data = [
            'id'        => $user->id,
            'loyalty_scan_only' => \App\Services\Loyalty\Partners\PartnerAccess::authHint($user),
            'name'      => $user->name,
            'email'     => $user->email,
            'phone'     => $user->phone,
            'user_type' => $user->user_type,
            'avatar_url'=> $user->avatar_url,
            // Admin SPA reads this on bootstrap to set the i18n locale.
            // Stored as a 2-letter code (en/ru/de/fr/es); see MeController.
            'language'  => $user->language ?: 'en',
            'loyalty_member' => $member,
            'staff'     => $staff,
            // Industry Platform Plan — the SPA gates UI on this. See
            // apps/loyalty/INDUSTRY_PLATFORM_PLAN.md.
            'industry'          => $industry,
            'industry_explicit' => $industryExplicit,
            // HexaTech's own operators (services.saas.platform_admin_emails).
            // Not the organisation owner: staff role super_admin is every
            // owner's. The SPA gates operator-only previews on this.
            'is_platform_admin' => $user->isPlatformAdmin(),
            // Phase 8.x mobile follow-up — derived from the industry
            // profile so the mobile member app can gate the "Add to
            // Apple/Google Wallet" button without probing the
            // endpoints. Medical orgs (decision #5) return false;
            // every other industry returns true. Reading via the
            // IndustryPromptProfile keeps the policy single-sourced.
            'has_loyalty'       => app(\App\Services\IndustryPrompts\IndustryPromptService::class)
                ->for($industry)->hasLoyalty,
        ];

        // Same rule as login(): only staff, only when a workspace is on, from
        // the organisation already read above.
        if ($user->isStaff() && ($workspaces = $org?->workspacesPayload())) {
            $data['workspaces'] = $workspaces;
        }
        return response()->json($data);
    }

    public function logout(Request $request): JsonResponse
    {
        // Only a personal access token is a row to delete. A request signed in with billing's own
        // token (SaasAuthMiddleware) carries none, and a cookie session carries Sanctum's transient
        // one: neither has anything here to revoke, and signing out of them is not an error
        // (Nightwatch #41, 2026-11-23: a 500 on every such sign-out).
        $token = $request->user()?->currentAccessToken();
        if ($token instanceof \Illuminate\Database\Eloquent\Model) {
            $token->delete();
        }

        return response()->json(['message' => 'Logged out successfully']);
    }

    /**
     * POST /v1/auth/apply-industry — Re-apply an industry preset to the
     * caller's org. Used by:
     *   1. The Phase 4 sub-domain mismatch banner (admin lands on
     *      beauty-tech.uk but org.industry='hotel' → one-tap switch).
     *   2. Phase 10's in-app Settings → Industry switcher.
     *   3. Recovery path when Phase 2 signup's preset-apply step
     *      failed (audit row `signup.preset_apply_failed`).
     *
     * **Data-safety contract**: when the caller's org has any data in
     * inquiries / loyalty_members / reservations / booking_mirror /
     * guests / corporate_accounts / lead_form_submissions / tasks /
     * planner_tasks / activities / chat_conversations, the body MUST
     * include `acknowledge: true`. Otherwise we return 409 with a
     * structured `changes` array the UI can render in a confirmation
     * modal. This prevents a Phase 4 banner click from silently
     * reshaping a fully-populated workspace.
     *
     * Throttled at 5 requests / minute per Sanctum token via the route
     * (`throttle:5,1`). This is a per-session token throttle, not a
     * per-org daily limit — two admins in the same org can each issue
     * 5/min independently. A stricter per-org RateLimiter (1 switch /
     * 24h per org) is documented as a Phase 10 hardening item
     * alongside the in-app Settings → Industry switcher; until then the
     * acknowledge gate plus the audit log + the UI's confirmation
     * modal are the load-bearing safety controls.
     */
    public function applyIndustry(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'industry'    => 'required|string|max:32',
            'acknowledge' => 'nullable|boolean',
        ]);

        $user = $request->user();
        if (!$user || !$user->organization_id) {
            return response()->json(['error' => 'No organization context'], 422);
        }

        $industry = \App\Models\Organization::normaliseIndustry($validated['industry']);
        if ($industry === null) {
            return response()->json([
                'error' => "Unknown industry '{$validated['industry']}'. Allowed: " . implode(', ', \App\Models\Organization::INDUSTRIES),
            ], 422);
        }

        $org = \App\Models\Organization::find($user->organization_id);
        if (!$org) return response()->json(['error' => 'Organization not found'], 404);

        // No-op when the org is already on the requested industry. Save
        // a wasted preset apply + audit row + the throttle slot.
        if ($org->resolved_industry === $industry) {
            return response()->json([
                'message'  => 'Already configured for ' . $industry,
                'industry' => $industry,
                'changed'  => false,
            ]);
        }

        // Bind tenant context — preset services read crm_settings via
        // tenant scope (BelongsToOrganization), so without this the
        // updateOrCreate calls would fail-closed and quietly write
        // nothing.
        app()->instance('current_organization_id', $org->id);

        // Existing-data check. We probe every tenant-scoped table that
        // carries customer-visible work a preset switch will reshape or
        // relabel — the count itself isn't the gate, the existence of
        // ANY data is. The acknowledge flag is the user's "yes, I read
        // the warnings" signal; the UI must surface the `changes` list
        // to them first.
        //
        // Service businesses (beauty / medical / restaurant) typically
        // populate guests + tasks + planner_tasks + activities + chat
        // conversations + lead_form_submissions BEFORE they have any
        // loyalty_members / reservations / booking_mirror rows. Probing
        // only the booking-engine tables would have let those orgs slip
        // through the gate.
        $probeTables = [
            'inquiries',
            'loyalty_members',
            'reservations',
            'booking_mirror',
            'guests',
            'corporate_accounts',
            'lead_form_submissions',
            'tasks',
            'planner_tasks',
            'activities',
            'chat_conversations',
        ];
        $hasData = false;
        foreach ($probeTables as $t) {
            try {
                if (\DB::table($t)->where('organization_id', $org->id)->exists()) {
                    $hasData = true;
                    break;
                }
            } catch (\Illuminate\Database\QueryException) {
                // Table missing in a partial-deploy environment — ignore
                // and continue probing. We err on the side of "no data"
                // here because the acknowledge gate is opt-in.
            }
        }

        if ($hasData && empty($validated['acknowledge'])) {
            return response()->json([
                'error'       => 'Industry change against an org with existing data requires acknowledge=true.',
                'requires_acknowledge' => true,
                'from'        => $org->resolved_industry,
                'to'          => $industry,
                'changes'     => [
                    'Sidebar labels + vocabulary will swap to ' . $industry . ' terminology',
                    'CRM pipeline + stages will be replaced with the ' . $industry . ' preset (existing inquiries migrate by stage kind — won / lost / open)',
                    'Lost-reason taxonomy will be reseeded (in-use reasons soft-deactivated, never deleted)',
                    'Custom fields will be reseeded (existing custom_data on entities is preserved)',
                    'Planner: the ' . $industry . ' task groups + starter templates are added (your own groups, icons, colours and templates stay)',
                    // Phase 5 — loyalty-side reshapes now happen inside
                    // the same transaction. Surface them so the
                    // acknowledge gate is honest:
                    //   - tiers + benefits add by name (existing rows
                    //     preserved when org already has members)
                    //   - welcome bonus is ONLY rewritten when org has
                    //     zero members (a hotel admin's hand-tuned bonus
                    //     never silently flips to a different industry's
                    //     default)
                    'Loyalty tiers + benefits will be added by name (existing tiers + benefits preserved); welcome bonus reseeded ONLY for orgs without members',
                    'Chatbot identity blurb will be re-seeded for ' . $industry . ' (custom assistant_name stays)',
                    'Existing customer / member / reservation / booking data is NOT deleted',
                ],
            ], 409);
        }

        $beforeIndustry = $org->resolved_industry;

        $loyaltySummary = null;
        try {
            \DB::transaction(function () use ($org, $industry, $beforeIndustry, &$loyaltySummary) {
                $org->industry = $industry;
                $org->save();

                app(\App\Services\IndustryPresetService::class)->apply($industry);
                app(\App\Services\PlannerPresetService::class)->apply($industry);
                // Loyalty preset resolves the canonical industry id
                // (medical → its own `medical` preset; hospitality →
                // restaurant; legal, services → professional_services; real_estate,
                // education → their own presets; hotel → hotel_classic) so
                // the industry switcher writes industry-appropriate tiers +
                // benefits + welcome bonus instead of stranding the org on
                // the previous industry's loyalty config.
                $loyaltySummary = app(\App\Services\LoyaltyPresetService::class)->apply($industry, $org->id);

                // Re-theme to match. setupDefaults uses firstOrCreate, so
                // it would NOT update rows that already exist — an org
                // that switched from hotel to fitness kept the gold
                // palette and a "Stay Feedback" review form while
                // everything else moved. These two are cosmetic and
                // industry-derived, so re-stamping them is safe; anything
                // the admin has hand-edited is preserved by the guards
                // below.
                $setup = app(\App\Services\OrganizationSetupService::class);
                $newColor = $setup::industryPrimaryColor($industry);
                $oldColor = $setup::industryPrimaryColor($beforeIndustry ?? 'hotel');

                $colorRow = \App\Models\HotelSetting::withoutGlobalScopes()
                    ->where('organization_id', $org->id)
                    ->where('key', 'primary_color')
                    ->first();

                // Only move the palette when it is still the PREVIOUS
                // industry's default — a custom brand colour is the
                // admin's, not ours to overwrite.
                if ($colorRow && strcasecmp((string) $colorRow->value, $oldColor) === 0) {
                    $colorRow->update(['value' => $newColor]);
                }

                $copy = $setup::reviewFormCopy($industry);
                $oldCopy = $setup::reviewFormCopy($beforeIndustry ?? 'hotel');
                $form = \App\Models\ReviewForm::withoutGlobalScopes()
                    ->where('organization_id', $org->id)
                    ->where('is_default', true)
                    ->first();

                // Same rule: only relabel a form still carrying the old
                // industry's stock wording.
                if ($form && $form->name === $oldCopy['name']) {
                    $config = is_array($form->config) ? $form->config : [];
                    if (($config['intro_text'] ?? null) === $oldCopy['intro']) {
                        $config['intro_text'] = $copy['intro'];
                    }
                    $form->update(['name' => $copy['name'], 'config' => $config]);
                }
            });
        } catch (\Throwable $e) {
            report($e);
            \App\Models\AuditLog::record(
                'industry.apply_failed',
                $org,
                ['from' => $beforeIndustry, 'to' => $industry, 'error' => $e->getMessage()],
                [],
                $user,
                "Industry apply failed: {$beforeIndustry} → {$industry}"
            );
            return response()->json(['error' => 'Industry apply failed: ' . $e->getMessage()], 500);
        }

        \App\Models\AuditLog::record(
            'industry.applied',
            $org,
            [
                'industry'        => $industry,
                'acknowledge'     => (bool) ($validated['acknowledge'] ?? false),
                // Phase 5 — surface loyalty no-op signal + summary so
                // an audit-log reader can distinguish a real loyalty
                // reshape (hotel→beauty: tiers added by name) from a
                // medical short-circuit (no tiers touched).
                'loyalty_noop'    => (bool) ($loyaltySummary['noop'] ?? false),
                'loyalty_summary' => $loyaltySummary,
            ],
            ['industry' => $beforeIndustry],
            $user,
            "Industry switched: {$beforeIndustry} → {$industry}"
            . (($loyaltySummary['noop'] ?? false) ? ' (loyalty no-op — medical industry)' : '')
        );

        return response()->json([
            'message'         => 'Industry applied.',
            'industry'        => $industry,
            'from'            => $beforeIndustry,
            'changed'         => true,
            // Phase 5 — surface the loyalty summary so the UI can
            // render a "what was just done" confirmation (e.g. "5
            // tiers added by name, 0 benefits replaced, welcome bonus
            // preserved (existing members)").
            'loyalty_summary' => $loyaltySummary,
        ]);
    }

    public function updatePushToken(Request $request): JsonResponse
    {
        $validated = $request->validate(['expo_push_token' => 'required|string']);
        $member = LoyaltyMember::withoutGlobalScopes()
            ->where('user_id', $request->user()->id)->first();
        if ($member) {
            $member->update(['expo_push_token' => $validated['expo_push_token']]);
        }
        return response()->json(['message' => 'Push token updated']);
    }

    /**
     * Before signing out, the members' app forgets this phone: the member's push token is cleared, but only while it is
     * the one this phone sent (another phone that registered since keeps it). Answers whether it was cleared.
     */
    public function forgetPushToken(Request $request): JsonResponse
    {
        $validated = $request->validate(['expo_push_token' => 'required|string|max:255']);
        $cleared = LoyaltyMember::withoutGlobalScopes()
            ->where('user_id', $request->user()->id)
            ->where('expo_push_token', $validated['expo_push_token'])
            ->update(['expo_push_token' => null]);

        return response()->json(['cleared' => $cleared > 0]);
    }

    /**
     * POST /v1/auth/send-code — Send a 6-digit verification code to the email.
     */
    public function sendVerificationCode(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'email' => 'required|email|max:191',
            'name'  => 'nullable|string|max:191',
            'purpose' => 'nullable|string|in:verify,claim',
        ]);

        // Normalize email — verification codes are matched on exact equality,
        // so stray casing or whitespace between send/verify breaks the flow.
        $validated['email'] = strtolower(trim($validated['email']));
        $purpose = $validated['purpose'] ?? 'verify';
        $store = \App\Support\SharedCache::store();
        $sendKey = 'verification-send:' . $purpose . ':' . sha1($validated['email']);

        // Atomic across replicas, including requests for an unknown member.
        // Resends reuse the original proof, so created_at cannot track the last send.
        if (!$store->add($sendKey, true, now()->addMinute())) {
            // `code_sent`: whether a code really is on its way (sign-up only). The sign-up page showed "enter the
            // code we sent" for every 429, also when the request that took this lock had failed before sending
            // anything — the person then waited for an email that was never sent (2026-12-02).
            return response()->json([
                'error' => 'Please wait before requesting another code.',
                'code_sent' => $purpose === 'verify' && $this->liveSignupCode($validated['email']) !== null,
            ], 429);
        }

        if ($purpose === 'claim') {
            // The public member activation form never chooses a tenant/account by row order.
            // Staff invitations keep their own bound grants; generic signup proof is separate.
            $users = User::where('email', $validated['email'])->where('user_type', 'member')->limit(2)->get();
            if ($users->count() !== 1) {
                return response()->json(['message' => 'Verification code sent.']);
            }
            $record = EmailVerificationCode::issueFor($users->first(), 'claim', now()->addMinutes(15), reuseUnexpired: true);

            return $this->queueVerificationCode($record, $validated, $sendKey, genericClaim: true);
        }

        // Rate limit: max 1 code per email per 60 seconds
        $recent = EmailVerificationCode::where('email', $validated['email'])
            ->whereNull('user_id')->where(fn ($q) => $q->where('purpose', 'verify')->orWhereNull('purpose'))
            ->where('created_at', '>', now()->subMinutes(1))
            ->exists();

        if ($recent) {
            return response()->json(['error' => 'Please wait before requesting another code.', 'code_sent' => true], 429);
        }

        // SMTP retries and mailbox delivery can reorder messages. Every resend
        // during the original window carries the same code, with no new lifetime.
        $record = EmailVerificationCode::where('email', $validated['email'])
            ->whereNull('user_id')->where(fn ($q) => $q->where('purpose', 'verify')->orWhereNull('purpose'))
            ->whereNull('verified_at')->where('expires_at', '>', now())->latest('id')->first();

        if (!$record) {
            EmailVerificationCode::where('email', $validated['email'])
                ->whereNull('user_id')->where(fn ($q) => $q->where('purpose', 'verify')->orWhereNull('purpose'))
                ->whereNull('verified_at')->delete();
            do {
                $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
            } while (EmailVerificationCode::where('email', $validated['email'])->where('code', $code)->exists());

            $record = EmailVerificationCode::create([
                'email' => $validated['email'], 'purpose' => 'verify', 'code' => $code,
                'expires_at' => now()->addMinutes(15),
            ]);
        }

        return $this->queueVerificationCode($record, $validated, $sendKey);
    }

    private function queueVerificationCode(EmailVerificationCode $record, array $validated, string $sendKey, bool $genericClaim = false): JsonResponse
    {
        try {
            // queue() instead of send() — VerificationCodeMail now
            // implements ShouldQueue. A transient SMTP outage no longer
            // 500s the request or reveals account existence via the
            // error side channel.
            Mail::to($validated['email'])->queue(new VerificationCodeMail($record->code, $validated['name'] ?? ''));
        } catch (\Exception $e) {
            report($e);
            // Drop the row we just wrote. startTrial gates on "a code exists
            // for this email" — leaving an undeliverable code behind turned
            // the client's 502 fallback into a dead end: it skipped the
            // verify step, then startTrial rejected the signup with 422
            // "Email not verified" for a code that was never sent.
            if ($record->wasRecentlyCreated) {
                $record->delete();
            }
            // Account existence must not be exposed by a transport failure.
            if ($genericClaim) {
                return response()->json(['message' => 'Verification code sent.']);
            }
            \App\Support\SharedCache::store()->forget($sendKey);
            // Remembered for a quarter of an hour: startTrial lets a sign-up through unverified ONLY for an address
            // this application itself failed to send a code to (see mailIsDown()).
            \App\Support\SharedCache::store()->put(self::mailDownKey($validated['email']), true, now()->addMinutes(15));
            return response()->json(['error' => 'Could not send verification email. Please try again.'], 502);
        }

        if (!$genericClaim) {
            \App\Support\SharedCache::store()->forget('verify_attempts:' . $validated['email']);
        }
        return response()->json(['message' => 'Verification code sent.']);
    }

    /** The unverified, unexpired sign-up code of an address, or null. */
    private function liveSignupCode(string $email): ?EmailVerificationCode
    {
        return EmailVerificationCode::where('email', $email)
            ->whereNull('user_id')->where(fn ($q) => $q->where('purpose', 'verify')->orWhereNull('purpose'))
            ->whereNull('verified_at')->where('expires_at', '>', now())->latest('id')->first();
    }

    private static function mailDownKey(string $email): string
    {
        return 'verification-unavailable:' . sha1(strtolower(trim($email)));
    }

    /**
     * Whether a sign-up may go through with no verified email.
     *
     * Only when verification cannot be had: no real mail transport is configured (local development, tests), or
     * this application just failed to send this address its code (queueVerificationCode() remembers that for 15
     * minutes). The old rule was "no code was ever requested for this address", which anyone met by posting to
     * /v1/auth/trial directly: an account, and its registration at billing, for an address they did not control
     * (2026-12-02).
     */
    private function mailIsDown(string $email): bool
    {
        if (in_array((string) config('mail.default'), ['log', 'array', ''], true)) {
            return true;
        }

        return (bool) \App\Support\SharedCache::store()->get(self::mailDownKey($email), false);
    }

    /**
     * POST /v1/auth/verify-code — Verify the 6-digit code.
     */
    public function verifyCode(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'email' => 'required|email',
            'code'  => 'required|string|size:6',
        ]);

        $validated['email'] = strtolower(trim($validated['email']));
        $validated['code']  = trim($validated['code']);

        // Brute-force protection: max 5 failed attempts per email per 15 minutes
        $attemptKey = 'verify_attempts:' . strtolower($validated['email']);
        $attempts = (int) \App\Support\SharedCache::store()->get($attemptKey, 0);
        if ($attempts >= 5) {
            return response()->json(['error' => 'Too many verification attempts. Please request a new code.'], 429);
        }

        // Deliberately NOT filtered on verified_at. startTrial accepts a
        // verification up to 30 minutes old, and re-entering a code that was
        // already verified is a normal flow: the trial request failed (email
        // collision, network), the UI put the user back on the code screen,
        // and they typed the same six digits again. The old whereNull filter
        // made that read as "Invalid verification code" AND count as a failed
        // attempt — five of those locked the address out for 15 minutes in
        // the middle of an honest signup.
        $record = EmailVerificationCode::where('email', $validated['email'])
            ->whereNull('user_id')->where(fn ($q) => $q->where('purpose', 'verify')->orWhereNull('purpose'))
            ->where('code', $validated['code'])
            ->latest()
            ->first();

        if (!$record) {
            \App\Support\SharedCache::store()->put($attemptKey, $attempts + 1, now()->addMinutes(15));
            return response()->json(['error' => 'Invalid verification code.'], 422);
        }

        // Already verified and still inside startTrial's acceptance window —
        // same success, no attempt burned.
        if ($record->verified_at !== null) {
            if ($record->verified_at->gt(now()->subMinutes(30))) {
                \App\Support\SharedCache::store()->forget($attemptKey);
                return response()->json(['verified' => true]);
            }
            return response()->json(['error' => 'Code has expired. Please request a new one.'], 422);
        }

        if ($record->isExpired()) {
            return response()->json(['error' => 'Code has expired. Please request a new one.'], 422);
        }

        $record->update(['verified_at' => now()]);

        // Clear attempt counter on success
        \App\Support\SharedCache::store()->forget($attemptKey);

        return response()->json(['verified' => true]);
    }

    /**
     * GET /v1/plans — Proxy to SaaS platform to fetch available plans.
     */
    public function plans(Request $request): JsonResponse
    {
        $saasApi = config('services.saas.api_url');
        if (!$saasApi) {
            return response()->json(['plans' => []]);
        }

        try {
            $response = Http::timeout(5)->get("{$saasApi}/billing/plans");
            $body = $response->json();
            // The full plan pickers (the umbrella sign-up, the full admin's Billing) keep the plans they always listed:
            // Loyalty and Content on their own are sold on their own pages (/v1/modules); the Appointments plan stays.
            if (is_array($body) && is_array($body['plans'] ?? null)) {
                $plans = array_filter($body['plans'], fn ($plan) => is_array($plan)
                    && (($plan['slug'] ?? null) === 'appointments'
                        || \App\Support\PlanModules::fromPlanSlug($plan['slug'] ?? null) === null));
                $prices = PlanDisplayPrices::forRequest($request);
                $body['plans'] = array_values(array_map($prices->withEstimates(...), $plans));
            }
            return response()->json($body);
        } catch (\Exception $e) {
            return response()->json(['plans' => [], 'error' => 'Could not fetch plans']);
        }
    }

    /**
     * The industries billing's `POST /auth/register` accepts (hotel-tech-saas AuthController::register, its `industry`
     * rule). A change there is a change here.
     */
    private const BILLING_INDUSTRIES = ['hotel', 'beauty', 'medical', 'restaurant', 'legal', 'real_estate', 'education', 'fitness', 'hospitality'];

    /**
     * POST /v1/auth/trial — Register on SaaS platform, start trial, create local staff user.
     */
    public function startTrial(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name'       => 'required|string|max:191',
            'email'      => 'required|email|max:191',
            'phone'      => 'required|string|max:30',
            'password'   => $request->has('trial_ticket') ? 'prohibited' : 'required|string|min:8',
            'trial_ticket' => 'sometimes|required|string|size:64',
            // 100, not 191: the name is copied into the set-up of the new workspace (the chat widget's company name,
            // the assistant's name: 180 and 120 characters there). A longer one finished the sign-up with a workspace
            // half set up; on PostgreSQL staff.hotel_name (100 until 2026-12-02) failed it outright.
            'hotel_name' => 'required|string|max:100',
            'plan'       => 'nullable|string|max:50',
            // Language preference picked at signup — persisted on the user
            // so they get the right locale on every device the first time
            // they sign in. Whitelist matches MeController::SUPPORTED_LANGUAGES.
            'language'   => 'nullable|string|in:en,ru,de,fr,es',
            // Industry Platform Plan Phase 2 — captured at signup by
            // Login.tsx (sub-brand hostname OR umbrella picker). Optional
            // on wire so legacy clients keep working; we validate +
            // normalise via Organization::normaliseIndustry below and
            // fall back to 'hotel' when missing / invalid (existing
            // hotel-only behaviour for clients that don't send it).
            'industry'   => 'nullable|string|max:32',
        ]);

        $validated['email'] = strtolower(trim($validated['email']));
        if (isset($validated['trial_ticket'])) {
            // Both stores still require a password hash. No client chooses or receives this random secret.
            $validated['password'] = bin2hex(random_bytes(32)).'Aa1!';

            return StaffSignIn::startTrial($validated['trial_ticket'], $validated['email'],
                fn (?array $identity) => $this->provisionTrial($request, $validated, $identity));
        }

        return $this->provisionTrial($request, $validated, null);
    }

    private function provisionTrial(Request $request, array $validated, ?array $identity): JsonResponse
    {
        $passwordless = isset($validated['trial_ticket']);
        // Normalise + validate the picked industry. Aliases
        // (`hospitality` → `restaurant`) are translated here so the
        // column holds canonical ids only. Invalid / missing falls back
        // to 'hotel' which matches today's behaviour for orgs that
        // haven't picked.
        $industry = \App\Models\Organization::normaliseIndustry($validated['industry'] ?? null)
            ?? \App\Models\Organization::DEFAULT_INDUSTRY;

        // Require a verified email — unless verification cannot be had at all (see mailIsDown()): then the sign-up
        // goes through unverified and is recorded as such below.
        $emailVerified = $passwordless || EmailVerificationCode::where('email', $validated['email'])
            ->whereNull('user_id')->where(fn ($q) => $q->where('purpose', 'verify')->orWhereNull('purpose'))
            ->whereNotNull('verified_at')
            ->where('verified_at', '>', now()->subMinutes(30))
            ->exists();
        if (!$emailVerified && !$this->mailIsDown($validated['email'])) {
            return response()->json(['error' => 'Email not verified. Please verify your email first.'], 422);
        }

        // A signup can resume only a credential-verified staff identity. An
        // existing member with this email is a separate account, never a
        // partially configured administrator whose password we may replace.
        $existingUsers = User::withoutGlobalScopes()->where('email', $validated['email'])->where('user_type', 'staff')->get();
        if ($existingUsers->isEmpty() && User::isPlatformOperatorEmail($validated['email'])) {
            return response()->json(['error' => 'Please use your organisation invitation or sign in.'], 422);
        }
        $matchingUsers = $existingUsers->filter(fn (User $user) => $this->passwordMatches($validated['password'], $user->password));
        if ($existingUsers->isNotEmpty() && $matchingUsers->count() !== 1) {
            return response()->json(['error' => 'Please sign in to the account for your organisation.'], 422);
        }
        $existingUser = $matchingUsers->first();
        $existingStaff = $existingUser
            ? Staff::withoutGlobalScopes()->where('user_id', $existingUser->id)->where('organization_id', $existingUser->organization_id)->first()
            : null;

        if ($existingUser && ((!$existingStaff && $existingUser->organization_id) || ($existingStaff && !$existingStaff->is_active))) {
            return response()->json(['error' => 'Access to this organisation is unavailable. Contact its owner.'], 422);
        }

        if ($existingUser && $existingStaff) {
            // If the password they just typed matches, this is almost
            // certainly a RETRY of a signup that already succeeded — the
            // first attempt can legitimately take 15+ seconds (SaaS register
            // 10s timeout + bootstrap sync), long enough for a user to
            // resubmit or for a proxy to retry. Telling that person "already
            // registered, please sign in" right after they registered reads
            // as a failure and loses them at the door. Complete the signup
            // instead: same response shape as the success path.
            if ($this->passwordMatches($validated['password'], $existingUser->password)) {
                $token = $existingUser->createToken('admin')->plainTextToken;
                $this->stampSignIn($existingStaff);
                $resumedUser = $existingUser->fresh()->toArray();
                $resumedOrg = \App\Models\Organization::find($existingStaff->organization_id);
                if ($workspaces = $resumedOrg?->workspacesPayload()) {
                    $resumedUser['workspaces'] = $workspaces;
                }
                return response()->json([
                    'token'      => $token,
                    'saas_token' => null,
                    'user'       => $resumedUser,
                    'staff'      => $existingStaff,
                    'resumed'    => true,
                ]);
            }

            return response()->json(['error' => 'This email is already registered. Please sign in instead.'], 422);
        }

        $saasApi = config('services.saas.api_url');
        $saasToken = null;
        $saasOrgId = null;

        // A module plan (HexaTech Loyalty or Content on its own, owner 2026-11-02) must be one billing sells: billing's
        // register answers an unknown plan with a Growth trial, which would hand a full admin to someone who chose one
        // product. When billing's plan list cannot be read, signup goes on as it always did (the local trial below).
        $signupModules = \App\Support\PlanModules::fromPlanSlug($validated['plan'] ?? null);
        if ($signupModules !== null && $saasApi) {
            try {
                $listed = Http::timeout(5)->get("{$saasApi}/billing/plans");
                if ($listed->successful()
                    && !collect((array) $listed->json('plans', []))->contains(fn ($p) => is_array($p) && ($p['slug'] ?? null) === $validated['plan'])) {
                    return response()->json([
                        'error' => 'not_available',
                        'message' => 'This product cannot be bought online yet. Please contact HexaTech.',
                    ], 422);
                }
            } catch (\Throwable $e) {
                report($e);
            }
        }

        // Step 1: Register on SaaS platform (if configured)
        // SaaS register auto-provisions a trial subscription for the requested plan.
        if ($saasApi) {
            try {
                $regResponse = Http::timeout(10)
                    ->withHeaders(\App\Services\Billing\SaasBilling::signupHeaders($validated['email'], $request->ip(), $request->userAgent()))
                    ->post("{$saasApi}/auth/register", [
                    'name'     => $validated['name'],
                    'email'    => $validated['email'],
                    'phone'    => $validated['phone'],
                    'password' => $validated['password'],
                    'orgName'  => $validated['hotel_name'],
                    'planSlug' => $validated['plan'] ?? 'starter',
                    // Phase 2 — let SaaS persist a metadata mirror of the
                    // industry choice so the SSO handoff JWT carries
                    // `currentOrgIndustry` for the loyalty middleware to
                    // pick up on first-time org creation.
                    // Billing's register takes only the industries in its own rule (BILLING_INDUSTRIES); any other
                    // (`services`, `other`) 422'd the whole register and left the trial with no billing record
                    // (3 Nov 2026). It is optional there, so an industry billing does not know is left out; the
                    // local organisation still gets its own below.
                    'industry' => in_array($industry, self::BILLING_INDUSTRIES, true) ? $industry : null,
                ]);

                if ($regResponse->successful()) {
                    $saasData = $regResponse->json();
                    $saasToken = $saasData['token'] ?? null;
                    $saasOrgId = $saasData['organization']['id'] ?? null;
                } else {
                    $body = $regResponse->json();
                    $msg = $body['error'] ?? $body['message'] ?? 'unknown';
                    // Billing's trial guard refused this person (a disposable address, an alias of an existing
                    // account, too many trials from their network). That is an answer for them, not a failure to
                    // work around: going on used to start a trial here with no billing record, which could never
                    // be paid for (2026-12-02). Nothing has been created yet.
                    if (($body['reason'] ?? null) === 'trial_guard' && is_string($body['error'] ?? null)) {
                        return response()->json(['error' => 'not_available', 'message' => $body['error']], 422);
                    }
                    if ($passwordless) {
                        return response()->json(['error' => 'Could not register this trial. If you have an account, sign in with your password.'], 422);
                    }
                    // Name the fields billing refused (names only, never the values sent).
                    $fields = is_array($body['errors'] ?? null) ? implode(', ', array_keys($body['errors'])) : '';
                    report(new \RuntimeException("SaaS register [{$regResponse->status()}]: {$msg}" . ($fields !== '' ? " ({$fields})" : '')));
                }
            } catch (\Exception $e) {
                report($e);
            }
            if ($passwordless && !$saasOrgId) {
                return response()->json(['error' => 'Trial registration is temporarily unavailable. Please try again.'], 503);
            }
        }

        // Step 3: Create or complete local organization + staff user
        try {
            [$org, $localUser] = \DB::transaction(function () use ($saasOrgId, $validated, $industry, $existingUser, $existingStaff, $emailVerified, $identity) {
                $org = null;
                if ($saasOrgId) {
                    // A slug free among all organisations. This was the business name's bare slug: the second business
                    // called "Sunrise Spa" failed here with a raw SQL error (organizations.slug is unique) AFTER billing
                    // had registered it, and its retry made an organisation billing knew nothing about (2026-12-02).
                    $org = \App\Models\Organization::where('saas_org_id', $saasOrgId)->first()
                        ?? \App\Models\Organization::create([
                            'saas_org_id' => $saasOrgId,
                            'name'     => $validated['hotel_name'],
                            'slug'     => \App\Models\Organization::freeSlug($validated['hotel_name']),
                            // Phase 2 — stamp the canonical industry on the
                            // row at create time so every reader (sidebar,
                            // dashboard, AI prompts in later phases) sees
                            // the right value from the very first request.
                            'industry' => $industry,
                        ]);
                }

                if (!$org && $existingUser?->organization_id) {
                    $org = \App\Models\Organization::find($existingUser->organization_id);
                }
                if (!$org) {
                    $org = \App\Models\Organization::create([
                        'name'     => $validated['hotel_name'],
                        'slug'     => \Illuminate\Support\Str::slug($validated['hotel_name']) . '-' . \Illuminate\Support\Str::random(4),
                        'industry' => $industry,
                    ]);
                }

                // Phase 2 — orgs found via existing-user or saas-org-id match
                // may pre-date Phase 1 and lack the column value. Stamp now
                // (only when truly unset — we never overwrite an explicit
                // choice in this path). Same defensive guarantee as Phase 10
                // backfill would do, just per-org-on-signup.
                if (!$org->hasExplicitIndustry()) {
                    $org->industry = $industry;
                    $org->save();
                }

                // Bind org context for BelongsToOrganization trait
                app()->instance('current_organization_id', $org->id);

                // Create or re-use local user. When an existing user completes
                // their trial signup (they had a half-set-up account), honor the
                // password they just typed — otherwise they'll be locked out.
                $localUser = $existingUser;
                $signupLang = $validated['language'] ?? 'en';
                if (!$localUser) {
                    $localUser = User::create([
                        'name'            => $validated['name'],
                        'email'           => $validated['email'],
                        'phone'           => $validated['phone'] ?? null,
                        'password'        => Hash::make($validated['password']),
                        'user_type'       => 'staff',
                        'organization_id' => $org->id,
                        'language'        => $signupLang,
                    ]);

                    // Record the ACTUAL verification outcome. When mail is down
                    // (or unconfigured) the gate above lets the signup through
                    // unverified — previously indistinguishable from a verified
                    // one because nothing ever wrote this column. Ops can now
                    // find them: users where email_verified_at is null.
                    //
                    // Set directly rather than through create(): the column is
                    // deliberately absent from User::$fillable (mass-assigning
                    // it would let a crafted signup body self-verify), so
                    // passing it above would be silently dropped.
                    if ($emailVerified) {
                        $localUser->email_verified_at = now();
                        $localUser->save();
                    }
                } else {
                    $updates = [
                        'password' => Hash::make($validated['password']),
                        'name'     => $validated['name'],
                        'phone'    => $validated['phone'] ?? $localUser->phone,
                    ];
                    if (!$localUser->organization_id) {
                        $updates['organization_id'] = $org->id;
                    }
                    if (!$localUser->language) {
                        $updates['language'] = $signupLang;
                    }
                    $localUser->update($updates);

                    // Not mass-assignable — see the create() branch above.
                    if ($emailVerified && !$localUser->email_verified_at) {
                        $localUser->email_verified_at = now();
                        $localUser->save();
                    }
                }

                // Create staff record if missing (bypass scopes for check)
                if (!$existingStaff) {
                    Staff::withoutGlobalScopes()->create([
                        'user_id'             => $localUser->id,
                        'organization_id'     => $org->id,
                        'role'                => 'super_admin',
                        'hotel_name'          => $validated['hotel_name'],
                        'can_award_points'    => true,
                        'can_redeem_points'   => true,
                        'can_manage_offers'   => true,
                        'can_view_analytics'  => true,
                    ]);
                }
                if ($identity) {
                    StaffSignIn::attach($localUser, $identity);
                }

                return [$org, $localUser];
            });
        } catch (ValidationException $e) {
            throw $e;
        } catch (\Exception $e) {
            report($e);
            // The reason is reported, not shown: it was the raw SQL error, table and column names included.
            return response()->json(['error' => 'We could not create your account just now. Please try again in a moment.'], 500);
        }

        // Signup completed WITHOUT a verified email. Only reachable when no
        // verification code exists for this address — i.e. mail is not
        // configured, or send-code failed and cleaned up after itself. The
        // account is still usable (blocking here would strand real customers
        // during an SMTP outage), but it must be visible to ops rather than
        // silently indistinguishable from a verified signup.
        if (!$emailVerified) {
            try {
                \App\Models\AuditLog::record(
                    'signup.email_unverified',
                    $org,
                    ['email' => $validated['email'], 'industry' => $industry],
                    [],
                    $localUser,
                    'Trial signup completed without email verification (no code on file — mail likely unavailable)'
                );
            } catch (\Throwable $e) {
                report($e);
            }
        }

        // Industry Platform Plan Phase 2 + Phase 5 — apply industry
        // presets atomically against the new org. Three services:
        //
        //   1. IndustryPresetService — CRM (pipeline / stages / lost
        //      reasons / 6 entity field layouts / custom fields) +
        //      ChatbotBehaviorConfig identity re-seed (Phase 5).
        //   2. PlannerPresetService — task groups + starter templates.
        //   3. LoyaltyPresetService — tiers + benefits + welcome bonus.
        //
        // Phase 5 unblock: LoyaltyPresetService now resolves canonical
        // industry ids via internal ALIASES:
        //   - hotel       → hotel_classic
        //   - hospitality → restaurant
        //   - legal, services → professional_services; real_estate, education →
        //     their own presets
        //   - medical → its own `medical` preset
        //
        // First-signup orgs hit `totalMembers === 0` → clean-replace
        // path → tiers, benefits, and welcome_bonus_points all written
        // fresh. Existing-data orgs (members already present) skip
        // tier replacement entirely (additive-by-name) AND skip the
        // welcome bonus rewrite (prevents silently flipping a hotel
        // org's hand-tuned 500 → beauty's 100).
        //
        // All three services compose as Postgres SAVEPOINTs inside the
        // outer DB::transaction — atomic commit or atomic rollback.
        // None do external side effects (HTTP / queue), so DB rollback
        // is a complete reversal.
        //
        // The block is wrapped in a single try/catch. A preset failure
        // does NOT block signup — the user lands in the admin and the
        // Phase 2 retry UX (apply-industry endpoint) picks up via the
        // `signup.preset_apply_failed` audit-row signal. The
        // `failed_at` marker captured below names which service threw,
        // so the retry has a clearer recovery target.
        $failedAt = null;
        $loyaltySummary = null;
        try {
            \DB::transaction(function () use ($industry, $org, &$failedAt, &$loyaltySummary) {
                $failedAt = 'crm';
                app(\App\Services\IndustryPresetService::class)->apply($industry);
                $failedAt = 'planner';
                app(\App\Services\PlannerPresetService::class)->apply($industry);
                $failedAt = 'loyalty';
                $loyaltySummary = app(\App\Services\LoyaltyPresetService::class)->apply($industry, $org->id);
                $failedAt = null;
            });
            \App\Models\AuditLog::record(
                'signup.presets_applied',
                $org,
                [
                    'industry' => $industry,
                    'services' => ['crm', 'planner', 'loyalty'],
                    // Phase 5 reviewer fix: surface the loyalty no-op
                    // signal so audit-log readers don't see "loyalty
                    // applied" for a medical org that actually wrote
                    // only one CrmSetting row.
                    'loyalty_noop' => (bool) ($loyaltySummary['noop'] ?? false),
                    'loyalty_summary' => $loyaltySummary,
                ],
                [],
                $localUser ?? null,
                "Applied CRM + Planner + Loyalty presets '{$industry}' on trial signup"
                . (($loyaltySummary['noop'] ?? false) ? ' (loyalty no-op — medical industry)' : '')
            );
        } catch (\Throwable $e) {
            report($e);
            \App\Models\AuditLog::record(
                'signup.preset_apply_failed',
                $org,
                [
                    'industry'  => $industry,
                    'services'  => ['crm', 'planner', 'loyalty'],
                    'failed_at' => $failedAt,
                    'error'     => $e->getMessage(),
                ],
                [],
                $localUser ?? null,
                "Preset apply failed on trial signup (failed at: {$failedAt}) — workspace will retry via apply-industry"
            );
        }

        // Complete the workspace so the user lands on a WORKING dashboard.
        //
        // Previously this was left to the Setup wizard ("do NOT call
        // setupDefaults here") — but the wizard's own gate keyed
        // setup_complete on "loyalty tiers exist", and the preset block
        // above just created tiers for every non-medical industry. Result:
        // the wizard never showed, setupDefaults never ran, and every
        // self-serve org started with no property record, no settings, no
        // currency, no theme, no review form and no chat widget. (Medical
        // orgs got the opposite failure: no tiers ever, so the wizard
        // reappeared on every navigation forever.)
        //
        // We have everything the wizard would have asked for — industry and
        // company name are on the form — so provision now. setupDefaults is
        // idempotent (firstOrCreate throughout) and stamps organization_id
        // on every row.
        try {
            $setupSvc = app(\App\Services\OrganizationSetupService::class);
            $setupSvc->setupDefaults($org);

            // Seed the chat widget shell so the AI chat pages aren't empty.
            // The per-industry assistant identity was already written by
            // IndustryPresetService::apply above.
            $widget = \App\Models\ChatWidgetConfig::firstOrNew(['organization_id' => $org->id]);
            if (!$widget->widget_key) $widget->widget_key = (string) \Illuminate\Support\Str::uuid();
            if (!$widget->api_key)    $widget->api_key    = \Illuminate\Support\Str::random(48);
            if (!$widget->company_name) $widget->company_name = $org->name;
            // The widget's title holds 80 characters; a business name may be 100.
            if (!$widget->header_title) $widget->header_title = mb_substr((string) $org->name, 0, 80);
            $widget->save();

            // Mark onboarding done — the Setup wizard is for orgs that
            // arrived without this information, not for trial signups.
            \App\Models\CrmSetting::updateOrCreate(
                ['key' => 'onboarding_completed_at'],
                ['value' => json_encode(now()->toIso8601String())],
            );
        } catch (\Throwable $e) {
            // Non-blocking: a provisioning hiccup must not eat the signup.
            // The Setup wizard remains as the recovery path (the marker was
            // not written, so the gate will show it).
            report($e);
        }

        // Step 4: Provision trial entitlements on the local org.
        //
        // Two paths:
        //   a) SaaS registration succeeded → sync from SaaS bootstrap (authoritative)
        //   b) SaaS unreachable / not configured → create a local trial directly
        //
        // Either way, the org MUST end up with subscription_status + plan data
        // so that subscription() and CheckSubscription work correctly.
        $planSlug = $validated['plan'] ?? 'starter';
        $trialDays = 7; // Matches SaaS plan config
        $trialSynced = false;

        // Path A: Sync from SaaS if registration succeeded
        if ($saasToken && $saasApi && $org) {
            try {
                $bootstrap = Http::withToken($saasToken)->timeout(5)
                    ->get("{$saasApi}/tools/bootstrap");

                if ($bootstrap->successful()) {
                    $bsData = $bootstrap->json();
                    $sub = $bsData['subscription'] ?? null;
                    if ($sub) {
                        $org->plan_slug           = $sub['plan']['slug'] ?? $planSlug;
                        $org->subscription_status = $sub['status'] ?? 'TRIALING';
                        $org->trial_end           = $sub['trialEnd'] ?? now()->addDays($trialDays);
                        $org->period_end          = $sub['currentPeriodEnd'] ?? now()->addDays($trialDays);
                        if (!$org->trial_started_at) $org->trial_started_at = now();
                    }
                    $org->entitled_products     = $bsData['entitled_product_slugs'] ?? [];
                    $org->plan_features         = (array) ($bsData['features'] ?? []);
                    $org->entitlements_synced_at = now();
                    $org->save();
                    $trialSynced = true;
                }
            } catch (\Exception $e) {
                report($e);
            }
        }

        // Path B: Local trial fallback — SaaS unreachable or sync failed
        if (!$trialSynced && $org) {
            $org->plan_slug           = $planSlug;
            $org->subscription_status = 'TRIALING';
            $org->trial_end           = now()->addDays($trialDays);
            $org->period_end          = now()->addDays($trialDays);
            if (!$org->trial_started_at) $org->trial_started_at = now();
            $org->entitled_products   = $this->getPlanProducts($planSlug);
            $org->plan_features       = $this->getTrialFeatures($planSlug);
            $org->entitlements_synced_at = now();
            $org->save();
        }

        $sanctumToken = $localUser->createToken('admin')->plainTextToken;
        $staff = Staff::withoutGlobalScopes()->where('user_id', $localUser->id)->first();
        // Signed in by this answer, as sign-in stamps it: without it the new owner's own row stood under
        // "Pending invitations" on their Team page until their first sign-in with a password.
        $this->stampSignIn($staff);

        try {
            $planLabel = $signupModules !== null
                ? \App\Support\PlanModules::planName(\App\Support\PlanModules::selectionFromPlanSlug($planSlug) ?? $signupModules)
                : ucfirst($planSlug);
            // Pre-fix this read `config('app.frontend_url', config('app.url', ...))`
            // — `frontend_url` isn't a defined config key so it was always null,
            // and any env where APP_URL defaulted to http://localhost (Laravel's
            // own default) shipped a localhost link to real customers. Use the
            // resolveLoyaltyUrl helper which is the same one billingActivate /
            // billingPortal use — fails closed in prod, falls back to request
            // origin in dev so local testing still works.
            $loginUrl = $this->resolveLoyaltyUrl() ?? 'https://loyalty.hotel-tech.ai';
            // A module's customers sign in on its own page (/appointments/login, /loyalty/login, /content/login).
            if ($signupModules !== null && in_array($signupModules[0], \App\Support\PlanModules::SOLD_ALONE, true)) {
                $loginUrl .= '/' . $signupModules[0] . '/login';
            }
            Mail::to($validated['email'])->queue(new WelcomeTrialMail(
                userName: $validated['name'],
                hotelName: $validated['hotel_name'],
                planName: $planLabel,
                trialDays: $trialDays,
                loginUrl: $loginUrl,
                // Phase 2 — Mailable swaps a handful of subject + body
                // placeholders ("Hotel Tech" → "BeautyTech" etc.) based
                // on industry. Full per-industry HTML redesign is
                // deferred to Phase 8 (token-substitution approach).
                industry: $industry,
            ));
        } catch (\Throwable $e) {
            report($e);
        }

        // As sign-in does: the workspaces, so a module's new customer lands in its workspace, not the full admin.
        $userArray = $localUser->fresh()->toArray();
        if ($workspaces = $org->fresh()->workspacesPayload()) {
            $userArray['workspaces'] = $workspaces;
        }

        return response()->json([
            'token'      => $sanctumToken,
            'saas_token' => $saasToken,
            'user'       => $userArray,
            'staff'      => $staff,
            'org_id'     => $saasOrgId ?? $org->id,
            'message'    => 'Trial started! You have ' . $trialDays . ' days to explore.',
        ], 201, ['Cache-Control' => 'no-store']);
    }

    /**
     * GET /v1/auth/subscription — Return current subscription status.
     *
     * Resolution order:
     *   1. Live SaaS API (if user arrived via SaaS JWT)
     *   2. Cached entitlements on the local Organization (synced at trial or by SaasAuthMiddleware)
     *   3. Expired/no-plan response (NOT unlimited LOCAL mode)
     */
    public function subscription(Request $request): JsonResponse
    {
        // Platform admin (hotel-tech.ai operator) gets full access — no subscription needed.
        // This is NOT the same as org "super_admin" role — every org owner has that.
        $user = $request->user();
        $isPlatformAdmin = $user?->isPlatformAdmin() ?? false;
        if ($isPlatformAdmin) {
            return response()->json([
                'active'   => true,
                'status'   => 'ACTIVE',
                'plan'     => ['name' => 'Enterprise', 'slug' => 'enterprise'],
                'trialEnd' => null,
                'periodEnd'=> null,
                'features' => [
                    'max_team_members' => 'unlimited', 'max_guests' => 'unlimited',
                    'max_properties' => 'unlimited', 'max_loyalty_members' => 'unlimited',
                    'ai_insights' => 'true', 'ai_avatars' => 'true',
                    'custom_branding' => 'true', 'api_access' => 'true',
                    'push_notifications' => 'true', 'mobile_app' => 'true',
                    'nfc_cards' => 'true', 'priority_support' => 'dedicated',
                    // Pricing v2 (2026-06-07): without these, a platform
                    // admin hitting any of the new Enterprise-only routes
                    // gets 402'd even though they're meant to bypass.
                    'time_management' => 'true', 'admin_ai' => 'true', 'brands' => 'true',
                    // Pricing v3 (2026-06-08): same reason — platform
                    // admins inspecting Growth+/Enterprise features
                    // would 402 on the new Growth+ gates without these.
                    'campaigns' => 'true', 'reviews' => 'true',
                    'engagement' => 'true', 'wallet' => 'true', 'chatbot' => 'true',
                    // Landing page builder (2026-08-24): Enterprise-only,
                    // same reason as the blocks above — without this a
                    // platform admin's own SPA (useSubscription().hasFeature)
                    // reads landing_pages as false and GatedRoute bounces
                    // them off /landing-pages, even though RequireFeature
                    // already waves platform admins through on the backend.
                    'landing_pages' => 'true',
                ],
                'products' => ['crm', 'chat', 'loyalty', 'education', 'avatar', 'booking'],
                'billingAvailable' => false,
                'isSuperAdmin' => true,
            ]);
        }

        // Check if billing operations are available (requires SaaS link)
        $orgForBilling = $request->user()?->organization_id
            ? \App\Models\Organization::find($request->user()->organization_id)
            : null;
        $saasApi = config('services.saas.api_url');
        // Billing is available when SaaS API is configured — ensureSaasOrg() handles auto-registration
        $billingAvailable = (bool) $saasApi;

        // 1. Live SaaS query (only when user has a SaaS JWT — set by SaasAuthMiddleware)
        $saasOrgId = $request->attributes->get('saas_org_id');
        if ($saasOrgId) {
            $token = $request->bearerToken();
            try {
                $response = Http::withToken($token)->timeout(5)->get("{$saasApi}/billing/subscriptions");
                if ($response->successful()) {
                    $subs = $response->json('subscriptions', []);
                    $features = $response->json('features', []);
                    $products = $response->json('products', []);
                    foreach ($subs as $sub) {
                        if (in_array($sub['status'] ?? '', ['ACTIVE', 'TRIALING'])) {
                            return response()->json([
                                'active'     => true,
                                'status'     => $sub['status'],
                                'plan'       => $sub['plan'] ?? null,
                                'trialEnd'   => $sub['trialEnd'] ?? null,
                                'periodEnd'  => $sub['currentPeriodEnd'] ?? null,
                                'features'   => $features,
                                'products'   => $products,
                                'billingAvailable' => true,
                            ]);
                        }
                    }
                    // PAST_DUE / UNPAID inside the grace window: the
                    // middleware lets the request through but the user
                    // needs to see a banner explaining what's wrong.
                    // We still return the full features/products so the
                    // dashboard works normally while they fix billing.
                    foreach ($subs as $sub) {
                        if (in_array($sub['status'] ?? '', ['PAST_DUE', 'UNPAID'])) {
                            $periodEnd = $sub['currentPeriodEnd'] ?? null;
                            $graceUntil = $periodEnd
                                ? date('c', strtotime($periodEnd . ' +3 days'))
                                : date('c', strtotime('+3 days'));
                            $inGrace = strtotime($graceUntil) > time();
                            return response()->json([
                                'active'     => $inGrace,
                                'status'     => $inGrace ? 'PAST_DUE_GRACE' : 'PAST_DUE',
                                'plan'       => $sub['plan'] ?? null,
                                'trialEnd'   => $sub['trialEnd'] ?? null,
                                'periodEnd'  => $periodEnd,
                                'graceUntil' => $graceUntil,
                                'features'   => $inGrace ? $features : [],
                                'products'   => $inGrace ? $products : [],
                                'billingAvailable' => true,
                            ]);
                        }
                    }
                    return response()->json(['active' => false, 'status' => 'EXPIRED', 'features' => [], 'products' => [], 'billingAvailable' => true]);
                }
            } catch (\Exception $e) {
                // SaaS API unreachable — fall through to cached data
            }
        }

        // 2. Cached org entitlements (synced at trial creation or by SaasAuthMiddleware).
        //    For Sanctum-authenticated requests (no SaaS JWT), also try a refresh when
        //    the cache is stale so orgs created before the per-plan entitlement fix
        //    inherit the correct products/features on their next page load.
        if ($orgForBilling && $orgForBilling->saas_org_id) {
            $stale = !$orgForBilling->entitlements_synced_at
                || $orgForBilling->entitlements_synced_at->lt(now()->subMinutes(5));
            if ($stale) {
                $saasToken = $this->getSaasToken($request);
                if ($saasToken) {
                    $this->syncEntitlementsFromSaas($request, $saasToken);
                    $orgForBilling->refresh();
                }
            }
        }

        if ($orgForBilling && $orgForBilling->subscription_status) {
            // Check if trial has expired since last sync
            $status = $orgForBilling->subscription_status;
            if ($status === 'TRIALING' && $orgForBilling->trial_end && $orgForBilling->trial_end->isPast()) {
                $status = 'EXPIRED';
                $orgForBilling->update(['subscription_status' => 'EXPIRED']);
            }

            return response()->json([
                'active'   => in_array($status, ['ACTIVE', 'TRIALING'], true),
                'status'   => $status,
                'plan'     => $orgForBilling->plan_slug
                    ? ['name' => ucfirst($orgForBilling->plan_slug), 'slug' => $orgForBilling->plan_slug]
                    : null,
                'trialEnd' => $orgForBilling->trial_end?->toIso8601String(),
                'trialStartedAt'  => $orgForBilling->trial_started_at?->toIso8601String(),
                'trialAlreadyUsed'=> (bool) $orgForBilling->trial_started_at,
                'periodEnd'=> $orgForBilling->period_end?->toIso8601String(),
                'features' => $orgForBilling->plan_features ?: [],
                'products' => $orgForBilling->entitled_products ?: [],
                'billingAvailable' => $billingAvailable,
            ]);
        }

        // 3. No subscription data at all — SaaS not configured AND no cached data
        if (!$saasApi) {
            // Truly local dev with no SaaS — grant all features for development
            return response()->json([
                'active'   => true,
                'status'   => 'LOCAL',
                'plan'     => null,
                'features' => [
                    'max_team_members' => 'unlimited', 'max_guests' => 'unlimited',
                    'max_properties' => 'unlimited', 'max_loyalty_members' => 'unlimited',
                    'ai_insights' => 'true', 'ai_avatars' => 'true',
                    'custom_branding' => 'true', 'api_access' => 'true',
                    'push_notifications' => 'true', 'mobile_app' => 'true',
                    'nfc_cards' => 'true', 'priority_support' => 'dedicated',
                    // Pricing v2 (2026-06-07): without these, a platform
                    // admin hitting any of the new Enterprise-only routes
                    // gets 402'd even though they're meant to bypass.
                    'time_management' => 'true', 'admin_ai' => 'true', 'brands' => 'true',
                    // Pricing v3 (2026-06-08): same reason — platform
                    // admins inspecting Growth+/Enterprise features
                    // would 402 on the new Growth+ gates without these.
                    'campaigns' => 'true', 'reviews' => 'true',
                    'engagement' => 'true', 'wallet' => 'true', 'chatbot' => 'true',
                    // Landing page builder (2026-08-24): Enterprise-only,
                    // same reason as the blocks above.
                    'landing_pages' => 'true',
                ],
                'products' => ['crm', 'chat', 'loyalty', 'education', 'avatar', 'booking'],
                'billingAvailable' => false,
            ]);
        }

        // SaaS is configured but org has no subscription — user needs to pick a plan
        return response()->json([
            'active'   => false,
            'status'   => 'NO_PLAN',
            'plan'     => null,
            'features' => [],
            'products' => [],
            'billingAvailable' => $billingAvailable,
        ]);
    }

    /**
     * POST /v1/auth/billing/checkout
     * Proxy to SaaS billing/subscribe — returns Stripe Checkout URL.
     * Overrides success/cancel URLs to point back to loyalty app.
     */
    public function billingCheckout(Request $request): JsonResponse
    {
        $request->validate([
            'plan_slug' => 'required|string',
            'interval'  => 'nullable|string|in:MONTHLY,YEARLY',
        ]);

        $saasApi = config('services.saas.api_url');
        if (!$saasApi) {
            return response()->json(['error' => 'Billing not configured'], 400);
        }

        // Get or create SaaS connection for this org (auto-registers if needed)
        $saasToken = $this->ensureSaasOrg($request);
        if (!$saasToken) {
            $orgForDebug = $request->user() ? \App\Models\Organization::find($request->user()->organization_id) : null;
            return response()->json([
                'error' => 'Could not connect to billing system. Please try again.',
                'debug' => [
                    'saas_api' => $saasApi,
                    'has_saas_org_id' => (bool) $orgForDebug?->saas_org_id,
                    'hint' => 'Check laravel.log for detailed SaaS connection errors',
                ],
            ], 422);
        }

        try {
            // Resolve plan ID from slug
            $plansRes = Http::withToken($saasToken)->timeout(5)->get("{$saasApi}/billing/plans");
            $plans = $plansRes->json('plans', []);
            $planId = null;
            foreach ($plans as $plan) {
                if (($plan['slug'] ?? '') === $request->input('plan_slug')) {
                    $planId = $plan['id'];
                    break;
                }
            }
            if (!$planId) {
                return response()->json(['error' => 'Plan not found'], 404);
            }

            // Check if org already has an active subscription (upgrade/change-plan flow)
            $subsRes = Http::withToken($saasToken)->timeout(5)->get("{$saasApi}/billing/subscriptions");
            $hasActive = false;
            if ($subsRes->successful()) {
                foreach ($subsRes->json('subscriptions', []) as $sub) {
                    if (in_array($sub['status'] ?? '', ['ACTIVE', 'TRIALING'])) {
                        $hasActive = true;
                        break;
                    }
                }
            }

            // Use change-plan if already subscribed, otherwise subscribe
            $endpoint = $hasActive ? "{$saasApi}/billing/change-plan" : "{$saasApi}/billing/subscribe";
            // Always pass return URLs — matches the activate flow at
            // doBillingActivate. Without them, SaaS falls back to its
            // own dashboard URL on Stripe Checkout completion and the
            // user never hits loyalty's /billing?success=1 handler
            // that fires /v1/auth/billing/refresh to bust the
            // entitlement cache. Net effect: a fresh upgrade stays
            // locked behind the 5-min sync window for no reason.
            $loyaltyUrl = $this->resolveLoyaltyUrl();
            $response = Http::withToken($saasToken)->timeout(10)->post($endpoint, [
                'planId'     => $planId,
                'interval'   => $request->input('interval', 'MONTHLY'),
                'successUrl' => "{$loyaltyUrl}/billing?success=1",
                'cancelUrl'  => "{$loyaltyUrl}/billing?canceled=1",
            ]);

            if (!$response->successful()) {
                return response()->json(self::billingRefusal($response->json(), 'Checkout failed'), $response->status());
            }

            $data = $response->json();

            // If checkout URL returned (Stripe flow), override redirect URLs
            if (isset($data['checkoutUrl'])) {
                return response()->json([
                    'checkoutUrl' => $data['checkoutUrl'],
                ]);
            }

            // Direct trial/change (no Stripe) — refresh local entitlement cache
            $this->syncEntitlementsFromSaas($request, $saasToken);

            return response()->json([
                'success' => true,
                'message' => 'Subscription activated',
            ]);
        } catch (\Exception $e) {
            report($e);
            return response()->json(['error' => 'Billing service unavailable'], 422);
        }
    }

    /**
     * POST /v1/auth/billing/activate
     * Proxy to SaaS billing/activate — converts trial to paid via Stripe Checkout.
     */
    public function billingActivate(Request $request): JsonResponse
    {
        try {
            return $this->doBillingActivate($request);
        } catch (\Throwable $e) {
            \Log::error('[billingActivate] FATAL: ' . $e->getMessage(), [
                'file' => $e->getFile() . ':' . $e->getLine(),
            ]);
            return response()->json([
                'error' => 'Billing system error: ' . $e->getMessage(),
            ], 422);
        }
    }

    private function doBillingActivate(Request $request): JsonResponse
    {
        $request->validate([
            'interval'  => 'nullable|string|in:MONTHLY,YEARLY',
            'plan_slug' => 'nullable|string',
        ]);

        $saasApi = config('services.saas.api_url');
        if (!$saasApi) {
            return response()->json(['error' => 'Billing not configured — SAAS_API_URL missing'], 400);
        }

        $saasToken = $this->ensureSaasOrg($request);
        if (!$saasToken) {
            $org = $request->user() ? \App\Models\Organization::find($request->user()->organization_id) : null;
            return response()->json([
                'error' => 'Could not connect to billing system. Check logs for details.',
                'debug' => [
                    'saas_api' => $saasApi,
                    'has_saas_org_id' => (bool) $org?->saas_org_id,
                    'hint' => 'Check laravel.log for [ensureSaasOrg] entries',
                ],
            ], 422);
        }

        // Pull our own public URL from APP_URL. Pre-fix we fell back to the
        // production loyalty domain when APP_URL was blank — a staging or
        // preview deploy with an empty APP_URL would silently route paying
        // customers' Stripe Checkout success/cancel redirects to prod.
        $loyaltyUrl = $this->resolveLoyaltyUrl();
        if (!$loyaltyUrl) {
            return response()->json(['error' => 'Loyalty URL not configured (APP_URL missing)'], 500);
        }

        try {
            $response = Http::withToken($saasToken)->timeout(10)->post("{$saasApi}/billing/activate", [
                'interval'   => $request->input('interval', 'MONTHLY'),
                'planSlug'   => $request->input('plan_slug'),
                'successUrl' => "{$loyaltyUrl}/billing?success=1",
                'cancelUrl'  => "{$loyaltyUrl}/billing?canceled=1",
            ]);

            if (!$response->successful()) {
                return response()->json(self::billingRefusal($response->json(), 'Activation failed'), $response->status());
            }

            $data = $response->json();

            if (isset($data['checkoutUrl'])) {
                return response()->json(['checkoutUrl' => $data['checkoutUrl']]);
            }

            // Direct activation — refresh local entitlement cache
            $this->syncEntitlementsFromSaas($request, $saasToken);

            return response()->json(['success' => true, 'message' => 'Subscription activated']);
        } catch (\Exception $e) {
            report($e);
            return response()->json(['error' => 'Billing service unavailable'], 422);
        }
    }

    /**
     * POST /v1/auth/billing/portal — Proxy to SaaS Stripe Customer Portal.
     */
    public function billingPortal(Request $request): JsonResponse
    {
        $saasApi = config('services.saas.api_url');
        if (!$saasApi) {
            return response()->json(['error' => 'Billing not configured'], 400);
        }

        $saasToken = $this->ensureSaasOrg($request);
        if (!$saasToken) {
            return response()->json(['error' => 'Could not connect to billing system. Please try again.'], 422);
        }

        $loyaltyUrl = $this->resolveLoyaltyUrl();
        if (!$loyaltyUrl) {
            return response()->json(['error' => 'Loyalty URL not configured (APP_URL missing)'], 500);
        }

        try {
            $response = Http::withToken($saasToken)->timeout(10)->post("{$saasApi}/billing/portal", [
                'returnUrl' => "{$loyaltyUrl}/billing",
            ]);

            if (!$response->successful()) {
                return response()->json(['error' => 'Billing portal not available'], 400);
            }

            return response()->json($response->json());
        } catch (\Exception $e) {
            report($e);
            return response()->json(['error' => 'Billing service unavailable'], 422);
        }
    }

    /**
     * POST /v1/auth/billing/refresh — Force a fresh entitlement pull from SaaS.
     *
     * Called by the loyalty SPA after the customer returns from Stripe Checkout
     * (`/billing?success=1`). Without this, the org keeps reading the cached
     * pre-upgrade plan_features / entitled_products until the 5-min staleness
     * window expires, which makes "I just paid but the new features aren't on"
     * a real complaint. Also busts the CheckSubscription cache so PAST_DUE /
     * EXPIRED status flips to ACTIVE without waiting 60s.
     */
    public function billingRefresh(Request $request): JsonResponse
    {
        $saasApi = config('services.saas.api_url');
        if (!$saasApi) {
            return response()->json(['error' => 'Billing not configured'], 400);
        }

        $saasToken = $this->getSaasToken($request);
        if (!$saasToken) {
            return response()->json(['error' => 'Could not authenticate with billing service'], 422);
        }

        $user = $request->user();
        $org = $user ? \App\Models\Organization::find($user->organization_id) : null;
        if (!$org) {
            return response()->json(['error' => 'No organization on the current user'], 422);
        }

        // Run the bootstrap fetch inline so we can tell the SPA whether SaaS
        // actually responded. Calling syncEntitlementsFromSaas() would swallow
        // every error and return 200 with stale data — which is the failure
        // mode this endpoint exists to prevent.
        try {
            $bootstrap = Http::withToken($saasToken)->timeout(8)
                ->get("{$saasApi}/tools/bootstrap");

            if (!$bootstrap->successful()) {
                return response()->json([
                    'error'  => 'Billing service returned ' . $bootstrap->status(),
                    'status' => $org->subscription_status,
                ], 502);
            }

            $data = $bootstrap->json();
            $sub  = $data['subscription'] ?? null;
            if ($sub) {
                $org->plan_slug           = $sub['plan']['slug'] ?? null;
                $org->subscription_status = $sub['status'] ?? null;
                $org->trial_end           = $sub['trialEnd'] ?? null;
                $org->period_end          = $sub['currentPeriodEnd'] ?? null;
            }
            \App\Services\Billing\SaasBilling::noteLateOrEnded($org, (array) $data);
            $org->entitled_products      = $data['entitled_product_slugs'] ?? [];
            $org->plan_features          = (array) ($data['features'] ?? []);
            $org->entitlements_synced_at = now();
            $org->save();
        } catch (\Throwable $e) {
            report($e);
            return response()->json([
                'error'  => 'Could not reach billing service',
                'status' => $org->subscription_status,
            ], 502);
        }

        // Bust the CheckSubscription cache so the next request sees fresh state.
        if ($org->saas_org_id) {
            \Illuminate\Support\Facades\Cache::forget("subscription_status:{$org->saas_org_id}");
        }

        return response()->json([
            'success' => true,
            'subscription' => [
                'status'   => $org->subscription_status,
                'plan'     => $org->plan_slug,
                'trialEnd' => $org->trial_end?->toIso8601String(),
                'periodEnd'=> $org->period_end?->toIso8601String(),
                'features' => $org->plan_features ?? [],
                'products' => $org->entitled_products ?? [],
            ],
        ]);
    }

    /**
     * Canonical product list per plan — mirrors apps/saas/backend's v3 plan matrix
     * (reset_plans_to_v3 migration). Used when SaaS is unreachable so the local
     * fallback doesn't grant every plan the same entitlements.
     */
    private function getPlanProducts(string $planSlug): array
    {
        // A module plan (`loyalty`, `content`, `loyalty-content`…; App\Support\PlanModules) holds its modules' products.
        $modules = \App\Support\PlanModules::fromPlanSlug($planSlug);
        if ($modules !== null) {
            return \App\Support\PlanModules::products($modules);
        }

        return match ($planSlug) {
            'starter'    => ['crm', 'loyalty'],
            'growth'     => ['crm', 'loyalty', 'booking', 'chat'],
            'enterprise' => ['crm', 'loyalty', 'booking', 'chat'],
            default      => ['crm', 'loyalty'],
        };
    }

    /**
     * Feature set for each plan tier (used when SaaS is unreachable).
     * These mirror the PlanFeature seed in apps/saas/backend/database/seeders/DatabaseSeeder.php
     * — keep them in sync.
     */
    private function getTrialFeatures(string $planSlug): array
    {
        // A module plan grants what its packages do (PlanModules::features), Appointments' packages too (2026-11-04).
        $selection = \App\Support\PlanModules::selectionFromPlanSlug($planSlug);
        if ($selection !== null) {
            return \App\Support\PlanModules::features($selection);
        }

        return match ($planSlug) {
            'starter' => [
                'max_team_members'     => '5',
                'max_guests'           => '1000',
                'max_properties'       => '1',
                'max_loyalty_members'  => '500',
                'ai_insights'          => 'false',
                'ai_avatars'           => 'false',
                'custom_branding'      => 'false',
                'api_access'           => 'false',
                // 2026-06-08: member mobile app + push are now included
                // on Starter (was 'false' both). The pricing surface
                // (planFeatures.ts row `mobile: true` + the Billing
                // FALLBACK Starter description "and the member mobile
                // app") was the source of truth — backend caught up.
                'push_notifications'   => 'true',
                'mobile_app'           => 'true',
                'nfc_cards'            => 'false',
                'priority_support'     => 'email',
                // Pricing v2 (2026-06-07): Enterprise-only gates.
                'time_management'      => 'false',
                'admin_ai'             => 'false',
                'brands'               => 'false',
                // Landing page builder (2026-08-21): Enterprise-only. This is
                // the SaaS-unreachable path, so an omission here is not a
                // transient miss that a later sync corrects — a trial org
                // provisioned through this fallback reads the feature as false
                // for the life of that plan_features blob.
                'landing_pages'        => 'false',
                // Pricing v3 (2026-06-08): Growth+/Enterprise gates.
                'campaigns'            => 'false',
                'reviews'              => 'false',
                'engagement'           => 'false',
                'wallet'               => 'false',
                'chatbot'              => 'false',
            ],
            'growth' => [
                'max_team_members'     => '25',
                'max_guests'           => '10000',
                'max_properties'       => '3',
                'max_loyalty_members'  => '5000',
                'ai_insights'          => 'true',
                'ai_avatars'           => 'false',
                'custom_branding'      => 'true',
                'api_access'           => 'true',
                'push_notifications'   => 'true',
                'mobile_app'           => 'true',
                'nfc_cards'            => 'true',
                'priority_support'     => 'chat',
                'time_management'      => 'false',
                'admin_ai'             => 'false',
                'brands'               => 'false',
                'landing_pages'        => 'false',
                // Pricing v3 (2026-06-08): Growth+/Enterprise gates.
                'campaigns'            => 'true',
                'reviews'              => 'true',
                'engagement'           => 'true',
                'wallet'               => 'true',
                'chatbot'              => 'true',
            ],
            'enterprise' => [
                'max_team_members'     => 'unlimited',
                'max_guests'           => 'unlimited',
                'max_properties'       => 'unlimited',
                'max_loyalty_members'  => 'unlimited',
                'ai_insights'          => 'true',
                'ai_avatars'           => 'false',
                'custom_branding'      => 'true',
                'api_access'           => 'true',
                'push_notifications'   => 'true',
                'mobile_app'           => 'true',
                'nfc_cards'            => 'true',
                'priority_support'     => 'dedicated',
                // Enterprise customers MUST get true here on the
                // SaaS-unreachable fallback path — otherwise their own
                // paid features stay locked until SaaS sync recovers.
                'time_management'      => 'true',
                'admin_ai'             => 'true',
                'brands'               => 'true',
                'landing_pages'        => 'true',
                'campaigns'            => 'true',
                'reviews'              => 'true',
                'engagement'           => 'true',
                'wallet'               => 'true',
                'chatbot'              => 'true',
            ],
            default => [
                'max_team_members'     => '5',
                'max_guests'           => '1000',
                'max_properties'       => '1',
                'max_loyalty_members'  => '500',
                'ai_insights'          => 'false',
                'custom_branding'      => 'false',
                'push_notifications'   => 'false',
                'mobile_app'           => 'false',
                'time_management'      => 'false',
                'admin_ai'             => 'false',
                'brands'               => 'false',
                'landing_pages'        => 'false',
                'campaigns'            => 'false',
                'reviews'              => 'false',
                'engagement'           => 'false',
                'wallet'               => 'false',
                'chatbot'              => 'false',
            ],
        };
    }

    // The link to the billing application lives in SaasBilling (shared with PlanModulesController).
    private function syncEntitlementsFromSaas(Request $request, string $saasToken): void
    {
        app(\App\Services\Billing\SaasBilling::class)->syncEntitlementsFromSaas($request, $saasToken);
    }

    private function getSaasToken(Request $request): ?string
    {
        return app(\App\Services\Billing\SaasBilling::class)->getSaasToken($request);
    }

    private function resolveLoyaltyUrl(): ?string
    {
        return app(\App\Services\Billing\SaasBilling::class)->resolveLoyaltyUrl();
    }

    private function ensureSaasOrg(Request $request): ?string
    {
        return app(\App\Services\Billing\SaasBilling::class)->ensureSaasOrg($request);
    }

    /**
     * POST /v1/auth/billing/start-trial
     * Allow existing staff users to start a free trial on their org.
     * Works even without SaaS connection — provisions entitlements locally.
     */
    public function billingStartTrial(Request $request): JsonResponse
    {
        $request->validate([
            'plan_slug' => 'required|string|in:starter,growth,enterprise',
        ]);

        $user = $request->user();
        $org = $user ? \App\Models\Organization::find($user->organization_id) : null;

        if (!$org) {
            return response()->json(['error' => 'No organization found for your account'], 400);
        }

        // Already on an active subscription — nothing to start
        if ($org->subscription_status === 'ACTIVE') {
            return response()->json(['error' => 'You already have an active subscription'], 400);
        }

        // Active trial — don't allow re-arming on a different plan
        if ($org->subscription_status === 'TRIALING' && $org->trial_end && $org->trial_end->isFuture()) {
            return response()->json(['error' => 'You already have an active trial'], 400);
        }

        // Trial already used by this org (across any plan).
        // Without this guard a user whose trial expired could call /trial again with a
        // different plan_slug and get a fresh 7-day window — bypassing the paywall.
        if ($org->trial_started_at) {
            return response()->json([
                'error'   => 'trial_already_used',
                'message' => 'Your free trial has already been used. Please subscribe to continue using the platform.',
            ], 403);
        }

        $planSlug = $request->input('plan_slug');
        $trialDays = 7; // Matches SaaS plan config

        // Try SaaS first if connected
        $saasApi = config('services.saas.api_url');
        $trialSynced = false;

        if ($saasApi && $org->saas_org_id) {
            $saasToken = $this->getSaasToken($request);
            if ($saasToken) {
                try {
                    // Resolve plan ID from slug
                    $plansRes = Http::withToken($saasToken)->timeout(5)->get("{$saasApi}/billing/plans");
                    $planId = null;
                    foreach ($plansRes->json('plans', []) as $p) {
                        if (($p['slug'] ?? '') === $planSlug) {
                            $planId = $p['id'];
                            $trialDays = $p['trialDays'] ?? 7;
                            break;
                        }
                    }

                    if ($planId) {
                        $response = Http::withToken($saasToken)->timeout(10)
                            ->post("{$saasApi}/billing/subscribe", [
                                'planId'   => $planId,
                                'interval' => 'MONTHLY',
                            ]);

                        if ($response->successful()) {
                            $this->syncEntitlementsFromSaas($request, $saasToken);
                            $trialSynced = true;
                        }
                    }
                } catch (\Exception $e) {
                    report($e);
                }
            }
        }

        // Local trial fallback
        if (!$trialSynced) {
            $org->plan_slug           = $planSlug;
            $org->subscription_status = 'TRIALING';
            $org->trial_end           = now()->addDays($trialDays);
            $org->period_end          = now()->addDays($trialDays);
            if (!$org->trial_started_at) $org->trial_started_at = now();
            $org->entitled_products   = $this->getPlanProducts($planSlug);
            $org->plan_features       = $this->getTrialFeatures($planSlug);
            $org->entitlements_synced_at = now();
            $org->save();
        } else if (!$org->trial_started_at) {
            // SaaS path succeeded but we still want to lock the trial window
            $org->trial_started_at = now();
            $org->save();
        }

        return response()->json([
            'success'   => true,
            'plan_slug' => $planSlug,
            'trial_days'=> $trialDays,
            'message'   => "Your {$trialDays}-day free trial of " . ucfirst($planSlug) . " has started!",
        ]);
    }

    public function forgotPassword(Request $request): JsonResponse
    {
        $validated = $request->validate(['email' => 'required|email']);
        $email = strtolower(trim($validated['email']));
        // One separately labelled grant per identity: the submitted code, never row order, chooses the account.
        foreach (User::where('email', $email)->with('organization')->get() as $user) {
            // The code that is still live is sent again (no new lifetime), as sign-up codes are: asking twice used
            // to kill the first email's code, and emails arrive late and out of order.
            $record = EmailVerificationCode::issueFor($user, 'reset', now()->addMinutes(15), reuseUnexpired: true);
            $label = trim(($user->organization?->name ?? '') . ' (' . $user->user_type . ')');
            try {
                Mail::to($email)->queue(new \App\Mail\PasswordResetCodeMail($record->code, $label));
            } catch (\Throwable $e) {
                // The same answer either way: a queue failure must not say whether the address has an account.
                report($e);
            }
        }

        return response()->json(['message' => 'If an account exists with that email, a reset code has been sent.']);
    }

    public function resetPassword(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'email' => 'required|email', 'code' => 'required|string|size:6',
            'password' => 'required|string|min:8|confirmed',
        ]);
        return \App\Services\Auth\AccountRecovery::consume(strtolower(trim($validated['email'])), trim($validated['code']),
            $validated['password'], 'reset', function (User $user) use ($request, $validated) {
                $this->reportPasswordAfterCommit($user, $validated['password']);
                AuditLog::create([
                    'organization_id' => $user->organization_id, 'user_id' => $user->id,
                    'action' => 'auth.password_reset', 'subject_type' => 'user', 'subject_id' => $user->id,
                    'ip_address' => $request->ip(), 'description' => 'Password reset via verification code',
                ]);
                return response()->json(['message' => 'Password has been reset successfully.']);
            });
    }

    /** A staff member's new password is told to billing once the change is saved (SaasBilling::reportPassword). */
    private function reportPasswordAfterCommit(User $user, string $password): void
    {
        if (!$user->isStaff()) {
            return;
        }
        $email = (string) $user->email;
        \DB::afterCommit(fn () => \App\Services\Billing\SaasBilling::reportPassword($email, $password));
    }

    /**
     * Billing's refusal as the Billing page shows it: its sentence, and its code (`already_subscribed`…) as
     * `reason` when it has one. The code alone used to be shown as the message.
     *
     * @return array{error: string, reason?: string}
     */
    private static function billingRefusal(mixed $body, string $fallback): array
    {
        $error = is_array($body) && is_string($body['error'] ?? null) ? $body['error'] : '';
        $message = is_array($body) && is_string($body['message'] ?? null) ? $body['message'] : '';
        if ($message !== '' && preg_match('/^[a-z_]+$/', $error)) {
            return ['error' => $message, 'reason' => $error];
        }

        return ['error' => $error !== '' ? $error : $fallback];
    }

    /** When this answer signs a staff member in. Never fails the answer; schemas without the column are left alone. */
    private function stampSignIn(?Staff $staff): void
    {
        try {
            if ($staff && \Illuminate\Support\Facades\Schema::hasColumn('staff', 'last_login_at')) {
                $staff->forceFill(['last_login_at' => now()])->save();
            }
        } catch (\Throwable $e) {
            report($e);
        }
    }

    /**
     * The user as an activation answers it: as sign-in does, with the scan-only hint and, for staff, the
     * organisation's workspaces — so a teammate invited into an organisation on modules (HexaTech Loyalty, CRM, Time
     * Planner… bought on their own) lands in its workspace, not in a full admin they cannot use (2026-12-02).
     */
    private function signedInUser(User $user): array
    {
        $data = $user->toArray();
        $data['loyalty_scan_only'] = \App\Services\Loyalty\Partners\PartnerAccess::authHint($user);
        if ($user->isStaff() && $user->organization_id
            && ($workspaces = \App\Models\Organization::find($user->organization_id)?->workspacesPayload())) {
            $data['workspaces'] = $workspaces;
        }

        return $data;
    }

    /** An invitation grants exactly its identity; the credential, grant, audit and new session commit together. */
    public function claimAccount(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'email' => 'required|email', 'code' => 'required|string|size:6',
            'password' => 'required|string|min:8|confirmed',
        ]);
        return \App\Services\Auth\AccountRecovery::consume(strtolower(trim($validated['email'])), trim($validated['code']),
            $validated['password'], 'claim', function (User $user) use ($request, $validated) {
                $this->reportPasswordAfterCommit($user, $validated['password']);
                app()->instance('current_organization_id', $user->organization_id);
                AuditLog::create([
                    'organization_id' => $user->organization_id, 'user_id' => $user->id,
                    'action' => 'auth.account_claimed', 'subject_type' => 'user', 'subject_id' => $user->id,
                    'ip_address' => $request->ip(), 'description' => 'Account claimed via invitation code',
                ]);
                $member = LoyaltyMember::withoutGlobalScopes()->where('user_id', $user->id)->with('tier')->first();
                $token = $user->createToken('mobile-app')->plainTextToken;
                $userData = $this->signedInUser($user);
                if ($user->isStaff() && \Illuminate\Support\Facades\Schema::hasColumn('staff', 'last_login_at')) {
                    Staff::where('user_id', $user->id)->where('is_active', true)->update(['last_login_at' => now()]);
                }
                return response()->json(['token' => $token, 'user' => $userData, 'member' => $member]);
            });
    }
    /**
     * POST /v1/auth/activate
     *
     * Activate a new staff account from a SaaS invite email. Takes the
     * password-reset token emitted by SaaS, sets the password there (SaaS
     * remains the source of truth for identity), then provisions the local
     * User / Organization / Staff records so the new user lands straight
     * in the loyalty admin — no extra redirect through the SaaS frontend.
     */
    public function activateAccount(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'token'    => 'required|string',
            'email'    => 'required|email',
            'password' => 'required|string|min:8',
        ]);

        $validated['email'] = strtolower(trim($validated['email']));

        $saasApi = config('services.saas.api_url');
        if (!$saasApi) {
            return response()->json(['error' => 'Account service is not configured. Please contact support.'], 500);
        }

        // 1. Set password against SaaS — it owns identity + billing.
        try {
            $response = \Illuminate\Support\Facades\Http::timeout(12)->acceptJson()->post(
                rtrim($saasApi, '/') . '/auth/reset-password',
                [
                    'token'    => $validated['token'],
                    'email'    => $validated['email'],
                    'password' => $validated['password'],
                ]
            );
        } catch (\Throwable $e) {
            report($e);
            return response()->json([
                'error' => 'Could not reach the account service. Please try again in a moment.',
            ], 502);
        }

        if (!$response->successful()) {
            $body = $response->json();
            $msg  = $body['error'] ?? $body['message'] ?? 'This activation link is invalid or has expired. Please request a new one.';
            return response()->json(['error' => $msg], $response->status());
        }

        $data       = $response->json();
        $saasToken  = $data['token'] ?? null;
        $saasUser   = $data['user'] ?? null;
        $saasOrg    = $data['organization'] ?? null;

        if (!$saasUser || strtolower(trim($saasUser['email'] ?? '')) !== $validated['email']) {
            return response()->json([
                'error' => 'Activation succeeded but no account information was returned. Please sign in manually.',
            ], 500);
        }

        // 2. Provision the local Organization + User + Staff so the user
        //    can use the loyalty admin immediately. Mirrors the
        //    SaasAuthMiddleware sync logic but runs eagerly here so we can
        //    surface any failure on the activation page instead of
        //    stranding the user on the login screen.
        try {
            $org = null;
            if ($saasOrg && !empty($saasOrg['id'])) {
                $org = \App\Models\Organization::where('saas_org_id', $saasOrg['id'])->first();
                if (!$org) {
                    $baseSlug = !empty($saasOrg['slug'])
                        ? $saasOrg['slug']
                        : \Illuminate\Support\Str::slug($saasOrg['name'] ?? 'org');
                    $slug   = $baseSlug ?: 'org';
                    $suffix = 1;
                    while (\App\Models\Organization::where('slug', $slug)->exists()) {
                        $slug = $baseSlug . '-' . $suffix++;
                    }
                    $org = \App\Models\Organization::create([
                        'saas_org_id' => $saasOrg['id'],
                        'name'        => $saasOrg['name'] ?? 'Organization',
                        'slug'        => $slug,
                    ]);
                }
            }

            if (!$org) {
                return response()->json([
                    'error' => 'No organization is linked to this invite. Please contact your administrator.',
                ], 422);
            }

            app()->instance('current_organization_id', $org->id);

            [$localUser, $staff] = \DB::transaction(function () use ($validated, $org, $saasUser, $saasOrg) {
                $localUser = User::withoutGlobalScopes()->where('email', $validated['email'])
                    ->where('user_type', 'staff')->where('organization_id', $org->id)->lockForUpdate()->first();

            if (!$localUser) {
                $localUser = User::create([
                    'name'            => $saasUser['name'] ?? $validated['email'],
                    'email'           => $validated['email'],
                    'password'        => Hash::make($validated['password']),
                    'user_type'       => 'staff',
                    'organization_id' => $org->id,
                ]);
            } else {
                $updates = ['password' => Hash::make($validated['password'])];
                if (!$localUser->organization_id) {
                    $updates['organization_id'] = $org->id;
                }
                if (empty($localUser->name) && !empty($saasUser['name'])) {
                    $updates['name'] = $saasUser['name'];
                }
                $localUser->update($updates);
            }

            $staff = Staff::withoutGlobalScopes()->where('user_id', $localUser->id)->where('organization_id', $org->id)->first();
            if (!$staff) {
                // The role and what it may do are one rule for every door (BillingRole): everyone awards points;
                // redeeming, offers and analytics are a manager's. This path gave all four to every role (2026-12-02).
                $role = \App\Services\Auth\BillingRole::local($saasOrg['role'] ?? null);
                $staff = Staff::withoutGlobalScopes()->create([
                    'user_id'            => $localUser->id,
                    'organization_id'    => $org->id,
                    'role'               => $role,
                    'hotel_name'         => $org->name,
                    ...\App\Services\Auth\BillingRole::rights($role),
                ]);
            }
                // The person is signed in by this answer: the Team page reads "never signed in" as an open invitation.
                if ($staff->is_active !== false && \Illuminate\Support\Facades\Schema::hasColumn('staff', 'last_login_at')) {
                    $staff->forceFill(['last_login_at' => now()])->save();
                }

                // SaaS accepted the account-specific emailed activation grant.
                $localUser->email_verified_at = now();
                $localUser->save();
                $localUser->tokens()->delete();
                return [$localUser, $staff];
            });

            // Best-effort entitlements sync from SaaS bootstrap endpoint.
            if ($saasToken) {
                try {
                    $bootstrap = \Illuminate\Support\Facades\Http::withToken($saasToken)->timeout(5)
                        ->acceptJson()->get(rtrim($saasApi, '/') . '/tools/bootstrap');
                    if ($bootstrap->successful()) {
                        $bs  = $bootstrap->json();
                        $sub = $bs['subscription'] ?? null;
                        if ($sub) {
                            $org->plan_slug           = $sub['plan']['slug'] ?? $org->plan_slug;
                            $org->subscription_status = $sub['status'] ?? 'TRIALING';
                            $org->trial_end           = $sub['trialEnd'] ?? $org->trial_end;
                            $org->period_end          = $sub['currentPeriodEnd'] ?? $org->period_end;
                        }
                        $org->entitled_products      = $bs['entitled_product_slugs'] ?? ($org->entitled_products ?? []);
                        $org->plan_features          = (array) ($bs['features'] ?? ($org->plan_features ?? []));
                        $org->entitlements_synced_at = now();
                        $org->save();
                    }
                } catch (\Throwable $e) {
                    report($e);
                }
            }
        } catch (\Throwable $e) {
            report($e);
            // The password IS set at billing by now and the link is used up: trying the link again can only fail.
            // Signing in with the new password finishes the set-up (login() provisions the same records).
            return response()->json([
                'error' => 'Your password is set, but we could not finish setting up your account here. Please sign in with your email and the new password.',
            ], 500);
        }

        $localUser->refresh();
        $sanctumToken = $localUser->createToken('admin')->plainTextToken;

        return response()->json([
            'token' => $sanctumToken,
            'user'  => $this->signedInUser($localUser),
            'staff' => $staff,
        ]);
    }
}
