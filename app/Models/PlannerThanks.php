<?php

namespace App\Models;

use App\Traits\BelongsToOrganization;
use Illuminate\Database\Eloquent\Model;

/**
 * A thank-you one colleague said to another in HexaTech Time Planner (2026-11-29). Written and taken back only by
 * App\Services\Time\Thanks; `thanked_on` is the venue's day, a plain `Y-m-d`.
 */
class PlannerThanks extends Model
{
    use BelongsToOrganization;

    protected $table = 'planner_thanks';

    protected $fillable = ['organization_id', 'from_user_id', 'to_user_id', 'reason', 'note', 'thanked_on'];

    protected $casts = [
        'from_user_id' => 'integer',
        'to_user_id'   => 'integer',
        'thanked_on'   => 'date:Y-m-d',
    ];
}
