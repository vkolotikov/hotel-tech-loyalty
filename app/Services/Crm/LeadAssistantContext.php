<?php

namespace App\Services\Crm;

use App\Models\Activity;
use App\Models\Brand;
use App\Models\ChatConversation;
use App\Models\ChatbotBehaviorConfig;
use App\Models\ChatMessage;
use App\Models\GuestBusinessProfile;
use App\Models\Inquiry;
use App\Models\Organization;
use App\Models\PipelineStage;
use App\Models\User;
use App\Models\Visitor;
use App\Services\Integrations\CrmMail;
use App\Services\Integrations\CrmWhatsApp;
use App\Services\KnowledgeService;
use App\Services\Portal\PortalBootstrap;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Log;

final class LeadAssistantContext
{
    public function __construct(
        private readonly SalesProfile $profiles,
        private readonly CrmMail $mail,
        private readonly CrmWhatsApp $whatsapp,
        private readonly KnowledgeService $knowledge,
        private readonly EmailSearchPlanner $planner,
    ) {}

    public function collect(Inquiry $lead, Brand $brand, Organization $org, User $user, array $strategies, string $mode, string $focus = '',
        string $feature = 'crm_sales_assistant'): array
    {
        $guest = $lead->guest;
        $account = $lead->corporateAccount;
        $stage = $lead->pipelineStage;
        $customer = $guest ? GuestBusinessProfile::find($guest->id) : null;
        $behavior = ChatbotBehaviorConfig::getForOrg((int) $org->id, (int) $brand->id);
        $profile = $this->profiles->data($org, $brand, $behavior);
        $activities = $this->activities($lead, $brand);
        $draft = in_array($mode, LeadAssistant::EMAIL_MODES, true);
        $evidence = $draft ? LeadEmailEvidence::collect($lead, $brand, $org) : [];
        if ($draft) {
            $evidence['reviewed_brand_terms'] = ((array) $profile['manual'])['terms'] ?? null;
        }
        $multiple = $evidence['multiple_projects'] ?? false;
        $chat = $this->chat($lead, $brand, $multiple);
        $email = ['state' => 'not_connected', 'messages' => [], 'reply_to' => null];
        $whatsapp = ['state' => null, 'messages' => [], 'has_more' => false];
        // The mailbox is the lead's own brand's (its connection); a brand without one stays `not_connected`.
        $mailbox = $guest ? $this->mail->connection($user, $lead->brand_id ? (int) $lead->brand_id : null) : null;
        $onWhatsApp = $guest && (int) $lead->brand_id === CrmWhatsApp::BRAND && $this->whatsapp->available($user);
        if ($mailbox) {
            // A contact with several opportunities: the threads another of them has on record are left out. A thread
            // nobody recorded is the contact's, and this opportunity's too (LeadProjectSubjects::heldBackFrom).
            $email = $this->mail->assistantHistory($guest, $mailbox, $multiple
                ? LeadProjectSubjects::heldBackFrom((int) $brand->organization_id, (int) $lead->guest_id, (int) $lead->id) : null);
        }
        if ($draft && ($mailbox || $onWhatsApp)) {
            LeadReplyBadges::attach(collect([$lead]), $user);
        }
        // The WhatsApp bridge identifies a contact, with no opportunity linkage.
        if ($onWhatsApp && ! $multiple) {
            $whatsapp = $this->whatsapp->assistantHistory($guest);
        }
        // The mail bridge stored every message eight hours late (audit 2026-12-01). A time after now is that skew
        // showing: day counts run short by it and email sorts late against notes, chat and WhatsApp. Said once a run.
        $ahead = collect($email['messages'])->max(fn ($row) => (strtotime((string) ($row['sent_at'] ?? '')) ?: 0) - now()->getTimestamp());
        if ($ahead > 300) {
            Log::warning('CRM mail times are ahead of the clock', ['organization_id' => $org->id, 'brand_id' => $brand->id, 'seconds_ahead' => $ahead]);
        }
        $capturedEmails = count($email['messages']);
        $email['messages'] = AssistantEmailText::messages($email['messages']);
        $reviewed = $draft ? $strategies : [];
        $previous = $draft && $guest ? $this->previousEmails($lead, $brand) : [];
        $correspondence = $draft ? CustomerCorrespondence::forDraft($email['messages'], $whatsapp['messages'], $chat, $activities, $multiple ? [] : $previous) : [];
        $target = $correspondence['reply_target'] ?? null;
        $update = $correspondence['latest_customer_update'] ?? null;
        // A short follow-on ("per box?", "without NFC") often names only the change. Retrieve against the
        // previous customer's specification for the same subject, leaving the latest request first.
        $background = [];
        if (($target['channel'] ?? '') === 'email' && mb_strlen($target['body']) < 420 && ($subject = CrmMail::conversationSubject($target)) !== '') {
            $background = collect($email['messages'])->where('direction', 'from_customer')
                ->filter(fn ($row) => $row['body'] !== $target['body'] && CrmMail::conversationSubject($row) === $subject
                    && strtotime((string) $row['sent_at']) <= strtotime((string) $target['at']))
                ->take(2)->map(fn ($row) => mb_substr($row['body'], 0, 900))->all();
        }
        // What the enquiry form recorded names the product in the business's own words, which the customer's
        // message may not, least of all in another language.
        $recorded = trim(implode('. ', array_filter([$lead->event_name, ...array_map(fn ($row) => $row['field'].': '.$row['value'],
            array_slice($evidence['submitted_fields'] ?? [], 0, 8))])));
        $topic = implode("\n", [$focus, $update['body'] ?? '', $target['subject'] ?? '', $target['body'] ?? '',
            ...$background, ...array_column(array_slice($whatsapp['messages'], -3), 'body'), $lead->special_requests, $lead->notes,
            ...array_column(array_slice($chat, -3), 'body'), $recorded]);
        $requestText = trim((string) ($target['body'] ?? '')) ?: trim($lead->special_requests."\n".$lead->notes);
        if ($update) {
            $requestText = "Latest customer update:\n".$update['body']."\nEarlier request:\n".$requestText;
        }
        $answering = in_array($mode, ['reply', 'proposal'], true);
        // The customer's own words find nothing in a library written in another language or in other terms.
        // A message that follows something we wrote continues that conversation: its search is for what it asks, no more.
        $continues = $target !== null && (collect($email['messages'])->contains('direction', 'to_customer')
            || collect($whatsapp['messages'])->contains('direction', 'outbound')
            || collect($activities)->contains(fn ($row) => $row['direction'] === 'outbound' && in_array($row['kind'], ['email', 'chat'], true)));
        // The market this enquiry belongs to decides which answers it may be handed (KnowledgeItem::usableFor):
        // an answer kept for other markets is not read, searched or counted for it.
        $market = EmailPricing::market($lead, $guest);
        $phrases = $answering ? $this->planner->phrases($org, $brand, $user, trim(($target['subject'] ?? '')."\n".$requestText),
            $recorded, $feature, $continues, $market, trim($focus)) : [];
        // With the topics named, each is looked up on its own and weighed by how rare its words are in this
        // library: one pooled search matched "cards" and "price" in every answer and crowded an ordinary card
        // enquiry with reseller, membership and digital-profile answers (audit 2026-12-01).
        $needsPlan = $answering && ($phrases || EmailQuestionPlan::needed($requestText.' '.$focus));
        $knowledge = $needsPlan
            ? $this->knowledge->forSalesQuestions($brand, EmailQuestionPlan::searches($focus."\n".$requestText,
                trim(implode("\n", [$target['subject'] ?? '', ...$background, $lead->special_requests, $recorded])), $phrases, plannedOnly: $phrases !== [] && trim($focus) !== ''), $market)
            : $this->knowledge->forSales(implode("\n", [...$phrases, $topic]), $brand, $market);
        if ($draft) {
            // The price lists of the product this enquiry names, whatever the newest message asks: what the form
            // recorded, the lead as it was written up, what staff asked for, and the customer's own words — their
            // newest messages and the first one, which is where the product is named.
            $theirs = collect($email['messages'])->where('direction', 'from_customer')->values();
            $knowledge = $this->knowledge->withPriceLists($knowledge, $brand, implode("\n", [$focus, $recorded, $lead->special_requests,
                $lead->notes, ...$phrases, $target['subject'] ?? '', $target['body'] ?? '', $update['body'] ?? '',
                ...$theirs->take(3)->concat($theirs->take(-1))->map(fn ($row) => mb_substr(($row['subject'] ?? '')."\n".$row['body'], 0, 900))->all()]), $market);
            // What a manager pinned for every email of the brand, whatever the search returned.
            $knowledge = $this->knowledge->withPinned($knowledge, $brand, $market);
        }
        $company = Arr::only($customer->fields ?? [], array_keys(BusinessProfile::definitions()));
        if (isset($company['website_url']) && $guest && $company['website_url'] !== $guest->website) {
            unset($company['website_url']);
        }
        $research = $draft ? BusinessProfile::sourcedDiscovery($customer, $company) : [];
        $enquiry = $lead->only([
            'inquiry_type', 'source', 'status', 'priority', 'num_nights', 'num_rooms', 'num_adults', 'num_children', 'room_type_requested',
            'event_type', 'event_name', 'event_pax', 'function_space', 'catering_required', 'av_required',
        ]);

        return [
            'input' => [
                'lead' => [
                    ...array_map(fn ($value) => is_string($value) ? $this->text($value, 400) : $value, $enquiry),
                    'notes' => $this->text($lead->notes, 6500),
                    'requests' => $this->text($lead->special_requests, 3000),
                    'last_contact_note' => $this->text($lead->last_contact_comment, 1200),
                    'next_task' => $this->text($lead->next_task_notes, 1200),
                    'check_in' => $lead->check_in?->toDateString(),
                    'check_out' => $lead->check_out?->toDateString(),
                    'property' => $this->text($lead->property?->name, 200),
                    'recorded_rate' => $lead->rate_offered, 'recorded_currency' => $lead->currency,
                    'internal_estimated_deal_value' => $lead->total_value,
                    'currency' => $lead->currency ?: PortalBootstrap::currency($org),
                    'pipeline_stage' => $stage?->only(['name', 'kind', 'default_win_probability']),
                    'pipeline_stages_in_order' => $stage ? $this->stages($stage) : [],
                    'received_at' => $lead->created_at?->toISOString(),
                ],
                'contact' => array_map(fn ($value) => $this->text($value, 350), $guest?->only([
                    'full_name', 'first_name', 'salutation', 'company', 'position_title', 'country', 'city', 'preferred_language',
                ]) ?? []) + ['staff_notes' => $this->text($guest?->notes, 2000),
                    // Whether we can write to them is one fact; whether our mailbox's history could be read is another.
                    'email_address_on_record' => filled($guest?->email)],
                'customer_account' => $account?->only(['company_name', 'industry', 'status']) ?? [],
                'reviewed_customer_business' => $company,
                'customer_sources' => collect($customer->sources ?? [])->map(fn ($sources) => array_column($sources, 'url'))->all(),
                'unreviewed_discovery' => $research,
                'conversation' => [
                    'recent_matched_emails' => $email['messages'], 'inbound_email_subject' => $email['reply_to'],
                    'email_capture_state' => $email['state'], 'recent_activities' => $activities,
                    'other_logged_customer_emails' => $previous,
                    'recent_chat_messages' => $chat, 'recent_whatsapp_messages' => $whatsapp['messages'],
                    'whatsapp_capture_state' => $whatsapp['state'],
                    'verified_latest' => self::verifiedLatest($lead->latest_correspondence ?? [], $email['messages']),
                    ...$correspondence,
                ],
                'our_business' => (array) $profile['fields'],
                'brand_knowledge' => $knowledge,
                'reviewed_profile_evidence' => array_intersect_key((array) $profile['manual'], array_flip(SalesProfile::PUBLIC_FIELDS)),
                'project_evidence' => $evidence,
                // What the record and the whole captured conversation say about money (email drafts only).
                // With the currencies of the brand's whole price list, so the enquiry's currency never turns on one search.
                ...($draft ? ['pricing' => [...EmailPricing::evidence($lead, $guest, $org, $email['messages'], $whatsapp['messages'], $activities),
                    'listed_currencies' => $this->knowledge->priceCurrencies($brand, PortalBootstrap::currency($org) ?: null, $market)]] : []),
                'chatbot_guidance' => $behavior->exists ? $behavior->only(['identity', 'goal', 'tone', 'core_rules', 'custom_instructions', 'sales_style']) : [],
                // What a manager's comments on earlier drafts taught the writer, for every customer of this brand.
                ...($draft ? ['email_lessons' => $lessons = EmailLessons::forWriter($brand, $mode)] : []),
                // The brand's own switches for its emails (EmailSettings): every key, the default where nothing was set.
                ...($draft ? ['email_settings' => EmailSettings::forWriter($brand, $org)] : []),
                'content_planner_fields' => array_values(array_diff(array_keys((array) $profile['inherited']), array_keys((array) $profile['manual']))),
                'reviewed_strategies' => array_map(fn ($strategy) => $strategy['body'], $reviewed),
            ],
            'coverage' => [
                'customer_fields' => count($company),
                'knowledge_answers' => count($knowledge['answers']),
                'knowledge_documents' => count($knowledge['documents']),
                'business_fields' => count(array_diff_key((array) $profile['fields'], ['name' => true])),
                'project_history_limited' => $multiple, 'project_files' => count($evidence['lead_files_metadata_only'] ?? []),
                'recorded_tasks' => count($evidence['lead_tasks'] ?? []), 'prior_orders' => count($evidence['prior_won_projects_background_only'] ?? []),
                'activities' => count($activities),
                'chats' => count($chat),
                'emails' => count($email['messages']),
                'mail_delivery_checked' => true,
                'whatsapp' => count($whatsapp['messages']),
                'whatsapp_state' => $whatsapp['state'],
                'history_limited' => $whatsapp['has_more'] || ($email['total'] ?? 0) > $capturedEmails,
                'other_logged_emails' => count($previous),
                'writing_samples' => count($correspondence['customer_writing_samples'] ?? []),
                'discovery_fields' => count($research),
                'email_state' => $email['state'],
                // The files the customer sent that we have not answered for, by name: the mail service names them, nothing reads them.
                ...(($files = CrmMail::unansweredFiles($email['messages'])) ? ['attachments' => $files] : []),
                'message_times' => CustomerCorrespondence::times($email['messages'], $whatsapp['messages'], $chat, $activities, $multiple ? [] : $previous),
                'strategies' => array_keys($reviewed),
                'style_fields' => count(array_filter(Arr::only((array) $profile['fields'], ['email_instructions', 'voice', 'guidelines']), 'filled')),
                'lessons' => count($lessons ?? []),
                'reply_to' => $mode === 'reply' && $target ? Arr::only($target, ['channel', 'subject']) : null,
            ],
        ];
    }


