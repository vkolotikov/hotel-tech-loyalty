<?php

namespace Tests\Feature\Models;

use App\Models\BenefitDefinition;
use App\Models\BookingRoom;
use App\Models\ChatbotBehaviorConfig;
use App\Models\ChatbotModelConfig;
use App\Models\ChatWidgetConfig;
use App\Models\CorporateAccount;
use App\Models\CustomField;
use App\Models\EmailTemplate;
use App\Models\GuestTag;
use App\Models\Inquiry;
use App\Models\KnowledgeCategory;
use App\Models\KnowledgeItem;
use App\Models\LeadForm;
use App\Models\LoyaltyTier;
use App\Models\PlannerTask;
use App\Models\PopupRule;
use App\Models\Property;
use App\Models\Reservation;
use App\Models\Reward;
use App\Models\ServiceCategory;
use App\Models\ServiceMaster;
use App\Models\SpecialOffer;
use App\Models\User;
use App\Models\Venue;
use App\Models\VenueBooking;
use App\Traits\KeepsRequiredColumns;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * A required column sent empty keeps what it has (App\Traits\KeepsRequiredColumns).
 *
 * Nightwatch, 26 November 2026: a lead's form sent `inquiry_type: null` and the save answered 500 eleven times in two
 * hours. On 3 December the same request still failed on PostgreSQL for a lead's priority, a company's payment terms
 * and a planner task's status: their rules accept null, their columns do not. The same day every rule the scan
 * (`scripts/required-columns-scan.py`) lists was sent a null on PostgreSQL: 135 of them answered 500, in the 22
 * models of CONFIRMED below.
 */
class KeepsRequiredColumnsTest extends TestCase
{
    use DatabaseTransactions;

    /**
     * What the probe of 3 December 2026 confirmed: for each model, the columns whose rule took a null that the table
     * refused. Each has a default in the table and is a field a person may leave empty in a form.
     */
    private const CONFIRMED = [
        ChatWidgetConfig::class => [
            'is_active', 'agent_status', 'widget_template', 'position', 'window_style', 'primary_color',
            'header_text_color', 'user_bubble_text', 'bot_bubble_text', 'chat_bg_color', 'font_family', 'border_radius',
            'header_style', 'show_branding', 'show_suggestions', 'icon_style', 'launcher_shape', 'launcher_icon',
            'launcher_animation', 'launcher_size', 'lead_capture_enabled', 'lead_capture_delay',
            'gdpr_consent_required', 'inbox_sound_enabled', 'rating_prompt_enabled',
        ],
        ChatbotBehaviorConfig::class => ['assistant_name', 'sales_style', 'tone', 'reply_length', 'language', 'is_active'],
        ChatbotModelConfig::class => [
            'provider', 'model_name', 'temperature', 'top_p', 'max_tokens', 'frequency_penalty', 'presence_penalty',
            'reasoning_effort', 'verbosity',
        ],
        BookingRoom::class => ['max_guests', 'bedrooms', 'inventory_count', 'sort_order', 'is_active'],
        ServiceCategory::class => ['sort_order', 'is_active'],
        ServiceMaster::class => ['sort_order', 'is_active'],
        KnowledgeCategory::class => ['priority', 'sort_order', 'is_active'],
        KnowledgeItem::class => ['priority', 'is_active'],
        PopupRule::class => ['is_active', 'url_match_type', 'visitor_type', 'priority'],
        LoyaltyTier::class => ['color_hex', 'icon', 'qualification_window', 'grace_period_days', 'sort_order'],
        BenefitDefinition::class => ['sort_order'],
        Reward::class => ['applies_to'],
        SpecialOffer::class => ['applies_to'],
        Property::class => ['timezone', 'currency'],
        Venue::class => ['is_active'],
        VenueBooking::class => ['catering_required', 'av_required', 'status'],
        Reservation::class => ['num_rooms', 'num_adults', 'num_children', 'meal_plan', 'payment_status', 'status', 'task_completed'],
        GuestTag::class => ['color'],
        CustomField::class => ['required', 'is_active', 'show_in_list'],
        LeadForm::class => ['default_source'],
        EmailTemplate::class => ['category'],
        User::class => ['language'],
    ];

