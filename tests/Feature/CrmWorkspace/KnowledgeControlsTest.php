<?php

namespace Tests\Feature\CrmWorkspace;

use App\Jobs\GenerateLeadAssistant;
use App\Models\Brand;
use App\Models\Guest;
use App\Models\Inquiry;
use App\Models\KnowledgeItem;
use App\Services\Crm\EmailPriceCheck;
use App\Services\Crm\EmailPricing;
use App\Services\Crm\EmailQuestionPlan;
use App\Services\Crm\LeadAssistantContext;
use App\Services\KnowledgeService;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use OpenAI\Laravel\Facades\OpenAI;
use OpenAI\Resources\Chat;
use OpenAI\Responses\Chat\CreateResponse;
use Tests\Concerns\SetsUpCrmWorkspace;
use Tests\TestCase;

/**
 * The four controls over a knowledge answer (owner 2026-12-05, docs/crm-knowledge-controls.md): the markets it is
 * for, where it is used, whether every email draft is handed it, and the days it holds. Found on a live brand with
 * a site in Latvia and one in the UK whose answers describe only the London courses: a Latvian enquiry was answered
 * from them. Every reader of answers is asked here, because the rule is one (KnowledgeItem::usableFor) and a reader
 * that skipped it would be the fault.
 *
 * The venue is in Riga and it is 4 November 2026, 12:00 there (SetsUpCrmWorkspace).
 */
class KnowledgeControlsTest extends TestCase
{
    use DatabaseTransactions, SetsUpCrmWorkspace;

    private const LONDON = 'How much is a private lecture in London?';

    private const RIGA = 'How much is a private lecture in Riga?';

