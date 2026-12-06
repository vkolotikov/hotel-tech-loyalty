<?php

namespace App\Services\Crm;

use App\Models\KnowledgeDocument;
use App\Models\KnowledgeItem;
use App\Services\Integrations\FdsBuilderKnowledge;
use App\Support\TextRoom;
use Closure;
use Illuminate\Database\Eloquent\Builder;

/** Search each need across the same active brand sources, reserving space for later questions. */
final class SalesQuestionSearch
{
    /** Titles and keywords of answers written for resellers, distributors and referral partners. */
    private const PROGRAMME = '/\b(?:resell\pL*|wholesale\pL*|distribut[oe]r\pL*|referral\pL*|affiliate\pL*|commission\pL*|partner\s+(?:program\pL*|pric\pL*)|revendeur\pL*|grossiste\pL*|wiederverkäufer\pL*|mayorista\pL*|distribuidor\pL*|оптов\pL*|реселлер\pL*)\b/iu';

    /** A title that also names buying in quantity is for any buyer: "Do you offer wholesale or bulk discounts?". */
    private const ANY_BUYER = '/\b(?:bulk|volume|quantity\s+discount\pL*|mengenrabatt\pL*|staffelpreis\pL*|remises?\s+(?:sur\s+)?(?:quantité|volume)|descuentos?\s+por\s+(?:volumen|cantidad)|оптом)\b/iu';

    /**
     * Whether an answer is about the reseller or referral programme, by its title and keywords: one for a buyer
     * who asks about a programme, and no answer or price list for anyone else.
     */
    public static function forProgramme(string $marks, string $title): bool
    {
        return preg_match(self::PROGRAMME, $marks) === 1 && preg_match(self::ANY_BUYER, $title) !== 1;
    }

