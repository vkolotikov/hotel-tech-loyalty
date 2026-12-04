<?php

namespace Tests\Feature\Engagement;

use App\Models\ChatChannelAccount;
use App\Models\ChatMessage;
use App\Services\Channels\MessengerAiResponder;
use App\Services\Channels\MessengerDispatcher;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\Concerns\SetsUpCrmWorkspace;
use Tests\TestCase;

/**
 * Two Messenger deliveries at the same moment (2026-12-04). Each reads "no such row yet", each inserts, and the
 * unique index refuses the second. On PostgreSQL a refused statement aborts the transaction around it, so the
 * loser's re-read for the winner's row failed with SQLSTATE 25P02 and its message was lost; the webhook logs what
 * it catches, so nothing was ever reported. Staged with four real processes on PostgreSQL 16, six rounds: of 24
 * first messages 6 were kept.
 *
 * Here the other delivery is played on the one connection a test has: the winner's rows are written straight after
 * this delivery's own read found none (a query listener), which is exactly the losing position — the read said
 * "no row", the insert meets one. On PostgreSQL that insert aborts the transaction unless it ran in a savepoint:
 * the fault. SQLite never aborts, so there the cases prove the answers only (four of them fail on the old code
 * there too: the conversation's index was never answered, and a duplicate came back as a message).
 */
class MessengerRacingDeliveriesTest extends TestCase
{
    use DatabaseTransactions, SetsUpCrmWorkspace;

    private const PSID = '7301944820516677';

    private ChatChannelAccount $account;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpCrmWorkspace();
        $this->buildMessengerTables();

        $this->account = new ChatChannelAccount();
        $this->account->forceFill([
            'organization_id'   => $this->org->id,
            'brand_id'          => $this->brandId,
            'channel'           => ChatChannelAccount::CHANNEL_MESSENGER,
            'external_id'       => 'page-' . $this->org->id,
            'display_name'      => 'Harbour Clinic',
            'page_access_token' => 'page-token-for-tests',
            'status'            => ChatChannelAccount::STATUS_ACTIVE,
        ])->save();

