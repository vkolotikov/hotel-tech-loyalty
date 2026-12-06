<?php

namespace Tests\Feature\CrmWorkspace;

use App\Models\Organization;
use App\Services\Crm\EuroReferenceRates;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Tests\Concerns\SetsUpCrmReports;
use Tests\Concerns\SetsUpCrmWorkspace;
use Tests\TestCase;

/**
 * HexaTech CRM's home screen (owner 2026-12-05, App\Services\Crm\CrmHome): a period's figures by the venue's day with
 * the period before, the asker's own day, what came in since an instant, and the highlights — each by a definition the
 * CRM already has, this organisation's and the chosen brand's only.
 *
 * The clock is Wednesday 4 November 2026, 10:00 UTC — 12:00 in Riga, whose day starts at 22:00 UTC (21:00 before
 * 25 October, while summer time lasted).
 */
class HomeTest extends TestCase
{
    use DatabaseTransactions, SetsUpCrmWorkspace, SetsUpCrmReports;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpCrmWorkspace();
        $this->setUpCrmReports();
        if (! Schema::hasColumn('activities', 'metadata')) {
            Schema::table('activities', fn ($table) => $table->text('metadata')->nullable());
        }
        // The venue reports in euros (production's column has a default of its own).
        $this->org->forceFill(['currency' => 'EUR'])->save();
        config(['cache.shared' => 'array']);
        Http::preventStrayRequests();
        Http::fake([EuroReferenceRates::URL => Http::response('<Envelope><Cube time="2026-11-04"><Cube currency="USD" rate="1.25"/></Cube></Envelope>')]);
    }

    private function home(string $query = ''): array
    {
        return $this->asStaffMember()->getJson($this->crmApi('home' . $query))->assertOk()->json();
    }

    /** A lead that came in at a UTC instant; nothing about it is recent unless a test says so. */
    private function leadAt(string $created, array $attributes = [], string $name = 'Ada Lovelace'): int
    {
        return $this->lead($attributes + ['created_at' => $created, 'updated_at' => $created], $name);
    }

    /** The timeline's "Marked Won" line (InquiryController::recordWin), which dates a win. */
    private function won(int $lead, string $at, array $attributes = []): void
    {
        DB::table('activities')->insert($attributes + [
            'organization_id' => $this->org->id, 'brand_id' => $this->brandId, 'inquiry_id' => $lead,
            'type' => 'status_change', 'subject' => 'Marked Won', 'metadata' => '{"kind":"won"}', 'occurred_at' => $at,
        ]);
    }

    private function task(array $row): int
    {
        return DB::table('tasks')->insertGetId($row + ['organization_id' => $this->org->id, 'title' => 'Task', 'created_at' => now(), 'updated_at' => now()]);
    }

    private function highlight(array $body, string $code): ?array
    {
        return collect($body['highlights'])->firstWhere('code', $code);
    }

    public function test_every_venue_day_of_the_period_is_there_and_the_period_before_is_counted(): void
    {
        $this->leadAt('2026-11-04 09:00:00');                       // today
        $this->leadAt('2026-11-02 22:30:00');                       // 00:30 on the 3rd in Riga
        $this->leadAt('2026-11-02 21:30:00');                       // 23:30 on the 2nd
        $this->leadAt('2026-10-28 22:00:00');                       // midnight: the period's first day
        $this->leadAt('2026-10-28 21:59:59');                       // a second earlier: the period before
        $this->leadAt('2026-10-21 21:30:00');                       // 00:30 on the 22nd in summer time: the first day before
        $this->leadAt('2026-10-21 20:30:00');                       // 23:30 on the 21st: neither

        $body = $this->home('?days=7');

        $this->assertSame([7, '2026-10-29', '2026-11-04'], [$body['days'], $body['from'], $body['to']]);
        $this->assertSame(['from' => '2026-10-22', 'to' => '2026-10-28'], $body['before']);
        $this->assertSame(['2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04'], $body['series']['dates']);
        $this->assertSame([1, 0, 0, 0, 1, 1, 1], $body['series']['leads']);
        $this->assertSame(['now' => 4, 'before' => 2], $body['totals']['leads']);
        foreach (['won', 'lost', 'chats'] as $key) {
            $this->assertSame([0, 0, 0, 0, 0, 0, 0], $body['series'][$key]);
        }
    }

    public function test_a_win_is_dated_by_its_first_won_line_and_a_loss_by_its_last_change(): void
    {
        $first = $this->leadAt('2026-09-01 10:00:00', ['status' => 'Confirmed', 'total_value' => 300, 'currency' => 'EUR']);
        $this->won($first, '2026-11-03 06:00:00');
        $this->won($first, '2026-11-04 08:00:00');                  // marked won again: still one win, on the 3rd
        $night = $this->leadAt('2026-09-01 10:00:00', ['status' => 'Confirmed', 'total_value' => 200.5, 'currency' => 'EUR'], 'Grace Hopper');
        $this->won($night, '2026-11-03 22:10:00');                  // 00:10 on the 4th in Riga
        $earlier = $this->leadAt('2026-09-01 10:00:00', ['status' => 'Confirmed', 'total_value' => 90, 'currency' => 'EUR']);
        $this->won($earlier, '2026-10-27 09:00:00');                // the period before
        $this->leadAt('2026-09-01 10:00:00', ['status' => 'Confirmed', 'total_value' => 1000, 'currency' => 'EUR']); // no won line: in no interval

        $this->leadAt('2026-09-01 10:00:00', ['status' => 'Lost', 'updated_at' => '2026-11-01 12:00:00']);
        $this->leadAt('2026-09-01 10:00:00', ['status' => 'Lost', 'updated_at' => '2026-10-25 12:00:00']);
        $this->leadAt('2026-09-01 10:00:00', ['status' => 'New', 'updated_at' => '2026-11-01 12:00:00']);

        $body = $this->home('?days=7');

        $this->assertSame([0, 0, 0, 0, 0, 1, 1], $body['series']['won']);
        $this->assertSame([0, 0, 0, 1, 0, 0, 0], $body['series']['lost']);
        $this->assertSame(['now' => 2, 'before' => 1], $body['totals']['won']);
        $this->assertSame(['now' => 1, 'before' => 1], $body['totals']['lost']);
        $this->assertSame(['now' => 0, 'before' => 0], $body['totals']['leads'], 'old leads are no new leads');
        $this->assertSame(['500.50', 'EUR', false], [$body['won_value']['now']['amount'], $body['won_value']['now']['currency'], $body['won_value']['now']['converted']]);
        $this->assertSame('90.00', $body['won_value']['before']['amount']);

        $wins = $this->highlight($body, 'wins_week');
        $this->assertSame([2, $night, 'Grace Hopper'], [$wins['count'], $wins['lead']['id'], $wins['lead']['name']]);
    }

    public function test_won_value_is_valued_in_one_currency_and_leaves_out_what_has_none(): void
    {
        $dollars = $this->leadAt('2026-09-01 10:00:00', ['status' => 'Confirmed', 'total_value' => 125, 'currency' => 'USD']);
        $euros = $this->leadAt('2026-09-01 10:00:00', ['status' => 'Confirmed', 'total_value' => 50, 'currency' => 'EUR']);
        $unset = $this->leadAt('2026-09-01 10:00:00', ['status' => 'Confirmed', 'total_value' => 70, 'currency' => 'XXX']);
        foreach ([$dollars, $euros, $unset] as $lead) {
            $this->won($lead, '2026-11-04 08:00:00');
        }

        $value = $this->home('?days=7')['won_value']['now'];

        // 125 USD at 1.25 a euro is 100 EUR; the lead without a currency is counted apart, never added.
        $this->assertSame(['150.00', 'EUR', true, 1], [$value['amount'], $value['currency'], $value['converted'], $value['missing_currency']]);
    }

    public function test_chats_are_conversations_a_visitor_wrote_in(): void
    {
        $this->chat(['status' => 'resolved', 'messages_count' => 4]);
        $this->chat(['status' => 'resolved', 'messages_count' => 3, 'assigned_to' => $this->manager->id, 'lead_captured' => true]);
        $this->chat(['status' => 'active', 'messages_count' => 0]);                              // opened, never written in
        $this->chat(['status' => 'resolved', 'messages_count' => 2, 'created_at' => '2026-10-25 10:00:00']);

        $body = $this->home('?days=7');

        $this->assertSame([0, 0, 0, 0, 0, 0, 2], $body['series']['chats']);
        $this->assertSame(['now' => 2, 'before' => 1], $body['totals']['chats']);
        $this->assertSame(['now' => 1, 'before' => 1], $body['totals']['ai_resolved']);
        $this->assertSame(['now' => 1, 'before' => 0], $body['totals']['leads_from_chat']);
    }

    public function test_my_day_is_the_askers_own_tasks_by_the_venues_day(): void
    {
        $mine = ['assigned_to' => $this->staffMember->id];
        $this->task($mine + ['due_at' => '2026-11-04 07:00:00', 'completed_at' => '2026-11-04 08:00:00']);
        $this->task($mine + ['completed_at' => '2026-11-03 22:30:00']);                          // 00:30 today in Riga
        $this->task($mine + ['completed_at' => '2026-11-03 21:00:00']);                          // 23:00 yesterday
        $this->task($mine + ['due_at' => now()->subDay()]);                                       // overdue
        $this->task($mine + ['due_at' => '2026-11-04 21:30:00']);                                // 23:30 today
        $this->task($mine + ['due_at' => '2026-11-04 22:30:00']);                                // tomorrow
        $this->task($mine);                                                                       // no day set
        $this->task(['assigned_to' => $this->manager->id, 'due_at' => now()]);
        $this->task(['assigned_to' => $this->manager->id, 'completed_at' => now()]);

        $this->assertSame(['done' => 2, 'due' => 2], $this->home()['my_day']);
        $this->assertSame(['done' => 1, 'due' => 1], $this->asManager()->getJson($this->crmApi('home'))->assertOk()->json('my_day'));
    }

    public function test_since_counts_what_came_after_an_instant_held_to_the_last_thirty_days(): void
    {
        $this->leadAt('2026-11-04 08:00:00');
        $this->leadAt('2026-11-04 05:00:00');
        $this->leadAt('2026-10-01 05:00:00');
        $this->chat(['messages_count' => 2]);                                                     // an hour ago
        $this->chat(['messages_count' => 2, 'created_at' => '2026-11-04 06:00:00']);
        $won = $this->leadAt('2026-09-01 10:00:00', ['status' => 'Confirmed']);
        $this->won($won, '2026-11-04 09:30:00');

        $this->assertSame(['at' => '2026-11-04T07:00:00+00:00', 'leads' => 1, 'chats' => 1, 'won' => 1], $this->home('?since=2026-11-04T07:00:00Z')['since']);
        $this->assertSame(['at' => '2026-11-04T07:00:00+00:00', 'leads' => 1, 'chats' => 1, 'won' => 1], $this->home('?since=' . urlencode('2026-11-04T09:00:00.000+02:00'))['since']);
        // The future is now; further back than thirty days is thirty days.
        $this->assertSame(['at' => '2026-11-04T10:00:00+00:00', 'leads' => 0, 'chats' => 0, 'won' => 0], $this->home('?since=2026-11-20T00:00:00Z')['since']);
        $this->assertSame(['at' => '2026-10-05T10:00:00+00:00', 'leads' => 2, 'chats' => 2, 'won' => 1], $this->home('?since=2026-01-01T00:00:00Z')['since']);
    }

    public function test_a_since_that_is_no_instant_is_ignored_and_never_an_error(): void
    {
        $this->assertNull($this->home()['since']);
        foreach (['yesterday', 'x', '2026-11-04', '2026-13-45T99:99:99Z', '0', '2026-11-04T07:00:00', '2026-11-04 07:00:00Z', '2026-11-04T07:00:00Z;drop'] as $garbage) {
            $this->assertNull($this->home('?since=' . urlencode($garbage))['since'], $garbage);
        }
        $this->assertNull($this->home('?since[]=2026-11-04T07:00:00Z')['since']);
        $this->assertNull($this->home('?since[at]=now')['since']);
    }

    public function test_the_period_is_thirty_days_unless_named_and_only_the_three_are_taken(): void
    {
        $this->assertSame([30, 30, '2026-10-06'], [($body = $this->home())['days'], count($body['series']['dates']), $body['from']]);
        $this->assertSame(['from' => '2026-09-06', 'to' => '2026-10-05'], $body['before']);
        $this->assertSame(90, count($this->home('?days=90')['series']['leads']));
        foreach (['5', '31', 'week', '-7', '7.5'] as $days) {
            $this->asStaffMember()->getJson($this->crmApi('home?days=' . $days))->assertStatus(422);
        }
        $this->asStaffMember()->getJson($this->crmApi('home?days[]=7'))->assertStatus(422);
    }

    public function test_an_empty_crm_answers_zeros_and_no_highlight(): void
    {
        $body = $this->home('?days=7');

        $this->assertSame(array_fill(0, 7, 0), $body['series']['leads']);
        foreach (['leads', 'won', 'lost', 'chats', 'ai_resolved', 'leads_from_chat'] as $key) {
            $this->assertSame(['now' => 0, 'before' => 0], $body['totals'][$key]);
        }
        $this->assertSame('0.00', $body['won_value']['now']['amount']);
        $this->assertSame(['done' => 0, 'due' => 0], $body['my_day']);
        $this->assertSame([], $body['highlights']);
        $this->assertSame(['total' => 0, 'rows' => [], 'other' => 0], $body['sources']);
        $this->assertSame(array_fill(0, 7, 0), $body['weekdays']['counts']);
    }

    public function test_another_brands_and_another_organisations_rows_are_not_counted(): void
    {
        $second = DB::table('brands')->insertGetId(['organization_id' => $this->org->id, 'name' => 'Old Town Studio', 'slug' => 'old-town-studio',
            'widget_token' => Str::random(40), 'is_default' => false, 'created_at' => now(), 'updated_at' => now()]);
        $this->leadAt('2026-11-04 09:00:00');
        $this->chat(['messages_count' => 2]);
        $ours = $this->leadAt('2026-09-01 10:00:00', ['status' => 'Confirmed']);
        $this->won($ours, '2026-11-04 08:00:00');
        foreach ([1, 2] as $n) {
            $this->leadAt('2026-11-04 09:00:00', ['brand_id' => $second]);
        }
        $this->chat(['messages_count' => 2, 'brand_id' => $second]);
        $this->leadAt('2026-09-01 10:00:00', ['status' => 'Lost', 'brand_id' => $second, 'updated_at' => '2026-11-04 09:00:00']);

        $prior = app('current_organization_id');
        app()->forgetInstance('current_organization_id');
        $other = Organization::create(['name' => 'Elsewhere', 'slug' => 'else-' . uniqid('', true)]);
        app()->instance('current_organization_id', $prior);
        $theirGuest = DB::table('guests')->insertGetId(['organization_id' => $other->id, 'full_name' => 'Someone Else', 'created_at' => now(), 'updated_at' => now()]);
        $theirs = DB::table('inquiries')->insertGetId(['organization_id' => $other->id, 'guest_id' => $theirGuest, 'status' => 'Confirmed', 'source' => 'website',
            'next_task_completed' => false, 'created_at' => now(), 'updated_at' => now()->subDays(20)]);
        DB::table('activities')->insert(['organization_id' => $other->id, 'inquiry_id' => $theirs, 'type' => 'status_change', 'subject' => 'Marked Won', 'metadata' => '{"kind":"won"}', 'occurred_at' => now()]);
        DB::table('chat_conversations')->insert(['organization_id' => $other->id, 'status' => 'resolved', 'messages_count' => 2, 'created_at' => now(), 'updated_at' => now(), 'last_message_at' => now()]);
        DB::table('tasks')->insert(['organization_id' => $other->id, 'title' => 'Theirs', 'assigned_to' => $this->staffMember->id, 'due_at' => now(), 'created_at' => now(), 'updated_at' => now()]);

        $figures = fn (array $body) => [$body['totals']['leads']['now'], $body['totals']['won']['now'], $body['totals']['lost']['now'], $body['totals']['chats']['now']];

        $this->assertSame([3, 1, 1, 2], $figures($this->home('?days=7&brand_id=all')));
        $this->assertSame([1, 1, 0, 1], $figures($this->home("?days=7&brand_id={$this->brandId}")));
        $this->assertSame([2, 0, 1, 1], $figures($this->home("?days=7&brand_id={$second}")));
        $this->assertSame(0, $this->home('?days=7&brand_id=all')['my_day']['due'], 'a task of another organisation is nobody’s here');
    }

    public function test_the_source_most_leads_came_from_needs_five_leads_and_one_source_ahead(): void
    {
        foreach (['website', 'website', 'website', 'referral', null] as $source) {
            $this->leadAt('2026-11-03 09:00:00', ['source' => $source]);
        }
        $this->assertSame(['code' => 'top_source', 'source' => 'website', 'count' => 3, 'total' => 5, 'share' => 60], $this->highlight($this->home('?days=7'), 'top_source'));

        foreach (['referral', 'referral'] as $source) {
            $this->leadAt('2026-11-03 09:00:00', ['source' => $source]);
        }
        $this->assertNull($this->highlight($this->home('?days=7'), 'top_source'), 'two sources level: neither is named');
    }

    public function test_the_periods_leads_are_counted_by_source_five_named_and_the_rest_as_other(): void
    {
        $sources = ['website', 'website', 'website', 'referral', 'referral', 'phone', 'email', 'chat', 'walk_in', null, '  '];
        foreach ($sources as $source) {
            $this->leadAt('2026-11-03 09:00:00', ['source' => $source]);
        }
        $this->leadAt('2026-10-20 09:00:00', ['source' => 'website']);

        $body = $this->home('?days=7');

        $this->assertSame(11, $body['sources']['total']);
        $this->assertSame([
            ['source' => 'website', 'count' => 3], ['source' => 'referral', 'count' => 2], ['source' => 'chat', 'count' => 1],
            ['source' => 'email', 'count' => 1], ['source' => 'phone', 'count' => 1],
        ], $body['sources']['rows'], 'most first, then by name; the period before is not counted');
        $this->assertSame(3, $body['sources']['other'], 'the sixth source and the two leads that name none');
        $this->assertSame(12, $this->home('?days=30')['sources']['total']);
    }

    public function test_leads_by_weekday_are_counted_over_whole_weeks_ending_today(): void
    {
        // Today is Wednesday 4 November. Monday the 2nd twice, Wednesday 28 October once, Tuesday 6 October once.
        foreach (['2026-11-02', '2026-11-02', '2026-10-28', '2026-10-06'] as $day) {
            $this->leadAt($day . ' 09:00:00');
        }

        $this->assertSame(['weeks' => 1, 'today' => 3, 'counts' => [2, 0, 0, 0, 0, 0, 0]], $this->home('?days=7')['weekdays']);
        $this->assertSame(['weeks' => 4, 'today' => 3, 'counts' => [2, 0, 1, 0, 0, 0, 0]], $this->home('?days=30')['weekdays'], 'four whole weeks start on Thursday 8 October');
        $this->assertSame(['weeks' => 12, 'today' => 3, 'counts' => [2, 1, 1, 0, 0, 0, 0]], $this->home('?days=90')['weekdays']);
    }

    public function test_four_leads_name_no_top_source(): void
    {
        foreach ([1, 2, 3, 4] as $n) {
            $this->leadAt('2026-11-03 09:00:00');
        }
        $this->assertNull($this->highlight($this->home('?days=7'), 'top_source'));
    }

    public function test_the_best_day_stands_alone_with_at_least_three_leads(): void
    {
        foreach ([1, 2, 3] as $n) {
            $this->leadAt('2026-11-02 09:00:00');
        }
        $this->leadAt('2026-11-04 09:00:00');
        $this->assertSame(['code' => 'record_day', 'date' => '2026-11-02', 'count' => 3, 'is_today' => false], $this->highlight($this->home('?days=7'), 'record_day'));

        foreach ([1, 2, 3] as $n) {
            $this->leadAt('2026-11-04 09:30:00');
        }
        $this->assertSame(['code' => 'record_day', 'date' => '2026-11-04', 'count' => 4, 'is_today' => true], $this->highlight($this->home('?days=7'), 'record_day'));

        $this->leadAt('2026-11-02 10:00:00');
        $this->assertNull($this->highlight($this->home('?days=7'), 'record_day'), 'two days level: no record');
    }

    public function test_the_busiest_weekday_is_counted_over_whole_weeks_for_the_longer_periods_only(): void
    {
        // Mondays 2 November and 26 October three leads each; one lead on four other weekdays.
        foreach (['2026-11-02', '2026-11-02', '2026-11-02', '2026-10-26', '2026-10-26', '2026-10-26', '2026-11-03', '2026-10-29', '2026-10-30', '2026-10-31'] as $day) {
            $this->leadAt($day . ' 09:00:00');
        }
        // The 30-day period starts on Tuesday 6 October; whole weeks start on Thursday the 8th, so this one is left out.
        $this->leadAt('2026-10-06 09:00:00');

        $this->assertSame(['code' => 'busiest_weekday', 'weekday' => 1, 'count' => 6, 'total' => 10, 'weeks' => 4], $this->highlight($this->home('?days=30'), 'busiest_weekday'));
        $this->assertNull($this->highlight($this->home('?days=7'), 'busiest_weekday'));
    }

    public function test_today_stands_beside_the_usual_same_weekday_of_the_last_eight_weeks(): void
    {
        // Wednesdays: 28 October twice, 21 October three times; today once.
        foreach (['2026-10-28', '2026-10-28', '2026-10-21', '2026-10-21', '2026-10-21'] as $day) {
            $this->leadAt($day . ' 09:00:00');
        }
        $this->leadAt('2026-11-04 09:00:00');
        $this->leadAt('2026-10-27 09:00:00');                       // a Tuesday

        $this->assertSame(['code' => 'today_vs_usual', 'today' => 1, 'usual' => 0.6, 'weekday' => 3, 'weeks' => 8], $this->highlight($this->home('?days=7'), 'today_vs_usual'));
    }

    public function test_three_leads_in_eight_weeks_are_no_usual_day(): void
    {
        foreach (['2026-10-28', '2026-10-21', '2026-10-14'] as $day) {
            $this->leadAt($day . ' 09:00:00');
        }
        $this->assertNull($this->highlight($this->home('?days=7'), 'today_vs_usual'));
    }

    public function test_open_leads_nobody_changed_for_fourteen_days_are_stale(): void
    {
        $this->leadAt('2026-09-01 10:00:00', ['updated_at' => now()->subDays(15)]);
        $this->leadAt('2026-09-01 10:00:00', ['updated_at' => now()->subDays(40)]);
        $this->leadAt('2026-09-01 10:00:00', ['updated_at' => now()->subDays(13)]);
        $this->leadAt('2026-09-01 10:00:00', ['status' => 'Lost', 'updated_at' => now()->subDays(80)]);
        $this->leadAt('2026-09-01 10:00:00', ['status' => 'Confirmed', 'updated_at' => now()->subDays(80)]);

        $this->assertSame(['code' => 'stale_leads', 'count' => 2, 'days' => 14], $this->highlight($this->home('?days=7'), 'stale_leads'));
    }

    public function test_it_reads_only_and_asks_the_database_a_bounded_number_of_times(): void
    {
        foreach (range(1, 40) as $n) {
            $lead = $this->leadAt('2026-11-0' . (1 + $n % 4) . ' 09:00:00', ['status' => $n % 5 ? 'New' : 'Confirmed', 'total_value' => 10 * $n, 'currency' => 'EUR']);
            if ($n % 5 === 0) {
                $this->won($lead, '2026-11-03 09:00:00');
            }
            $this->chat(['messages_count' => 2]);
        }
        $before = [DB::table('inquiries')->count(), DB::table('activities')->count(), DB::table('chat_conversations')->count(), DB::table('tasks')->count()];
        $this->asStaffMember();
        DB::flushQueryLog();
        DB::enableQueryLog();
        $this->getJson($this->crmApi('home?days=90&since=2026-11-04T07:00:00Z'))->assertOk();
        $queries = array_column(DB::getQueryLog(), 'query');
        DB::disableQueryLog();

        $own = array_filter($queries, fn (string $sql) => (bool) preg_match('/"(inquiries|activities|chat_conversations|tasks|guests)"/', $sql));
        $this->assertLessThanOrEqual(12, count($own), implode("\n", $own));
        foreach ($queries as $sql) {
            $this->assertMatchesRegularExpression('/^\s*(select|savepoint|release)/i', $sql);
        }
        $this->assertSame($before, [DB::table('inquiries')->count(), DB::table('activities')->count(), DB::table('chat_conversations')->count(), DB::table('tasks')->count()]);
    }
}