    /**
     * `$items` are the answers sure to be for this enquiry. `$labelled` are answers that name markets while the
     * enquiry's market is not known (KnowledgeItem::usableFor): one is used only for a question that no answer of
     * `$items` matches, and is handed over with its markets in its title. Both null and empty when the market is
     * known or nothing is scoped, and then nothing here differs from a search without them.
     *
     * @param Builder<KnowledgeItem> $items
     * @param Builder<KnowledgeDocument> $documents
     * @param ?Builder<KnowledgeItem> $labelled
     * @param array<int, list<string>> $markets the markets of each answer of `$labelled`, by its id
     */
    public function retrieve(array $plan, Builder $items, Builder $documents, Closure $tokenise, ?Builder $labelled = null, array $markets = []): array
    {
        $queries = [];
        // Two rankings when there are labelled answers: [0] without them, [1] with them. Otherwise only [0].
        $ranked = [];
        $topical = [];
        $answered = [];
        $asksProgramme = [];
        foreach ($plan['questions'] as $q) {
            // Each alias (a topic's usual words) is its own pass: searched together, one topic's words outweighed the next.
            $passes = ['search' => $q['search'] ?? '', 'price_subject' => $q['price_subject'] ?? ''];
            foreach ($q['aliases'] ?? array_filter([$q['alternate'] ?? '']) as $number => $alias) {
                $passes['alias'.$number] = $alias;
            }
            foreach ($passes as $pass => $terms) {
                preg_match_all('/\b(?:qr|us|uk|eu|[\pL]+\d[\pL\d.-]*|[\pL]+[-.][\pL\d.-]*\d[\pL\d.-]*)\b/iu', $terms, $special);
                $queries[$q['id']][$pass] = array_slice(array_unique([...array_map('mb_strtolower', $special[0]), ...$tokenise($terms)]), 0, 18);
            }
            // The buyer who asks about the programme by name is told about it, whatever else the enquiry is.
            $asksProgramme[$q['id']] = in_array($q['scope'], ['referral', 'partner_pricing'], true)
                || preg_match(self::PROGRAMME, ($q['need'] ?? '').' '.($q['search'] ?? '')) === 1;
        }
        // Count how often each term occurs in this brand. A material, policy or product code
        // carries more weight than vocabulary that appears in nearly every answer.
        $vocabulary = [];
        foreach ($queries as $passes) {
            foreach ($passes as $words) {
                foreach ($words as $word) {
                    $token = preg_quote($word, '~');
                    $suffix = mb_strlen($word) >= 4 && ! preg_match('/\d/u', $word) ? '[\pL]{0,3}' : '';
                    $vocabulary[$word] = '~(?<![\pL\d])'.$token.$suffix.'(?![\pL\d-])~iu';
                }
            }
        }
        $frequency = [];
        $total = 0;
        foreach ($this->sources($items, $documents, $plan['partner_purchase'], $labelled, $markets) as $source) {
            $total++;
            $text = $source['title'].' '.$source['keywords'].' '.$source['text'];
            foreach ($vocabulary as $word => $pattern) {
                if (preg_match($pattern, $text)) {
                    $frequency[$word] = ($frequency[$word] ?? 0) + 1;
                }
            }
        }
        $few = max(2, (int) ceil($total * 0.05));
        foreach ($this->sources($items, $documents, $plan['partner_purchase'], $labelled, $markets) as $source) {
            // A labelled answer is ranked only where it may be used; an answer of ours that is not a document
            // and is sure to be for this enquiry is what keeps the labelled ones out of a question.
            $sets = $source['markets'] ? [1] : ($labelled ? [0, 1] : [0]);
            $sure = ! $source['markets'] && ! str_starts_with($source['id'], 'doc-');
            $weights = [];
            foreach ($vocabulary as $word => $pattern) {
                $weight = 3 * (int) preg_match($pattern, $source['title']) + 2 * (int) preg_match($pattern, $source['keywords'])
                    + (int) preg_match($pattern, $source['text']);
                if ($weight) {
                    $weights[$word] = $weight * log(1 + ($total + 1) / (($frequency[$word] ?? 0) + 0.5));
                }
            }
            // An answer about the reseller or referral programme is for a buyer who asks about one.
            $marks = $source['title'].' '.$source['keywords'];
            // The title says whom an answer is for. A reseller answer tagged "volume discount" among its keywords is
            // still the resellers': read by its keywords it reached an ordinary buyer's draft with the partner discounts.
            $programme = ! $plan['partner_purchase'] && self::forProgramme($marks, $source['title']);
            foreach ($plan['questions'] as $q) {
                if ($plan['partner_purchase'] && $q['scope'] !== 'retail' && in_array($source['kind'], ['public_catalog', 'retail_price_list'], true)) {
                    continue;
                }
                if ($programme && ! $asksProgramme[$q['id']]) {
                    continue;
                }
                $subject = $queries[$q['id']]['price_subject'];
                $subjectMatch = array_intersect_key($weights, array_flip($subject));
                foreach (array_diff_key($queries[$q['id']], ['price_subject' => true]) as $pass => $words) {
                    $matched = array_intersect_key($weights, array_flip($words));
                    $score = array_sum($matched);
                    if ($score <= 0) {
                        continue;
                    }
                    if ($q['scope'] === 'samples' && (! $subject || $subjectMatch) && preg_match('/\b(sample|swatch|échantillon|muster|muestra|образец)/iu', $source['title'].' '.$source['text'])) {
                        $score *= 2;
                    }
                    // A matching price subject helps rank a source. Only its actual terms can support a figure.
                    $score += array_sum($subjectMatch);
                    $hit = ['score' => round($score, 2), 'source' => $source];
                    if ($pass === 'search') {
                        // Which of the line's own words this source matches, and which of them it is about: a word
                        // in its title or keywords that few sources of this library use at all.
                        $hit += ['terms' => $matched, 'about' => array_filter($matched,
                            fn ($word) => ($frequency[$word] ?? 0) <= $few && preg_match($vocabulary[$word], $marks) === 1, ARRAY_FILTER_USE_KEY)];
                    }
                    if ($sure) {
                        $answered[$q['id']] = true;
                    }
                    foreach ($sets as $set) {
                        if ($pass === 'search') {
                            foreach ($matched as $word => $weight) {
                                $top = $topical[$set][$q['id']][$word] ?? null;
                                if ($top === null || [$weight, $hit['score']] > [$top['terms'][$word], $top['score']]) {
                                    $topical[$set][$q['id']][$word] = $hit;
                                }
                            }
                        }
                        $rows = $ranked[$set][$q['id']][$pass] ?? [];
                        $rows[$source['id']] = $hit;
                        uasort($rows, fn ($a, $b) => $b['score'] <=> $a['score'] ?: strcmp($a['source']['id'], $b['source']['id']));
                        $ranked[$set][$q['id']][$pass] = array_slice($rows, 0, 10, true);
                    }
                }
            }
        }

        $choices = [];
        $sources = [];
        $remaining = 24000;
        foreach ($plan['questions'] as &$q) {
            // An answer for some markets, this enquiry's not being known, only where no other answer matches the question.
            $set = $labelled && empty($answered[$q['id']]) ? 1 : 0;
            $choices[$q['id']] = $this->chosen($q, $ranked[$set][$q['id']] ?? [], $topical[$set][$q['id']] ?? []);
            $q['matches'] = [];
        }
        unset($q);
        for ($place = 0; $place < 4; $place++) {
            foreach ($plan['questions'] as &$q) {
                $hit = $choices[$q['id']][$place] ?? null;
                if (! $hit) {
                    continue;
                }
                $source = $hit['source'];
                $id = $source['id'];
                if (! isset($sources[$id])) {
                    if ($remaining < 200 || count($sources) >= 24) {
                        continue;
                    }
                    // Cut to whole lines and sentences: half a price is another price (TextRoom).
                    $source['text'] = TextRoom::fit($source['text'], min(2000, $remaining));
                    if ($source['text'] === '') {
                        continue;
                    }
                    $remaining -= mb_strlen($source['text']);
                    $sources[$id] = $source;
                }
                $q['matches'][] = ['id' => $id, 'score' => $hit['score']];
            }
            unset($q);
        }

        $answers = $docs = [];
        foreach ($sources as $source) {
            $meta = ['id' => $source['id'], 'kind' => $source['kind'], 'updated' => $source['updated']];
            if (str_starts_with($source['id'], 'doc-')) {
                $docs[] = $meta + ['title' => $source['title'], 'excerpt' => $source['text']];
            } else {
                // One that names markets says so in its title, so the writer does not present it as holding everywhere.
                $answers[] = $meta + ['question' => KnowledgeItem::labelled($source['title'], $source['markets']), 'answer' => $source['text']];
            }
        }

        return ['answers' => $answers, 'documents' => $docs, 'plan' => $plan];
    }

