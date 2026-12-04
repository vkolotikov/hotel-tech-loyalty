<?php

namespace Tests\Feature\Routing;

use App\Http\Middleware\ValidateRecordIds;
use App\Support\RecordId;
use App\Support\RouteIds\IdParameters;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Request;
use Illuminate\Routing\Middleware\SubstituteBindings;
use Illuminate\Routing\Router;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Reflector;
use Illuminate\Support\Str;
use ReflectionNamedType;
use Tests\Concerns\SetsUpCrmWorkspace;
use Tests\TestCase;

/**
 * A piece of the address that a route's own code takes as a record's id is such a number, or the answer is 404
 * before anything is looked up (2026-12-04, App\Http\Middleware\ValidateRecordIds). Before, on about 400 routes,
 * `undefined` was a TypeError (500), a model binding failed on PostgreSQL (22P02, 500), `7.5` acted on record 7
 * and twenty digits passed a `[0-9]+` constraint into a TypeError.
 */
class RecordIdsInAddressTest extends TestCase
{
    use DatabaseTransactions, SetsUpCrmWorkspace;

    private const NOT_IDS = ['abc', 'undefined', 'null', '1.5', '1e3', '0', '-1', '+1', '9223372036854775808', '99999999999999999999'];

    private const REFUSAL = ['message' => 'Invalid record ID.'];

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpCrmWorkspace();
        if (! Schema::hasTable('guest_tags')) {
            Schema::create('guest_tags', fn ($t) => [$t->bigIncrements('id'), $t->unsignedBigInteger('organization_id')->nullable(), $t->string('name', 80), $t->string('color', 7)->nullable(), $t->timestamps()]);
        }
        if (! Schema::hasTable('guest_tag_links')) {
            Schema::create('guest_tag_links', fn ($t) => [$t->unsignedBigInteger('guest_id'), $t->unsignedBigInteger('tag_id'), $t->timestamp('created_at')->nullable()]);
        }
    }

    public function test_what_can_name_a_record(): void
    {
        foreach (['1', '7', '0042', '9223372036854775807'] as $id) {
            $this->assertTrue(RecordId::fits($id), $id);
        }
        foreach ([...self::NOT_IDS, '', ' 1', '1 ', "1\n", '１', '0x1A', 7, null, ['1']] as $id) {
            $this->assertFalse(RecordId::fits($id), var_export($id, true));
        }
    }

    /**
     * The mapping, against the framework itself: each of these routes is really dispatched, so what an argument
     * received is the framework's doing and what was refused is the guard's.
     */
    public function test_which_pieces_are_ids_follows_how_the_framework_hands_them_over(): void
    {
        $echo = fn (...$arguments) => response()->json(array_map(fn ($a) => $a instanceof Model ? 'model:' . $a->getKey() : (is_object($a) ? 'object' : $a), $arguments));
        $tag = DB::table('guest_tags')->insertGetId(['organization_id' => null, 'name' => 'Probe', 'created_at' => now(), 'updated_at' => now()]);

        Route::middleware('api')->prefix('api/_ids')->group(function () use ($echo) {
            Route::get('a/{id}', fn (Request $request, int $id) => $echo($id));
            Route::get('b/{id}', fn (int $id, Request $request) => $echo($id));
            Route::get('c/{guest}', fn (int $id) => $echo($id));                         // the names differ: by position
            Route::get('d/{kind}/{id}', fn (string $kind, int $id) => $echo($kind, $id));
            Route::get('e/{id}/{kind}', fn (Request $request, int $id, string $kind) => $echo($id, $kind));
            Route::get('f/{slug}', fn (Request $request, string $slug) => $echo($slug));
            Route::get('g/{id}', fn ($id) => $echo($id));                                 // untyped: the code's own business
            Route::get('h/{id}', fn (int|string $id) => $echo($id));
            Route::get('i/{a}/{b}', fn (int $a, RecordIdsProbeRequest $request, int $b) => $echo($a, $b));
            Route::get('j/{page?}', fn (Request $request, int $page = 1) => $echo($page));
            Route::get('k/{id}/{extra?}', fn (int $id, ?string $extra = null) => $echo($id, $extra));
            Route::get('l/{tag}', fn (RecordIdsProbeTag $tag) => $echo($tag));
            Route::get('m/{tag:name}', fn (RecordIdsProbeTag $tag) => $echo($tag));       // looked up by another column
            Route::get('n/{tag}/lines/{line}', fn (Request $request, RecordIdsProbeTag $tag, int $line) => $echo($tag, $line));
            Route::get('p/{id}', [RecordIdsProbeController::class, 'show']);
            Route::get('q/{kind}/{id}', [RecordIdsProbeController::class, 'typed']);
            Route::get('r/{id}', fn (?int $id) => $echo($id));
        });

        $answers = [
            // address => what the route answered, or 404 with the guard's sentence (self::REFUSAL)
            'a/5' => [5], 'a/abc' => self::REFUSAL, 'a/7.5' => self::REFUSAL,
            'b/5' => [5], 'b/undefined' => self::REFUSAL,
            'c/5' => [5], 'c/abc' => self::REFUSAL,
            'd/abc/5' => ['abc', 5], 'd/abc/x' => self::REFUSAL, 'd/7.5/5' => ['7.5', 5],
            'e/5/abc' => [5, 'abc'], 'e/abc/abc' => self::REFUSAL,
            'f/abc' => ['abc'], 'f/7.5' => ['7.5'],
            'g/abc' => ['abc'],
            'h/abc' => ['abc'],
            'i/1/2' => [1, 2], 'i/x/2' => self::REFUSAL, 'i/1/x' => self::REFUSAL,
            'j' => [1], 'j/3' => [3], 'j/abc' => self::REFUSAL,
            'k/5' => [5, null], 'k/5/abc' => [5, 'abc'], 'k/abc/abc' => self::REFUSAL,
            "l/{$tag}" => ["model:{$tag}"], 'l/abc' => self::REFUSAL, "l/{$tag}.5" => self::REFUSAL,
            'm/Probe' => ["model:{$tag}"],
            "n/{$tag}/lines/4" => ["model:{$tag}", 4], "n/abc/lines/4" => self::REFUSAL, "n/{$tag}/lines/x" => self::REFUSAL,
            'p/5' => [5], 'p/abc' => self::REFUSAL,
            'q/abc/5' => ['abc', 5], 'q/abc/99999999999999999999' => self::REFUSAL,
            'r/5' => [5], 'r/abc' => self::REFUSAL,
        ];

        foreach ($answers as $address => $expected) {
            $response = $this->getJson("/api/_ids/{$address}");
            $this->assertSame([$expected === self::REFUSAL ? 404 : 200, $expected], [$response->status(), $response->json()], $address);
        }

        // A column that is not the key is not ours to judge: the lookup's own answer stands.
        $this->assertNotSame(self::REFUSAL, $this->getJson('/api/_ids/m/7.5')->assertNotFound()->json());

        // A page, not an API: a plain 404 where twenty digits used to pass the route's `[0-9]+` into a TypeError.
        // (The review page's own route: a new web route would sit behind the SPA's catch-all.)
        $page = $this->get('/review/99999999999999999999')->assertNotFound();
        $this->assertStringNotContainsString('Invalid record ID.', (string) $page->getContent());
    }

    /**
     * Every registered route, by a count that does not depend on the positions the test above proves: as many
     * ids as the signature has `int` arguments, and every model bound by its numeric key. And the guard is on the
     * route, sorted before the bindings.
     */
    public function test_every_route_whose_code_takes_an_id_from_the_address_is_guarded(): void
    {
        $router = app(Router::class);
        $guarded = $signed = 0;

        foreach ($router->getRoutes() as $route) {
            $names = $route->parameterNames();
            if ($names === []) {
                continue;
            }
            $label = implode('|', $route->methods()) . ' ' . $route->uri();

            // As if the address gave every piece.
            (function () use ($names) {
                $this->parameters = $this->originalParameters = array_fill_keys($names, 'x');
            })->call($route);

            $ints = 0;
            $models = [];
            foreach ($route->signatureParameters() as $argument) {
                $type = $argument->getType();
                if ($type instanceof ReflectionNamedType && $type->getName() === 'int') {
                    $ints++;
                }
                $class = Reflector::getParameterClassName($argument);
                $name = in_array($argument->getName(), $names, true) ? $argument->getName() : Str::snake($argument->getName());
                if ($class !== null && is_subclass_of($class, Model::class) && in_array($name, $names, true)
                    && ($route->bindingFields()[$name] ?? (new $class)->getRouteKeyName()) === (new $class)->getKeyName()) {
                    $models[] = $name;
                }
            }

            $ids = IdParameters::of($route);
            $this->assertCount($ints + count($models), $ids, "{$label}: " . implode(', ', $ids));
            $this->assertSame([], array_diff($models, $ids), $label);

            if ($ids === []) {
                continue;
            }
            $guarded++;

            $middleware = array_map(fn ($m) => is_string($m) ? explode(':', $m)[0] : $m, $router->gatherRouteMiddleware($route));
            $guard = array_search(ValidateRecordIds::class, $middleware, true);
            if ($guard === false && in_array(\Illuminate\Routing\Middleware\ValidateSignature::class, $middleware, true)) {
                $signed++;   // an address only this application can write (the landing host's preview)

                continue;
            }
            $this->assertNotFalse($guard, "{$label} is outside the api and web groups: give it the guard");
            $bindings = array_search(SubstituteBindings::class, $middleware, true);
            if ($bindings !== false) {
                $this->assertLessThan($bindings, $guard, "{$label}: the guard runs before the bindings");
            }
            foreach ($middleware as $index => $class) {
                if (is_string($class) && is_a($class, \Illuminate\Contracts\Auth\Middleware\AuthenticatesRequests::class, true)) {
                    $this->assertLessThan($guard, $index, "{$label}: sign-in comes first");
                }
            }
        }

        $this->assertGreaterThan(400, $guarded, 'the sweep saw the application\'s routes');
        $this->assertSame(1, $signed, 'a signed route outside the two groups is a decision: say so here');
    }

    /**
     * And over HTTP, signed in: each of those routes, asked with an id that is none in every id's place, answers
     * 404 in the guard's words — whatever the controller behind it would have done.
     */
    public function test_no_route_answers_anything_but_404_for_an_id_that_is_none(): void
    {
        // 800 requests in a second: the limiter (which runs before the guard, as it should) is not the subject.
        $this->withoutMiddleware(\Illuminate\Routing\Middleware\ThrottleRequests::class);
        $router = app(Router::class);
        $asked = 0;
        $shadowed = [];

        foreach ($router->getRoutes() as $route) {
            if ($route->getDomain() !== null || $route->parameterNames() === []) {
                continue;
            }
            (function () {
                $this->parameters = $this->originalParameters = array_fill_keys($this->parameterNames(), 'x');
            })->call($route);
            $ids = IdParameters::of($route);
            if ($ids === []) {
                continue;
            }
            $method = array_values(array_diff($route->methods(), ['HEAD']))[0];
            $constrained = array_diff(array_keys($route->wheres), $ids) !== [];

            // Twenty digits pass a `[0-9]+` constraint; a word is what a page really sends (and what a constraint
            // refuses first, in the router's own words).
            foreach (['99999999999999999999', 'undefined'] as $bad) {
                $address = '/' . preg_replace_callback('/\{(\w+)(?::\w+)?\??\}/', fn ($m) => in_array($m[1], $ids, true) ? $bad : 'x', $route->uri());
                $label = "{$method} {$address}";

                try {
                    $matched = $router->getRoutes()->match(Request::create($address, $method));
                } catch (\Symfony\Component\HttpKernel\Exception\HttpExceptionInterface) {
                    $matched = null;   // a constraint refused: the router's own 404 or 405
                }
                if ($matched !== null && $matched !== $route && ($matched->uri() !== $route->uri())) {
                    $shadowed[] = $label;   // an earlier route owns this address

                    continue;
                }

                $response = $this->asManager()->json($method, $address);
                $asked++;

                if ($matched === null || $constrained) {
                    $this->assertContains($response->status(), [404, 405], $label);
                } else {
                    $this->assertSame([404, self::REFUSAL], [$response->status(), $response->json()], $label);
                }
            }
        }

        $this->assertGreaterThan(800, $asked);
        $this->assertLessThan(20, count($shadowed), implode("\n", $shadowed));
    }

    public function test_the_full_admins_routes_answer_404_for_an_id_that_is_none(): void
    {
        // The five the review of 4 December sampled on PostgreSQL (all 500), one whose `[0-9]+` constraint let
        // twenty digits through, and one that binds a model.
        $routes = [
            ['GET', 'brands/%s'], ['PATCH', 'deals/%s/stage'], ['GET', 'inquiries/%s'], ['GET', 'inquiries/%s/activities'],
            ['DELETE', 'guests/tags/%s'], ['GET', 'guests/%s/email-history'], ['DELETE', 'inquiries/%s'],
        ];
        $queries = 0;
        DB::listen(function ($query) use (&$queries) {
            $queries += preg_match('/"(brands|inquiries|guest_tags|guests)"/', $query->sql) && str_contains($query->sql, 'where "id"') ? 1 : 0;
        });

        foreach ($routes as [$method, $path]) {
            foreach (self::NOT_IDS as $id) {
                $response = $this->asManager()->json($method, $this->adminApi(sprintf($path, rawurlencode($id))));
                // A constraint on the route may refuse first, in the router's own words; never a 500.
                $this->assertContains($response->status(), [404, 405], "{$method} " . sprintf($path, $id));
                if (! str_contains($path, 'email-history') || ctype_digit($id)) {
                    $this->assertSame([404, self::REFUSAL], [$response->status(), $response->json()], "{$method} " . sprintf($path, $id));
                }
            }
        }

        $this->assertSame(0, $queries, 'no record is looked up for an id that cannot be one');
    }

    public function test_an_id_with_a_fraction_never_acts_on_the_record_its_whole_part_names(): void
    {
        $tag = DB::table('guest_tags')->insertGetId(['organization_id' => $this->org->id, 'name' => 'VIP', 'created_at' => now(), 'updated_at' => now()]);

        $this->asManager()->deleteJson($this->adminApi("guests/tags/{$tag}.5"))->assertNotFound()->assertExactJson(self::REFUSAL);
        $this->assertTrue(DB::table('guest_tags')->where('id', $tag)->exists());

        // The contact page reads its id itself (an untyped argument), in its own words; the same rule.
        $contact = DB::table('guests')->insertGetId(['organization_id' => $this->org->id, 'full_name' => 'Ada Lovelace', 'created_at' => now(), 'updated_at' => now()]);
        foreach (["{$contact}.5", "{$contact}e0", 'abc', '99999999999999999999'] as $id) {
            $this->asManager()->getJson($this->adminApi("guests/{$id}"))->assertNotFound()->assertExactJson(['message' => 'Invalid guest ID.']);
        }

        // The record's real id is answered as before.
        $this->asManager()->getJson($this->adminApi("guests/{$contact}"))->assertOk()->assertJsonPath('id', $contact);
        $this->asManager()->deleteJson($this->adminApi("guests/tags/{$tag}"))->assertOk();
        $this->assertFalse(DB::table('guest_tags')->where('id', $tag)->exists());
    }

    public function test_sign_in_is_asked_first_and_public_routes_are_guarded_too(): void
    {
        foreach (['abc', '1'] as $id) {
            $this->getJson($this->adminApi("brands/{$id}"))->assertUnauthorized();
            $this->getJson("/api/v1/member/rewards/{$id}")->assertUnauthorized();
        }

        // No sign-in on these: the email open pixel and the public review form.
        $this->getJson('/api/v1/track/open/abc')->assertNotFound()->assertExactJson(self::REFUSAL);
        $this->getJson('/api/v1/public/reviews/form/undefined')->assertNotFound()->assertExactJson(self::REFUSAL);
    }
}

class RecordIdsProbeTag extends Model
{
    protected $table = 'guest_tags';
}

class RecordIdsProbeRequest extends FormRequest
{
    public function rules(): array
    {
        return [];
    }
}

class RecordIdsProbeController
{
    public function show(Request $request, int $id)
    {
        return response()->json([$id]);
    }

    public function typed(RecordIdsProbeRequest $request, string $kind, int $id)
    {
        return response()->json([$kind, $id]);
    }
}
