<?php

namespace App\Models;

use App\Traits\BelongsToOrganization;
use Illuminate\Database\Eloquent\Model;

class GuestTag extends Model
{
    use BelongsToOrganization, \App\Traits\KeepsRequiredColumns;

    /** Required columns a form may send empty (KeepsRequiredColumns): a tag made without a colour gets the table's. */
    public const REQUIRED = ['color'];

    protected $fillable = ['organization_id', 'name', 'color'];
}
