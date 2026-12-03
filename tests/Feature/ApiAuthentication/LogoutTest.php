<?php

namespace Tests\Feature\ApiAuthentication;

use App\Models\Organization;
use Firebase\JWT\JWT;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\Concerns\MakesAdminCaller;
use Tests\Concerns\SetsUpMinimalSchema;
use Tests\TestCase;

/**
 * Signing out, for each way a staff member can be signed in.
 *
 * Nightwatch #41 (2026-11-23): `DELETE /v1/auth/logout` answered 500 for a request signed in with
 * billing's own token, which has no personal access token to delete.
 */
class LogoutTest extends TestCase
{
    use DatabaseTransactions, MakesAdminCaller, SetsUpMinimalSchema;

    protected function setUp(): void
    {
        parent::setUp();

        $this->setUpServiceCatalogSchema();
        $this->setUpLoyaltySchema();
        if (! Schema::hasTable('personal_access_tokens')) {
            (require database_path('migrations/2019_12_14_000001_create_personal_access_tokens_table.php'))->up();
        }
    }

    public function test_signing_out_of_a_billing_token_session_is_not_an_error(): void
    {
        $org = Organization::create([
            'name' => 'Billing Signed In',
            'slug' => 'billing-signed-in',
            'saas_org_id' => 'saas-billing-signed-in',
            'industry' => 'hotel',
        ]);
        $staff = $this->staffUser($org);

        $signingKey = str_repeat('k', 32);
        config([
            'services.saas.jwt_secret' => $signingKey,
            'services.saas.api_url' => null,
        ]);
        $billingToken = JWT::encode([
            'userId' => 'saas-user-signing-out',
            'email' => $staff->email,
            'currentOrgId' => $org->saas_org_id,
            'currentOrgName' => $org->name,
            'role' => 'ADMIN',
            'exp' => time() + 300,
        ], $signingKey, 'HS256');

        $this->deleteJson('/api/v1/auth/logout', [], ['Authorization' => 'Bearer '.$billingToken])
            ->assertOk()
            ->assertJsonPath('message', 'Logged out successfully');
    }

    public function test_signing_out_deletes_the_token_used_and_no_other(): void
    {
        $org = Organization::create([
            'name' => 'Token Signed In',
            'slug' => 'token-signed-in',
            'industry' => 'hotel',
        ]);
        $staff = $this->staffUser($org);
        $used = $staff->createToken('this-device');
        $other = $staff->createToken('another-device');

        $this->deleteJson('/api/v1/auth/logout', [], ['Authorization' => 'Bearer '.$used->plainTextToken])
            ->assertOk()
            ->assertJsonPath('message', 'Logged out successfully');

        $this->assertFalse(
            DB::table('personal_access_tokens')->where('id', $used->accessToken->id)->exists(),
            'The token that signed out must be gone.'
        );
        $this->assertTrue(
            DB::table('personal_access_tokens')->where('id', $other->accessToken->id)->exists(),
            'Another device stays signed in.'
        );
    }
}
