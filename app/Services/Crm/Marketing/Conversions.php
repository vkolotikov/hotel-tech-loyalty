<?php

namespace App\Services\Crm\Marketing;

use App\Models\Inquiry;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;

final class Conversions
{
    /** Independent requests prevent a failed item from replaying a successful neighbour. */
    public static function collect(object $profile, bool $write): int
    {
        $scope = ['organization_id' => $profile->organization_id, 'brand_id' => $profile->brand_id];
        $s = json_decode($profile->settings, true);
        if (empty($s['google_ads']) || empty($s['collect_clicks'])) {
            return 0;
        }
        $matches = DB::table('crm_marketing_matches')->where($scope)->where('expires_at', '>', now())->select('inquiry_id');
        $count = 0;
        // A retraction refers to the accepted transaction, even if its click has expired.
        $accepted = DB::table('crm_conversion_outbox')->where($scope)->where('state', 'accepted')
            ->whereIn('kind', ['order_confirmed', 'payment_received'])->select('inquiry_id');
        $eligible = Inquiry::withoutGlobalScopes()->where($scope)->where(fn ($q) => $q->whereIn('id', $matches)
            ->orWhere(fn ($q) => $q->whereIn('id', $accepted)->where(fn ($q) => $q->where('payment_status', 'refunded')->orWhere('fulfillment_stage', 'cancelled'))));
        foreach ($eligible->lazyById(200) as $lead) {
            $m = $lead->marketing;
            if (($m['excluded'] ?? false) || ($m['consent'] ?? null) !== 'granted' || ($m['last']['channel'] ?? null) !== 'google_ads') {
                continue;
            }
            $out = DB::table('crm_conversion_outbox')->where($scope)->where('inquiry_id', $lead->id);
            $undo = $lead->payment_status === 'refunded' || $lead->fulfillment_stage === 'cancelled';
            if ($undo) {
                if ($write) {
                    (clone $out)->whereIn('state', ['pending', 'failed'])->whereIn('kind', ['order_confirmed', 'payment_received'])->update(['state' => 'cancelled']);
                }
                foreach ((clone $out)->whereIn('kind', ['order_confirmed', 'payment_received'])->where('state', 'accepted')->get() as $paid) {
                    $count += self::stage($scope, $lead, 'undo_'.$paid->kind, $paid->account, $paid->action, $m['events']['refund_issued'] ?? $m['events']['order_cancelled'] ?? now(), $write);
                }

                continue;
            }
            foreach (['qualified_lead', 'order_confirmed', 'payment_received'] as $kind) {
                if (empty($s[$kind]) || empty($m['events'][$kind])) {
                    continue;
                }
                if ($kind === 'payment_received' && ! self::purchase($lead)) {
                    continue;
                }
                $count += self::stage($scope, $lead, $kind, $s['google_ads'], $s[$kind], $m['events'][$kind], $write);
            }
        }

        return $count;
    }

    private static function purchase(Inquiry $lead): bool
    {
        return $lead->payment_status === 'paid' && $lead->paid_amount > 0 && $lead->marketing_paid_at
            && isset($lead->marketing['net_amount']) && $lead->marketing['net_amount'] <= $lead->paid_amount
            && in_array($lead->currency, ['EUR', 'GBP', 'USD'], true);
    }

