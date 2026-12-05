<?php

namespace Tests\Feature\Auth;

use App\Mail\TeamInvitationMail;
use App\Models\AuditLog;
use App\Models\EmailVerificationCode;
use App\Models\Staff;
use App\Models\User;
use App\Services\Auth\AccountRecovery;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Schema;
use Tests\Concerns\SetsUpAppointmentsSchema;
use Tests\TestCase;

/**
 * A teammate's invitation, from the Team page to a signed-in account.
 *
 * The incident of 2 December 2026: an invitation was sent and, while its email was on its way, resent five times in
 * seven minutes. Every resend issued a NEW code and deleted the one before, so the link in each email but the last was
 * dead on arrival; the teammate opened an earlier one, was told the code was invalid on every try, and the account was
 * never activated. An invitation now keeps one code for as long as it lasts: a resend sends the same link again.
 */
class TeamInvitationTest extends TestCase
{
    use DatabaseTransactions, SetsUpAppointmentsSchema;

    private const INVITE = '/api/v1/admin/team/invite';
    private const CLAIM = '/api/v1/auth/claim';

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpAppointments();
        Mail::fake();
        Http::preventStrayRequests();
        config(['admin_access.mode' => 'enforce']);
        if (!Schema::hasColumn('staff', 'planner_skills')) {
            Schema::table('staff', fn ($t) => $t->text('planner_skills')->nullable());
        }
        if (!Schema::hasColumn('staff', 'last_login_at')) {
            Schema::table('staff', fn ($t) => $t->timestamp('last_login_at')->nullable());
        }
        if (!Schema::hasColumn('users', 'email_verified_at')) {
            Schema::table('users', fn ($t) => $t->timestamp('email_verified_at')->nullable());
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
    }

    protected function tearDown(): void
    {
        foreach (['current_organization_id', 'current_brand_id'] as $bound) {
            if (app()->bound($bound)) { app()->forgetInstance($bound); }
        }
        parent::tearDown();
    }

    /** Invites someone as the organisation's owner and answers their staff row's id. */
    private function invite(string $email, string $role = 'staff'): int
    {
        return (int) $this->actingAs($this->owner(), 'sanctum')
            ->postJson(self::INVITE, ['email' => $email, 'name' => 'New Teammate', 'role' => $role])
            ->assertOk()->json('staff_id');
    }

    private function owner(): User
    {
        return $this->owner ??= $this->staffUser($this->org, ['role' => 'super_admin']);
    }

    private ?User $owner = null;

    private function resend(int $staffId): \Illuminate\Testing\TestResponse
    {
        return $this->actingAs($this->owner(), 'sanctum')->postJson("/api/v1/admin/team/{$staffId}/resend");
    }

    private function code(string $email): EmailVerificationCode
    {
        return EmailVerificationCode::where('email', $email)->where('purpose', 'claim')->whereNull('verified_at')
            ->latest('id')->firstOrFail();
    }

