<?php

namespace App\Services;

use App\Exceptions\AiHelperRefused;
use App\Models\Brand;
use App\Models\KnowledgeDocument;
use App\Models\KnowledgeItem;
use App\Models\Organization;
use App\Scopes\BrandScope;
use App\Services\Appointments\VenueClock;
use App\Services\Crm\EmailPriceCheck;
use App\Services\Crm\EmailQuestionPlan;
use App\Services\Crm\PriceLists;
use App\Services\Crm\SalesProfile;
use App\Services\Crm\SalesQuestionSearch;
use App\Services\Integrations\FdsBuilderKnowledge;
use App\Support\TextRoom;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Log;

class KnowledgeService
{
    /**
     * Multi-lingual stop words. These are lexical filler that would otherwise
     * match almost every FAQ entry and drown out real signal. The list
     * deliberately covers the main languages the widget ships to (EN/ES/FR/
     * DE/IT/PT/RU) — adding a language here costs ~40 bytes, missing one
     * causes every German "wo ist" query to match every entry mentioning "der".
     */
    private const STOP_WORDS = [
        // English
        'the','and','for','are','but','not','you','all','can','had','her','was','one',
        'our','out','has','have','been','some','them','than','its','over','such','that',
        'this','with','will','each','from','they','were','which','their','said','what',
        'when','who','how','does','your','about','would','there','could','other','into',
        'more','also','any','tell','please','want','need','like','just','know','is','it',
        'be','to','of','in','on','at','as','by','or','if','so','do','am','my','me','we',
        // Spanish
        'que','por','con','las','los','una','uno','del','para','como','pero','este','esta',
        'esto','muy','tambien','donde','cuando','porque','porqué','hola','gracias','tengo',
        'tiene','puedo','puede','hay','quiero','necesito',
        // French
        'que','pour','avec','les','des','une','cette','dans','mais','comme','aussi','tres',
        'très','ou','où','quand','pourquoi','bonjour','merci','est','sont','avez','avoir',
        'voudrais','peux','peut','besoin',
        // German
        'der','die','das','und','mit','für','von','ein','eine','einen','auf','nicht','wie',
        'wo','wann','warum','ist','sind','hat','haben','ich','sie','möchte','mochte','brauche',
        // Italian
        'che','per','con','una','uno','del','della','dei','degli','delle','come','ma',
        'molto','dove','quando','perche','perché','ciao','grazie','sono','hai','ho','vorrei',
        // Portuguese
        'que','para','com','uma','dos','das','como','mas','muito','onde','quando','porque',
        'por que','ola','olá','obrigado','obrigada','tenho','tem','queria','quero','preciso',
        // Russian (Cyrillic — lowercased)
        'что','как','для','или','это','тот','так','что','где','когда','почему','привет',
        'спасибо','есть','нет','хочу','нужно','можно','мне','вы','мы','они','он','она',
    ];

    /**
     * Tokenise a natural-language query into scoring words. Works for
     * Latin-script AND non-Latin scripts (Cyrillic, Greek, CJK etc.) — we
     * split on whitespace and punctuation, lowercase, drop short/filler
     * tokens. CJK: since there are no word boundaries, we fall back to
     * treating each 2+ char n-gram-like chunk the way we split gives a
     * practical signal for FAQ matching. Good enough without a tokeniser.
     */
    private function tokeniseQuery(string $query): array
    {
        $q = mb_strtolower(trim($query), 'UTF-8');
        // Split on any non-letter/non-digit in a unicode-aware way.
        $raw = preg_split('/[^\p{L}\p{N}]+/u', $q, -1, PREG_SPLIT_NO_EMPTY);
        if (!$raw) return [];

        $words = [];
        foreach ($raw as $w) {
            $len = mb_strlen($w, 'UTF-8');
            // Latin-script words need 3+ chars to mean something; for non-Latin
            // (Cyrillic, CJK, Arabic, Hebrew…) a 2-char token often carries
            // real meaning, so we keep those.
            $isLatin = preg_match('/^[a-z0-9]+$/u', $w) === 1;
            if ($isLatin && $len < 3) continue;
            if ($len < 2) continue;
            if (in_array($w, self::STOP_WORDS, true)) continue;
            $words[] = $w;
        }
        return array_values(array_unique($words));
    }

    /**
     * Search knowledge items relevant to a query. Fetches a superset by
     * case-insensitive text and keyword matches, then scores by how many tokens the item's
     * question/answer/keywords hit (weighted: question > keywords > answer),
     * boosted by the admin-set priority. Returns the top $limit items.
     */
    public function searchRelevantItems(string $query, int $orgId, int $limit = 5, ?int $brandId = null): Collection
    {
        $brand = $this->resolveBrand($orgId, $brandId);

        return $this->ranked($this->usable($orgId, $brand, KnowledgeItem::USE_CHAT), $this->words($query), $limit, $brand);
    }

    private function resolveBrand(int $orgId, ?int $id): ?Brand
    {
        $id ??= Brand::currentOrDefaultIdForOrg($orgId);
        return $id === null ? null : Brand::query()->where('organization_id', $orgId)->findOrFail($id);
    }

