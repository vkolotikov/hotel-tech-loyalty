<?php

namespace App\Models;

use App\Services\Integrations\FdsBuilderKnowledge;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use App\Scopes\BrandScope;
use App\Traits\BelongsToBrand;
use App\Traits\BelongsToOrganization;

/**
 * @property int $organization_id
 * @property int|null $brand_id
 * @property array<string, mixed>|null $deal_custom_data
 */
class Inquiry extends Model
{
    use BelongsToOrganization, BelongsToBrand, \App\Traits\KeepsRequiredColumns;

    /**
     * Override implicit route binding so admin routes resolve an
     * inquiry regardless of the active brand context.
     *
     * Inquiries are org-scoped with brand attribution (see CLAUDE.md
     * → Multi-Brand) — the `brand_id` column is for reporting and
     * UI badge tinting, not access control. Org safety is provided
     * by TenantScope which still applies here. Without this override
     * `/v1/admin/inquiries/{inquiry}` 404s for any inquiry whose
     * brand_id differs from the SPA's current brand selector — a
     * confusing failure mode for cancel/convert/edit flows.
     */
    public function resolveRouteBinding($value, $field = null)
    {
        return static::withoutGlobalScope(BrandScope::class)
            ->where($field ?? $this->getRouteKeyName(), $value)
            ->first() ?? abort(404);
    }

    protected $appends = ['value_currency'];
    protected $hidden = ['qbo_payment_before','marketing','marketing_paid_at'];

    public function getValueCurrencyAttribute(): ?string
    {
        return self::currencyForValue($this->currency, $this->total_value !== null, (int) $this->organization_id, (int) $this->brand_id);
    }

    public static function currencyForValue(?string $stored, bool $hasValue, int $orgId, int $brandId): ?string
    {
        $code = strtoupper(trim($stored ?? ''));
        if ($code !== '') {
            return $code;
        }

        return $orgId === FdsBuilderKnowledge::ORGANIZATION && $brandId === FdsBuilderKnowledge::BRAND
            ? ($hasValue ? 'XXX' : 'EUR') : null;
    }

    public function scopeMissingValueCurrency(Builder $query): void
    {
        $query->whereNotNull('total_value')->where('total_value', '<>', 0)->where(fn ($q) => $q
            ->whereRaw('upper(trim(currency)) = ?', ['XXX'])
            ->orWhere(fn ($fds) => $fds->where('organization_id', FdsBuilderKnowledge::ORGANIZATION)
                ->where('brand_id', FdsBuilderKnowledge::BRAND)
                ->where(fn ($c) => $c->whereNull('currency')->orWhereRaw("trim(currency) = ''"))));
    }

    private function isFdsCards(): bool
    {
        return (int) $this->organization_id === FdsBuilderKnowledge::ORGANIZATION && (int) $this->brand_id === FdsBuilderKnowledge::BRAND;
    }

    /**
     * The columns the table requires that a form may send empty (KeepsRequiredColumns): whoever writes a lead — both
     * admins, the AI tools, lead forms, the widget — a null for one of them keeps what the lead has.
     */
    public const REQUIRED = ['status', 'priority', 'num_rooms', 'num_adults', 'num_children',
        'catering_required', 'av_required', 'next_task_completed', 'phone_calls_made', 'emails_sent'];

    protected static function booted(): void
    {
        static::creating(function (self $lead): void {
            if ($lead->isFdsCards()) {
                $lead->inquiry_type ??= null;
                if ($lead->total_value !== null) {
                    $lead->currency ??= 'EUR';
                }
            }
        });

        static::updating(function (self $lead): void {

            if (($lead->qbo_invoice_id || $lead->qbo_checked_at) && ($lead->isDirty(['guest_id','brand_id','organization_id','qbo_invoice_number'])
                || ($lead->isDirty(['deal_custom_data','custom_data']) && !$lead->qbo_invoice_number
                    && \App\Services\Integrations\CrmInvoice::number($lead) !== ($lead->qbo_invoice['number'] ?? null)))) {
                \App\Services\Crm\DealPayment::releaseInvoice($lead);
                $lead->qbo_invoice_id = $lead->qbo_invoice = $lead->qbo_payment_status = $lead->qbo_sync_state = $lead->qbo_checked_at = null;
            }
            if ($lead->isDirty(['status','paid_amount','payment_status','builder_paid_at','qbo_invoice_id','fulfillment_stage'])) {
                \App\Services\Crm\Marketing\Journey::transition($lead);
            }
            if ($lead->isFdsCards() && $lead->isDirty('total_value') && $lead->getOriginal('total_value') === null && $lead->total_value !== null) {
                $lead->currency ??= 'EUR';
            }
        });
    }

