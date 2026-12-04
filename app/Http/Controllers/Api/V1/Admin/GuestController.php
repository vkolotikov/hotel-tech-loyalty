<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Controllers\Controller;
use App\Services\Crm\SalesRecordSearch;
use App\Models\AuditLog;
use App\Models\CustomField;
use App\Models\Guest;
use App\Models\GuestActivity;
use App\Models\GuestImportRun;
use App\Models\GuestSegment;
use App\Models\GuestTag;
use App\Services\CustomFieldService;
use App\Services\GuestMemberLinkService;
use App\Services\XlsxWriter;
use Illuminate\Http\JsonResponse;
use App\Services\Booking\Setup\OwnRows;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\StreamedResponse;

class GuestController extends Controller
{
    public function __construct(
        protected GuestMemberLinkService $linkService,
        protected CustomFieldService $customFields,
    ) {}
    public function index(Request $request): JsonResponse
    {
        $query = Guest::query();
        $this->applyFilters($query, $request);

        $this->orderList($query, $request);

        return response()->json($query->paginate($request->get('per_page', 25)));
    }

    private function orderList(\Illuminate\Database\Eloquent\Builder $query, Request $request): void
    {
        // Whitelist sort + dir — Eloquent's orderBy() does NOT parameter-bind
        // the column name. Without an allowlist, attacker can sort by columns
        // the UI never exposes (passport_no, id_number, custom_data) and use
        // ordering side-channels to oracle-leak schema or row data. See
        // AUDIT-2026-06-13.md high security finding.
        // Real `guests` columns only (2026-11-08): `stays_count` and `last_check_in` are read as the columns that hold
        // them (`total_stays`, `last_stay_date`) instead of failing; `full_name`, `last_activity_at` and
        // `total_revenue` (the CRM's contact list) are allowed.
        $aliases = ['stays_count' => 'total_stays', 'last_check_in' => 'last_stay_date'];
        $allowedSorts = ['created_at','updated_at','first_name','last_name','full_name','email','phone','country','lifecycle_status','importance','total_stays','last_stay_date','last_activity_at','total_revenue','loyalty_tier','owner_name'];
        $asked = $aliases[$request->string('sort')->toString()] ?? $request->string('sort')->toString();
        $sort = in_array($asked, $allowedSorts, true) ? $asked : 'created_at';
        $dir  = $request->get('dir') === 'asc' ? 'asc' : 'desc';
        if ($sort === 'full_name') {
            $name = "LOWER(NULLIF(TRIM(full_name), ''))";
            $query->orderByRaw("{$name} IS NULL")->orderByRaw("{$name} {$dir}");
        } else {
            $query->orderBy($sort, $dir);
        }
        $query->orderBy('id', $dir);
    }