    /**
     * The brand's library as it is kept: every active answer. A reader that hands an answer to a customer, a draft
     * or a model takes it from usable(), never from here.
     *
     * @return Builder<KnowledgeItem>
     */
    private function items(int $orgId, ?Brand $brand): Builder
    {
        return KnowledgeItem::withoutGlobalScope(BrandScope::class)->where('organization_id', $orgId)
            ->where(fn ($q) => $q->where('brand_id', $brand?->id)->when($brand?->is_default, fn ($q) => $q->orWhereNull('brand_id')))
            ->when(FdsBuilderKnowledge::owns($brand), fn ($q) => $q->where(fn ($q) => $q->whereNull('source_key')
                ->orWhere('source_key', 'not like', FdsBuilderKnowledge::PREFIX.'%')
                ->orWhere('source_checked_at', '>=', now()->subHours(FdsBuilderKnowledge::FRESH_HOURS))))
            ->active();
    }

    /**
     * The answers a reader may use, by the one rule (KnowledgeItem::usableFor, owner 2026-12-05): its channel, the
     * market when one is known, and the venue's day.
     *
     * @return array{sure: Builder<KnowledgeItem>, labelled: ?Builder<KnowledgeItem>, markets: array<int, list<string>>}
     */
    private function usable(int $orgId, ?Brand $brand, string $channel, ?string $market = null): array
    {
        return KnowledgeItem::usableFor($this->items($orgId, $brand), $channel, $market, VenueClock::today($orgId));
    }

    /**
     * Ranked answers for a reader: from those sure to be for it and, only when none of them matches, from the
     * answers that name markets while the market is not known, each with its markets in its title.
     *
     * @param array{sure: Builder<KnowledgeItem>, labelled: ?Builder<KnowledgeItem>, markets: array<int, list<string>>} $use
     */
    private function ranked(array $use, array $words, int $limit, ?Brand $brand = null): Collection
    {
        $items = $this->rankedItems(clone $use['sure'], $words, $limit, $brand);
        if ($items->isNotEmpty() || ! $use['labelled']) {
            return $items;
        }

        return $this->relabelled($this->rankedItems(clone $use['labelled'], $words, $limit, $brand), $use['markets']);
    }

    /**
     * In memory only: each title names the answer's markets, and the row is left clean, so nothing saves the label.
     *
     * @param Collection<int, KnowledgeItem> $items
     * @param array<int, list<string>> $markets
     * @return Collection<int, KnowledgeItem>
     */
    private function relabelled(Collection $items, array $markets): Collection
    {
        return $items->each(function (KnowledgeItem $item) use ($markets) {
            $item->setAttribute('question', KnowledgeItem::labelled((string) $item->question, $markets[$item->id] ?? []));
            $item->syncOriginalAttribute('question');
        });
    }

    /**
     * What the website's assistant may be trained on, from a library the caller scoped: the same rule, with no
     * market known, so an answer for some markets goes with them in its title.
     *
     * @param Builder<KnowledgeItem> $library
     * @return Collection<int, KnowledgeItem>
     */
    public function forChatTraining(Builder $library, int $orgId): Collection
    {
        return $this->everyUsable($library, $orgId, KnowledgeItem::USE_CHAT);
    }

    /**
     * Every answer of a library the caller scoped that a reader without a question and without a market may use,
     * by the one rule: for its channel (KnowledgeItem::USE_ALL for a reader that serves them all, such as the
     * Content planner) and inside its dates on the venue's day. No question is asked here, so there is nothing
     * for an answer kept for some markets to be the last resort of: it is handed over after the others, with its
     * markets in its title, and the reader sees whom it is for.
     *
     * @param Builder<KnowledgeItem> $library the caller's own scope, order and relations; consumed
     * @return Collection<int, KnowledgeItem>
     */
    public function everyUsable(Builder $library, int $orgId, string $channel): Collection
    {
        $use = KnowledgeItem::usableFor($library, $channel, null, VenueClock::today($orgId));
        $items = $use['sure']->get();

        return $use['labelled'] ? $items->concat($this->relabelled($use['labelled']->get(), $use['markets']))->values() : $items;
    }

    private function words(string $query): array
    {
        return array_slice($this->tokeniseQuery(mb_substr($query, 0, 8000)), 0, 60);
    }

