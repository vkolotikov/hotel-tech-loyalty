<?php

namespace Tests\Feature\Chatbot;

use App\Models\ChatChannelAccount;
use App\Models\ChatMessage;
use App\Services\Channels\MessengerDispatcher;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\Concerns\SetsUpCrmWorkspace;
use Tests\TestCase;

/**
 * A Messenger message that reaches the webhook is kept, whatever arrives beside it.
 *
 * Found on 2026-12-03 while reading old Nightwatch issues (#3 and #36, SQLSTATE 25P02, closed as stale): two FIRST
 * messages from one person raced. The conversation's row lock locks nothing while there is no conversation, so both
 * deliveries went on to create the visitor; the unique index refused the loser, PostgreSQL aborted its transaction,
 * and the re-read in the catch then failed with "current transaction is aborted". The webhook controller logs that
 * and answers 200, so Meta never sent the message again: it was lost, and nothing reached Nightwatch.
 *
 * Now one sender's messages are taken one at a time under an advisory lock, the duplicate check is repeated under
 * it, and each insert that can still be refused runs in a savepoint so that what follows the catch can run.
 *
 * The tests that reach a catch do it on one connection: a listener writes the row "the other delivery" made right
 * after the dispatcher looked for it. On PostgreSQL that is exactly the state the loser was in; on SQLite nothing
 * aborts, so those tests prove the fix only there — scripts/test-pg.sh runs this file against the real indexes.
 */
class MessengerIncomingTest extends TestCase
{
    use DatabaseTransactions, SetsUpCrmWorkspace;

    private ChatChannelAccount $page;
    private MessengerDispatcher $dispatcher;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpCrmWorkspace();
        $this->buildMessengerTables();

