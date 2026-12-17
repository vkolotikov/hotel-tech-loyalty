<?php

namespace Tests\Feature\Auth;

use App\Mail\SignInCodeMail;
use App\Models\Organization;
use App\Models\User;
use Firebase\JWT\JWT;
use Illuminate\Http\Client\Request as OutgoingRequest;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Schema;
use PHPUnit\Framework\Attributes\DataProvider;

class WebSignInTest extends TrialTestCase
{
    private const API = 'https://signin.example.test/api/v1/auth/';
    private const TENANT = 'f0371782-76a7-4c5d-8059-070b2c123456';
    private const MAILBOX = 'owner@example.test';
    private array $claims = [];

    protected function setUp(): void
    {
        parent::setUp();
        config(['app.url' => 'https://signin.example.test', 'staff_signin' => [], 'mail.default' => 'smtp']);
        if (!Schema::hasTable('staff_sign_in_identities')) {
            (require database_path('migrations/2026_12_16_180000_create_staff_sign_in_identities.php'))->up();
        }
    }

    private function code(string $email, ?string $proof = null): array
    {
        $sent = $this->postJson(self::API.'email-code', compact('email', 'proof'))->assertOk();
        $mail = Mail::queued(SignInCodeMail::class)->last();
        $this->assertTrue($mail->hasTo(strtolower($email)));

        return ['challenge' => $sent->json('challenge'), 'code' => $mail->code];
    }

    private function form(string $email, string $ticket): array
    {
        return ['name' => 'Example Owner', 'email' => $email, 'phone' => '+37120000000', 'industry' => 'beauty',
            'hotel_name' => 'Example Studio', 'plan' => 'crm', 'trial_ticket' => $ticket];
    }

    public function test_email_code_signs_in_established_staff_once_without_replacing_the_password(): void
    {
        $user = $this->staffUser($this->org, ['last_login_at' => now()->subDay()]);
        $input = $this->code(strtoupper($user->email));
        $this->postJson(self::API.'email-code', ['email' => $user->email])->assertStatus(429);
        $this->postJson(self::API.'email-code/verify', $input)->assertOk()
            ->assertJsonPath('user.id', $user->id)->assertJsonPath('staff.user_id', $user->id)->assertJsonStructure(['token']);
        $this->assertSame($user->password, $user->fresh()->password);
        $this->assertTrue(now()->isSameDay(DB::table('staff')->where('user_id', $user->id)->value('last_login_at')));
        $this->postJson(self::API.'email-code/verify', $input)->assertUnprocessable();
        $this->assertDatabaseCount('staff_sign_in_identities', 0);
    }

    public function test_email_code_trial_is_bound_to_one_mailbox_and_ticket_and_never_uses_mail_outage_fallback(): void
    {
        $input = $this->code(self::MAILBOX);
        $this->postJson(self::API.'verify-code', ['email' => self::MAILBOX, 'code' => $input['code']])->assertUnprocessable();
        $ticket = $this->postJson(self::API.'email-code/verify', $input)->assertOk()->assertJsonPath('step', 'trial')->json('ticket');
        $form = $this->form(self::MAILBOX, $ticket);
        $this->postJson(self::TRIAL, $form + ['password' => 'unused-password'])->assertUnprocessable();
        $this->postJson(self::TRIAL, $form)->assertCreated()->assertJsonPath('user.email', self::MAILBOX)
            ->assertJsonPath('user.workspaces.crm.only', true);
        $this->assertNotNull(User::whereEmail(self::MAILBOX)->firstOrFail()->email_verified_at);
        $this->postJson(self::TRIAL, $form)->assertUnprocessable();
        config(['mail.default' => 'log']);
        $this->postJson(self::TRIAL, $this->form('different@example.test', str_repeat('0', 64)))->assertUnprocessable();
        $this->assertDatabaseMissing('users', ['email' => 'different@example.test']);
    }

    public function test_wrong_codes_are_limited_across_devices_and_a_code_expires(): void
    {
        $input = $this->code(self::MAILBOX);
        $wrong = $input['code'] === '000000' ? '111111' : '000000';
        for ($i = 1; $i <= 5; $i++) {
            $this->withServerVariables(['REMOTE_ADDR' => "203.0.113.$i"])
                ->postJson(self::API.'email-code/verify', ['code' => $wrong] + $input)->assertUnprocessable();
        }
        $this->postJson(self::API.'email-code/verify', $input)->assertStatus(429);
        $this->travel(16)->minutes();
        $this->postJson(self::API.'email-code/verify', $input)->assertUnprocessable();
    }

