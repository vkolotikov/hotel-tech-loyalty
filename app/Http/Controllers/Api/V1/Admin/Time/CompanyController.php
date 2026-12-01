<?php

namespace App\Http\Controllers\Api\V1\Admin\Time;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Services\Time\CompanyProfile;
use App\Services\Time\Knowledge;
use App\Services\Time\TimeAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The company profile from the planner (owner 2026-12-01, "fill all data once and then use between tools"): the
 * brand's one shared profile, read and changed through its own service (CompanyProfile over Crm\SalesProfile), without
 * the CRM's area — an organisation may have bought the Time Planner alone. A manager's, like the rest of what the
 * planner's AI is taught. `use` beside it is the planner's own choice of which fields its AI reads
 * (`planner_ai_company`, written through `PUT admin/time/settings/…` like every planner setting).
 */
class CompanyController extends Controller
{
    public function show(Request $request, CompanyProfile $company, Knowledge $knowledge): JsonResponse
    {
        TimeAccess::assertManager($request->user());

        return $this->answer($company->read($request->attributes->get('workspace_org')), $knowledge);
    }

    public function update(Request $request, CompanyProfile $company, Knowledge $knowledge): JsonResponse
    {
        TimeAccess::assertManager($request->user());
        $rules = ['revision' => 'required|integer|min:0', 'fields' => 'required|array:' . implode(',', CompanyProfile::FIELDS)];
        foreach (CompanyProfile::FIELDS as $key) {
            $rules["fields.$key"] = $key === 'website' ? 'nullable|string|max:2000' : 'nullable|string|max:3000';
        }
        $data = $request->validate($rules);
        $org = $request->attributes->get('workspace_org');
        $saved = $company->save($org, array_map(fn ($v) => (string) ($v ?? ''), $data['fields']), (int) $data['revision']);
        // What changes here changes what the organisation's other tools read: on record, by field name only.
        AuditLog::record('planner.company_profile', null, ['fields' => array_keys($data['fields']), 'brand_id' => $saved['brand']['id'] ?? null], [], $request->user(),
            'Company profile changed from the Time Planner: ' . implode(', ', array_keys($data['fields'])));

        return $this->answer($saved, $knowledge);
    }

    /** @param array<string, mixed> $profile */
    private function answer(array $profile, Knowledge $knowledge): JsonResponse
    {
        return response()->json($profile + ['use' => $knowledge->companyUse(), 'default_use' => CompanyProfile::DEFAULT_USE])
            ->header('Cache-Control', 'private, no-store');
    }
}