    protected function setUp(): void
    {
        parent::setUp();
        if (!Schema::hasTable('kept_things')) {
            Schema::create('kept_things', function ($t) {
                $t->id();
                $t->string('name');
                $t->string('priority', 20)->default('Medium');
                $t->integer('seats')->default(1);
                $t->boolean('done')->default(false);
                $t->string('note')->nullable();
                $t->timestamps();
            });
        }
    }

    public function test_an_existing_rows_required_column_sent_empty_keeps_its_value_and_the_rest_is_saved(): void
    {
        $thing = KeptThing::create(['name' => 'Desk', 'priority' => 'High', 'seats' => 4, 'done' => true]);

        $thing->update(['priority' => null, 'seats' => null, 'done' => null, 'note' => 'moved']);

        $row = DB::table('kept_things')->where('id', $thing->id)->first();
        $this->assertSame(['High', 4, 'moved'], [$row->priority, (int) $row->seats, $row->note]);
        $this->assertTrue((bool) $row->done);
    }

    public function test_a_new_row_sent_with_empty_required_columns_gets_the_tables_defaults(): void
    {
        $thing = KeptThing::create(['name' => 'Bench', 'priority' => null, 'seats' => null, 'done' => null]);

        $row = DB::table('kept_things')->where('id', $thing->id)->first();
        $this->assertSame(['Medium', 1], [$row->priority, (int) $row->seats]);
        $this->assertFalse((bool) $row->done);
    }

    public function test_an_optional_column_can_still_be_emptied_and_an_unlisted_required_one_still_fails_loudly(): void
    {
        $thing = KeptThing::create(['name' => 'Shelf', 'note' => 'old']);
        $thing->update(['note' => null]);
        $this->assertNull(DB::table('kept_things')->where('id', $thing->id)->value('note'));

        // `name` is required and NOT in the list: a null there is a mistake that must not pass quietly.
        $this->expectException(\Illuminate\Database\QueryException::class);
        $thing->update(['name' => null]);
    }

    public function test_the_three_forms_that_failed_name_the_columns_that_failed(): void
    {
        foreach ([
            Inquiry::class => ['status', 'priority', 'num_rooms', 'num_adults', 'num_children', 'catering_required', 'av_required', 'next_task_completed'],
            CorporateAccount::class => ['payment_terms', 'status'],
            PlannerTask::class => ['status', 'priority', 'completed'],
        ] as $model => $columns) {
            $this->assertContains(KeepsRequiredColumns::class, class_uses_recursive($model), $model);
            $this->assertSame([], array_values(array_diff($columns, $model::REQUIRED)), $model);
        }
    }

    public function test_every_form_the_probe_confirmed_names_the_columns_that_failed(): void
    {
        foreach (self::CONFIRMED as $model => $columns) {
            $this->assertContains(KeepsRequiredColumns::class, class_uses_recursive($model), $model);
            $this->assertSame([], array_values(array_diff($columns, $model::REQUIRED)), $model);
        }
    }

    /**
     * Identifiers, ownership, tokens, passwords and prices are in no model's list: a null there must stay a loud
     * error (or be refused by the form's rule), never be read as "keep what it has".
     */
    public function test_no_list_names_a_column_whose_null_must_stay_loud(): void
    {
        $models = $this->modelsThatKeep();
        $this->assertGreaterThanOrEqual(25, count($models));

        foreach ($models as $model) {
            foreach ($model::REQUIRED as $column) {
                $this->assertDoesNotMatchRegularExpression(
                    '/^(id|name|title|email|password|code|slug)$|_id$|(^|_)token$|secret|_key$|price|amount|total|balance|points/',
                    $column,
                    "$model::REQUIRED names `$column`"
                );
            }
        }
        // The ones a rule refuses instead (422), each found failing with a 500 on 3 December.
        $this->assertNotContains('base_price', BookingRoom::REQUIRED);
        $this->assertSame([], array_values(array_intersect(['property_id', 'guest_id', 'check_in', 'check_out'], Reservation::REQUIRED)));
        $this->assertSame([], array_values(array_intersect(['trigger_type', 'message'], PopupRule::REQUIRED)));
        $this->assertSame([], array_values(array_intersect(['question', 'answer'], KnowledgeItem::REQUIRED)));
        $this->assertSame(['language'], User::REQUIRED);
    }

