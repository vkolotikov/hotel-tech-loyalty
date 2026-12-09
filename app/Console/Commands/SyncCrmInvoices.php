<?php

namespace App\Console\Commands;

use App\Models\Inquiry;
use App\Services\Integrations\CrmInvoice;
use App\Services\Integrations\FdsBuilderKnowledge;
use Illuminate\Console\Command;

final class SyncCrmInvoices extends Command
{
    protected $signature = 'crm:sync-quickbooks-invoices';
    protected $description = 'Refresh linked FDS Cards invoices through the Contacts QuickBooks connection';

    public function handle(CrmInvoice $invoices): int
    {
        $records = Inquiry::withoutGlobalScopes()->where('organization_id', FdsBuilderKnowledge::ORGANIZATION)
            ->where('brand_id', FdsBuilderKnowledge::BRAND)
            ->where(fn ($q) => $q->whereNotNull('qbo_invoice_number')->orWhereNotNull('custom_data')->orWhereNotNull('deal_custom_data')->orWhereNotNull('qbo_sync_state'))
            ->where(fn ($q) => $q->whereNull('qbo_checked_at')->orWhere('qbo_checked_at', '<', now()->subMinutes(15)))
            ->orderByRaw('CASE WHEN qbo_checked_at IS NULL THEN 0 ELSE 1 END')->orderBy('qbo_checked_at')->orderBy('id')->cursor();
        $count = 0;
        foreach ($records as $record) {
            if (!CrmInvoice::number($record) && !$record->qbo_sync_state) continue;
            $invoices->sync($record);
            if (++$count >= 25) break;
        }
        $this->info("Checked {$count} invoice links.");
        return self::SUCCESS;
    }
}
