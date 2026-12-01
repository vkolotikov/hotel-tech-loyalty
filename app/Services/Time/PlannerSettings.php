<?php

namespace App\Services\Time;

use App\Models\CrmSetting;
use App\Models\PlannerBrandSetting;
use Illuminate\Support\Facades\DB;

/**
 * Where a planner setting is read and written, now that an organisation may run several brands (owner 2026-12-01:
 * "some companies manage few brands and each of them have their employees … selections to use same data or add new
 * ones"). The organisation's settings are its `crm_settings` rows, as always. A brand either **shares** them (the
 * default: nothing to set up twice) or keeps **its own** set-up — its task types, its tasks, who prefers what, its
 * names without an account and what the AI is taught (BRAND_KEYS) — in `planner_brand_settings`. Everything else
 * (the working day, the planning mode, recognition, characters) is the organisation's for every brand.
 *
 * Which brand: the one the request is for (`current_brand_id`, BrandMiddleware); with none ("All brands"), the
 * organisation's. Every reader of a planner setting that a brand may own reads it here.
 */
final class PlannerSettings
{
    public const BRAND_KEYS = [
        'planner_groups', 'planner_channels', 'planner_employee_prefs', 'employees',
        Knowledge::CONTEXT, Knowledge::TYPE_NOTES, Knowledge::TASK_NOTES, Knowledge::COMPANY,
    ];

    /** The row that says a brand keeps its own set-up. */
    public const SETUP = 'planner_setup';

    public const OWN = 'own';

    public const SHARED = 'shared';

    public static function brandId(): ?int
    {
        return app()->bound('current_brand_id') && app('current_brand_id') ? (int) app('current_brand_id') : null;
    }

    /** `own` or `shared`: whether this brand keeps its own set-up. */
    public static function setupOf(?int $brandId): string
    {
        if ($brandId === null) {
            return self::SHARED;
        }

        return PlannerBrandSetting::query()->where('brand_id', $brandId)->where('key', self::SETUP)->value('value') === self::OWN ? self::OWN : self::SHARED;
    }

    /**
     * The settings asked for, each from where it lives for the brand of this request.
     *
     * @param  list<string>  $keys
     * @return array<string, mixed>
     */
    public static function read(array $keys): array
    {
        $rows = CrmSetting::query()->whereIn('key', $keys)->pluck('value', 'key')->all();
        $brand = self::brandId();
        $owned = array_values(array_intersect($keys, self::BRAND_KEYS));
        if ($brand !== null && $owned !== [] && self::setupOf($brand) === self::OWN) {
            // A setting the brand never wrote is still the organisation's (one made after the brand went its own way).
            foreach (PlannerBrandSetting::query()->where('brand_id', $brand)->whereIn('key', $owned)->pluck('value', 'key') as $key => $value) {
                $rows[$key] = $value;
            }
        }

        return $rows;
    }

    public static function write(string $key, mixed $value): void
    {
        $brand = self::brandId();
        if ($brand !== null && in_array($key, self::BRAND_KEYS, true) && self::setupOf($brand) === self::OWN) {
            PlannerBrandSetting::updateOrCreate(['brand_id' => $brand, 'key' => $key], ['value' => $value]);

            return;
        }
        CrmSetting::updateOrCreate(['key' => $key], ['value' => $value]);
    }

    /**
     * A brand goes its own way: it starts from the organisation's set-up as it stands (so nothing is typed twice),
     * and from then on its changes are its own. A brand that had its own before gets it back as it left it.
     */
    public static function start(int $brandId): void
    {
        DB::transaction(function () use ($brandId) {
            $have = PlannerBrandSetting::query()->where('brand_id', $brandId)->pluck('key')->all();
            foreach (CrmSetting::query()->whereIn('key', self::BRAND_KEYS)->pluck('value', 'key') as $key => $value) {
                if (!in_array($key, $have, true)) {
                    PlannerBrandSetting::create(['brand_id' => $brandId, 'key' => $key, 'value' => $value]);
                }
            }
            PlannerBrandSetting::updateOrCreate(['brand_id' => $brandId, 'key' => self::SETUP], ['value' => self::OWN]);
        });
    }

    /** A brand shares the organisation's set-up again; what it had of its own is kept, unused, in case it returns. */
    public static function share(int $brandId): void
    {
        PlannerBrandSetting::updateOrCreate(['brand_id' => $brandId, 'key' => self::SETUP], ['value' => self::SHARED]);
    }
}
