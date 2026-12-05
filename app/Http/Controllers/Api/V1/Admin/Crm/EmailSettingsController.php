<?php

namespace App\Http\Controllers\Api\V1\Admin\Crm;

use App\Http\Controllers\Controller;
use App\Models\Brand;
use App\Services\Crm\EmailSettings;
use App\Services\Crm\SalesBrand;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/**
 * A brand's email-assistant settings (EmailSettings): everyone who drafts reads them, a manager changes them
 * (AccessMap `admin/crm/email-settings`). The brand is the one whose settings are open, as for the lessons.
 * A change names only the settings it changes; a key that is no setting is refused, never ignored.
 */
final class EmailSettingsController extends Controller
{
    public function __invoke(Request $request, SalesBrand $scope, EmailSettings $settings): JsonResponse
    {
        $brand = $this->brand($request, $scope);
        $org = $request->attributes->get('workspace_org');
        if ($request->isMethod('PUT')) {
            $unknown = array_diff(array_keys($request->post()), array_keys(EmailSettings::DEFAULTS));
            if ($unknown) {
                throw ValidationException::withMessages(array_fill_keys(array_map('strval', $unknown), ['This is not an email setting.']));
            }
            $answer = $settings->save($brand, $org, $request->validate(EmailSettings::rules()));
        }

        return response()->json($answer ?? $settings->show($brand, $org))->header('Cache-Control', 'private, no-store');
    }

    private function brand(Request $request, SalesBrand $scope): Brand
    {
        $requested = $request->query('for_brand');
        abort_if($requested !== null && ! filter_var($requested, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]), 422);

        return $scope->forSettings($request->user(), $requested === null ? null : (int) $requested);
    }
}
