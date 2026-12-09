<?php

namespace App\Services\Crm;

use App\Models\Inquiry;
use App\Services\Appointments\VenueClock;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;

/** The same set of won enquiries powers the list, its figures and both export formats. */
final class DealListQuery
{
    /** The steps after which a deal is over: done, or called off (owner 2026-12-06). */
    public const CLOSED_STAGES = ['completed', 'cancelled'];

    /**
     * @param Builder<Inquiry> $query
     * @return Builder<Inquiry>
     */
    public static function deals(Builder $query): Builder
    {
        return $query->where(fn (Builder $q) => $q->whereNotNull('fulfillment_stage')
            ->orWhere('status', 'Confirmed')->orWhereHas('pipelineStage', fn (Builder $s) => $s->where('kind', 'won')));
    }

    /**
     * A deal still being worked on: not completed, not cancelled, and its lead not marked lost since it was won (owner
     * 2026-12-06: "when deal canceled or finished, dont show it in main screen").
     *
     * @param Builder<Inquiry> $query
     * @return Builder<Inquiry>
     */
    public static function active(Builder $query): Builder
    {
        return $query->where(fn (Builder $q) => $q->whereNull('fulfillment_stage')->orWhereNotIn('fulfillment_stage', self::CLOSED_STAGES))
            ->where(fn (Builder $q) => $q->whereNull('status')->orWhere('status', '!=', 'Lost'));
    }

    /**
     * A deal that is over: completed, cancelled, or its lead marked lost after the win.
     *
     * @param Builder<Inquiry> $query
     * @return Builder<Inquiry>
     */
    public static function closed(Builder $query): Builder
    {
        return $query->where(fn (Builder $q) => $q->whereIn('fulfillment_stage', self::CLOSED_STAGES)->orWhere('status', 'Lost'));
    }

    /**
     * A deal called off: the step "cancelled", or its lead marked lost after the win.
     *
     * @param Builder<Inquiry> $query
     * @return Builder<Inquiry>
     */
    public static function cancelled(Builder $query): Builder
    {
        return $query->where(fn (Builder $q) => $q->where('fulfillment_stage', 'cancelled')->orWhere('status', 'Lost'));
    }

    /**
     * @param Builder<Inquiry> $query
     * @return Builder<Inquiry>
     */
    public static function unpaid(Builder $query): Builder
    {
        return self::active($query)->whereRaw("COALESCE(qbo_payment_status, payment_status, 'pending') IN ('pending', 'invoice_sent', 'partial')");
    }

    /**
     * @param Builder<Inquiry> $query
     * @return Builder<Inquiry>
     */
    public static function completedThisMonth(Builder $query): Builder
    {
        $now = CarbonImmutable::now(VenueClock::zone((int) app('current_organization_id')));
        return $query->where('fulfillment_stage', 'completed')->whereBetween('fulfillment_completed_at', [$now->startOfMonth()->utc(), $now->utc()]);
    }

    /**
     * @param Builder<Inquiry> $query
     * @return Builder<Inquiry>
     */
    public static function apply(Builder $query, Request $request): Builder
    {
        self::deals($query);
        $search = trim($request->string('search')->toString());
        if ($search !== '') SalesRecordSearch::inquiries($query, $search);
        foreach (['stage' => 'fulfillment_stage', 'property_id' => 'property_id', 'owner' => 'assigned_to'] as $key => $column) {
            if ($request->filled($key)) $query->where($column, $request->input($key));
        }
        if ($request->filled('payment')) $query->whereRaw('COALESCE(qbo_payment_status, payment_status) = ?', [$request->input('payment')]);
        $hidden = array_filter(explode(',', $request->string('hidden_steps')->toString()));
        if ($hidden) {
            $query->where(function (Builder $q) use ($hidden) {
                $q->whereNotIn('fulfillment_stage', $hidden);
                if (!in_array('unstarted', $hidden, true)) $q->orWhereNull('fulfillment_stage');
            });
        }
        match ($request->input('focus')) {
            'active' => self::active($query),
            'unpaid' => self::unpaid($query),
            'closed' => self::closed($query),
            'cancelled' => self::cancelled($query),
            'completed_month' => self::completedThisMonth($query),
            'overdue' => self::active($query)->where('next_task_completed', false)->where('next_task_due', '<', VenueClock::today((int) app('current_organization_id'))),
            'high_value' => self::active($query)->where('total_value', '>=', 500),
            default => null,
        };
        $sort = $request->input('sort');
        $defaultDirection = in_array($sort, ['amount', 'created'], true) ? 'desc' : 'asc';
        $direction = $request->input('direction', $defaultDirection) === 'desc' ? 'desc' : 'asc';
        match ($sort) {
            'amount' => $query->orderByRaw('total_value IS NULL')->orderBy('total_value', $direction),
            'created' => $query->orderBy('created_at', $direction),
            'name' => $query->orderByRaw("(SELECT LOWER(COALESCE(NULLIF(TRIM(g.full_name), ''), NULLIF(TRIM(g.email), ''))) FROM guests g WHERE g.id = inquiries.guest_id AND g.organization_id = inquiries.organization_id) $direction NULLS LAST"),
            'owner' => $query->orderByRaw("NULLIF(assigned_to, '') IS NULL")->orderByRaw("LOWER(assigned_to) $direction"),
            default => $query->orderByRaw('CASE WHEN next_task_completed OR next_task_due IS NULL THEN 1 ELSE 0 END')
                ->orderByRaw("CASE WHEN NOT COALESCE(next_task_completed, false) THEN next_task_due END $direction"),
        };
        return $query->orderByDesc('id');
    }
}
