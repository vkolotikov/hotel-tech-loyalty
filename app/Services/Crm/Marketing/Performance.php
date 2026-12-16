<?php

namespace App\Services\Crm\Marketing;

use App\Models\Inquiry;
use App\Services\Crm\DealListQuery;
use App\Services\Crm\EuroReferenceRates;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

final class Performance
{
    public const GROUPS = ['channel', 'country', 'website', 'campaign', 'ad_group_id', 'keyword', 'product', 'status', 'order', 'payment', 'quality'];

    private const COUNTS = ['entries', 'quotes', 'leads', 'qualified', 'proposals', 'paid', 'new', 'repeat', 'refunds'];

    public static function details(Inquiry $lead): array
    {
        $chats = self::chats($lead->organization_id, [$lead->id]);
        $result = Journey::describe($lead, $chats[$lead->id] ?? null);
        foreach (['first', 'last'] as $side) {
            $touch = $result[$side] ?? [];
            if (empty($touch['campaign_id'])) {
                continue;
            }
            $rows = DB::table('crm_marketing_spend')->where('organization_id', $lead->organization_id)
                ->where('brand_id', $lead->brand_id)->where('campaign_id', $touch['campaign_id'])->where('channel', $touch['channel'])
                ->whereNotNull('campaign')->orderByDesc('day')->get(['campaign', 'account']);
            if ($rows->unique('account')->count() === 1) {
                $result[$side]['campaign'] = $rows->first()->campaign;
            }
        }

        return $result;
    }

    private static function chats(int $org, array $ids): array
    {
        if (! $ids) {
            return [];
        }
        $out = [];
        foreach (DB::table('chat_conversations')->where('organization_id', $org)->whereIn('inquiry_id', $ids)
            ->whereNotNull('marketing_attribution')->get(['inquiry_id', 'marketing_attribution']) as $row) {
            $id = $row->inquiry_id;
            $out[$id] = array_key_exists($id, $out) ? null : json_decode($row->marketing_attribution, true);
        }

        return $out;
    }