    public function test_on_the_real_tables_emptying_those_columns_saves(): void
    {
        if (DB::connection()->getDriverName() !== 'pgsql') {
            $this->markTestSkipped('Production\'s NOT NULL columns exist only in the migrated PostgreSQL database (scripts/test-pg.sh).');
        }
        $org = DB::table('organizations')->insertGetId(['name' => 'Kept Org', 'slug' => 'kept-org-' . uniqid(), 'created_at' => now(), 'updated_at' => now()]);
        app()->instance('current_organization_id', $org);
        try {
            $company = CorporateAccount::create(['organization_id' => $org, 'company_name' => 'Kept Company', 'payment_terms' => 'Net 14']);
            $company->update(['payment_terms' => null, 'status' => null]);
            $this->assertSame(['Net 14', 'Active'], [$company->fresh()->payment_terms, $company->fresh()->status]);

            $task = PlannerTask::create(['organization_id' => $org, 'title' => 'Kept task', 'task_date' => '2026-12-04', 'priority' => 'High']);
            $task->update(['status' => null, 'priority' => null, 'completed' => null]);
            $this->assertSame(['Pending', 'High'], [$task->fresh()->status, $task->fresh()->priority]);
            $this->assertFalse((bool) $task->fresh()->completed);
        } finally {
            app()->forgetInstance('current_organization_id');
        }
    }

    /** The trait's own rule, held against the migrated schema: a listed column is required AND has a default. */
    public function test_on_the_real_tables_every_listed_column_is_required_and_has_a_default(): void
    {
        if (DB::connection()->getDriverName() !== 'pgsql') {
            $this->markTestSkipped('Production\'s NOT NULL columns exist only in the migrated PostgreSQL database (scripts/test-pg.sh).');
        }
        foreach ($this->modelsThatKeep() as $model) {
            $table = (new $model)->getTable();
            $columns = DB::table('information_schema.columns')
                ->where('table_schema', 'public')->where('table_name', $table)
                ->get(['column_name', 'is_nullable', 'column_default'])->keyBy('column_name');
            foreach ($model::REQUIRED as $column) {
                $this->assertTrue($columns->has($column), "$table.$column does not exist");
                $this->assertSame('NO', $columns[$column]->is_nullable, "$table.$column takes a null: it needs no place in $model::REQUIRED");
                $this->assertNotNull($columns[$column]->column_default, "$table.$column has no default: a new row sent it empty would still fail");
            }
        }
    }

