<?php

namespace App\Support\RouteIds;

/** A piece of the address on its way to an argument (see IdParameters). */
final class Slot
{
    public function __construct(public readonly string $name) {}
}
