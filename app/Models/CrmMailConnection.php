<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * The mailbox one brand's customer email is read from. Written only by App\Services\Crm\MailConnections, and
 * read through it: a row alone gives nobody a mailbox (the organisation must be allowed its driver).
 *
 * @property int $id
 * @property int $organization_id
 * @property int $brand_id
 * @property string $driver
 * @property string|null $mailbox
 * @property bool $is_active
 */
final class CrmMailConnection extends Model
{
    protected $table = 'crm_mail_connections';

    protected $fillable = ['organization_id', 'brand_id', 'driver', 'mailbox', 'is_active'];

    protected $casts = ['organization_id' => 'integer', 'brand_id' => 'integer', 'is_active' => 'boolean'];
}
