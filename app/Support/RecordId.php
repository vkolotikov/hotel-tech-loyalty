<?php

namespace App\Support;

/**
 * Whether a piece of an address can name a record: digits only, more than zero, and no larger than a bigint
 * column (and PHP's int) holds. Checked as text, never by casting: "7.5" casts to 7 and a twenty-digit number
 * overflows both PHP's integer argument and PostgreSQL's signed bigint.
 */
final class RecordId
{
    public static function fits(mixed $value): bool
    {
        if (! is_string($value) || preg_match('/\A[0-9]+\z/', $value) !== 1) {
            return false;
        }

        $digits = ltrim($value, '0');
        $max = (string) PHP_INT_MAX;

        return $digits !== ''
            && (strlen($digits) < strlen($max)
                || (strlen($digits) === strlen($max) && strcmp($digits, $max) <= 0));
    }
}
