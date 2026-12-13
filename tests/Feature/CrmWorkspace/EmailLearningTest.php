<?php

namespace Tests\Feature\CrmWorkspace;

use App\Jobs\LearnFromSentMail;
use App\Models\Brand;
use App\Services\Crm\EmailLearning;
use App\Services\Crm\EmailLessons;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\Concerns\SetsUpCrmWorkspace;
use Tests\TestCase;

final class EmailLearningTest extends TestCase
{
    use DatabaseTransactions, SetsUpCrmWorkspace;

    private const RULE = 'Refer to the last unresolved choice in a short question.';
    private const BOX = 'team@studio.example.test';
    private array $headers = [];
    private array $bodies = [];
    private array $provider = [];
    private string $path;
    private array $start;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpCrmWorkspace();
        $this->org->forceFill(['entitled_products' => ['crm_chat']])->save();
        $this->setUpLeadAssistantTables();
        config(['openai.api_key' => 'fake-learning-test', 'crm_mail.token' => str_repeat('test', 10)]);
        $this->connectMailbox($this->brandId, self::BOX);
        $this->path = $this->crmApi('email-learning?brand_id=all');
        $this->start = ['language' => 'en', 'review_brand' => $this->brandId];
        Http::preventStrayRequests();
        Queue::fake();
        Mail::fake();
    }

    private function conversation(string $name): void
    {
        $lead = $this->lead([], $name);
        $guest = DB::table('inquiries')->where('id', $lead)->value('guest_id');
        $address = DB::table('guests')->where('id', $guest)->value('email');
        $rows = [
            [1, 'draft', 'Draft only'],
            [2, 'queued', 'Queued only'],
            [3, 'unconfirmed', 'Delivery unknown'],
            [4, 'sent', 'Too early to know if the buyer will answer this message.'],
            [8, 'received', 'Customer-only text'],
            [9, 'received', "This is an automatic reply.\nWe have received your email."],
            [10, 'sent', "Hello $name,\nAre you ready to choose a finish for your order?\nOn Friday, someone wrote:\nQuoted words"],
            [12, 'sent', "The proof is ready for review at https://private.test/example for GBP 290.\nPassword: hidden-value\nBest regards,\nPrivate signature"],
            [15, 'received', 'Their earlier request.'],
            [16, 'sent', 'We can make a sample first if it helps you decide.'],
            [202, 'sent', 'Old and out of scope even though it has enough words.'],
        ];
        foreach ($rows as [$days, $state, $body]) {
            $id = (string) Str::uuid();
            $sent = $state !== 'received';
            $this->headers[$guest][] = ['id' => $id, 'sent_at' => now()->subDays($days)->toISOString(),
                'subject' => 'Re: Private project', 'delivery_state' => $state,
                'participants' => ['from' => [$sent ? self::BOX : $address], 'to' => [$sent ? $address : self::BOX]]];
            $this->bodies[$id] = $body;
        }
    }

    private function fakeMail(bool $fail = false): void
    {
        Http::fake([
            'contacts.hexa-tech.uk/*' => function (Request $request) {
                if ($request['action'] === 'content') {
                    return Http::response(['body' => $this->bodies[$request['message_id']]]);
                }
                $messages = $this->headers[basename($request->url())] ?? [];

                return Http::response(['connected' => true, 'messages' => $messages, 'total' => count($messages)]);
            },
            'api.openai.com/v1/responses' => function (Request $request) use ($fail) {
                $this->provider[] = $request->data();
                $suggestions = [
                    ['scope' => 'follow_up', 'text' => self::RULE, 'examples' => [1, 4]],
                    ['scope' => 'knowledge', 'text' => 'What file formats can be used for proofs?', 'examples' => [2, 5]],
                    ['scope' => 'all', 'text' => 'Offer EUR 400 on every order.', 'examples' => [1, 4]],
                    ['scope' => 'all', 'text' => 'Always refer to Tess by name.', 'examples' => [1, 4]],
                    ['scope' => 'reply', 'text' => 'Seen with only one contact.', 'examples' => [1, 2, 2]],
                    ['scope' => 'all', 'text' => 'Invented example identifiers.', 'examples' => [1, 4, 101]],
                    ['scope' => 'reply', 'text' => 'Always write to john@example.test.', 'examples' => [1, 4]],
                    ['scope' => 'reply', 'text' => 'Are you ready to choose a finish for your order?', 'examples' => [1, 4]],
                    ['scope' => 'follow_up', 'text' => 'Refer to the last unresolved choice in a short question!', 'examples' => [1, 4]],
                ];

                return Http::response(['status' => $fail ? 'incomplete' : 'completed', 'usage' => ['input_tokens' => 1300, 'output_tokens' => 190],
                    'output' => [['type' => 'message', 'content' => [['type' => 'output_text', 'text' => json_encode(compact('suggestions'))]]]]]);
            },
        ]);
    }

    private function work(): void
    {
        $this->app->call([Queue::pushed(LearnFromSentMail::class)->last(), 'handle']);
    }

    public function test_scan_only_proposes_and_one_manager_approval_applies_only_to_the_chosen_kind(): void
    {
        $this->conversation('Tess');
        $this->conversation('John');
        $this->lead(['brand_id' => null], 'Different brand');
        $this->fakeMail();
        $this->asManager()->postJson($this->path, $this->start)->assertAccepted()->assertJsonPath('run.status', 'queued');
        $this->postJson($this->path, $this->start)->assertAccepted();
        Queue::assertPushed(LearnFromSentMail::class, 1);
        $this->work();
        $this->work();
        $run = $this->getJson($this->path)->assertOk()->assertJsonPath('run.status', 'ready')
            ->assertJsonPath('run.total', ['sent' => 6, 'replied' => 4, 'rate' => 67])
            ->assertJsonPath('run.groups.repeat.sent', 2)->assertJsonPath('run.groups.one_question.replied', 2)
            ->assertJsonPath('run.checked', 2)->assertJsonCount(2, 'run.suggestions')
            ->assertJsonPath('run.suggestions.0.evidence.sent', 2)->json('run');
        $this->assertCount(1, $this->provider);
        $this->assertFalse($this->provider[0]['store']);
        $input = $this->provider[0]['input'];
        $this->assertSame(['language', 'examples'], array_keys(json_decode($input, true)));
        $this->assertSame([1, 1, 1, 2, 2, 2], array_column(json_decode($input, true)['examples'], 'contact_group'));
        $this->assertStringContainsString('choose a finish', $input);
        foreach (['Tess', 'John', 'Private signature', 'Private project', 'Customer-only', 'Too early', 'Queued only', 'Old and out',
            'Quoted words', 'hidden-value', 'private.test', '290', 'Draft only', 'Delivery unknown'] as $private) {
            $this->assertStringNotContainsString($private, $input);
        }
        foreach (Http::recorded() as [$request]) {
            if (str_contains($request->url(), 'contacts.hexa-tech')) {
                $this->assertSame(self::BOX, $request['mailbox']);
                $this->assertSame($this->brandId, $request['brand']);
                if ($request['action'] === 'content') {
                    $this->assertNotContains($this->bodies[$request['message_id']], ['Draft only', 'Queued only', 'Delivery unknown']);
                    $this->assertStringNotContainsString('Old and out', $this->bodies[$request['message_id']]);
                }
            }
        }
        $this->assertDatabaseHas('ai_usage_logs', ['feature' => 'crm_email_learning', 'input_tokens' => 1300, 'brand_id' => $this->brandId]);
        $this->assertStringNotContainsString('choose a finish', DB::table('crm_email_learning')->value('report'));
        $this->assertDatabaseCount('crm_email_lessons', 0);
        $input = ['review_brand' => $this->brandId, 'run' => $run['id'], 'action' => 'approve', 'suggestion' => $run['suggestions'][0]['id']];
        $this->asStaffMember()->putJson($this->path, $input)->assertForbidden();
        $this->asManager()->putJson($this->path, $input + ['text' => 'Always offer a discount of 20%.'])->assertUnprocessable();
        $this->putJson($this->path, array_replace($input, ['run' => (string) Str::uuid()]))->assertStatus(409);
        $this->putJson($this->path, $input)->assertOk()->assertJsonCount(1, 'run.suggestions');
        $this->putJson($this->path, $input)->assertStatus(409);
        $brand = Brand::findOrFail($this->brandId);
        $this->assertSame([], EmailLessons::forWriter($brand, 'reply'));
        $this->assertSame([self::RULE], EmailLessons::forWriter($brand, 'follow_up'));
        $this->assertDatabaseHas('crm_email_lessons', ['text' => self::RULE, 'source' => 'mailbox', 'applies_to' => 'follow_up']);
        $input['suggestion'] = $run['suggestions'][1]['id'];
        $this->putJson($this->path, $input)->assertUnprocessable();
        $input['action'] = 'dismiss';
        $this->putJson($this->path, $input)->assertOk()->assertJsonPath('run.suggestions', []);
        $this->assertDatabaseCount('crm_email_lessons', 1);
        Mail::assertNothingSent();
    }

    public function test_manager_brand_mailbox_and_allowance_are_checked_before_access(): void
    {
        $this->asStaffMember()->getJson($this->path)->assertForbidden();
        $this->postJson($this->path, $this->start)->assertForbidden();
        $this->asManager()->postJson($this->path, ['review_brand' => 999999, 'language' => 'en'])->assertStatus(409);
        $this->connectMailbox($this->brandId, self::BOX, false);
        $this->postJson($this->path, $this->start)->assertStatus(409);
        $this->connectMailbox($this->brandId, self::BOX);
        $this->org->forceFill(['plan_features' => ['ai_monthly_cost_cents' => 1]])->save();
        DB::table('ai_usage_logs')->insert(['organization_id' => $this->org->id, 'model' => 'gpt-5-mini',
            'feature' => 'crm_sales_assistant', 'cost_cents' => 2, 'created_at' => now()]);
        Cache::forget('ai_usage:month:'.$this->org->id.':'.now()->format('Y-m'));
        $this->postJson($this->path, $this->start)->assertForbidden()->assertJsonPath('error', 'ai_budget_used_up');
        Queue::assertNothingPushed();
        Http::assertNothingSent();
    }

    public function test_replaced_mailbox_and_old_jobs_cannot_publish_or_read(): void
    {
        $this->conversation('Tess');
        $old = $this->asManager()->postJson($this->path, $this->start)->assertAccepted()->json('run.id');
        $this->connectMailbox($this->brandId, 'another@example.test');
        $this->work();
        $this->getJson($this->path)->assertOk()->assertJsonPath('run', null);
        $new = $this->postJson($this->path, $this->start)->assertAccepted()->json('run.id');
        EmailLearning::finish($this->org->id, $this->brandId, $old, ['error' => 'ai_failed']);
        $this->getJson($this->path)->assertOk()->assertJsonPath('run.id', $new)->assertJsonPath('run.status', 'queued');
        Http::assertNothingSent();
    }

    public function test_one_contact_gives_counts_without_a_provider_call_and_incomplete_provider_use_is_metered(): void
    {
        $this->conversation('Tess');
        $this->fakeMail(true);
        $this->asManager()->postJson($this->path, $this->start)->assertAccepted();
        $this->work();
        $this->getJson($this->path)->assertOk()->assertJsonPath('run.insufficient', true)->assertJsonPath('run.suggestions', []);
        $this->assertEmpty($this->provider);
        $this->conversation('John');
        $this->postJson($this->path, $this->start)->assertAccepted();
        $this->work();
        $this->getJson($this->path)->assertOk()->assertJsonPath('run.status', 'failed')->assertJsonPath('run.error', 'ai_failed');
        $this->assertDatabaseHas('ai_usage_logs', ['feature' => 'crm_email_learning', 'output_tokens' => 190]);
        $this->assertDatabaseCount('crm_email_lessons', 0);
    }
}
