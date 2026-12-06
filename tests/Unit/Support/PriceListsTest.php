<?php

namespace Tests\Unit\Support;

use App\Services\Crm\PriceLists;
use PHPUnit\Framework\TestCase;

/**
 * Which of a brand's price lists an enquiry is about (the final check of 2026-12-06): a draft for 1,000 metal
 * cards in boxes was handed the digital-profile prices, because the search answered the newest message only.
 */
final class PriceListsTest extends TestCase
{
    /** A card maker's catalogue as its titles and keywords stand, by the answer's id. */
    private const CATALOGUE = [
        1 => 'Builder prices · Metal business cards · Standard cards price metal standard',
        2 => 'Builder prices · Metal business cards · Priority cards price metal priority',
        3 => 'Builder prices · NFC metal business cards · Standard cards price nfc standard',
        4 => 'Builder prices · NFC metal business cards · Priority cards price nfc priority',
        5 => 'Builder prices · Metal and NFC metal card packaging packaging box holder metal and nfc metal',
        6 => 'Builder prices · PVC plastic business cards cards price plastic',
        7 => 'Builder prices · Eco plastic business cards cards price plastic eco',
        8 => 'Builder prices · NFC plastic business cards cards price plastic nfc',
        9 => 'Builder prices · Plastic card packaging packaging box holder plastic',
        10 => 'Builder prices · School lunch cards · pusdienu kartiņa school lunch dinner pusdienu kartiņa',
        11 => 'Builder prices · Digital business card profiles · monthly digital profile subscription monthly',
        12 => 'Builder prices · Digital business card profiles · yearly digital profile subscription yearly',
        13 => 'Builder prices · Engraved pen packaging, engraving and delivery pen engraving parker packaging delivery',
        14 => 'Can customers see quality before ordering? sample samples sample pack test card Muster échantillon',
    ];

    private function about(string $text): array
    {
        return PriceLists::about(self::CATALOGUE, $text);
    }

    public function test_the_product_the_enquiry_names_has_its_lists_and_the_variants_come_together(): void
    {
        // Standard and Priority differ in that one word: a customer rarely names the service, so both are handed over.
        $this->assertSame([1, 2], $this->about('We need 100 metal business cards'));
        $this->assertSame([6, 7], $this->about("Card type: Plastic\nQuantity: 250"));
        // The service once named comes first.
        $this->assertSame([2, 1], $this->about('20 metal cards, the priority service please'));
    }

    public function test_a_list_that_names_more_than_the_enquiry_says_is_left_out(): void
    {
        // NFC metal is no answer to "metal cards", nor NFC plastic to "plastic", nor the packaging to either.
        $this->assertNotContains(3, $this->about('100 metal cards'));
        $this->assertNotContains(5, $this->about('100 metal cards'));
        $this->assertNotContains(8, $this->about('250 plastic cards'));
        // NFC named: the NFC lists first, and the plain ones stay, since "we do not need NFC" names it too.
        $this->assertSame([3, 4, 1, 2], $this->about('metal cards, we do not need NFC'));
    }

    public function test_a_box_is_priced_from_the_packaging_of_the_cards_it_is_for(): void
    {
        $lists = $this->about("1,000 metal membership cards with branded boxes\nWhich colours can the box be?");
        $this->assertEqualsCanonicalizing([1, 2, 5], $lists);
        $this->assertEqualsCanonicalizing([6, 7, 9], $this->about('200 plastic cards, each in a gift box'));
    }

    public function test_another_language_names_the_product_too(): void
    {
        $this->assertSame([1, 2], $this->about('Ich brauche 6 Metallkarten mit Gravur'));
        $this->assertSame([1, 2], $this->about('Hinnapäring – 100 metallist visiitkaarti'));
        $this->assertSame([3, 4, 1, 2], $this->about('Quisiera una tarjeta metálica NFC para probar'));
        $this->assertSame([1, 2], $this->about('Нужны металлические карты, 50 штук'));
        $this->assertSame([6, 7], $this->about('Balta plastikāta karte 86x54mm, white plastic card'));
    }

    public function test_a_word_in_passing_is_no_enquiry_about_a_list(): void
    {
        // What every list carries names none of them, and one word of a list with much else to its name is a coincidence.
        $this->assertSame([], $this->about('What are your prices for 100 business cards?'));
        $this->assertSame([], $this->about('How long does delivery to Germany take?'));
        $this->assertSame([], $this->about('Our school has a question about an invoice'));
        $this->assertSame([], $this->about(''));
        // Two of its own words are an enquiry about it.
        $this->assertSame([14], $this->about('Could we get a sample pack first?'));
        $this->assertContains(13, $this->about('A Parker pen with engraving'));
    }

    public function test_never_more_than_five_and_a_catalogue_of_one_or_none_is_read_the_same_way(): void
    {
        $this->assertLessThanOrEqual(PriceLists::MOST, count($this->about('metal nfc plastic pvc eco packaging box digital profile pen engraving sample pack')));
        $this->assertSame([], PriceLists::about([], 'metal cards'));
        $this->assertSame([7], PriceLists::about([7 => 'Wedding packages 2027'], 'A wedding for 80 guests in June'));
        $this->assertSame([], PriceLists::about([7 => 'Wedding packages 2027'], 'A conference room for Tuesday'));
        // Two lists: the one the enquiry names, never both for a word they share.
        $this->assertSame(['spa'], PriceLists::about(['rooms' => 'Room rates 2027 hotel', 'spa' => 'Spa price list hotel'], 'A spa weekend at the hotel'));
    }
}
