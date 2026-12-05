<?php

namespace App\Models;

use App\Traits\BelongsToBrand;
use App\Traits\BelongsToOrganization;
use Illuminate\Database\Eloquent\Model;

class KnowledgeCategory extends Model
{
    use BelongsToOrganization, BelongsToBrand, \App\Traits\KeepsRequiredColumns;

    /** Required columns a form may send empty (KeepsRequiredColumns): emptying one keeps the category's value. */
    public const REQUIRED = ['priority', 'sort_order', 'is_active'];

    protected $fillable = [
        'organization_id',
        'brand_id',
        'name',
        'description',
        'priority',
        'sort_order',
        'is_active',
    ];

    protected $casts = [
        'priority' => 'integer',
        'sort_order' => 'integer',
        'is_active' => 'boolean',
    ];

    public function items()
    {
        return $this->hasMany(KnowledgeItem::class, 'category_id');
    }

    public function scopeActive($query)
    {
        return $query->where('is_active', true);
    }
}
