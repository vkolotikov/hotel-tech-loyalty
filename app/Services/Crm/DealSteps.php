<?php

namespace App\Services\Crm;

use App\Models\CrmSetting;
use App\Models\Inquiry;
use App\Models\Organization;
use App\Scopes\BrandScope;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class DealSteps
{
    public const DEFAULT_KEYS = ['payment_pending', 'design_needed', 'design_sent', 'in_production', 'ready_to_ship'];

    public static function defaults(): array
    {
        return array_map(fn ($key) => ['key' => $key, 'label' => null], self::DEFAULT_KEYS);
    }

    public static function current(): array
    {
        return CrmSetting::where('key', 'deal_steps')->first()?->value ?? self::defaults();
    }

    // Both changing the workflow and moving a deal take this lock. It exists even before the first settings save.
    public static function lockOrganization(): void
    {
        Organization::whereKey(app('current_organization_id'))->lockForUpdate()->firstOrFail();
    }

    public static function save(array $steps, array $previous): array
    {
        return DB::transaction(function () use ($steps, $previous) {
            self::lockOrganization();
            $current = self::current();
            abort_unless($previous == $current, 409, 'The deal steps changed. Reload them before saving.');
            $keys = array_column($steps, 'key');
            foreach ($steps as $step) {
                if (!in_array($step['key'], self::DEFAULT_KEYS, true) &&
                    (!preg_match('/^step_[a-f0-9]{16}$/D', $step['key']) || blank($step['label']))) {
                    throw ValidationException::withMessages(['steps' => 'Give each new step a name and a valid key.']);
                }
            }
            $removed = array_diff(array_column($current, 'key'), $keys);
            if ($removed && Inquiry::withoutGlobalScope(BrandScope::class)->whereIn('fulfillment_stage', $removed)->exists()) {
                throw ValidationException::withMessages(['in_use' => 'Move the deals using this step before removing it.']);
            }
            CrmSetting::updateOrCreate(['key' => 'deal_steps'], ['value' => $steps]);
            return $steps;
        });
    }
}
