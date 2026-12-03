<?php

namespace Tests\Feature\LoyaltyWorkspace;

use App\Models\LoyaltyTier;
use App\Services\Loyalty\Programme\ProgrammeSetup;
use App\Services\Loyalty\Programme\TierNames;
use App\Services\LoyaltyPresetService;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use ReflectionMethod;
use Tests\Concerns\SetsUpLoyaltyWorkspace;
use Tests\TestCase;

/**
 * A tier's name, refused in a sentence wherever a tier is written.
 *
 * Nightwatch #34 (2026-09-21): a duplicate tier name reached the database's unique index and answered 500. The full
 * admin's Tiers page had no name rule at all (HexaTech Loyalty's Program page had one), and a preset applied twice at
 * once inserted its first tier twice.
 */
class TierNamesTest extends TestCase
{
    use DatabaseTransactions, SetsUpLoyaltyWorkspace;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpLoyaltyWorkspace();
        // Production's index (2026_10_26_120000_tiers_and_benefits_can_be_deleted): the test tables lack it.
        DB::statement('CREATE UNIQUE INDEX IF NOT EXISTS loyalty_tiers_org_name_live_unique '
            . 'ON loyalty_tiers (organization_id, name) WHERE deleted_at IS NULL');
    }

    private function fullAdmin(string $path): string
    {
        return rtrim((string) config('app.url'), '/') . '/api/v1/admin/' . ltrim($path, '/');
    }

    public function test_the_full_admin_refuses_a_name_another_tier_has(): void
    {
        $this->asManager()->postJson($this->fullAdmin('tiers'), ['name' => 'gold', 'min_points' => 100, 'earn_rate' => 1])
            ->assertStatus(422)
            ->assertJsonPath('errors.name.0', TierNames::TAKEN);

        $this->assertSame(3, LoyaltyTier::query()->count(), 'A refused tier is not written.');
    }

    public function test_the_full_admin_still_adds_a_tier_with_a_name_of_its_own(): void
    {
        $this->asManager()->postJson($this->fullAdmin('tiers'), ['name' => 'Diamond', 'min_points' => 9000, 'earn_rate' => 2])
            ->assertStatus(201)
            ->assertJsonPath('tier.name', 'Diamond');
    }

    public function test_a_rename_onto_another_tiers_name_is_refused_and_its_own_name_never_is(): void
    {
        $silver = $this->tiers['silver'];

        $this->asManager()->putJson($this->fullAdmin("tiers/{$silver->id}"), ['name' => 'Gold'])
            ->assertStatus(422)
            ->assertJsonPath('errors.name.0', TierNames::TAKEN);
        $this->assertSame('Silver', $silver->fresh()->name);

        // The name it already has, sent back with another change: saved.
        $this->asManager()->putJson($this->fullAdmin("tiers/{$silver->id}"), ['name' => 'Silver', 'earn_rate' => 1.1])
            ->assertOk();
        // Its own name in another case: a rename of itself, not a clash with itself.
        $this->asManager()->putJson($this->fullAdmin("tiers/{$silver->id}"), ['name' => 'SILVER'])
            ->assertOk()
            ->assertJsonPath('tier.name', 'SILVER');
    }

    public function test_a_name_the_database_refused_is_answered_as_the_rule_would_have(): void
    {
        // Two saves at the same moment both pass the rule; the index stops the second. Here: the write itself.
        try {
            TierNames::writing('Gold', null, fn () => LoyaltyTier::create(['name' => 'Gold', 'min_points' => 7, 'earn_rate' => 1]));
            $this->fail('The unique index should have refused a second live "Gold".');
        } catch (ValidationException $e) {
            $this->assertSame([TierNames::TAKEN], $e->errors()['name']);
        }

        // The refused write left the transaction usable (PostgreSQL would otherwise answer 25P02 from here on).
        $this->assertSame(3, LoyaltyTier::query()->count());
    }

    public function test_a_unique_violation_that_is_not_the_name_is_not_explained_away(): void
    {
        $other = new UniqueConstraintViolationException('testing', 'insert into "elsewhere"', [], new \Exception('duplicate key'));

        try {
            TierNames::writing('Diamond', null, fn () => throw $other);
            $this->fail('A violation of some other rule must go on as it came.');
        } catch (UniqueConstraintViolationException $e) {
            $this->assertSame($other, $e);
        }
    }

    public function test_the_workspace_and_the_full_admin_share_the_rule(): void
    {
        $this->asManager()->postJson($this->api('program/tiers'), ['name' => ' GOLD ', 'min_points' => 100, 'earn_rate' => 1])
            ->assertStatus(422)
            ->assertJsonPath('errors.name.0', TierNames::TAKEN);
    }

    public function test_a_preset_is_applied_under_the_set_ups_own_lock(): void
    {
        // The lock itself is PostgreSQL's (AdvisoryLock is a plain transaction on SQLite), so what is pinned here is
        // that both writers of a programme's set-up name one key and that the preset's writes run under it.
        $setupKey = new ReflectionMethod(ProgrammeSetup::class, 'lockKey');
        $this->assertSame(LoyaltyPresetService::lockKey($this->org->id), $setupKey->invoke(null, $this->org->id));
        $this->assertSame("loyalty-setup:{$this->org->id}", LoyaltyPresetService::lockKey($this->org->id));

        $source = (string) file_get_contents(app_path('Services/LoyaltyPresetService.php'));
        $this->assertStringContainsString('AdvisoryLock::transaction(self::lockKey($organizationId)', $source);
        $this->assertStringNotContainsString('DB::transaction(', $source,
            'The preset writes in one transaction, the locked one.');
    }
}