    /** @param Builder<KnowledgeItem> $base */
    private function rankedItems(Builder $base, array $words, int $limit, ?Brand $brand = null): Collection
    {
        if (empty($words)) {
            return $base->orderByDesc('priority')->orderByDesc('use_count')->orderBy('id')->limit($limit)->get();
        }

        // Pull a broader candidate set so the scoring step has material to work
        // with — a single matching token shouldn't exclude an item that would
        // have scored high on others.
        $matches = $base
            ->where(function ($q) use ($words) {
                foreach ($words as $word) {
                    $q->orWhereLike('question', "%{$word}%")
                      ->orWhereLike('answer', "%{$word}%")
                      ->orWhereJsonContains('keywords', $word);
                }
            });
        $candidates = (clone $matches)->orderByDesc('priority')->orderByDesc('use_count')
            ->limit(max(25, $limit * 5))->get();
        if (FdsBuilderKnowledge::owns($brand)) {
            // Existing FAQs can have years of use counts. Let fresh catalog matches compete on relevance from day one.
            $catalog = (clone $matches)->where('source_key', 'like', FdsBuilderKnowledge::PREFIX.'%')
                ->orderBy('id')->limit(64)->get();
            $candidates = $candidates->concat($catalog)->unique('id')->values();
        }

        if ($candidates->isEmpty()) {
            return $candidates;
        }

        // Score each candidate by weighted hit count. Priority is a multiplier
        // so an admin-flagged "featured" item outranks a generic match.
        $scored = $candidates->map(function ($item) use ($words) {
            $q = mb_strtolower((string) $item->question, 'UTF-8');
            $a = mb_strtolower((string) $item->answer, 'UTF-8');
            $kw = is_array($item->keywords) ? array_map(fn($k) => mb_strtolower((string) $k, 'UTF-8'), $item->keywords) : [];

            $score = 0;
            foreach ($words as $w) {
                if (str_contains($q, $w))  $score += 3;
                if (in_array($w, $kw, true)) $score += 2;
                if (str_contains($a, $w))  $score += 1;
            }
            // Priority: 0–10 from admin. Add it (not multiply) so a priority-10
            // item still needs SOME textual signal to surface.
            $score += (int) ($item->priority ?? 0);
            $item->setAttribute('_score', $score);
            return $item;
        });

        return $scored
            ->sortByDesc(fn($i) => $i->getAttribute('_score'))
            ->take($limit)
            ->values();
    }

    /** @return Builder<KnowledgeDocument> */
    private function documents(int $orgId, ?Brand $brand): Builder
    {
        return KnowledgeDocument::withoutGlobalScope(BrandScope::class)->where('organization_id', $orgId)
            ->where(fn ($q) => $q->where('brand_id', $brand?->id)->when($brand?->is_default, fn ($q) => $q->orWhereNull('brand_id')))
            ->completed()->whereNotNull('extracted_text');
    }

    public function inventory(Brand $brand): array
    {
        return ['answers' => $this->items((int) $brand->organization_id, $brand)->count(),
            'documents' => $this->documents((int) $brand->organization_id, $brand)->count()];
    }

    public function captureSources(Brand $brand): array
    {
        $sources = [];
        $remaining = 80000;
        // Prices stay in the live source. A profile captured today must not turn them into permanent company facts.
        // The profile serves every channel and every market, so it is drawn only from answers that do (and whose
        // dates hold): one for the chat alone, for emails alone or for some markets is no company fact.
        $base = $this->usable((int) $brand->organization_id, $brand, KnowledgeItem::USE_ALL)['sure']
            ->when(FdsBuilderKnowledge::owns($brand), fn ($q) => $q->where(fn ($q) => $q->whereNull('source_key')
                ->orWhere('source_key', 'not like', FdsBuilderKnowledge::PREFIX.'%')));
        $items = $this->rankedItems($base, [], 80);
        foreach ($items as $item) {
            $text = mb_substr((string) $item->answer, 0, min(4500, $remaining));
            if ($text !== '') {
                $sources['answer-'.$item->id] = ['type' => 'knowledge_answer', 'title' => $item->question, 'text' => $text];
                $remaining -= mb_strlen($text);
            }
        }
        foreach ($this->documents((int) $brand->organization_id, $brand)->latest('updated_at')->limit(8)->cursor() as $doc) {
            $text = (string) $doc->extracted_text;
            $length = mb_strlen($text);
            if ($length > 10000) {
                $text = mb_substr($text, 0, 4000)."\n…\n".mb_substr($text, intdiv($length, 2) - 1500, 3000)."\n…\n".mb_substr($text, -3000);
            }
            $sources['document-'.$doc->id] = ['type' => 'knowledge_document', 'title' => $doc->file_name, 'text' => $text];
        }
        return $sources;
    }

    private function identifierHit(string $text, string $id): bool
    {
        return (bool) preg_match('/(?<![\pL\d-])'.preg_quote($id, '/').'(?![\pL\d-])/iu', $text);
    }

    /**
     * @param ?string $market the enquiry's market (EmailPricing::market), null when it is not known
     */
    public function forSalesQuestions(Brand $brand, array $plan, ?string $market = null): array
    {
        $orgId = (int) $brand->organization_id;
        $terms = collect($plan['questions'])->map(fn ($q) => implode(' ', [$q['need'], $q['search'], $q['alternate'], $q['price_subject'] ?? '']))->implode(' ');
        $use = $this->usable($orgId, $brand, KnowledgeItem::USE_EMAIL, $market);

        return (new SalesQuestionSearch)->retrieve($plan, $this->salesItems($use['sure'], $brand, $terms),
            $this->documents($orgId, $brand), $this->tokeniseQuery(...),
            $use['labelled'] ? $this->salesItems($use['labelled'], $brand, $terms) : null, $use['markets']);
    }

