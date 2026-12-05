<?php

namespace Tests\Feature\Admin;

use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * A form that empties a field the table requires is answered, never failed with a 500.
 *
 * 3 December 2026: every rule `scripts/required-columns-scan.py` lists was sent a null on PostgreSQL, through the API.
 * 135 answered 500 (SQLSTATE 23502). Each is replayed here on the migrated schema: a field with a default in its
 * table keeps what it has (App\Traits\KeepsRequiredColumns, the model's REQUIRED) and the rest of the form is saved;
 * a name, a text, a price, a property or a date that cannot be empty is refused with a sentence (422).
 *
 * EmptyRequiredFieldsTest beside this one is release 6's: the extras and the voice agent, fixed in their controllers.
 */
class EmptiedFormFieldsTest extends TestCase
{
    use DatabaseTransactions;

    private int $org;
    private User $operator;

    protected function setUp(): void
    {
        parent::setUp();
        if (DB::connection()->getDriverName() !== 'pgsql') {
            $this->markTestSkipped('Production\'s NOT NULL columns exist only in the migrated PostgreSQL database (scripts/test-pg.sh).');
        }
        $n = uniqid();
        $this->org = DB::table('organizations')->insertGetId([
            'name' => 'Empty Fields Org', 'slug' => 'empty-fields-' . $n, 'subscription_status' => 'ACTIVE',
            'widget_token' => Str::random(40), 'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('brands')->insert([
            'organization_id' => $this->org, 'name' => 'Empty Fields Brand', 'slug' => 'empty-fields-' . $n,
            'widget_token' => Str::random(40), 'is_default' => true, 'created_at' => now(), 'updated_at' => now(),
        ]);
        // A platform operator, as in the probe: every area's own access rule is another test's subject.
        $email = "operator-$n@example.test";
        Config::set('services.saas.platform_admin_emails', $email);
        $id = DB::table('users')->insertGetId([
            'name' => 'Operator', 'email' => $email, 'password' => bcrypt(Str::random(20)), 'user_type' => 'staff',
            'organization_id' => $this->org, 'email_verified_at' => now(), 'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('staff')->insert([
            'user_id' => $id, 'organization_id' => $this->org, 'role' => 'super_admin', 'is_active' => true,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        $this->operator = User::findOrFail($id);
        $this->actingAs($this->operator, 'sanctum');
    }

    public function test_the_chat_widgets_look_keeps_every_setting_sent_empty(): void
    {
        $own = [
            'is_active' => false, 'agent_status' => 'away', 'widget_template' => 'onyx_gold', 'position' => 'bottom-left',
            'window_style' => 'popup', 'primary_color' => '#112233', 'header_text_color' => '#000001',
            'user_bubble_text' => '#000002', 'bot_bubble_text' => '#000003', 'chat_bg_color' => '#000004',
            'font_family' => 'Roboto', 'border_radius' => 8, 'header_style' => 'gradient', 'show_branding' => false,
            'show_suggestions' => false, 'icon_style' => 'modern', 'launcher_shape' => 'pill', 'launcher_icon' => 'support',
            'launcher_animation' => 'pulse', 'launcher_size' => 64, 'lead_capture_enabled' => false,
            'lead_capture_delay' => 30, 'gdpr_consent_required' => true, 'inbox_sound_enabled' => false,
            'rating_prompt_enabled' => false,
        ];
        $this->putJson($this->api('widget-config'), ['company_name' => 'Kept'] + $own)->assertOk();
        $before = $this->row('chat_widget_configs', array_keys($own));

        foreach (array_keys($own) as $field) {
            $this->putJson($this->api('widget-config'), [$field => null])->assertOk();
        }
        // The whole form emptied at once, with a real change beside it: the change is saved.
        $this->putJson($this->api('widget-config'), array_fill_keys(array_keys($own), null) + ['header_title' => 'Saved'])->assertOk();

        $this->assertSame($before, $this->row('chat_widget_configs', array_keys($own)));
        $this->assertSame('Saved', DB::table('chat_widget_configs')->where('organization_id', $this->org)->value('header_title'));
    }

    public function test_the_assistants_behaviour_and_model_keep_every_setting_sent_empty(): void
    {
        $behaviour = ['assistant_name' => 'Kept Bot', 'sales_style' => 'consultative', 'tone' => 'friendly', 'reply_length' => 'concise', 'language' => 'de', 'is_active' => false];
        $this->putJson($this->api('chatbot-config/behavior'), $behaviour)->assertOk();
        $before = $this->row('chatbot_behavior_configs', array_keys($behaviour));
        foreach (array_keys($behaviour) as $field) {
            $this->putJson($this->api('chatbot-config/behavior'), [$field => null])->assertOk();
        }
        $this->assertSame($before, $this->row('chatbot_behavior_configs', array_keys($behaviour)));
        $this->assertSame('Kept Bot', $before['assistant_name']);

        $model = ['temperature' => 0.3, 'top_p' => 0.5, 'max_tokens' => 777, 'frequency_penalty' => 0.2, 'presence_penalty' => 0.1];
        $this->putJson($this->api('chatbot-config/model'), $model)->assertOk();
        $fields = ['provider', 'model_name', 'temperature', 'top_p', 'max_tokens', 'frequency_penalty', 'presence_penalty', 'reasoning_effort', 'verbosity'];
        $before = $this->row('chatbot_model_configs', $fields);
        foreach ($fields as $field) {
            $this->putJson($this->api('chatbot-config/model'), [$field => null])->assertOk();
        }
        $this->assertSame($before, $this->row('chatbot_model_configs', $fields));
        $this->assertSame(777, (int) $before['max_tokens']);
    }

    public function test_a_room_keeps_its_numbers_and_an_empty_name_or_price_is_refused_with_a_sentence(): void
    {
        $numbers = ['max_guests', 'bedrooms', 'inventory_count', 'sort_order', 'is_active'];
        // New, with every one of them empty: the table's defaults.
        $id = $this->postJson($this->api('booking-rooms'), ['name' => 'Kept Room'] + array_fill_keys($numbers, null))->assertSuccessful()->json('id');
        $this->assertNotContains(null, $this->row('booking_rooms', $numbers, $id));

        $this->putJson($this->api("booking-rooms/$id"), ['max_guests' => 5, 'bedrooms' => 3, 'inventory_count' => 4, 'sort_order' => 7, 'is_active' => false, 'base_price' => 120])->assertOk();
        $before = $this->row('booking_rooms', [...$numbers, 'name', 'base_price'], $id);
        foreach ($numbers as $field) {
            $this->putJson($this->api("booking-rooms/$id"), [$field => null])->assertOk();
        }
        // A price is money and a room has a name: an empty one is said, never saved as nothing nor as "free".
        $this->refused($this->putJson($this->api("booking-rooms/$id"), ['name' => null]), 'name');
        $this->refused($this->putJson($this->api("booking-rooms/$id"), ['base_price' => null]), 'base_price');
        $this->refused($this->postJson($this->api('booking-rooms'), ['name' => 'No Price', 'base_price' => null]), 'base_price');
        $this->assertSame($before, $this->row('booking_rooms', [...$numbers, 'name', 'base_price'], $id));
        $this->assertSame(0, DB::table('booking_rooms')->where('organization_id', $this->org)->where('name', 'No Price')->count());
    }

    public function test_service_categories_and_staff_keep_their_order_and_refuse_an_empty_name(): void
    {
        foreach (['service-categories' => 'service_categories', 'service-masters' => 'service_masters'] as $path => $table) {
            $id = $this->postJson($this->api($path), ['name' => 'Kept ' . $table, 'sort_order' => null, 'is_active' => null])->assertSuccessful()->json('id');
            $this->assertNotContains(null, $this->row($table, ['sort_order', 'is_active'], $id), $table);

            $this->putJson($this->api("$path/$id"), ['sort_order' => 7, 'is_active' => false])->assertOk();
            $this->putJson($this->api("$path/$id"), ['sort_order' => null])->assertOk();
            $this->putJson($this->api("$path/$id"), ['is_active' => null])->assertOk();
            $this->refused($this->putJson($this->api("$path/$id"), ['name' => null]), 'name');

            $row = DB::table($table)->where('id', $id)->first();
            $this->assertSame(['Kept ' . $table, 7, false], [$row->name, (int) $row->sort_order, (bool) $row->is_active], $table);
        }
    }

    public function test_the_knowledge_base_keeps_its_order_and_refuses_an_empty_name_question_or_answer(): void
    {
        $category = $this->postJson($this->api('knowledge/categories'), ['name' => 'Kept Topic', 'priority' => null, 'sort_order' => null, 'is_active' => null])->assertSuccessful()->json('id');
        $this->assertNotContains(null, $this->row('knowledge_categories', ['priority', 'sort_order', 'is_active'], $category));
        $this->putJson($this->api("knowledge/categories/$category"), ['priority' => 5, 'sort_order' => 7, 'is_active' => false])->assertOk();
        foreach (['priority', 'sort_order', 'is_active'] as $field) {
            $this->putJson($this->api("knowledge/categories/$category"), [$field => null])->assertOk();
        }
        $this->refused($this->putJson($this->api("knowledge/categories/$category"), ['name' => null]), 'name');
        $row = DB::table('knowledge_categories')->where('id', $category)->first();
        $this->assertSame(['Kept Topic', 5, 7, false], [$row->name, (int) $row->priority, (int) $row->sort_order, (bool) $row->is_active]);

        $item = $this->postJson($this->api('knowledge/items'), ['question' => 'Kept?', 'answer' => 'Kept.', 'priority' => null, 'is_active' => null])->assertSuccessful()->json('id');
        $this->assertNotContains(null, $this->row('knowledge_items', ['priority', 'is_active'], $item));
        $this->putJson($this->api("knowledge/items/$item"), ['priority' => 5, 'is_active' => false])->assertOk();
        $this->putJson($this->api("knowledge/items/$item"), ['priority' => null])->assertOk();
        $this->putJson($this->api("knowledge/items/$item"), ['is_active' => null])->assertOk();
        $this->refused($this->putJson($this->api("knowledge/items/$item"), ['question' => null]), 'question');
        $this->refused($this->putJson($this->api("knowledge/items/$item"), ['answer' => null]), 'answer');
        $row = DB::table('knowledge_items')->where('id', $item)->first();
        $this->assertSame(['Kept?', 'Kept.', 5, false], [$row->question, $row->answer, (int) $row->priority, (bool) $row->is_active]);
    }

    public function test_a_popup_rule_keeps_its_targeting_and_refuses_an_empty_name_trigger_or_message(): void
    {
        $kept = ['is_active', 'url_match_type', 'visitor_type', 'priority'];
        $id = $this->postJson($this->api('popup-rules'), ['name' => 'Kept Rule', 'trigger_type' => 'page_load', 'message' => 'Hello'] + array_fill_keys($kept, null))->assertSuccessful()->json('id');
        $this->assertNotContains(null, $this->row('popup_rules', $kept, $id));

        $this->putJson($this->api("popup-rules/$id"), ['is_active' => false, 'url_match_type' => 'exact', 'visitor_type' => 'new', 'priority' => 5])->assertOk();
        $before = $this->row('popup_rules', [...$kept, 'name', 'trigger_type', 'message'], $id);
        foreach ($kept as $field) {
            $this->putJson($this->api("popup-rules/$id"), [$field => null])->assertOk();
        }
        foreach (['name', 'trigger_type', 'message'] as $field) {
            $this->refused($this->putJson($this->api("popup-rules/$id"), [$field => null]), $field);
        }
        $this->assertSame($before, $this->row('popup_rules', [...$kept, 'name', 'trigger_type', 'message'], $id));
        $this->assertSame('exact', $before['url_match_type']);
    }

    public function test_a_tier_a_benefit_a_reward_and_an_offer_keep_what_was_sent_empty(): void
    {
        $look = ['color_hex', 'icon', 'qualification_window', 'grace_period_days'];
        $tier = $this->postJson($this->api('tiers'), ['name' => 'Kept Tier', 'min_points' => 0, 'earn_rate' => 1] + array_fill_keys($look, null))->assertSuccessful()->json('tier.id');
        $this->assertNotContains(null, $this->row('loyalty_tiers', $look, $tier));
        $this->putJson($this->api("tiers/$tier"), ['color_hex' => '#112233', 'icon' => 'crown', 'grace_period_days' => 30, 'sort_order' => 7])->assertOk();
        $before = $this->row('loyalty_tiers', [...$look, 'sort_order'], $tier);
        foreach ([...$look, 'sort_order'] as $field) {
            $this->putJson($this->api("tiers/$tier"), [$field => null])->assertOk();
        }
        $this->assertSame($before, $this->row('loyalty_tiers', [...$look, 'sort_order'], $tier));
        $this->assertSame(['#112233', 30, 7], [$before['color_hex'], (int) $before['grace_period_days'], (int) $before['sort_order']]);

        $benefit = ['name' => 'Kept Benefit', 'code' => 'kept_benefit', 'category' => 'dining', 'fulfillment_mode' => 'automatic'];
        $id = $this->postJson($this->api('benefits'), $benefit + ['sort_order' => null])->assertSuccessful()->json('benefit.id');
        $this->putJson($this->api("benefits/$id"), ['sort_order' => 7])->assertOk();
        $this->putJson($this->api("benefits/$id"), ['sort_order' => null])->assertOk();
        $this->assertSame(7, (int) DB::table('benefit_definitions')->where('id', $id)->value('sort_order'));

        $reward = $this->postJson($this->api('rewards'), ['name' => 'Kept Reward', 'points_cost' => 100, 'applies_to' => 'services'])->assertSuccessful();
        $id = $reward->json('reward.id') ?? $reward->json('id');
        $this->putJson($this->api("rewards/$id"), ['name' => 'Kept Reward', 'points_cost' => 100, 'applies_to' => null])->assertOk();
        $this->assertSame('services', DB::table('rewards')->where('id', $id)->value('applies_to'));

        $offer = ['title' => 'Kept Offer', 'description' => 'Kept.', 'type' => 'discount', 'value' => 10, 'start_date' => '2027-01-01', 'end_date' => '2027-02-01'];
        $made = $this->postJson($this->api('offers'), $offer + ['applies_to' => null])->assertSuccessful();
        $id = $made->json('offer.id') ?? $made->json('id');
        $this->assertSame('all', DB::table('special_offers')->where('id', $id)->value('applies_to'));
        $this->putJson($this->api("offers/$id"), ['applies_to' => 'stays'])->assertOk();
        $this->putJson($this->api("offers/$id"), ['applies_to' => null])->assertOk();
        $this->assertSame('stays', DB::table('special_offers')->where('id', $id)->value('applies_to'));
    }

    public function test_a_property_its_venues_and_a_reservation_keep_what_was_sent_empty(): void
    {
        $made = $this->postJson($this->api('properties'), ['name' => 'Kept Property', 'code' => 'KEPT1', 'timezone' => 'Europe/Riga', 'currency' => 'EUR'])->assertSuccessful();
        $property = $made->json('property.id') ?? $made->json('id');
        $this->putJson($this->api("properties/$property"), ['timezone' => null])->assertOk();
        $this->putJson($this->api("properties/$property"), ['currency' => null])->assertOk();
        $this->assertSame(['timezone' => 'Europe/Riga', 'currency' => 'EUR'], $this->row('properties', ['timezone', 'currency'], $property));

        $venue = $this->postJson($this->api('venues'), ['name' => 'Kept Hall', 'venue_type' => 'Hall', 'property_id' => $property, 'is_active' => null])->assertSuccessful()->json('id');
        $this->putJson($this->api("venues/$venue"), ['is_active' => false])->assertOk();
        $this->putJson($this->api("venues/$venue"), ['is_active' => null])->assertOk();
        $this->assertFalse((bool) DB::table('venues')->where('id', $venue)->value('is_active'));

        $flags = ['catering_required', 'av_required', 'status'];
        $booking = $this->postJson($this->api('venues/bookings'), ['venue_id' => $venue, 'booking_date' => '2027-01-10', 'start_time' => '10:00', 'end_time' => '12:00'] + array_fill_keys($flags, null))->assertSuccessful()->json('id');
        $this->assertNotContains(null, $this->row('venue_bookings', $flags, $booking));
        $this->putJson($this->api("venues/bookings/$booking"), ['catering_required' => true, 'av_required' => true, 'status' => 'Tentative'])->assertOk();
        foreach ($flags as $field) {
            $this->putJson($this->api("venues/bookings/$booking"), [$field => null])->assertOk();
        }
        $this->assertSame(['catering_required' => true, 'av_required' => true, 'status' => 'Tentative'], $this->row('venue_bookings', $flags, $booking));

        $guest = DB::table('guests')->insertGetId(['organization_id' => $this->org, 'full_name' => 'Kept Guest', 'created_at' => now(), 'updated_at' => now()]);
        $kept = ['num_rooms', 'num_adults', 'num_children', 'meal_plan', 'payment_status'];
        $stay = ['guest_id' => $guest, 'property_id' => $property, 'check_in' => '2027-02-01', 'check_out' => '2027-02-03'];
        $reservation = $this->postJson($this->api('reservations'), $stay + array_fill_keys($kept, null))->assertSuccessful()->json('id');
        $this->assertNotContains(null, $this->row('reservations', $kept, $reservation));
        $this->putJson($this->api("reservations/$reservation"), ['num_rooms' => 2, 'num_adults' => 3, 'num_children' => 1, 'meal_plan' => 'Half Board', 'payment_status' => 'Paid'])->assertOk();
        $all = [...$kept, 'status', 'task_completed', 'property_id', 'check_in', 'check_out'];
        $before = $this->row('reservations', $all, $reservation);
        foreach ([...$kept, 'status', 'task_completed'] as $field) {
            $this->putJson($this->api("reservations/$reservation"), [$field => null])->assertOk();
        }
        // A reservation is somewhere, from a day to a day: an empty one is refused, never kept quietly.
        foreach (['property_id', 'check_in', 'check_out'] as $field) {
            $this->refused($this->putJson($this->api("reservations/$reservation"), [$field => null]), $field);
        }
        $this->assertSame($before, $this->row('reservations', $all, $reservation));
        $this->assertSame([2, 'Half Board', 'Paid'], [(int) $before['num_rooms'], $before['meal_plan'], $before['payment_status']]);
    }

    public function test_a_tag_a_custom_field_a_lead_form_and_an_email_template_take_an_empty_field(): void
    {
        $this->postJson($this->api('guests/tags'), ['name' => 'Kept Tag', 'color' => null])->assertSuccessful();
        $this->assertNotNull(DB::table('guest_tags')->where('organization_id', $this->org)->where('name', 'Kept Tag')->value('color'));

        $this->postJson($this->api('custom-fields'), ['entity' => 'inquiry', 'label' => 'Kept Field', 'type' => 'text', 'required' => null, 'is_active' => null, 'show_in_list' => null])->assertSuccessful();
        $field = DB::table('custom_fields')->where('organization_id', $this->org)->where('label', 'Kept Field')->first();
        $this->assertSame([false, true, false], [(bool) $field->required, (bool) $field->is_active, (bool) $field->show_in_list]);

        $form = $this->postJson($this->api('lead-forms'), ['name' => 'Kept Form'])->assertSuccessful();
        $id = $form->json('id') ?? $form->json('data.id');
        $this->putJson($this->api("lead-forms/$id"), ['default_source' => 'kept_source'])->assertOk();
        $this->putJson($this->api("lead-forms/$id"), ['default_source' => null, 'name' => 'Kept Form 2'])->assertOk();
        $this->assertSame(['default_source' => 'kept_source', 'name' => 'Kept Form 2'], $this->row('lead_forms', ['default_source', 'name'], $id));

        $template = $this->postJson($this->api('email-templates'), ['name' => 'Kept Template', 'subject' => 'Hello', 'html_body' => '<p>Hi</p>', 'category' => null])->assertSuccessful();
        $id = $template->json('template.id') ?? $template->json('id');
        $this->putJson($this->api("email-templates/$id"), ['category' => 'welcome'])->assertOk();
        $this->putJson($this->api("email-templates/$id"), ['category' => null])->assertOk();
        $this->assertSame('welcome', DB::table('email_templates')->where('id', $id)->value('category'));
    }

    public function test_a_members_language_sent_empty_keeps_the_language_and_the_audit_names_only_what_changed(): void
    {
        $this->postJson($this->api('tiers'), ['name' => 'Bronze', 'min_points' => 0, 'earn_rate' => 1])->assertSuccessful();
        $made = $this->postJson($this->api('members'), ['name' => 'Kept Member', 'email' => 'kept-member-' . uniqid() . '@example.test', 'password' => 'kept-pass-123', 'send_welcome_email' => false])->assertSuccessful();
        $member = $made->json('member.id') ?? $made->json('id');
        $user = (int) DB::table('loyalty_members')->where('id', $member)->value('user_id');

        $this->putJson($this->api("members/$member"), ['language' => 'fr'])->assertOk();
        $this->putJson($this->api("members/$member"), ['language' => null, 'nationality' => 'Estonian'])->assertOk();
        $this->assertSame(['language' => 'fr', 'nationality' => 'Estonian'], $this->row('users', ['language', 'nationality'], $user));
        $audit = DB::table('audit_logs')->where('organization_id', $this->org)->where('action', 'member_updated')->orderByDesc('id')->value('new_values');
        $this->assertSame(['nationality' => 'Estonian'], json_decode((string) $audit, true));

        // The member's own profile (the app's settings screen) sends the same null.
        $this->actingAs(User::findOrFail($user), 'sanctum')
            ->putJson(rtrim((string) config('app.url'), '/') . '/api/v1/member/profile', ['language' => null, 'nationality' => 'Latvian'])->assertOk();
        $this->assertSame(['language' => 'fr', 'nationality' => 'Latvian'], $this->row('users', ['language', 'nationality'], $user));
    }

    public function test_a_review_invitation_without_a_form_is_answered_not_failed(): void
    {
        // The request named no `form_id` at all: "Undefined array key" and a 500 until 3 December 2026.
        $this->postJson($this->api('reviews/invitations'), ['email' => 'invited@example.test'])
            ->assertStatus(422)->assertJsonPath('message', 'No form specified and no default form exists.');
    }

    private function api(string $path): string
    {
        return rtrim((string) config('app.url'), '/') . '/api/v1/admin/' . ltrim($path, '/');
    }

    /** The named columns of a row as the database holds them (the organisation's only row when no id is given). */
    private function row(string $table, array $columns, ?int $id = null): array
    {
        $query = DB::table($table);
        $row = $id === null ? $query->where('organization_id', $this->org)->orderBy('id')->first() : $query->where('id', $id)->first();
        $this->assertNotNull($row, "$table: no row");

        return array_replace(array_flip($columns), array_intersect_key((array) $row, array_flip($columns)));
    }

    /** Refused for that field with a sentence (422), not failed. */
    private function refused(TestResponse $response, string $field): void
    {
        $response->assertStatus(422)->assertJsonValidationErrors([$field]);
    }
}