        $this->page = ChatChannelAccount::create([
            'organization_id' => $this->org->id,
            'brand_id' => $this->brandId,
            'channel' => ChatChannelAccount::CHANNEL_MESSENGER,
            'external_id' => 'page-' . bin2hex(random_bytes(6)),
            'display_name' => 'Harbour Clinic',
            'page_access_token' => 'fixture-page-token',
            'status' => ChatChannelAccount::STATUS_ACTIVE,
        ]);
        $this->dispatcher = app(MessengerDispatcher::class);
    }

    /** SQLite only: the columns and the three unique indexes production has (PostgreSQL has the migrated schema). */
    private function buildMessengerTables(): void
    {
        if (! Schema::hasTable('chat_channel_accounts')) {
            Schema::create('chat_channel_accounts', function (Blueprint $t) {
                $t->bigIncrements('id');
                $t->unsignedBigInteger('organization_id');
                $t->unsignedBigInteger('brand_id')->nullable();
                $t->string('channel', 32);
                $t->string('external_id')->nullable();
                $t->string('display_name')->nullable();
                $t->text('display_avatar_url')->nullable();
                $t->text('page_access_token')->nullable();
                $t->string('status', 32)->default('active');
                $t->timestamp('token_verified_at')->nullable();
                $t->timestamp('last_webhook_at')->nullable();
                $t->text('last_error')->nullable();
                $t->text('meta_config')->nullable();
                $t->unsignedBigInteger('connected_by_user_id')->nullable();
                $t->text('token_scopes')->nullable();
                $t->timestamp('token_expires_at')->nullable();
                $t->timestamp('data_access_expires_at')->nullable();
                $t->timestamps();
            });
        }

        $missing = [
            'visitors' => [
                'first_seen_at' => fn (Blueprint $t) => $t->timestamp('first_seen_at')->nullable(),
                'visit_count' => fn (Blueprint $t) => $t->integer('visit_count')->default(0),
                'page_views_count' => fn (Blueprint $t) => $t->integer('page_views_count')->default(0),
                'messages_count' => fn (Blueprint $t) => $t->integer('messages_count')->default(0),
            ],
            'chat_conversations' => [
                'external_thread_id' => fn (Blueprint $t) => $t->string('external_thread_id')->nullable(),
                'channel_account_id' => fn (Blueprint $t) => $t->unsignedBigInteger('channel_account_id')->nullable(),
                'session_id' => fn (Blueprint $t) => $t->string('session_id')->nullable(),
                'visitor_country' => fn (Blueprint $t) => $t->string('visitor_country')->nullable(),
            ],
            'chat_messages' => [
                'direction' => fn (Blueprint $t) => $t->string('direction', 16)->nullable(),
                'channel_account_id' => fn (Blueprint $t) => $t->unsignedBigInteger('channel_account_id')->nullable(),
                'channel_message_id' => fn (Blueprint $t) => $t->string('channel_message_id')->nullable(),
                'attachments_data' => fn (Blueprint $t) => $t->text('attachments_data')->nullable(),
            ],
        ];
        foreach ($missing as $table => $columns) {
            foreach ($columns as $column => $add) {
                if (! Schema::hasColumn($table, $column)) {
                    Schema::table($table, $add);
                }
            }
        }

        if (DB::getDriverName() === 'sqlite') {
            DB::statement('CREATE UNIQUE INDEX IF NOT EXISTS visitors_organization_id_visitor_key_unique ON visitors (organization_id, visitor_key)');
            DB::statement('CREATE UNIQUE INDEX IF NOT EXISTS chat_conversations_channel_account_thread_unique ON chat_conversations (channel_account_id, external_thread_id)');
            DB::statement('CREATE UNIQUE INDEX IF NOT EXISTS chat_messages_channel_dedup_unique ON chat_messages (channel_account_id, channel_message_id) '
                . 'WHERE channel_message_id IS NOT NULL AND channel_account_id IS NOT NULL');
        }
    }

    /** One element of Meta's `entry[].messaging[]`, as the webhook hands it over. */
    private function delivery(string $psid, string $mid, string $text = 'Do you have a table tonight?'): array
    {
        return [
            'sender' => ['id' => $psid],
            'recipient' => ['id' => $this->page->external_id],
            'timestamp' => 1_793_786_400_000,
            'message' => ['mid' => $mid, 'text' => $text],
        ];
    }

    private function psid(): string
    {
        return (string) random_int(1_000_000_000, 9_999_999_999);
    }

    /** Runs `$write` once, right after the first statement on this connection that `$seen` recognises. */
    private function rightAfter(callable $seen, callable $write): void
    {
        $done = false;
        DB::listen(function ($query) use (&$done, $seen, $write) {
            if (! $done && $seen($query->sql)) {
                $done = true;
                $write();
            }
        });
    }

    public function test_a_first_message_makes_the_visitor_the_conversation_and_the_message(): void
    {
        $psid = $this->psid();

        $message = $this->dispatcher->handleIncoming($this->page, $this->delivery($psid, 'mid.first'));

        $this->assertInstanceOf(ChatMessage::class, $message);
        $this->assertSame('Do you have a table tonight?', $message->content);
        $conversation = DB::table('chat_conversations')->where('channel_account_id', $this->page->id)->where('external_thread_id', $psid)->first();
        $this->assertNotNull($conversation);
        $this->assertSame((int) $conversation->id, (int) $message->conversation_id);
        $this->assertSame(1, (int) $conversation->messages_count);
        $this->assertSame(1, DB::table('visitors')->where('organization_id', $this->org->id)->where('visitor_key', 'fb:' . $psid)->count());
        $this->assertSame((int) DB::table('visitors')->where('visitor_key', 'fb:' . $psid)->value('id'), (int) $conversation->visitor_id);
    }

    public function test_a_second_message_joins_the_same_conversation(): void
    {
        $psid = $this->psid();

        $first = $this->dispatcher->handleIncoming($this->page, $this->delivery($psid, 'mid.one'));
        $second = $this->dispatcher->handleIncoming($this->page, $this->delivery($psid, 'mid.two', 'For four people.'));

        $this->assertSame((int) $first->conversation_id, (int) $second->conversation_id);
        $this->assertSame(1, DB::table('chat_conversations')->where('external_thread_id', $psid)->count());
        $this->assertSame(1, DB::table('visitors')->where('visitor_key', 'fb:' . $psid)->count());
        $this->assertSame(2, (int) DB::table('chat_conversations')->where('external_thread_id', $psid)->value('messages_count'));
    }

    public function test_the_same_message_delivered_twice_is_kept_once(): void
    {
        $psid = $this->psid();

        $this->assertNotNull($this->dispatcher->handleIncoming($this->page, $this->delivery($psid, 'mid.same')));
        $this->assertNull($this->dispatcher->handleIncoming($this->page, $this->delivery($psid, 'mid.same')));

        $this->assertSame(1, DB::table('chat_messages')->where('channel_account_id', $this->page->id)->where('channel_message_id', 'mid.same')->count());
        $this->assertSame(1, (int) DB::table('chat_conversations')->where('external_thread_id', $psid)->value('messages_count'));
    }

    public function test_a_visitor_made_between_the_look_and_the_insert_does_not_lose_the_message(): void
    {
        $psid = $this->psid();
        // What the other delivery did while this one was between its look for the visitor and its own insert.
        $this->rightAfter(
            fn (string $sql) => str_contains($sql, 'from "visitors"') && str_contains($sql, '"visitor_key"'),
            fn () => DB::table('visitors')->insert(['organization_id' => $this->org->id, 'brand_id' => $this->brandId,
                'visitor_key' => 'fb:' . $psid, 'display_name' => 'Messenger user', 'first_seen_at' => now(), 'last_seen_at' => now(),
                'visit_count' => 1, 'page_views_count' => 0, 'messages_count' => 0, 'is_lead' => false,
                'created_at' => now(), 'updated_at' => now()]),
        );

        $message = $this->dispatcher->handleIncoming($this->page, $this->delivery($psid, 'mid.raced'));

        $this->assertInstanceOf(ChatMessage::class, $message, 'The delivery that lost the visitor insert must still keep its message.');
        $this->assertSame(1, DB::table('visitors')->where('visitor_key', 'fb:' . $psid)->count());
        $this->assertSame((int) DB::table('visitors')->where('visitor_key', 'fb:' . $psid)->value('id'),
            (int) DB::table('chat_conversations')->where('id', $message->conversation_id)->value('visitor_id'));
        $this->assertSame(1, DB::table('chat_messages')->where('channel_message_id', 'mid.raced')->count());
    }

    public function test_a_message_written_meanwhile_is_dropped_as_the_duplicate_it_is(): void
    {
        $psid = $this->psid();
        $earlier = $this->dispatcher->handleIncoming($this->page, $this->delivery($psid, 'mid.earlier'));

        // A writer outside the sender's lock stores this mid after both of the dispatcher's looks for it.
        $looks = 0;
        $this->rightAfter(
            function (string $sql) use (&$looks) {
                return str_contains($sql, 'from "chat_messages"') && str_contains($sql, '"channel_message_id"') && ++$looks === 2;
            },
            fn () => DB::table('chat_messages')->insert(['organization_id' => $this->org->id, 'conversation_id' => $earlier->conversation_id,
                'sender_type' => 'visitor', 'direction' => 'inbound', 'content' => 'And a high chair, please.', 'content_type' => 'text',
                'is_read' => false, 'channel_account_id' => $this->page->id, 'channel_message_id' => 'mid.twice', 'created_at' => now()]),
        );

        $answer = $this->dispatcher->handleIncoming($this->page, $this->delivery($psid, 'mid.twice', 'And a high chair, please.'));

        $this->assertNull($answer, 'A duplicate is dropped; answering the first row would have the caller reply to it twice.');
        $this->assertSame(1, DB::table('chat_messages')->where('channel_account_id', $this->page->id)->where('channel_message_id', 'mid.twice')->count());
        // Whatever was refused, the transaction around it is still one the database takes statements in.
        $this->assertSame(1, (int) DB::table('chat_conversations')->where('id', $earlier->conversation_id)->value('messages_count'));
    }

    public function test_one_senders_messages_are_taken_under_that_senders_lock(): void
    {
        if (DB::getDriverName() !== 'pgsql') {
            $this->markTestSkipped('The advisory lock is a PostgreSQL statement; SQLite serialises writers itself.');
        }
        $psid = $this->psid();
        $statements = [];
        DB::listen(function ($query) use (&$statements) {
            $statements[] = [$query->sql, $query->bindings];
        });

        $this->dispatcher->handleIncoming($this->page, $this->delivery($psid, 'mid.locked'));

        $lock = null;
        $firstWrite = null;
        foreach ($statements as $i => [$sql, $bindings]) {
            if ($lock === null && str_contains($sql, 'pg_advisory_xact_lock') && $bindings === [MessengerDispatcher::lockKey($this->page, $psid)]) {
                $lock = $i;
            }
            if ($firstWrite === null && (str_contains($sql, '"chat_conversations"') || str_starts_with($sql, 'insert into "visitors"'))) {
                $firstWrite = $i;
            }
        }
        $this->assertNotNull($lock, 'The lock on this Page and this sender was not taken.');
        $this->assertNotNull($firstWrite);
        $this->assertLessThan($firstWrite, $lock, 'The lock comes before the conversation is looked for or anything is written.');
    }
}
