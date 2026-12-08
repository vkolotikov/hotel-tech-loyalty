<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Controllers\Controller;
use App\Models\CrmSetting;
use App\Services\Crm\DealSteps;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class CrmSettingsController extends Controller
{
    public function index(): JsonResponse
    {
        $settings = CrmSetting::all()->pluck('value', 'key');
        $settings->put('deal_steps', $settings->get('deal_steps') ?? DealSteps::defaults());
        return response()->json($settings);
    }

    public function updateDealSteps(Request $request): JsonResponse
    {
        $data = $request->validate([
            'steps' => 'required|array|list|min:1|max:40',
            'steps.*' => 'required|array:key,label',
            'steps.*.key' => 'required|string|max:32|distinct:strict',
            'steps.*.label' => 'present|nullable|string|max:120',
            'previous' => 'required|array|list|max:40',
        ]);
        return response()->json(DealSteps::save($data['steps'], $data['previous']));
    }

    public function update(Request $request, string $key): JsonResponse
    {
        abort_if($key === 'deal_steps', 404);
        $request->validate(['value' => 'required']);

        $setting = CrmSetting::updateOrCreate(
            ['key' => $key],
            ['value' => $request->input('value')]
        );

        return response()->json($setting);
    }
}
