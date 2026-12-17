<?php

namespace App\Services\Auth;

use App\Support\SharedCache;
use Firebase\JWT\JWK;
use Firebase\JWT\JWT;
use Illuminate\Support\Facades\Http;
use RuntimeException;
use UnexpectedValueException;

/** Confidential web clients. Only the ID token from the server-to-server exchange identifies a person. */
final class OpenIdSignIn
{
    private const SERVERS = [
        'google' => [
            'authorize' => 'https://accounts.google.com/o/oauth2/v2/auth',
            'token' => 'https://oauth2.googleapis.com/token',
            'keys' => 'https://www.googleapis.com/oauth2/v3/certs',
        ],
        'apple' => [
            'authorize' => 'https://appleid.apple.com/auth/authorize',
            'token' => 'https://appleid.apple.com/auth/token',
            'keys' => 'https://appleid.apple.com/auth/keys',
        ],
        'microsoft' => [
            'authorize' => 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
            'token' => 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
            'keys' => 'https://login.microsoftonline.com/common/discovery/v2.0/keys',
        ],
    ];

    public static function available(): array
    {
        $origin = rtrim((string) config('app.url'), '/');
        if (!str_starts_with($origin, 'https://') || request()->getSchemeAndHttpHost() !== $origin) {
            return [];
        }

        return array_values(array_filter(array_keys(self::SERVERS), function (string $provider) {
            $fields = $provider === 'apple' ? ['client_id', 'team_id', 'key_id', 'private_key'] : ['client_id', 'secret'];
            foreach ($fields as $field) {
                if (blank(config("staff_signin.$provider.$field"))) {
                    return false;
                }
            }

            return true;
        }));
    }

    private static function callback(string $provider): string
    {
        return rtrim(config('app.url'), '/')."/api/v1/auth/social/$provider/callback";
    }

    public static function begin(string $provider, string $path): array
    {
        $nonce = bin2hex(random_bytes(32));
        $verifier = bin2hex(random_bytes(32));
        // The tab keeps the secret. It never travels to the provider, through a URL or in a cross-site cookie.
        $flow = bin2hex(random_bytes(32));
        $state = SignInPass::issue("state:$provider", [
            'browser' => hash('sha256', $flow), 'path' => $path, 'nonce' => $nonce, 'verifier' => $verifier,
        ]);
        $params = [
            'client_id' => config("staff_signin.$provider.client_id"),
            'redirect_uri' => self::callback($provider),
            'response_type' => 'code',
            'state' => $state,
            'nonce' => $nonce,
            'scope' => $provider === 'apple' ? 'name email' : 'openid email profile',
        ];
        if ($provider === 'apple') {
            $params['response_mode'] = 'form_post';
        } else {
            $params['code_challenge'] = JWT::urlsafeB64Encode(hash('sha256', $verifier, true));
            $params['code_challenge_method'] = 'S256';
        }

        return ['flow' => $flow, 'url' => self::SERVERS[$provider]['authorize'].'?'.http_build_query($params, '', '&', PHP_QUERY_RFC3986)];
    }

    public static function exchange(string $provider, string $code, array $state, ?string $appleUser): string
    {
        $client = config("staff_signin.$provider");
        $params = [
            'client_id' => $client['client_id'],
            'client_secret' => $provider === 'apple' ? self::appleSecret($client) : $client['secret'],
            'code' => $code,
            'grant_type' => 'authorization_code',
            'redirect_uri' => self::callback($provider),
        ];
        if ($provider !== 'apple') {
            $params['code_verifier'] = $state['verifier'];
        }
        $response = Http::asForm()->acceptJson()->withoutRedirecting()->connectTimeout(3)->timeout(8)
            ->post(self::SERVERS[$provider]['token'], $params);
        $jwt = $response->json('id_token');
        if (!$response->successful() || !is_string($jwt)) {
            throw new RuntimeException('Token exchange failed', $response->status());
        }

        $identity = self::identity($provider, $jwt, $client['client_id'], $state['nonce']);
        // Apple supplies a name on the first consent only. Use it solely as editable form text.
        if ($provider === 'apple' && $appleUser && strlen($appleUser) < 4096) {
            $name = json_decode($appleUser, true)['name'] ?? null;
            if (is_array($name)) {
                $identity['name'] = mb_substr(trim(implode(' ', array_filter([
                    $name['firstName'] ?? null, $name['lastName'] ?? null,
                ], 'is_string'))), 0, 191);
            }
        }
        // A tab that only started a flow must not be able to collect somebody else's callback.
        // The random receipt is delivered exclusively to the browser returning from the provider.
        $receipt = bin2hex(random_bytes(32));
        SignInPass::put('browser', hash('sha256', $state['browser'].$receipt), [
            'identity' => $identity,
            'account' => $identity['trusted'] ? StaffSignIn::snapshot($identity['email']) : null,
        ]);

        return $receipt;
    }