    /**
     * What the sync knows of each channel's last message, without an out-of-office notice: the sync has such a
     * notice as the customer's last word, and counted so we owed them an answer to it and no follow-up was due.
     * The dates then come from the messages that were read, the newest of which always are.
     *
     * @param array<string, array{at?: string, direction?: string}> $latest
     * @param array<array-key, array<string, mixed>> $emails the captured emails (CrmMail::assistantHistory's rows)
     */
    private static function verifiedLatest(array $latest, array $emails): array
    {
        $at = strtotime((string) ($latest['email']['at'] ?? '')) ?: 0;
        $automatic = $at > 0 && array_any($emails, fn (array $row) => ($row['automatic'] ?? false) === true
            && (strtotime((string) ($row['sent_at'] ?? '')) ?: 0) === $at);

        return $automatic ? Arr::except($latest, 'email') : $latest;
    }

    /** A saved draft can be checked from authorised local records without opening mail bodies or invoking AI. */
    public function currentMessageTimes(Inquiry $lead, Brand $brand, User $user): array
    {
        LeadReplyBadges::attach(collect([$lead]), $user);
        $latest = $lead->latest_correspondence ?? [];
        $multiple = $lead->guest_id && Inquiry::withoutGlobalScope(\App\Scopes\BrandScope::class)
            ->where('organization_id', $lead->organization_id)->where('guest_id', $lead->guest_id)->whereKeyNot($lead->id)->exists();
        return CustomerCorrespondence::times([['sent_at' => $latest['email']['at'] ?? null]],
            [['sent_at' => $latest['whatsapp']['at'] ?? null]], $this->chat($lead, $brand, $multiple),
            $this->activities($lead, $brand), $lead->guest_id && ! $multiple ? $this->previousEmails($lead, $brand) : []);
    }