    /** The teammate is nobody's session: the claim is made without the owner's token. */
    private function claim(string $email, string $code): \Illuminate\Testing\TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->postJson(self::CLAIM, [
            'email' => $email, 'code' => $code, 'password' => 'A-new-password-1', 'password_confirmation' => 'A-new-password-1',
        ]);
    }

    public function test_the_link_of_the_first_email_still_works_after_five_resends(): void
    {
        $staffId = $this->invite('teammate@example.test');
        $first = $this->code('teammate@example.test')->code;

        for ($i = 0; $i < 5; $i++) {
            $this->resend($staffId)->assertOk()->assertJson(['email_sent' => true]);
        }

        $this->assertSame($first, $this->code('teammate@example.test')->code, 'a resend sends the same code again');
        Mail::assertQueued(TeamInvitationMail::class, 6);
        Mail::assertQueued(TeamInvitationMail::class, fn (TeamInvitationMail $mail) => $mail->code === $first
            && str_contains($mail->link, 'code=' . $first) && str_contains($mail->link, 'email=teammate%40example.test'));

        $this->claim('teammate@example.test', $first)->assertOk()->assertJsonStructure(['token', 'user']);

        $user = User::where('email', 'teammate@example.test')->firstOrFail();
        $this->assertNotNull($user->email_verified_at);
        $this->assertNotNull(Staff::withoutGlobalScopes()->where('user_id', $user->id)->value('last_login_at'));
        $this->assertTrue(AuditLog::withoutGlobalScopes()->where('action', 'auth.account_claimed')
            ->where('subject_type', 'user')->where('subject_id', $user->id)->exists());
    }

    public function test_inviting_the_same_address_again_also_keeps_the_code(): void
    {
        $this->invite('again@example.test');
        $first = $this->code('again@example.test')->code;

        $this->invite('again@example.test', 'manager');

        $this->assertSame($first, $this->code('again@example.test')->code);
    }

    public function test_a_resend_gives_the_invitation_its_full_two_days_again(): void
    {
        $staffId = $this->invite('later@example.test');
        $this->travel(40)->hours();

        $this->resend($staffId)->assertOk();

        $expires = $this->code('later@example.test')->expires_at;
        $this->assertTrue($expires->gt(now()->addHours(47)), 'the teammate has two days from the resend');
    }

    public function test_an_expired_invitation_gets_a_new_code_and_the_old_link_stays_dead(): void
    {
        $staffId = $this->invite('expired@example.test');
        $old = $this->code('expired@example.test')->code;
        $this->travel(49)->hours();

        $this->resend($staffId)->assertOk();

        $fresh = $this->code('expired@example.test')->code;
        $this->assertNotSame($old, $fresh, 'an expired code is never brought back to life');
        $this->claim('expired@example.test', $old)->assertStatus(422)->assertJsonValidationErrors('code');
        $this->claim('expired@example.test', $fresh)->assertOk();
    }

    public function test_an_administrators_resend_lifts_the_wrong_code_lock(): void
    {
        // The route allows eight tries a minute from one address; this is about the hour's count for the mailbox.
        $this->withoutMiddleware(\Illuminate\Routing\Middleware\ThrottleRequests::class);
        $staffId = $this->invite('locked@example.test');
        $code = $this->code('locked@example.test')->code;
        $wrong = $code === '000000' ? '111111' : '000000';
        for ($i = 0; $i < AccountRecovery::FAILURES; $i++) {
            $this->claim('locked@example.test', $wrong)->assertStatus(422);
        }
        $this->claim('locked@example.test', $code)->assertStatus(422)
            ->assertJsonPath('errors.code.0', 'Too many wrong codes for this address. Try again in an hour.');

        $this->resend($staffId)->assertOk();

        $this->claim('locked@example.test', $code)->assertOk();
    }

    public function test_a_used_invitation_cannot_be_used_twice(): void
    {
        $this->invite('once@example.test');
        $code = $this->code('once@example.test')->code;

        $this->claim('once@example.test', $code)->assertOk();
        $this->claim('once@example.test', $code)->assertStatus(422)->assertJsonValidationErrors('code');
    }

    public function test_the_answer_says_so_when_the_email_could_not_be_sent(): void
    {
        Mail::shouldReceive('to')->andThrow(new \RuntimeException('Connection could not be established'));

        $answer = $this->actingAs($this->owner(), 'sanctum')
            ->postJson(self::INVITE, ['email' => 'unsent@example.test', 'name' => 'New Teammate', 'role' => 'staff'])
            ->assertOk();

        $answer->assertJson(['email_sent' => false]);
        $this->assertStringNotContainsString('Invite sent', (string) $answer->json('message'));
        // The invitation itself stands: Resend sends the same code once the mail service answers again.
        $this->assertNotNull($this->code('unsent@example.test'));
    }

    public function test_the_email_names_the_organisation_and_carries_code_and_link(): void
    {
        $this->invite('words@example.test');
        $code = $this->code('words@example.test')->code;

        Mail::assertQueued(TeamInvitationMail::class, function (TeamInvitationMail $mail) use ($code) {
            $text = $mail->render();

            return $mail->hasTo('words@example.test')
                && str_contains($text, $this->org->name)
                && str_contains($text, $code)
                && str_contains($text, '/activate?email=words%40example.test&amp;code=' . $code);
        });
    }
}
