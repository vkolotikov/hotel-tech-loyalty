<?php

namespace App\Services\Billing;

use App\Services\Crm\EuroReferenceRates;
use Illuminate\Http\Request;

/**
 * Optional display amounts for the plan pickers. One snapshot per response. Billing's
 * amounts, interval availability, plan IDs and currency remain authoritative.
 */
final class PlanDisplayPrices
{
    private const CURRENCIES = ['GBP', 'EUR', 'USD'];

    /** @param array<string, string> $rates */
    private function __construct(private readonly array $rates)
    {
    }

    public static function forRequest(Request $request): self
    {
        if (!$request->boolean('display_prices')) {
            return new self([]);
        }

        try {
            $snapshot = app(EuroReferenceRates::class)->latest();
        } catch (\Throwable $e) {
            // A cache/feed outage must never hide plans or fail an already-completed plan change.
            report($e);
            $snapshot = null;
        }

        return new self($snapshot['rates'] ?? []);
    }

    /** @param array<string, mixed> $row
     *  @return array<string, mixed>
     */
    public function withEstimates(array $row): array
    {
        $base = strtoupper($row['currency'] ?? '');
        if (!in_array($base, self::CURRENCIES, true) || !isset($this->rates[$base])) {
            return $row;
        }

        $monthly = $row['monthly_amount'] ?? $row['monthlyAmount'] ?? null;
        $yearly = $row['yearly_amount'] ?? $row['yearlyAmount'] ?? null;
        if ($monthly === null && $yearly === null) {
            return $row;
        }

        foreach (self::CURRENCIES as $currency) {
            if ($base === $currency || !isset($this->rates[$currency])) {
                continue;
            }

            // All three prices are in hundredths. Convert the full bill once, including for a year.
            $factor = (float) $this->rates[$currency] / (float) $this->rates[$base];
            $convert = static fn ($amount) => is_numeric($amount) ? (int) round($amount * $factor) : null;
            $estimate = [
                'monthly_amount' => $convert($monthly),
                'yearly_amount' => $convert($yearly),
            ];
            if (isset($row['extra_monthly_amount'], $monthly)) {
                // Add/change cards show the difference between the two displayed totals.
                $estimate['extra_monthly_amount'] = $estimate['monthly_amount'] - $convert($monthly - $row['extra_monthly_amount']);
            }
            $row['estimates'][$currency] = $estimate;
        }

        return $row;
    }
}
