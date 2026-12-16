<?php

namespace App\Services\Auth;

use App\Models\Staff;
use App\Models\User;
use App\Support\SharedCache;
use Illuminate\Contracts\Cache\LockProvider;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\ValidationException;

/** An email address can belong to a member and several staff. Only one established staff account can use a code. */
final class StaffSignIn
{
    private const TABLE = 'staff_sign_in_identities';

    /** A recovered account or a replacement mailbox needs a fresh proof before any provider can sign in. */
    public static function disconnect(User $user): void
    {
        if (($user->isStaff() || $user->getOriginal('user_type') === 'staff') && Schema::hasTable(self::TABLE)) {
            DB::table(self::TABLE)->where('user_id', $user->id)->delete();
        }
    }

    public static function account(string $email): ?User
    {
        $staff = User::where('user_type', 'staff')->whereRaw('LOWER(email) = ?', [$email])->limit(2)->get();
        if ($staff->count() > 1 || User::isPlatformOperatorEmail($email)) {
            self::refuse();
        }

        return $staff->first();
    }

    private static function eligible(?User $user): User
    {
        if (!$user || !$user->isStaff() || !$user->organization_id || User::isPlatformOperatorEmail($user->email)
            || !Staff::withoutGlobalScopes()->where('organization_id', $user->organization_id)
                ->where('user_id', $user->id)->where('is_active', true)->whereNotNull('last_login_at')->lockForUpdate()->first()) {
            self::refuse();
        }

        return $user;
    }

    public static function linked(array $identity): ?User
    {
        $link = DB::table(self::TABLE)->where('provider', $identity['provider'])
            ->where('subject_hash', $identity['subject_hash'])->first();
        if (!$link) {
            return null;
        }
        $user = self::eligible(User::whereKey($link->user_id)->lockForUpdate()->first());
        if ((int) $user->organization_id !== (int) $link->organization_id
            || !hash_equals($link->email_hash, hash('sha256', strtolower($user->email)))
            || !DB::table(self::TABLE)->where('id', $link->id)->exists()) {
            self::refuse();
        }

        return $user;
    }

    public static function attach(User $user, array $identity): void
    {
        $values = [
            'user_id' => $user->id, 'organization_id' => $user->organization_id,
            'provider' => $identity['provider'], 'subject_hash' => $identity['subject_hash'],
            'email_hash' => hash('sha256', strtolower($user->email)), 'created_at' => now(),
        ];
        try {
            DB::transaction(fn () => DB::table(self::TABLE)->insert($values));
        } catch (UniqueConstraintViolationException $e) {
            // A second tab may have linked this exact pair, but never replace either end of a link.
            if (DB::table(self::TABLE)->where('provider', $identity['provider'])
                ->where(fn ($q) => $q->where('user_id', $user->id)->orWhere('subject_hash', $identity['subject_hash']))->exists()) {
                if (self::linked($identity)?->id === $user->id) {
                    return;
                }
                self::refuse();
            }
            throw $e;
        }
    }

    /** A grant predating a password change, a move or a second staff account cannot authorise the new identity. */
    public static function snapshot(string $email): string
    {
        try {
            $user = self::account($email);
        } catch (ValidationException) {
            return 'unavailable';
        }

        return $user ? hash('sha256', implode('|', [$user->id, $user->organization_id, $user->password])) : 'new';
    }

    public static function confirmed(array $grant): ?User
    {
        $user = self::account($grant['email']);
        if ($user) {
            $user = self::eligible(User::whereKey($user->id)->lockForUpdate()->first());
        }
        if ($grant['account'] !== self::snapshot($grant['email']) || ($grant['account'] === 'new') !== ($user === null)) {
            self::refuse();
        }
        if ($user && !$user->email_verified_at) {
            $user->email_verified_at = now();
            $user->save();
        }
        if ($user && $grant['identity']) {
            self::attach($user, $grant['identity']);
        }

        return $user;
    }

    public static function trial(string $email, ?array $identity): array
    {
        return [
            'step' => 'trial', 'email' => $email, 'name' => $identity['name'] ?? '',
            'ticket' => SignInPass::issue('trial', compact('email', 'identity')),
        ];
    }

    /** Serialise separate proofs for the same mailbox or provider across the billing call and local creation. */
    public static function startTrial(string $ticket, string $email, callable $start): mixed
    {
        $proof = SignInPass::read('trial', $ticket);
        if (!hash_equals($proof['email'], $email)) {
            self::refuse();
        }
        $identity = $proof['identity'];
        $keys = [hash('sha256', $email)];
        if ($identity) {
            $keys[] = $identity['subject_hash'];
        }
        $locks = [];
        $store = SharedCache::store()->getStore();
        if (!$store instanceof LockProvider) {
            throw new \RuntimeException('Trial registration requires a shared lock provider.');
        }
        try {
            foreach ($keys as $key) {
                $lock = $store->lock("signin:trial-lock:$key", 120);
                if (!$lock->get()) {
                    self::refuse();
                }
                $locks[] = $lock;
            }
            if (self::account($email) || ($identity && self::linked($identity))) {
                self::refuse();
            }

            return $start($identity);
        } finally {
            foreach ($locks as $lock) {
                $lock->release();
            }
        }
    }

    private static function refuse(): never
    {
        throw ValidationException::withMessages(['account' => 'Use your password or your organisation invitation to sign in.']);
    }
}
