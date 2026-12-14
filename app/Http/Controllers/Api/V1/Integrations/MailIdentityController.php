<?php

namespace App\Http\Controllers\Api\V1\Integrations;

use App\Http\Controllers\Controller;
use App\Models\Brand;
use App\Models\Guest;
use App\Scopes\TenantScope;
use App\Services\Crm\MailConnections;
use App\Services\Crm\MailboxCapture;
use App\Services\Integrations\CrmMail;
use App\Services\Integrations\CrmWhatsApp;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;

/**
 * Whether a contact is one of a brand's, for the mail service: before it reads a mailbox for a contact it has
 * not imported, it asks the CRM that the contact exists and holds that address. The contacts feed answers that
 * for its own one brand and takes no brand from a request, on purpose; this answers it for another brand of the
 * same organisation, and only for one whose mailbox is connected through that service (MailConnections). It
 * says an id and an address, nothing else of the contact, and writes nothing.
 */
class MailIdentityController extends Controller
{
    private function organization(Request $request): int
    {
        // The contacts application's own bearer, as for the feed: only its digest is kept here.
        $hash = (string) config('contacts_feed.token_hash');
        $token = $request->bearerToken();
        abort_unless(strlen($hash) === 64 && is_string($token) && strlen($token) >= 32
            && hash_equals($hash, hash('sha256', $token)), 401, 'Feed authentication required.');
        $home = Brand::withoutGlobalScope(TenantScope::class)->find((int) config('contacts_feed.brand_id'));
        abort_unless($home !== null, 403, 'The export brand is unavailable.');
        return (int) $home->organization_id;
    }

    public function whatsapp(Request $request): JsonResponse
    {
        $this->organization($request);
        abort_unless((int) config('contacts_feed.brand_id') === CrmWhatsApp::BRAND, 403);
        $data = $request->validate([
            'permit' => ['required', 'string', 'regex:/^[a-f0-9]{64}$/D'],
            'guest' => ['required', 'string', 'regex:/^[0-9]{1,19}$/D'],
            'phones' => 'required|array|list|max:2',
            'phones.*' => ['required', 'string', 'regex:/^[1-9][0-9]{7,14}$/D'],
        ]);

        return response()->json(['authorized' => CrmWhatsApp::authorized($data['guest'], $data['phones'], $data['permit'])])
            ->header('Cache-Control', 'private, no-store');
    }

    public function lookup(Request $request, MailboxCapture $capture): JsonResponse
    {
        $org = $this->organization($request);
        $data = $request->validate(['permit' => ['required', 'string', 'regex:/^[a-f0-9]{64}$/D'], 'brand' => 'required|integer|min:1',
            'mailbox' => 'nullable|email:rfc|max:320', 'email' => 'required|email:rfc|max:150', 'thread' => ['nullable', 'string', 'regex:/^[a-f0-9]{64}$/D']]);

        return response()->json(['authorized' => $capture->authorized($org, (int) $data['brand'], $data['mailbox'] ?? null,
            $data['email'], $data['thread'] ?? null, $data['permit'])])->header('Cache-Control', 'private, no-store');
    }

    public function __invoke(Request $request, MailConnections $connections, CrmMail $mail): JsonResponse
    {
        $organization = $this->organization($request);
        $data = $request->validate(['guest_id' => 'required|integer|min:1|max:9223372036854775807', 'brand_id' => 'required|integer|min:1|max:9223372036854775807']);
        $brand = (int) $data['brand_id'];
        // Another organisation's brand, a brand with no mailbox and one switched off all answer alike.
        $connection = $connections->active($organization, $brand);
        abort_unless($connection !== null && $connection->driver === MailConnections::NEW_DRIVER, 403, 'This brand has no mailbox connected.');

        $guest = Guest::withoutGlobalScope(TenantScope::class)->where('organization_id', $organization)->find((int) $data['guest_id']);
        $contacts = [];
        if ($guest && $mail->owns($guest, $brand)) {
            $email = strtolower(trim((string) $guest->email));
            $valid = $email !== '' && Validator::make(['email' => $email], ['email' => 'email:rfc|max:320'])->passes();
            $contacts[] = ['external_id' => 'guest:'.$guest->id, 'emails' => $valid ? [$email] : [], 'active' => true];
        }

        return response()->json(['account_id' => 'hexatech:brand:'.$brand, 'contacts' => $contacts])
            ->header('Cache-Control', 'private, no-store')->header('X-Content-Type-Options', 'nosniff');
    }
}
