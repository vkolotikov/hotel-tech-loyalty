<?php

namespace App\Http\Controllers\Api\V1\Admin\Crm;

use App\Http\Controllers\Controller;
use App\Models\ChatConversation;
use App\Models\ChatWidgetConfig;
use App\Models\Inquiry;
use App\Models\Organization;
use App\Models\Task;
use App\Services\AiUsageService;
use App\Services\Appointments\VenueClock;
use App\Services\Crm\CrmAccess;
use App\Services\Crm\CrmHome;
use App\Services\Crm\CrmSetupProgress;
use App\Services\Crm\CrmToday;
use App\Services\Crm\TeamCustomers;
use App\Services\Crm\TeamDashboard;
use App\Services\Crm\TeamDayPlan;
use App\Services\Portal\PortalBootstrap;
use App\Support\OrgAccent;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * HexaTech CRM's own reads (2026-11-07): what the workspace needs before it draws anything (bootstrap), Today, and the
 * setup steps. Everything else the workspace shows comes from the full admin's chat and CRM endpoints, whose rules
 * stay theirs (AccessMap). All behind `workspace:crm`; reads only.
 */
class WorkspaceController extends Controller
{
    public const NAME = 'HexaTech CRM';

    public function bootstrap(Request $request, AiUsageService $usage, CrmSetupProgress $setup): JsonResponse
    {
        /** @var Organization $org */
        $org = $request->attributes->get('workspace_org');
        $orgId = (int) $org->id;
        $user = $request->user();
        $zone = VenueClock::zone($orgId);
        $dayEnds = CarbonImmutable::now($zone)->endOfDay()->utc();
        $budget = $usage->budgetStatus($org);
        $widget = ChatWidgetConfig::query()->orderBy('id')->first(['id', 'widget_key', 'is_active']);
        $progress = $setup->for($orgId);
        $platform = method_exists($user, 'isPlatformAdmin') && $user->isPlatformAdmin();
        $brands = \App\Services\Crm\CrmBrands::for($user);

        $selectedBrand = app()->bound('current_brand_id') ? app('current_brand_id') : null;
        $newLeadBrand = $selectedBrand ?? collect($brands['brands'])->firstWhere('is_default', true)['id'] ?? null;

        return response()->json([
            'name'         => self::NAME,
            'organization' => ['id' => $orgId, 'name' => (string) $org->name, 'industry' => (string) $org->resolved_industry],
            'accent'       => OrgAccent::of($orgId),
            'venue'        => [
                'timezone' => VenueClock::zone($orgId),
                'today'    => VenueClock::today($orgId),
                'currency' => PortalBootstrap::currency($org),
                'lead_currencies' => \App\Services\Crm\EmailPriceCheck::currencyCodes(),
                // A new lead's currency is the brand's own rule for a lead without one (Inquiry), else the venue's.
                'lead_currency' => Inquiry::currencyForValue(null, false, $orgId, (int) $newLeadBrand) ?? PortalBootstrap::currency($org),
            ],
            // What the plan holds: the chatbot's setup and the knowledge base answer 402 `feature_locked` without
            // `chatbot`, the live visitor feed without `engagement`. The AI capture of a lead from pasted text
            // (`crm-ai/capture-*`) is every CRM staff member's (RequireAiCapture, owner 2026-11-08); `ai_capture`
            // is that middleware's own answer, so the button and the route agree.
            'features'     => [
                'chatbot'    => $platform || $org->hasFeature('chatbot'),
                'engagement' => $platform || $org->hasFeature('engagement'),
                'ai_capture' => \App\Http\Middleware\RequireAiCapture::allows($org, $user),
                'whatsapp_brand_id' => app(\App\Services\Integrations\CrmWhatsApp::class)->available($user)
                    ? \App\Services\Integrations\CrmWhatsApp::BRAND : null,
            ],
            // The month's AI allowance (the widget's assistant and the inbox's drafts spend it).
            'ai'           => ['status' => $budget['status'], 'percent' => $budget['percent']],
            'staff'        => [
                'id'   => (int) $user->id,
                'name' => (string) $user->name,
                'role' => CrmAccess::role($user),
                'can'  => CrmAccess::forBootstrap($user),
            ],
            'widget'       => $widget ? ['key' => (string) $widget->widget_key, 'active' => (bool) $widget->is_active] : null,
            // The brands this person may work in (CrmBrands, owner 2026-11-09), whether "All brands" is theirs, and the
            // brand this request was scoped to (BrandMiddleware; null = all brands): the switcher shows it.
            'brands'       => $brands['brands'],
            'all_brands'   => $brands['all'],
            'brand_id'     => app()->bound('current_brand_id') && app('current_brand_id') !== null ? (int) app('current_brand_id') : null,
            'counts'       => [
                'chats_waiting' => ChatConversation::query()->where('status', 'waiting')->count(),
                'leads_new'     => Inquiry::query()->where('created_at', '>=', now()->subDay())->count(),
                'tasks_due'     => Task::query()->whereNull('completed_at')->where('assigned_to', $user->id)
                    ->whereNotNull('due_at')->where('due_at', '<=', $dayEnds)->count(),
            ],
            'setup'        => ['done' => $progress['done'], 'total' => $progress['total'], 'complete' => $progress['complete']],
        ]);
    }

