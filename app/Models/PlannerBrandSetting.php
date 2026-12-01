<?php

namespace App\Models;

use App\Traits\BelongsToOrganization;
use Illuminate\Database\Eloquent\Model;

/**
 * A planner setting a brand keeps for itself (2026-12-01): a row of its own set-up, read and written only through
 * App\Services\Time\PlannerSettings. The organisation's settings stay in `crm_settings`.
 */
class PlannerBrandSetting extends Model
{
    use BelongsToOrganization;

    protected $fillable = ['organization_id', 'brand_id', 'key', 'value'];

    protected $casts = ['value' => 'json'];
}
