<?php

namespace App\Services\Auth;

use App\Support\SharedCache;
use Illuminate\Validation\ValidationException;

/** Separate one-use proofs for the redirect, the browser, mailbox confirmation and trial creation. */
final class SignInPass
{
    public static function issue(string $purpose, array $data): string
    {
        $secret = bin2hex(random_bytes(32));
        self::put($purpose, hash('sha256', $secret), $data);

        return $secret;
    }

    public static function put(string $purpose, string $digest, array $data): void
    {
        SharedCache::store()->put("signin:$purpose:$digest", $data, now()->addMinutes(10));
    }

    public static function read(string $purpose, string $secret, bool $consume = true): array
    {
        $store = SharedCache::store();
        $key = "signin:$purpose:".hash('sha256', $secret);
        $data = $store->get($key);
        // Cache::pull is a read followed by a delete. Only one replica may win that race.
        if (!is_array($data) || ($consume && !$store->add("$key:used", true, now()->addMinutes(11)))) {
            throw ValidationException::withMessages(['proof' => 'This sign-in has expired. Please start again.']);
        }
        if ($consume) {
            $store->forget($key);
        }

        return $data;
    }
}