    public function test_pending_disabled_ambiguous_and_operator_accounts_cannot_use_email_codes(): void
    {
        $pending = $this->staffUser($this->org);
        $disabled = $this->staffUser($this->org, ['last_login_at' => now(), 'is_active' => false]);
        $multiple = $this->staffUser($this->org, ['last_login_at' => now()]);
        $other = Organization::create(['name' => 'Second', 'slug' => 'second']);
        $this->staffUser($other, ['last_login_at' => now()])->update(['email' => $multiple->email]);
        config(['services.saas.platform_admin_emails' => self::MAILBOX]);
        foreach ([$pending->email, $disabled->email, $multiple->email, self::MAILBOX] as $email) {
            $this->postJson(self::API.'email-code/verify', $this->code($email))->assertUnprocessable()->assertJsonValidationErrors('account');
        }
        $this->assertDatabaseCount('personal_access_tokens', 0);
    }

    public function test_challenge_does_not_follow_an_account_created_after_it_was_issued(): void
    {
        $input = $this->code(self::MAILBOX);
        $this->staffUser($this->org, ['last_login_at' => now()])->update(['email' => self::MAILBOX]);
        $this->postJson(self::API.'email-code/verify', $input)->assertUnprocessable();
    }

    public function test_password_recovery_revokes_linked_identities_and_earlier_code_challenges(): void
    {
        $user = $this->staffUser($this->org, ['last_login_at' => now()]);
        \App\Services\Auth\StaffSignIn::attach($user, ['provider' => 'apple', 'subject_hash' => hash('sha256', 'fixture')]);
        $input = $this->code($user->email);
        $grant = \App\Models\EmailVerificationCode::issueFor($user, 'reset', now()->addMinutes(10));
        $this->postJson(self::API.'reset-password', ['email' => $user->email, 'code' => $grant->code,
            'password' => 'new-test-password', 'password_confirmation' => 'new-test-password'])->assertOk();
        $this->assertDatabaseCount('staff_sign_in_identities', 0);
        $this->postJson(self::API.'email-code/verify', $input)->assertUnprocessable();
    }

    public function test_queuing_failure_never_issues_a_sign_in_grant_or_verifies_a_trial_address(): void
    {
        Mail::shouldReceive('to')->andThrow(new \RuntimeException('simulated outage'));
        $this->postJson(self::API.'email-code', ['email' => self::MAILBOX])->assertStatus(503)->assertExactJson(['error' => 'unavailable']);
        $this->assertDatabaseCount('email_verification_codes', 0);
        $this->assertDatabaseCount('personal_access_tokens', 0);
    }

    public function test_signup_proof_cannot_change_email_or_bypass_a_billing_refusal(): void
    {
        $ticket = $this->postJson(self::API.'email-code/verify', $this->code(self::MAILBOX))->json('ticket');
        $this->postJson(self::TRIAL, $this->form('different@example.test', $ticket))->assertUnprocessable();
        $ticket = $this->postJson(self::API.'email-code/verify', $this->code('another@example.test'))->json('ticket');
        config(['services.saas.api_url' => self::BILLING]);
        Http::fake([
            self::BILLING.'/billing/plans' => Http::response(['plans' => [['slug' => 'crm']]]),
            self::BILLING.'/auth/register' => Http::response(['reason' => 'trial_guard', 'error' => 'Trial refused.'], 422),
        ]);
        $this->postJson(self::TRIAL, $this->form('another@example.test', $ticket))->assertUnprocessable()->assertJsonPath('error', 'not_available');
        $this->assertDatabaseMissing('organizations', ['name' => 'Example Studio']);
    }

