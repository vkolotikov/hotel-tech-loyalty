<?php

namespace Tests\Feature\CrmWorkspace;

use App\Models\Brand;
use App\Models\KnowledgeItem;
use App\Models\Organization;
use App\Services\Crm\EmailPriceCheck;
use App\Services\Integrations\FdsBuilderCatalog;
use App\Services\Integrations\FdsBuilderKnowledge;
use App\Services\KnowledgeService;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Tests\Concerns\SetsUpCrmWorkspace;
use Tests\TestCase;
use UnexpectedValueException;

class FdsBuilderKnowledgeTest extends TestCase
{
    use DatabaseTransactions, SetsUpCrmWorkspace;

    private array $feeds;
    private Brand $fds;
    private Brand $sibling;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildCrmWorkspaceTables();
        app()->instance('current_organization_id', FdsBuilderKnowledge::ORGANIZATION);
        if (! Schema::hasColumn('knowledge_items', 'source_key')) {
            (require database_path('migrations/2026_11_25_190000_add_source_to_knowledge_items.php'))->up();
        }
        $org = new Organization(['name' => 'Retail fixtures', 'slug' => 'fds-test']);
        $org->forceFill(['id' => FdsBuilderKnowledge::ORGANIZATION])->saveQuietly();
        $this->fds = $this->brand(FdsBuilderKnowledge::BRAND, 'kolotikovs-z4Qx');
        $this->sibling = $this->brand(80000023, 'other-retail-fixture');

