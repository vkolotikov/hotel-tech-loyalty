<?php

namespace Tests\Feature\Auth;

use App\Http\Controllers\Api\V1\Auth\AuthController;
use App\Http\Middleware\SaasAuthMiddleware;
use App\Models\AuditLog;
use App\Models\EmailVerificationCode;
use App\Models\Staff;
use App\Models\User;
use App\Services\Auth\BillingRole;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Schema;
use PHPUnit\Framework\Attributes\DataProvider;
use ReflectionMethod;
use Tests\Concerns\SetsUpAppointmentsSchema;
use Tests\TestCase;

/**
 * Who is what in a team, as the owner decided on 4 December 2026 (the questions of the 2 December handoff):
 *
 *  1. A role in billing means one thing at every door, and is set when somebody arrives. A session from billing
 *     used to write billing's role over the local one on every request, so a role given on the Team page lasted
 *     until the next click; and a billing MANAGER was a manager by one door and a receptionist by the other two.
 *  2. The last-owner guard counts only owners who have signed in.
 *  3. Switching a teammate off signs them out everywhere and ends their open invitation.
 */
class TeamAccessDecisionsTest extends TestCase
{
    use DatabaseTransactions, SetsUpAppointmentsSchema;

    private const GATEWAY_SECRET = 'gateway-test-secret';
    private const BILLING_ORG = 'org_billing_team';