    /** A real signature and JWKS, with only the network simulated. */
    private function provider(string $provider, array $claims = [], ?string $keyIssuer = null): void
    {
        $client = ['client_id' => 'web-test', 'secret' => 'example'];
        if ($provider === 'apple') {
            $ec = openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'prime256v1']);
            openssl_pkey_export($ec, $pem);
            $client += ['team_id' => 'example', 'key_id' => 'test', 'private_key' => $pem];
        }
        config(["staff_signin.$provider" => $client]);
        $rsa = openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_RSA, 'private_key_bits' => 2048]);
        $details = openssl_pkey_get_details($rsa)['rsa'];
        $keys = ['keys' => [[
            'kty' => 'RSA', 'kid' => 'test', 'use' => 'sig',
            'e' => JWT::urlsafeB64Encode($details['e']), 'n' => JWT::urlsafeB64Encode($details['n']),
            'issuer' => $keyIssuer ?? 'https://login.microsoftonline.com/{tenantid}/v2.0',
        ]]];
        $issuer = match ($provider) {
            'google' => 'https://accounts.google.com',
            'apple' => 'https://appleid.apple.com',
            'microsoft' => 'https://login.microsoftonline.com/'.self::TENANT.'/v2.0',
        };
        $this->claims = $claims + ['aud' => 'web-test', 'iat' => time(), 'exp' => time() + 300, 'iss' => $issuer,
            'tid' => self::TENANT, 'sub' => 'unique-person', 'email' => 'example@gmail.com', 'email_verified' => true];
        Http::fake(function (OutgoingRequest $request) use ($rsa, $keys) {
            if ($request->method() === 'GET') {
                return Http::response($keys);
            }

            $jwt = JWT::encode($this->claims, $rsa, 'RS256', 'test');
            if (isset($this->claims['tamper'])) {
                $jwt = substr($jwt, 0, -8).'AAAAAAAA';
            }

            return Http::response(['id_token' => $jwt]);
        });
    }

    private function redirectFlow(string $provider, string $path = '/crm/register', bool $valid = true): array
    {
        $base = self::API."social/$provider";
        $start = $this->postJson("$base/start", compact('path'))->assertOk()->json();
        parse_str(parse_url($start['url'], PHP_URL_QUERY), $params);
        $this->assertSame("$base/callback", $params['redirect_uri']);
        $this->assertStringNotContainsString($start['flow'], $start['url']);
        $this->claims['nonce'] = $this->claims['wrong_nonce'] ?? $params['nonce'];
        $input = ['code' => 'sample', 'state' => $params['state']];
        if ($provider === 'apple') {
            $this->assertSame('form_post', $params['response_mode']);
            $response = $this->post("$base/callback", $input + ['user' => '{"name":{"firstName":"Sam"},"email":"ignored@example.test"}']);
        } else {
            $this->assertSame('S256', $params['code_challenge_method']);
            $response = $this->get("$base/callback?".http_build_query($input));
        }
        $target = $response->assertStatus(303)->headers->get('Location');
        if (!$valid) {
            $this->assertSame(config('app.url').$path.'#signin-error', $target);

            return [];
        }
        $this->assertStringStartsWith(config('app.url').$path.'#signin=', $target);
        $this->assertStringNotContainsString($start['flow'], $target);
        $this->assertStringNotContainsString('@', $target);
        if ($provider !== 'apple') {
            $this->get("$base/callback?".http_build_query($input))->assertRedirect(config('app.url').'/login#signin-error');
            Http::assertSent(fn (OutgoingRequest $request) => $request->method() === 'POST'
                && JWT::urlsafeB64Encode(hash('sha256', $request['code_verifier'], true)) === $params['code_challenge']);
        }

        return ['flow' => $start['flow'], 'receipt' => substr($target, -64)];
    }

    public function test_unconfigured_clients_and_foreign_paths_cannot_start_a_flow(): void
    {
        $this->getJson(self::API.'social')->assertExactJson(['providers' => []]);
        $this->postJson(self::API.'social/apple/start', ['path' => '/login'])->assertNotFound();
        $this->provider('google');
        $this->getJson(self::API.'social')->assertExactJson(['providers' => ['google']]);
        $this->postJson(self::API.'social/google/start', ['path' => '//elsewhere.test/login'])->assertUnprocessable();
        $this->get(self::API.'social/google/callback?state=unknown&code=sample')->assertRedirect(config('app.url').'/login#signin-error');
        Http::assertNothingSent();
    }

    public function test_google_trial_and_repeat_login_are_bound_to_this_tab_and_this_subject(): void
    {
        $this->provider('google');
        $input = $this->redirectFlow('google');
        $this->postJson(self::API.'social/finish', ['flow' => str_repeat('0', 64)] + $input)->assertUnprocessable();
        $this->postJson(self::API.'social/finish', ['receipt' => str_repeat('0', 64)] + $input)->assertUnprocessable();
        $ticket = $this->postJson(self::API.'social/finish', $input)->assertOk()->assertJsonPath('step', 'trial')->json('ticket');
        $this->postJson(self::API.'social/finish', $input)->assertUnprocessable();
        $id = $this->postJson(self::TRIAL, $this->form('example@gmail.com', $ticket))->assertCreated()->json('user.id');
        $this->assertDatabaseHas('staff_sign_in_identities', ['provider' => 'google', 'user_id' => $id]);
        $this->claims['email'] = 'renamed@gmail.com';
        $this->postJson(self::API.'social/finish', $this->redirectFlow('google', '/crm/login'))
            ->assertOk()->assertJsonPath('user.id', $id)->assertJsonPath('user.workspaces.crm.only', true);
        DB::table('staff')->where('user_id', $id)->update(['is_active' => false]);
        $this->postJson(self::API.'social/finish', $this->redirectFlow('google'))->assertUnprocessable();
    }

    public function test_verified_gmail_signs_in_established_staff_from_either_page_without_email_or_password_change(): void
    {
        $this->provider('google');
        $user = $this->staffUser($this->org, ['last_login_at' => now()]);
        $user->update(['email' => 'example@gmail.com']);
        $this->postJson(self::API.'social/finish', $this->redirectFlow('google', '/login'))
            ->assertOk()->assertJsonPath('user.id', $user->id)->assertJsonStructure(['token']);
        $this->assertSame($user->password, $user->fresh()->password);
        $this->assertDatabaseHas('staff_sign_in_identities', ['provider' => 'google', 'user_id' => $user->id]);
        $this->postJson(self::API.'social/finish', $this->redirectFlow('google'))->assertJsonPath('user.id', $user->id);
        Mail::assertNothingQueued();
        $user->update(['email' => self::MAILBOX]);
        $this->assertDatabaseCount('staff_sign_in_identities', 0);
    }

    public function test_new_google_visitor_can_continue_from_login_without_mail_or_an_automatic_trial(): void
    {
        $this->provider('google', ['name' => 'Sam']);
        $this->postJson(self::API.'social/finish', $this->redirectFlow('google', '/crm/login'))
            ->assertOk()->assertJson(['step' => 'trial', 'email' => 'example@gmail.com', 'name' => 'Sam'])
            ->assertJsonStructure(['ticket'])->assertJsonMissingPath('token');
        $this->assertDatabaseMissing('users', ['email' => 'example@gmail.com']);
        $this->assertDatabaseCount('staff_sign_in_identities', 0);
        Mail::assertNothingQueued();
    }

    public function test_google_workspace_must_assert_a_hosted_verified_address_to_skip_the_code(): void
    {
        $this->provider('google', ['email' => self::MAILBOX, 'hd' => 'example.test']);
        $user = $this->staffUser($this->org, ['last_login_at' => now()]);
        $user->update(['email' => self::MAILBOX]);
        $this->postJson(self::API.'social/finish', $this->redirectFlow('google'))
            ->assertOk()->assertJsonPath('user.id', $user->id);
        Mail::assertNothingQueued();
    }

    public function test_unverified_gmail_still_needs_mailbox_proof(): void
    {
        $this->provider('google', ['email_verified' => false]);
        $user = $this->staffUser($this->org, ['last_login_at' => now()]);
        $user->update(['email' => 'example@gmail.com']);
        $proof = $this->postJson(self::API.'social/finish', $this->redirectFlow('google'))->assertJsonPath('step', 'confirm')->json('proof');
        $this->assertDatabaseCount('staff_sign_in_identities', 0);
        $this->postJson(self::API.'email-code/verify', $this->code($user->email, $proof))->assertOk()->assertJsonPath('user.id', $user->id);
    }

    public function test_fresh_google_identity_cannot_replace_another_link_or_use_a_stale_receipt(): void
    {
        $this->provider('google');
        $user = $this->staffUser($this->org, ['last_login_at' => now()]);
        $user->update(['email' => 'example@gmail.com']);
        $receipt = $this->redirectFlow('google');
        $user->update(['password' => 'different-test-password']);
        $this->postJson(self::API.'social/finish', $receipt)->assertUnprocessable();
        $this->assertDatabaseCount('staff_sign_in_identities', 0);
        $this->postJson(self::API.'social/finish', $this->redirectFlow('google'))->assertOk();
        $this->claims['sub'] = 'another-person';
        $this->postJson(self::API.'social/finish', $this->redirectFlow('google'))->assertUnprocessable();
        $this->assertDatabaseCount('staff_sign_in_identities', 1);
    }

    public function test_verified_google_cannot_sign_in_pending_disabled_ambiguous_or_reserved_accounts(): void
    {
        $this->provider('google');
        $pending = $this->staffUser($this->org);
        $disabled = $this->staffUser($this->org, ['last_login_at' => now(), 'is_active' => false]);
        $multiple = $this->staffUser($this->org, ['last_login_at' => now()]);
        $other = Organization::create(['name' => 'Other', 'slug' => 'other']);
        $this->staffUser($other, ['last_login_at' => now()])->update(['email' => $multiple->email]);
        config(['services.saas.platform_admin_emails' => self::MAILBOX]);
        foreach ([$pending->email, $disabled->email, $multiple->email, self::MAILBOX] as $email) {
            $this->claims['email'] = $email;
            $this->claims['hd'] = explode('@', $email)[1];
            $this->postJson(self::API.'social/finish', $this->redirectFlow('google', '/login'))
                ->assertUnprocessable()->assertJsonValidationErrors('account');
        }
        $this->assertDatabaseCount('staff_sign_in_identities', 0);
        $this->assertDatabaseCount('personal_access_tokens', 0);
    }

    public function test_apple_uses_form_post_and_the_signed_relay_address_only(): void
    {
        $email = 'relay@privaterelay.appleid.com';
        $this->provider('apple', ['email' => $email, 'email_verified' => 'true']);
        $this->postJson(self::API.'social/finish', $this->redirectFlow('apple'))->assertOk()
            ->assertJson(['step' => 'trial', 'email' => $email, 'name' => 'Sam']);
        $this->postJson(self::API.'social/finish', $this->redirectFlow('apple', '/login'))
            ->assertJsonPath('step', 'trial');
        $this->staffUser($this->org, ['last_login_at' => now()])->update(['email' => $email]);
        $this->postJson(self::API.'social/finish', $this->redirectFlow('apple', '/login'))
            ->assertJsonPath('step', 'confirm');
        $this->assertDatabaseCount('staff_sign_in_identities', 0);
    }

    public function test_microsoft_email_is_a_hint_even_with_a_verified_claim(): void
    {
        $this->provider('microsoft');
        $proof = $this->postJson(self::API.'social/finish', $this->redirectFlow('microsoft'))->assertJsonPath('step', 'confirm')->json('proof');
        $ticket = $this->postJson(self::API.'email-code/verify', $this->code(self::MAILBOX, $proof))->assertJsonPath('step', 'trial')->json('ticket');
        $this->postJson(self::TRIAL, $this->form(self::MAILBOX, $ticket))->assertCreated();
        $this->assertDatabaseHas('staff_sign_in_identities', ['provider' => 'microsoft']);
    }

    public function test_an_external_google_mailbox_needs_its_own_code(): void
    {
        $this->provider('google', ['email' => self::MAILBOX]);
        $this->postJson(self::API.'social/finish', $this->redirectFlow('google'))->assertJsonPath('step', 'confirm');
    }

    public static function invalidClaims(): array
    {
        return [
            'audience' => [['aud' => 'different']],
            'issuer' => [['iss' => 'https://example.test']],
            'expired' => [['exp' => 1]],
            'wrong nonce' => [['wrong_nonce' => 'a different sign in']],
            'wrong signature' => [['tamper' => true]],
            'key issuer' => [[], 'https://login.microsoftonline.com/another/v2.0'],
        ];
    }

    #[DataProvider('invalidClaims')]
    public function test_untrusted_tokens_are_refused(array $claims, ?string $issuer = null): void
    {
        $this->provider('microsoft', $claims, $issuer);
        $this->redirectFlow('microsoft', '/time/register', false);
        $this->assertDatabaseCount('staff_sign_in_identities', 0);
    }
}
