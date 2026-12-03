<?php

namespace Tests\Feature\Member;

use App\Models\Reward;
use App\Models\SpecialOffer;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\LoyaltyWorkspace\PushSchema;
use Tests\Concerns\SetsUpLoyaltyWorkspace;
use Tests\TestCase;

/**
 * The members' app and portal endpoints, asked by an account that has no membership: a staff member's account, or
 * a member whose row was never made. The member route group has no member-only middleware, so each endpoint meets
 * such an account itself.
 *
 * Nightwatch #22 (June to November 2026): `GET /v1/member/points/history` answered 500, "Call to a member function
 * pointsTransactions() on null". Its siblings did the same on `->id` of nothing, the profile save kept the account's
 * half before failing, and the rewards catalogue asked for the redemptions whose member id is null.
 *
 * The answers for a member are pinned elsewhere (MemberNotificationsTest and others) and are not changed.
 */
class NoMembershipTest extends TestCase
{
    use DatabaseTransactions, PushSchema, SetsUpLoyaltyWorkspace;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpLoyaltyWorkspace();
        $this->buildPushSchema();
    }

    private function asAccountWithoutMembership(): static
    {
        return $this->actingAs($this->staffMember, 'sanctum');
    }

    /** @return array<string, array{0: string, 1: string}> */
    public static function memberOnlyEndpoints(): array
    {
        return [
            'points history' => ['GET', '/api/v1/member/points/history'],
            'the inbox' => ['GET', '/api/v1/member/notifications'],
            'read one message' => ['POST', '/api/v1/member/notifications/1/read'],
            'read every message' => ['POST', '/api/v1/member/notifications/read-all'],
        ];
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('memberOnlyEndpoints')]
    public function test_an_account_without_a_membership_is_told_so(string $method, string $uri): void
    {
        $this->asAccountWithoutMembership()->json($method, $uri)
            ->assertStatus(404)
            ->assertJsonPath('error', 'not_found')
            ->assertJsonPath('message', 'Your membership is not set up yet.');
    }

    public function test_a_profile_save_without_a_membership_keeps_nothing(): void
    {
        $was = (string) $this->staffMember->name;

        $this->asAccountWithoutMembership()->putJson('/api/v1/member/profile', ['name' => 'Changed Anyway'])
            ->assertStatus(404)
            ->assertJsonPath('error', 'not_found');

        $this->assertSame($was, (string) User::withoutGlobalScopes()->whereKey($this->staffMember->id)->value('name'),
            'A refused save must not keep the half it reached first.');
    }

    public function test_an_offer_is_not_claimed_without_a_membership(): void
    {
        $offer = SpecialOffer::create([
            'title' => 'Ten percent off',
            'description' => 'Ten percent off any treatment this month.',
            'type' => 'discount',
            'value' => 10,
            'start_date' => '2026-10-01',
            'end_date' => '2026-10-31',
            'is_active' => true,
        ]);

        $this->asAccountWithoutMembership()->postJson("/api/v1/member/offers/{$offer->id}/claim")
            ->assertStatus(404)
            ->assertJsonPath('error', 'not_found');

        $this->assertSame(0, (int) DB::table('special_offers')->where('id', $offer->id)->value('times_used'));
    }

    public function test_the_catalogue_is_still_shown_and_asks_for_nobodys_redemptions(): void
    {
        Reward::create(['name' => 'Free coffee', 'points_cost' => 100, 'is_active' => true]);

        $asked = [];
        DB::listen(function ($query) use (&$asked) {
            if (str_contains($query->sql, 'reward_redemptions')) {
                $asked[] = $query->sql;
            }
        });

        $this->asAccountWithoutMembership()->getJson('/api/v1/member/rewards')
            ->assertOk()
            ->assertJsonPath('current_points', 0)
            ->assertJsonPath('rewards.0.name', 'Free coffee')
            ->assertJsonPath('rewards.0.claimed_by_me', 0)
            ->assertJsonPath('rewards.0.can_afford', false);

        $this->assertSame([], $asked, 'No membership, no redemptions to count: the query must not run for a null member id.');
    }

    public function test_a_member_still_reads_their_history_and_inbox(): void
    {
        $this->actingAs($this->grace->user, 'sanctum')->getJson('/api/v1/member/points/history')
            ->assertOk()
            ->assertJsonStructure(['current_page', 'data', 'per_page', 'total']);

        $this->app['auth']->forgetGuards();

        $this->actingAs($this->grace->user, 'sanctum')->getJson('/api/v1/member/notifications')
            ->assertOk()
            ->assertJsonStructure(['current_page', 'data', 'per_page', 'total']);
    }
}
