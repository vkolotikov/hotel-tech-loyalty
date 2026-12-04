<?php

namespace App\Support\RouteIds;

use BackedEnum;
use Illuminate\Contracts\Routing\UrlRoutable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Routing\ResolvesRouteDependencies;
use Illuminate\Routing\Route;
use Illuminate\Support\Reflector;
use Illuminate\Support\Str;
use ReflectionNamedType;
use ReflectionParameter;

/**
 * Which pieces of a route's address its own code takes as a record's id: an argument typed `int`, or a model
 * looked up by its numeric key. Read from the route's signature the way the framework hands the pieces over — a
 * model by the argument's name, everything else by position after the injected classes — using the framework's
 * own resolver (with a container that makes nothing), so the answer moves with the framework.
 * App\Http\Middleware\ValidateRecordIds asks; tests/Feature/Routing/RecordIdsInAddressTest holds it.
 */
final class IdParameters
{
    use ResolvesRouteDependencies;

    /** @var object */
    protected $container;

    private function __construct()
    {
        $this->container = new class
        {
            public function make(string $class): ?object
            {
                return null;
            }

            public function resolveFromAttribute(mixed ...$arguments): ?object
            {
                return null;
            }

            public function fireAfterResolvingAttributeCallbacks(mixed ...$arguments): void {}
        };
    }

    /**
     * The names of the route's parameters, among those the address gave, that its code takes as a record's id.
     *
     * @return list<string>
     */
    public static function of(Route $route): array
    {
        $given = array_filter($route->originalParameters(), fn ($value) => $value !== null);

        if ($given === []) {
            return [];
        }

        try {
            $signature = array_values($route->signatureParameters());
        } catch (\Throwable) {
            return [];   // a controller that does not exist is the router's to report
        }

        $ids = [];
        $fields = $route->bindingFields();

        // Each piece becomes a slot; a piece the framework will replace with a model or an enum (matched by the
        // argument's name, as ImplicitRouteBinding does) holds a stand-in of that class instead.
        $slots = [];
        foreach (array_keys($given) as $name) {
            $slots[$name] = new Slot((string) $name);
        }

        foreach ($signature as $argument) {
            $class = Reflector::getParameterClassName($argument);
            if ($class === null) {
                continue;
            }

            $name = array_key_exists($argument->getName(), $slots) ? $argument->getName()
                : (array_key_exists(Str::snake($argument->getName()), $slots) ? Str::snake($argument->getName()) : null);
            if ($name === null || ! $slots[$name] instanceof Slot) {
                continue;
            }

            if (is_subclass_of($class, Model::class)) {
                $model = new $class;
                $slots[$name] = $model;
                if (($fields[$name] ?? $model->getRouteKeyName()) === $model->getKeyName()
                    && in_array($model->getKeyType(), ['int', 'integer'], true)) {
                    $ids[] = $name;
                }
            } elseif (is_subclass_of($class, UrlRoutable::class)) {
                $slots[$name] = (new \ReflectionClass($class))->newInstanceWithoutConstructor();
            } elseif (is_subclass_of($class, BackedEnum::class) && $class::cases() !== []) {
                $slots[$name] = $class::cases()[0];
            }
        }

        // The rest arrive by position: the framework's own resolver, with a container that makes nothing.
        $placed = array_values(self::placed($slots, $signature));

        foreach ($signature as $index => $argument) {
            $slot = $placed[$index] ?? null;
            $type = $argument->getType();

            if ($slot instanceof Slot && $type instanceof ReflectionNamedType && $type->getName() === 'int') {
                $ids[] = $slot->name;
            }
        }

        return array_values(array_unique($ids));
    }

    /**
     * @param  array<string, object>  $slots
     * @param  list<ReflectionParameter>  $signature
     * @return array<int|string, mixed>
     */
    private static function placed(array $slots, array $signature): array
    {
        return $signature === [] ? $slots
            : (new self)->resolveMethodDependencies($slots, $signature[0]->getDeclaringFunction());
    }
}
