<?php

namespace App\Services\Loyalty\Programme;

use App\Models\LoyaltyTier;
use Closure;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * A tier's name is the organisation's own among the tiers not deleted (the database's partial unique index
 * `loyalty_tiers_org_name_live_unique`), whatever its case: two tiers both called "Gold" would read as one
 * everywhere a name is shown.
 *
 * One rule for HexaTech Loyalty's Program page and the full admin's Tiers page. The full admin had none, so a
 * name already in use reached the index and answered 500 (Nightwatch #34, 2026-09-21).
 */
final class TierNames
{
    public const TAKEN = 'Another tier already has this name.';

    /** Whether a live tier of this organisation, other than `$except`, already carries the name. */
    public static function taken(string $name, ?int $except): bool
    {
        return LoyaltyTier::query()->whereRaw('LOWER(name) = ?', [mb_strtolower(trim($name))])
            ->when($except !== null, fn ($q) => $q->whereKeyNot($except))->exists();
    }

    /** The validation rule: refuses a taken name in a sentence. */
    public static function free(?int $except): Closure
    {
        return function (string $attribute, mixed $value, Closure $fail) use ($except) {
            if (self::taken((string) $value, $except)) {
                $fail(self::TAKEN);
            }
        };
    }

    /**
     * Runs a tier's write. Two saves of one name at the same moment both pass the rule, and the index refuses the
     * second: that is answered as the rule would have answered it. A unique violation that is not about the name
     * is not ours to explain and goes on as it came.
     *
     * The write runs in a transaction of its own (a savepoint inside the caller's), so the name can be read again
     * after the database refused it.
     *
     * @template T
     * @param callable(): T $write
     * @return T
     */
    public static function writing(?string $name, ?int $except, callable $write): mixed
    {
        try {
            return DB::transaction($write);
        } catch (UniqueConstraintViolationException $e) {
            if ($name !== null && self::taken($name, $except)) {
                throw ValidationException::withMessages(['name' => [self::TAKEN]]);
            }
            throw $e;
        }
    }
}
