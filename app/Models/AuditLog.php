<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\MorphTo;
use App\Traits\BelongsToOrganization;

class AuditLog extends Model
{
    use BelongsToOrganization;

    protected $fillable = [
        'organization_id', 'subject_type', 'subject_id', 'action', 'old_values',
        'new_values', 'causer_type', 'causer_id', 'ip_address',
        'user_agent', 'description',
        // Not a column: the name many writers give the person who acted. See setUserIdAttribute().
        'user_id',
    ];

    protected $casts = [
        'old_values' => 'array',
        'new_values' => 'array',
    ];

    /**
     * `user_id` names the causer.
     *
     * Some thirty writers say who acted as `'user_id' => $request->user()?->id` — every team invitation, role change
     * and deactivation, a password reset, a claimed account, a booking's refund. The table has no such column and
     * the key was not fillable, so it was dropped without a word: those rows were saved with no causer and the Audit
     * Log page shows "System" for them (found 2026-12-02, reading who had resent an invitation). The key now fills
     * `causer_type` / `causer_id`; a row that names its causer itself keeps it, and nothing is written to a
     * `user_id` column.
     */
    public function setUserIdAttribute(mixed $value): void
    {
        if ($value === null || $value === '' || !empty($this->attributes['causer_id'])) {
            return;
        }
        $this->attributes['causer_type'] = User::class;
        $this->attributes['causer_id'] = (int) $value;
    }

    public function subject(): MorphTo
    {
        return $this->morphTo();
    }

    public function causer(): MorphTo
    {
        return $this->morphTo();
    }

    public function scopeForAction($query, string $action)
    {
        return $query->where('action', $action);
    }

    public function scopeForSubjectType($query, string $type)
    {
        return $query->where('subject_type', $type);
    }

    public function scopeForCauser($query, int $userId)
    {
        return $query->where('causer_id', $userId)->where('causer_type', User::class);
    }

    public function scopeBetweenDates($query, ?string $from, ?string $to)
    {
        if ($from) $query->where('created_at', '>=', $from);
        if ($to) $query->where('created_at', '<=', $to . ' 23:59:59');
        return $query;
    }

    public static function record(string $action, $subject = null, array $newValues = [], array $oldValues = [], ?Model $causer = null, ?string $description = null): void
    {
        static::create([
            'action'       => $action,
            'subject_type' => $subject ? get_class($subject) : null,
            'subject_id'   => $subject?->id,
            'new_values'   => $newValues,
            'old_values'   => $oldValues,
            'causer_type'  => $causer ? get_class($causer) : null,
            'causer_id'    => $causer?->id,
            'ip_address'   => request()->ip(),
            'user_agent'   => request()->userAgent(),
            'description'  => $description,
        ]);
    }
}