    private ?User $owner = null;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpAppointments();
        Mail::fake();
        Http::preventStrayRequests();
        config(['admin_access.mode' => 'enforce', 'services.saas.api_url' => null,
            'services.saas.gateway_secret' => self::GATEWAY_SECRET]);
        foreach (['planner_skills' => 'text', 'last_login_at' => 'timestamp'] as $column => $type) {
            if (!Schema::hasColumn('staff', $column)) {
                Schema::table('staff', fn ($t) => $t->{$type}($column)->nullable());
            }
        }
        if (!Schema::hasColumn('users', 'email_verified_at')) {
            Schema::table('users', fn ($t) => $t->timestamp('email_verified_at')->nullable());
        }
        foreach (['saas_org_id' => 'string', 'entitlements_synced_at' => 'timestamp'] as $column => $type) {
            if (!Schema::hasColumn('organizations', $column)) {
                Schema::table('organizations', fn ($t) => $t->{$type}($column)->nullable());
            }
        }
        if (!Schema::hasTable('email_verification_codes')) {
            Schema::create('email_verification_codes', function ($t) {
                $t->id(); $t->unsignedBigInteger('user_id')->nullable(); $t->string('purpose', 16)->nullable();
                $t->string('email'); $t->string('code', 6); $t->timestamp('expires_at');
                $t->timestamp('verified_at')->nullable(); $t->timestamps();
            });
        }
        if (!Schema::hasTable('personal_access_tokens')) {
            Schema::create('personal_access_tokens', function ($t) {
                $t->bigIncrements('id'); $t->string('tokenable_type'); $t->unsignedBigInteger('tokenable_id');
                $t->text('name'); $t->string('token', 64)->unique(); $t->text('abilities')->nullable();
                $t->timestamp('last_used_at')->nullable(); $t->timestamp('expires_at')->nullable(); $t->timestamps();
            });
        }
        $this->org->forceFill(['saas_org_id' => self::BILLING_ORG, 'entitlements_synced_at' => now()])->save();
    }

    protected function tearDown(): void
    {
        foreach (['current_organization_id', 'current_brand_id'] as $bound) {
            if (app()->bound($bound)) { app()->forgetInstance($bound); }
        }
        parent::tearDown();
    }

    // ─── 1. Billing's role ─────────────────────────────────────────────────

    /** @return array<string, array{mixed, string}> */
    public static function billingRoles(): array
    {
        return [
            'the owner' => ['OWNER', 'super_admin'],
            'an admin' => ['ADMIN', 'manager'],
            'a manager' => ['MANAGER', 'manager'],
            'staff' => ['STAFF', 'receptionist'],
            'lower case' => ['manager', 'manager'],
            'spaces around it' => [' Owner ', 'super_admin'],
            'no role' => ['', 'receptionist'],
            'nothing at all' => [null, 'receptionist'],
            'a word billing does not have' => ['SUPER_ADMIN', 'receptionist'],
            'not text' => [['OWNER'], 'receptionist'],
        ];
    }

    #[DataProvider('billingRoles')]
    public function test_billings_role_means_one_thing(mixed $billingRole, string $expected): void
    {
        $this->assertSame($expected, BillingRole::local($billingRole));
    }

    public function test_everyone_awards_points_and_the_rest_is_a_managers(): void
    {
        $manager = ['can_award_points' => true, 'can_redeem_points' => true, 'can_manage_offers' => true, 'can_view_analytics' => true];
        $this->assertSame($manager, BillingRole::rights('super_admin'));
        $this->assertSame($manager, BillingRole::rights('manager'));
        $this->assertSame(['can_award_points' => true, 'can_redeem_points' => false, 'can_manage_offers' => false,
            'can_view_analytics' => false], BillingRole::rights('receptionist'));
    }

    /** A request the billing gateway signed for this person, through the middleware itself. */
    private function sessionFromBilling(string $email, string $role): void
    {
        // actingAs(…, 'sanctum') leaves sanctum as the default guard; a real request starts on the session's.
        $this->app['auth']->forgetGuards();
        $this->app['auth']->shouldUse('web');
        $request = Request::create('/api/v1/auth/me');
        $headers = ['X-Saas-User-Id' => 'usr_1', 'X-Saas-User-Email' => $email, 'X-Saas-Org-Id' => self::BILLING_ORG, 'X-Saas-Role' => $role];
        foreach ($headers as $name => $value) {
            $request->headers->set($name, $value);
        }
        $request->headers->set('X-Saas-Signature', hash_hmac('sha256', implode('|', ['usr_1', $email, self::BILLING_ORG, $role]), self::GATEWAY_SECRET));

        $response = app(SaasAuthMiddleware::class)->handle($request, fn () => response('through'));
        $this->assertSame('through', $response->getContent());
    }

    private function staffOf(string $email): Staff
    {
        $user = User::withoutGlobalScopes()->where('email', $email)->where('organization_id', $this->org->id)->firstOrFail();

        return Staff::withoutGlobalScopes()->where('user_id', $user->id)->where('organization_id', $this->org->id)->firstOrFail();
    }

    public function test_a_billing_manager_who_arrives_by_a_session_from_billing_is_a_manager(): void
    {
        $this->sessionFromBilling('mara@example.test', 'MANAGER');

        $staff = $this->staffOf('mara@example.test');
        $this->assertSame('manager', $staff->role);
        $this->assertTrue((bool) $staff->can_award_points);
        $this->assertTrue((bool) $staff->can_redeem_points);
        $this->assertTrue((bool) $staff->can_view_analytics);
    }

    public function test_billing_staff_arrive_with_the_same_rights_by_a_session_as_by_signing_in(): void
    {
        $this->sessionFromBilling('sam@example.test', 'STAFF');

        $staff = $this->staffOf('sam@example.test');
        $this->assertSame('receptionist', $staff->role);
        $this->assertTrue((bool) $staff->can_award_points, 'everyone awards points');
        $this->assertFalse((bool) $staff->can_redeem_points, "redeeming is a manager's");
    }

    public function test_signing_in_with_a_password_billing_confirmed_gives_a_billing_manager_the_same_role(): void
    {
        $provision = new ReflectionMethod(AuthController::class, 'provisionLocalUserFromSaas');
        $user = $provision->invoke(app(AuthController::class), [
            'user' => ['email' => 'mara@example.test', 'name' => 'Mara'],
            'organization' => ['id' => self::BILLING_ORG, 'role' => 'MANAGER'],
        ], 'A-password-of-hers-1');

        $this->assertSame($this->org->id, (int) $user->organization_id);
        $staff = $this->staffOf('mara@example.test');
        $this->assertSame('manager', $staff->role);
        $this->assertTrue((bool) $staff->can_redeem_points);
    }

    public function test_a_role_given_on_the_team_page_survives_the_next_session_from_billing(): void
    {
        $this->sessionFromBilling('sam@example.test', 'STAFF');
        $staff = $this->staffOf('sam@example.test');

        $this->actingAs($this->owner(), 'sanctum')->putJson("/api/v1/admin/team/{$staff->id}", ['role' => 'manager'])->assertOk();
        $this->sessionFromBilling('sam@example.test', 'STAFF');
        $this->sessionFromBilling('sam@example.test', 'STAFF');

        $this->assertSame('manager', $staff->fresh()->role, 'billing no longer writes its role over the Team page');
    }

    public function test_the_team_page_can_also_lower_somebody_billing_calls_an_admin(): void
    {
        $this->sessionFromBilling('ada@example.test', 'ADMIN');
        $staff = $this->staffOf('ada@example.test');
        $this->assertSame('manager', $staff->role);

        $this->actingAs($this->owner(), 'sanctum')->putJson("/api/v1/admin/team/{$staff->id}", ['role' => 'staff'])->assertOk();
        $this->sessionFromBilling('ada@example.test', 'ADMIN');

        $this->assertSame('staff', $staff->fresh()->role);
    }

    public function test_a_session_that_names_no_role_changes_nobody(): void
    {
        $this->sessionFromBilling('olga@example.test', 'OWNER');
        $staff = $this->staffOf('olga@example.test');
        $this->assertSame('super_admin', $staff->role);

        $this->sessionFromBilling('olga@example.test', '');

        $this->assertSame('super_admin', $staff->fresh()->role, 'a session without a role used to make the owner a receptionist');
    }

    public function test_billings_owner_is_still_raised_to_owner_here(): void
    {
        // Arrived as staff; made the organisation's owner in billing afterwards.
        $this->sessionFromBilling('pat@example.test', 'STAFF');
        $staff = $this->staffOf('pat@example.test');
        $this->assertSame('receptionist', $staff->role);

        $this->sessionFromBilling('pat@example.test', 'OWNER');

        $staff->refresh();
        $this->assertSame('super_admin', $staff->role, 'the person who pays is never shut out of their organisation');
        $this->assertTrue((bool) $staff->can_redeem_points);
        $this->assertTrue((bool) $staff->can_manage_offers);
    }

    // ─── 2. The last owner ─────────────────────────────────────────────────

    private function owner(): User
    {
        if (!$this->owner) {
            $this->owner = $this->staffUser($this->org, ['role' => 'super_admin']);
            Staff::where('user_id', $this->owner->id)->update(['last_login_at' => now()->subDay()]);
        }

        return $this->owner;
    }

    /** Somebody invited as a super-admin: `last_login_at` empty until they accept. */
    private function ownerRow(?\DateTimeInterface $signedIn): Staff
    {
        $user = $this->staffUser($this->org, ['role' => 'super_admin']);
        Staff::where('user_id', $user->id)->update(['last_login_at' => $signedIn]);

        return Staff::where('user_id', $user->id)->firstOrFail();
    }

    /*
     * The case that matters is an owner stepping down: whoever switches another owner off is an owner themself and
     * stays behind, so that guard is always satisfied by the person asking. Stepping down is the one move that can
     * leave an organisation to somebody who was only ever invited.
     */
    public function test_an_owner_cannot_step_down_and_leave_only_an_owner_who_never_accepted(): void
    {
        $me = Staff::where('user_id', $this->owner()->id)->firstOrFail();
        $this->ownerRow(null);

        $this->actingAs($this->owner(), 'sanctum')->putJson("/api/v1/admin/team/{$me->id}", ['role' => 'staff'])->assertStatus(422);

        $this->assertSame('super_admin', $me->fresh()->role);
    }

    public function test_an_owner_who_was_switched_off_does_not_count_either(): void
    {
        $me = Staff::where('user_id', $this->owner()->id)->firstOrFail();
        $this->ownerRow(now()->subHour())->update(['is_active' => false]);

        $this->actingAs($this->owner(), 'sanctum')->putJson("/api/v1/admin/team/{$me->id}", ['role' => 'manager'])
            ->assertStatus(422)->assertJsonPath('error', 'Cannot demote the only active super-admin.');
    }

    public function test_the_refusal_says_that_the_other_owner_has_only_been_invited(): void
    {
        $me = Staff::where('user_id', $this->owner()->id)->firstOrFail();
        $this->ownerRow(null);

        $this->actingAs($this->owner(), 'sanctum')->putJson("/api/v1/admin/team/{$me->id}", ['role' => 'manager'])
            ->assertStatus(422)
            ->assertJsonPath('error', 'Cannot demote the only active super-admin. Another super-admin has been invited but has not signed in yet.');
        $this->assertSame('super_admin', $me->fresh()->role);
    }

    public function test_an_owner_who_has_signed_in_is_enough_to_let_the_other_go(): void
    {
        $me = Staff::where('user_id', $this->owner()->id)->firstOrFail();
        $this->ownerRow(now()->subHour());

        $this->actingAs($this->owner(), 'sanctum')->putJson("/api/v1/admin/team/{$me->id}", ['role' => 'manager'])->assertOk();
        $this->assertSame('manager', $me->fresh()->role);
    }

    public function test_the_owner_who_is_asking_counts_whatever_their_stamp_says(): void
    {
        // Signed in long ago with a token that never expired: no stamp, and plainly here.
        $asking = $this->ownerRow(null);
        $other = $this->ownerRow(now()->subHour());

        $this->actingAs(User::findOrFail($asking->user_id), 'sanctum')->patchJson("/api/v1/admin/team/{$other->id}/deactivate")->assertOk();
        $this->assertFalse((bool) $other->fresh()->is_active);
    }

    // ─── 3. Switched off means signed out ──────────────────────────────────

    public function test_switching_a_teammate_off_signs_them_out_everywhere(): void
    {
        $teammate = $this->staffUser($this->org, ['role' => 'staff']);
        $staff = Staff::where('user_id', $teammate->id)->firstOrFail();
        $browser = $teammate->createToken('api')->plainTextToken;
        $teammate->createToken('staff-app');
        $ownerToken = $this->owner()->createToken('api');

        $this->app['auth']->forgetGuards();
        $this->withToken($browser)->getJson('/api/v1/auth/me')->assertOk();

        $this->app['auth']->forgetGuards();
        $this->actingAs($this->owner(), 'sanctum')->patchJson("/api/v1/admin/team/{$staff->id}/deactivate")->assertOk();

        $this->assertSame(0, $teammate->tokens()->count());
        $this->assertSame(1, $this->owner()->tokens()->count(), "nobody else's session is touched");
        $this->assertNotNull($ownerToken->accessToken->fresh());
        $audit = AuditLog::where('action', 'team.deactivate')->where('subject_id', $staff->id)->latest('id')->firstOrFail();
        $this->assertSame(2, $audit->new_values['tokens_removed']);

        $this->app['auth']->forgetGuards();
        $this->withToken($browser)->getJson('/api/v1/auth/me')->assertStatus(401);
    }

    public function test_an_invitation_not_yet_accepted_stops_working_when_the_teammate_is_switched_off(): void
    {
        $staffId = (int) $this->actingAs($this->owner(), 'sanctum')
            ->postJson('/api/v1/admin/team/invite', ['email' => 'late@example.test', 'name' => 'Late Teammate', 'role' => 'staff'])
            ->assertOk()->json('staff_id');
        $code = EmailVerificationCode::where('email', 'late@example.test')->where('purpose', 'claim')->firstOrFail()->code;

        $this->actingAs($this->owner(), 'sanctum')->patchJson("/api/v1/admin/team/{$staffId}/deactivate")->assertOk();

        $this->assertSame(0, EmailVerificationCode::where('email', 'late@example.test')->count());
        $this->app['auth']->forgetGuards();
        $this->postJson('/api/v1/auth/claim', ['email' => 'late@example.test', 'code' => $code,
            'password' => 'A-new-password-1', 'password_confirmation' => 'A-new-password-1'])->assertStatus(422);
        $this->assertSame(0, User::withoutGlobalScopes()->where('email', 'late@example.test')->firstOrFail()->tokens()->count());
    }

    public function test_an_account_still_active_in_another_organisation_keeps_its_sessions(): void
    {
        $teammate = $this->staffUser($this->org, ['role' => 'staff']);
        $staff = Staff::where('user_id', $teammate->id)->firstOrFail();
        $teammate->createToken('api');
        $elsewhere = $this->otherOrganization();
        \DB::table('staff')->insert(['organization_id' => $elsewhere->id, 'user_id' => $teammate->id, 'role' => 'staff',
            'is_active' => true, 'created_at' => now(), 'updated_at' => now()]);

        $this->actingAs($this->owner(), 'sanctum')->patchJson("/api/v1/admin/team/{$staff->id}/deactivate")->assertOk();

        $this->assertFalse((bool) $staff->fresh()->is_active);
        $this->assertSame(1, $teammate->tokens()->count());
    }
}