    /**
     * Pen engraving, packaging and shipping have their own builder tariff.
     *
     * @param Builder<KnowledgeItem> $items
     * @return Builder<KnowledgeItem>
     */
    private function salesItems(Builder $items, Brand $brand, string $terms): Builder
    {
        if (FdsBuilderKnowledge::owns($brand) && preg_match('/(?:\bcards?\b|kaart|visiit|cartes?\b|tarjet|karte|карт)/iu', $terms)
            && ! preg_match('/\b(?:pens?|parker|jotter|sonnet|stylo\pL*|kugelschreiber\pL*|bol[ií]grafo\pL*|ручк\pL*|pastapliiats\pL*)\b/iu', $terms)) {
            $items->where(fn ($q) => $q->whereNull('source_key')->orWhereNotLike('source_key', FdsBuilderKnowledge::PREFIX.'pens.%'));
        }

        return $items;
    }

    /**
     * What the brand's library calls things, for a search that must use its words.
     * @return list<string>
     */
    public function salesTitles(Brand $brand, int $limit = 60, ?string $market = null): array
    {
        $use = $this->usable((int) $brand->organization_id, $brand, KnowledgeItem::USE_EMAIL, $market);
        $titles = fn (Builder $items, int $most) => $items->orderByDesc('priority')->orderBy('id')->limit($most)->pluck('question');
        $found = $titles($use['sure'], $limit);
        // With no market known an answer for some markets may still be the one handed over: its words are search words too.
        if ($use['labelled'] && $found->count() < $limit) {
            $found = $found->concat($titles($use['labelled'], $limit - $found->count()));
        }

        return $found->map(fn ($title) => mb_substr(trim((string) $title), 0, 90))->filter()->unique()->values()->all();
    }

    /**
     * Every currency the brand's current answers price in, most used first: the price list as a whole, whatever
     * one search returns (EmailPricing::settle). With the enquiry's market it is the price list for that market:
     * only the answers an email to it may use are counted, so a list kept for another market is no price for this
     * one. With no market known every answer an email may use counts, scoped or not.
     *
     * @return list<string>
     */
    public function priceCurrencies(Brand $brand, ?string $house, ?string $market = null): array
    {
        $use = $this->usable((int) $brand->organization_id, $brand, KnowledgeItem::USE_EMAIL, $market);
        $answers = $use['sure']->pluck('answer');
        if ($use['labelled']) {
            $answers = $answers->concat($use['labelled']->pluck('answer'));
        }

        return \App\Services\Crm\EmailPricing::listed($answers->implode("\n"), $house);
    }

    /** How many answers every email draft is handed, and how much of each. */
    private const PINNED = 5;

    private const PINNED_LENGTH = 1200;

    /**
     * The answers a manager pinned (`always_in_emails`), added to what a search found for an email draft: usable
     * for the enquiry's market by the same rule, five at most by priority, each cut to 1,200 characters, and none
     * the search already returned. They are current answers of the brand like any other, so the price check and
     * the terms guard read them as they read the rest. With no market known only the pinned answers that name no
     * market are added: no question asked for the others.
     *
     * @param array<string, mixed> $knowledge what a search returned (forSales, forSalesQuestions): its `answers` grow
     * @return array<string, mixed>
     */
    public function withPinned(array $knowledge, Brand $brand, ?string $market = null): array
    {
        $use = $this->usable((int) $brand->organization_id, $brand, KnowledgeItem::USE_EMAIL, $market);
        $have = array_flip(array_column($knowledge['answers'], 'id'));
        $pinned = $use['sure']->where('always_in_emails', true)->orderByDesc('priority')->orderBy('id')
            ->limit(self::PINNED + count($have))->get();
        $added = 0;
        foreach ($pinned as $item) {
            if (isset($have['faq-'.$item->id])) {
                continue;
            }
            $knowledge['answers'][] = ['id' => 'faq-'.$item->id, 'kind' => 'pinned_brand_answer',
                'question' => mb_substr((string) $item->question, 0, 500), 'answer' => TextRoom::fit((string) $item->answer, self::PINNED_LENGTH),
                'updated' => $item->source_checked_at ?? $item->updated_at?->toDateString()];
            if (++$added === self::PINNED) {
                break;
            }
        }

        return $knowledge;
    }

    /** An answer is a price list when it states at least this many amounts; how much of one is handed over, and of all. */
    private const PRICE_LIST_AMOUNTS = 3;

    private const PRICE_LIST_LENGTH = 4000;

    private const PRICE_LISTS_LENGTH = 10000;