    private static function stage(array $scope, Inquiry $lead, string $kind, string $account, string $action, mixed $at, bool $write): int
    {
        $id = ['inquiry_id' => $lead->id, 'kind' => $kind];
        if (! $write) {
            return (int) ! DB::table('crm_conversion_outbox')->where($id)->exists();
        }

        return DB::table('crm_conversion_outbox')->insertOrIgnore($scope + $id + [
            'account' => $account, 'action' => $action, 'occurred_at' => CarbonImmutable::parse($at)->utc(),
            'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    public static function send(int $id): void
    {
        if (! config('crm_marketing.uploads')) {
            return;
        }
        $q = DB::table('crm_conversion_outbox')->where('id', $id);
        $claimed = (clone $q)->where('state', 'pending')->where(fn ($b) => $b->whereNull('next_attempt')->orWhere('next_attempt', '<=', now()))
            ->update(['state' => 'sending', 'updated_at' => now(), 'attempts' => DB::raw('attempts+1')]);
        if (! $claimed) {
            return;
        }
        $event = $q->first();
        $scope = ['organization_id' => $event->organization_id, 'brand_id' => $event->brand_id];
        $status = 'failed';
        $code = 'provider_failure';
        try {
            $profile = DB::table('crm_marketing_profiles')->where($scope)->first();
            $s = $profile ? json_decode($profile->settings, true) : [];
            $lead = Inquiry::withoutGlobalScopes()->where($scope)->find($event->inquiry_id);
            $match = DB::table('crm_marketing_matches')->where($scope)->where('inquiry_id', $event->inquiry_id)->where('expires_at', '>', now())->first();
            $undo = str_starts_with($event->kind, 'undo_');
            $kind = str_replace('undo_', '', $event->kind);
            if (! $profile || empty($s['uploads']) || empty($s['collect_clicks']) || (! $undo && ! $match) || ! $lead || ($lead->marketing['excluded'] ?? false)
                || ($undo && $lead->payment_status !== 'refunded' && $lead->fulfillment_stage !== 'cancelled')
                || ($lead->marketing['consent'] ?? null) !== 'granted' || ($s['google_ads'] ?? null) !== $event->account
                || ($s[$kind] ?? null) !== $event->action || (! $undo && $kind === 'payment_received' && ! self::purchase($lead))
                || (! $undo && ($lead->payment_status === 'refunded' || $lead->fulfillment_stage === 'cancelled'))) {
                $q->update(['state' => 'cancelled', 'result' => 'not_eligible', 'updated_at' => now()]);

                return;
            }
            $clicks = $undo ? [] : array_intersect_key(json_decode(Crypt::decryptString($match->encrypted), true), array_flip(['gclid', 'gbraid', 'wbraid']));
            $contact = strtolower(trim((string) DB::table('guests')->where('organization_id', $lead->organization_id)->where('id', $lead->guest_id)->value('email')));
            if (! $undo && (! $clicks || ! $contact || Journey::excluded($contact, $s['exclude_emails'] ?? []))) {
                $q->update(['state' => 'cancelled', 'result' => 'missing_match', 'updated_at' => now()]);

                return;
            }
            $transaction = 'hx-'.$lead->organization_id.'-'.$lead->brand_id.'-'.$lead->id.'-'.$kind;
            $http = Platforms::google(Profile::keys($profile));
            if ($undo) {
                $url = 'https://googleads.googleapis.com/'.config('crm_marketing.version').'/customers/'.$event->account.':uploadConversionAdjustments';
                $response = Platforms::ads($http, $s)->post($url, ['partialFailure' => true, 'conversionAdjustments' => [[
                    'orderId' => $transaction, 'adjustmentType' => 'RETRACTION',
                    'conversionAction' => "customers/{$event->account}/conversionActions/{$event->action}",
                    'adjustmentDateTime' => CarbonImmutable::parse($event->occurred_at, 'UTC')->utc()->format('Y-m-d H:i:sP'),
                ]]]);
                $ok = $response->successful() && ! $response->json('partialFailureError') && $response->json('results.0.orderId') === $transaction;
            } else {
                $dest = ['operatingAccount' => ['accountType' => 'GOOGLE_ADS', 'accountId' => $event->account], 'productDestinationId' => $event->action];
                if (! empty($s['login_account'])) {
                    $dest['loginAccount'] = ['accountType' => 'GOOGLE_ADS', 'accountId' => $s['login_account']];
                }
                $record = ['eventTimestamp' => CarbonImmutable::parse($event->occurred_at, 'UTC')->utc()->toIso8601String(),
                    'transactionId' => $transaction, 'eventSource' => 'WEB', 'adIdentifiers' => array_slice($clicks, 0, 1, true)];
                if ($kind === 'payment_received') {
                    $record += ['conversionValue' => (float) $lead->marketing['net_amount'], 'currency' => $lead->currency];
                }
                if (! empty($s['enhanced'])) {
                    $email = $contact;
                    if (filter_var($email, FILTER_VALIDATE_EMAIL)) {
                        [$user,$domain] = explode('@', $email, 2);
                        if (in_array($domain, ['gmail.com', 'googlemail.com'])) {
                            $email = str_replace('.', '', $user).'@'.$domain;
                        }
                        $record['userData']['userIdentifiers'] = [['emailAddress' => hash('sha256', $email)]];
                    }
                }
                $response = $http->post('https://datamanager.googleapis.com/v1/events:ingest', [
                    'destinations' => [$dest], 'encoding' => 'HEX', 'validateOnly' => false, 'events' => [$record],
                    'consent' => ['adUserData' => 'CONSENT_GRANTED', 'adPersonalization' => 'CONSENT_DENIED'],
                ]);
                $ok = $response->successful() && $response->json('requestId') && ! $response->json('error');
            }
            $requestId = $response->json('requestId');
            if ($ok && is_string($requestId) && preg_match('/^[a-zA-Z0-9._-]{1,200}$/D', $requestId)) {
                $q->update(['request_id' => $requestId]);
            }
            $code = 'http_'.$response->status();
            if ($ok) {
                $status = 'accepted';
            } elseif ($response->successful()) {
                $code = 'provider_review';
            }
        } catch (\Throwable) {
            $code = 'transport_or_configuration';
        }
        if ($status === 'failed' && $event->attempts < 5 && ($code === 'transport_or_configuration' || preg_match('/^http_(429|5\d\d)$/',$code))) {
            $status = 'pending';
        }
        $q->update(['state' => $status, 'result' => $code, 'next_attempt' => now()->addMinutes(2 ** $event->attempts), 'updated_at' => now()]);
    }
}