    private function activities(Inquiry $lead, Brand $brand): array
    {
        return Activity::query()->where('organization_id', $lead->organization_id)->where('inquiry_id', $lead->id)
            ->where(fn ($query) => $query->where('brand_id', $brand->id)->orWhereNull('brand_id'))
            ->whereIn('type', ['note', 'call', 'email', 'meeting', 'chat'])
            ->latest('occurred_at')->latest('id')->limit(16)->get()
            ->reverse()->values()->map(fn ($row) => [
                'kind' => $row->type, 'direction' => $row->direction,
                'at' => $row->occurred_at->toISOString(), 'subject' => $this->text($row->subject, 240),
                // A logged email is somebody's own words, with the specification, the exclusions and the prices
                // in it: it is kept longer than a note before the history is shortened.
                'body' => $this->text($row->body, $row->type === 'email' ? 4000 : 1500),
            ])->all();
    }

    /** The steps of this lead's pipeline, so a message can aim at the one that follows. */
    private function stages(PipelineStage $stage): array
    {
        return PipelineStage::query()->where('organization_id', $stage->organization_id)->where('pipeline_id', $stage->pipeline_id)
            ->orderBy('sort_order')->orderBy('id')->limit(20)->get(['name', 'kind'])
            ->map(fn ($row) => $row->kind === 'open' ? $row->name : $row->name.' ('.$row->kind.')')->all();
    }

