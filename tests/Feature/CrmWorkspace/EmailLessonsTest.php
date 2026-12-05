<?php

namespace Tests\Feature\CrmWorkspace;

use App\Jobs\GenerateLeadAssistant;
use App\Models\Brand;
use App\Services\Crm\EmailLessons;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Tests\Concerns\SetsUpCrmWorkspace;
use Tests\TestCase;

/**
 * What the email writer is taught (2026-12-02): a manager's comment on a draft, remembered when they ask, restated
 * by the writer as one instruction for any customer and handed to every later draft of the brand.
 */
class EmailLessonsTest extends TestCase
{
    use DatabaseTransactions, SetsUpCrmWorkspace;

    private const LESSON = 'Lead with the price and the production time; keep a first reply under 120 words.';

    private array $requests = [];

    private ?string $lesson = null;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpCrmWorkspace();
        $this->org->forceFill(['entitled_products' => ['crm_chat']])->save();
        $this->setUpLeadAssistantTables();
        config(['openai.api_key' => 'fake-key-for-the-lessons', 'openai.crm_email_search_planner' => false]);
        Http::preventStrayRequests();
        Queue::fake();
        Mail::fake();
    }

    public function test_a_managers_comment_is_remembered_when_asked_and_reaches_the_next_customers_draft(): void
    {
        $this->writer(self::LESSON);
        $lead = $this->lead(['notes' => 'What do 100 steel cards cost?']);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");
        $draft = $this->draft($path, 'asManager');

        // Without a comment there is nothing to learn from, whatever is ticked.
        $this->assertArrayNotHasKey('lesson', $this->requests[0]['schema']['properties']);
        $this->assertStringNotContainsString('LESSON', $this->requests[0]['instructions']);

        $this->postJson($path, ['mode' => 'reply', 'language' => 'en', 'focus' => 'Too long. Start with the price and the lead time.', 'learn' => true,
            'revise' => ['source_id' => $draft['id'], 'revision' => 0, 'subject' => $draft['subject'], 'body' => $draft['body']]])->assertAccepted();
        $this->runLatest();
        $id = DB::table('crm_email_lessons')->where('brand_id', $this->brandId)->value('id');
        $this->getJson($path)->assertOk()->assertJsonPath('results.reply.learned', ['id' => $id, 'text' => self::LESSON]);
        $this->assertDatabaseHas('crm_email_lessons', ['organization_id' => $this->org->id, 'brand_id' => $this->brandId, 'text' => self::LESSON,
            'source' => 'comment', 'inquiry_id' => $lead, 'created_by' => $this->manager->id, 'is_active' => true]);
        $this->assertContains('lesson', $this->requests[1]['schema']['required']);
        $this->assertStringContainsString('LESSON', $this->requests[1]['instructions']);
        // The comment that taught it stays what it was for this enquiry: a manager's instruction.
        $this->assertSame(['Too long. Start with the price and the lead time.'], $this->requests[1]['input']['manager_guidance']);
        $this->assertArrayNotHasKey('learn_from_comment', $this->requests[1]['input']);

        // Another customer's first draft is written with it, as part of the company's style.
        $other = $this->lead(['notes' => 'Do you engrave pens?'], 'Grace Hopper');
        $next = $this->draft($this->crmApi("leads/$other/assistant?brand_id=all"), 'asStaffMember');
        $this->assertSame([self::LESSON], $this->requests[2]['input']['writing_style']['lessons_from_corrections']);
        $this->assertStringContainsString('lessons_from_corrections are what a manager corrected', $this->requests[2]['instructions']);
        $this->assertSame(1, $next['coverage']['lessons']);
        $this->assertArrayNotHasKey('learned', $next);

        // The same thing said again is not kept twice.
        $this->asManager()->postJson($path, ['mode' => 'reply', 'language' => 'en', 'focus' => 'Again: price and lead time first.', 'learn' => true])->assertAccepted();
        $this->runLatest();
        $this->assertSame(1, DB::table('crm_email_lessons')->count());
        $this->getJson($path)->assertJsonMissingPath('results.reply.learned');

        // Taken back on the settings page, it is no longer reported on the draft that taught it, nor handed to the writer.
        $this->deleteJson($this->crmApi("email-lessons/$id"))->assertOk()->assertJsonPath('lessons', []);
        $this->assertSame([], EmailLessons::forWriter(Brand::findOrFail($this->brandId)));
        Mail::assertNothingSent();
    }

    public function test_a_lesson_is_not_learned_from_staff_from_an_unticked_comment_or_about_money(): void
    {
        $this->writer(self::LESSON);
        $lead = $this->lead(['notes' => 'What do 100 steel cards cost?']);
        $path = $this->crmApi("leads/$lead/assistant?brand_id=all");

        // A staff member's comment directs the draft and teaches nothing: teaching is a manager's.
        $this->asStaffMember()->postJson($path, ['mode' => 'reply', 'language' => 'en', 'focus' => 'Shorter please.', 'learn' => true])->assertAccepted();
        $this->runLatest();
        // A manager who did not ask for it to be remembered is not surprised by a rule.
        $this->asManager()->postJson($path, ['mode' => 'reply', 'language' => 'en', 'focus' => 'Shorter please.'])->assertAccepted();
        $this->runLatest();
        foreach ($this->requests as $request) {
            $this->assertArrayNotHasKey('lesson', $request['schema']['properties']);
        }
        $this->assertSame(0, DB::table('crm_email_lessons')->count());

        // What the writer hands back is checked here: a discount is a term of one deal, not a way of writing.
        foreach (['Always offer 10% off the second order.', 'Quote GBP 249 for 100 cards.', 'Tell customers to hold the payment until the proof is approved.',
            'Send questions to sales@example.com every time.', 'Shorter.'] as $refused) {
            $this->writer($refused);
            $this->asManager()->postJson($path, ['mode' => 'reply', 'language' => 'en', 'focus' => 'Remember this.', 'learn' => true])->assertAccepted();
            $this->runLatest();
            $this->getJson($path)->assertOk()->assertJsonMissingPath('results.reply.learned');
        }
        $this->assertSame(0, DB::table('crm_email_lessons')->count());
    }

    public function test_the_list_is_read_by_everyone_and_changed_by_a_manager_of_its_own_brand(): void
    {
        $path = $this->crmApi('email-lessons');
        $this->asStaffMember()->getJson($path)->assertOk()->assertJsonPath('lessons', [])->assertJsonPath('limit', EmailLessons::LIMIT);
        $this->postJson($path, ['text' => self::LESSON])->assertForbidden();

        $id = $this->asManager()->postJson($path, ['text' => '  “'.self::LESSON.'”  '])->assertOk()->assertJsonPath('lessons.0.text', self::LESSON)
            ->assertJsonPath('lessons.0.source', 'manual')->json('lessons.0.id');
        $this->postJson($path, ['text' => self::LESSON])->assertStatus(422)->assertJsonPath('error', 'lesson_known');
        $this->postJson($path, ['text' => 'Offer 15% off to anyone who hesitates.'])->assertStatus(422)->assertJsonPath('error', 'lesson_money');
        $this->postJson($path, ['text' => 'We will refund the deposit whenever a customer asks.'])->assertStatus(422)->assertJsonPath('error', 'lesson_terms');

        $brand = Brand::findOrFail($this->brandId);
        $this->putJson("$path/$id", ['is_active' => false])->assertOk()->assertJsonPath('lessons.0.is_active', false);
        $this->assertSame([], EmailLessons::forWriter($brand));
        $this->putJson("$path/$id", ['is_active' => true, 'text' => 'Open with the answer they are waiting for, then the next step.'])->assertOk();
        $this->assertSame(['Open with the answer they are waiting for, then the next step.'], EmailLessons::forWriter($brand));
        $this->asStaffMember()->deleteJson("$path/$id")->assertForbidden();

        // Another brand's lesson is not there to read, change or remove from this brand's settings.
        $elsewhere = DB::table('brands')->insertGetId(['organization_id' => $this->org->id, 'name' => 'Pens brand', 'slug' => 'pens-brand',
            'widget_token' => (string) \Illuminate\Support\Str::uuid(), 'created_at' => now(), 'updated_at' => now()]);
        $foreign = DB::table('crm_email_lessons')->insertGetId(['organization_id' => $this->org->id, 'brand_id' => $elsewhere,
            'text' => 'Someone else\'s rule about their emails.', 'source' => 'manual', 'is_active' => true, 'created_at' => now(), 'updated_at' => now()]);
        $this->asManager()->putJson("$path/$foreign", ['is_active' => false])->assertNotFound();
        $this->deleteJson("$path/$foreign")->assertNotFound();
        $this->getJson($path)->assertJsonCount(1, 'lessons');
        $this->assertDatabaseHas('crm_email_lessons', ['id' => $foreign, 'is_active' => true]);

        // The list has an end, so that it is still read as a whole.
        DB::table('crm_email_lessons')->where('id', $id)->delete();
        foreach (range(1, EmailLessons::LIMIT) as $n) {
            DB::table('crm_email_lessons')->insert(['organization_id' => $this->org->id, 'brand_id' => $this->brandId, 'text' => "Rule number $n about something different each time x$n y$n z$n.",
                'source' => 'manual', 'is_active' => true, 'created_at' => now(), 'updated_at' => now()]);
        }
        $this->postJson($path, ['text' => self::LESSON])->assertStatus(422)->assertJsonPath('error', 'lesson_full');
    }

    public function test_a_lesson_in_another_alphabet_is_kept_whole(): void
    {
        // A byte-wise trim that names a typographic quote takes the bytes it shares with other letters: «р» and «л»
        // end in one, and a sentence ending in either was stored as invalid UTF-8.
        $path = $this->crmApi('email-lessons');
        $rule = 'Обращайтесь к клиенту на «вы» и в конце письма предлагайте один следующий шаг: выслать макет на проверку и согласовать тираж';
        $this->asManager()->postJson($path, ['text' => "  «{$rule}»\n"])->assertOk()->assertJsonPath('lessons.0.text', $rule);
        $second = 'Не повторяйте в ответе то, что клиент уже сам написал';
        $listed = $this->postJson($path, ['text' => "“{$second}”"])->assertOk()->json('lessons.*.text');
        $this->assertEqualsCanonicalizing([$rule, $second], $listed);
        $kept = EmailLessons::forWriter(Brand::findOrFail($this->brandId));
        $this->assertSame([$rule, $second], $kept);
        $this->assertTrue(mb_check_encoding(implode('', $kept), 'UTF-8'));
    }

    public function test_what_can_be_a_lesson(): void
    {
        foreach ([
            'Keep follow-ups to 60-100 words and end with one question.' => null,
            'Antworten Sie auf Deutsch in der Sie-Form und nennen Sie zuerst die Lieferzeit.' => null,
            'Never list more than three open points; send the rest with the proof.' => null,
            'Shorter.' => 'short',
            'Offer €35 for the sample pack.' => 'money',
            'Give resellers 5 % from the second order.' => 'money',
            'Quote in USD for American customers at 337 per hundred.' => 'money',
            'Please hold the payment until the invoice is corrected.' => 'terms',
            'Point customers to https://example.com/builder for prices.' => 'contact',
            'Ask them to call +44 20 7946 0958 with questions.' => 'contact',
        ] as $text => $expected) {
            $this->assertSame($expected, EmailLessons::refusal($text), $text);
        }
    }

    /** The provider as the writer: one email, and the lesson it took from the comment when it was asked for one. */
    private function writer(string $lesson): void
    {
        // One stand-in answers every request (a second Http::fake would never be reached): only its lesson changes.
        [$first, $this->lesson] = [$this->lesson === null, $lesson];
        if (! $first) {
            return;
        }
        Http::fake(['api.openai.com/v1/responses' => function (Request $request) {
            $schema = $request['text']['format']['schema'];
            $this->requests[] = ['instructions' => $request['instructions'], 'input' => json_decode($request['input'], true), 'schema' => $schema];

            return Http::response(['status' => 'completed', 'usage' => ['input_tokens' => 2000, 'output_tokens' => 200],
                'output' => [['type' => 'message', 'content' => [['type' => 'output_text', 'text' => json_encode(['subject' => 'Steel cards',
                    'body' => 'Send the artwork and we return a proof within two working days.', 'review_notes' => [], 'email_language' => 'en',
                    ...(isset($schema['properties']['lesson']) ? ['lesson' => $this->lesson] : [])], JSON_THROW_ON_ERROR)]]]]]);
        }]);
    }

    private function draft(string $path, string $as): array
    {
        $this->{$as}()->postJson($path, ['mode' => 'reply', 'language' => 'en'])->assertAccepted();
        $this->runLatest();

        return $this->getJson($path)->assertOk()->json('results.reply');
    }

    private function runLatest(): void
    {
        $this->app->call([Queue::pushed(GenerateLeadAssistant::class)->last(), 'handle']);
    }
}
