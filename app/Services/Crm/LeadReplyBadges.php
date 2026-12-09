<?php

namespace App\Services\Crm;

use App\Models\Guest;
use App\Models\Inquiry;
use App\Models\User;
use App\Services\Integrations\CrmMail;
use App\Services\Integrations\CrmWhatsApp;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

final class LeadReplyBadges
{
    /**
     * Whose captured correspondence this person may see on this request: the brands whose mailbox is connected
     * (each lead is read through its own brand's), and the brand whose WhatsApp number the bridge holds.
     *
     * @return array{mail: list<int>, whatsapp: int|null}
     */
    public static function channels(User $user): array
    {
        return ['mail' => array_keys(app(CrmMail::class)->readable($user)),
            'whatsapp' => app(CrmWhatsApp::class)->available($user) ? CrmWhatsApp::BRAND : null];
    }

    /** @param Collection<int, Inquiry> $leads */
    public static function attach(Collection $leads, User $user): void
    {
        $organization = app()->bound('current_organization_id') ? (int) app('current_organization_id') : 0;
        // A list of leads asks this on every page. An organisation with no mailbox answers without a query, and
        // WhatsApp is asked about only when a lead of the number's brand is on the page.
        $channels = ['mail' => array_keys(app(CrmMail::class)->readable($user)), 'whatsapp' => null];
        if ($leads->contains(fn (Inquiry $lead): bool => (int) $lead->brand_id === CrmWhatsApp::BRAND) && app(CrmWhatsApp::class)->available($user)) {
            $channels['whatsapp'] = CrmWhatsApp::BRAND;
        }
        $brands = array_values(array_unique(array_filter([...$channels['mail'], $channels['whatsapp']])));
        $eligible = $leads->filter(fn (Inquiry $lead): bool => in_array((int) $lead->brand_id, $brands, true)
            && (int) $lead->organization_id === $organization && $lead->guest !== null);
        if ($eligible->isEmpty()) {
            return;
        }

        $states = DB::table('crm_correspondence_syncs')->where('organization_id', $organization)->whereIn('brand_id', $brands)
            ->whereIn('guest_id', $eligible->pluck('guest_id'))->get(['brand_id', 'guest_id', 'email', 'whatsapp'])
            ->keyBy(fn ($row) => $row->brand_id.':'.$row->guest_id);
        if ($states->isEmpty()) {
            return;
        }
        $projects = LeadProjectSubjects::forGuests($organization, $states->pluck('guest_id')->unique()->all());
        foreach ($eligible as $lead) {
            $row = $states->get($lead->brand_id.':'.$lead->guest_id);
            $siblings = $projects[$lead->guest_id] ?? [];
            if (! $row || ! isset($siblings[$lead->id])) {
                continue;
            }
            $shared = count($siblings) > 1;
            // Each channel is its brand's own: a lead's email is its brand's mailbox, WhatsApp the one number's brand.
            $mailThreads = in_array((int) $lead->brand_id, $channels['mail'], true)
                ? self::mailThreads($row->email, $lead->guest, $shared ? $siblings[$lead->id] : null) : [];
            $wa = (int) $lead->brand_id === $channels['whatsapp'] ? json_decode($row->whatsapp ?? '[]', true) : [];
            $waThreads = ! $shared && ($wa['identity'] ?? null) === LeadCorrespondenceSync::phoneIdentity($lead->guest) ? $wa['threads'] : [];
            $lead->setAttribute('reply_status', array_filter([
                'email' => self::channel($mailThreads), 'whatsapp' => self::channel($waThreads),
            ]) ?: null);
            $latest = [];
            foreach (['email' => $mailThreads, 'whatsapp' => $waThreads] as $channel => $threads) {
                $last = collect($threads)->whereIn('direction', ['inbound', 'outbound'])
                    ->sortByDesc(fn ($row) => strtotime($row['at'] ?? '') ?: 0)->first();
                if (! empty($last['at'])) {
                    $latest[$channel] = ['at' => $last['at'], 'direction' => $last['direction']];
                }
            }
            $lead->setAttribute('latest_correspondence', $latest ?: null);
        }
    }

    /** Annotate only the verified last message of each thread on the currently authorised history page of one brand's mailbox. */
    public static function emailPage(Guest $guest, ?Inquiry $lead, array $page, int $brandId): array
    {
        if ($brandId < 1 || empty($page['connected']) || empty($page['messages'])) {
            return $page;
        }
        $organization = (int) $guest->organization_id;
        $email = DB::table('crm_correspondence_syncs')->where('organization_id', $organization)->where('brand_id', $brandId)
            ->where('guest_id', $guest->id)->value('email');
        if (! $email) {
            return $page;
        }
        $subjects = null;
        if ($lead) {
            $projects = LeadProjectSubjects::forGuests($organization, [$guest->id])[$guest->id] ?? [];
            $subjects = count($projects) === 1 && isset($projects[$lead->id]) ? null : ($projects[$lead->id] ?? []);
        }
        $directions = array_column(self::mailThreads($email, $guest, $subjects), 'direction', 'message_id');
        foreach ($page['messages'] as $i => $message) {
            if (isset($directions[$message['id']]) && (! isset($message['delivery_state']) || in_array($message['delivery_state'], ['sent', 'received'], true))) {
                $page['messages'][$i]['reply_status'] = $directions[$message['id']] === 'inbound' ? 'needs_reply' : 'awaiting_customer';
            }
        }

        return $page;
    }

    public static function mailThreads(?string $encoded, Guest $guest, ?array $subjects): array
    {
        $email = json_decode($encoded ?? '[]', true);
        if (($email['identity'] ?? null) !== LeadCorrespondenceSync::emailIdentity($guest)) {
            return [];
        }
        if ($subjects === null) {
            return $email['threads'] ?? [];
        }
        $allowed = array_map(fn ($subject) => hash('sha256', (string) $subject), array_keys($subjects));

        return array_filter($email['threads'] ?? [], fn ($thread) => in_array($thread['subject_key'] ?? null, $allowed, true));
    }

    private static function channel(array $threads): ?string
    {
        if (in_array('inbound', array_column($threads, 'direction'), true)) {
            return 'needs_reply';
        }

        return in_array('outbound', array_column($threads, 'direction'), true) ? 'awaiting_customer' : null;
    }
}
