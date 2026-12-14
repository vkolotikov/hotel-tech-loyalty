<?php

namespace App\Services\Crm;

use App\Models\Activity;
use App\Models\CrmSetting;
use App\Models\Guest;
use App\Models\Inquiry;
use App\Models\PipelineStage;
use App\Services\Integrations\FdsBuilderKnowledge;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** Reconcile one identified order. Never infer payment from a note, a customer total, or a zero balance alone. */
final class DealPayment
{
    /** Keep the same lock order as deal step configuration, also for scheduled invoice refreshes outside a request. */
    public static function lockOrganization(int $id): void
    {
        DB::table('organizations')->where('id', $id)->lockForUpdate()->firstOrFail(['id']);
    }

    /** A later payment and the initial enquiry share the Builder order id. Retries must not recreate or rewind it. */
    public static function builder(Inquiry $lead, array $data): void
    {
        $state = $data['payment_status'] ?? null;
        if (! in_array($state, ['paid', 'refunded'], true) || $data['external_source'] !== 'fds_card_builder'
            || (int) $lead->organization_id !== FdsBuilderKnowledge::ORGANIZATION || (int) $lead->brand_id !== FdsBuilderKnowledge::BRAND
            || (int) ($data['brand_id'] ?? $lead->brand_id) !== (int) $lead->brand_id
            || ! Str::isUuid(preg_replace('/^(?:v2-|parker-)/', '', $data['external_id'] ?? ''))) {
            return;
        }

        DB::transaction(function () use ($lead, $data, $state) {
            self::lockOrganization((int) $lead->organization_id);
            $row = Inquiry::withoutGlobalScopes()->where('organization_id', $lead->organization_id)->where('brand_id', $lead->brand_id)
                ->where('external_source', 'fds_card_builder')->where('external_id', $data['external_id'])
                ->lockForUpdate()->findOrFail($lead->id);
            $email = Guest::withoutGlobalScopes()->where('organization_id', $row->organization_id)->whereKey($row->guest_id)->value('email');
            abort_unless($email && strcasecmp(trim($email), trim($data['contact']['email'])) === 0, 409);
            if ($state === 'refunded') {
                if ($row->builder_paid_at && $row->payment_status === 'paid') {
                    $row->forceFill(['payment_status' => 'refunded', 'paid_amount' => 0])->save();
                    self::activity($row, 'builder_refund', 'Builder payment refunded');
                }

                return;
            }
            if ($row->builder_paid_at || $row->payment_status === 'refunded') {
                return;
            }

            $currency = strtoupper($data['currency'] ?? '');
            $cash = (float) ($data['paid_amount'] ?? 0);
            abort_unless($cash > 0 && $cash === (float) ($data['amount'] ?? 0) && in_array($currency, ['GBP', 'EUR', 'USD'], true), 422);
            abort_if(($row->paid_amount > 0 || $row->rate_offered !== null) && $row->currency && $row->currency !== $currency, 409);
            abort_if($row->paid_amount > $cash, 409);

            $row->builder_paid_at = now();
            $row->qbo_payment_before = null;
            $row->qbo_payment_status = null;
            $row->deal_product ??= $data['product'] ?? null;
            self::paid($row, $cash, $currency, 'Builder');
            $row->save();
        });
    }

    /** Only mirror the verified invoice while linked. Preserve a payment entered by staff before the link. */
    public static function releaseInvoice(Inquiry $row): void
    {
        if ($row->qbo_payment_before !== null) {
            if (! $row->builder_paid_at && $row->payment_status === 'paid') {
                $row->payment_status = $row->qbo_payment_before['status'];
                $row->paid_amount = $row->qbo_payment_before['amount'];
            }
            $row->qbo_payment_before = null;
        }
    }