    public function today(Request $request, CrmToday $today): JsonResponse
    {
        return response()->json($today->for((int) $request->attributes->get('workspace_org')->id, $request->user()));
    }

    /**
     * The home screen's figures (CrmHome, 2026-12-05): a period of 7, 30 or 90 days (30 unless named), and what came in
     * after `since` when the request names an instant. A `since` that is no instant is ignored, never refused.
     */
    public function home(Request $request, CrmHome $home): JsonResponse
    {
        $args = $request->validate(['days' => 'sometimes|integer|in:7,30,90']);
        $since = $request->query('since');

        return response()->json($home->for($request->attributes->get('workspace_org'), $request->user(),
            (int) ($args['days'] ?? CrmHome::DEFAULT_DAYS), is_string($since) ? $since : null))
            ->header('Cache-Control', 'private, no-store');
    }

    public function start(Request $request, CrmSetupProgress $setup): JsonResponse
    {
        return response()->json($setup->for((int) $request->attributes->get('workspace_org')->id));
    }

    public function teamDayPlan(Request $request, TeamDayPlan $plan): JsonResponse
    {
        $args = $request->validate(['date' => 'sometimes|date_format:Y-m-d']);
        return response()->json($plan->for($request->attributes->get('workspace_org'), $request->user(), $args['date'] ?? null))
            ->header('Cache-Control', 'private, no-store');
    }

    public function teamCustomers(Request $request, TeamDashboard $dashboard, TeamCustomers $customers): JsonResponse
    {
        $args = $request->validate(['period' => 'sometimes|in:week,month,all']);
        return response()->json($dashboard->customers($request->attributes->get('workspace_org'), $request->user(), $args['period'] ?? 'all', $customers))
            ->header('Cache-Control', 'private, no-store');
    }

    public function teamDashboard(Request $request, TeamDashboard $dashboard): JsonResponse
    {
        $args = $request->validate(['period' => 'sometimes|in:week,month', 'filter' => 'sometimes|in:all,urgent,email,followup,delivery,new,needed,waiting_week,checkin',
            'page' => 'sometimes|integer|min:1|max:100000', 'size' => 'sometimes|integer|in:4,8']);
        return response()->json($dashboard->for($request->attributes->get('workspace_org'), $request->user(), $args['period'] ?? 'week',
            $args['filter'] ?? 'all', (int) ($args['page'] ?? 1), (int) ($args['size'] ?? 8)))->header('Cache-Control', 'private, no-store');
    }
}
