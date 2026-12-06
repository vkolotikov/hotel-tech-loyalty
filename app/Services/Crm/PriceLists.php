<?php

namespace App\Services\Crm;

use Illuminate\Support\Str;

/**
 * Which of a brand's price lists an enquiry is about (the final check of 2026-12-06).
 *
 * A search answers what the newest message asks. A message that continues a conversation ("and the boxes?",
 * "what would 6 cost?") names no product, and a pooled "pricing price quantity" pass ranks any list that says
 * "price": a draft for 1,000 metal cards was handed the digital-profile prices and stated no price at all. So
 * the lists for the product the enquiry names are handed over beside whatever the search found.
 *
 * What tells one list from another is the words of its title and keywords that at most half of the brand's
 * lists share ("metal", "NFC", "packaging"), never the words most of them carry ("prices", "cards", "business"). A list is the enquiry's
 * when the enquiry says one of those words. Two lists that differ in one word alone are variants of one product
 * ("Standard" and "Priority", "Monthly" and "Yearly"): a customer rarely names the variant, so it neither
 * qualifies a list nor counts against it, and both are handed over. A list that matches no more than another
 * while naming more that the enquiry does not say (NFC metal beside metal, for an enquiry about metal cards) is
 * left out, and so is one the enquiry touches with a single word while three or more of its own go unsaid. The
 * step errs towards handing a list over: one list too many is a few lines the writer does not use, the right
 * list missing is an email without its price.
 */
final class PriceLists
{
    /** The lists handed over at most. */
    public const MOST = 5;

    /** Words every price list may carry, and the small words between them: they tell no list from another. */
    private const COMMON = ['the', 'and', 'for', 'with', 'from', 'our', 'your', 'per', 'all', 'any', 'each', 'this', 'that', 'not', 'are',
        'price', 'pricing', 'rate', 'tariff', 'list', 'cost', 'fee', 'charge', 'offer', 'current', 'new', 'und', 'mit', 'der', 'die', 'das',
        'von', 'des', 'les', 'pour', 'avec', 'del', 'los', 'las', 'con', 'por', 'para', 'una'];

    /**
     * @param  array<int|string, string>  $lists  each list's title and keywords, by its id
     * @return list<int|string> the ids of the lists the text is about, best first
     */
    public static function about(array $lists, string $text): array
    {
        $tokens = array_map(self::words(...), $lists);
        $count = count($tokens);
        if ($count === 0) {
            return [];
        }
        $shared = [];
        foreach ($tokens as $words) {
            foreach ($words as $word) {
                $shared[$word] = ($shared[$word] ?? 0) + 1;
            }
        }
        // A word that at most half of the lists carry tells them apart ("metal", where "cards" is in nearly all).
        $few = max(1, intdiv($count, 2));
        // Two lists that differ in exactly one word each: those words are the variants of one product.
        $variants = array_fill_keys(array_keys($tokens), []);
        $ids = array_keys($tokens);
        foreach ($ids as $at => $a) {
            foreach (array_slice($ids, $at + 1) as $b) {
                $onlyA = array_values(array_diff($tokens[$a], $tokens[$b]));
                $onlyB = array_values(array_diff($tokens[$b], $tokens[$a]));
                // A variant's word is one or two lists' own ("Standard"): "NFC" beside "PVC" names another product. And
                // the two share a word that tells lists apart ("metal"): "Rooms" and "Spa" of one hotel are no variants.
                if (count($onlyA) === 1 && count($onlyB) === 1 && $shared[$onlyA[0]] <= 2 && $shared[$onlyB[0]] <= 2
                    && array_filter(array_intersect($tokens[$a], $tokens[$b]), fn ($word) => $shared[$word] <= $few)) {
                    $variants[$a][$onlyA[0]] = true;
                    $variants[$b][$onlyB[0]] = true;
                }
            }
        }
        $said = array_flip(self::words($text));
        $says = function (string $word) use ($said): bool {
            if (isset($said[$word])) {
                return true;
            }
            // "metal" is in "metallkarten" and "metallist": a longer word of the list is read as a beginning.
            if (strlen($word) >= 5) {
                foreach ($said as $token => $_) {
                    if (str_starts_with((string) $token, $word)) {
                        return true;
                    }
                }
            }

            return false;
        };
        $found = [];
        foreach ($tokens as $id => $words) {
            $own = array_filter($words, fn ($word) => $shared[$word] <= $few);
            $matched = array_values(array_filter($own, $says));
            $named = array_values(array_filter($matched, fn ($word) => ! isset($variants[$id][$word])));
            $missing = array_values(array_filter(array_diff($own, $matched), fn ($word) => ! isset($variants[$id][$word])));
            $weight = fn (array $of) => array_sum(array_map(fn ($word) => log(1 + ($count + 1) / ($shared[$word] + 0.5)), $of));
            // One word in passing is no enquiry about a list with much else to its name ("delivery" for the pens'
            // packaging, engraving and delivery charges; "school" for the school lunch cards).
            if (! $named || (count($named) < 2 && count($missing) > 2)) {
                continue;
            }
            $found[$id] = ['named' => $named, 'weight' => $weight($matched), 'missing' => $missing];
        }
        // Left out: a list that names no more of the enquiry than another does and more that the enquiry does not
        // say (NFC metal beside metal), and one that names less of it while as much of it goes unsaid (the plastic
        // cards' packaging beside the metal cards', for metal cards in a box).
        $kept = array_filter($found, function (array $list, int|string $id) use ($found) {
            foreach ($found as $other => $better) {
                if ($other === $id || array_diff($list['named'], $better['named'])) {
                    continue;
                }
                $fewer = count($list['named']) < count($better['named']);
                if ((! array_diff($better['missing'], $list['missing']) && count($list['missing']) > count($better['missing']))
                    || ($fewer && $list['missing'] && count($list['missing']) >= count($better['missing']))) {
                    return false;
                }
            }

            return true;
        }, ARRAY_FILTER_USE_BOTH);
        $order = array_keys($kept);
        usort($order, fn ($a, $b) => [$kept[$b]['weight'], count($kept[$a]['missing']), (string) $a] <=> [$kept[$a]['weight'], count($kept[$b]['missing']), (string) $b]);

        return array_slice($order, 0, self::MOST);
    }

    /**
     * The words of a title or a message as they are compared: lower case, without accents (and Cyrillic in Latin
     * letters), an English plural's ending dropped, nothing shorter than three letters.
     *
     * @return list<string>
     */
    private static function words(string $text): array
    {
        $words = [];
        foreach (preg_split('/[^a-z0-9]+/', strtolower(Str::ascii(mb_substr($text, 0, 12000))), -1, PREG_SPLIT_NO_EMPTY) ?: [] as $word) {
            if (strlen($word) > 3) {
                $word = preg_replace('/(?<=[sxz]|ch|sh)es$|(?<=[^s])s$/', '', $word);
            }
            if (strlen($word) >= 3 && ! ctype_digit($word) && ! in_array($word, self::COMMON, true)) {
                $words[$word] = true;
            }
        }

        return array_map('strval', array_keys($words));
    }
}
