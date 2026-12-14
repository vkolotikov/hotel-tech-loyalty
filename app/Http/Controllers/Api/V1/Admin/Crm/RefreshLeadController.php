<?php

namespace App\Http\Controllers\Api\V1\Admin\Crm;

use App\Http\Controllers\Controller;
use App\Models\Inquiry;
use App\Services\Crm\CrmBrands;
use App\Services\Crm\LeadCorrespondenceSync;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class RefreshLeadController extends Controller
{
    public function __invoke(Request $request, Inquiry $inquiry, LeadCorrespondenceSync $sync): JsonResponse
    {
        $selected = app()->bound('current_brand_id') ? app('current_brand_id') : null;
        abort_unless((int) $inquiry->organization_id === (int) app('current_organization_id')
            && ($selected === null || (int) $selected === (int) $inquiry->brand_id)
            && in_array((int) $inquiry->brand_id, array_column(CrmBrands::for($request->user())['brands'], 'id'), true), 404);

        return response()->json(['status' => $sync->refresh($inquiry, $request->user())])
            ->header('Cache-Control', 'private, no-store');
    }
}
