<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Controllers\Controller;
use App\Models\Inquiry;
use App\Services\Crm\CrmBrands;
use App\Services\Integrations\CrmInvoice;
use App\Services\Integrations\FdsBuilderKnowledge;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class CrmInvoiceController extends Controller
{
    public function show(Request $request, Inquiry $inquiry, CrmInvoice $invoices): JsonResponse
    {
        $this->authorizeRecord($request, $inquiry);
        if ($request->has('history_page')) {
            $data = $request->validate(['history_page' => ['required', 'integer', 'min:1', 'max:100000']]);
            return response()->json($invoices->history($inquiry, (int) $data['history_page']))->header('Cache-Control', 'private, no-store');
        }
        if (!$inquiry->qbo_checked_at || $inquiry->qbo_checked_at->lt(now()->subMinutes(5))) {
            $invoices->sync($inquiry);
            $inquiry->refresh();
        }
        return $this->result($inquiry);
    }

    public function update(Request $request, Inquiry $inquiry, CrmInvoice $invoices): JsonResponse
    {
        $this->authorizeRecord($request, $inquiry);
        $data = $request->validate(['number' => ['present', 'nullable', 'string', 'max:21', 'regex:/^[\pL\pN][\pL\pN ._\/#-]{0,20}\z/u']]);
        $inquiry->forceFill(['qbo_invoice_number' => $data['number'] ?? ''])->save();
        $invoices->sync($inquiry->refresh());
        return $this->result($inquiry->refresh());
    }

    private function authorizeRecord(Request $request, Inquiry $inquiry): void
    {
        $brand = FdsBuilderKnowledge::BRAND;
        $selected = app()->bound('current_brand_id') ? app('current_brand_id') : null;
        abort_unless((int) $request->user()->organization_id === FdsBuilderKnowledge::ORGANIZATION
            && (int) $inquiry->organization_id === FdsBuilderKnowledge::ORGANIZATION && (int) $inquiry->brand_id === $brand
            && ($selected === null || (int) $selected === $brand)
            && in_array($brand, array_column(CrmBrands::for($request->user())['brands'], 'id'), true), 404);
    }

    private function result(Inquiry $lead): JsonResponse
    {
        return response()->json(['number' => CrmInvoice::number($lead), 'state' => $lead->qbo_sync_state,
            'invoice' => $lead->qbo_invoice])->header('Cache-Control', 'private, no-store');
    }
}
