<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** Read and written only by App\Services\Crm\EmailLessons, always for one organisation's brand. */
final class CrmEmailLesson extends Model
{
    protected $table = 'crm_email_lessons';

    protected $fillable = ['organization_id', 'brand_id', 'text', 'source', 'applies_to', 'inquiry_id', 'created_by', 'is_active'];

    protected $casts = [
        'organization_id' => 'integer', 'brand_id' => 'integer', 'inquiry_id' => 'integer', 'created_by' => 'integer', 'is_active' => 'boolean',
    ];
}
