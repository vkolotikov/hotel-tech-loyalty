<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Services\Appointments\VenueClock;
use App\Services\Booking\Setup\OwnRows;
use App\Http\Controllers\Controller;
use App\Models\KnowledgeCategory;
use App\Models\KnowledgeDocument;
use App\Models\KnowledgeItem;
use App\Services\KnowledgeService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class KnowledgeBaseController extends Controller
{
    public function __construct(protected KnowledgeService $knowledgeService) {}

    // ─── Categories ───

    public function indexCategories(Request $request): JsonResponse
    {
        $categories = KnowledgeCategory::where('organization_id', $request->user()->organization_id)
            ->withCount('items')
            ->orderBy('sort_order')
            ->orderBy('name')
            ->get();

        return response()->json($categories);
    }

    public function storeCategory(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name'        => 'required|string|max:120',
            'description' => 'nullable|string|max:1000',
            'priority'    => 'nullable|integer|min:0',
            'sort_order'  => 'nullable|integer|min:0',
            'is_active'   => 'nullable|boolean',
        ]);

        $category = KnowledgeCategory::create(array_merge($validated, [
            'organization_id' => $request->user()->organization_id,
        ]));

        return response()->json($category, 201);
    }

    public function updateCategory(Request $request, int $id): JsonResponse
    {
        $category = KnowledgeCategory::where('organization_id', $request->user()->organization_id)
            ->findOrFail($id);

        $validated = $request->validate([
            'name'        => 'filled|string|max:120',
            'description' => 'nullable|string|max:1000',
            'priority'    => 'nullable|integer|min:0',
            'sort_order'  => 'nullable|integer|min:0',
            'is_active'   => 'nullable|boolean',
        ]);

        $category->update($validated);

        return response()->json($category);
    }

    public function destroyCategory(Request $request, int $id): JsonResponse
    {
        $category = KnowledgeCategory::where('organization_id', $request->user()->organization_id)
            ->findOrFail($id);

        $category->delete();

        return response()->json(['message' => 'Deleted']);
    }

    // ─── Items ───

    public function indexItems(Request $request): JsonResponse
    {
        $query = KnowledgeItem::where('organization_id', $request->user()->organization_id)
            ->with('category:id,name');

        if ($request->category_id) {
            $query->where('category_id', $request->category_id);
        }

        if ($request->search) {
            $search = $request->search;
            $query->where(function ($q) use ($search) {
                $q->where('question', 'ILIKE', "%{$search}%")
                  ->orWhere('answer', 'ILIKE', "%{$search}%");
            });
        }

        $today = VenueClock::today((int) $request->user()->organization_id);
        // The id last: answers of one priority and use are otherwise in no order PostgreSQL has to keep, and the list
        // moved about between two readings (CI on PostgreSQL 18, 2026-12-05).
        $items = $query->orderByDesc('priority')->orderByDesc('use_count')->orderBy('id')->get()
            ->map(fn (KnowledgeItem $item) => $this->shown($item, $today))->all();

        // The list as it always was (the full admin's page reads an array), each answer with its controls and how
        // its dates stand today. `?controls=1` (HexaTech CRM's form) adds what the form offers and the venue's day.
        if (! $request->boolean('controls')) {
            return response()->json($items);
        }

        return response()->json(['items' => $items, 'today' => $today, 'controls' => [
            'markets' => KnowledgeItem::MARKETS, 'markets_max' => KnowledgeItem::MARKETS_MAX, 'use_in' => KnowledgeItem::USE_IN,
        ]]);
    }

    public function storeItem(Request $request): JsonResponse
    {
        $this->cleanMarkets($request);
        $validated = $request->validate([
            'category_id' => ['nullable', OwnRows::rule('knowledge_categories')],
            'question'    => 'required|string|max:500',
            'answer'      => 'required|string|max:5000',
            'keywords'    => 'nullable|array',
            'keywords.*'  => 'string|max:50',
            'priority'    => 'nullable|integer|min:0',
            'is_active'   => 'nullable|boolean',
        ] + $this->controlRules());
        $this->checkControls($validated, null);

        $item = KnowledgeItem::create(array_merge($validated, [
            'organization_id' => $request->user()->organization_id,
        ]));

        // Read again: a control that was not sent has the table's default, which the new model does not know.
        return response()->json($this->shown($item->refresh()->load('category:id,name'), VenueClock::today((int) $item->organization_id)), 201);
    }

    public function updateItem(Request $request, int $id): JsonResponse
    {
        $item = KnowledgeItem::where('organization_id', $request->user()->organization_id)
            ->findOrFail($id);

        $this->cleanMarkets($request);
        $validated = $request->validate([
            'category_id' => ['nullable', OwnRows::rule('knowledge_categories')],
            'question'    => 'filled|string|max:500',
            'answer'      => 'filled|string|max:5000',
            'keywords'    => 'nullable|array',
            'keywords.*'  => 'string|max:50',
            'priority'    => 'nullable|integer|min:0',
            'is_active'   => 'nullable|boolean',
        ] + $this->controlRules());
        $this->checkControls($validated, $item);

        $item->update($validated);

        return response()->json($this->shown($item->load('category:id,name'), VenueClock::today((int) $item->organization_id)));
    }

    /**
     * The four controls of an answer (owner 2026-12-05; docs/crm-knowledge-controls.md). Each is taken only when
     * sent, so a form that does not know them (the full admin's) leaves them as they are.
     *
     * `use_in` and `always_in_emails` are required columns with a default: there is no "empty" for either, so a
     * null or an empty text is refused here with a sentence and never reaches the table (`filled`, never
     * `nullable`, and not in the model's REQUIRED: a choice of three and a switch are not fields a form empties).
     * The markets and the two dates may be emptied: null is every market, and no first or last day.
     */
    private function controlRules(): array
    {
        return [
            'markets'          => 'nullable|array|max:' . KnowledgeItem::MARKETS_MAX,
            'markets.*'        => ['string', Rule::in(KnowledgeItem::MARKETS)],
            'use_in'           => ['filled', 'string', Rule::in(KnowledgeItem::USE_IN)],
            'always_in_emails' => 'filled|boolean',
            'valid_from'       => 'nullable|date_format:Y-m-d',
            'valid_until'      => 'nullable|date_format:Y-m-d',
        ];
    }

    /** Country codes as the rule reads them: upper-case, each once. Anything that is no text is left for the rule to refuse. */
    private function cleanMarkets(Request $request): void
    {
        $markets = $request->input('markets');
        if (! is_array($markets)) {
            return;
        }
        $clean = [];
        foreach ($markets as $code) {
            $code = is_string($code) ? strtoupper(trim($code)) : $code;
            if (! is_string($code) || ! in_array($code, $clean, true)) {
                $clean[] = $code;
            }
        }
        $request->merge(['markets' => $clean]);
    }

    /**
     * What one field cannot say alone, judged on the answer as it will be saved: the last day is not before the
     * first, and an answer for the website's assistant alone is not also pinned to every email. Each is asked
     * only of a request that sends one of the two fields it is about, so a form that knows none of them (the
     * full admin's) saves its own fields whatever the controls hold.
     */
    private function checkControls(array $validated, ?KnowledgeItem $item): void
    {
        $sent = fn (string ...$keys) => array_intersect_key($validated, array_flip($keys)) !== [];
        $will = fn (string $key, mixed $new) => array_key_exists($key, $validated) ? $validated[$key] : ($item ? $item->{$key} : $new);
        [$from, $until] = [$will('valid_from', null), $will('valid_until', null)];
        if ($sent('valid_from', 'valid_until') && $from !== null && $until !== null && $until < $from) {
            throw ValidationException::withMessages(['valid_until' => ['The last day cannot be before the first day.']]);
        }
        if ($sent('use_in', 'always_in_emails') && $will('use_in', KnowledgeItem::USE_ALL) === KnowledgeItem::USE_CHAT
            && filter_var($will('always_in_emails', false), FILTER_VALIDATE_BOOLEAN)) {
            throw ValidationException::withMessages(['always_in_emails' => ['An answer for the website chat only cannot be included in every email.']]);
        }
    }

    /** An answer as the lists and the forms read it: its columns, its markets as a list, and how its dates stand on the venue's day. */
    private function shown(KnowledgeItem $item, string $today): array
    {
        return [...$item->toArray(), 'markets' => $item->marketList(), 'validity' => $item->validityOn($today)];
    }

    public function destroyItem(Request $request, int $id): JsonResponse
    {
        $item = KnowledgeItem::where('organization_id', $request->user()->organization_id)
            ->findOrFail($id);

        $item->delete();

        return response()->json(['message' => 'Deleted']);
    }

    // ─── Documents ───

    public function indexDocuments(Request $request): JsonResponse
    {
        $docs = KnowledgeDocument::where('organization_id', $request->user()->organization_id)
            ->orderByDesc('created_at')
            ->get();

        return response()->json($docs);
    }

    public function uploadDocument(Request $request): JsonResponse
    {
        $request->validate([
            // No .doc (2026-11-08): there is no text extractor for it (KnowledgeService::processDocument reads PDF,
            // DOCX and plain text), so such a document could only ever fail.
            'file' => 'required|file|max:10240|mimes:pdf,docx,txt',
        ]);

        $file = $request->file('file');
        $path = \App\Services\MediaService::upload($file, 'knowledge-documents');

        $doc = KnowledgeDocument::create([
            'organization_id'   => $request->user()->organization_id,
            'file_name'         => $file->getClientOriginalName(),
            'file_path'         => $path,
            'mime_type'         => $file->getMimeType(),
            'size_bytes'        => $file->getSize(),
            'processing_status' => 'pending',
        ]);

        // Process document immediately (could be dispatched to a queue in production)
        $this->knowledgeService->processDocument($doc);
        $doc->refresh();

        return response()->json($doc, 201);
    }

    public function destroyDocument(Request $request, int $id): JsonResponse
    {
        $doc = KnowledgeDocument::where('organization_id', $request->user()->organization_id)
            ->findOrFail($id);

        // Delete the file from whichever disk it is stored on (local or cloud).
        \App\Services\MediaService::delete($doc->file_path);

        $doc->delete();

        return response()->json(['message' => 'Deleted']);
    }

    /**
     * AI-extract a draft list of FAQ items from a free-form blob of source
     * text. The admin reviews the result on the frontend, edits if needed,
     * then calls bulkImportFaqs to actually persist.
     */
    public function extractFaqs(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'source_text' => 'required|string|min:50|max:20000',
            'max_items'   => 'nullable|integer|min:1|max:30',
        ]);

        // Refused with ai_budget_used_up (403) once the month's AI allowance is spent, before the provider is asked;
        // a provider failure is ai_failed (502). Both are AiHelperRefused, rendered by the handler.
        $items = $this->knowledgeService->generateFaqsFromText(
            $validated['source_text'],
            $validated['max_items'] ?? 12,
            (int) $request->user()->organization_id,
        );

        if (empty($items)) {
            return response()->json([
                'items'   => [],
                'message' => 'The AI found no questions to answer in this text. Try a longer or more detailed text.',
            ], 200);
        }

        return response()->json(['items' => $items]);
    }

    /**
     * Persist a reviewed batch of FAQ items into the knowledge base.
     */
    public function bulkImportFaqs(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'category_id'        => ['nullable', OwnRows::rule('knowledge_categories')],
            'items'              => 'required|array|min:1|max:50',
            'items.*.question'   => 'required|string|max:500',
            'items.*.answer'     => 'required|string|max:5000',
            'items.*.keywords'   => 'nullable|array',
            'items.*.keywords.*' => 'string|max:50',
        ]);

        $orgId = $request->user()->organization_id;

        // Make sure a default "AI Generated" category exists if no category was picked.
        $categoryId = $validated['category_id'] ?? null;
        if (!$categoryId) {
            $category = KnowledgeCategory::firstOrCreate(
                ['organization_id' => $orgId, 'name' => 'AI Generated'],
                ['description' => 'FAQ items auto-extracted from source text', 'priority' => 5, 'sort_order' => 0, 'is_active' => true]
            );
            $categoryId = $category->id;
        }

        $created = [];
        foreach ($validated['items'] as $row) {
            $created[] = KnowledgeItem::create([
                'organization_id' => $orgId,
                'category_id'     => $categoryId,
                'question'        => $row['question'],
                'answer'          => $row['answer'],
                'keywords'        => $row['keywords'] ?? [],
                'priority'        => 0,
                'use_count'       => 0,
                'is_active'       => true,
            ]);
        }

        return response()->json([
            'created_count' => count($created),
            'items'         => $created,
        ], 201);
    }

    /** Whether a document is what holds today or background only (history and marketing). */
    public function updateDocument(Request $request, int $id): JsonResponse
    {
        $doc = KnowledgeDocument::where('organization_id', $request->user()->organization_id)
            ->findOrFail($id);
        $data = $request->validate(['reference_only' => 'required|boolean']);
        $doc->update(['reference_only' => $data['reference_only']]);

        return response()->json($doc);
    }

    public function reprocessDocument(Request $request, int $id): JsonResponse
    {
        $doc = KnowledgeDocument::where('organization_id', $request->user()->organization_id)
            ->findOrFail($id);

        $this->knowledgeService->processDocument($doc);
        $doc->refresh();

        return response()->json($doc);
    }
}
