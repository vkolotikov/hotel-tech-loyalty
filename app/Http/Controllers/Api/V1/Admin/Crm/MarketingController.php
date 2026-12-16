<?php

namespace App\Http\Controllers\Api\V1\Admin\Crm;

use App\Http\Controllers\Controller;
use App\Models\Brand;
use App\Models\Inquiry;
use App\Services\Appointments\VenueClock;
use App\Services\Crm\Marketing\Connect;
use App\Services\Crm\Marketing\Performance;
use App\Services\Crm\Marketing\Platforms;
use App\Services\Crm\Marketing\Profile;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

final class MarketingController extends Controller
{
    private function brands(Request $request): array
    {
        $org = $request->attributes->get('workspace_org')->id;
        $query = Brand::query()->where('organization_id', $org);
        $assigned = $request->user()->brands()->pluck('brands.id')->all();
        if ($assigned && ! $request->user()->isPlatformAdmin()) {
            $query->whereIn('id', $assigned);
        }
        if (app()->bound('current_brand_id') && ($id = app('current_brand_id'))) {
            $query->whereKey($id);
        }
        $requested = $request->query('brand_id');
        if ($requested !== null && $requested !== 'all') {
            abort_unless(is_string($requested) && ctype_digit($requested), 422);
            $query->whereKey((int) $requested);
        }

        return $query->pluck('id')->all();
    }

    private function scope(Request $request): array
    {
        $brands = $this->brands($request);
        abort_unless(count($brands) === 1, 422, 'Select one brand.');

        return ['organization_id' => $request->attributes->get('workspace_org')->id, 'brand_id' => $brands[0]];
    }

    private function range(Request $request): array
    {
        $d = $request->validate(['from' => 'required|date_format:Y-m-d', 'to' => 'required|date_format:Y-m-d|after_or_equal:from']);
        $zone = VenueClock::zone($request->attributes->get('workspace_org')->id);
        $from = CarbonImmutable::parse($d['from'], $zone)->startOfDay();
        $end = CarbonImmutable::parse($d['to'], $zone)->endOfDay();
        abort_if($from->diffInDays($end) > 366, 422);

        return [$from, $end];
    }

    public function performance(Request $request, Performance $service)
    {
        [$from,$end] = $this->range($request);
        $filters = $request->validate([
            'group' => ['sometimes', Rule::in(Performance::GROUPS)], 'touch' => 'sometimes|in:first,last',
            'basis' => 'sometimes|in:acquisition,payment', 'currency' => 'sometimes|in:EUR,GBP,USD',
            'page' => 'sometimes|integer|min:1|max:100000',
        ] + array_fill_keys(Performance::GROUPS, 'sometimes|string|max:255'));
        $brands = $this->brands($request);
        $org = $request->attributes->get('workspace_org')->id;
        if (count($brands) === 1 && ! isset($filters['currency'])) {
            $filters['currency'] = Profile::read(['organization_id' => $org, 'brand_id' => $brands[0]])['currency'] ?? 'EUR';
        }

        return response()->json($service->report($org, $brands, $from, $end, $filters));
    }

    public function settings(Request $request)
    {
        if (count($this->brands($request)) !== 1 && $request->isMethod('get')) {
            return response()->json(['select_brand' => true]);
        }
        $scope = $this->scope($request);
        if ($request->isMethod('put')) {
            Profile::save($scope, $request->all());
        }
        $profile = Profile::read($scope);
        $profile['sites'] = array_values($profile['sites']);
        $profile['google_ready'] = Connect::ready('google');
        $profile['meta_ready'] = Connect::ready('meta');
        $profile['send_enabled'] = (bool) config('crm_marketing.uploads');

        return response()->json($profile);
    }

    public function connect(Request $request)
    {
        $scope = $this->scope($request);
        $user = (int) $request->user()->getAuthIdentifier();
        $input = $request->validate(['provider' => 'required_without:state|in:google,meta',
            'state' => 'required_without:provider|regex:/^[0-9a-f]{64}$/D', 'code' => 'required_with:state|string|max:4096']);
        try {
            if (isset($input['state'])) {
                Connect::complete($scope, $user, $input['state'], $input['code']);

                return response()->json(['connected' => true]);
            }

            return response()->json(['url' => Connect::begin($scope, $user, $input['provider'])]);
        } catch (\Throwable) {
            return response()->json(['error' => 'connection_failed'], 422);
        }
    }

    public function sync(Request $request)
    {
        $scope = $this->scope($request);
        $provider = $request->validate(['provider' => 'required|in:google_ads,meta,analytics,gtm,import'])['provider'];
        if ($provider === 'import') {
            return response()->json(['imported' => Profile::spend($scope, $request->validate(['rows' => 'required|array|max:2000'])['rows'])]);
        }
        [$from,$end] = $this->range($request);
        try {
            return response()->json(Platforms::check($scope, $provider, $from->toDateString(), $end->toDateString()));
        } catch (\Throwable) {
            return response()->json(['error' => 'connection_failed'], 422);
        }
    }

    public function lead(Request $request, int $id)
    {
        $brands = $this->brands($request);

        return DB::transaction(function () use ($request, $brands, $id) {
            $query = Inquiry::query()->where('organization_id', $request->attributes->get('workspace_org')->id)->whereIn('brand_id', $brands);
            $lead = ($request->isMethod('put') ? $query->lockForUpdate() : $query)->findOrFail($id);
            if ($request->isMethod('put')) {
                $values = $request->validate(['net_amount' => 'required|numeric|min:0', 'currency' => 'required|in:GBP,EUR,USD',
                    'costs' => 'required|array:production,packaging,shipping,processing'] +
                    array_fill_keys(['costs.production', 'costs.packaging', 'costs.shipping', 'costs.processing'], 'required|numeric|min:0|max:999999999'));
                abort_unless($lead->payment_status === 'paid' && $lead->currency === $values['currency'] && $values['net_amount'] <= $lead->paid_amount, 422);
                $lead->marketing = array_replace($lead->marketing ?? [], ['net_amount' => (float) $values['net_amount'], 'costs' => array_map('floatval', $values['costs'])]);
                $lead->save();
            }
            $data = Performance::details($lead);
            if (isset($data['net_amount'],$data['costs']) && $lead->payment_status === 'paid') {
                $data['profit'] = round($data['net_amount'] - array_sum($data['costs']), 2);
            }

            return response()->json($data + ['currency' => $lead->currency, 'paid' => $lead->payment_status === 'paid']);
        });
    }
}