    /**
     * Every form the probe confirmed, on its real table: a new row sent with the listed columns empty gets the
     * table's defaults; given values of its own and then sent them empty again, it keeps every one.
     */
    public function test_on_the_real_tables_every_confirmed_form_saves_with_its_columns_emptied(): void
    {
        if (DB::connection()->getDriverName() !== 'pgsql') {
            $this->markTestSkipped('Production\'s NOT NULL columns exist only in the migrated PostgreSQL database (scripts/test-pg.sh).');
        }
        $n = uniqid();
        $org = DB::table('organizations')->insertGetId(['name' => 'Kept Org', 'slug' => 'kept-org-' . $n, 'created_at' => now(), 'updated_at' => now()]);
        $guest = DB::table('guests')->insertGetId(['organization_id' => $org, 'full_name' => 'Kept Guest', 'created_at' => now(), 'updated_at' => now()]);
        app()->instance('current_organization_id', $org);
        try {
            $this->assertKeeps(ChatWidgetConfig::class, ['widget_key' => (string) Str::uuid(), 'api_key' => 'kept-' . $n], [
                'is_active' => false, 'agent_status' => 'away', 'widget_template' => 'onyx_gold', 'position' => 'bottom-left',
                'window_style' => 'popup', 'primary_color' => '#112233', 'header_text_color' => '#000001',
                'user_bubble_text' => '#000002', 'bot_bubble_text' => '#000003', 'chat_bg_color' => '#000004',
                'font_family' => 'Roboto', 'border_radius' => 8, 'header_style' => 'gradient', 'show_branding' => false,
                'show_suggestions' => false, 'icon_style' => 'modern', 'launcher_shape' => 'pill', 'launcher_icon' => 'support',
                'launcher_animation' => 'pulse', 'launcher_size' => 64, 'lead_capture_enabled' => false,
                'lead_capture_delay' => 30, 'gdpr_consent_required' => true, 'inbox_sound_enabled' => false,
                'rating_prompt_enabled' => false,
            ]);
            $this->assertKeeps(ChatbotBehaviorConfig::class, [], [
                'assistant_name' => 'Kept Assistant', 'sales_style' => 'direct', 'tone' => 'friendly', 'reply_length' => 'short',
                'language' => 'de', 'is_active' => false,
            ]);
            $this->assertKeeps(ChatbotModelConfig::class, [], [
                'provider' => 'anthropic', 'model_name' => 'kept-model', 'temperature' => 0.2, 'top_p' => 0.5, 'max_tokens' => 900,
                'frequency_penalty' => 0.3, 'presence_penalty' => 0.4, 'reasoning_effort' => 'high', 'verbosity' => 'low',
            ]);
            $this->assertKeeps(BookingRoom::class, ['name' => 'Kept Room', 'slug' => 'kept-room'], [
                'max_guests' => 5, 'bedrooms' => 3, 'inventory_count' => 4, 'sort_order' => 7, 'is_active' => false,
            ]);
            $this->assertKeeps(ServiceCategory::class, ['name' => 'Kept Category', 'slug' => 'kept-category'], ['sort_order' => 7, 'is_active' => false]);
            $this->assertKeeps(ServiceMaster::class, ['name' => 'Kept Master'], ['sort_order' => 7, 'is_active' => false]);
            $this->assertKeeps(KnowledgeCategory::class, ['name' => 'Kept Topic'], ['priority' => 5, 'sort_order' => 7, 'is_active' => false]);
            $this->assertKeeps(KnowledgeItem::class, ['question' => 'Kept?', 'answer' => 'Kept.'], ['priority' => 5, 'is_active' => false]);
            $this->assertKeeps(PopupRule::class, ['name' => 'Kept Rule', 'trigger_type' => 'page_load', 'message' => 'Hello'], [
                'is_active' => false, 'url_match_type' => 'exact', 'visitor_type' => 'new', 'priority' => 5,
            ]);
            $this->assertKeeps(LoyaltyTier::class, ['name' => 'Kept Tier ' . $n], [
                'color_hex' => '#112233', 'icon' => 'crown', 'qualification_window' => 'calendar_year', 'grace_period_days' => 30,
                'sort_order' => 7,
            ]);
            $this->assertKeeps(BenefitDefinition::class, ['name' => 'Kept Benefit', 'code' => 'kept_' . $n], ['sort_order' => 7]);
            $this->assertKeeps(Reward::class, ['name' => 'Kept Reward', 'points_cost' => 100], ['applies_to' => 'services']);
            $this->assertKeeps(SpecialOffer::class, [
                'title' => 'Kept Offer', 'description' => 'Kept.', 'type' => 'discount', 'start_date' => '2026-12-04', 'end_date' => '2026-12-31',
            ], ['applies_to' => 'stays']);
            $property = $this->assertKeeps(Property::class, ['name' => 'Kept Property', 'code' => 'K' . substr($n, -6)], [
                'timezone' => 'Europe/Riga', 'currency' => 'EUR',
            ]);
            $venue = $this->assertKeeps(Venue::class, ['property_id' => $property->id, 'name' => 'Kept Hall', 'venue_type' => 'Ballroom'], ['is_active' => false]);
            $this->assertKeeps(VenueBooking::class, [
                'venue_id' => $venue->id, 'booking_date' => '2026-12-04', 'start_time' => '10:00', 'end_time' => '12:00',
            ], ['catering_required' => true, 'av_required' => true, 'status' => 'Tentative']);
            $this->assertKeeps(Reservation::class, [
                'guest_id' => $guest, 'property_id' => $property->id, 'check_in' => '2026-12-04', 'check_out' => '2026-12-06',
            ], [
                'num_rooms' => 2, 'num_adults' => 3, 'num_children' => 1, 'meal_plan' => 'Half Board', 'payment_status' => 'Paid',
                'status' => 'Checked In', 'task_completed' => true,
            ]);
            $this->assertKeeps(GuestTag::class, ['name' => 'Kept Tag ' . $n], ['color' => '#112233']);
            $this->assertKeeps(CustomField::class, ['entity' => 'inquiry', 'key' => 'kept_' . $n, 'label' => 'Kept', 'type' => 'text'], [
                'required' => true, 'is_active' => false, 'show_in_list' => true,
            ]);
            $this->assertKeeps(LeadForm::class, ['name' => 'Kept Form', 'embed_key' => 'kept-' . $n], ['default_source' => 'kept_source']);
            $this->assertKeeps(EmailTemplate::class, ['name' => 'Kept Template', 'subject' => 'Kept', 'html_body' => '<p>Kept</p>'], ['category' => 'welcome']);
            $this->assertKeeps(User::class, ['name' => 'Kept Member', 'email' => "kept-$n@example.test", 'password' => 'kept-password'], ['language' => 'de']);
        } finally {
            app()->forgetInstance('current_organization_id');
        }
    }