    /**
     * The sources handed over for one question, best first, four at most. The customer's own words set the bar:
     * their best match and what comes within reach of it, three at most. An alias pass (a topic's usual words)
     * then adds its best match, two additions at most, and never removes or outranks a direct one: with "proof"
     * among the sample words, the proofing answer's score cut every direct match of a question about paying for
     * a sample pack (audit 2026-12-01). Last, a line with two topics keeps a match for the second.
     *
     * @param array<string, array<string, array>> $passes ranked hits by pass (`search`, `alias0`…), each by source id
     * @param array<string, array> $topical the best hit for each of the line's own words
     */
    private function chosen(array $q, array $passes, array $topical): array
    {
        $chosen = [];
        $catalogues = 0;
        // Multiple tariffs for the same product can displace the actual policy or technical passage.
        // Keep competing rates for a price question and one catalogue example for other needs.
        $take = function (array $hit) use (&$chosen, &$catalogues, $q): bool {
            $id = $hit['source']['id'];
            if (isset($chosen[$id]) || ($hit['source']['kind'] === 'public_catalog' && $q['scope'] !== 'retail' && ++$catalogues > 1)) {
                return false;
            }
            $chosen[$id] = $hit;

            return true;
        };
        $direct = $passes['search'] ?? [];
        $best = reset($direct)['score'] ?? 0;
        foreach ($direct as $hit) {
            if ($hit['score'] < $best * 0.45 || count($chosen) === 3) {
                break;
            }
            $take($hit);
        }
        // A differently worded policy or passage can answer a condition absent from the first results.
        // Where the customer's words already found an alias's best match, the alias has nothing to add.
        $aliases = array_map('array_values', array_values(array_diff_key($passes, ['search' => true])));
        $added = 0;
        $gave = [];
        foreach ([0, 1] as $rank) {
            foreach ($aliases as $alias => $hits) {
                $hit = $hits[$rank] ?? null;
                if ($hit === null || $added === 2 || count($chosen) >= 4 || ($rank === 1 && (! isset($gave[$alias]) || $hit['score'] < $hits[0]['score'] * 0.45))) {
                    continue;
                }
                if ($take($hit)) {
                    $added++;
                    $gave[$alias] = true;
                }
            }
        }
        // "Payment by invoice for the sample pack" holds two topics, and the sample answer's score cut the
        // payment one. Words of the line that nothing chosen matches keep their best source when it is plainly
        // about them: two of those words in it, or one rare word in its title or keywords.
        $covered = [];
        foreach (array_keys($chosen) as $id) {
            $covered += $direct[$id]['terms'] ?? [];
        }
        for ($second = 0; $direct && $second < 2 && count($chosen) < 4; $second++) {
            $pick = null;
            $gain = 0;
            foreach ($topical as $word => $hit) {
                $new = array_diff_key($hit['terms'], $covered);
                if (isset($covered[$word]) || isset($chosen[$hit['source']['id']]) || (count($new) < 2 && ! array_intersect_key($new, $hit['about']))) {
                    continue;
                }
                if (array_sum($new) > $gain) {
                    [$pick, $gain] = [$hit, array_sum($new)];
                }
            }
            if ($pick === null) {
                break;
            }
            $take($pick);
            $covered += $pick['terms'];
        }

        return array_values($chosen);
    }

