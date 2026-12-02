<?php

namespace App\Http\Controllers\Api\V1\Admin\Crm;

use App\Http\Controllers\Controller;
use App\Models\Brand;
use App\Services\Crm\EmailLessons;
use App\Services\Crm\SalesBrand;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * What the email writer was taught (EmailLessons): everyone reads the list, a manager adds, rewords, switches
 * off and removes (AccessMap `admin/crm/email-lessons`). The brand is the one whose settings are open.
 */
final class EmailLessonController extends Controller
{
    public function index(Request $request, SalesBrand $scope, EmailLessons $lessons): JsonResponse
    {
        return $this->list($lessons, $this->brand($request, $scope));
    }

    public function store(Request $request, SalesBrand $scope, EmailLessons $lessons): JsonResponse
    {
        $brand = $this->brand($request, $scope);
        $lessons->add($brand, $request->user(), $request->validate(['text' => 'required|string|max:'.EmailLessons::LENGTH])['text']);

        return $this->list($lessons, $brand);
    }

    public function update(Request $request, int $id, SalesBrand $scope, EmailLessons $lessons): JsonResponse
    {
        $brand = $this->brand($request, $scope);
        $lessons->update($brand, $id, $request->validate([
            'text' => 'sometimes|required|string|max:'.EmailLessons::LENGTH, 'is_active' => 'sometimes|required|boolean',
        ]));

        return $this->list($lessons, $brand);
    }

    public function destroy(Request $request, int $id, SalesBrand $scope, EmailLessons $lessons): JsonResponse
    {
        $brand = $this->brand($request, $scope);
        $lessons->remove($brand, $id);

        return $this->list($lessons, $brand);
    }

    private function list(EmailLessons $lessons, Brand $brand): JsonResponse
    {
        return response()->json($lessons->list($brand))->header('Cache-Control', 'private, no-store');
    }

    private function brand(Request $request, SalesBrand $scope): Brand
    {
        $requested = $request->query('for_brand');
        abort_if($requested !== null && ! filter_var($requested, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]), 422);

        return $scope->forSettings($request->user(), $requested === null ? null : (int) $requested);
    }
}