    /**
     * One row of `$model`'s real table through the three saves a form can make: new with every listed column empty
     * (the table's defaults), given `$changed` (a value of its own for each), and sent every one of them empty again.
     */
    private function assertKeeps(string $model, array $base, array $changed): Model
    {
        $required = $model::REQUIRED;
        $this->assertSame([], array_values(array_diff($required, array_keys($changed))), "$model: the test gives every listed column a value");
        $table = (new $model)->getTable();
        $read = fn (Model $row): array => array_intersect_key(
            (array) DB::table($table)->where('id', $row->getKey())->first(),
            array_flip($required)
        );
        $empty = array_fill_keys($required, null);

        $row = (new $model)->forceFill($base + $empty);
        $row->save();
        $defaults = $read($row);
        $this->assertCount(count($required), $defaults, "$model: every listed column is the table's");
        $this->assertNotContains(null, $defaults, "$model: a new row sent the columns empty gets the table's defaults");

        $row->forceFill($changed)->save();
        $own = $read($row);
        foreach ($required as $column) {
            $this->assertNotEquals($defaults[$column], $own[$column], "$model.$column: the test's value is the table's default, which proves nothing");
        }

        $row->forceFill($empty)->save();
        $this->assertSame($own, $read($row), "$model: every column sent empty keeps its value");

        return $row;
    }

    /** Every model of app/Models that uses the trait. */
    private function modelsThatKeep(): array
    {
        $models = [];
        foreach (glob(app_path('Models/*.php')) as $file) {
            $model = 'App\\Models\\' . basename($file, '.php');
            if (class_exists($model) && in_array(KeepsRequiredColumns::class, class_uses_recursive($model), true)) {
                $models[] = $model;
            }
        }

        return $models;
    }
}

class KeptThing extends Model
{
    use KeepsRequiredColumns;

    public const REQUIRED = ['priority', 'seats', 'done'];

    protected $table = 'kept_things';
    protected $guarded = [];
}
