<?php

namespace App\Http\Middleware;

use App\Support\RecordId;
use App\Support\RouteIds\IdParameters;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Routing\Route;
use Symfony\Component\HttpFoundation\Response;

/**
 * Every route, in one place: a piece of the address that the route's own code takes as a record's id — an
 * argument typed `int`, or a model looked up by its numeric key — is digits naming a number a bigint holds,
 * or the answer is 404 before anything is looked up.
 *
 * Without it `undefined` (what a page sends when it builds an address from a value that is not there yet) is a
 * TypeError at the controller, a 500; on PostgreSQL a model binding fails with 22P02, a 500 too; `7.5` reaches
 * an `int` as 7 and acts on record 7; and twenty digits pass a `[0-9]+` constraint and are still not an int.
 * ValidateCrmRecordId answered this for nine routes named one by one (2026-12-04); this asks each route itself.
 *
 * Which pieces are ids is App\Support\RouteIds\IdParameters. A piece that reaches a `string`, an untyped
 * argument or a model looked up by another column is not ours to judge and is left alone.
 *
 * In the `api` and `web` groups, and sorted before route bindings (bootstrap/app.php): after sign-in and the
 * organisation, so somebody who is not signed in still gets 401.
 */
class ValidateRecordIds
{
    public function handle(Request $request, Closure $next): Response
    {
        $route = $request->route();

        if ($route instanceof Route) {
            foreach (IdParameters::of($route) as $name) {
                if (! RecordId::fits($route->originalParameter($name))) {
                    return $this->refuse($request);
                }
            }
        }

        return $next($request);
    }

    private function refuse(Request $request): Response
    {
        if ($request->is('api/*') || $request->expectsJson()) {
            return response()->json(['message' => 'Invalid record ID.'], 404);
        }

        abort(404);
    }
}