    /**
     * GET /v1/admin/guests/facets — distinct values for filter dropdowns.
     *
     * Returns the values that actually exist in this tenant's guest table
     * for free-form fields (country, nationality, lead_source, owner_name,
     * loyalty_tier). The UI uses these to populate type-ahead pickers in
     * the More filters popover so admins aren't typing blind.
     *
     * Empty / null values are filtered out and results are alphabetically
     * sorted. Capped at 200 distinct per facet to keep the response light.
     */
    public function facets(): JsonResponse
    {
        $extract = function (string $col) {
            return Guest::query()
                ->whereNotNull($col)
                ->where($col, '!=', '')
                ->distinct()
                ->orderBy($col)
                ->limit(200)
                ->pluck($col)
                ->all();
        };

        return response()->json([
            'country'      => $extract('country'),
            'nationality'  => $extract('nationality'),
            'lead_source'  => $extract('lead_source'),
            'owner_name'   => $extract('owner_name'),
            'loyalty_tier' => $extract('loyalty_tier'),
            // CRM round 5 (2026-11-12): the guest types the contacts hold, for the CRM's Type filter.
            'guest_type'   => $extract('guest_type'),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $v = $request->validate([
            'salutation'         => 'nullable|string|max:20',
            'first_name'         => 'nullable|string|max:100',
            'last_name'          => 'nullable|string|max:100',
            'full_name'          => 'required|string|max:200',
            'email'              => 'nullable|email|max:150',
            'phone'              => 'nullable|string|max:50',
            'mobile'             => 'nullable|string|max:50',
            'company'            => 'nullable|string|max:200',
            'position_title'     => 'nullable|string|max:100',
            'guest_type'         => 'nullable|string|max:30',
            'nationality'        => 'nullable|string|max:100',
            'country'            => 'nullable|string|max:100',
            'city'               => 'nullable|string|max:100',
            'address'            => 'nullable|string',
            'postal_code'        => 'nullable|string|max:20',
            'date_of_birth'      => 'nullable|date',
            'passport_no'        => 'nullable|string|max:50',
            'id_number'          => 'nullable|string|max:50',
            'vip_level'          => 'nullable|string|max:30',
            'loyalty_tier'       => 'nullable|string|max:30',
            'loyalty_id'         => 'nullable|string|max:50',
            'preferred_language' => 'nullable|string|max:30',
            'preferred_room_type'=> 'nullable|string|max:100',
            'preferred_floor'    => 'nullable|string|max:20',
            'dietary_preferences'=> 'nullable|string',
            'special_needs'      => 'nullable|string',
            'email_consent'      => 'nullable|boolean',
            'marketing_consent'  => 'nullable|boolean',
            'lead_source'        => 'nullable|string|max:100',
            'owner_name'         => 'nullable|string|max:150',
            'lifecycle_status'   => 'nullable|string|max:50',
            'importance'         => 'nullable|string|max:30',
            'member_id'          => ['nullable', 'integer', OwnRows::rule('loyalty_members')],
            'notes'              => 'nullable|string',
            'custom_data'        => 'nullable|array',
        ]);

        if (!empty($v['email'])) $v['email_key'] = Guest::normalizeEmailKey($v['email']);
        if (!empty($v['phone'])) $v['phone_key'] = Guest::normalizePhoneKey($v['phone']);

        // CRM Phase 7 — sanitize against the active custom-field schema.
        $v['custom_data'] = $this->customFields->validate('guest', $v['custom_data'] ?? null);

        // Strip nulls so DB column defaults (e.g. guest_type='Individual',
        // vip_level='Standard') apply instead of Postgres rejecting explicit
        // nulls against NOT NULL columns. The frontend sends undefined fields
        // as null, which is fine for nullable columns but breaks the ones that
        // have a default-but-not-null constraint.
        $v = array_filter($v, fn($val) => $val !== null);

        try {
            $guest = Guest::create($v);
        } catch (\Throwable $e) {
            \Log::error('Guest store failed', [
                'error'      => $e->getMessage(),
                'org_bound'  => app()->bound('current_organization_id'),
                'org_id'     => app()->bound('current_organization_id') ? app('current_organization_id') : null,
                'fields'     => array_keys($v),
            ]);
            return response()->json([
                'message' => 'Failed to create guest: ' . $e->getMessage(),
            ], 500);
        }

        try {
            // Ensure this guest also has a Bronze membership — every contact
            // is a member from the moment they enter the system.
            $this->linkService->ensureMemberForGuest($guest);
        } catch (\Throwable $e) {
            // Linking is best-effort — don't fail guest creation if matching fails.
            \Log::warning('Guest member linking failed', ['guest_id' => $guest->id, 'error' => $e->getMessage()]);
        }

        return response()->json($guest->fresh(), 201);
    }

    /**
     * The id a route handed over, as a number a contact could have — or null.
     *
     * These routes take the id as written in the address. Typed `int`, anything else there was a TypeError before
     * the method began: `guests/abc/inquiries`, `guests/undefined/delete-impact` (a screen that asked before it had
     * its contact) and an id too long for an integer all answered 500 (2026-12-03). Up to 18 digits always fits; a
     * 19-digit id is no contact of anybody's. `PUT guests/{guest}` has its own guard (ValidateCrmRecordId).
     */
    private static function contactId(mixed $id): ?int
    {
        if (is_int($id)) {
            return $id > 0 ? $id : null;
        }

        return is_string($id) && preg_match('/\A[0-9]{1,18}\z/', $id) && (int) $id > 0 ? (int) $id : null;
    }

    private static function invalidId(): JsonResponse
    {
        return response()->json(['message' => 'Invalid guest ID.'], 404);
    }

    public function show(mixed $id): JsonResponse
    {
        $id = self::contactId($id);
        if ($id === null) {
            return self::invalidId();
        }

        $guest = Guest::find($id);

        if (!$guest) {
            // Diagnose: does the row exist at all (cross-tenant)?
            $exists = Guest::withoutGlobalScopes()->where('id', $id)->exists();
            \Log::warning('Guest show 404', [
                'id' => $id,
                'exists_cross_tenant' => $exists,
                'current_org' => app()->bound('current_organization_id') ? app('current_organization_id') : null,
            ]);
            return response()->json([
                'message' => $exists
                    ? 'Guest belongs to a different organization.'
                    : 'Guest not found.',
            ], 404);
        }

        try {
            $guest->load([
                'inquiries'    => fn($q) => $q->with('property:id,name,code')->latest()->limit(20),
                'reservations' => fn($q) => $q->with('property:id,name,code')->latest('check_in')->limit(20),
                'activities'   => fn($q) => $q->latest()->limit(30),
                'tags',
                'member.tier',
            ]);
        } catch (\Throwable $e) {
            \Log::error('Guest show load failed', ['id' => $id, 'error' => $e->getMessage()]);
            // Still return the base guest record so the page can render
        }

        return response()->json($guest);
    }

    public function inquiries(mixed $id): JsonResponse
    {
        $id = self::contactId($id);
        if ($id === null) {
            return self::invalidId();
        }

        $guest = Guest::find($id);
        if (!$guest) return response()->json(['data' => []]);
        $rows = $guest->inquiries()->with('property:id,name,code')->latest()->limit(50)->get();
        return response()->json(['data' => $rows]);
    }

    public function reservations(mixed $id): JsonResponse
    {
        $id = self::contactId($id);
        if ($id === null) {
            return self::invalidId();
        }

        $guest = Guest::find($id);
        if (!$guest) return response()->json(['data' => []]);
        $rows = $guest->reservations()->with('property:id,name,code')->latest('check_in')->limit(50)->get();
        return response()->json(['data' => $rows]);
    }

    public function activities(mixed $id): JsonResponse
    {
        $id = self::contactId($id);
        if ($id === null) {
            return self::invalidId();
        }

        $guest = Guest::find($id);
        if (!$guest) return response()->json(['data' => []]);
        $rows = $guest->activities()->latest()->limit(100)->get();
        return response()->json(['data' => $rows]);
    }

    public function update(Request $request, int $id): JsonResponse
    {
        // Explicit lookup so the cross-tenant case returns a clear error rather
        // than a silent 404 from route model binding under TenantScope.
        $guest = Guest::find($id);
        if (!$guest) {
            $exists = Guest::withoutGlobalScopes()->where('id', $id)->exists();
            return response()->json([
                'message' => $exists ? 'Guest belongs to a different organization.' : 'Guest not found.',
            ], 404);
        }

        $v = $request->validate([
            'salutation'         => 'nullable|string|max:20',
            'first_name'         => 'nullable|string|max:100',
            'last_name'          => 'nullable|string|max:100',
            'full_name'          => 'sometimes|string|max:200',
            'email'              => 'nullable|email|max:150',
            'phone'              => 'nullable|string|max:50',
            'mobile'             => 'nullable|string|max:50',
            'company'            => 'nullable|string|max:200',
            'position_title'     => 'nullable|string|max:100',
            'guest_type'         => 'nullable|string|max:30',
            'nationality'        => 'nullable|string|max:100',
            'country'            => 'nullable|string|max:100',
            'city'               => 'nullable|string|max:100',
            'address'            => 'nullable|string',
            'postal_code'        => 'nullable|string|max:20',
            'date_of_birth'      => 'nullable|date',
            'passport_no'        => 'nullable|string|max:50',
            'id_number'          => 'nullable|string|max:50',
            'vip_level'          => 'nullable|string|max:30',
            'loyalty_tier'       => 'nullable|string|max:30',
            'loyalty_id'         => 'nullable|string|max:50',
            'preferred_language' => 'nullable|string|max:30',
            'preferred_room_type'=> 'nullable|string|max:100',
            'preferred_floor'    => 'nullable|string|max:20',
            'dietary_preferences'=> 'nullable|string',
            'special_needs'      => 'nullable|string',
            'email_consent'      => 'nullable|boolean',
            'marketing_consent'  => 'nullable|boolean',
            'lead_source'        => 'nullable|string|max:100',
            'owner_name'         => 'nullable|string|max:150',
            'lifecycle_status'   => 'nullable|string|max:50',
            'importance'         => 'nullable|string|max:30',
            'member_id'          => ['nullable', 'integer', OwnRows::rule('loyalty_members')],
            'notes'              => 'nullable|string',
            'custom_data'        => 'nullable|array',
        ]);

        if (isset($v['email'])) $v['email_key'] = Guest::normalizeEmailKey($v['email']);
        if (isset($v['phone'])) $v['phone_key'] = Guest::normalizePhoneKey($v['phone']);

        // CRM Phase 7 — sanitize custom fields. Capture before array_filter
        // so an explicit empty/null custom_data still goes through the
        // validator (allows the user to clear all custom values).
        $hasCustom = array_key_exists('custom_data', $v);
        // A value of a field the organisation switched off or deleted is kept (2026-11-12): it comes back with the field.
        $custom = $hasCustom
            ? $this->customFields->keepUnlisted('guest', $guest->getAttribute('custom_data'), $this->customFields->validate('guest', $v['custom_data']))
            : null;

        // Strip nulls so DB column defaults (guest_type, vip_level,
        // lifecycle_status, importance, etc.) aren't violated and existing
        // values aren't wiped by an empty edit form field.
        $v = array_filter($v, fn($val) => $val !== null);
        if ($hasCustom) $v['custom_data'] = $custom;

        // A field sent as JSON `null` clears it (2026-11-08) — only a column that may be empty. An empty string is
        // still ignored (the full admin's inline editors send '' and rely on that); the framework turns '' into null,
        // so the request body as sent tells the two apart.
        foreach ($this->fieldsSentAsNull($request, array_keys($request->all())) as $field) {
            $v[$field] = null;
            if ($field === 'email') $v['email_key'] = null;
            if ($field === 'phone') $v['phone_key'] = null;
        }

        try {
            $guest->update($v);
        } catch (\Throwable $e) {
            \Log::error('Guest update failed', ['id' => $id, 'error' => $e->getMessage()]);
            return response()->json(['message' => 'Failed to update guest: ' . $e->getMessage()], 500);
        }

        if (!empty($v['email'])) {
            try { $this->linkService->linkGuestToMember($guest->fresh()); }
            catch (\Throwable $e) { \Log::warning('Guest member relink failed', ['id' => $id, 'error' => $e->getMessage()]); }
        }
        return response()->json($guest->fresh());
    }

    /**
     * The fields of this update a person cleared: present in the JSON body as `null` (not `''`, not left out), and
     * empty-able. Never the NOT NULL columns, nor `member_id` (a member link is changed through the link service) or
     * `custom_data` (its own validator decides).
     *
     * @param list<string> $present
     * @return list<string>
     */
    private function fieldsSentAsNull(Request $request, array $present): array
    {
        if (!$request->isJson()) {
            return [];
        }
        $sent = json_decode((string) $request->getContent(), true);
        if (!is_array($sent)) {
            return [];
        }

        return array_values(array_filter($present, fn (string $field) => in_array($field, self::CLEARABLE_FIELDS, true)
            && array_key_exists($field, $sent)
            && $sent[$field] === null));
    }

    /** The update's fields whose `guests` column may be empty (guest_type, vip_level, the consents, lifecycle_status, importance and full_name may not). */
    private const CLEARABLE_FIELDS = [
        'salutation', 'first_name', 'last_name', 'email', 'phone', 'mobile', 'company', 'position_title',
        'nationality', 'country', 'city', 'address', 'postal_code', 'date_of_birth', 'passport_no', 'id_number',
        'loyalty_tier', 'loyalty_id', 'preferred_language', 'preferred_room_type', 'preferred_floor',
        'dietary_preferences', 'special_needs', 'lead_source', 'owner_name', 'notes',
    ];

    public function destroy(mixed $id): JsonResponse
    {
        $id = self::contactId($id);
        if ($id === null) {
            return self::invalidId();
        }

        $guest = Guest::find($id);
        if (!$guest) {
            $exists = Guest::withoutGlobalScopes()->where('id', $id)->exists();
            return response()->json([
                'message' => $exists ? 'Guest belongs to a different organization.' : 'Guest not found.',
            ], 404);
        }

        try {
            $guest->delete();
        } catch (\Throwable $e) {
            \Log::error('Guest destroy failed', ['id' => $id, 'error' => $e->getMessage()]);
            return response()->json(['message' => 'Failed to delete guest: ' . $e->getMessage()], 500);
        }
        return response()->json(['message' => 'Guest deleted']);
    }

    /**
     * GET /v1/admin/guests/{id}/delete-impact — blast-radius preview
     * for the confirm-delete modal. What the database really does when the contact goes (2026-11-08, read from the
     * foreign keys): its leads, reservations and timeline entries are DELETED with it (cascade on `guest_id`), and with
     * the leads their tasks, notes and attachments (cascade on `inquiry_id`); chats linked to those leads stay in the
     * inbox, unlinked (`chat_conversations.inquiry_id` set null), as do bookings and reviews that named the contact;
     * the loyalty member it is linked to is not touched; a venue booking that names the contact blocks the delete
     * (`venue_bookings.guest_id` has no delete rule). The counts keep their keys; `removes`, `kept` and `blocked` say
     * the rest.
     */
    public function deleteImpact(mixed $id): JsonResponse
    {
        $id = self::contactId($id);
        if ($id === null) {
            return self::invalidId();
        }

        $guest = Guest::find($id);
        if (!$guest) {
            $exists = Guest::withoutGlobalScopes()->where('id', $id)->exists();
            return response()->json([
                'message' => $exists ? 'Guest belongs to a different organization.' : 'Guest not found.',
            ], 404);
        }

        $inquiries    = $guest->inquiries()->count();
        $reservations = $guest->reservations()->count();
        $activities   = $guest->activities()->count();
        $leadIds      = $guest->inquiries()->select('id');
        $leadTasks    = \Illuminate\Support\Facades\Schema::hasTable('tasks')
            ? \App\Models\Task::whereIn('inquiry_id', $leadIds)->count() : 0;
        $leadChats    = \App\Models\ChatConversation::whereIn('inquiry_id', $guest->inquiries()->select('id'))->count();
        $venueBookings = \Illuminate\Support\Facades\Schema::hasTable('venue_bookings')
            ? \Illuminate\Support\Facades\DB::table('venue_bookings')->where('guest_id', $guest->id)->count() : 0;

        $warnings = [];
        if ($venueBookings > 0) {
            $warnings[] = "This customer is named on {$venueBookings} venue booking(s) — the delete is refused until they name someone else or are removed.";
        }
        if ($inquiries + $reservations + $activities > 0) {
            $warnings[] = "Deleting also deletes this customer's {$inquiries} lead(s) (with their {$leadTasks} task(s), notes and attachments), "
                . "{$reservations} reservation(s) and {$activities} timeline entr" . ($activities === 1 ? 'y' : 'ies') . '. This cannot be undone.';
        }
        if ($reservations > 0 && $guest->reservations()->where('status', 'Confirmed')->exists()) {
            $warnings[] = 'This customer has confirmed reservation(s) — deleting removes them too.';
        }
        if ($leadChats > 0) {
            $warnings[] = "{$leadChats} chat(s) stay in the inbox, no longer linked to a lead.";
        }
        if ($guest->member_id) {
            $warnings[] = "Linked to loyalty member #{$guest->member_id} — the member is not removed; only this customer record goes.";
        }

        return response()->json([
            'inquiries'      => $inquiries,
            'reservations'   => $reservations,
            'activities'     => $activities,
            'lead_tasks'     => $leadTasks,
            'chats'          => $leadChats,
            'venue_bookings' => $venueBookings,
            'member_id'      => $guest->member_id,
            // What the delete takes with it, what stays (unlinked), and whether the database refuses it.
            'removes'        => ['inquiries', 'reservations', 'activities', 'lead_tasks'],
            'kept'           => ['chats', 'member'],
            'blocked'        => $venueBookings > 0,
            'warnings'       => $warnings,
        ]);
    }

    public function backfillLinks(): JsonResponse
    {
        $result = $this->linkService->backfillAll();
        return response()->json([
            'message' => "Backfill complete: {$result['linked']} of {$result['checked']} guests linked to members.",
            ...$result,
        ]);
    }

    public function addActivity(Request $request, Guest $guest): JsonResponse
    {
        $v = $request->validate([
            'type'         => 'required|string|max:50',
            'description'  => 'required|string',
            'performed_by' => 'nullable|string|max:150',
        ]);

        $activity = $guest->activities()->create($v);
        $guest->update(['last_activity_at' => now()]);
        return response()->json($activity, 201);
    }

    public function tags(): JsonResponse
    {
        return response()->json(GuestTag::orderBy('name')->get());
    }

    public function storeTag(Request $request): JsonResponse
    {
        // A tag's name is unique within the organisation (2026-11-08), as the (organization_id, name) index says;
        // another organisation's tag of the same name is no clash.
        $orgId = (int) $request->user()->organization_id;
        $v = $request->validate([
            'name'  => ['required', 'string', 'max:80', Rule::unique('guest_tags', 'name')->where('organization_id', $orgId)],
            'color' => 'nullable|string|max:7',
        ]);
        return response()->json(GuestTag::create($v), 201);
    }

    public function destroyTag(GuestTag $tag): JsonResponse
    {
        $tag->delete();
        return response()->json(['message' => 'Tag deleted']);
    }

    public function syncTags(Request $request, Guest $guest): JsonResponse
    {
        // Only this organisation's tags (2026-11-08): `exists:guest_tags,id` took any organisation's.
        $v = $request->validate([
            'tag_ids'   => 'array',
            'tag_ids.*' => ['integer', Rule::exists('guest_tags', 'id')->where('organization_id', (int) $request->user()->organization_id)],
        ]);
        $guest->tags()->sync($v['tag_ids'] ?? []);
        return response()->json($guest->tags);
    }

    public function segments(): JsonResponse
    {
        return response()->json(GuestSegment::orderBy('name')->get());
    }

    public function storeSegment(Request $request): JsonResponse
    {
        $v = $request->validate(['name' => 'required|string|max:120', 'filters' => 'required|array']);
        return response()->json(GuestSegment::create($v), 201);
    }

    public function destroySegment(GuestSegment $segment): JsonResponse
    {
        $segment->delete();
        return response()->json(['message' => 'Segment deleted']);
    }

    public function bulkUpdate(Request $request): JsonResponse
    {
        $allowedFields = [
            'vip_level', 'segment', 'status', 'language', 'nationality',
            'notes', 'salutation', 'company', 'lifecycle_status',
            'importance', 'owner_name', 'guest_type',
        ];

        $v = $request->validate([
            'ids'    => 'required|array|min:1|max:500',
            'ids.*'  => ['integer', OwnRows::rule('guests')],
            'fields' => 'required|array',
        ]);

        // Strip any fields not in the whitelist to prevent tenant escape / PII manipulation
        $safeFields = array_intersect_key($v['fields'], array_flip($allowedFields));
        if (empty($safeFields)) {
            return response()->json(['error' => 'No valid fields provided'], 422);
        }

        Guest::whereIn('id', $v['ids'])->update($safeFields);

        // Compliance: every bulk PII rewrite leaves a forensic trail.
        // GDPR Art. 30 requires a record of processing — without this
        // a malicious or compromised admin can mass-edit notes / owner_name
        // / lifecycle_status on hundreds of customers and the only signal
        // is downstream confusion. See AUDIT-2026-06-13.md observability
        // finding (bulk-delete/bulk-update no audit log).
        AuditLog::create([
            'organization_id' => $request->user()?->organization_id,
            'user_id'         => $request->user()?->id,
            'action'          => 'guest.bulk_update',
            'subject_type'    => 'guest',
            'subject_id'      => null,
            'new_values'      => [
                'ids'    => $v['ids'],
                'count'  => count($v['ids']),
                'fields' => array_keys($safeFields),
            ],
            'ip_address'      => $request->ip(),
            'description'     => 'Bulk-updated ' . count($v['ids']) . ' guest(s)',
        ]);

        return response()->json(['updated' => count($v['ids'])]);
    }

    /**
     * POST /v1/admin/guests/bulk-delete — soft-bulk-delete by ids.
     *
     * Capped at 500 ids per call to bound the blast radius of an accidental
     * bulk-select-all on a large dataset. The TenantScope global scope on
     * the Guest model means we can't delete cross-org rows even if a staff
     * member sent foreign ids.
     */
    public function bulkDelete(Request $request): JsonResponse
    {
        $v = $request->validate([
            'ids'   => 'required|array|min:1|max:500',
            'ids.*' => ['integer', OwnRows::rule('guests')],
        ]);

        $deleted = Guest::whereIn('id', $v['ids'])->delete();

        // GDPR Art. 17 + Art. 30 — record-of-erasure obligation. Without
        // this row, a hard-delete of hundreds of customer records leaves
        // zero forensic trail. See AUDIT-2026-06-13.md observability
        // finding (bulk-delete no audit log).
        AuditLog::create([
            'organization_id' => $request->user()?->organization_id,
            'user_id'         => $request->user()?->id,
            'action'          => 'guest.bulk_delete',
            'subject_type'    => 'guest',
            'subject_id'      => null,
            'new_values'      => [
                'ids'     => $v['ids'],
                'deleted' => $deleted,
            ],
            'ip_address'      => $request->ip(),
            'description'     => "Bulk-deleted {$deleted} guest(s)",
        ]);

        return response()->json(['deleted' => $deleted]);
    }

    /**
     * GET /v1/admin/guests/export — download the filtered customer list.
     *
     * Default output is a styled .xlsx workbook (frozen header,
     * autofilter, brand header row, zebra rows, money/number formats);
     * `?format=csv` keeps a plain-CSV shape for imports into other
     * tools. The column map now carries the full CRM profile — job
     * title, lifecycle/importance/owner, address block, birthday,
     * language, consent flags, ADR + first-stay/last-activity dates
     * and every active guest custom field. Passport / ID stay out on
     * purpose (they're $hidden on the model for a reason).
     */
    public function export(Request $request): StreamedResponse|BinaryFileResponse
    {
        $query = Guest::query();
        $this->applyFilters($query, $request);
        if ($request->filled('sort')) {
            $this->orderList($query, $request);
        } else {
            $query->orderBy('full_name')->orderBy('id');
        }

        $customFields = CustomField::where('entity', 'guest')
            ->where('is_active', true)
            ->orderBy('sort_order')
            ->get();

        $columns = [
            ['header' => 'ID',                'width' => 7,  'type' => 'number'],
            ['header' => 'Created',           'width' => 11],
            ['header' => 'Salutation',        'width' => 10],
            ['header' => 'Full Name',         'width' => 22],
            ['header' => 'Email',             'width' => 26],
            ['header' => 'Phone',             'width' => 16],
            ['header' => 'Mobile',            'width' => 16],
            ['header' => 'Company',           'width' => 20],
            ['header' => 'Job Title',         'width' => 16],
            ['header' => 'Guest Type',        'width' => 12],
            ['header' => 'Lifecycle',         'width' => 12],
            ['header' => 'Importance',        'width' => 11],
            ['header' => 'Owner',             'width' => 15],
            ['header' => 'Lead Source',       'width' => 14],
            ['header' => 'Nationality',       'width' => 12],
            ['header' => 'Country',           'width' => 12],
            ['header' => 'City',              'width' => 14],
            ['header' => 'Address',           'width' => 24],
            ['header' => 'Postal Code',       'width' => 11],
            ['header' => 'Date of Birth',     'width' => 12],
            ['header' => 'Language',          'width' => 10],
            ['header' => 'VIP Level',         'width' => 10],
            ['header' => 'Loyalty Tier',      'width' => 12],
            ['header' => 'Total Stays',       'width' => 10, 'type' => 'number'],
            ['header' => 'Total Nights',      'width' => 11, 'type' => 'number'],
            ['header' => 'Total Revenue',     'width' => 13, 'type' => 'money'],
            ['header' => 'Avg Daily Rate',    'width' => 13, 'type' => 'money'],
            ['header' => 'First Stay',        'width' => 11],
            ['header' => 'Last Stay',         'width' => 11],
            ['header' => 'Last Activity',     'width' => 12],
            ['header' => 'Email Consent',     'width' => 12],
            ['header' => 'Marketing Consent', 'width' => 15],
            ['header' => 'Notes',             'width' => 34, 'type' => 'wrap'],
        ];
        foreach ($customFields as $cf) {
            $columns[] = [
                'header' => $cf->label,
                'width'  => 16,
                'type'   => $cf->type === 'number' ? 'number' : 'text',
            ];
        }

        $mapRow = function (Guest $g) use ($customFields) {
            $row = [
                $g->id, $g->created_at?->toDateString(), $g->salutation, $g->full_name,
                $g->email, $g->phone, $g->mobile, $g->company, $g->position_title,
                $g->guest_type, $g->lifecycle_status, $g->importance, $g->owner_name,
                $g->lead_source, $g->nationality, $g->country, $g->city,
                $g->address, $g->postal_code, $g->date_of_birth?->toDateString(),
                $g->preferred_language, $g->vip_level, $g->loyalty_tier,
                $g->total_stays, $g->total_nights, $g->total_revenue, $g->avg_daily_rate,
                $g->first_stay_date?->toDateString(), $g->last_stay_date?->toDateString(),
                $g->last_activity_at?->toDateString(),
                $g->email_consent ? 'Yes' : 'No', $g->marketing_consent ? 'Yes' : 'No',
                $g->notes,
            ];
            foreach ($customFields as $cf) {
                $row[] = $this->customFields->exportValue($g->custom_data, $cf);
            }
            return $row;
        };

        $stamp = date('Y-m-d');

        if ($request->get('format') === 'csv') {
            return response()->streamDownload(function () use ($query, $columns, $mapRow) {
                $out = fopen('php://output', 'w');
                fwrite($out, "\xEF\xBB\xBF");
                fputcsv($out, array_column($columns, 'header'));
                $query->chunk(500, function ($guests) use ($out, $mapRow) {
                    foreach ($guests as $g) fputcsv($out, $mapRow($g));
                });
                fclose($out);
            }, "customers-{$stamp}.csv", ['Content-Type' => 'text/csv']);
        }

        $xlsx = new XlsxWriter('Customers');
        $xlsx->setColumns($columns);
        $query->chunk(500, function ($guests) use ($xlsx, $mapRow) {
            foreach ($guests as $g) $xlsx->addRow($mapRow($g));
        });

        return response()->download($xlsx->toTempFile(), "customers-{$stamp}.xlsx", [
            'Content-Type' => XlsxWriter::MIME,
        ])->deleteFileAfterSend(true);
    }

    /**
     * `date_from` / `date_to` are the venue's calendar days (2026-11-12, as the leads' since 2026-11-08; before, UTC's): a
     * contact added at 00:30 in Riga on the 8th is the 8th's, and `date_to` takes the whole of its day. A value that is
     * not a `Y-m-d` day is ignored.
     */
    private function addedOnVenueDays($query, Request $request): void
    {
        $orgId = app()->bound('current_organization_id') ? (int) app('current_organization_id') : (int) $request->user()?->organization_id;
        $zone = \App\Services\Appointments\VenueClock::zone($orgId);
        $day = function ($value) use ($zone): ?\Carbon\CarbonImmutable {
            if (!is_string($value) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $value)) {
                return null;
            }
            $at = \Carbon\CarbonImmutable::createFromFormat('!Y-m-d', $value, $zone);

            return $at && $at->format('Y-m-d') === $value ? $at : null;
        };
        if ($from = $day($request->get('date_from'))) {
            $query->where('created_at', '>=', $from->utc());
        }
        if ($to = $day($request->get('date_to'))) {
            $query->where('created_at', '<', $to->addDay()->utc());
        }
    }

    private function applyFilters($query, Request $request): void
    {
        $search = trim($request->string('search')->toString());
        if ($search !== '') SalesRecordSearch::people($query, $search, includeNationality: true);
        if ($v = $request->get('country'))          $query->where('country', $v);
        if ($v = $request->get('nationality'))      $query->where('nationality', $v);
        if ($v = $request->get('guest_type'))        $query->where('guest_type', $v);
        if ($v = $request->get('vip_level'))         $query->where('vip_level', $v);
        if ($v = $request->get('lifecycle_status'))   $query->where('lifecycle_status', $v);
        if ($v = $request->get('importance'))         $query->where('importance', $v);
        if ($v = $request->get('lead_source'))        $query->where('lead_source', $v);
        if ($v = $request->get('owner_name'))         $query->where('owner_name', $v);
        if ($v = $request->get('loyalty_tier'))       $query->where('loyalty_tier', $v);
        // An email or a phone that is there (2026-11-12): an empty one is none, and a mobile is a phone too, as the leads'
        // `has_phone` reads it.
        if ($request->get('has_email'))               $query->whereNotNull('email')->where('email', '!=', '');
        if ($request->get('has_phone')) {
            $query->where(fn ($q) => $q->where(fn ($p) => $p->whereNotNull('phone')->where('phone', '!=', ''))
                ->orWhere(fn ($m) => $m->whereNotNull('mobile')->where('mobile', '!=', '')));
        }
        if ($v = $request->get('min_stays'))          $query->where('total_stays', '>=', $v);
        $this->addedOnVenueDays($query, $request);
        if ($v = $request->get('tag_ids')) {
            $ids = is_array($v) ? $v : explode(',', $v);
            $query->whereHas('tags', fn($q) => $q->whereIn('guest_tags.id', $ids));
        }
        // `company` filter — case-insensitive partial match. Used by the
        // Companies cross-link banner on /customers?company=Acme%20Ltd
        // so admins can pivot from a company row into "all customers
        // who work there".
        // 2026-11-12 (the CRM's company People): a lower-case LIKE, the same on PostgreSQL and SQLite, its own % and _ taken
        // as written.
        if ($v = $request->get('company')) {
            $needle = '%' . addcslashes(mb_strtolower((string) $v), '%_\\') . '%';
            $query->whereRaw("LOWER(company) LIKE ? ESCAPE '\\'", [$needle]);
        }
        // `ids` filter — used by bulk export to write only the selected
        // rows to CSV. Accepts either an array or a comma-separated list.
        if ($v = $request->get('ids')) {
            $ids = is_array($v) ? $v : explode(',', $v);
            $ids = array_filter(array_map('intval', $ids));
            if (!empty($ids)) $query->whereIn('id', $ids);
        }
    }
}