    private function previousEmails(Inquiry $lead, Brand $brand): array
    {
        $otherLeads = LeadEmailEvidence::projects($lead, $brand)->whereKeyNot($lead->id)->select('id');

        return Activity::query()->where('organization_id', $lead->organization_id)->where('brand_id', $brand->id)->where('type', 'email')
            ->where(fn ($query) => $query->whereNull('guest_id')->orWhere('guest_id', $lead->guest_id))
            ->where(fn ($query) => $query->whereIn('inquiry_id', $otherLeads)
                ->orWhere(fn ($contact) => $contact->whereNull('inquiry_id')->where('guest_id', $lead->guest_id)))
            ->latest('occurred_at')->latest('id')->limit(16)->get()->reverse()->values()->map(fn ($row) => [
                'scope' => $row->inquiry_id ? 'other_lead' : 'contact', 'kind' => 'email',
                'direction' => $row->direction, 'at' => $row->occurred_at->toISOString(),
                'subject' => $this->text($row->subject, 240), 'body' => $this->text($row->body, 1500),
            ])->all();
    }

    private function chat(Inquiry $lead, Brand $brand, bool $multiple): array
    {
        $conversations = ChatConversation::query()->where('organization_id', $lead->organization_id)->where('brand_id', $brand->id)
            ->where(function ($query) use ($lead, $brand, $multiple) {
                $query->where('inquiry_id', $lead->id);
                if ($lead->guest_id && ! $multiple) {
                    $visitors = Visitor::query()->where('organization_id', $lead->organization_id)
                        ->where('brand_id', $brand->id)->where('guest_id', $lead->guest_id)->select('id');
                    $query->orWhere(fn ($unassigned) => $unassigned->whereNull('inquiry_id')->whereIn('visitor_id', $visitors));
                }
            });

        return ChatMessage::query()->where('organization_id', $lead->organization_id)
            ->whereIn('conversation_id', $conversations->select('id'))->whereNotNull('content')->where('content', '<>', '')
            ->latest('created_at')->latest('id')->limit(24)->get()->reverse()->values()->map(fn ($row) => [
                'sender' => $row->sender_type,
                'at' => $row->created_at->toISOString(),
                'body' => $this->text($row->content, 1200),
            ])->all();
    }

    private function text(mixed $value, int $length): string
    {
        return is_string($value) ? mb_substr(trim($value), 0, $length) : '';
    }
}
