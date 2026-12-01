<?php

namespace App\Http\Controllers\Api\V1\Admin\Time;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\Brand;
use App\Models\PlannerTask;
use App\Models\PlannerTemplate;
use App\Scopes\BrandScope;
use App\Services\Crm\CrmBrands;
use App\Services\Time\PlannerSettings;
use App\Services\Time\TimeAccess;
use App\Services\Time\TimeRefused;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Brands in the planner, for a manager (owner 2026-12-01: "some companies manage few brands and each of them have
 * their employees"): which brands there are and how each is set up — sharing the organisation's task types, tasks and
 * AI notes, or keeping its own (PlannerSettings) — and the two moves that separate brands that used to be one planner:
 * a brand goes its own way (or shares again), and the tasks and templates that have no brand are given to one.
 */
class BrandsController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        TimeAccess::assertManager($request->user());

        return response()->json($this->answer($request));
    }

    public function setup(Request $request, int $brand): JsonResponse
    {
        TimeAccess::assertManager($request->user());
        $row = $this->brand($request, $brand);
        $setup = $request->validate(['setup' => 'required|string|in:' . PlannerSettings::OWN . ',' . PlannerSettings::SHARED])['setup'];
        $before = PlannerSettings::setupOf((int) $row->id);
        if ($before !== $setup) {
            $setup === PlannerSettings::OWN ? PlannerSettings::start((int) $row->id) : PlannerSettings::share((int) $row->id);
            AuditLog::record('planner.brand_setup', $row, ['setup' => $setup], ['setup' => $before], $request->user(),
                "Planner set-up of {$row->name}: " . ($setup === PlannerSettings::OWN ? 'its own' : 'shared with the organisation'));
        }

        return response()->json($this->answer($request));
    }

    /** The tasks and templates that have no brand become this brand's; what already has a brand is left alone. */
    public function adopt(Request $request, int $brand): JsonResponse
    {
        TimeAccess::assertManager($request->user());
        $row = $this->brand($request, $brand);
        $moved = DB::transaction(fn () => [
            'tasks'     => PlannerTask::withoutGlobalScope(BrandScope::class)->whereNull('brand_id')->toBase()->update(['brand_id' => $row->id]),
            'templates' => PlannerTemplate::withoutGlobalScope(BrandScope::class)->whereNull('brand_id')->toBase()->update(['brand_id' => $row->id]),
        ]);
        AuditLog::record('planner.brand_adopt', $row, $moved, [], $request->user(), "Planner: {$moved['tasks']} tasks and {$moved['templates']} templates without a brand given to {$row->name}");

        return response()->json($this->answer($request) + ['moved' => $moved]);
    }

    /** A brand of this organisation the asker may work in. */
    private function brand(Request $request, int $id): Brand
    {
        $allowed = array_column(CrmBrands::for($request->user())['brands'], 'id');

        return in_array($id, $allowed, true) ? (Brand::query()->find($id) ?? throw TimeRefused::notFound()) : throw TimeRefused::notFound();
    }

    /** @return array<string, mixed> */
    private function answer(Request $request): array
    {
        $brands = CrmBrands::for($request->user())['brands'];
        $tasks = PlannerTask::withoutGlobalScope(BrandScope::class)->selectRaw('brand_id, count(*) as n')->groupBy('brand_id')->pluck('n', 'brand_id');
        $templates = PlannerTemplate::withoutGlobalScope(BrandScope::class)->whereNull('brand_id')->count();

        return [
            'brands' => array_map(fn (array $b) => $b + [
                'setup' => PlannerSettings::setupOf($b['id']),
                'tasks' => (int) ($tasks[$b['id']] ?? 0),
            ], $brands),
            // What belongs to no brand yet, and so shows under every one.
            'unbranded' => ['tasks' => (int) ($tasks[''] ?? $tasks[null] ?? 0), 'templates' => $templates],
        ];
    }
}