    /** Caller holds the record lock and has checked the invoice owner, identity, status and currency. */
    public static function invoice(Inquiry $row, ?array $invoice, bool $import): void
    {
        if ($row->builder_paid_at) {
            $row->qbo_payment_status = null;
        }
        if (! $invoice || $invoice['status'] !== 'paid') {
            self::releaseInvoice($row);
        }
        if (! $invoice || $invoice['status'] === 'void' || (! $import && $invoice['status'] !== 'paid')) {
            return;
        }
        $items = array_unique(array_column($invoice['items'] ?? [], 'name'));
        if ($items && ($import || ! $row->deal_product)) {
            $row->deal_product = Str::limit(implode(', ', $items), 250);
        }
        $currency = $invoice['currency'];
        $total = (float) $invoice['total'];
        $protected = $row->builder_paid_at || $row->payment_status === 'refunded'
            || ($row->paid_amount > 0 && ! $row->qbo_payment_before && $row->paid_amount > $total)
            || (($row->rate_offered !== null || $row->paid_amount > 0) && $row->currency && $row->currency !== $currency);
        if ($protected) {
            abort_if($import && ($row->currency !== $currency || (float) $row->total_value !== $total), 409);

            return;
        }
        if ($import || $row->total_value === null || (float) $row->total_value === 0.0) {
            $row->total_value = $total;
            $row->currency = $currency;
        }
        if ($invoice['status'] !== 'paid' || ($row->qbo_payment_before !== null && (float) $row->paid_amount === $total)) {
            return;
        }
        $row->qbo_payment_before ??= ['status' => $row->payment_status, 'amount' => $row->paid_amount];
        self::paid($row, $total, $currency, 'QuickBooks');
    }

    /** Use the normal win and fulfilment keys, with no reservation, email or accounting write. */
    private static function paid(Inquiry $row, float $total, string $currency, string $source): void
    {
        $row->forceFill(['total_value' => $total, 'currency' => $currency, 'paid_amount' => $total, 'payment_status' => 'paid']);
        $closed = in_array($row->fulfillment_stage, DealListQuery::CLOSED_STAGES, true) || $row->status === 'Lost';
        $won = false;
        if (! $closed) {
            $stages = PipelineStage::withoutGlobalScopes()->where('organization_id', $row->organization_id)->where('pipeline_id', $row->pipeline_id);
            $previous = $row->pipeline_stage_id ? (clone $stages)->find($row->pipeline_stage_id) : null;
            if ($previous?->kind !== 'lost') {
                $won = $row->status !== 'Confirmed' && $previous?->kind !== 'won';
                $row->status = 'Confirmed';
                $row->lost_reason_id = null;
                if ($row->pipeline_id && $previous?->kind !== 'won') {
                    $row->pipeline_stage_id = $stages->where('kind', 'won')->orderBy('sort_order')->value('id');
                }
                if (in_array($row->fulfillment_stage, [null, 'payment_pending'], true)) {
                    $configured = CrmSetting::withoutGlobalScopes()->where('organization_id', $row->organization_id)->where('key', 'deal_steps')->first();
                    $keys = array_column($configured->value ?? DealSteps::defaults(), 'key');
                    $index = $row->fulfillment_stage === 'payment_pending' ? array_search('payment_pending', $keys, true) : -1;
                    $next = $index === false ? null : ($keys[$index + 1] ?? null);
                    if ($next === 'payment_pending') {
                        $next = $keys[$index + 2] ?? null;
                    }
                    $row->fulfillment_stage = $next;
                    if ($next) {
                        $row->fulfillment_started_at ??= now();
                    }
                }
            }
        }
        self::activity($row, $won ? 'won' : 'payment_received', $source.' payment received'.($won ? ' · Marked Won' : ''));
    }

    private static function activity(Inquiry $row, string $kind, string $subject): void
    {
        Activity::create(['organization_id' => $row->organization_id, 'brand_id' => $row->brand_id,
            'inquiry_id' => $row->id, 'guest_id' => $row->guest_id, 'type' => 'status_change',
            'subject' => $subject, 'occurred_at' => now(), 'metadata' => ['kind' => $kind]]);
    }
}
