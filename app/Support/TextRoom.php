<?php

namespace App\Support;

/**
 * A text cut to the room there is for it ends where a line or a sentence ends, never inside one.
 *
 * Half a price is another price: "EUR 14" is what a cut leaves of "EUR 1403.00", the writer of an email reads it as
 * a figure of ours, and the price check, reading the same half, calls it supported (the final check of 2026-12-06:
 * the builder's price lists had grown to 1,981 characters against a limit of 2,000). So a list keeps its whole lines
 * and loses its last ones, and a paragraph keeps its whole sentences.
 */
final class TextRoom
{
    public static function fit(string $text, int $room): string
    {
        if ($room <= 0) {
            return '';
        }
        if (mb_strlen($text) <= $room) {
            return $text;
        }
        $cut = mb_substr($text, 0, $room);
        // The end of a line where that keeps most of the room (a list); else the end of a sentence, else of a word.
        $line = mb_strrpos($cut, "\n");
        if ($line !== false && $line >= intdiv($room, 2)) {
            return rtrim(mb_substr($cut, 0, $line));
        }
        if (preg_match_all('/[.!?。！？](?=\s)/u', $cut, $ends, PREG_OFFSET_CAPTURE)) {
            [$mark, $at] = $ends[0][count($ends[0]) - 1];
            if ($at > 0) {
                // The offset is in bytes: the sentence ends one character after it.
                return rtrim(substr($cut, 0, $at + strlen($mark)));
            }
        }
        if ($line !== false && $line > 0) {
            return rtrim(mb_substr($cut, 0, $line));
        }
        $space = mb_strrpos($cut, ' ');
        if ($space === false || $space === 0) {
            // One unbroken run longer than the room: no part of it is a whole statement.
            return '';
        }

        // One sentence longer than the room ends on a word, and never on a figure or a currency: "1 200" cut after "1".
        return rtrim((string) preg_replace('/(?:\s+(?:\S*\d\S*|\p{Sc}|[A-Z]{3}))+$/u', '', rtrim(mb_substr($cut, 0, $space))));
    }
}
