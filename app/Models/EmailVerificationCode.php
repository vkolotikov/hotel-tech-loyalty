<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class EmailVerificationCode extends Model
{
    protected $fillable = ['email', 'code', 'expires_at', 'verified_at', 'user_id', 'purpose'];

    /** Issue for a specific account; another tenant's invitation is never invalidated. */
    public static function issueFor(User $user, string $purpose, \DateTimeInterface $expires, bool $reuseUnexpired = false): self
    {
        return \Illuminate\Support\Facades\DB::transaction(function () use ($user, $purpose, $expires, $reuseUnexpired) {
            User::whereKey($user->id)->lockForUpdate()->firstOrFail();
            if ($reuseUnexpired) {
                $existing = static::where('user_id', $user->id)->where('email', $user->email)->where('purpose', $purpose)
                    ->whereNull('verified_at')->where('expires_at', '>', now())->latest('id')->first();
                if ($existing) {
                    return $existing;
                }
            }
            static::where('user_id', $user->id)->where('purpose', $purpose)->whereNull('verified_at')->delete();
            do {
                $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
            } while (static::where('email', $user->email)->where('code', $code)->exists());

            return static::create(['email' => $user->email, 'user_id' => $user->id, 'purpose' => $purpose,
                'code' => $code, 'expires_at' => $expires]);
        });
    }

    /**
     * A teammate's invitation keeps ONE code for as long as it lasts (2026-12-02), and so does a member's welcome
     * (MemberEnrolment, 2026-12-04).
     *
     * Each resend used to issue a new code and delete the one before, so the link in every email but the last was
     * dead: a teammate who opened an earlier email (they arrive late and out of order) was told the code was invalid
     * however often they tried. A resend now carries the live code again and gives it its full life back; a new code
     * is made only once none is live. The same mailbox receives every copy, so nothing new is disclosed.
     */
    public static function invitationFor(User $user, \DateTimeInterface $expires): self
    {
        return \Illuminate\Support\Facades\DB::transaction(function () use ($user, $expires) {
            User::whereKey($user->id)->lockForUpdate()->firstOrFail();
            $live = static::where('user_id', $user->id)->where('email', $user->email)->where('purpose', 'claim')
                ->whereNull('verified_at')->where('expires_at', '>', now())->latest('id')->first();
            if (!$live) {
                return static::issueFor($user, 'claim', $expires);
            }
            if ($live->expires_at->lt($expires)) {
                $live->update(['expires_at' => $expires]);
            }

            return $live;
        });
    }

    protected $casts = [
        'expires_at'  => 'datetime',
        'verified_at' => 'datetime',
    ];

    public function isExpired(): bool
    {
        return $this->expires_at->isPast();
    }

    public function isVerified(): bool
    {
        return $this->verified_at !== null;
    }
}