    /**
     * The brand's price lists for what the enquiry is about (PriceLists::about), added to what a search found for
     * an email draft. A search answers what the newest message asks, and a message that continues a conversation
     * names no product: a draft for 1,000 metal cards in boxes was handed the digital-profile prices and stated
     * none (the final check of 2026-12-06). Usable for the enquiry's market by the same rule as every answer, none
     * the search already returned, and they are current answers like any other: the price check reads them as it
     * reads the rest. A reseller's enquiry is not handed the retail lists (SalesQuestionSearch keeps them from it),
     * and an answer about the reseller programme is no list for anyone else. A list is handed over in whole lines
     * (TextRoom): where the search returned the same list cut to the room it had left, the whole one takes its place.
     *
     * @param array<string, mixed> $knowledge what a search returned (forSales, forSalesQuestions): its `answers` grow
     * @param string $about what the enquiry is about: what its form recorded, the customer's own words, the lead's notes
     * @return array<string, mixed>
     */
    public function withPriceLists(array $knowledge, Brand $brand, string $about, ?string $market = null): array
    {
        if (($knowledge['plan']['partner_purchase'] ?? false) || EmailQuestionPlan::partner($about)) {
            return $knowledge;
        }
        $use = $this->usable((int) $brand->organization_id, $brand, KnowledgeItem::USE_EMAIL, $market);
        $lists = [];
        foreach ($this->salesItems($use['sure'], $brand, $about)->orderBy('id')->cursor() as $item) {
            $marks = $item->question.' '.implode(' ', $item->keywords ?? []);
            if (count(EmailPriceCheck::amountsIn((string) $item->answer, '', true)) >= self::PRICE_LIST_AMOUNTS
                && ! SalesQuestionSearch::forProgramme($marks, (string) $item->question)) {
                $lists[$item->id] = ['marks' => $marks, 'item' => $item];
            }
        }
        $have = array_flip(array_column($knowledge['answers'], 'id'));
        $remaining = self::PRICE_LISTS_LENGTH;
        foreach (PriceLists::about(array_map(fn ($list) => $list['marks'], $lists), $about) as $id) {
            $item = $lists[$id]['item'];
            $answer = TextRoom::fit((string) $item->answer, min(self::PRICE_LIST_LENGTH, $remaining));
            $found = $have['faq-'.$id] ?? null;
            if ($answer === '' || ($found !== null && mb_strlen((string) $knowledge['answers'][$found]['answer']) >= mb_strlen($answer))) {
                continue;
            }
            $remaining -= mb_strlen($answer);
            if ($found !== null) {
                $knowledge['answers'][$found]['answer'] = $answer;

                continue;
            }
            $knowledge['answers'][] = ['id' => 'faq-'.$id, 'kind' => 'price_list_for_this_enquiry',
                'question' => mb_substr((string) $item->question, 0, 500), 'answer' => $answer,
                'updated' => $item->source_checked_at ?? $item->updated_at?->toDateString()];
        }

        return $knowledge;
    }

    /**
     * The answers of one set that the pooled search matches: those naming a model reference exactly, then the ranked ones.
     *
     * @param Builder<KnowledgeItem> $base left as it was: read through copies
     * @param list<string> $ids
     * @param list<string> $words
     * @return Collection<int, KnowledgeItem>
     */
    private function salesMatches(Builder $base, array $ids, array $words, Brand $brand): Collection
    {
        $matched = $words ? $this->rankedItems(clone $base, $words, 12, $brand) : collect();
        $exact = collect();
        if ($ids) {
            $candidates = (clone $base)->where(function ($q) use ($ids) {
                foreach ($ids as $id) {
                    $q->orWhereLike('question', "%{$id}%")->orWhereLike('answer', "%{$id}%")->orWhereJsonContains('keywords', $id);
                }
            })->orderByDesc('priority')->orderBy('id')->cursor();
            foreach ($candidates as $item) {
                $content = $item->question.' '.$item->answer.' '.implode(' ', $item->keywords ?? []);
                if (array_any($ids, fn ($id) => $this->identifierHit($content, $id))) {
                    $exact->push($item);
                    if ($exact->count() >= 12) {
                        break;
                    }
                }
            }
        }

        return $exact->concat($matched)->unique('id');
    }

