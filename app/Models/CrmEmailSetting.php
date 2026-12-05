<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * One brand's email-assistant settings. Read and written only by App\Services\Crm\EmailSettings, always for one
 * organisation's brand; `settings` keeps only the values that differ from EmailSettings::DEFAULTS.
 *
 * @property array<string, mixed>|null $settings
 */
final class CrmEmailSetting extends Model
{
    protected $table = 'crm_email_settings';

    protected $fillable = ['organization_id', 'brand_id', 'settings'];

    protected $casts = ['organization_id' => 'integer', 'brand_id' => 'integer', 'settings' => 'array'];
}
