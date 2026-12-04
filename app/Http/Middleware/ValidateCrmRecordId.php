<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * A record's id in the address: digits naming a number a bigint column can hold, or a 404 before the record is
 * looked up. For the contact and lead routes whose id reaches a controller typed `int` (any other string is a
 * TypeError there, and "7.5" arrives as 7) or a model binding (on PostgreSQL a lookup by a non-number is an
 * error). It runs before route bindings: bootstrap/app.php's priority list.
 */
class ValidateCrmRecordId
{
    public function handle(Request $request, Closure $next, string $parameter): Response
    {
        $value = $request->route($parameter);
        $digits = is_string($value) ? ltrim($value, '0') : '';
        $max = (string) PHP_INT_MAX;

        // Do not cast before checking: oversized decimal strings can overflow
        // PHP's integer argument or PostgreSQL's signed bigint column.
        if (! is_string($value) || ! preg_match('/\A[0-9]+\z/', $value)
            || $digits === '' || strlen($digits) > strlen($max)
            || (strlen($digits) === strlen($max) && strcmp($digits, $max) > 0)) {
            return response()->json(['message' => 'Invalid record ID.'], 404);
        }

        return $next($request);
    }
}