        $fx = ['gbp' => ['rate_ppm' => 1000000], 'eur' => ['rate_ppm' => 1170000]];
        $classic = [['qty' => 10, 'price' => 70], ['qty' => 100, 'price' => 250]];
        $this->feeds = [
            'v2/config' => ['enabled' => true, 'service' => ['standard' => ['production' => [5, 7], 'delivery' => [1, 1]],
                'priority' => ['production' => [1, 1], 'delivery' => [1, 1]], 'default' => 'priority'], 'pricing' => [
                'currency' => 'gbp', 'currencies' => $fx, 'vat' => ['bp' => 2000, 'countries' => ['GB', 'IM']],
                'anchors' => ['metal' => ['standard' => [[1, 3900], [100, 24900]], 'priority' => [[10, 15900], [100, 39900]]],
                    'nfc' => ['standard' => [[10, 19900], [100, 59900]], 'priority' => [[10, 24900], [100, 74900]]]],
                'packaging' => ['none' => 0, 'branded' => 700],
                'digital' => ['mode' => 'subscription', 'plans' => ['monthly' => ['interval' => 'month', 'gross_by_currency' => ['gbp' => 800, 'eur' => 900]]]],
            ]],
            'pricing/config' => ['anchors' => ['metal' => [['qty' => 100, 'price' => 550]], 'plastic' => $classic, 'plastic_eco' => $classic,
                'plastic_nfc' => [['qty' => 10, 'price' => 112], ['qty' => 100, 'price' => 400]]], 'packaging_prices' => ['none' => 0, 'holder' => 5],
                'vat_rate' => 0.2, 'currencies' => ['gbp' => ['rate' => 1, 'vat' => true], 'eur' => ['rate' => 1.17, 'vat' => false]]],
            'dinner/config' => ['currency' => 'EUR', 'prices' => ['plastic' => 10, 'metal' => 60, 'holder' => 5, 'delivery_omniva' => 7]],
            'parker/config' => ['currency' => 'EUR', 'pens' => [
                ['name' => 'Parker Jotter XL', 'collection' => 'jotter', 'available' => true, 'price' => 49],
                ['name' => 'Retired pen', 'collection' => 'im', 'available' => false, 'price' => 140],
            ], 'shipping' => [], 'delivery_omniva' => 7, 'back_engraving' => 10, 'packaging' => [['key' => 'case', 'price' => 0]]],
        ];
        Http::preventStrayRequests();
        Http::fake([FdsBuilderCatalog::HOST.'/api/*' => function (Request $request) {
            $this->assertSame('GET', $request->method());
            return Http::response($this->feeds[substr($request->url(), strlen(FdsBuilderCatalog::HOST.'/api/'))]);
        }]);
    }

    private function brand(int $id, string $slug): Brand
    {
        $brand = new Brand(['organization_id' => FdsBuilderKnowledge::ORGANIZATION, 'name' => 'Retail brand', 'slug' => $slug]);
        $brand->forceFill(['id' => $id, 'widget_token' => str()->random(32)])->saveQuietly();

        return $brand;
    }

    private function sync(): array
    {
        return app(FdsBuilderKnowledge::class)->sync(app(FdsBuilderCatalog::class));
    }

    public function test_source_units_brand_isolation_and_both_knowledge_consumers(): void
    {
        $this->artisan('crm:sync-fds-builder-prices')->assertSuccessful();
        $rows = KnowledgeItem::withoutGlobalScopes()->whereNotNull('source_key')->get()->keyBy('source_key');
        $this->assertSame([$this->fds->id], $rows->pluck('brand_id')->unique()->values()->all());
        $this->assertSame([FdsBuilderKnowledge::ORGANIZATION], $rows->pluck('organization_id')->unique()->values()->all());
        $standard = $rows['fds-builder.metal.metal.standard']->answer;
        $this->assertStringContainsString('100 cards — GBP 249.00 / EUR 292.00', $standard);
        $this->assertStringContainsString('20% for delivery to GB, IM', $standard);
        $context = ['brand_knowledge' => ['answers' => [['answer' => $standard]]], 'lead' => ['currency' => 'GBP']];
        $this->assertTrue(EmailPriceCheck::supported('The total for all 100 metal business cards is £249 before VAT.', $context));
        $this->assertFalse(EmailPriceCheck::supported('The total for all 100 metal business cards is £550.', $context));
        $this->assertFalse(EmailPriceCheck::supported('The price is ALL 100.', $context));
        $this->assertFalse(EmailPriceCheck::supported('The price is all 100 per card.', $context));
        $this->assertStringNotContainsString('550.00', $rows->pluck('answer')->implode(' '));
        $this->assertStringContainsString('GBP 400.00', $rows['fds-builder.classic.plastic_nfc']->answer);
        // A boxed order in euros had no packaging price to state: every currency of the builder, per card.
        $this->assertStringContainsString('Branded — GBP 7.00 / EUR 8.19 per card.', $rows['fds-builder.metal.packaging']->answer);
        $this->assertStringContainsString('Holder — GBP 5.00 / EUR 5.85 per card.', $rows['fds-builder.classic.packaging']->answer);
        // Each service's price is said with its own production time, the service the builder selects by itself is named
        // as that, and a quantity between two listed ones has an answer.
        $this->assertStringContainsString('Standard service: production usually takes 5–7 working days', $standard);
        $this->assertStringContainsString('Priority service (the builder\'s default): production usually takes 1 working day after',
            $rows['fds-builder.metal.nfc.priority']->answer);
        $this->assertStringNotContainsString('default', $standard);
        $this->assertStringContainsString('give the listed quantities below and above it with their totals', $standard);
        // A bespoke shape at the listed price is the metal cards' alone: plastic has one price list and no through-cut.
        $this->assertStringContainsString('A custom shape, through-cut or embossing costs the same', $standard);
        $plastic = $rows['fds-builder.classic.plastic']->answer;
        $this->assertStringNotContainsString('service', $plastic);
        $this->assertStringNotContainsString('through-cut', $plastic);
        $this->assertStringContainsString('Match product, quantity and currency exactly.', $plastic);
        $this->assertStringContainsString('give the listed quantities below and above it', $plastic);
        $this->assertStringContainsString('per profile per month, including applicable VAT. GBP 8.00', $rows['fds-builder.digital.monthly']->answer);
        $this->assertStringNotContainsString('Retired pen', $rows->pluck('answer')->implode(' '));
        $knowledge = app(KnowledgeService::class);
        $query = 'price for 100 standard metal business cards';
        $this->assertStringContainsString('GBP 249.00', json_encode($knowledge->forSales($query, $this->fds)));
        $this->assertStringContainsString('GBP 249.00', $knowledge->getKnowledgeContext($query, $this->fds->organization_id, $this->fds->id, false));
        $this->assertStringNotContainsString('FDS builder', json_encode($knowledge->forSales($query, $this->sibling)));
        $this->assertStringNotContainsString('FDS builder', $knowledge->getKnowledgeContext($query, $this->sibling->organization_id, $this->sibling->id, false));
        $this->assertSame([], $knowledge->captureSources($this->fds));

        // Popular manual FAQs used to fill every candidate slot before a newly imported price could be ranked.
        for ($i = 0; $i < 65; $i++) {
            KnowledgeItem::withoutGlobalScopes()->create(['organization_id' => $this->fds->organization_id,
                'brand_id' => $this->fds->id, 'question' => 'Cards FAQ '.$i, 'answer' => 'General business information.',
                'keywords' => ['cards'], 'use_count' => 14, 'is_active' => true]);
        }
        $this->assertStringContainsString('GBP 249.00', $knowledge->getKnowledgeContext($query, $this->fds->organization_id, $this->fds->id, false));
        $this->assertStringContainsString('GBP 249.00', json_encode($knowledge->forSales($query, $this->fds)));
    }

    public function test_a_feed_that_names_no_production_time_says_none(): void
    {
        unset($this->feeds['v2/config']['service']['standard']);
        $this->feeds['v2/config']['service']['priority']['production'] = [3, 2];
        $this->sync();
        $rows = KnowledgeItem::withoutGlobalScopes()->whereNotNull('source_key')->get()->keyBy('source_key');
        $this->assertStringNotContainsString('production usually takes', $rows['fds-builder.metal.metal.standard']->answer);
        $this->assertStringNotContainsString('production usually takes', $rows['fds-builder.metal.metal.priority']->answer);
        $this->assertStringNotContainsString('default', $rows['fds-builder.metal.metal.priority']->answer);
        $this->assertStringContainsString('100 cards — GBP 249.00 / EUR 292.00', $rows['fds-builder.metal.metal.standard']->answer);
    }

    public function test_an_email_draft_is_handed_the_price_lists_of_the_product_the_enquiry_names(): void
    {
        $this->sync();
        $knowledge = app(KnowledgeService::class);
        $found = ['answers' => [['id' => 'faq-0', 'kind' => 'active_brand_answer', 'question' => 'Membership cards', 'answer' => 'We make them.']], 'documents' => []];
        $titles = fn (array $with) => array_column(array_slice($with['answers'], 1), 'question');

        // 1,000 metal cards in boxes: the search answered a later message and found no list (the final check of 2026-12-06).
        $boxed = $knowledge->withPriceLists($found, $this->fds, "1,000 metal membership cards with branded boxes\nWhich colours can the box be?");
        $this->assertEqualsCanonicalizing(['FDS builder prices · Metal business cards · Standard', 'FDS builder prices · Metal business cards · Priority',
            'FDS builder prices · Metal and NFC metal card packaging'], $titles($boxed));
        $this->assertSame(['price_list_for_this_enquiry'], array_values(array_unique(array_column(array_slice($boxed['answers'], 1), 'kind'))));
        $this->assertTrue(EmailPriceCheck::supported('1,000 branded boxes are EUR 8.19 per card.', ['brand_knowledge' => $boxed, 'lead' => ['currency' => 'EUR']]));

        // Another language names the product too, and a list the search already returned is not handed twice.
        $german = $knowledge->withPriceLists($found, $this->fds, 'Ich brauche 6 Metallkarten mit Gravur');
        $this->assertCount(2, $titles($german));
        $standard = KnowledgeItem::withoutGlobalScopes()->where('source_key', 'fds-builder.metal.metal.standard')->value('id');
        $again = $knowledge->withPriceLists(['answers' => [['id' => 'faq-'.$standard, 'kind' => 'public_catalog', 'question' => 'x', 'answer' => 'y']], 'documents' => []],
            $this->fds, 'metal cards');
        $this->assertSame(['x', 'FDS builder prices · Metal business cards · Priority'], array_column($again['answers'], 'question'));
        // The search cuts an answer to the room it has left: the whole list takes the place of a cut one, and a
        // whole one stays as the search returned it.
        $whole = KnowledgeItem::withoutGlobalScopes()->whereKey($standard)->value('answer');
        $this->assertSame([$whole, 'public_catalog'], [$again['answers'][0]['answer'], $again['answers'][0]['kind']]);
        $kept = $knowledge->withPriceLists(['answers' => [['id' => 'faq-'.$standard, 'kind' => 'public_catalog', 'question' => 'x', 'answer' => $whole.' ']], 'documents' => []],
            $this->fds, 'metal cards');
        $this->assertSame($whole.' ', $kept['answers'][0]['answer']);
        // Every list is handed over whole: its last line is the builder's own link (TextRoomTest holds the cut itself).
        foreach (array_slice($boxed['answers'], 1) as $list) {
            $this->assertStringContainsString('builder.fds-cards.co.uk', (string) strrchr($list['answer'], "\n"), $list['question']);
        }

        // Plain plastic is not NFC plastic; NFC names both NFC lists; no product named, no list.
        $this->assertEqualsCanonicalizing(['FDS builder prices · PVC plastic business cards', 'FDS builder prices · Eco plastic business cards'],
            $titles($knowledge->withPriceLists($found, $this->fds, "Card type: Plastic\nQuantity: 250")));
        $this->assertContains('FDS builder prices · NFC metal business cards · Standard', $titles($knowledge->withPriceLists($found, $this->fds, '50 NFC metal cards')));
        $this->assertSame([], $titles($knowledge->withPriceLists($found, $this->fds, 'What are your prices for 100 cards, and how fast is delivery?')));

        // A reseller's prices are not the public lists, whether the search said so or the enquiry does.
        $this->assertSame([], $titles($knowledge->withPriceLists($found, $this->fds, 'We are a reseller and need 500 metal cards')));
        $this->assertSame([], $titles($knowledge->withPriceLists([...$found, 'plan' => ['partner_purchase' => true]], $this->fds, '500 metal cards')));

        // Another brand of the organisation has no builder lists, and an answer for the chat alone is none for an email.
        $this->assertSame([], $titles($knowledge->withPriceLists($found, $this->sibling, 'metal cards')));
        KnowledgeItem::withoutGlobalScopes()->where('source_key', 'like', 'fds-builder.metal.%')->update(['use_in' => KnowledgeItem::USE_CHAT]);
        $this->assertSame([], $titles($knowledge->withPriceLists($found, $this->fds, 'metal cards')));
    }

    public function test_refresh_preserves_manual_answers_and_staff_switches_and_retires_withdrawn_offers(): void
    {
        $first = $this->sync();
        $this->assertGreaterThan(0, $first['changed']);
        $this->assertSame(0, $this->sync()['changed']);
        $item = KnowledgeItem::withoutGlobalScopes()->where('source_key', 'fds-builder.metal.metal.standard')->sole();
        $manual = KnowledgeItem::withoutGlobalScopes()->create(['organization_id' => $this->fds->organization_id, 'brand_id' => $this->fds->id,
            'question' => $item->question, 'answer' => 'Customer-approved manual policy.']);
        $item->update(['is_active' => false, 'use_count' => 11]);
        $this->feeds['v2/config']['pricing']['anchors']['metal']['standard'][1][1] = 25900;
        $this->feeds['parker/config']['pens'][0]['available'] = false;
        $this->feeds['v2/config']['pricing']['digital']['mode'] = 'enquiry';
        $this->assertEquals(['changed' => 1, 'entries' => $first['entries'] - 2, 'retired' => 2], $this->sync());
        $item->refresh();
        $this->assertFalse($item->is_active);
        $this->assertSame(11, $item->use_count);
        $this->assertStringContainsString('GBP 259.00', $item->answer);
        $this->assertSame('Customer-approved manual policy.', $manual->fresh()->answer);
    }

    public function test_the_refresh_writes_answers_for_every_market_and_channel_and_keeps_what_a_manager_set_on_one(): void
    {
        $this->sync();
        $managed = fn () => KnowledgeItem::withoutGlobalScopes()->where('source_key', 'like', FdsBuilderKnowledge::PREFIX.'%');
        // The builder's rows carry none of the controls of 2026-12-05: every market, every channel, not pinned, no dates.
        $this->assertGreaterThan(0, $managed()->count());
        $this->assertSame(0, $managed()->where(fn ($q) => $q->whereNotNull('markets')->orWhere('use_in', '<>', KnowledgeItem::USE_ALL)
            ->orWhere('always_in_emails', true)->orWhereNotNull('valid_from')->orWhereNotNull('valid_until'))->count());
        // What a manager set on one of them is the manager's: a refresh that rewrites the row's prices keeps it.
        $item = $managed()->where('source_key', 'fds-builder.metal.metal.standard')->sole();
        $item->update(['markets' => ['GB', 'IE'], 'use_in' => KnowledgeItem::USE_EMAIL, 'valid_until' => '2027-06-30']);
        $this->feeds['v2/config']['pricing']['anchors']['metal']['standard'][1][1] = 25900;
        $this->assertSame(1, $this->sync()['changed']);
        $item->refresh();
        $this->assertStringContainsString('GBP 259.00', $item->answer);
        $this->assertSame([['GB', 'IE'], KnowledgeItem::USE_EMAIL, '2027-06-30'], [$item->marketList(), $item->use_in, $item->valid_until]);
    }

    public function test_invalid_feed_keeps_the_previous_complete_snapshot_until_expiry(): void
    {
        $this->sync();
        $this->travel(49)->hours();
        $this->feeds['v2/config']['pricing']['anchors']['metal']['standard'][1][1] = 25900;
        $this->feeds['dinner/config']['prices']['plastic'] = 'unavailable';
        try {
            $this->sync();
            $this->fail('Malformed list was accepted');
        } catch (UnexpectedValueException) {
            $this->assertDatabaseMissing('knowledge_items', ['answer' => 'unavailable']);
        }
        $old = KnowledgeItem::withoutGlobalScopes()->where('source_key', 'fds-builder.metal.metal.standard')->sole();
        $this->assertStringContainsString('GBP 249.00', $old->answer);
        $query = '100 standard metal business cards';
        $knowledge = app(KnowledgeService::class);
        $this->assertEmpty($knowledge->forSales($query, $this->fds)['answers']);
        $this->assertSame('', $knowledge->getKnowledgeContext($query, $this->fds->organization_id, $this->fds->id, false));
        $this->feeds['dinner/config']['prices']['plastic'] = 10;
        $this->sync();
        $this->assertStringContainsString('GBP 259.00', $knowledge->getKnowledgeContext($query, $this->fds->organization_id, $this->fds->id, false));
    }

    public function test_a_different_brand_in_the_same_slot_makes_no_network_request(): void
    {
        $this->fds->updateQuietly(['slug' => 'another-brand']);
        $this->artisan('crm:sync-fds-builder-prices')->expectsOutput('FDS Cards brand absent. Skipped.')->assertSuccessful();
        Http::assertNothingSent();
    }
}
