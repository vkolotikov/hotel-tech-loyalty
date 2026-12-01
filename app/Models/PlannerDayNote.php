<?php

namespace App\Models;

use App\Traits\BelongsToOrganization;
use Illuminate\Database\Eloquent\Model;

class PlannerDayNote extends Model
{
    use BelongsToOrganization;

    /** `brand_id`: the brand whose note it is, or NULL for the organisation's own ("All brands"); set by the controller. */
    protected $fillable = ['organization_id', 'brand_id', 'note_date', 'note_text'];

    protected $casts = [
        'note_date' => 'date',
    ];
}
