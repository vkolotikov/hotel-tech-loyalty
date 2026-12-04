<?php

namespace App\Models;

use App\Traits\BelongsToBrand;
use App\Traits\BelongsToOrganization;
use Illuminate\Database\Eloquent\Model;

class KnowledgeItem extends Model
{
    use BelongsToOrganization, BelongsToBrand, \App\Traits\KeepsRequiredColumns;

    /** Required columns a form may send empty (KeepsRequiredColumns): emptying one keeps the answer's value. */
    public const REQUIRED = ['priority', 'is_active'];

    /**
     * How long a question may be: `knowledge_items.question` is varchar(500), and the knowledge base's own forms
     * hold one to that (KnowledgeBaseController). A writer that takes its question from somewhere longer cuts it
     * to this — a visitor's chat message may be 2000 characters — or PostgreSQL refuses the whole row.
     */
    public const QUESTION_LENGTH = 500;

    protected $fillable = [
        'organization_id',
        'brand_id',
        'category_id',
        'question',
        'answer',
        'keywords',
        'priority',
        'use_count',
        'is_active',
    ];

    protected $casts = [
        'keywords' => 'array',
        'priority' => 'integer',
        'use_count' => 'integer',
        'is_active' => 'boolean',
    ];

    public function category()
    {
        return $this->belongsTo(KnowledgeCategory::class, 'category_id');
    }

    public function scopeActive($query)
    {
        return $query->where('is_active', true);
    }

    public function incrementUseCount(): void
    {
        $this->increment('use_count');
    }
}
