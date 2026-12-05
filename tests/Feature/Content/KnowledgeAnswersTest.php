<?php

namespace Tests\Feature\Content;

use App\Services\ContentKnowledgeService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\Concerns\SetsUpContentSchema;
use Tests\TestCase;

/**
 * Content reads the brand's knowledge answers through the one rule every reader of answers goes through
 * (KnowledgeItem::usableFor, owner 2026-12-05, docs/crm-knowledge-controls.md). It writes for everybody, so it is
 * handed only the answers kept for every channel, inside their dates on the venue's day; one kept for some markets
 * comes with them in its title. With no control set it reads what it always read.
 *
 * It is Monday 5 October 2026, 06:00 UTC (SetsUpContentSchema).
 */
class KnowledgeAnswersTest extends TestCase
{
    use DatabaseTransactions, SetsUpContentSchema;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpContent();
        // The real knowledge service also reads the chat widget's settings; the content schema has no table for them.
        if (! Schema::hasTable('chat_widget_configs')) {
            Schema::create('chat_widget_configs', function (Blueprint $t) {
                $t->id();
                $t->unsignedBigInteger('organization_id')->nullable();
                $t->unsignedBigInteger('brand_id')->nullable();
                $t->boolean('is_active')->default(true);
                $t->string('company_name')->nullable();
                $t->text('welcome_message')->nullable();
                $t->string('header_title')->nullable();
                $t->text('suggestions')->nullable();
                $t->text('canned_responses')->nullable();
                $t->timestamps();
            });
        }
    }

    public function test_with_no_control_set_content_reads_every_active_answer_by_priority(): void
    {
        $this->answer('Parking', 'Free parking behind the house.', ['priority' => 2]);
        $this->answer('Opening hours', 'Open daily from 9 to 18.', ['priority' => 5]);
        $this->answer('Switched off', 'Not used.', ['is_active' => false, 'priority' => 9]);

        $built = (new ContentKnowledgeService)->buildForBrand($this->org->id, $this->brandId);

        $this->assertSame(['Opening hours', 'Parking'], array_column($built['faq'], 'question'));
        $this->assertSame(['has_faq' => true, 'faq_count' => 2], array_intersect_key($built['sources'], ['has_faq' => 1, 'faq_count' => 1]));
    }

    public function test_content_is_handed_only_answers_for_every_channel_inside_their_dates_and_a_markets_answer_says_whose_it_is(): void
    {
        $this->answer('Opening hours', 'Open daily from 9 to 18.', ['priority' => 5]);
        $this->answer('Parking', 'Free parking behind the house.', ['priority' => 6]);
        $this->answer('London studio', 'The London studio is in Shoreditch.', ['priority' => 7, 'markets' => json_encode(['GB'])]);
        $this->answer('Today only', 'A free coffee with every cut today.', ['priority' => 1, 'valid_from' => '2026-10-05', 'valid_until' => '2026-10-05']);
        // None of these is for a post everybody reads: a draft's own script, the chat's manners, last season, next season.
        $this->answer('Sales script', 'Offer the second seat at half price when asked twice.', ['priority' => 9, 'use_in' => 'email']);
        $this->answer('Chat manners', 'Greet every visitor by name.', ['priority' => 9, 'use_in' => 'chat']);
        $this->answer('Summer school', 'The summer school ran in July.', ['priority' => 9, 'valid_until' => '2026-10-04']);
        $this->answer('Winter school', 'The winter school starts in January.', ['priority' => 9, 'valid_from' => '2026-10-06']);
        $knowledge = new ContentKnowledgeService;

        $built = $knowledge->buildForBrand($this->org->id, $this->brandId);
        $this->assertSame(['London studio (for: GB)', 'Parking', 'Opening hours', 'Today only'], array_column($built['faq'], 'question'));
        $this->assertSame(4, $built['sources']['faq_count']);
        $summary = $knowledge->summarizeForAi($this->org->id, $this->brandId);
        $this->assertStringContainsString('Q: London studio (for: GB)', $summary);
        foreach (['Sales script', 'Chat manners', 'Summer school', 'Winter school'] as $kept) {
            $this->assertStringNotContainsString($kept, $summary);
        }
        // The label is the reader's: the row keeps its title.
        $this->assertSame(1, DB::table('knowledge_items')->where('question', 'London studio')->count());
    }

    private function answer(string $question, string $answer, array $controls = []): void
    {
        DB::table('knowledge_items')->insert($controls + ['organization_id' => $this->org->id, 'brand_id' => $this->brandId,
            'question' => $question, 'answer' => $answer, 'is_active' => true, 'created_at' => now(), 'updated_at' => now()]);
    }
}
