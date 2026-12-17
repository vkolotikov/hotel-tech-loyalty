<?php

namespace App\Http\Controllers\Api\V1\Auth;

use App\Http\Controllers\Controller;
use App\Mail\SignInCodeMail;
use App\Services\Auth\OpenIdSignIn;
use App\Services\Auth\SignInPass;
use App\Services\Auth\StaffSignIn;
use App\Support\PlanModules;
use App\Support\SharedCache;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Validation\ValidationException;

class SignInController extends Controller
{
    public function options(): JsonResponse
    {
        return $this->reply(['providers' => OpenIdSignIn::available()]);
    }

    public function begin(Request $request, string $provider): JsonResponse
    {
        abort_unless(in_array($provider, OpenIdSignIn::available(), true), 404);
        $path = $request->validate(['path' => 'required|string|max:50'])['path'];
        $prefixes = implode('|', PlanModules::SOLD_ALONE);
        abort_unless(preg_match("~^/(?:(?:$prefixes)/)?(?:login|register)$~D", $path), 422);

        return $this->reply(OpenIdSignIn::begin($provider, $path));
    }

    public function callback(Request $request, string $provider): RedirectResponse
    {
        abort_unless(in_array($provider, OpenIdSignIn::available(), true), 404);
        abort_unless($request->isMethod($provider === 'apple' ? 'POST' : 'GET'), 405);
        $path = '/login';
        $result = 'signin-error';
        $input = $provider === 'apple' ? $request->request->all() : $request->query();
        try {
            $state = $input['state'] ?? null;
            if (is_string($state) && preg_match('/^[a-f0-9]{64}$/D', $state)) {
                $attempt = SignInPass::read("state:$provider", $state);
                $path = $attempt['path'];
                $code = $input['code'] ?? null;
                if (!isset($input['error']) && is_string($code) && $code !== '' && strlen($code) <= 8192) {
                    $receipt = OpenIdSignIn::exchange($provider, $code, $attempt, is_string($input['user'] ?? null) ? $input['user'] : null);
                    $result = 'signin='.$receipt;
                }
            }
        } catch (ValidationException) {
            // Stale or already used state. The browser will offer a fresh sign-in.
        } catch (\Throwable $e) {
            // Never report an HTTP exception with the token response, authorization code or client secret.
            report(new \RuntimeException("Web sign-in failed ($provider): ".$e::class.' ['.(int) $e->getCode().']'));
        }

        return redirect()->away(rtrim(config('app.url'), '/').$path.'#'.$result, 303)
            ->header('Cache-Control', 'no-store')->header('Referrer-Policy', 'no-referrer');
    }

    public function finish(Request $request, AuthController $auth): JsonResponse
    {
        $data = $request->validate(['flow' => 'required|string|size:64', 'receipt' => 'required|string|size:64']);
        $attempt = SignInPass::read('browser', hash('sha256', $data['flow']).$data['receipt']);
        $identity = $attempt['identity'];
        abort_unless(in_array($identity['provider'], OpenIdSignIn::available(), true), 404);

        return DB::transaction(function () use ($auth, $identity, $attempt) {
            if ($user = StaffSignIn::linked($identity)) {
                return $auth->loginResponse($user, 'web-'.$identity['provider']);
            }
            // Google proves mailbox ownership for verified Gmail and hosted Workspace accounts.
            // A verified Apple address can start setup, but linking existing staff still needs a code.
            if ($identity['trusted'] && isset($attempt['account'])
                && ($identity['provider'] === 'google' || $attempt['account'] === 'new')) {
                $user = StaffSignIn::confirmed([
                    'email' => $identity['email'], 'identity' => $identity, 'account' => $attempt['account'],
                ]);

                return $user
                    ? $auth->loginResponse($user, 'web-'.$identity['provider'])
                    : $this->reply(StaffSignIn::trial($identity['email'], $identity));
            }

            return $this->reply([
                'step' => 'confirm', 'email' => $identity['email'], 'provider' => $identity['provider'],
                'proof' => SignInPass::issue('connect', $identity),
            ]);
        });
    }

    public function send(Request $request): JsonResponse
    {
        $data = $request->validate(['email' => 'required|email|max:191', 'proof' => 'nullable|string|size:64']);
        $email = strtolower(trim($data['email']));
        $identity = isset($data['proof']) ? SignInPass::read('connect', $data['proof'], false) : null;
        $store = SharedCache::store();
        $key = 'signin:send:'.hash('sha256', $email);
        if (!$store->add($key, true, now()->addMinute())) {
            return $this->reply(['error' => 'wait'], 429);
        }
        $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
        $challenge = SignInPass::issue('code', [
            'email' => $email, 'account' => StaffSignIn::snapshot($email), 'identity' => $identity,
            'proof' => $data['proof'] ?? null, 'hash' => hash_hmac('sha256', $code, config('app.key')),
        ]);
        try {
            Mail::to($email)->queue(new SignInCodeMail($code, $identity['provider'] ?? null));
        } catch (\Throwable $e) {
            $store->forget($key);
            report(new \RuntimeException('Sign-in email could not be queued: '.$e::class));

            return $this->reply(['error' => 'unavailable'], 503);
        }

        return $this->reply(['challenge' => $challenge]);
    }

    public function verify(Request $request, AuthController $auth): JsonResponse
    {
        $data = $request->validate(['challenge' => 'required|string|size:64', 'code' => 'required|string|digits:6']);
        $grant = SignInPass::read('code', $data['challenge'], false);
        $store = SharedCache::store();
        $key = 'signin:attempts:'.hash('sha256', $grant['email']);
        $store->add($key, 0, now()->addMinutes(15));
        if ($store->increment($key) > 5) {
            return $this->reply(['error' => 'locked'], 429);
        }
        if (!hash_equals($grant['hash'], hash_hmac('sha256', $data['code'], config('app.key')))) {
            return $this->reply(['error' => 'invalid'], 422);
        }
        SignInPass::read('code', $data['challenge']);
        if ($grant['proof']) {
            SignInPass::read('connect', $grant['proof']);
            abort_unless(in_array($grant['identity']['provider'], OpenIdSignIn::available(), true), 404);
        }
        $store->forget($key);

        return DB::transaction(function () use ($grant, $auth) {
            if ($user = StaffSignIn::confirmed($grant)) {
                return $auth->loginResponse($user, 'web-code');
            }

            return $this->reply(StaffSignIn::trial($grant['email'], $grant['identity']));
        });
    }

    private function reply(array $data, int $status = 200): JsonResponse
    {
        return response()->json($data, $status, ['Cache-Control' => 'no-store']);
    }
}
