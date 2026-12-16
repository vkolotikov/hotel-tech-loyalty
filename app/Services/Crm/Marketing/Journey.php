<?php

namespace App\Services\Crm\Marketing;

use App\Models\Inquiry;
use App\Services\BusinessOutcomeReport;
use App\Services\WidgetAttribution;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class Journey
{
    public static function excluded(string $email, array $list): bool
    {
        return preg_match('/(?:^qa[+._-]|@(?:example\.(?:com|org|net)|[^@]+\.test)$)/i', $email)
            || in_array(strtolower(trim($email)), $list, true);
    }

    /** A replay may add evidence, never rewrite the earlier entry or re-date a conversion. */
    public static function receive(Inquiry $lead, array $data, ?int $brand): void
    {
        if (! is_array($data['marketing'] ?? null) || ! $lead->brand_id || ($brand && (int) $lead->brand_id !== $brand)) {
            return;
        }
        $raw = $data['marketing'];
        $scope = ['organization_id' => $lead->organization_id, 'brand_id' => $lead->brand_id];
        DB::transaction(function () use ($scope, $raw, $lead, $data) {
            $row = Inquiry::withoutGlobalScopes()->where($scope)->whereKey($lead->id)->lockForUpdate()->firstOrFail();
            $owner = DB::table('guests')->where('organization_id', $row->organization_id)->where('id', $row->guest_id)->value('email');
            if (! $owner || strcasecmp(trim($owner), trim($data['contact']['email'])) !== 0) {
                return;
            }
            $settings = Profile::read($scope);
            $m = $row->marketing ?? ['id' => (string) Str::uuid()];
            $consented = ($raw['analytics'] ?? null) === true;
            $consent = $consented ? 'granted' : (($raw['analytics'] ?? null) === false ? 'denied' : 'unknown');
            $m['consent'] ??= $consent;
            if (($raw['ad_user_data'] ?? null) === false) {
                DB::table('crm_marketing_matches')->where($scope)->where('inquiry_id', $row->id)->delete();
            }
            if ($consent === 'denied' || ($raw['revoked'] ?? false) === true) {
                $m['consent'] = 'denied';
                unset($m['first'],$m['last']);
                DB::table('crm_marketing_matches')->where($scope)->where('inquiry_id', $row->id)->delete();
            }
            if ($m['consent'] !== 'denied') {
                $sites = $settings['sites'] ?? [];
                $first = Acquisition::touch($raw['first'] ?? null, $sites, $consented);
                $last = Acquisition::touch($raw['last'] ?? null, $sites, $consented);
                if (! $first) {
                    $first = $last;
                }
                if (! $last || in_array($last['channel'], ['direct', 'unknown', 'internal'], true)
                    || ($last['observed_at'] ?? '') < ($first['observed_at'] ?? '')) {
                    $last = $first;
                }
                if ($first && (! isset($m['first']) || ($m['first']['channel'] === 'unknown' && $first['channel'] !== 'unknown'))) {
                    $m['first'] = $first;
                    $m['last'] = $last;
                    $m['consent'] = $consent;
                    if ($consented && ($raw['ad_user_data'] ?? null) === true && ($settings['collect_clicks'] ?? false)
                        && isset($sites[$last['website'] ?? '']) && isset($last['observed_at'])) {
                        $keys = [];
                        foreach (Acquisition::CLICKS as $key) {
                            $v = $raw['clicks'][$key] ?? null;
                            if (is_string($v) && preg_match('/^[A-Za-z0-9._~-]{6,320}$/D', $v)) {
                                $keys[$key] = $v;
                            }
                        }
                        if ($keys) {
                            DB::table('crm_marketing_matches')->insertOrIgnore($scope + [
                                'inquiry_id' => $row->id, 'encrypted' => Crypt::encryptString(json_encode($keys)),
                                'expires_at' => CarbonImmutable::parse($last['observed_at'])->addDays(30),
                            ]);
                        }
                    }
                }
            }
            $m['product'] ??= Acquisition::text($raw['product'] ?? null);
            if (($data['payment_status'] ?? null) === 'paid' && $row->builder_paid_at && isset($m['paid_delivery'])) {
                $m['repeat_deliveries'] = 1 + ($m['repeat_deliveries'] ?? 0);
            }
            if (($data['payment_status'] ?? null) === 'paid' && $row->builder_paid_at) {
                $m['paid_delivery'] = true;
            }
            $m['excluded'] = ($m['excluded'] ?? false) || ($raw['test'] ?? false) === true
                || self::excluded($owner, $settings['exclude_emails'] ?? []);
            foreach (array_slice(is_array($raw['events'] ?? null) ? $raw['events'] : [], 0, 16) as $event) {
                if (in_array($event, Acquisition::EVENTS, true)) {
                    $m['events'][$event] ??= now()->toIso8601String();
                }
            }
            if ($row->builder_paid_at && $row->payment_status === 'paid' && isset($data['paid_amount'])
                && round((float) $row->paid_amount, 2) === round((float) $data['paid_amount'], 2) && $row->currency === strtoupper($data['currency'] ?? '')) {
                $net = $raw['net_amount'] ?? null;
                if (is_numeric($net) && $net >= 0 && $net <= $row->paid_amount) {
                    $m['net_amount'] ??= round((float) $net, 2);
                }
                $at = $raw['paid_at'] ?? null;
                if (is_string($at) && preg_match('/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|[+-]\d\d:\d\d)$/D', $at)) {
                    try {
                        $paid = CarbonImmutable::parse($at)->utc();
                        if ($paid->lte(now()) && $paid->year >= 2000 && ! isset($m['verified_at'])) {
                            $row->marketing_paid_at = $paid;
                            $m['verified_at'] = $m['events']['payment_received'] = $paid->toIso8601String();
                        }
                    } catch (\Throwable) {
                    }
                }
            }
            $row->marketing = $m;
            self::transition($row);
            if ($row->isDirty()) {
                $row->saveQuietly();
            }
        });
    }

    public static function transition(Inquiry $row): void
    {
        if (! array_key_exists('marketing', $row->getAttributes())) {
            return;
        }
        $m = $row->marketing ?? [];
        $verified = $row->payment_status === 'paid' && (float) $row->paid_amount > 0
            && ($row->builder_paid_at || $row->qbo_payment_before || $row->isDirty('payment_status'));
        if ($verified && ! $row->marketing_paid_at) {
            $row->marketing_paid_at = $row->builder_paid_at ?? now();
        }
        if (! $verified && $row->isDirty('payment_status') && $row->payment_status !== 'refunded') {
            $row->marketing_paid_at = null;
        }
        $events = [
            'qualified_lead' => in_array(strtolower((string) $row->status), ['qualified', 'qualified lead'], true),
            'proposal_sent' => in_array(strtolower((string) $row->status), ['proposal sent', 'proposal_sent'], true),
            'invoice_issued' => (bool) $row->qbo_invoice_id,
            'order_confirmed' => in_array(strtolower((string) $row->status), ['confirmed', 'won'], true),
            'payment_received' => $verified,
            'order_completed' => $row->fulfillment_stage === 'completed',
            'order_cancelled' => $row->fulfillment_stage === 'cancelled' || ($row->status === 'Lost' && $row->fulfillment_stage),
            'refund_issued' => $row->payment_status === 'refunded',
        ];
        foreach (array_filter($events) as $name => $_) {
            $m['events'][$name] ??= now()->toIso8601String();
        }
        if ($m) {
            $m['id'] ??= (string) Str::uuid();
            $row->marketing = $m;
        }
    }

    public static function describe(Inquiry $row, ?array $chat = null): array
    {
        $m = $row->marketing ?? [];
        if (empty($m['first']) && $chat && ($m['consent'] ?? '') !== 'denied') {
            $host = array_search($chat['site'] ?? '', BusinessOutcomeReport::HOSTS, true);
            $touches = array_values(array_filter(WidgetAttribution::cleanTouches($chat['touches'] ?? [], $row->created_at?->toIso8601String()),
                fn ($t) => ! in_array($t['channel'], ['internal', 'unknown', 'direct'])));
            if ($host && $touches) {
                $m['first'] = Acquisition::touch($touches[0] + ['website' => $host], [], true);
                $m['last'] = Acquisition::touch(end($touches) + ['website' => $host], [], true);
                $m['consent'] = 'granted';
                $m['events']['chat_lead'] = $row->created_at?->toIso8601String();
            }
        }
        $touch = $m['last'] ?? [];
        $m['quality'] = ($touch['channel'] ?? 'unknown') === 'unknown' ? 'unknown' :
            (! empty($touch['campaign_id']) && ! empty($touch['observed_at']) && ! empty($touch['website']) ? 'complete' : 'partial');

        return $m;
    }
}