    /**
     * Match exact model references first, then rank relevant brand answers and document passages.
     *
     * @param ?string $market the enquiry's market (EmailPricing::market), null when it is not known
     */
    public function forSales(string $query, Brand $brand, ?string $market = null): array
    {
        $query = mb_strtolower(mb_substr($query, 0, 8000));
        preg_match_all('/(?<![\pL\d-])(?=[\pL\d.-]{1,40}(?![\pL\d.-]))(?=[\pL\d.-]*\d)\pL[\pL\d]*(?:[-.][\pL\d]+)*(?![\pL\d-])/u', $query, $matches);
        $ids = array_slice(array_unique($matches[0]), 0, 12);
        $words = $this->words($query);
        foreach ([
            ['pricing', 'price', 'tarif', 'precio', 'prix', 'preis', 'цена'],
            ['shipping', 'delivery', 'livraison', 'entrega', 'versand', 'доставка'],
            ['sample', 'échantillon', 'muestra', 'muster', 'образец'],
            ['invoice', 'facture', 'factura', 'rechnung', 'счёт'],
        ] as $terms) {
            if (array_intersect($words, $terms)) {
                $words = array_values(array_unique([...$words, ...$terms]));
            }
        }
        $use = $this->usable((int) $brand->organization_id, $brand, KnowledgeItem::USE_EMAIL, $market);
        $base = $this->salesItems($use['sure'], $brand, $query);
        // The answers that name markets, while this enquiry's is not known: only where nothing else matches.
        $others = $use['labelled'] ? $this->salesItems($use['labelled'], $brand, $query) : null;
        $items = $this->salesMatches($base, $ids, $words, $brand);
        if ($items->isEmpty() && $others) {
            $items = $this->salesMatches($others, $ids, $words, $brand);
        }
        if ($items->isEmpty() && ! $ids) {
            $items = $this->rankedItems($base, [], 4);
            if ($items->isEmpty() && $others) {
                $items = $this->rankedItems($others, [], 4);
            }
        }
        $answers = [];
        $remaining = 22000;
        foreach ($items->take(12) as $item) {
            // One that names markets says so after its title, added once the title is cut: a long title never loses it.
            $question = KnowledgeItem::labelled(mb_substr((string) $item->question, 0, 500), $use['markets'][$item->id] ?? []);
            $answer = TextRoom::fit((string) $item->answer, 4500);
            $length = mb_strlen($question) + mb_strlen($answer);
            if ($remaining < 1) {
                break;
            }
            if ($length > $remaining) {
                continue;
            }
            $answers[] = ['id' => 'faq-'.$item->id, 'kind' => str_starts_with((string) $item->source_key, FdsBuilderKnowledge::PREFIX)
                ? 'public_catalog' : 'active_brand_answer', 'question' => $question, 'answer' => $answer];
            $remaining -= $length;
        }

        return ['answers' => $answers, 'documents' => $this->excerpts(array_unique([...$ids, ...$words]), (int) $brand->organization_id, $brand, $ids)];
    }

