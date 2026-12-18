<?php

namespace App\Support\AdminAccess;

use Illuminate\Routing\Route;

/**
 * Who may call which staff endpoint, in one place (Part C spec §5). Every
 * /v1/admin route, and four staff routes outside it, run the `admin.access`
 * middleware, which asks here for the route's rule:
 *
 *   key => [read, change, product]
 *
 * - The key is the route's URI template without `api/v1/`, matched on whole
 *   segments. The longest matching key wins, so a sub-path can differ from
 *   its area.
 * - `read` applies to GET and HEAD, `change` to every other method. A rule is
 *   `staff` (any active staff member of the organisation), `manager`
 *   (`super_admin` or `manager`) or a capability column of `staff`
 *   (managers, and staff whose flag is set — as the menu shows those pages).
 * - `product` says what an organisation on modules may reach (owner
 *   2026-11-02; the Appointments plan was the first): `account` and the
 *   workspaces it bought — `appointments`, `loyalty`, `content` — see
 *   productsFor(). HexaTech CRM (2026-11-07) reaches `crm` and `chat`, the
 *   areas its workspace works on (MODULE_PRODUCTS); HexaTech Time Planner
 *   (2026-11-09) reaches `time`: its own endpoints and the staff Planner's
 *   (`admin/planner*`, which it works on). The others (`admin`,
 *   `booking`) are the full admin's, recorded for the day the existing plans
 *   are enforced too; a full customer reaches every product.
 *
 * Manager exactly where the menu's page is manager-only. Changes there are
 * manager-only; reads are manager-only only for sensitive data, because
 * other screens read the catalogues. A route no key matches is manager-only
 * (FALLBACK) and is recorded as `unmapped:<uri>`; AccessMapTest fails the
 * build first. Every new staff route needs a key here.
 */
final class AccessMap
{
    public const MANAGER_ROLES = ['super_admin', 'manager'];

    /** What an organisation on the Appointments plan may reach (spec §6.2): productsFor(['appointments']). */
    public const PLAN_PRODUCTS = ['appointments', 'account'];

    /** What every organisation on modules may reach, whichever it bought: the caller's own account and billing. */
    public const MODULE_BASE_PRODUCTS = ['account'];

    public const PRODUCTS = ['appointments', 'content', 'account', 'admin', 'booking', 'loyalty', 'crm', 'chat', 'time'];

    /**
     * The products an organisation on these modules may reach: its own account and each module's workspace (a
     * module's key is its AccessMap product).
     *
     * @param  list<string>  $modules
     * @return list<string>
     */
    public static function productsFor(array $modules): array
    {
        $products = [];
        foreach ($modules as $module) {
            array_push($products, ...(self::MODULE_PRODUCTS[$module] ?? [$module]));
        }

        return array_values(array_unique(array_merge(self::MODULE_BASE_PRODUCTS, array_intersect($products, self::PRODUCTS))));
    }

    /**
     * A module whose workspace works on more than its own product: HexaTech CRM's inbox, chatbot and widget are the
     * `chat` endpoints, its leads, pipeline, contacts and tasks the `crm` ones (owner 2026-11-07: one portal for both).
     * Every other module reaches the product of its own name.
     *
     * @var array<string, list<string>>
     */
    public const MODULE_PRODUCTS = ['crm' => ['crm', 'chat']];

    /** @var array{0: string, 1: string, 2: string} */
    public const FALLBACK = ['manager', 'manager', 'admin'];

