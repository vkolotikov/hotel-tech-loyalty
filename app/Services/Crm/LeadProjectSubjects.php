<?php

namespace App\Services\Crm;

use App\Services\Integrations\CrmMail;
use Illuminate\Support\Facades\DB;

final class LeadProjectSubjects
{
    /** Each opportunity's exclusive subjects, including sibling opportunities across brands when checking ambiguity. */
    public static function forGuests(int $organization, array $guests): array
    {
        [$result, $owners] = self::recorded($organization, $guests);
        foreach ($owners as $guest => $subjects) {
            foreach ($subjects as $subject => $leads) {
                $id = array_key_first($leads);
                if ($id && count($leads) === 1) {
                    $result[$guest][$id][$subject] = true;
                }
            }
        }

        return $result;
    }

    /**
     * The subjects the assistant of one opportunity is not shown: those another opportunity of the same contact has
     * on record, alone or together with this one. Null: the contact has one opportunity and nothing is held back.
     *
     * A thread no opportunity recorded is the contact's own, and each of their opportunities' assistants reads it,
     * as the assistant of a contact with one opportunity reads all of theirs. Read the other way round ("only what
     * this opportunity recorded"), a team that answers from its mailbox and logs no email in the CRM lost everything
     * the moment a second record appeared (the final check of 2026-12-07: an enquiry by email that became an order
     * through the builder — the mailbox held twenty messages, both records' assistants were handed none, and the
     * draft asked a customer who had paid how many cards they wanted). The reply badges, the team's threads and the
     * value read from a message keep `forGuests`: they count, and a thread counted on two records is counted twice.
     *
     * @return array<string, true>|null
     */
    public static function heldBackFrom(int $organization, int $guest, int $lead): ?array
    {
        [$result, $owners] = self::recorded($organization, [$guest]);
        if (count($result[$guest] ?? []) < 2) {
            return null;
        }
        $held = [];
        foreach ($owners[$guest] ?? [] as $subject => $leads) {
            if (array_keys($leads) !== [$lead]) {
                $held[$subject] = true;
            }
        }

        return $held;
    }

    /**
     * Every opportunity of these contacts, and for contacts with several: which opportunities logged an email under
     * each subject (0 stands for a log that is not its opportunity's brand's, which makes the subject nobody's).
     *
     * @return array{0: array<int, array<int, array<string, true>>>, 1: array<int, array<string, array<int, true>>>}
     */
    private static function recorded(int $organization, array $guests): array
    {
        $projects = DB::table('inquiries')->where('organization_id', $organization)->whereIn('guest_id', $guests)
            ->get(['id', 'guest_id', 'brand_id'])->keyBy('id');
        $result = [];
        foreach ($projects as $project) {
            $result[$project->guest_id][$project->id] = [];
        }

        $shared = array_filter($result, fn (array $leads): bool => count($leads) > 1);
        if (! $shared) {
            return [$result, []];
        }
        $ids = $projects->whereIn('guest_id', array_keys($shared))->keys();
        $rows = DB::table('activities')->where('organization_id', $organization)->where('type', 'email')
            ->whereIn('inquiry_id', $ids)->whereNotNull('subject')->distinct()->get(['inquiry_id', 'brand_id', 'subject']);
        $owners = [];
        foreach ($rows as $row) {
            $lead = $projects[$row->inquiry_id];
            $subject = CrmMail::threadSubject(['subject' => $row->subject]);
            if ($subject === '') {
                continue;
            }
            $valid = $row->brand_id === null || (int) $row->brand_id === (int) $lead->brand_id;
            $owners[$lead->guest_id][$subject][$valid ? $lead->id : 0] = true;
        }

        return [$result, $owners];
    }
}
