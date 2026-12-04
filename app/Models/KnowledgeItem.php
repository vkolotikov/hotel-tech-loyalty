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
     * How long a question the table keeps (`knowledge_items.question` is varchar(500)), which is also what the
     * knowledge base's own form allows (`max:500`): an item with a longer one could not be saved again there.
     */
    public const QUESTION_LENGTH = 500;

    /**
     * A question taken from somewhere that allows more than the table does — a visitor's chat message may be 2,000
     * characters — cut to what the table keeps. PostgreSQL refuses a longer one outright (SQLite keeps it), and the
     * words an item is found by (`KnowledgeService`, a search of the question's text) are overwhelmingly in its
     * first 500 characters.
     */
    public static function questionFrom(string $text): string
    {
        return rtrim(mb_substr(trim($text), 0, self::QUESTION_LENGTH));
    }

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