    private static function appleSecret(array $client): string
    {
        $now = time();

        return JWT::encode([
            'iss' => $client['team_id'], 'sub' => $client['client_id'], 'aud' => 'https://appleid.apple.com',
            'iat' => $now, 'exp' => $now + 300,
        ], str_replace('\n', "\n", $client['private_key']), 'ES256', $client['key_id']);
    }

    private static function signingKey(string $provider, string $kid): array
    {
        $cache = SharedCache::store();
        $key = "signin:jwks:$provider";
        $keys = $cache->get($key);
        if (isset($keys[$kid])) {
            return $keys[$kid];
        }

        // Refresh on rotation. No endpoint or signing algorithm comes from the token.
        $response = Http::acceptJson()->withoutRedirecting()->connectTimeout(3)->timeout(5)->get(self::SERVERS[$provider]['keys']);
        if (!$response->successful() || !is_array($response->json('keys'))) {
            throw new RuntimeException('Signing keys unavailable', $response->status());
        }
        $keys = [];
        foreach ($response->json('keys') as $jwk) {
            if (is_array($jwk) && is_string($jwk['kid'] ?? null) && ($jwk['kty'] ?? null) === 'RSA'
                && ($jwk['use'] ?? 'sig') === 'sig' && ($jwk['alg'] ?? 'RS256') === 'RS256') {
                $keys[$jwk['kid']] = $jwk;
            }
        }
        $cache->put($key, $keys, now()->addHour());

        return $keys[$kid] ?? throw new UnexpectedValueException('Unknown signing key');
    }

    private static function identity(string $provider, string $jwt, string $audience, string $nonce): array
    {
        $header = JWT::jsonDecode(JWT::urlsafeB64Decode(explode('.', $jwt, 2)[0]));
        if (!is_string($header->kid ?? null) || ($header->alg ?? null) !== 'RS256') {
            throw new UnexpectedValueException('Invalid token header');
        }
        $jwk = self::signingKey($provider, $header->kid);
        $key = JWK::parseKey($jwk, 'RS256') ?? throw new UnexpectedValueException('Invalid key');
        $claims = JWT::decode($jwt, $key);
        if (($claims->aud ?? null) !== $audience || ($claims->azp ?? $audience) !== $audience
            || !is_string($claims->nonce ?? null) || !hash_equals($nonce, $claims->nonce)
            || !is_int($claims->exp ?? null) || !is_int($claims->iat ?? null) || $claims->iat > time()
            || !is_string($claims->sub ?? null) || trim($claims->sub) === '') {
            throw new UnexpectedValueException('Invalid token claims');
        }
        $issuer = $claims->iss ?? null;
        $valid = match ($provider) {
            'google' => in_array($issuer, ['accounts.google.com', 'https://accounts.google.com'], true),
            'apple' => $issuer === 'https://appleid.apple.com',
            'microsoft' => is_string($claims->tid ?? null)
                && preg_match('/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iD', $claims->tid)
                && $issuer === "https://login.microsoftonline.com/{$claims->tid}/v2.0"
                && str_replace('{tenantid}', $claims->tid, $jwk['issuer'] ?? '') === $issuer,
            default => false,
        };
        if (!$valid) {
            throw new UnexpectedValueException('Invalid issuer');
        }
        $email = $claims->email ?? ($provider === 'microsoft' ? ($claims->preferred_username ?? null) : null);
        $email = is_string($email) && strlen($email) <= 191 && filter_var($email, FILTER_VALIDATE_EMAIL)
            ? strtolower($email) : '';
        $verified = in_array($claims->email_verified ?? null, [true, 'true'], true);
        $trusted = $email !== '' && $verified && ($provider === 'apple' || ($provider === 'google'
            && (str_ends_with($email, '@gmail.com') || (is_string($claims->hd ?? null) && $claims->hd !== ''))));

        return [
            'provider' => $provider,
            'subject_hash' => hash('sha256', ($provider === 'microsoft' ? $issuer : $provider)."\0".$claims->sub),
            'email' => $email, 'trusted' => $trusted,
            'name' => is_string($claims->name ?? null) ? mb_substr($claims->name, 0, 191) : '',
        ];
    }
}