    /**
     * What an assistant answers a visitor from. `$channel` says who reads it: the website's assistant, which
     * answers by itself (the default), or KnowledgeItem::USE_EMAIL for a draft a person sends (the inbox's
     * ReplyDrafter). Neither knows the visitor's market, so an answer for some markets is used only when no other
     * matches, with its markets in its title.
     */
    public function getKnowledgeContext(string $query, int $orgId, ?int $brandId = null, bool $countUse = true, string $channel = KnowledgeItem::USE_CHAT): string
    {
        $brand = $this->resolveBrand($orgId, $brandId);
        $words = $this->words($query);
        $items = $this->ranked($this->usable($orgId, $brand, $channel), $words, 5, $brand);
        if ($countUse && $items->isNotEmpty()) {
            $this->items($orgId, $brand)->whereKey($items->pluck('id')->all())->increment('use_count');
        }

        $parts = [];
        if ($brand && ($facts = app(SalesProfile::class)->publicFacts($brand))) {
            $parts[] = "Reviewed company facts for customers:\n".json_encode($facts, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
        }
        foreach ($items as $item) {
            $parts[] = "Q: {$item->question}\nA: {$item->answer}";
        }
        foreach ($this->excerpts($words, $orgId, $brand) as $doc) {
            // A background document is history and marketing: the visitor's assistant is told so with the passage.
            $parts[] = $doc['kind'] === 'background_document'
                ? "From background document \"{$doc['title']}\" (history and marketing, may be out of date: never quote a price, a delivery time or a promise from it):\n{$doc['excerpt']}"
                : "From document \"{$doc['title']}\":\n{$doc['excerpt']}";
        }

        return implode("\n\n", $parts);
    }

    private function excerpts(array $words, int $orgId, ?Brand $brand, array $ids = []): array
    {
        if (! $words) {
            return [];
        }
        $docs = $this->documents($orgId, $brand)->select(['id', 'file_name', 'extracted_text', 'reference_only'])
            ->where(function ($q) use ($words) {
                foreach ($words as $word) {
                    $q->orWhereLike('extracted_text', "%{$word}%");
                }
            })->orderBy('id')->cursor();
        $best = [];
        foreach ($docs as $doc) {
            $text = (string) $doc->extracted_text;
            $chunks = mb_str_split($text, 1100);
            $score = 0;
            $excerpt = '';
            foreach ($chunks as $index => $chunk) {
                $passage = $chunk.mb_substr($chunks[$index + 1] ?? '', 0, 300);
                $lower = mb_strtolower($passage);
                $hits = count(array_filter(array_diff($words, $ids), fn ($word) => str_contains($lower, $word)))
                    + 20 * count(array_filter($ids, fn ($id) => $this->identifierHit($lower, $id)));
                if ($hits > $score) {
                    $score = $hits;
                    $excerpt = $passage;
                }
            }
            if ($score > 0) {
                $best[] = ['score' => $score, 'id' => 'doc-'.$doc->id, 'kind' => $doc->reference_only ? 'background_document' : 'brand_document',
                    'title' => $doc->file_name, 'excerpt' => trim($excerpt)];
                usort($best, fn ($a, $b) => $b['score'] <=> $a['score']);
                $best = array_slice($best, 0, 4);
            }
        }

        return array_map(fn ($row) => array_diff_key($row, ['score' => true]), $best);
    }

    /**
     * Process an uploaded document to extract text content.
     */
    public function processDocument(KnowledgeDocument $doc): void
    {
        $tmpPath = null;
        try {
            $doc->update(['processing_status' => 'processing']);

            // Resolve the actual file path — handle both local and cloud (DO Spaces) storage.
            if (str_starts_with($doc->file_path, 'http')) {
                // Cloud storage URL — download to a temp file so text extraction works.
                $ext = strtolower(pathinfo(parse_url($doc->file_path, PHP_URL_PATH), PATHINFO_EXTENSION));
                $tmpPath = tempnam(sys_get_temp_dir(), 'kb_doc_') . ($ext ? ".{$ext}" : '');
                $response = \Illuminate\Support\Facades\Http::timeout(120)->get($doc->file_path);
                if ($response->failed()) {
                    Log::error('Document download from cloud failed', ['url' => $doc->file_path, 'status' => $response->status()]);
                    $doc->update(['processing_status' => 'failed']);
                    return;
                }
                file_put_contents($tmpPath, $response->body());
                $fullPath = $tmpPath;
            } else {
                $relativePath = str_starts_with($doc->file_path, '/storage/')
                    ? substr($doc->file_path, 9)
                    : $doc->file_path;
                $fullPath = storage_path('app/public/' . $relativePath);
            }

            if (!file_exists($fullPath)) {
                Log::warning('Document file not found for processing', ['path' => $fullPath]);
                $doc->update(['processing_status' => 'failed']);
                return;
            }

            // The stored type is what the server guessed from the bytes at upload, and a Word file is a zip
            // archive that some guessers name as one. The file's own name settles what the guess leaves open.
            $extension = strtolower(pathinfo((string) $doc->file_name, PATHINFO_EXTENSION));
            $text = match (true) {
                $doc->mime_type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', $extension === 'docx' => $this->extractFromDocx($fullPath),
                $doc->mime_type === 'application/pdf', $extension === 'pdf' => $this->extractFromPdf($fullPath),
                $doc->mime_type === 'text/plain', $extension === 'txt' => file_get_contents($fullPath),
                default => null,
            };
            if (is_string($text)) {
                $text = trim(mb_scrub($text));
                $text = $text === '' ? null : $text;
            }

            if ($text === null) {
                $doc->update(['processing_status' => 'failed']);
                return;
            }

            $chunks = $this->chunkText($text);

            $doc->update([
                'extracted_text' => $text,
                'chunks_count'   => count($chunks),
                'processing_status' => 'completed',
            ]);
        } catch (\Throwable $e) {
            Log::error('Document processing failed', [
                'document_id' => $doc->id,
                'error' => $e->getMessage(),
            ]);
            $doc->update(['processing_status' => 'failed']);
        } finally {
            // Always clean up the temporary file if we created one.
            if ($tmpPath && file_exists($tmpPath)) {
                @unlink($tmpPath);
            }
        }
    }

    private function extractFromPdf(string $path): ?string
    {
        if (!class_exists(\Smalot\PdfParser\Parser::class)) {
            Log::warning('smalot/pdfparser not installed, skipping PDF extraction');
            return null;
        }

        $parser = new \Smalot\PdfParser\Parser();
        $pdf = $parser->parseFile($path);
        return $pdf->getText();
    }

    private function extractFromDocx(string $path): ?string
    {
        // The words are read straight from the file's XML (2026-12-01): building the whole document failed on a
        // logo saved as EMF or SVG, dropped text inside content controls and read deleted tracked changes as text.
        $text = \App\Support\DocxText::read($path);
        if ($text !== null) {
            return $text;
        }
        if (!class_exists(\PhpOffice\PhpWord\IOFactory::class)) {
            Log::warning('phpoffice/phpword not installed, skipping DOCX extraction');
            return null;
        }

        $phpWord = \PhpOffice\PhpWord\IOFactory::load($path);
        $text = '';
        foreach ($phpWord->getSections() as $section) {
            $text .= $this->extractElementsText($section->getElements());
        }
        return $text ?: null;
    }

    /**
     * Recursively extract text from PhpWord elements (handles tables, text runs, etc.)
     */
    private function extractElementsText(iterable $elements): string
    {
        $text = '';
        foreach ($elements as $element) {
            if ($element instanceof \PhpOffice\PhpWord\Element\TextRun) {
                foreach ($element->getElements() as $child) {
                    if (method_exists($child, 'getText')) {
                        $text .= $child->getText();
                    }
                }
                $text .= "\n";
            } elseif ($element instanceof \PhpOffice\PhpWord\Element\Table) {
                foreach ($element->getRows() as $row) {
                    $cells = [];
                    foreach ($row->getCells() as $cell) {
                        $cells[] = trim($this->extractElementsText($cell->getElements()));
                    }
                    $text .= implode(' | ', $cells) . "\n";
                }
                $text .= "\n";
            } elseif ($element instanceof \PhpOffice\PhpWord\Element\ListItemRun) {
                foreach ($element->getElements() as $child) {
                    if (method_exists($child, 'getText')) {
                        $text .= $child->getText();
                    }
                }
                $text .= "\n";
            } elseif (method_exists($element, 'getText')) {
                $text .= $element->getText() . "\n";
            } elseif (method_exists($element, 'getElements')) {
                $text .= $this->extractElementsText($element->getElements());
            }
        }
        return $text;
    }

    /**
     * Use the AI to read a free-form blob of source text (e.g. a hotel
     * description, policy doc, fact sheet) and extract a clean list of
     * Q&A pairs the admin can preview before importing into the KB.
     *
     * Returns a list of arrays: [['question' => ..., 'answer' => ..., 'keywords' => [...]]
     *
     * 2026-11-08: refused with `ai_budget_used_up` (AiHelperRefused, 403) before the provider is asked once the
     * organisation's month of AI is spent; the call's spend is recorded as feature `knowledge_faqs`; a provider failure
     * (or no key) is `ai_failed` (502), with the provider's own text in the log only. An empty list now means the AI
     * found nothing to ask in the text.
     */
    public function generateFaqsFromText(string $sourceText, int $maxItems = 12, ?int $orgId = null): array
    {
        $sourceText = trim($sourceText);
        if ($sourceText === '') {
            return [];
        }

        $orgId ??= app()->bound('current_organization_id') ? (int) app('current_organization_id') : null;
        AiHelperRefused::unlessAllowanceLeft($orgId ? Organization::withoutGlobalScopes()->find($orgId) : null);

        $apiKey = config('openai.api_key') ?: env('OPENAI_API_KEY');
        if (!$apiKey) {
            Log::warning('FAQ extraction skipped: no OPENAI_API_KEY configured');
            throw AiHelperRefused::failed();
        }
        $model = (string) env('OPENAI_MODEL', 'gpt-4o-mini');

        $prompt = "You are creating an FAQ knowledge base for a hotel chatbot. " .
            "Read the source material below and produce up to {$maxItems} concise, factual " .
            "question/answer pairs covering the most useful things a guest would ask. " .
            "Use the guest's natural phrasing for questions. Keep answers under 60 words. " .
            "Do not invent facts that aren't in the source. Return JSON only.\n\n" .
            "SOURCE:\n" . mb_substr($sourceText, 0, 12000);

        try {
            $response = \Illuminate\Support\Facades\Http::withToken($apiKey)
                ->timeout(60)
                ->post('https://api.openai.com/v1/chat/completions', [
                    'model' => $model,
                    'messages' => [
                        ['role' => 'system', 'content' => 'You output only valid JSON matching the requested schema.'],
                        ['role' => 'user', 'content' => $prompt],
                    ],
                    'response_format' => [
                        'type' => 'json_schema',
                        'json_schema' => [
                            'name' => 'faq_extraction',
                            'strict' => true,
                            'schema' => [
                                'type' => 'object',
                                'additionalProperties' => false,
                                'required' => ['items'],
                                'properties' => [
                                    'items' => [
                                        'type' => 'array',
                                        'items' => [
                                            'type' => 'object',
                                            'additionalProperties' => false,
                                            'required' => ['question', 'answer', 'keywords'],
                                            'properties' => [
                                                'question' => ['type' => 'string'],
                                                'answer'   => ['type' => 'string'],
                                                'keywords' => ['type' => 'array', 'items' => ['type' => 'string']],
                                            ],
                                        ],
                                    ],
                                ],
                            ],
                        ],
                    ],
                    'temperature' => 0.3,
                ]);
        } catch (\Throwable $e) {
            Log::error('FAQ extraction crashed: ' . $e->getMessage());
            throw AiHelperRefused::failed();
        }

        if (!$response->successful()) {
            Log::warning('FAQ extraction OpenAI call failed', ['status' => $response->status(), 'body' => $response->body()]);
            throw AiHelperRefused::failed();
        }

        if ($orgId) {
            app(AiUsageService::class)->recordUsage(
                orgId: $orgId,
                model: $model,
                inputTokens: (int) $response->json('usage.prompt_tokens', 0),
                outputTokens: (int) $response->json('usage.completion_tokens', 0),
                feature: 'knowledge_faqs',
            );
        }

        $parsed = json_decode((string) $response->json('choices.0.message.content'), true);
        if (!is_array($parsed) || !array_key_exists('items', $parsed) || !is_array($parsed['items'])) {
            Log::warning('FAQ extraction answered no items list', ['org_id' => $orgId]);
            throw AiHelperRefused::failed();
        }

        return array_values(array_filter($parsed['items'], fn ($item) => is_array($item)
            && trim((string) ($item['question'] ?? '')) !== '' && trim((string) ($item['answer'] ?? '')) !== ''));
    }

    private function chunkText(string $text, int $chunkSize = 1000): array
    {
        $words = explode(' ', $text);
        $chunks = [];
        $current = '';

        foreach ($words as $word) {
            if (strlen($current) + strlen($word) + 1 > $chunkSize) {
                $chunks[] = trim($current);
                $current = $word;
            } else {
                $current .= ' ' . $word;
            }
        }

        if (trim($current)) {
            $chunks[] = trim($current);
        }

        return $chunks;
    }
}
