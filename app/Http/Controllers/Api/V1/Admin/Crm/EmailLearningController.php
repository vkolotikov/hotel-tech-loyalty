<?php

namespace App\Http\Controllers\Api\V1\Admin\Crm;

use App\Http\Controllers\Controller;
use App\Services\Crm\EmailLearning;
use App\Services\Crm\EmailLessons;
use App\Services\Crm\SalesBrand;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Only a manager may start a scan, read the results or approve one suggestion for this brand. */
final class EmailLearningController extends Controller
{
    public function __invoke(Request $request, SalesBrand $scope, EmailLearning $learning): JsonResponse
    {
        $requested = $request->query('for_brand');
        abort_if($requested !== null && ! filter_var($requested, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]), 422);
        $user = $request->user();
        $brand = $scope->forSettings($user, $requested === null ? null : (int) $requested);
        if (! $request->isMethod('GET')) {
            abort_unless((string) $brand->id === (string) $request->validate(['review_brand' => 'required|integer'])['review_brand'], 409);
        }
        if ($request->isMethod('POST')) {
            $input = $request->validate(['language' => 'required|string|in:en,de,fr,es,ru']);
            $learning->start($request->attributes->get('workspace_org'), $brand, $user, $input['language']);
        }
        if ($request->isMethod('PUT')) {
            $learning->review($brand, $user, $request->validate([
                'run' => 'required|uuid', 'suggestion' => 'required|uuid', 'action' => 'required|string|in:approve,dismiss',
                'text' => 'sometimes|required|string|max:'.EmailLessons::LENGTH,
            ]));
        }

        return response()->json($learning->data($brand, $user), $request->isMethod('POST') ? 202 : 200)
            ->header('Cache-Control', 'private, no-store');
    }
}
