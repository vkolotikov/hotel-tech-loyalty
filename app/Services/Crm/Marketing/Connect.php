<?php

namespace App\Services\Crm\Marketing;

use App\Support\SharedCache;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use RuntimeException;

final class Connect
{
    private static function url(): string
    {
        return rtrim((string) config('crm_marketing.origin'), '/').'/marketing-connect.html';
    }

    public static function ready(string $provider): bool
    {
        return preg_match('~^https://[a-z0-9.-]+/marketing-connect\.html$~D', self::url())
            && config("crm_marketing.{$provider}_client") && config("crm_marketing.{$provider}_secret");
    }

    private static function binding(array $scope, int $user, string $state): string
    {
        return 'crm:connect:'.hash('sha256', implode('|', [...array_values($scope), $user, $state]));
    }

    public static function begin(array $scope, int $user, string $provider): string
    {
        if (! self::ready($provider)) {
            throw new RuntimeException('provider_missing');
        }
        $settings = Profile::read($scope);
        if (! $settings['sites']) {
            throw new RuntimeException('profile_missing');
        }
        $state = bin2hex(random_bytes(32));
        $verifier = bin2hex(random_bytes(32));
        $params = ['client_id' => config("crm_marketing.{$provider}_client"), 'redirect_uri' => self::url(),
            'state' => $state, 'response_type' => 'code'];
        if ($provider === 'google') {
            $endpoint = 'https://accounts.google.com/o/oauth2/v2/auth';
            $scopes = [];
            if (! empty($settings['google_ads'])) {
                $scopes[] = 'adwords';
            }
            if (array_filter(array_column($settings['sites'], 'property'))) {
                $scopes[] = 'analytics.readonly';
            }
            if (array_filter(array_column($settings['sites'], 'container'))) {
                $scopes[] = 'tagmanager.readonly';
            }
            if (config('crm_marketing.uploads') && ! empty($settings['uploads'])) {
                $scopes[] = 'datamanager';
            }
            if (! $scopes) {
                throw new RuntimeException('resources_missing');
            }
            $params += ['scope' => implode(' ', array_map(fn ($s) => 'https://www.googleapis.com/auth/'.$s, $scopes)),
                'access_type' => 'offline', 'prompt' => 'consent', 'code_challenge_method' => 'S256',
                'code_challenge' => rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '=')];
        } else {
            if (empty($settings['meta'])) {
                throw new RuntimeException('resources_missing');
            }
            $endpoint = 'https://www.facebook.com/v27.0/dialog/oauth';
            $params['scope'] = 'ads_read';
        }
        if (! SharedCache::store()->put(self::binding($scope, $user, $state), [$provider, $verifier], 600)) {
            throw new RuntimeException('cache_missing');
        }

        return $endpoint.'?'.http_build_query($params, '', '&', PHP_QUERY_RFC3986);
    }

    public static function complete(array $scope, int $user, string $state, string $code): void
    {
        $key = self::binding($scope, $user, $state);
        $cache = SharedCache::store();
        $check = $cache->get($key);
        if (! $check || ! $cache->add($key.':used', true, 600)) {
            throw new RuntimeException('expired');
        }
        $cache->forget($key);
        [$provider,$verifier] = $check;
        if (! self::ready($provider)) {
            throw new RuntimeException('provider_missing');
        }
        $google = $provider === 'google';
        $endpoint = $google ? 'https://oauth2.googleapis.com/token' : 'https://graph.facebook.com/v27.0/oauth/access_token';
        $response = Http::acceptJson()->asForm()->withoutRedirecting()->connectTimeout(4)->timeout(15)->post($endpoint, [
            'client_id' => config("crm_marketing.{$provider}_client"), 'client_secret' => config("crm_marketing.{$provider}_secret"),
            'redirect_uri' => self::url(), 'code' => $code,
        ] + ($google ? ['code_verifier' => $verifier, 'grant_type' => 'authorization_code'] : []));
        $token = $response->json($google ? 'refresh_token' : 'access_token');
        if (! $response->successful() || ! is_string($token) || ! $token) {
            throw new RuntimeException('auth_failed');
        }
        DB::transaction(function () use ($scope, $google, $token) {
            $table = DB::table('crm_marketing_profiles')->where($scope);
            $profile = $table->lockForUpdate()->firstOrFail();
            $secrets = Profile::keys($profile);
            $secrets[$google ? 'google_refresh' : 'meta_token'] = $token;
            $settings = json_decode($profile->settings, true);
            $settings['connected'] = array_keys($secrets);
            $table->update(['credentials' => Crypt::encryptString(json_encode($secrets,JSON_THROW_ON_ERROR)),
                'settings' => json_encode($settings,JSON_THROW_ON_ERROR), 'updated_at' => now()]);
        });
    }
}