    private const TRAINERS = 'Who leads the training?';

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpCrmWorkspace();
        // The organisation's own currency is none of the customers'.
        $this->org->forceFill(['entitled_products' => ['crm_chat'], 'currency' => 'USD'])->save();
        $this->setUpLeadAssistantTables();
        config(['openai.api_key' => 'fake-key-for-the-knowledge-controls', 'openai.crm_email_search_planner' => false]);
        Http::preventStrayRequests();
        Queue::fake();
        Mail::fake();
    }

    public function test_the_academy_a_latvian_enquiry_is_drafted_from_the_latvian_answers_and_a_uk_one_from_the_uk_answers(): void
    {
        $this->academy();
        // The search planner is asked too, so that what it is told of the library is seen (it plans nothing here).
        config(['openai.crm_email_search_planner' => true]);
        $requests = $planner = [];
        $body = '';
        Http::fake(['api.openai.com/v1/responses' => function (Request $request) use (&$requests, &$planner, &$body) {
            $input = json_decode($request['input'], true);
            if (isset($input['library_titles'])) {
                $planner[] = $input['library_titles'];

                return Http::response($this->provider(['phrases' => []]));
            }
            $requests[] = $input;

            return Http::response($this->provider(['subject' => 'Private lecture', 'body' => $body, 'review_notes' => [], 'email_language' => 'en']));
        }]);
        $draft = function (string $site, string $name, string $says) use (&$requests, &$planner, &$body): array {
            [$requests, $planner, $body] = [[], [], $says];
            $lead = $this->lead(['source' => 'website_form · '.$site, 'currency' => 'EUR', 'total_value' => 0, 'notes' => 'How much is a private lecture?'], $name);
            $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
            $this->asStaffMember()->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
            $this->runLatest();

            return $this->getJson($path)->assertOk()->json('results.reply');
        };
        $handed = function () use (&$requests): array {
            return array_column($requests[0]['brand_knowledge']['answers'], 'question');
        };

        // Through the Latvian site: the Riga answer and what holds everywhere, in euros. Nothing of London.
        $latvian = $draft('academy-example.lv', 'Monta Liepa', 'A private lecture in Riga costs €390 for up to three hours.');
        $this->assertContains(self::RIGA, $handed());
        $this->assertNotContains(self::LONDON, $handed());
        $this->assertStringNotContainsString('450', json_encode($requests[0]['brand_knowledge']));
        $this->assertSame(['EUR', 'customer_country'], [$latvian['coverage']['currency'], $latvian['coverage']['currency_basis']]);
        $this->assertStringContainsString('€390', $latvian['body']);
        $this->assertCount(1, $requests, 'the Riga price stands: no correction was asked for');
        // The search was planned in the words of the answers this market may be given.
        $this->assertEqualsCanonicalizing([self::RIGA, self::TRAINERS, 'How do I pay?'], $planner[0]);

        // Through the UK site: the London answer, in pounds. Nothing of Riga.
        $uk = $draft('academy-example.co.uk', 'Philip Marsh', 'A private lecture in London costs £450 for up to three hours.');
        $this->assertContains(self::LONDON, $handed());
        $this->assertNotContains(self::RIGA, $handed());
        $this->assertSame(['GBP', 'customer_country'], [$uk['coverage']['currency'], $uk['coverage']['currency_basis']]);
        $this->assertStringContainsString('£450', $uk['body']);
        $this->assertEqualsCanonicalizing([self::LONDON, self::TRAINERS, 'How do I pay?'], $planner[0]);

        // A price from the other market's answer is not this enquiry's: the server sends the draft back.
        $draft('academy-example.lv', 'Ilze Ozola', 'A private lecture costs £450 for up to three hours.');
        $this->assertGreaterThan(1, count($requests), 'a London price in a Latvian draft is not let through');
    }

    public function test_with_a_market_known_an_answer_for_other_markets_is_not_used(): void
    {
        $this->academy();
        $knowledge = app(KnowledgeService::class);
        $brand = Brand::findOrFail($this->brandId);
        $asked = 'How much is a private lecture?';
        $pooled = fn (?string $market) => array_column($knowledge->forSales($asked, $brand, $market)['answers'], 'question');
        $planned = fn (?string $market) => array_column($knowledge->forSalesQuestions($brand, EmailQuestionPlan::searches($asked), $market)['answers'], 'question');

        foreach ([$pooled, $planned] as $search) {
            $this->assertContains(self::RIGA, $search('LV'));
            $this->assertNotContains(self::LONDON, $search('LV'));
            $this->assertContains(self::LONDON, $search('GB'));
            $this->assertNotContains(self::RIGA, $search('GB'));
            // A market no answer names: only what holds everywhere, and never a title with somebody else's market in it.
            $this->assertSame([], array_values(array_filter($search('DE'), fn ($title) => str_contains($title, 'private lecture'))));
        }
        // The price list is the market's own: what the enquiry's currency is settled from (EmailPricing::settle).
        $this->assertSame(['EUR'], $knowledge->priceCurrencies($brand, 'USD', 'LV'));
        $this->assertSame(['GBP'], $knowledge->priceCurrencies($brand, 'USD', 'GB'));
        $this->assertSame([], $knowledge->priceCurrencies($brand, 'USD', 'DE'));
        $this->assertEqualsCanonicalizing(['GBP', 'EUR'], $knowledge->priceCurrencies($brand, 'USD'));
        // The search planner is told the titles an email to that market may use.
        $this->assertEqualsCanonicalizing([self::RIGA, self::TRAINERS, 'How do I pay?'], $knowledge->salesTitles($brand, 60, 'LV'));
        $this->assertEqualsCanonicalizing([self::LONDON, self::TRAINERS, 'How do I pay?'], $knowledge->salesTitles($brand, 60, 'gb'));
    }

    public function test_a_price_list_kept_for_one_market_is_no_price_for_another(): void
    {
        // A general price list in pounds, and one in euros kept for Latvia and Estonia.
        $this->answer('Course prices', 'A course day costs £450 a person.');
        $this->answer('Course prices in the Baltics', 'A course day costs €390 a person.', ['markets' => json_encode(['LV', 'EE'])]);
        $brand = Brand::findOrFail($this->brandId);
        $pricing = function (string $site) use ($brand): array {
            $lead = Inquiry::findOrFail($this->lead(['source' => 'website_form · '.$site, 'notes' => 'What does a course day cost?'], 'Buyer '.$site));
            $input = app(LeadAssistantContext::class)->collect($lead, $brand, $this->org, $this->manager, [], 'reply')['input'];

            return [$input['pricing']['listed_currencies'], array_values(array_slice(EmailPricing::settle($input), 0, 2)),
                array_column($input['brand_knowledge']['answers'], 'question')];
        };

        // Latvia has both lists: the enquiry is in euros.
        [$listed, $settled, $handed] = $pricing('academy-example.lv');
        $this->assertEqualsCanonicalizing(['GBP', 'EUR'], $listed);
        $this->assertSame(['EUR', 'customer_country'], $settled);
        $this->assertContains('Course prices in the Baltics', $handed);
        // Germany has the general list only. The euros we do price in are Latvia's: counted, they would have
        // settled this enquiry in a currency whose prices it is never handed. No amount is stated instead.
        [$listed, $settled, $handed] = $pricing('academy-example.de');
        $this->assertSame(['GBP'], $listed);
        $this->assertSame([null, 'no_price_for_this_market'], $settled);
        $this->assertSame(['Course prices'], $handed);
    }

    public function test_without_a_market_an_answer_for_some_markets_is_a_labelled_last_resort(): void
    {
        $this->academy();
        $knowledge = app(KnowledgeService::class);
        $brand = Brand::findOrFail($this->brandId);
        [$london, $riga] = [self::LONDON.' (for: GB)', self::RIGA.' (for: LV, EE)'];

        // Nothing that holds everywhere answers the price question: the two markets' answers are handed over, each
        // saying whose it is, so the writer does not present either as the price for anyone.
        $this->assertEqualsCanonicalizing([$london, $riga], array_column($knowledge->forSales('How much is a private lecture?', $brand)['answers'], 'question'));
        // A question an answer for every market does answer is given that answer, and no market's own: also where
        // a market's own would match it better ("private lecture" is in both of theirs, "pay" in the general one).
        $this->assertSame([self::TRAINERS], array_column($knowledge->forSales('Who leads the training?', $brand)['answers'], 'question'));
        $this->assertSame(['How do I pay?'], array_column($knowledge->forSales('How do I pay for a private lecture?', $brand)['answers'], 'question'));
        $this->assertSame(['How do I pay?'], array_column($knowledge->forSalesQuestions($brand, EmailQuestionPlan::searches('How do I pay for a private lecture?'))['answers'], 'question'));
        $paying = $knowledge->getKnowledgeContext('How do I pay for a private lecture?', $this->org->id, $this->brandId, false);
        $this->assertStringContainsString('Q: How do I pay?', $paying);
        $this->assertStringNotContainsString('(for:', $paying);

        // The planned search judges each question on its own.
        $out = $knowledge->forSalesQuestions($brand, EmailQuestionPlan::searches("How much is a private lecture?\nWho leads the training?"));
        $titles = array_column($out['answers'], 'question', 'id');
        $byQuestion = array_map(fn ($q) => array_map(fn ($match) => $titles[$match['id']], $q['matches']), $out['plan']['questions']);
        $this->assertEqualsCanonicalizing([$london, $riga], $byQuestion[0]);
        $this->assertSame([self::TRAINERS], $byQuestion[1]);

        // The website's assistant does not know a visitor's market either.
        $chat = $knowledge->getKnowledgeContext('How much is a private lecture?', $this->org->id, $this->brandId, false);
        $this->assertStringContainsString('Q: '.$london, $chat);
        $this->assertStringContainsString('Q: '.$riga, $chat);
        $trainers = $knowledge->getKnowledgeContext('Who leads the training?', $this->org->id, $this->brandId, false);
        $this->assertStringContainsString('Q: '.self::TRAINERS, $trainers);
        $this->assertStringNotContainsString('private lecture', $trainers);
        // The label is for the reader only: the rows are as they were.
        $this->assertSame(0, DB::table('knowledge_items')->where('question', 'like', '%(for:%')->count());

        // The lead assistant reads the market from the lead: none here (a .com site, no country on the contact).
        $lead = Inquiry::findOrFail($this->lead(['source' => 'website_form · academy-example.com', 'notes' => 'How much is a private lecture?']));
        $this->assertNull(EmailPricing::market($lead, $lead->guest));
        $input = app(LeadAssistantContext::class)->collect($lead, $brand, $this->org, $this->manager, [], 'reply')['input'];
        $this->assertEqualsCanonicalizing([$london, $riga], array_column($input['brand_knowledge']['answers'], 'question'));
    }

    public function test_a_title_as_long_as_the_column_still_says_whose_it_is(): void
    {
        // The pooled search cuts a title to the column's 500 characters: the markets are added after the cut.
        $title = str_pad('How much is a private lecture in London', KnowledgeItem::QUESTION_LENGTH - 1, ', Leeds').'?';
        $this->assertSame(KnowledgeItem::QUESTION_LENGTH, mb_strlen($title));
        $this->answer($title, 'A private lecture costs £450.', ['markets' => json_encode(['GB', 'IE'])]);
        $knowledge = app(KnowledgeService::class);
        $brand = Brand::findOrFail($this->brandId);

        foreach ([
            $knowledge->forSales('How much is a private lecture?', $brand)['answers'][0]['question'],
            $knowledge->forSalesQuestions($brand, EmailQuestionPlan::searches('How much is a private lecture?'))['answers'][0]['question'],
            $knowledge->searchRelevantItems('How much is a private lecture?', $this->org->id, 5, $this->brandId)->first()->question,
        ] as $handed) {
            $this->assertSame($title.' (for: GB, IE)', $handed);
        }
        // To the market itself it is an answer like any other, under its own title.
        $this->assertSame($title, $knowledge->forSales('How much is a private lecture?', $brand, 'IE')['answers'][0]['question']);
    }

    public function test_the_market_of_an_enquiry_is_the_customers_country_or_else_the_site_it_came_through(): void
    {
        $market = function (array $lead, array $guest = []): ?string {
            $lead = Inquiry::findOrFail($this->lead($lead));
            DB::table('guests')->where('id', $lead->guest_id)->update($guest ?: ['country' => null]);

            return EmailPricing::market($lead, Guest::find($lead->guest_id));
        };
        $this->assertSame('LV', $market(['source' => 'website_form · academy-example.lv']));
        $this->assertSame('GB', $market(['source' => 'website_form · academy-example.co.uk']));
        $this->assertNull($market(['source' => 'website_form · academy-example.com']));
        $this->assertNull($market(['source' => 'website']));
        // The customer's own record comes before the site: a German customer on the Latvian site is a German enquiry.
        $this->assertSame('DE', $market(['source' => 'website_form · academy-example.lv'], ['country' => 'Germany']));
        $this->assertSame('FR', $market(['source' => 'website'], ['email' => 'achat@exemple.fr']));
        // A lead without a contact still has its site.
        $this->assertSame('LV', EmailPricing::market(Inquiry::findOrFail($this->lead(['source' => 'website_form · academy-example.lv'])), null));
    }

    public function test_an_answer_for_emails_stays_out_of_the_website_chat_and_one_for_the_chat_out_of_every_draft(): void
    {
        $this->answer('Trade discount', 'Trade customers get a discount of EUR 20 on every order.', ['use_in' => 'email']);
        $this->answer('Chat discount', 'Visitors who order in the chat get a discount of CHF 5.', ['use_in' => 'chat']);
        $this->answer('Loyalty discount', 'Returning customers get a discount on the third order.');
        $knowledge = app(KnowledgeService::class);
        $brand = Brand::findOrFail($this->brandId);

        // The website's assistant, which answers by itself.
        $chat = $knowledge->getKnowledgeContext('Is there a discount?', $this->org->id, $this->brandId, false);
        $this->assertStringContainsString('Chat discount', $chat);
        $this->assertStringContainsString('Loyalty discount', $chat);
        $this->assertStringNotContainsString('Trade discount', $chat);
        $this->assertSame(['Chat discount', 'Loyalty discount'], $knowledge->searchRelevantItems('discount', $this->org->id, 5, $this->brandId)->pluck('question')->sort()->values()->all());
        $trained = $knowledge->forChatTraining(KnowledgeItem::where('organization_id', $this->org->id)->active(), $this->org->id);
        $this->assertEqualsCanonicalizing(['Chat discount', 'Loyalty discount'], $trained->pluck('question')->all());
        $export = $this->asManager()->postJson($this->adminApi('training/export-data'))->assertOk()->assertJsonPath('faq_count', 2)->json('jsonl');
        $this->assertStringContainsString('CHF 5', $export);
        $this->assertStringNotContainsString('EUR 20', $export);

        // Every reader for a draft a person sends: the pooled and the planned search, the titles, the price list.
        $email = ['Loyalty discount', 'Trade discount'];
        $sorted = fn (array $titles): array => collect($titles)->sort()->values()->all();
        $this->assertSame($email, $sorted(array_column($knowledge->forSales('Is there a discount?', $brand)['answers'], 'question')));
        $this->assertSame($email, $sorted(array_column($knowledge->forSalesQuestions($brand, EmailQuestionPlan::searches('Is there a discount?'))['answers'], 'question')));
        $this->assertSame($email, $sorted($knowledge->salesTitles($brand)));
        $this->assertSame(['EUR'], $knowledge->priceCurrencies($brand, 'USD'));
        $draft = $knowledge->getKnowledgeContext('Is there a discount?', $this->org->id, $this->brandId, false, KnowledgeItem::USE_EMAIL);
        $this->assertStringContainsString('Trade discount', $draft);
        $this->assertStringNotContainsString('Chat discount', $draft);

        // The inbox's "Draft a reply" is such a draft.
        $fake = OpenAI::fake([CreateResponse::fake(['choices' => [['message' => ['role' => 'assistant', 'content' => 'Yes, trade customers get EUR 20 off.']]],
            'usage' => ['prompt_tokens' => 400, 'completion_tokens' => 50, 'total_tokens' => 450]])]);
        $conversation = $this->chat(['status' => 'waiting'], [['visitor', 'Is there a discount?', 2]]);
        $this->asStaffMember()->postJson($this->crmApi("conversations/{$conversation}/draft"))->assertOk();
        $fake->assertSent(Chat::class, function (string $method, array $parameters): bool {
            $prompt = $parameters['messages'][0]['content'];

            return str_contains($prompt, 'Trade customers get a discount of EUR 20') && ! str_contains($prompt, 'CHF 5');
        });
    }

    public function test_an_answer_outside_its_dates_is_used_nowhere_and_the_venues_day_decides(): void
    {
        // Riga, Wednesday 4 November 2026.
        $this->answer('Opening offer', 'The opening offer is EUR 100 a seat.', ['valid_until' => '2026-11-03']);
        $this->answer('Winter offer', 'The winter offer is GBP 80 a seat.', ['valid_from' => '2026-11-05']);
        $this->answer('Today offer', 'The offer of the day is CHF 60 a seat.', ['valid_from' => '2026-11-04', 'valid_until' => '2026-11-04']);
        $this->answer('Standing offer', 'A seat is SEK 900 at any time.');
        $knowledge = app(KnowledgeService::class);
        $brand = Brand::findOrFail($this->brandId);
        $everyReader = function () use ($knowledge, $brand): array {
            app()->forgetScopedInstances();
            $sorted = fn (iterable $titles): array => collect($titles)->sort()->values()->all();

            return [
                'chat' => $sorted(collect(['Opening', 'Winter', 'Today', 'Standing'])->filter(fn ($name) => str_contains(
                    $knowledge->getKnowledgeContext('Which offer is there for a seat?', $this->org->id, $this->brandId, false), $name.' offer'))),
                'pooled' => $sorted(array_map(fn ($title) => strtok($title, ' '), array_column($knowledge->forSales('Which offer is there for a seat?', $brand)['answers'], 'question'))),
                'planned' => $sorted(array_map(fn ($title) => strtok($title, ' '), array_column($knowledge->forSalesQuestions($brand, EmailQuestionPlan::searches('Which offer is there for a seat?'))['answers'], 'question'))),
                'titles' => $sorted(array_map(fn ($title) => strtok($title, ' '), $knowledge->salesTitles($brand))),
                'currencies' => $sorted($knowledge->priceCurrencies($brand, 'USD')),
                'profile' => $sorted(array_map(fn ($source) => strtok($source['title'], ' '), $knowledge->captureSources($brand))),
                'training' => $sorted($knowledge->forChatTraining(KnowledgeItem::where('organization_id', $this->org->id)->active(), $this->org->id)
                    ->map(fn ($item) => strtok($item->question, ' '))),
            ];
        };

        $used = ['Standing', 'Today'];
        $this->assertSame(['chat' => $used, 'pooled' => $used, 'planned' => $used, 'titles' => $used, 'currencies' => ['CHF', 'SEK'], 'profile' => $used, 'training' => $used], $everyReader());
        // They stay in the list, each saying how its dates stand.
        $list = collect($this->asManager()->getJson($this->adminApi('knowledge/items'))->assertOk()->json())->pluck('validity', 'question')->all();
        $this->assertSame(['Opening offer' => 'expired', 'Winter offer' => 'upcoming', 'Today offer' => 'current', 'Standing offer' => 'current'], $list);

        // 22:30 in UTC is half past midnight on the 5th in Riga: the venue's day has turned, the server's has not.
        $this->travelTo(CarbonImmutable::parse('2026-11-04 22:30:00', 'UTC'));
        $used = ['Standing', 'Winter'];
        $this->assertSame(['chat' => $used, 'pooled' => $used, 'planned' => $used, 'titles' => $used, 'currencies' => ['GBP', 'SEK'], 'profile' => $used, 'training' => $used], $everyReader());
        $list = collect($this->asManager()->getJson($this->adminApi('knowledge/items?controls=1'))->assertOk()->assertJsonPath('today', '2026-11-05')->json('items'))
            ->pluck('validity', 'question')->all();
        $this->assertSame(['Opening offer' => 'expired', 'Winter offer' => 'current', 'Today offer' => 'expired', 'Standing offer' => 'current'], $list);
    }

    public function test_a_pinned_answer_reaches_every_email_draft_once_cut_to_length_and_counts_for_the_price_check(): void
    {
        $this->answer('Production time', 'Production takes 7 to 10 working days after the proof is approved.');
        foreach ([['Handling', 'Every order carries a handling charge of EUR 7.', 9], ['Payment', 'Payment is always in advance, by bank transfer or card.', 8],
            ['Delivery', 'We ship by express courier from Riga.', 7], ['Defects', 'A faulty order is produced again.', 6],
            ['Quotation', str_repeat('A quotation holds for two weeks. ', 100), 5], ['Chip', 'The chip is an NTAG213.', 4], ['Proof', 'A digital proof comes first.', 3],
        ] as [$title, $text, $priority]) {
            $this->answer($title, $text, ['always_in_emails' => true, 'priority' => $priority]);
        }
        // Pinned, and still under the one rule: another market's, the chat's own, and one whose dates have passed.
        $this->answer('UK VAT', 'UK deliveries carry 20% VAT.', ['always_in_emails' => true, 'priority' => 10, 'markets' => json_encode(['GB'])]);
        $this->answer('Chat hours', 'The chat is staffed from 9 to 17.', ['always_in_emails' => true, 'priority' => 10, 'use_in' => 'chat']);
        $this->answer('Old terms', 'Payment used to be on delivery.', ['always_in_emails' => true, 'priority' => 10, 'valid_until' => '2026-10-31']);
        $brand = Brand::findOrFail($this->brandId);
        $collect = function (string $site, string $mode = 'reply') use ($brand): array {
            $lead = Inquiry::findOrFail($this->lead(['source' => 'website_form · '.$site, 'notes' => 'How long does production take?'], 'Buyer '.$site.$mode));

            return app(LeadAssistantContext::class)->collect($lead, $brand, $this->org, $this->manager, [], $mode);
        };

        $input = $collect('cards-example.lv')['input'];
        $answers = collect($input['brand_knowledge']['answers']);
        $pinned = $answers->where('kind', 'pinned_brand_answer');
        // Five at most, the highest priorities first, after what the search found; nothing of another market, channel or time.
        $this->assertSame(['Handling', 'Payment', 'Delivery', 'Defects', 'Quotation'], $pinned->pluck('question')->all());
        $this->assertSame('Production time', $answers->first()['question']);
        // Cut to the pinned length on a whole sentence (TextRoom): thirty-six sentences of thirty-three characters fit in 1,200.
        $quotation = $pinned->firstWhere('question', 'Quotation')['answer'];
        $this->assertSame(36 * 33 - 1, mb_strlen($quotation));
        $this->assertStringEndsWith('A quotation holds for two weeks.', $quotation);
        $this->assertSame(['faq-'], $pinned->pluck('id')->map(fn ($id) => substr($id, 0, 4))->unique()->values()->all());
        // To a UK enquiry the UK answer is pinned too, first by its priority.
        $this->assertSame(['UK VAT', 'Handling', 'Payment', 'Delivery', 'Defects'],
            collect($collect('cards-example.co.uk')['input']['brand_knowledge']['answers'])->where('kind', 'pinned_brand_answer')->pluck('question')->all());
        // Only an email draft is handed them: the lead's brief is not.
        $this->assertSame([], collect($collect('cards-example.lv', 'brief')['input']['brand_knowledge']['answers'])->where('kind', 'pinned_brand_answer')->all());

        // A pinned answer is a current answer of the brand like any other: its figure may be stated.
        $context = [...$input, 'pricing' => EmailPricing::settle($input)];
        $this->assertSame('EUR', $context['pricing']['currency']);
        $this->assertTrue(EmailPriceCheck::supported('Every order carries a handling charge of EUR 7.', $context));
        $this->assertFalse(EmailPriceCheck::supported('Every order carries a handling charge of EUR 9.', $context));
        DB::table('knowledge_items')->where('question', 'Handling')->update(['always_in_emails' => false]);
        $unpinned = $collect('cards-example.lv')['input'];
        $this->assertNotContains('Handling', array_column($unpinned['brand_knowledge']['answers'], 'question'));
        $this->assertFalse(EmailPriceCheck::supported('Every order carries a handling charge of EUR 7.', [...$unpinned, 'pricing' => EmailPricing::settle($unpinned)]));

        // One the search found as well is handed over once, as the search's own hit.
        DB::table('knowledge_items')->where('question', 'Production time')->update(['always_in_emails' => true, 'priority' => 20]);
        $twice = collect($collect('cards-example.lv')['input']['brand_knowledge']['answers']);
        $this->assertCount(1, $twice->where('question', 'Production time'));
        $this->assertNotSame('pinned_brand_answer', $twice->firstWhere('question', 'Production time')['kind']);
        $this->assertCount(5, $twice->where('kind', 'pinned_brand_answer'));
    }

    public function test_the_company_profile_is_captured_only_from_answers_that_hold_everywhere(): void
    {
        $this->answer('Who we are', 'A training academy with studios in two countries.');
        $this->answer('Sales script', 'Offer the second seat at half price when asked twice.', ['use_in' => 'email']);
        $this->answer('Chat manners', 'Greet every visitor by name.', ['use_in' => 'chat']);
        $this->answer('London studio', 'The London studio is in Shoreditch.', ['markets' => json_encode(['GB'])]);
        $this->answer('Summer school', 'The summer school ran in July.', ['valid_until' => '2026-08-31']);

        $this->assertSame(['Who we are'], array_column(app(KnowledgeService::class)->captureSources(Brand::findOrFail($this->brandId)), 'title'));
    }

    public function test_the_form_takes_the_controls_strictly_and_a_form_that_does_not_know_them_leaves_them_alone(): void
    {
        $api = $this->adminApi('knowledge/items');
        $made = $this->asManager()->postJson($api, ['question' => 'Riga prices', 'answer' => 'A seat is EUR 390.', 'markets' => ['lv', ' ee ', 'LV'],
            'use_in' => 'email', 'always_in_emails' => true, 'valid_from' => '2026-11-01', 'valid_until' => '2026-12-31'])
            ->assertCreated()->assertJsonPath('markets', ['LV', 'EE'])->assertJsonPath('use_in', 'email')->assertJsonPath('always_in_emails', true)
            ->assertJsonPath('valid_from', '2026-11-01')->assertJsonPath('valid_until', '2026-12-31')->assertJsonPath('validity', 'current');
        $id = $made->json('id');
        $row = fn () => (array) DB::table('knowledge_items')->where('id', $id)->first(['markets', 'use_in', 'always_in_emails', 'valid_from', 'valid_until', 'question']);
        $this->assertSame(['LV', 'EE'], json_decode($row()['markets'], true));
        $kept = [$row()['use_in'], (bool) $row()['always_in_emails'], substr((string) $row()['valid_from'], 0, 10), substr((string) $row()['valid_until'], 0, 10)];
        $this->assertSame(['email', true, '2026-11-01', '2026-12-31'], $kept);

        // An answer added without them is for every market and channel, not pinned, without dates.
        $this->postJson($api, ['question' => 'Plain', 'answer' => 'Plain.'])->assertCreated()
            ->assertJsonPath('markets', [])->assertJsonPath('use_in', 'all')->assertJsonPath('always_in_emails', false)
            ->assertJsonPath('valid_from', null)->assertJsonPath('valid_until', null)->assertJsonPath('validity', 'current');

        // The full admin's page sends only what it knows: the controls stay.
        $this->putJson("$api/$id", ['question' => 'Riga prices 2027', 'answer' => 'A seat is EUR 410.', 'keywords' => [], 'priority' => 3, 'is_active' => true, 'category_id' => null])
            ->assertOk()->assertJsonPath('markets', ['LV', 'EE'])->assertJsonPath('use_in', 'email');
        $this->assertSame(['Riga prices 2027', ...$kept], [$row()['question'], $row()['use_in'], (bool) $row()['always_in_emails'],
            substr((string) $row()['valid_from'], 0, 10), substr((string) $row()['valid_until'], 0, 10)]);

        // Refused with a sentence, and nothing written: a code that is no country, too many, an unknown channel, a
        // date in another form, a last day before the first (also against the day already saved), and an answer
        // for the chat alone that would be in every email.
        $forty = array_slice(KnowledgeItem::MARKETS, 0, 40);
        foreach ([
            ['markets' => ['XX']], ['markets' => ['GBR']], ['markets' => 'GB'], ['markets' => [['GB']]], ['markets' => [...$forty, 'ZW']],
            ['use_in' => 'sms'], ['valid_from' => '05/12/2026'], ['valid_until' => '2026-02-30'],
            ['valid_from' => '2026-12-10', 'valid_until' => '2026-12-09'], ['valid_until' => '2026-10-31'], ['valid_from' => '2027-01-01'],
            ['use_in' => 'chat'], ['use_in' => 'chat', 'always_in_emails' => true],
        ] as $refused) {
            $this->putJson("$api/$id", $refused)->assertStatus(422);
        }
        // Neither required column takes "nothing": a null or an emptied field is refused before it reaches the table.
        $this->putJson("$api/$id", ['use_in' => null])->assertStatus(422)->assertJsonValidationErrors('use_in');
        $this->putJson("$api/$id", ['always_in_emails' => null])->assertStatus(422)->assertJsonValidationErrors('always_in_emails');
        $this->putJson("$api/$id", ['use_in' => ''])->assertStatus(422)->assertJsonValidationErrors('use_in');
        $this->putJson("$api/$id", ['always_in_emails' => ''])->assertStatus(422)->assertJsonValidationErrors('always_in_emails');
        $this->putJson("$api/$id", ['always_in_emails' => 'yes'])->assertStatus(422)->assertJsonValidationErrors('always_in_emails');
        $this->postJson($api, ['question' => 'Q', 'answer' => 'A', 'use_in' => null])->assertStatus(422);
        $this->postJson($api, ['question' => 'Q', 'answer' => 'A', 'always_in_emails' => null])->assertStatus(422);
        $this->assertSame(['Riga prices 2027', ...$kept], [$row()['question'], $row()['use_in'], (bool) $row()['always_in_emails'],
            substr((string) $row()['valid_from'], 0, 10), substr((string) $row()['valid_until'], 0, 10)]);
        $this->assertSame(['LV', 'EE'], json_decode($row()['markets'], true));
        $this->assertSame(2, DB::table('knowledge_items')->count());

        // Forty markets are taken; emptied, the answer is every market's again, and the dates can be taken off.
        $this->putJson("$api/$id", ['markets' => $forty])->assertOk()->assertJsonCount(40, 'markets');
        $this->putJson("$api/$id", ['markets' => [], 'valid_from' => null, 'valid_until' => null, 'always_in_emails' => false, 'use_in' => 'chat'])->assertOk()
            ->assertJsonPath('markets', [])->assertJsonPath('valid_from', null)->assertJsonPath('use_in', 'chat');
        $this->assertNull($row()['markets']);
        $this->assertNull($row()['valid_until']);

        // The list is an array, as the full admin reads it; HexaTech CRM asks for what its form offers.
        $this->getJson($api)->assertOk()->assertJsonCount(2)->assertJsonPath('0.use_in', 'chat');
        $with = $this->getJson($api.'?controls=1')->assertOk()->assertJsonCount(2, 'items')->assertJsonPath('today', '2026-11-04')
            ->assertJsonPath('controls.markets_max', 40)->assertJsonPath('controls.use_in', ['all', 'email', 'chat'])->json('controls.markets');
        $this->assertSame(KnowledgeItem::MARKETS, $with);
        // A staff member reads the list and changes nothing (admin/knowledge: a manager's).
        $this->asStaffMember()->getJson($api)->assertOk();
        $this->asStaffMember()->putJson("$api/$id", ['use_in' => 'all'])->assertForbidden();

        // A row whose controls contradict each other (written by hand, or before the form refused it) still takes
        // what the full admin's page sends: a check between two controls is asked only of a request that names one.
        DB::table('knowledge_items')->where('id', $id)->update(['always_in_emails' => true, 'valid_from' => '2026-12-10', 'valid_until' => '2026-12-01']);
        $this->asManager()->putJson("$api/$id", ['question' => 'Renamed', 'answer' => 'Still here.', 'keywords' => [], 'priority' => 0, 'is_active' => true, 'category_id' => null])
            ->assertOk()->assertJsonPath('question', 'Renamed')->assertJsonPath('use_in', 'chat')->assertJsonPath('always_in_emails', true);
        $this->putJson("$api/$id", ['always_in_emails' => true])->assertStatus(422)->assertJsonValidationErrors('always_in_emails');
        $this->putJson("$api/$id", ['valid_from' => '2026-12-11'])->assertStatus(422)->assertJsonValidationErrors('valid_until');
    }

    public function test_the_model_refuses_a_market_that_is_no_country_whoever_writes_it(): void
    {
        $item = new KnowledgeItem(['markets' => [' lv ', 'LV', 'gb']]);
        $this->assertSame(['LV', 'GB'], $item->marketList());
        $this->assertNull((new KnowledgeItem(['markets' => []]))->getAttributes()['markets']);
        foreach ([['Latvia'], ['XK'], [42], [...array_slice(KnowledgeItem::MARKETS, 0, KnowledgeItem::MARKETS_MAX), 'ZW']] as $markets) {
            try {
                new KnowledgeItem(['markets' => $markets]);
                $this->fail('A market that is no ISO 3166-1 code, or a forty-first one, was taken.');
            } catch (\InvalidArgumentException) {
                $this->addToAssertionCount(1);
            }
        }
        // A day is a plain date whatever it is written from, and anything else is no day.
        $dated = new KnowledgeItem(['valid_from' => CarbonImmutable::parse('2026-12-24 23:30:00', 'Europe/Riga'), 'valid_until' => '2026-12-31 00:00:00']);
        $this->assertSame(['2026-12-24', '2026-12-31'], [$dated->valid_from, $dated->valid_until]);
        $this->assertNull((new KnowledgeItem(['valid_from' => 'soon']))->valid_from);
        $this->assertSame(['upcoming', 'current', 'current', 'expired'], array_map($dated->validityOn(...), ['2026-12-23', '2026-12-24', '2026-12-31', '2027-01-01']));
    }

    /** The live case: a UK and a Latvian price answer, each kept for its market, and two answers that hold everywhere. */
    private function academy(): void
    {
        $this->answer(self::LONDON, 'A private lecture at our London studio costs £450 for up to three hours.', ['markets' => json_encode(['GB'])]);
        $this->answer(self::RIGA, 'A private lecture at our Riga studio costs €390 for up to three hours.', ['markets' => json_encode(['LV', 'EE'])]);
        $this->answer(self::TRAINERS, 'Every session is led by a practising consultant.');
        $this->answer('How do I pay?', 'By bank transfer against an invoice, or by card.');
    }

    private function answer(string $question, string $answer, array $controls = []): int
    {
        return DB::table('knowledge_items')->insertGetId($controls + ['organization_id' => $this->org->id, 'brand_id' => $this->brandId,
            'question' => $question, 'answer' => $answer, 'is_active' => true, 'created_at' => now(), 'updated_at' => now()]);
    }

    private function runLatest(): void
    {
        $this->app->call([Queue::pushed(GenerateLeadAssistant::class)->last(), 'handle']);
    }

    private function provider(array $result): array
    {
        return ['status' => 'completed', 'usage' => ['input_tokens' => 2000, 'output_tokens' => 200],
            'output' => [['type' => 'message', 'content' => [['type' => 'output_text', 'text' => json_encode($result, JSON_THROW_ON_ERROR)]]]]];
    }
}