    public function report(int $org, array $brands, CarbonImmutable $from, CarbonImmutable $until, array $filters): array
    {
        $group = $filters['group'] ?? 'channel';
        $basis = $filters['basis'] ?? 'acquisition';
        $currency = $filters['currency'] ?? 'EUR';
        $window = [$from->utc(), $until->utc()];
        $base = Inquiry::query()->where('organization_id', $org)->whereIn('brand_id', $brands);
        $paidDate = function ($q) use ($window) {
            $q->whereBetween('marketing_paid_at', $window)
                ->orWhere(fn ($s) => $s->whereNull('marketing_paid_at')->whereBetween('builder_paid_at', $window));
        };
        $dateQuery = (clone $base)->where(function ($q) use ($basis, $window, $paidDate) {
            if ($basis === 'payment') {
                $q->where($paidDate);
            } else {
                $q->whereBetween('created_at', $window);
            }
        });
        $cancelled = DealListQuery::cancelled(DealListQuery::deals(clone $dateQuery))->pluck('id')->flip();
        $paidHistory = [];
        $guests = (clone $dateQuery)->whereNotNull('guest_id')->select('guest_id');
        foreach ((clone $base)->whereIn('guest_id', $guests)->where('payment_status', 'paid')
            ->where('paid_amount', '>', 0)->where(fn ($q) => $q->whereNotNull('marketing_paid_at')->orWhereNotNull('builder_paid_at'))
            ->get(['id', 'brand_id', 'guest_id', 'marketing', 'marketing_paid_at', 'builder_paid_at']) as $past) {
            if ($past->marketing['excluded'] ?? false) {
                continue;
            }
            $key = $past->brand_id.':'.$past->guest_id;
            $point = [($past->marketing_paid_at ?? $past->builder_paid_at)->timestamp, $past->id];
            if (! isset($paidHistory[$key]) || $point < $paidHistory[$key]) {
                $paidHistory[$key] = $point;
            }
        }
        $summary = $this->blank();
        $groups = $records = $options = [];
        $health = ['attributed' => 0, 'paid_campaign' => 0, 'missing_campaign' => 0, 'unattributed_paid' => 0, 'excluded' => 0, 'unverified' => 0];
        $rates = null;
        $convert = function ($amount, $code) use (&$rates, $currency) {
            if ($amount === null || ! $code) {
                return null;
            }
            if ($code === $currency) {
                return (float) $amount;
            }
            $rates ??= app(EuroReferenceRates::class)->latest() ?? [];
            if (! isset($rates['rates'][$code],$rates['rates'][$currency])) {
                return null;
            }

            return (float) $amount / $rates['rates'][$code] * $rates['rates'][$currency];
        };
        $excluded = $excludedCosts = $rules = $imports = [];
        $health += ['missing_net' => 0, 'missing_costs' => 0, 'estimated_orders' => 0, 'unknown_source' => 0];
        foreach (DB::table('crm_marketing_profiles')->where('organization_id', $org)->whereIn('brand_id', $brands)->get(['brand_id', 'settings']) as $p) {
            $settings = json_decode($p->settings, true);
            $rules[$p->brand_id] = OrderCosts::index($settings['cost_rules'] ?? []);
            array_push($imports, ...ReportingHealth::reports($p->brand_id, $settings));
            $excluded[$p->brand_id] = $settings['exclude_emails'] ?? [];
            $excludedCosts[$p->brand_id] = array_fill_keys($settings['exclude_google_costs'] ?? [], true);
        }
        // Keep the original account ledger for reconciliation and later corrections.
        $spend = DB::table('crm_marketing_spend')->where('organization_id', $org)->whereIn('brand_id', $brands)
            ->whereBetween('day', [$from->toDateString(), $until->toDateString()])->get()
            ->reject(fn ($row) => $row->channel === 'google_ads'
                && isset($excludedCosts[$row->brand_id][$row->account.'/'.$row->campaign_id]));
        $names = [];
        $accounts = [];
        foreach ($spend as $s) {
            $index = $s->brand_id.'|'.$s->channel.'|'.$s->campaign_id;
            $accounts[$index][$s->account] = true;
            $names[$index] = count($accounts[$index]) === 1 ? $s->campaign : null;
        }
        $matches = static function ($dims) use ($filters) {
            foreach (self::GROUPS as $field) {
                if (isset($filters[$field]) && ($dims[$field] ?? '—') !== $filters[$field]) {
                    return false;
                }
            }

            return true;
        };
        $list = $dateQuery->select(['id', 'organization_id', 'brand_id', 'guest_id', 'status', 'payment_status', 'paid_amount', 'currency', 'fulfillment_stage',
            'deal_product', 'builder_paid_at', 'marketing_paid_at', 'created_at', 'marketing', 'external_source']);
        foreach ($list->lazyById(400)->chunk(400) as $chunk) {
            $chats = self::chats($org, $chunk->pluck('id')->all());
            $emails = DB::table('guests')->where('organization_id', $org)->whereIn('id', $chunk->pluck('guest_id')->filter()->all())->pluck('email', 'id');
            foreach ($chunk as $lead) {
                $m = Journey::describe($lead, $chats[$lead->id] ?? null);
                if (($m['excluded'] ?? false) || Journey::excluded($emails[$lead->guest_id] ?? '', $excluded[$lead->brand_id] ?? [])) {
                    $health['excluded']++;

                    continue;
                }
                $t = $m[$filters['touch'] ?? 'last'] ?? [];
                $events = $m['events'] ?? [];
                $channel = $t['channel'] ?? 'unknown';
                $cid = $t['campaign_id'] ?? null;
                $campaign = $cid ? ($names[$lead->brand_id.'|'.$channel.'|'.$cid] ?? $t['utm_campaign'] ?? null) : null;
                $dims = ['channel' => $channel, 'country' => $t['country'] ?? null, 'website' => $t['website'] ?? null,
                    'campaign' => $cid ?? $t['utm_campaign'] ?? null, 'ad_group_id' => $t['ad_group_id'] ?? null,
                    'keyword' => $t['keyword'] ?? null, 'product' => $lead->deal_product ?: ($m['product'] ?? null),
                    'status' => $lead->status, 'order' => isset($cancelled[$lead->id]) ? 'cancelled' : $lead->fulfillment_stage,
                    'payment' => $lead->payment_status, 'quality' => $m['quality']];
                foreach ($dims as $k => $v) {
                    $options[$k][$v ?? '—'] = true;
                }
                if (! $matches($dims)) {
                    continue;
                }
                $convertedAt = $lead->marketing_paid_at ?? $lead->builder_paid_at;
                $paid = $lead->payment_status === 'paid' && $lead->paid_amount > 0 && $convertedAt;
                if (! $paid && $lead->payment_status === 'paid') {
                    $health['unverified']++;
                }
                $refund = $lead->payment_status === 'refunded';
                $isNew = ($paidHistory[$lead->brand_id.':'.$lead->guest_id][1] ?? null) === $lead->id;
                $net = $paid ? $convert($m['net_amount'] ?? null, $lead->currency) : null;
                $costs = $m['costs'] ?? [];
                $actual = OrderCosts::total($costs);
                $profit = $net !== null && $actual !== null ? $net - $convert($actual, $lead->currency) : null;
                $estimate = null;
                if ($paid) {
                    $health['missing_net'] += (int) ! isset($m['net_amount']);
                    $health['missing_costs'] += (int) ($actual === null);
                    if ($net !== null && ! $costs && ! isset($cancelled[$lead->id])) {
                        $amount = OrderCosts::estimate($rules[$lead->brand_id] ?? [], $dims['product'], $lead->currency,
                            $convertedAt->copy()->setTimezone($from->timezone)->toDateString(), $lead->paid_amount);
                        if ($amount !== null) {
                            $estimate = $net - $convert($amount, $lead->currency);
                            $health['estimated_orders']++;
                        }
                    }
                }
                $genuine = ! isset($events['checkout_started']) || $paid || $refund || isset($events['quote_saved']) || isset($events['quote_requested']);
                if ($genuine && $channel !== 'unknown') {
                    $health['attributed']++;
                } elseif ($genuine) {
                    $health['unknown_source']++;
                }
                if (! empty($m['paid_delivery'])) {
                    $health['duplicates'] = ($health['duplicates'] ?? 0) + ($m['repeat_deliveries'] ?? 0);
                }
                if ($paid && $cid) {
                    $health['paid_campaign']++;
                }
                if (! $cid && str_ends_with($channel, '_ads')) {
                    $health['missing_campaign']++;
                }
                if ($paid && $channel === 'unknown') {
                    $health['unattributed_paid']++;
                }
                $count = ['entries' => isset($events['builder_entered']), 'quotes' => isset($events['quote_saved']), 'leads' => $genuine,
                    'qualified' => isset($events['qualified_lead']), 'proposals' => isset($events['proposal_sent']), 'paid' => $paid,
                    'new' => $paid && $lead->guest_id && $isNew, 'repeat' => $paid && $lead->guest_id && ! $isNew, 'refunds' => $refund];
                $key = (string) ($dims[$group] ?? '—');
                if ($group === 'campaign') {
                    $key = $channel.' · '.$key;
                }
                $groups[$key] ??= $this->blank();
                if ($group === 'campaign' && $campaign) {
                    $groups[$key]['name'] = $campaign;
                }
                foreach ([&$summary, &$groups[$key]] as &$r) {
                    foreach ($count as $k => $value) {
                        $r[$k] += (int) $value;
                    }
                    if (! $cid || count($accounts[$lead->brand_id.'|'.$channel.'|'.$cid] ?? []) !== 1) {
                        $r['unmatched'] = true;
                    }
                    if ($paid) {
                        $r['revenue'] += $net ?? 0;
                        $r['profit'] += $profit ?? 0;
                        $r['estimated_profit'] += $profit ?? $estimate ?? 0;
                        $r['estimated_orders'] += (int) ($estimate !== null);
                        if ($profit === null && $estimate === null) {
                            $r['incomplete_estimate'] = true;
                        }
                        if ($net === null) {
                            $r['incomplete_revenue'] = true;
                        }
                        if ($profit === null) {
                            $r['incomplete_profit'] = true;
                        }
                    }
                }
                unset($r);
                $records[] = ['id' => $lead->id, 'channel' => $channel, 'campaign' => $campaign ?? $cid, 'status' => $lead->status,
                    'product' => $dims['product'], 'paid' => $paid, 'revenue' => $net === null ? null : round($net, 2),
                    'estimated_profit' => $estimate === null ? null : round($estimate, 2),
                    'profit' => $profit === null ? null : round($profit, 2), 'at' => ($basis === 'payment' ? $convertedAt : $lead->created_at)?->toIso8601String()];
            }
        }
        // Daily campaign spend cannot be divided among keywords, products, staff or lead statuses.
        $spendFits = ! array_intersect_key($filters, array_flip(array_diff(self::GROUPS, ['campaign', 'channel'])));
        foreach ($spend as $s) {
            $options['channel'][$s->channel] = $options['campaign'][$s->campaign_id] = true;
            if (! $spendFits || ! $matches(['channel' => $s->channel, 'campaign' => $s->campaign_id])) {
                continue;
            }
            $key = $group === 'campaign' ? $s->channel.' · '.$s->campaign_id : $s->channel;
            $cost = $convert($s->cost, $s->currency);
            $this->addCost($summary, $s, $cost);
            if (in_array($group, ['channel', 'campaign'])) {
                $groups[$key] ??= $this->blank();
                if ($group === 'campaign') {
                    $groups[$key]['name'] = $s->campaign;
                }
                $this->addCost($groups[$key], $s, $cost);
            }
        }
        $finish = function ($r) use ($basis) {
            if (! $r['has_spend'] || $r['missing_rate']) {
                $r['spend'] = null;
            }
            if (! $r['has_spend']) {
                $r['clicks'] = $r['impressions'] = null;
            }
            if (! $r['paid'] || $r['incomplete_revenue']) {
                $r['revenue'] = null;
            }
            if (! $r['paid'] || $r['incomplete_profit']) {
                $r['profit'] = null;
            }
            if (! $r['estimated_orders'] || $r['incomplete_estimate']) {
                $r['estimated_profit'] = null;
            }
            $ratio = fn ($a, $b) => $a !== null && $b > 0 ? round($a / $b, 2) : null;
            $r += ['cpc' => $ratio($r['spend'], $r['clicks']), 'cpl' => $ratio($r['spend'], $r['leads']),
                'cpql' => $ratio($r['spend'], $r['qualified']), 'cac' => $ratio($r['spend'], $r['new']),
                'rate' => $ratio(100 * $r['paid'], $r['leads']), 'roas' => $ratio($r['revenue'], $r['spend']),
                'estimated_after_ads' => $r['estimated_profit'] !== null && $r['spend'] !== null ? $r['estimated_profit'] - $r['spend'] : null,
                'after_ads' => $r['profit'] !== null && $r['spend'] !== null ? $r['profit'] - $r['spend'] : null];
            if ($r['unmatched'] ?? false) {
                $r['estimated_after_ads'] = $r['after_ads'] = $r['roas'] = $r['cpl'] = $r['cpql'] = $r['cac'] = null;
            }
            if ($basis === 'payment') {
                $r['leads'] = $r['qualified'] = $r['proposals'] = $r['entries'] = $r['quotes'] =
                    $r['rate'] = $r['cpl'] = $r['cpql'] = $r['cac'] = null;
            }
            foreach ($r as $k => $v) {
                if (is_float($v)) {
                    $r[$k] = round($v, 2);
                }
            }

            return $r;
        };
        $health['coverage'] = $summary['leads'] ? round(100 * $health['attributed'] / $summary['leads'], 1) : null;
        $health['paid_coverage'] = $summary['paid'] ? round(100 * $health['paid_campaign'] / $summary['paid'], 1) : null;
        $health['upload_failures'] = DB::table('crm_conversion_outbox')->where('organization_id', $org)->whereIn('brand_id', $brands)->where('state', 'failed')->count();
        $health['sync_failures'] = $imports ? count(array_filter($imports, fn ($item) => in_array($item['state'], ['stale', 'failed', 'disconnected'], true))) : null;
        $health['duplicates'] ??= null;
        if ($basis === 'payment') {
            $health['coverage'] = null;
        }
        $health['spend_days'] = $spendFits ? $spend->unique('day')->count() : null;
        uasort($groups, fn ($a, $b) => [$b['leads'], $b['paid'], $b['spend']] <=> [$a['leads'], $a['paid'], $a['spend']]);
        usort($records, fn ($a, $b) => strcmp($b['at'] ?? '', $a['at'] ?? ''));

        return ['currency' => $currency, 'rates' => $rates, 'summary' => $finish($summary), 'health' => $health, 'imports' => $imports,
            'groups' => array_map(fn ($key, $r) => ['key' => (string) $key] + $finish($r), array_keys($groups), $groups),
            'options' => array_map(fn ($o) => array_map('strval', array_keys($o)), $options), 'total' => count($records),
            'records' => array_slice($records, 50 * (($filters['page'] ?? 1) - 1), 50)];
    }

    private function blank(): array
    {
        return array_fill_keys(self::COUNTS, 0) + ['revenue' => 0, 'profit' => 0, 'spend' => 0, 'clicks' => 0, 'impressions' => 0,
            'estimated_profit' => 0, 'estimated_orders' => 0, 'incomplete_estimate' => false,
            'has_spend' => false, 'missing_rate' => false, 'incomplete_profit' => false, 'incomplete_revenue' => false];
    }

    private function addCost(array &$r, object $s, ?float $cost): void
    {
        $r['has_spend'] = true;
        if ($cost === null) {
            $r['missing_rate'] = true;
        }
        $r['spend'] += $cost ?? 0;
        $r['clicks'] += $s->clicks;
        $r['impressions'] += $s->impressions;
    }
}
