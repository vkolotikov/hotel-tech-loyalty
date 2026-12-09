<?php

namespace App\Services\Integrations;

use App\Models\Guest;
use App\Models\Inquiry;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;

final class CrmInvoice
{
    /** A dedicated field takes precedence over existing invoice-number custom fields. */
    public static function number(Inquiry $lead): ?string
    {
        if ($lead->qbo_invoice_number !== null) return $lead->qbo_invoice_number !== '' ? $lead->qbo_invoice_number : null;
        $numbers = [];
        foreach ([$lead->deal_custom_data ?? [], $lead->custom_data ?? []] as $fields) {
            foreach ($fields as $key => $value) {
                if (!in_array(strtolower(preg_replace('/[^a-z0-9]/i', '', $key)), ['invoicenumber','invoiceno','quickbooksinvoicenumber','qboinvoicenumber'], true)) continue;
                if (is_scalar($value) && self::valid(trim((string) $value))) $numbers[] = trim((string) $value);
            }
        }
        return count(array_unique($numbers)) === 1 ? $numbers[0] : null;
    }

    public static function valid(string $number): bool
    {
        return preg_match('/^[\pL\pN][\pL\pN ._\/#-]{0,20}\z/u', $number) === 1;
    }

    public function sync(Inquiry $lead): void
    {
        if ((int) $lead->organization_id !== FdsBuilderKnowledge::ORGANIZATION || (int) $lead->brand_id !== FdsBuilderKnowledge::BRAND) return;
        $number = self::number($lead);
        if (!$number && !$lead->qbo_sync_state) return;
        $guest = Guest::withoutGlobalScopes()->where('organization_id', $lead->organization_id)->find($lead->guest_id);
        $email = strtolower(trim((string) $guest?->email));
        $state = $number ? 'review_contact' : null;
        $invoice = null;
        if ($number && $guest && filter_var($email, FILTER_VALIDATE_EMAIL)) {
            $response = $this->lookup($guest->id, $email, $number);
            $state = $response['state'];
            $invoice = $response['invoice'] ?? null;
        }
        DB::transaction(function () use ($lead, $guest, $email, $number, $state, $invoice) {
            $current = Inquiry::withoutGlobalScopes()->where('organization_id', FdsBuilderKnowledge::ORGANIZATION)
                ->where('brand_id', FdsBuilderKnowledge::BRAND)->lockForUpdate()->find($lead->id);
            if (!$current || self::number($current) !== $number || $current->guest_id !== $lead->guest_id ||
                (string) $current->qbo_checked_at?->format('U') !== (string) $lead->qbo_checked_at?->format('U')) return;
            if ($guest && strtolower(trim((string) Guest::withoutGlobalScopes()->where('organization_id', $current->organization_id)->whereKey($guest->id)->value('email'))) !== $email) return;
            if ($state === 'unavailable' && $current->qbo_invoice && ($current->qbo_invoice['number'] ?? null) === $number) {
                $invoice = $current->qbo_invoice;
            }
            if ($invoice && $current->qbo_invoice_id && $current->qbo_invoice_id !== $invoice['id']) {
                $invoice = null;
                $state = 'unmatched';
            }
            $payment = match ($invoice['status'] ?? null) {
                'settled', 'paid' => 'paid',
                'partial' => 'partial',
                'open' => $invoice['sent'] ? 'invoice_sent' : 'pending',
                'void' => 'void',
                default => null,
            };
            $patch = ['qbo_payment_status' => $payment, 'qbo_sync_state' => $state, 'qbo_checked_at' => now(), 'qbo_invoice' => $invoice, 'qbo_invoice_id' => $invoice['id'] ?? ($number ? $current->qbo_invoice_id : null)];
            try {
                DB::transaction(fn () => Inquiry::withoutTimestamps(fn () => $current->forceFill($patch)->saveQuietly()));
            } catch (QueryException $error) {
                if (!str_contains($error->getMessage(), 'inquiries_qbo_invoice_unique') && !str_contains($error->getMessage(), 'inquiries.qbo_invoice_id')) throw $error;
                Inquiry::withoutTimestamps(fn () => $current->forceFill(['qbo_invoice_id' => null, 'qbo_invoice' => null, 'qbo_payment_status' => null, 'qbo_sync_state' => 'assigned_elsewhere', 'qbo_checked_at' => now()])->saveQuietly());
            }
        });
    }