        // A webhook carries no organisation: the dispatcher works without one, as it does in production.
        app()->forgetInstance('current_organization_id');
    }

    public function test_a_first_message_is_kept_when_another_delivery_made_the_visitor_and_the_conversation_first(): void
    {
        // Neither delivery finds the sender. The other one commits its visitor, its conversation and its message
        // while this one waits on the visitor's unique index.
        $this->afterItReads('visitors', function () {
            $conversation = $this->winnersConversation($this->winnersVisitor());
            $this->winnersMessage($conversation, 'mid.first');
        });

        $message = $this->deliver('mid.second', 'And one more thing');

        $this->assertNotNull($message, 'the second of two first messages is kept');
        $this->assertSame('And one more thing', $message->content);

        // Every later statement of the delivery ran: nothing was left behind in an aborted transaction.
        $this->assertSame(1, DB::table('visitors')->where('organization_id', $this->org->id)->count());
        $conversation = DB::table('chat_conversations')->where('channel_account_id', $this->account->id)->get();
        $this->assertCount(1, $conversation, 'both messages are in one conversation');
        $this->assertSame((int) $conversation[0]->id, (int) $message->conversation_id);
        $this->assertSame(2, (int) $conversation[0]->messages_count, 'the winner counted its message, the loser its own');
        $this->assertSame(['mid.first', 'mid.second'], DB::table('chat_messages')
            ->where('conversation_id', $conversation[0]->id)->orderBy('id')->pluck('channel_message_id')->all());
        $this->assertNotNull(DB::table('chat_channel_accounts')->where('id', $this->account->id)->value('last_webhook_at'));
    }

    public function test_a_first_message_is_kept_when_only_the_conversation_was_made_first(): void
    {
        // The other delivery commits between this one's two reads: the conversation was read as missing, the visitor
        // is then found, and the conversation's own unique index refuses the insert. Nothing answered that index.
        $visitor = null;
        $this->afterItReads('chat_conversations', function () use (&$visitor) {
            $visitor = $this->winnersVisitor();
            $this->winnersConversation($visitor);
        });

        $message = $this->deliver('mid.second', 'Are you open on Sunday?');

        $this->assertNotNull($message);
        $this->assertSame(1, DB::table('chat_conversations')->where('channel_account_id', $this->account->id)->count());
        $this->assertSame($visitor, (int) DB::table('chat_conversations')->where('id', $message->conversation_id)->value('visitor_id'));
        $this->assertSame(1, (int) DB::table('chat_conversations')->where('id', $message->conversation_id)->value('messages_count'));
    }

    public function test_one_message_delivered_twice_at_once_is_kept_once_and_the_loser_reports_a_duplicate(): void
    {
        $first = $this->deliver('mid.hello', 'Hello');
        $this->assertNotNull($first);

        // Meta sends the next message twice; both deliveries pass the duplicate check before either has saved it.
        $this->afterItReads('chat_messages', fn () => $this->winnersMessage((int) $first->conversation_id, 'mid.again', 'Do you take walk-ins?'));

        // "NULL if the message was a duplicate" (ChannelDispatcher): the delivery that saved it answers it.
        $this->assertNull($this->deliver('mid.again', 'Do you take walk-ins?'));

        $this->assertSame(1, DB::table('chat_messages')->where('channel_message_id', 'mid.again')->count());
        $this->assertSame(2, (int) DB::table('chat_conversations')->where('id', $first->conversation_id)->value('messages_count'),
            'the first message and the winner\'s: the loser adds nothing');
    }

    public function test_the_webhook_lets_the_assistant_answer_a_twice_delivered_message_once(): void
    {
        config(['services.meta.app_secret' => 'app-secret-for-tests']);
        $first = $this->deliver('mid.hello', 'Hello');

        $this->afterItReads('chat_messages', fn () => $this->winnersMessage((int) $first->conversation_id, 'mid.again', 'Do you take walk-ins?'));
        // The winning delivery is another request and calls the assistant itself; this one must not call it again.
        $this->mock(MessengerAiResponder::class)->shouldNotReceive('respond');

        $body = json_encode(['object' => 'page', 'entry' => [[
            'id'        => $this->account->external_id,
            'messaging' => [$this->payload('mid.again', 'Do you take walk-ins?')],
        ]]]);

        $this->call('POST', '/api/v1/widget/webhooks/messenger', [], [], [], [
            'CONTENT_TYPE'             => 'application/json',
            'HTTP_X_HUB_SIGNATURE_256' => 'sha256=' . hash_hmac('sha256', $body, 'app-secret-for-tests'),
        ], $body)->assertOk()->assertExactJson(['status' => 'ok']);

        $this->assertSame(1, DB::table('chat_messages')->where('channel_message_id', 'mid.again')->count());
    }

    public function test_a_unique_violation_that_is_not_the_race_goes_on_as_it_came(): void
    {
        // `chat_conversations.session_id` is unique too. A conversation of another page holding this sender's
        // session id is not "the other delivery's conversation", and is not answered as one.
        $other = new ChatChannelAccount();
        $other->forceFill(['organization_id' => $this->org->id, 'brand_id' => $this->brandId, 'channel' => ChatChannelAccount::CHANNEL_MESSENGER,
            'external_id' => 'another-page', 'page_access_token' => 'page-token-for-tests', 'status' => ChatChannelAccount::STATUS_ACTIVE])->save();
        DB::table('chat_conversations')->insert($this->conversationRow(null) + ['channel_account_id' => $other->id]);

        try {
            $this->deliver('mid.elsewhere', 'Hello');
            $this->fail('the session id is taken: the index refuses the conversation');
        } catch (UniqueConstraintViolationException) {
            $this->assertSame(0, DB::table('chat_messages')->where('channel_message_id', 'mid.elsewhere')->count());
        }
    }

    // ─── The delivery under test ────────────────────────────────────

    private function deliver(string $mid, string $text): ?ChatMessage
    {
        return app(MessengerDispatcher::class)->handleIncoming($this->account, $this->payload($mid, $text));
    }

    private function payload(string $mid, string $text): array
    {
        return [
            'sender'    => ['id' => self::PSID],
            'recipient' => ['id' => $this->account->external_id],
            'timestamp' => now()->getTimestampMs(),
            'message'   => ['mid' => $mid, 'text' => $text],
        ];
    }

    // ─── The other delivery ─────────────────────────────────────────

    /**
     * Runs $winner once, straight after this delivery's next read of $table has come back: the read's answer is
     * already "no row", and the winner's rows are there before the delivery writes anything.
     */
    private function afterItReads(string $table, callable $winner): void
    {
        $done = false;
        DB::listen(function ($query) use (&$done, $table, $winner) {
            if (! $done && str_starts_with($query->sql, 'select') && str_contains($query->sql, '"' . $table . '"')) {
                $done = true;
                $winner();
            }
        });
    }

    private function winnersVisitor(): int
    {
        return (int) DB::table('visitors')->insertGetId([
            'organization_id' => $this->org->id,
            'brand_id'        => $this->brandId,
            'visitor_key'     => 'fb:' . self::PSID,
            'display_name'    => 'Messenger user',
            'created_at'      => now(),
            'updated_at'      => now(),
        ]);
    }

    private function winnersConversation(int $visitor): int
    {
        return (int) DB::table('chat_conversations')->insertGetId($this->conversationRow($visitor) + ['channel_account_id' => $this->account->id]);
    }

    private function conversationRow(?int $visitor): array
    {
        return [
            'organization_id'    => $this->org->id,
            'brand_id'           => $this->brandId,
            'visitor_id'         => $visitor,
            'channel'            => ChatChannelAccount::CHANNEL_MESSENGER,
            'external_thread_id' => self::PSID,
            'session_id'         => 'fb_' . self::PSID,
            'status'             => 'active',
            'ai_enabled'         => true,
            'messages_count'     => 0,
            'last_message_at'    => now(),
            'created_at'         => now(),
            'updated_at'         => now(),
        ];
    }

    private function winnersMessage(int $conversation, string $mid, string $text = 'Hello'): void
    {
        DB::table('chat_messages')->insert([
            'organization_id'    => $this->org->id,
            'conversation_id'    => $conversation,
            'sender_type'        => 'visitor',
            'direction'          => ChatMessage::DIRECTION_INBOUND,
            'content'            => $text,
            'content_type'       => 'text',
            'is_read'            => false,
            'channel_account_id' => $this->account->id,
            'channel_message_id' => $mid,
            'created_at'         => now(),
        ]);
        DB::table('chat_conversations')->where('id', $conversation)->increment('messages_count');
    }

    // ─── SQLite: the columns and the unique indexes the dispatcher meets in production ───

    private function buildMessengerTables(): void
    {
        if (! Schema::hasTable('chat_channel_accounts')) {
            Schema::create('chat_channel_accounts', function (Blueprint $t) {
                $t->bigIncrements('id');
                $t->unsignedBigInteger('organization_id');
                $t->unsignedBigInteger('brand_id')->nullable();
                $t->string('channel', 20);
                $t->string('external_id', 64);
                $t->string('display_name')->nullable();
                $t->text('page_access_token')->nullable();
                $t->string('status', 24)->default('active');
                $t->timestamp('last_webhook_at')->nullable();
                $t->text('last_error')->nullable();
                $t->timestamps();
            });
        }

        foreach ([
            'visitors' => [
                'first_seen_at'    => fn (Blueprint $t) => $t->timestamp('first_seen_at')->nullable(),
                'visit_count'      => fn (Blueprint $t) => $t->integer('visit_count')->default(1),
                'page_views_count' => fn (Blueprint $t) => $t->integer('page_views_count')->default(0),
                'messages_count'   => fn (Blueprint $t) => $t->integer('messages_count')->default(0),
            ],
            'chat_conversations' => [
                'external_thread_id' => fn (Blueprint $t) => $t->string('external_thread_id', 80)->nullable(),
                'channel_account_id' => fn (Blueprint $t) => $t->unsignedBigInteger('channel_account_id')->nullable(),
                'session_id'         => fn (Blueprint $t) => $t->string('session_id', 100)->nullable(),
                'visitor_country'    => fn (Blueprint $t) => $t->string('visitor_country', 100)->nullable(),
            ],
            'chat_messages' => [
                'direction'          => fn (Blueprint $t) => $t->string('direction', 12)->nullable(),
                'channel_account_id' => fn (Blueprint $t) => $t->unsignedBigInteger('channel_account_id')->nullable(),
                'channel_message_id' => fn (Blueprint $t) => $t->string('channel_message_id', 120)->nullable(),
                'attachments_data'   => fn (Blueprint $t) => $t->text('attachments_data')->nullable(),
            ],
        ] as $table => $columns) {
            foreach ($columns as $column => $add) {
                if (! Schema::hasColumn($table, $column)) {
                    Schema::table($table, $add);
                }
            }
        }

        // PostgreSQL has these from the migrations, under these names. Without them SQLite would keep both rows
        // of every race and the cases would prove nothing about who wins.
        if (DB::getDriverName() === 'sqlite') {
            DB::statement('CREATE UNIQUE INDEX IF NOT EXISTS visitors_organization_id_visitor_key_unique ON visitors (organization_id, visitor_key)');
            DB::statement('CREATE UNIQUE INDEX IF NOT EXISTS chat_conversations_channel_account_thread_unique ON chat_conversations (channel_account_id, external_thread_id)');
            DB::statement('CREATE UNIQUE INDEX IF NOT EXISTS chat_conversations_session_id_unique ON chat_conversations (session_id)');
            DB::statement('CREATE UNIQUE INDEX IF NOT EXISTS chat_messages_channel_dedup_unique ON chat_messages (channel_account_id, channel_message_id)
                WHERE channel_message_id IS NOT NULL AND channel_account_id IS NOT NULL');
        }
    }
}
