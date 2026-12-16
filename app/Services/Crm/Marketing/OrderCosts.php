<?php

namespace App\Services\Crm\Marketing;

use Illuminate\Validation\ValidationException;

final class OrderCosts
{
    public static function index(array $rules): array
    {
        $index = [];
        foreach ($rules as $rule) {
            $key = mb_strtolower(trim($rule['product']));
            $versions = &$index[$rule['currency']][$key];
            if ($key === '' || isset($versions[$rule['from']])) {
                throw ValidationException::withMessages(['cost_rules' => ['Use one rule per product, currency and start date.']]);
            }
            $versions[$rule['from']] = $rule;
            krsort($versions, SORT_STRING);
            unset($versions);
        }

        return $index;
    }

    public static function total(array $costs): ?float
    {
        $total = 0.0;
        foreach (['production', 'packaging', 'shipping', 'processing'] as $name) {
            if (! is_numeric($costs[$name] ?? null) || $costs[$name] < 0) {
                return null;
            }
            $total += $costs[$name];
        }

        return $total;
    }

    public static function estimate(array $index, ?string $product, ?string $currency, string $day, float $gross): ?float
    {
        foreach ($index[$currency][mb_strtolower(trim($product ?? ''))] ?? [] as $from => $rule) {
            if ($from <= $day) {
                return self::total($rule) + round($gross * $rule['percent'] / 100, 2);
            }
        }

        return null;
    }
}