    /** @var array<string, array{0: string, 1: string, 2: string}> */
    public const MAP = [
        // ── The workspace (Setup keeps its own manager rule, SetupAccess)
        'admin/appointments'                    => ['staff',              'staff',              'appointments'],  // The workspace; Setup keeps its own manager rule (SetupAccess)
        'admin/content'                         => ['staff',              'staff',              'content'],       // HexaTech Content; brand, strategy and whole-calendar AI keep their own manager rule (ContentAccess)
        'admin/crm'                             => ['staff',              'staff',              'crm'],           // HexaTech CRM (2026-11-07): bootstrap, Today, setup steps, the inbox's AI draft; reads only but the draft
        'admin/crm/bot-gaps'                    => ['staff',              'manager',            'chat'],           // HexaTech CRM: answers the chatbot got wrong (read by everyone; answering teaches the bot: manager, as admin/knowledge)
        // CRM round 5 (Today and Insights, 2026-11-12): the team's activity, and the full admin's sales reports (SalesReports) under the Reports page's rule.
        'admin/crm/activity'                    => ['staff',              'staff',              'crm'],           // The leads' and contacts' newest timeline lines (reads only; every staff member reads a lead's timeline)
        'admin/crm/reports'                     => ['can_view_analytics', 'can_view_analytics', 'crm'],           // Funnel, forecast, lost reasons, sources, owners, companies (reads only; as admin/reporting, product crm: CRM data, a company's reservations only for a full customer)
        // CRM round 5 (Integrations, 2026-11-12): what the full admin keeps under `admin`, limited to what the CRM needs.
        'admin/crm/intake-tokens'               => ['manager',            'manager',            'crm'],           // Lead-intake API tokens (manager, as admin/api-tokens); each reaches only POST integrations/leads (IntakeTokens)
        'admin/crm/mail-settings'               => ['staff',              'manager',            'crm'],           // The emails' sender name and reply-to only (read by everyone, as admin/settings; changes: an owner, SenderSettings)
        'admin/crm/ai-usage'                    => ['manager',            'manager',            'crm'],           // This month's AI spend against the allowance, this organisation's own (manager, as admin/ai-usage)
        'admin/crm/whatsapp-status'             => ['manager',            'manager',            'crm'],
        'admin/crm/whatsapp-lookup'             => ['staff',              'staff',              'crm'],
        'admin/crm/refresh-lead/{inquiry}'      => ['staff',              'staff',              'crm'],
        'admin/crm/sales-profile'               => ['staff',              'manager',            'crm'],
        'admin/crm/team-day-plan'               => ['staff',              'staff',              'crm'],
        'admin/crm/team-dashboard'              => ['staff',              'staff',              'crm'],
        'admin/crm/marketing'                   => ['can_view_analytics', 'manager',            'crm'],
        'admin/crm/marketing-profile'           => ['manager',            'manager',            'crm'],
        'admin/crm/marketing-lead'              => ['staff',              'manager',            'crm'],
        'admin/crm/team-customers'              => ['staff',              'staff',              'crm'],
        'admin/crm/sales-profile/capture'       => ['manager',            'manager',            'crm'],
        'admin/crm/leads/{inquiry}/assistant'   => ['staff',              'staff',              'crm'],
        'admin/crm/leads/{inquiry}/assistant/quote' => ['manager',        'manager',            'crm'],
        'admin/crm/leads/{inquiry}/assistant/review' => ['manager',       'manager',            'crm'],
        'admin/crm/email-lessons'               => ['staff',              'manager',            'crm'],           // What the email writer was taught (EmailLessons): read by everyone who drafts, changed by a manager
        'admin/crm/email-settings'              => ['staff',              'manager',            'crm'],           // A brand's email-assistant settings (EmailSettings: model, effort, length, tone, price policy): read by everyone who drafts, changed by a manager
        'admin/crm/email-learning'              => ['manager',            'manager',            'crm'],
        'admin/crm/mail-connection'             => ['staff',              'manager',            'crm'],           // The mailbox a brand's customer email is read from (MailConnections): its state read by everyone, connected or removed by a manager
        'admin/integrations/messenger'          => ['manager',            'manager',            'chat'],           // Facebook Messenger pages for the inbox (manager; was `admin/integrations`, admin, whose only routes these are — a new integrations route falls back to manager / admin); `chat`: HexaTech CRM connects them too
        'admin/time'                            => ['staff',              'staff',              'time'],          // HexaTech Time Planner (2026-11-09; sold as a module, or the Enterprise plan's time_management): whose day one may plan is PlanningMode
        'admin/time/people/{user}'              => ['staff',              'manager',            'time'],          // A person's planner profile (knowledge, hours, days, break): a manager's, as the team's skills (admin/team)
        'admin/time/settings'                   => ['staff',              'manager',            'time'],          // The planner's settings (types, tasks, preferences, the work day, the planning mode): read by everyone, changed by a manager (2026-11-09)
        'admin/time/company'                    => ['manager',            'manager',            'time'],          // The brand's shared company profile from the planner (2026-12-01): what the AI is taught is a manager's, to read and to change
        'admin/time/brands'                     => ['manager',            'manager',            'time'],          // Brands in the planner (2026-12-01): each brand's set-up (shared or its own) and giving unbranded tasks to one, a manager's
        'admin/time/coach'                      => ['staff',              'manager',            'time'],          // The AI coach (2026-11-14): what the AI knows and learned (read by everyone, a staff member's own figures only); its strategy and drafts are a manager's
        'admin/loyalty'                         => ['staff',              'staff',              'loyalty'],       // HexaTech Loyalty; award and redeem keep their capabilities (LoyaltyAccess)
        'admin/loyalty/requests/inbox'           => ['staff',              'manager',            'loyalty'],       // Read-only combined index; existing source endpoints decide every mutation
        'admin/loyalty/devices'                 => ['staff',              'staff',              'loyalty'],       // The caller's own phone in the HexaTech Staff app, for request alerts
        'admin/loyalty/members/{id}/history'    => ['staff',              'manager',            'loyalty'],       // A member's ledger; reversing a line is a manager's correction
        'admin/loyalty/members/{id}/attempt-status' => ['staff',          'staff',              'loyalty'],       // Read-only recovery of this operator's exact request, including after write rights change
        'admin/loyalty/program'                 => ['staff',              'manager',            'loyalty'],       // Tiers, benefits, boost events (the full admin's Program is manager-only)
        'admin/loyalty/program/boosts/confirm-times' => ['manager',       'manager',            'loyalty'],       // Release 6: "These times are right" for boosts flagged "check the time" (manager)
        'admin/loyalty/rewards'                 => ['staff',              'can_manage_offers',  'loyalty'],       // The rewards catalogue (changes: can_manage_offers, as admin/rewards)
        'admin/loyalty/offers'                  => ['staff',              'can_manage_offers',  'loyalty'],       // Offers (changes: can_manage_offers, as admin/offers)
        'admin/loyalty/offers/{id}/attachment' => ['staff', 'can_manage_offers', 'loyalty'],
        'admin/loyalty/offers/{id}/send-preview' => ['can_manage_offers', 'can_manage_offers', 'loyalty'],
        'admin/loyalty/offers/{id}/send' => ['can_manage_offers', 'can_manage_offers', 'loyalty'],
        'admin/loyalty/redemptions'             => ['staff',              'can_redeem_points',  'loyalty'],       // Fulfil or cancel a redemption (can_redeem_points, as the full admin's routes)
        'admin/loyalty/members/{id}/tier'       => ['staff',              'manager',            'loyalty'],       // Release 2: a member's tier is a manager's correction
        'admin/loyalty/members/{id}/deactivate' => ['staff',              'manager',            'loyalty'],       // Deactivate a member (manager)
        'admin/loyalty/members/{id}/reactivate' => ['staff',              'manager',            'loyalty'],       // Reactivate a member (manager)
        'admin/loyalty/members/{id}/erase'      => ['staff',              'manager',            'loyalty'],       // Delete (anonymise) a member (manager)
        'admin/loyalty/members/duplicates'      => ['manager',            'manager',            'loyalty'],       // Likely duplicates: personal data side by side (manager)
        'admin/loyalty/members/merge'           => ['manager',            'manager',            'loyalty'],       // Merge two members (manager)
        'admin/loyalty/members/imports'         => ['manager',            'manager',            'loyalty'],       // Member import (manager)
        'admin/loyalty/members/export'          => ['manager',            'manager',            'loyalty'],       // Member export: personal data out of the system (manager)
        'admin/loyalty/insights'                => ['can_view_analytics', 'can_view_analytics', 'loyalty'],       // Insights: the full admin's Analytics rule
        'admin/loyalty/overview/{module}'        => ['staff', 'manager', 'loyalty'], // Read-only; analytics modules additionally require LoyaltyAccess::requireInsights.
        'admin/loyalty/segments'                => ['staff',              'manager',            'loyalty'],       // Segments (changes: manager, beside the campaigns that use them)
        'admin/loyalty/campaigns'               => ['manager',            'manager',            'loyalty'],       // Drafts and sending are manager-only, as the controller requires.
        'admin/loyalty/wallet'                  => ['manager',            'manager',            'loyalty'],       // Wallet pass settings and certificates (manager, as admin/wallet-config)
        'admin/loyalty/app-look'                => ['staff',              'manager',            'loyalty'],       // The member app's look (changes: manager, as admin/settings)
        'admin/loyalty/currency'                => ['manager',            'manager',            'loyalty'],       // The venue's currency in Card & app (release 4, R4-5; manager, as the appointments Setup)
        'admin/loyalty/push'                    => ['manager',            'manager',            'loyalty'],       // Drafts and sending are manager-only.
        'admin/loyalty/sms'                     => ['manager',            'manager',            'loyalty'],       // Drafts and sending are manager-only.
        'admin/loyalty/members/{id}/cards'      => ['staff',              'staff',              'loyalty'],       // Release 5: a member's NFC cards (link, switch off: every staff member, as Edit details and admin/nfc-cards)
        'admin/loyalty/card-batches'            => ['staff',              'manager',            'loyalty'],
        'admin/loyalty/card-batches/{id}/qr'    => ['manager',            'manager',            'loyalty'],
        'admin/loyalty/physical-cards'          => ['staff',              'staff',              'loyalty'],
        'admin/loyalty/members/{id}/membership' => ['manager',            'manager',            'loyalty'],
        'admin/loyalty/partner'                 => ['staff',              'staff',              'loyalty'],
        'admin/loyalty/partners'                => ['manager',            'manager',            'loyalty'],
        'admin/loyalty/options'                 => ['staff',              'manager',            'loyalty'],       // Release 7: the programme's options and the setup wizard (changes: manager, as Program)
        'admin/loyalty/start'                   => ['staff',              'manager',            'loyalty'],       // Release 10: "Start here", the setup steps and which are done (reads only)
        'admin/loyalty/members/{id}/check-in'   => ['staff',              'can_award_points',   'loyalty'],       // Release 7: a check-in or a purchase at the desk (it writes points: can_award_points, as Award)
        'admin/loyalty/members/{id}/stamps'     => ['staff',              'staff',              'loyalty'],       // Release 7: a member's stamp card (read only)
        'admin/loyalty/members/{id}/credit'     => ['staff',              'can_redeem_points',  'loyalty'],       // Release 7: cashback credit; spending it at the desk is can_redeem_points, as Redeem
        'admin/loyalty/members/{id}/credit/adjust' => ['manager',         'manager',            'loyalty'],       // Release 7: a manager's correction of a member's credit
        'admin/loyalty/places'                  => ['staff',              'manager',            'loyalty'],       // Release 8: places and who may enter them (changes: manager, as Program); entries read by every staff member
        'admin/loyalty/members/{id}/validity'   => ['manager',            'manager',            'loyalty'],       // Release 8: a membership's end date (manager, as a tier change)
        'admin/loyalty/events'                  => ['staff',              'can_manage_offers',  'loyalty'],       // Release 8: events (changes: can_manage_offers, as offers)
        'admin/loyalty/events/{id}/sign-ups'    => ['staff',              'staff',              'loyalty'],       // Release 8: signing a member up for an event, or cancelling (every staff member, at the desk)
        'admin/loyalty/events/{id}/check-in'    => ['staff',              'staff',              'loyalty'],       // Release 8: checking a member in at an event (every staff member; the points are the event's)

        // ── The caller's own account
        'admin/branding'                        => ['staff',              'manager',            'account'],       // The theme every page reads, the workspace included (ruling R1)
        'admin/me'                              => ['staff',              'staff',              'account'],       // The caller's own profile
        'admin/push-token'                      => ['staff',              'staff',              'account'],       // The caller's own device

        // ── The full admin: everyday pages, settings and sensitive data
        'admin/ai-usage'                        => ['manager',            'manager',            'admin'],         // AI usage and cost (Settings, manager)
        'admin/analytics'                       => ['can_view_analytics', 'can_view_analytics', 'admin'],         // Analytics (menu: can_view_analytics; the routes check it too)
        'admin/api-tokens'                      => ['manager',            'manager',            'admin'],         // API tokens (Settings, manager)
        'admin/audit-logs'                      => ['manager',            'manager',            'admin'],         // Audit log (menu: manager)
        'admin/operations-status'               => ['manager',            'manager',            'admin'],         // Tenant failures; infrastructure additionally requires a verified platform operator.
        'admin/brands'                          => ['staff',              'manager',            'admin'],         // Brands (menu: manager); the brand switcher reads them
        'admin/business-reporting-key'          => ['can_view_analytics', 'can_view_analytics', 'admin'],         // Reporting key (the route checks can_view_analytics)
        'admin/dashboard'                       => ['staff',              'staff',              'admin'],         // Dashboard (menu: everyone)
        'admin/diag'                            => ['manager',            'manager',            'admin'],         // Operator diagnostics (route already needs super_admin)
        'admin/documentation'                   => ['staff',              'staff',              'admin'],         // Help pages
        'admin/industry-presets'                => ['staff',              'manager',            'admin'],         // Industry presets (Pipelines admin)
        'admin/landing-pages'                   => ['staff',              'manager',            'admin'],         // Landing page (menu: manager)
        'admin/planner'                         => ['staff',              'staff',              'time'],          // Planner (menu: everyone); product `time`: HexaTech Time Planner works on it (2026-11-09). Whose day one may change is PlanningMode
        'admin/planner-presets'                 => ['staff',              'manager',            'time'],          // Planner presets (Settings, manager); the planner's, product `time` (2026-11-09)
        'admin/realtime'                        => ['staff',              'staff',              'admin'],         // The full admin's live poll
        'admin/reporting'                       => ['can_view_analytics', 'can_view_analytics', 'admin'],         // Reports (menu: can_view_analytics; the routes do not check it today)
        'admin/reviews'                         => ['staff',              'manager',            'admin'],         // Reviews (menu: manager); asking for a review is overridden below
        'admin/search'                          => ['staff',              'staff',              'admin'],         // Global search
        'admin/settings'                        => ['staff',              'manager',            'admin'],         // Settings (menu: manager); screens read display settings, secrets are masked
        'admin/setup'                           => ['staff',              'staff',              'admin'],         // First-run wizard: shown to any staff member until it is done
        'admin/team'                            => ['staff',              'manager',            'account'],       // Team (Settings, manager); the Planner lists team members for everyone. Account: an organisation on modules manages its team at /account/team (2026-11-02)

        // ── Bookings, rooms and services
        'admin/booking-promotions'              => ['manager',            'manager',            'booking'],
        'admin/booking-extras'                  => ['staff',              'manager',            'booking'],       // Room extras (menu: manager)
        'admin/booking-rooms'                   => ['staff',              'manager',            'booking'],       // Rooms (menu: manager); booking screens read them
        'admin/bookings'                        => ['staff',              'staff',              'booking'],       // Room bookings (menu: everyone); submissions overridden below
        'admin/properties'                      => ['staff',              'manager',            'booking'],       // Properties (menu: manager)
        'admin/reservations'                    => ['staff',              'staff',              'booking'],       // Reservations
        'admin/service-bookings'                => ['staff',              'staff',              'booking'],       // Service bookings (menu: everyone)
        'admin/service-categories'              => ['staff',              'manager',            'booking'],       // Service categories (Services page)
        'admin/service-extras'                  => ['staff',              'manager',            'booking'],       // Service extras (menu: manager)
        'admin/service-masters'                 => ['staff',              'manager',            'booking'],       // Team members who perform services (menu: manager)
        'admin/services'                        => ['staff',              'manager',            'booking'],       // Services (menu: manager); booking forms read them
        'admin/venues'                          => ['staff',              'manager',            'booking'],       // Venues (menu: manager)

        // ── Loyalty
        'admin/benefits'                        => ['staff',              'manager',            'loyalty'],       // Benefits (Program, manager)
        'admin/campaigns'                       => ['staff',              'manager',            'loyalty'],       // Campaigns (menu: manager)
        'admin/discounts'                       => ['staff',              'staff',              'loyalty'],       // Member discounts at the desk: routes already need can_redeem_points
        'admin/earn-rate-events'                => ['staff',              'manager',            'loyalty'],       // Earn-rate events (Program, manager)
        'admin/entitlements'                    => ['staff',              'staff',              'loyalty'],       // Members' benefit entitlements, used at the desk
        'admin/loyalty-presets'                 => ['staff',              'staff',              'loyalty'],       // Members onboarding wizard: shown to every staff member on Members
        'admin/member-portal'                   => ['staff',              'staff',              'loyalty'],       // Member portal tab of Members (read only)
        'admin/members'                         => ['staff',              'staff',              'loyalty'],       // Members (menu: everyone); points routes keep their capabilities
        'admin/nfc'                             => ['staff',              'staff',              'loyalty'],       // NFC
        'admin/nfc-cards'                       => ['staff',              'staff',              'loyalty'],       // NFC cards
        'admin/notifications'                   => ['staff',              'manager',            'loyalty'],       // Sends a push campaign (Campaigns, manager)
        'admin/offers'                          => ['staff',              'can_manage_offers',  'loyalty'],       // Offers (changes: the routes check can_manage_offers)
        'admin/points'                          => ['staff',              'staff',              'loyalty'],       // Points: the controller checks can_award_points / can_redeem_points
        'admin/referrals'                       => ['staff',              'staff',              'loyalty'],       // Referrals
        'admin/rewards'                         => ['staff',              'can_manage_offers',  'loyalty'],       // Rewards (changes: the routes check can_manage_offers)
        'admin/scan'                            => ['staff',              'staff',              'loyalty'],       // Scan (menu: everyone)
        'admin/segments'                        => ['staff',              'staff',              'loyalty'],       // Segments tab of Members (menu: everyone)
        'admin/tier-benefits'                   => ['staff',              'manager',            'loyalty'],       // Tier benefits (Program, manager)
        'admin/tiers'                           => ['staff',              'manager',            'loyalty'],       // Tiers (Program, manager)
        'admin/wallet-config'                   => ['manager',            'manager',            'loyalty'],       // Wallet passes and certificates (menu: manager)

        // ── CRM
        'admin/corporate-accounts'              => ['staff',              'staff',              'crm'],           // Corporate accounts
        'admin/crm-ai'                          => ['staff',              'staff',              'crm'],           // CRM AI helpers
        'admin/crm-settings/deal_steps'         => ['staff',              'manager',            'crm'],
        'admin/crm-settings'                    => ['staff',              'staff',              'crm'],           // Everyone saves column choices on Leads and Deals here
        'admin/custom-fields'                   => ['staff',              'manager',            'crm'],           // Custom fields (Pipelines admin)
        'admin/deals'                           => ['staff',              'staff',              'crm'],           // Deals (menu: everyone)
        'admin/email-campaigns'                 => ['staff',              'manager',            'crm'],           // Email campaigns (Marketing, manager)
        'admin/email-templates'                 => ['staff',              'manager',            'crm'],           // Email templates (Marketing, manager); sending one is overridden below
        'admin/guests/{guest}/email-history'     => ['staff',              'staff',              'crm'],
        'admin/inquiries/{inquiry}/email-history' => ['staff',             'staff',              'crm'],
        'admin/guests/{guest}/whatsapp-history'     => ['staff',            'staff',              'crm'],
        'admin/inquiries/{inquiry}/whatsapp-history' => ['staff',          'staff',              'crm'],
        'admin/guests/{guest}/business-profile'     => ['staff',            'staff',              'crm'],
        'admin/inquiries/{inquiry}/business-profile' => ['staff',          'staff',              'crm'],
        'admin/guests'                          => ['staff',              'staff',              'crm'],           // Guests and clients
        'admin/inquiries'                       => ['staff',              'staff',              'crm'],           // Leads (menu: everyone)
        'admin/inquiry-lost-reasons'            => ['staff',              'manager',            'crm'],           // Lost reasons (Pipelines admin)
        'admin/inquiry-lost-reasons-admin'      => ['manager',            'manager',            'crm'],           // Lost reasons admin list (Pipelines admin)
        'admin/lead-forms'                      => ['staff',              'staff',              'crm'],           // Lead forms tab of Leads (menu: everyone)
        'admin/lead-forms/{leadForm}/auto-reply' => ['staff',              'manager',            'crm'],
        'admin/pipeline-stages'                 => ['staff',              'manager',            'crm'],           // Pipeline stages (Pipelines admin)
        'admin/pipelines'                       => ['staff',              'manager',            'crm'],           // Pipelines (Pipelines admin)
        'admin/saved-views'                     => ['staff',              'staff',              'crm'],           // A person's saved views
        'admin/tasks'                           => ['staff',              'staff',              'crm'],           // Tasks
        'admin/visitors'                        => ['staff',              'staff',              'crm'],           // Visitors

        // ── Chat and the chatbot
        'admin/chat-inbox'                      => ['staff',              'staff',              'chat'],          // Chat inbox
        'admin/chat-inbox-agents'               => ['staff',              'staff',              'chat'],          // Chat agents
        'admin/chat-inbox-canned'               => ['staff',              'manager',            'chat'],          // Canned replies
        'admin/chatbot'                         => ['staff',              'staff',              'chat'],          // Chatbot analytics (read only)
        'admin/chatbot-config'                  => ['staff',              'manager',            'chat'],          // Chatbot setup (menu: manager)
        'admin/chatbot-onboarding'              => ['manager',            'manager',            'chat'],          // Chatbot onboarding (Chatbot setup, manager)
        'admin/engagement'                      => ['staff',              'staff',              'chat'],          // Engagement (menu: everyone)
        'admin/knowledge'                       => ['staff',              'manager',            'chat'],          // Chatbot knowledge
        'admin/popup-rules'                     => ['staff',              'manager',            'chat'],          // Pop-up rules
        'admin/training'                        => ['staff',              'manager',            'chat'],          // Chatbot training
        'admin/voice-agent'                     => ['staff',              'manager',            'chat'],          // Voice agent
        'admin/widget-config'                   => ['staff',              'manager',            'chat'],          // Widget config

        // ── Sub-paths that differ from their area (the longest key wins)
        'admin/bookings/submissions'            => ['manager',            'manager',            'booking'],       // Website booking submissions (menu: manager)
        'admin/email-templates/{template}/send' => ['staff',              'staff',              'crm'],           // "Send template" on member and lead pages (pages for everyone)
        'admin/reviews/invitations'             => ['staff',              'staff',              'admin'],         // "Ask for a review" on booking, guest and member pages (pages for everyone)

        // ── Staff routes outside /admin
        'auth/subscription/account'             => ['manager',            'manager',            'account'],       // Billing service also checks current owner membership.
        'auth/billing'                          => ['manager',            'manager',            'admin'],         // Checkout, activation, Stripe portal, refresh, trial (Billing, manager)
        'auth/modules'                          => ['staff',              'manager',            'account'],       // Plan & products on modules: read by staff, add / pay / card by owners and managers (2026-11-02)
        'auth/apply-industry'                   => ['manager',            'manager',            'admin'],         // Changes the organisation's industry and presets (Settings, manager)
        'integrations/leads'                    => ['staff',              'staff',              'crm'],           // Leads sent with an API token
        'mcp'                                   => ['staff',              'staff',              'admin'],         // The ChatGPT / Claude connector; its tools keep their own checks
    ];

    /** The route's URI template without `api/v1/` (`admin/services/{service}`, `mcp`). */
    public static function uriOf(Route $route): string
    {
        return (string) preg_replace('#^api/v1/#', '', $route->uri());
    }

    /** The longest key whose segments begin the route's template, or null. */
    public static function keyFor(Route $route): ?string
    {
        $segments = explode('/', self::uriOf($route));
        $best = null;
        $bestLength = 0;
        foreach (array_keys(self::MAP) as $key) {
            $keySegments = explode('/', $key);
            $length = count($keySegments);
            if ($length > $bestLength && array_slice($segments, 0, $length) === $keySegments) {
                $best = $key;
                $bestLength = $length;
            }
        }

        return $best;
    }

    public static function ruleFor(Route $route): Rule
    {
        $key = self::keyFor($route);
        [$read, $change, $product] = $key === null ? self::FALLBACK : self::MAP[$key];

        return new Rule($key ?? 'unmapped:' . self::uriOf($route), $read, $change, $product);
    }
}
