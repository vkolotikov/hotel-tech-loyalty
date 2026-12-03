<?php

namespace App\Models;

use App\Traits\BelongsToBrand;
use App\Traits\BelongsToOrganization;
use Illuminate\Database\Eloquent\Model;

class BookingRoom extends Model
{
    use BelongsToOrganization, BelongsToBrand, \App\Traits\KeepsRequiredColumns;

    /**
     * Required columns a form may send empty (KeepsRequiredColumns): emptying one keeps the room's value. The price
     * (`base_price`) is NOT here on purpose: an empty price is refused by the form's rule, never read as "free".
     */
    public const REQUIRED = ['max_guests', 'bedrooms', 'inventory_count', 'sort_order', 'is_active'];

    protected $fillable = [
        'organization_id', 'brand_id', 'pms_id', 'name', 'slug', 'description', 'short_description',
        'max_guests', 'bedrooms', 'bed_type', 'base_price', 'inventory_count', 'currency',
        'image', 'gallery', 'amenities', 'tags', 'size',
        'sort_order', 'is_active', 'meta',
    ];

    protected $casts = [
        'gallery'   => 'array',
        'amenities' => 'array',
        'tags'      => 'array',
        'meta'      => 'array',
        'is_active' => 'boolean',
        'base_price' => 'decimal:2',
        'inventory_count' => 'integer',
    ];

    public function extras()
    {
        return BookingExtra::where('organization_id', $this->organization_id)->where('is_active', true)->orderBy('sort_order')->get();
    }
}