    protected $fillable = [
        'organization_id', 'brand_id', 'guest_id', 'corporate_account_id', 'property_id', 'inquiry_type', 'source',
        'check_in', 'check_out', 'num_nights', 'num_rooms', 'num_adults', 'num_children',
        'room_type_requested', 'rate_offered', 'total_value', 'status', 'priority',
        'assigned_to', 'special_requests',
        'event_type', 'event_name', 'event_pax', 'function_space', 'catering_required', 'av_required',
        'next_task_type', 'next_task_due', 'next_task_notes', 'next_task_completed',
        'phone_calls_made', 'emails_sent', 'last_contacted_at', 'last_contact_comment', 'notes',
        // CRM Phase 1 — pipeline + lost-reason FKs and AI Smart Panel cache.
        // The legacy `status` text column is kept and mirrored to
        // pipeline_stage_id so old code paths keep working.
        'pipeline_id', 'pipeline_stage_id', 'lost_reason_id',
        'ai_brief', 'ai_brief_at', 'ai_intent',
        'ai_win_probability', 'ai_going_cold_risk', 'ai_suggested_action',
        // CRM Phase 7 — admin-defined custom fields, stored as jsonb.
        // Schema lives in the custom_fields table (entity='inquiry').
        'custom_data', 'deal_custom_data',
        // CRM Phase 10 — link to the lead-capture form that created
        // this inquiry, so the funnel report can attribute leads.
        'lead_form_id',
        // Deals & Fulfillment (2026-05-15) — once an inquiry is won, it
        // walks a fulfillment workflow tracked on the same row.
        'fulfillment_stage', 'payment_status', 'paid_amount',
        'fulfillment_started_at', 'fulfillment_completed_at',
        // External-source attribution (2026-05-17) — set when an
        // inquiry is pushed in via the public lead-intake API
        // (POST /v1/integrations/leads). Used for idempotent retries
        // (unique on org+source+external_id), deep-linking back to the
        // origin system, and per-source funnel reporting.
        'external_source', 'external_id', 'external_url',
        'external_submitted_at', 'currency',
    ];

    protected $casts = [
        'check_in'                  => 'date',
        'check_out'                 => 'date',
        'next_task_due'             => 'date',
        'last_contacted_at'         => 'date',
        'next_task_completed'       => 'boolean',
        'catering_required'         => 'boolean',
        'av_required'               => 'boolean',
        'rate_offered'              => 'decimal:2',
        'total_value'               => 'decimal:2',
        // CRM Phase 1 casts
        'ai_brief_at'               => 'datetime',
        'ai_win_probability'        => 'integer',
        'custom_data'               => 'array',
        'deal_custom_data'          => 'array',
        'qbo_invoice'               => 'array',
        'qbo_payment_before'        => 'array',
        'builder_paid_at'           => 'datetime',
        'marketing'                 => 'array',
        'marketing_paid_at'         => 'datetime',
        'qbo_checked_at'            => 'datetime',
        // Deals & Fulfillment casts
        'paid_amount'               => 'decimal:2',
        'fulfillment_started_at'    => 'datetime',
        'fulfillment_completed_at'  => 'datetime',
        // External attribution
        'external_submitted_at'     => 'datetime',
    ];

    /** @return BelongsTo<Guest, $this> */
    public function guest(): BelongsTo
    {
        return $this->belongsTo(Guest::class);
    }

    /* ─── CRM Phase 1 relations ────────────────────────────────────── */

    public function pipeline(): BelongsTo
    {
        return $this->belongsTo(Pipeline::class);
    }

    /** @return BelongsTo<PipelineStage, $this> */
    public function pipelineStage(): BelongsTo
    {
        return $this->belongsTo(PipelineStage::class);
    }

    public function lostReason(): BelongsTo
    {
        return $this->belongsTo(InquiryLostReason::class, 'lost_reason_id');
    }

    public function activities(): HasMany
    {
        return $this->hasMany(Activity::class)->orderByDesc('occurred_at');
    }

    public function tasks(): HasMany
    {
        return $this->hasMany(Task::class)->orderBy('due_at');
    }

    /** Open tasks only — what shows on the lead detail's Tasks panel. */
    public function openTasks(): HasMany
    {
        return $this->hasMany(Task::class)->whereNull('completed_at')->orderBy('due_at');
    }

    /** @return BelongsTo<CorporateAccount, $this> */
    public function corporateAccount(): BelongsTo
    {
        return $this->belongsTo(CorporateAccount::class);
    }

    /** @return BelongsTo<Property, $this> */
    public function property(): BelongsTo
    {
        return $this->belongsTo(Property::class);
    }

    /** @return HasMany<Reservation, $this> */
    public function reservations(): HasMany
    {
        return $this->hasMany(Reservation::class);
    }

    /** @return HasMany<InquiryAttachment, $this> */
    public function attachments(): HasMany
    {
        return $this->hasMany(InquiryAttachment::class)->orderByDesc('created_at');
    }
}
