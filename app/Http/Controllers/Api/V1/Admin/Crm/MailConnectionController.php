<?php

namespace App\Http\Controllers\Api\V1\Admin\Crm;

use App\Http\Controllers\Controller;
use App\Models\Brand;
use App\Services\Crm\CrmAccess;
use App\Services\Crm\MailConnections;
use App\Services\Crm\SalesBrand;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The mailbox a brand's customer email is read from (MailConnections): everyone sees whether one is connected,
 * a manager connects one, switches it off or disconnects it (AccessMap `admin/crm/mail-connection`). The brand
 * is the one whose settings are open. An organisation that may not use the mail service is told only that.
 */
final class MailConnectionController extends Controller
{
    public function show(Request $request, SalesBrand $scope, MailConnections $connections): JsonResponse
    {
        return $this->answer($request, $connections, $this->brand($request, $scope));
    }

    public function update(Request $request, SalesBrand $scope, MailConnections $connections): JsonResponse
    {
        $brand = $this->brand($request, $scope);
        if ($request->validate(['remove' => 'sometimes|boolean'])['remove'] ?? false) {
            $connections->remove($brand, $request->user());
        } else {
            // `mailbox` may be null on purpose: the mail service's own default mailbox (the column allows it).
            $data = $request->validate(['mailbox' => 'present|nullable|string|max:320|email:rfc', 'is_active' => 'required|boolean']);
            $connections->save($brand, $request->user(), $data['mailbox'], (bool) $data['is_active']);
        }

        return $this->answer($request, $connections, $brand);
    }

    private function answer(Request $request, MailConnections $connections, Brand $brand): JsonResponse
    {
        // The service's other mailboxes are a manager's to see: only a manager chooses among them.
        return response()->json($connections->describe($brand, CrmAccess::isManager($request->user())))->header('Cache-Control', 'private, no-store');
    }

    private function brand(Request $request, SalesBrand $scope): Brand
    {
        $requested = $request->query('for_brand');
        abort_if($requested !== null && ! filter_var($requested, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]), 422);

        return $scope->forSettings($request->user(), $requested === null ? null : (int) $requested);
    }
}