    /** The guest address is read server-side from the selected brand's inquiry. */
    public function history(Inquiry $lead, int $page): array
    {
        if ((int) $lead->organization_id !== FdsBuilderKnowledge::ORGANIZATION || (int) $lead->brand_id !== FdsBuilderKnowledge::BRAND) {
            return ['state' => 'unavailable'];
        }
        $email = strtolower(trim((string) Guest::withoutGlobalScopes()->where('organization_id', $lead->organization_id)
            ->whereKey($lead->guest_id)->value('email')));
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) return ['state' => 'no_email'];
        $response = $this->request((int) $lead->guest_id, ['email' => $email, 'discovery' => true, 'page' => $page]);
        $state = $response['state'] ?? null;
        if ($state !== 'matched') {
            return ['state' => in_array($state, ['none', 'ambiguous', 'review_contact', 'disconnected'], true) ? $state : 'unavailable'];
        }
        if (!is_array($response['invoices'] ?? null) || count($response['invoices']) > 10 || !is_int($response['count'] ?? null)
            || !is_bool($response['has_payments'] ?? null) || !is_string($response['checked'] ?? null)) return ['state' => 'unavailable'];
        $invoices = [];
        foreach ($response['invoices'] as $row) {
            $invoice = $this->invoiceRow($row);
            if (!$invoice) return ['state' => 'unavailable'];
            $invoices[] = [...$invoice, 'date' => $row['date'] ?? null];
        }
        $unapplied = [];
        foreach (($response['unapplied'] ?? []) as $currency => $amount) {
            if (preg_match('/^[A-Z]{3}\z/', (string) $currency) && is_numeric($amount) && $amount > 0) $unapplied[$currency] = (float) $amount;
        }
        return ['state' => 'matched', 'checked' => $response['checked'], 'count' => $response['count'], 'has_payments' => $response['has_payments'],
            'incomplete' => (bool) ($response['incomplete'] ?? false), 'invoices' => $invoices, 'unapplied' => (object) $unapplied];
    }

    private function request(int $guest, array $body): array
    {
        $token = (string) config('crm_mail.token');
        if (strlen($token) < 32) return [];
        try {
            $r = Http::withToken($token)->acceptJson()->connectTimeout(4)->timeout(24)->withoutRedirecting()
                ->post('https://contacts.hexa-tech.uk/api/integrations/crm-invoice/'.$guest, $body);
            return $r->successful() && is_array($r->json()) ? $r->json() : [];
        } catch (\Illuminate\Http\Client\ConnectionException) {
            return [];
        }
    }

    private function invoiceRow(mixed $row): ?array
    {
        if (!is_array($row) || !is_string($row['number'] ?? null)
            || !preg_match('/^\d{1,32}\z/', (string) ($row['id'] ?? '')) || !preg_match('/^[A-Z]{3}\z/', (string) ($row['currency'] ?? ''))
            || !in_array($row['status'] ?? null, ['paid','settled','partial','open','void'], true) || !is_bool($row['sent'] ?? null)) return null;
        foreach (['balance','total','applied','paid'] as $key) {
            if ($key === 'paid' && array_key_exists($key, $row) && $row[$key] === null) continue;
            if (!isset($row[$key]) || !is_numeric($row[$key]) || (float) $row[$key] < 0) return null;
        }
        return array_intersect_key($row, array_flip(['id','number','currency','status','balance','total','applied','paid','sent']));
    }

    private function lookup(int $guest, string $email, string $number): array
    {
        $response = $this->request($guest, compact('email', 'number'));
        $state = $response['state'] ?? null;
        if (in_array($state, ['unmatched', 'review_contact', 'disconnected'], true)) return ['state' => $state];
        $invoice = $this->invoiceRow($response['invoice'] ?? null);
        if ($state !== 'matched' || !$invoice || $invoice['number'] !== $number) return ['state' => 'unavailable'];
        return ['state' => 'matched', 'invoice' => [...$invoice, 'verified_at' => now()->toIso8601String()]];
    }
}