    private function priceScope(string $title, string $passage, string $default): string
    {
        $text = $title.' '.$passage;
        $retailOnly = preg_match('/\b(?:(?:retail|public|consumer|list)\s+(?:unit\s+)?pric(?:es?|ing)|rrp|prix public|tarif public|precio (?:público|minorista)|einzelhandelspreis|розничн\pL*\s+цен\pL*)\b/iu', $text);
        $partner = preg_match('/\b(?:wholesale|reseller|distributor|partner pric\pL*|revendeur|grossiste|wiederverkäufer|mayorista|оптов\pL*)\b/iu', $text);

        return $retailOnly && ! $partner ? 'retail_price_list' : $default;
    }

    /**
     * Iterate scoped sources twice without retaining a tenant's full document library in memory.
     * @param Builder<KnowledgeItem> $items
     * @param Builder<KnowledgeDocument> $documents
     * @param ?Builder<KnowledgeItem> $labelled
     * @param array<int, list<string>> $markets
     */
    private function sources(Builder $items, Builder $documents, bool $partner, ?Builder $labelled = null, array $markets = []): \Generator
    {
        foreach (array_filter([$items, $labelled]) as $answers) {
            foreach ((clone $answers)->lazyById(100) as $item) {
                // The markets an answer is handed over with: none for one sure to be for this enquiry.
                $for = $answers === $labelled ? ($markets[$item->id] ?? []) : [];
                $catalog = str_starts_with((string) $item->source_key, FdsBuilderKnowledge::PREFIX);
                $keywords = implode(' ', $item->keywords ?? []);
                if ($catalog && $partner && preg_match('/^1 cards —/mu', (string) $item->answer) && ! str_ends_with($item->source_key, '.priority')) {
                    $product = str_replace('FDS builder prices · ', '', $item->question);
                    yield ['id' => 'product-'.$item->id, 'kind' => 'public_product_quantity', 'title' => $product, 'keywords' => $keywords,
                        'text' => $product.'. The published product list includes a quantity of one card.', 'updated' => $item->source_checked_at, 'markets' => $for];
                }
                $kind = $this->priceScope($item->question.' '.$keywords, (string) $item->answer, 'active_brand_answer');
                yield ['id' => 'faq-'.$item->id, 'kind' => $catalog ? 'public_catalog' : $kind,
                    'title' => (string) $item->question, 'keywords' => $keywords, 'text' => (string) $item->answer,
                    'updated' => $item->source_checked_at ?? $item->updated_at?->toDateString(), 'markets' => $for];
            }
        }
        foreach ((clone $documents)->select(['id', 'file_name', 'extracted_text', 'updated_at', 'reference_only'])->lazyById(8) as $doc) {
            $chunks = mb_str_split((string) $doc->extracted_text, 1100);
            foreach ($chunks as $index => $chunk) {
                $passage = trim($chunk.mb_substr($chunks[$index + 1] ?? '', 0, 300));
                // History and marketing can explain what we do. It is never the source of a price or a promise.
                yield ['id' => 'doc-'.$doc->id.'-'.($index + 1), 'kind' => $doc->reference_only ? 'background_document' : $this->priceScope($doc->file_name, $passage, 'brand_document'),
                    'title' => (string) $doc->file_name, 'keywords' => '', 'text' => $passage, 'updated' => $doc->updated_at?->toDateString(), 'markets' => []];
            }
        }
    }
}
