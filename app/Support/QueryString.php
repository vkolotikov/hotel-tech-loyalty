<?php

namespace App\Support;

/**
 * Reads a query string that somebody else wrote: a visitor's referrer, the address of the page they landed on, a
 * link printed on a card.
 *
 * `parse_str()` raises a warning for input it will not take — keys nested deeper than `max_input_nesting_level`
 * (`a[][][]…`, 65 pairs of brackets), or more variables than `max_input_vars` — and this application turns every
 * warning into an exception. So one crafted referrer was a 500 on the page that only wanted its `utm_source`
 * (Nightwatch #37, 2026-10-18). The nesting warning is raised only where `display_errors` is off, which is
 * production and never a developer's machine.
 *
 * What PHP refuses it also leaves out, so the answer is simply what could be read.
 */
final class QueryString
{
    /**
     * The pairs of a query string, as `parse_str()` reads them; whatever it refuses is left out without a warning.
     *
     * @return array<int|string, mixed>
     */
    public static function parse(?string $query): array
    {
        if ($query === null || $query === '') {
            return [];
        }

        $pairs = [];
        @parse_str($query, $pairs);

        return $pairs;
    }

    /**
     * One value as text. `?utm_source[]=x` makes the value an array, and casting an array to a string is a warning
     * too: anything that is not a plain value reads as empty.
     *
     * @param array<int|string, mixed> $pairs
     */
    public static function text(array $pairs, string $key): string
    {
        $value = $pairs[$key] ?? '';

        return is_string($value) ? $value : '';
    }
}
