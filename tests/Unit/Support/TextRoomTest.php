<?php

namespace Tests\Unit\Support;

use App\Support\TextRoom;
use PHPUnit\Framework\TestCase;

/**
 * A text cut to a length never ends inside a figure (the final check of 2026-12-06: the builder's price lists were
 * 1,981 characters long against a limit of 2,000, and a cut list would have read "EUR 14" for "EUR 1403.00").
 */
final class TextRoomTest extends TestCase
{
    public function test_a_list_keeps_its_whole_lines_and_loses_its_last_ones(): void
    {
        $list = "Net total for the run.\n100 cards — GBP 399.00 / EUR 467.00\n500 cards — GBP 1199.00 / EUR 1403.00\n1000 cards — GBP 1990.00 / EUR 2329.00";
        self::assertSame($list, TextRoom::fit($list, mb_strlen($list)));
        self::assertSame($list, TextRoom::fit($list, 5000));
        // Three characters into the last amount: the line goes whole, and no figure is left in halves.
        $cut = TextRoom::fit($list, mb_strpos($list, '1403.00') + 3);
        self::assertSame("Net total for the run.\n100 cards — GBP 399.00 / EUR 467.00", $cut);
        foreach (range(60, mb_strlen($list)) as $room) {
            $kept = TextRoom::fit($list, $room);
            self::assertLessThanOrEqual($room, mb_strlen($kept));
            self::assertTrue($kept === '' || str_starts_with($list."\n", $kept."\n"), "room $room left half a line: ".$kept);
        }
    }

    public function test_a_paragraph_keeps_its_whole_sentences(): void
    {
        $text = 'Delivery takes one working day within Europe. A sample pack costs EUR 35 and a custom sample EUR 50. Production starts after the proof is approved.';
        self::assertSame('Delivery takes one working day within Europe. A sample pack costs EUR 35 and a custom sample EUR 50.',
            TextRoom::fit($text, mb_strpos($text, 'Production') + 12));
        self::assertSame('Delivery takes one working day within Europe.', TextRoom::fit($text, mb_strpos($text, 'EUR 35') + 5));
        // Words of several bytes are counted as the characters they are.
        self::assertSame('Piegāde Eiropā aizņem vienu darba dienu.', TextRoom::fit('Piegāde Eiropā aizņem vienu darba dienu. Paraugu komplekts maksā EUR 35.', 60));
        // A title on its own line does not stand for the text below it when a sentence of that text fits.
        self::assertSame("Samples\nA sample pack costs EUR 35.", TextRoom::fit("Samples\nA sample pack costs EUR 35. A custom sample costs EUR 50 and takes longer.", 50));
    }

    public function test_one_long_sentence_ends_on_a_word_and_never_on_a_figure(): void
    {
        self::assertSame('The price for the whole run is', TextRoom::fit('The price for the whole run is EUR 1 200 before tax and delivery', 37));
        self::assertSame('The price for the whole run is', TextRoom::fit('The price for the whole run is € 1200 before tax', 34));
        self::assertSame('', TextRoom::fit(str_repeat('x', 50), 20));
        self::assertSame('', TextRoom::fit('Anything', 0));
        self::assertSame('', TextRoom::fit('Anything', -5));
    }
}
