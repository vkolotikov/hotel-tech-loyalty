<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Controllers\Controller;
use App\Models\Guest;
use App\Models\Inquiry;
use App\Services\Crm\LeadReplyBadges;
use App\Services\Integrations\CrmMail;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * A contact's and a lead's email history, read from the mailbox of the record's own brand (its connection,
 * MailConnections). A brand without a connected mailbox answers `available: false` and the mail service is not asked.
 */
class CrmMailController extends Controller
{
    public function guest(Request $request, Guest $guest, CrmMail $mail): JsonResponse
    {
        $mailboxes = $mail->readable($request->user());
        if (! $mailboxes) {
            return $this->json(['available' => false]);
        }
        // A contact of none of the connected brands is not this page's to read.
        $connection = $mail->forGuest($guest, $mailboxes);
        abort_unless($connection !== null, 404);

        return $this->json(LeadReplyBadges::emailPage($guest, null, $mail->read($guest, $connection, $this->input($request)), (int) $connection->brand_id));
    }

    public function inquiry(Request $request, Inquiry $inquiry, CrmMail $mail): JsonResponse
    {
        $connection = $mail->connection($request->user(), $inquiry->brand_id ? (int) $inquiry->brand_id : null);
        if (! $connection) {
            return $this->json(['available' => false]);
        }
        $guest = Guest::findOrFail($inquiry->guest_id);

        return $this->json(LeadReplyBadges::emailPage($guest, $inquiry, $mail->read($guest, $connection, $this->input($request)), (int) $connection->brand_id));
    }

    private function input(Request $request): array
    {
        $data = $request->validate(['page' => 'sometimes|integer|min:1|max:10000', 'cursor' => 'nullable|string|max:4096', 'message_id' => 'sometimes|uuid']);

        return [...$data, 'action' => $request->isMethod('POST') ? 'refresh' : (isset($data['message_id']) ? 'content' : 'list')];
    }

    private function json(array $data): JsonResponse
    {
        return response()->json($data)->header('Cache-Control', 'private, no-store')->header('X-Content-Type-Options', 'nosniff');
    }
}
