# The required-columns scan, rule by rule — 3 December 2026

The record behind `docs/handoff/2026-12-03b-hexatech-handoff.md`: every one of the 315 rules
`scripts/required-columns-scan.py` listed that morning, with what the application answered when the field was sent
as null over HTTP on PostgreSQL (`php artisan serve` on a database built from every migration), before the fix and
after it. Generated from the probe's ledger; the paths are under `app/Http/Controllers/Api/V1/`.

| Verdict | Rules | Meaning |
|---|---|---|
| fixed: the model keeps the value | 121 | answered 500 (SQLSTATE 23502); the column is in its model's `REQUIRED` now and the save answers 200 with the value kept |
| fixed: the rule refuses it (422) | 14 | answered 500 (SQLSTATE 23502); a name, a text, a price, a property or a date: the rule says `filled` now |
| fine | 169 | answered 200, 201 or 422 before any change |
| a different 500 | 1 | the review invitation: no fault of a null, an undefined key; fixed |
| not run, judged by reading | 10 | a filter, an AI or speech call, or a payment path that is off locally; the reason is in the row |
| **all** | **315** | |

## `Admin/ActivityController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 63 | `store` | `occurred_at` | `activities.occurred_at` (none) | 201 | 201 | fine |

## `Admin/Appointments/BookingController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 34 | `store` | `source` | `service_bookings.source` ('widget'::character varying) | 201 | 201 | fine |

## `Admin/Appointments/MoneyController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 46 | `refunds` | `corrects` | `service_booking_payments.corrects` (false) | 200, 422 | 200, 422 | fine |

## `Admin/BenefitAdminController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 48 | `store` | `sort_order` | `benefit_definitions.sort_order` (0) | 500 | 201 | fixed: the model keeps the value |
| 69 | `update` | `sort_order` | `benefit_definitions.sort_order` (0) | 500 | 200 | fixed: the model keeps the value |
| 106 | `assignTierBenefit` | `value_type` | `tier_benefits.value_type` ('text'::character varying) | 200 | 200 | fine |
| 110 | `assignTierBenefit` | `applies_to` | `tier_benefits.applies_to` ('all'::character varying) | 200 | 200 | fine |

## `Admin/BookingAdminController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 543 | `updateStatus` | `internal_status` | `booking_mirror.internal_status` ('new'::character varying) | 200 | 200 | fine |
| 544 | `updateStatus` | `invoice_state` | `booking_mirror.invoice_state` ('none'::character varying) | 200 | 200 | fine |

## `Admin/BookingExtraController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 29 | `store` | `price` | `booking_extras.price` ('0'::numeric) | 201 | 201 | fine |
| 30 | `store` | `price_type` | `booking_extras.price_type` ('per_stay'::character varying) | 201 | 201 | fine |
| 35 | `store` | `lead_time_hours` | `booking_extras.lead_time_hours` ('0'::smallint) | 201 | 201 | fine |
| 36 | `store` | `currency` | `booking_extras.currency` ('EUR'::character varying) | 201 | 201 | fine |
| 42 | `store` | `sort_order` | `booking_extras.sort_order` (0) | 201 | 201 | fine |
| 43 | `store` | `is_active` | `booking_extras.is_active` (true) | 201 | 201 | fine |
| 70 | `update` | `name` | `booking_extras.name` (none) | 200 | 200 | fine |
| 72 | `update` | `price` | `booking_extras.price` ('0'::numeric) | 200 | 200 | fine |
| 73 | `update` | `price_type` | `booking_extras.price_type` ('per_stay'::character varying) | 200 | 200 | fine |
| 78 | `update` | `lead_time_hours` | `booking_extras.lead_time_hours` ('0'::smallint) | 200 | 200 | fine |
| 79 | `update` | `currency` | `booking_extras.currency` ('EUR'::character varying) | 200 | 200 | fine |
| 83 | `update` | `sort_order` | `booking_extras.sort_order` (0) | 200 | 200 | fine |
| 84 | `update` | `is_active` | `booking_extras.is_active` (true) | 200 | 200 | fine |

## `Admin/BookingRoomController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 46 | `store` | `max_guests` | `booking_rooms.max_guests` (2) | 500 | 201 | fixed: the model keeps the value |
| 47 | `store` | `bedrooms` | `booking_rooms.bedrooms` (1) | 500 | 201 | fixed: the model keeps the value |
| 49 | `store` | `base_price` | `booking_rooms.base_price` ('0'::numeric) | 500 | 422 | fixed: the rule refuses it (422) |
| 50 | `store` | `inventory_count` | `booking_rooms.inventory_count` ('1'::smallint) | 500 | 201 | fixed: the model keeps the value |
| 51 | `store` | `currency` | `booking_rooms.currency` ('EUR'::character varying) | 201 | 201 | fine |
| 55 | `store` | `sort_order` | `booking_rooms.sort_order` (0) | 500 | 201 | fixed: the model keeps the value |
| 56 | `store` | `is_active` | `booking_rooms.is_active` (true) | 500 | 201 | fixed: the model keeps the value |
| 100 | `update` | `name` | `booking_rooms.name` (none) | 500 | 422 | fixed: the rule refuses it (422) |
| 103 | `update` | `max_guests` | `booking_rooms.max_guests` (2) | 500 | 200 | fixed: the model keeps the value |
| 104 | `update` | `bedrooms` | `booking_rooms.bedrooms` (1) | 500 | 200 | fixed: the model keeps the value |
| 106 | `update` | `base_price` | `booking_rooms.base_price` ('0'::numeric) | 500 | 422 | fixed: the rule refuses it (422) |
| 107 | `update` | `inventory_count` | `booking_rooms.inventory_count` ('1'::smallint) | 500 | 200 | fixed: the model keeps the value |
| 108 | `update` | `currency` | `booking_rooms.currency` ('EUR'::character varying) | 200 | 200 | fine |
| 112 | `update` | `sort_order` | `booking_rooms.sort_order` (0) | 500 | 200 | fixed: the model keeps the value |
| 113 | `update` | `is_active` | `booking_rooms.is_active` (true) | 500 | 200 | fixed: the model keeps the value |

## `Admin/BrandController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 113 | `store` | `slug` | `brands.slug` (none) | 201, 402 | 201 | fine |
| 118 | `store` | `primary_color` | `chat_widget_configs.primary_color` ('#c9a84c'::character varying) | 201, 402 | 201 | fine |

## `Admin/ChatInboxController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 800 | `captureLead` | `name` | `knowledge_categories.name` (none) | 200 | 200 | fine |
| 801 | `captureLead` | `email` | `users.email` (none) | 200 | 200 | fine |
| 904 | `transcribe` | `language` | `users.language` ('en'::character varying) | — | — | needs an audio file and the speech provider; `language` is a hint to the provider, never stored |

## `Admin/ChatWidgetConfigController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 37 | `update` | `show_suggestions` | `chat_widget_configs.show_suggestions` (true) | 500 | 200 | fixed: the model keeps the value |
| 42 | `update` | `agent_status` | `chat_widget_configs.agent_status` ('online'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 43 | `update` | `primary_color` | `chat_widget_configs.primary_color` ('#c9a84c'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 44 | `update` | `widget_template` | `chat_widget_configs.widget_template` ('classic'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 45 | `update` | `header_text_color` | `chat_widget_configs.header_text_color` ('#ffffff'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 47 | `update` | `user_bubble_text` | `chat_widget_configs.user_bubble_text` ('#ffffff'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 49 | `update` | `bot_bubble_text` | `chat_widget_configs.bot_bubble_text` ('#1f2937'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 50 | `update` | `chat_bg_color` | `chat_widget_configs.chat_bg_color` ('#ffffff'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 51 | `update` | `font_family` | `chat_widget_configs.font_family` ('Inter'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 52 | `update` | `border_radius` | `chat_widget_configs.border_radius` ('16'::smallint) | 500 | 200 | fixed: the model keeps the value |
| 53 | `update` | `show_branding` | `chat_widget_configs.show_branding` (true) | 500 | 200 | fixed: the model keeps the value |
| 54 | `update` | `header_style` | `chat_widget_configs.header_style` ('solid'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 56 | `update` | `window_style` | `chat_widget_configs.window_style` ('panel'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 57 | `update` | `launcher_animation` | `chat_widget_configs.launcher_animation` ('none'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 58 | `update` | `launcher_size` | `chat_widget_configs.launcher_size` ('56'::smallint) | 500 | 200 | fixed: the model keeps the value |
| 59 | `update` | `position` | `chat_widget_configs.position` ('bottom-right'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 60 | `update` | `icon_style` | `chat_widget_configs.icon_style` ('classic'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 61 | `update` | `launcher_shape` | `chat_widget_configs.launcher_shape` ('circle'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 62 | `update` | `launcher_icon` | `chat_widget_configs.launcher_icon` ('chat'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 63 | `update` | `lead_capture_enabled` | `chat_widget_configs.lead_capture_enabled` (true) | 500 | 200 | fixed: the model keeps the value |
| 65 | `update` | `lead_capture_delay` | `chat_widget_configs.lead_capture_delay` (0) | 500 | 200 | fixed: the model keeps the value |
| 73 | `update` | `is_active` | `chat_widget_configs.is_active` (true) | 500 | 200 | fixed: the model keeps the value |
| 76 | `update` | `gdpr_consent_required` | `chat_widget_configs.gdpr_consent_required` (false) | 500 | 200 | fixed: the model keeps the value |
| 78 | `update` | `inbox_sound_enabled` | `chat_widget_configs.inbox_sound_enabled` (true) | 500 | 200 | fixed: the model keeps the value |
| 79 | `update` | `rating_prompt_enabled` | `chat_widget_configs.rating_prompt_enabled` (true) | 500 | 200 | fixed: the model keeps the value |

## `Admin/ChatbotConfigController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 37 | `updateBehavior` | `assistant_name` | `chatbot_behavior_configs.assistant_name` ('Hotel Assistant'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 41 | `updateBehavior` | `sales_style` | `chatbot_behavior_configs.sales_style` ('consultative'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 42 | `updateBehavior` | `tone` | `chatbot_behavior_configs.tone` ('professional'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 43 | `updateBehavior` | `reply_length` | `chatbot_behavior_configs.reply_length` ('moderate'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 44 | `updateBehavior` | `language` | `chatbot_behavior_configs.language` ('en'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 50 | `updateBehavior` | `is_active` | `chatbot_behavior_configs.is_active` (true) | 500 | 200 | fixed: the model keeps the value |
| 86 | `updateModelConfig` | `provider` | `chatbot_model_configs.provider` ('openai'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 87 | `updateModelConfig` | `model_name` | `chatbot_model_configs.model_name` ('gpt-4o'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 88 | `updateModelConfig` | `temperature` | `chatbot_model_configs.temperature` (0.7) | 500 | 200 | fixed: the model keeps the value |
| 89 | `updateModelConfig` | `top_p` | `chatbot_model_configs.top_p` ('1'::numeric) | 500 | 200 | fixed: the model keeps the value |
| 90 | `updateModelConfig` | `max_tokens` | `chatbot_model_configs.max_tokens` (500) | 500 | 200 | fixed: the model keeps the value |
| 91 | `updateModelConfig` | `frequency_penalty` | `chatbot_model_configs.frequency_penalty` ('0'::numeric) | 500 | 200 | fixed: the model keeps the value |
| 92 | `updateModelConfig` | `presence_penalty` | `chatbot_model_configs.presence_penalty` ('0'::numeric) | 500 | 200 | fixed: the model keeps the value |
| 94 | `updateModelConfig` | `reasoning_effort` | `chatbot_model_configs.reasoning_effort` ('low'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 95 | `updateModelConfig` | `verbosity` | `chatbot_model_configs.verbosity` ('medium'::character varying) | 500 | 200 | fixed: the model keeps the value |

## `Admin/Content/BrandController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 121 | `quickSetup` | `name` | `content_planner_audiences.name` (none) | — | — | a paid AI call; blank values are filtered out before the profile is saved |
| 122 | `quickSetup` | `default_language` | `content_planner_profiles.default_language` ('en'::character varying) | — | — | a paid AI call; blank values are filtered out before the profile is saved |

## `Admin/Content/SiteController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 43 | `update` | `url` | `content_site_pages.url` (none) | 200 | 200 | fine |
| 70 | `scan` | `url` | `content_site_pages.url` (none) | 422 | 422 | fine |

## `Admin/CorporateAccountController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 61 | `store` | `payment_terms` | `corporate_accounts.payment_terms` ('Net 30'::character varying) | 201 | 201 | fine |
| 176 | `update` | `payment_terms` | `corporate_accounts.payment_terms` ('Net 30'::character varying) | 200 | 200 | fine |
| 178 | `update` | `status` | `corporate_accounts.status` ('Active'::character varying) | 200 | 200 | fine |

## `Admin/CustomFieldController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 44 | `store` | `required` | `custom_fields.required` (false) | 500 | 201 | fixed: the model keeps the value |
| 45 | `store` | `is_active` | `custom_fields.is_active` (true) | 500 | 201 | fixed: the model keeps the value |
| 46 | `store` | `show_in_list` | `custom_fields.show_in_list` (false) | 500 | 201 | fixed: the model keeps the value |

## `Admin/EmailTemplateController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 27 | `store` | `category` | `email_templates.category` ('campaign'::character varying) | 500 | 201 | fixed: the model keeps the value |
| 55 | `update` | `category` | `email_templates.category` ('campaign'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 137 | `sendOnce` | `subject` | `email_templates.subject` (none) | 200 | 200 | fine |

## `Admin/GuestController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 111 | `store` | `guest_type` | `guests.guest_type` ('Individual'::character varying) | 201 | 201 | fine |
| 120 | `store` | `vip_level` | `guests.vip_level` ('Standard'::character varying) | 201 | 201 | fine |
| 128 | `store` | `email_consent` | `guests.email_consent` (false) | 201 | 201 | fine |
| 129 | `store` | `marketing_consent` | `guests.marketing_consent` (false) | 201 | 201 | fine |
| 132 | `store` | `lifecycle_status` | `guests.lifecycle_status` ('Prospect'::character varying) | 201 | 201 | fine |
| 133 | `store` | `importance` | `guests.importance` ('Standard'::character varying) | 201 | 201 | fine |
| 264 | `update` | `guest_type` | `guests.guest_type` ('Individual'::character varying) | 200 | 200 | fine |
| 273 | `update` | `vip_level` | `guests.vip_level` ('Standard'::character varying) | 200 | 200 | fine |
| 281 | `update` | `email_consent` | `guests.email_consent` (false) | 200 | 200 | fine |
| 282 | `update` | `marketing_consent` | `guests.marketing_consent` (false) | 200 | 200 | fine |
| 285 | `update` | `lifecycle_status` | `guests.lifecycle_status` ('Prospect'::character varying) | 200 | 200 | fine |
| 286 | `update` | `importance` | `guests.importance` ('Standard'::character varying) | 200 | 200 | fine |
| 481 | `storeTag` | `color` | `guest_tags.color` ('#D4AF37'::character varying) | 500 | 201 | fixed: the model keeps the value |

## `Admin/InquiryController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 137 | `store` | `property_id` | `reservations.property_id` (none) | 201 | 201 | fine |
| 140 | `store` | `check_in` | `reservations.check_in` (none) | 201 | 201 | fine |
| 141 | `store` | `check_out` | `reservations.check_out` (none) | 201 | 201 | fine |
| 142 | `store` | `num_rooms` | `inquiries.num_rooms` (1) | 201 | 201 | fine |
| 143 | `store` | `num_adults` | `inquiries.num_adults` (1) | 201 | 201 | fine |
| 144 | `store` | `num_children` | `inquiries.num_children` (0) | 201 | 201 | fine |
| 148 | `store` | `status` | `chat_conversations.status` ('active'::character varying) | 201 | 201 | fine |
| 149 | `store` | `priority` | `inquiries.priority` ('Medium'::character varying) | 201 | 201 | fine |
| 156 | `store` | `catering_required` | `inquiries.catering_required` (false) | 201 | 201 | fine |
| 157 | `store` | `av_required` | `inquiries.av_required` (false) | 201 | 201 | fine |
| 389 | `update` | `property_id` | `reservations.property_id` (none) | 200 | 200 | fine |
| 392 | `update` | `check_in` | `reservations.check_in` (none) | 200 | 200 | fine |
| 393 | `update` | `check_out` | `reservations.check_out` (none) | 200 | 200 | fine |
| 394 | `update` | `num_rooms` | `inquiries.num_rooms` (1) | 200 | 200 | fine |
| 395 | `update` | `num_adults` | `inquiries.num_adults` (1) | 200 | 200 | fine |
| 396 | `update` | `num_children` | `inquiries.num_children` (0) | 200 | 200 | fine |
| 400 | `update` | `status` | `chat_conversations.status` ('active'::character varying) | 200 | 200 | fine |
| 401 | `update` | `priority` | `inquiries.priority` ('Medium'::character varying) | 200 | 200 | fine |
| 408 | `update` | `catering_required` | `inquiries.catering_required` (false) | 200 | 200 | fine |
| 409 | `update` | `av_required` | `inquiries.av_required` (false) | 200 | 200 | fine |
| 413 | `update` | `next_task_completed` | `inquiries.next_task_completed` (false) | 200 | 200 | fine |

## `Admin/KnowledgeBaseController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 36 | `storeCategory` | `priority` | `knowledge_categories.priority` (0) | 500 | 201 | fixed: the model keeps the value |
| 37 | `storeCategory` | `sort_order` | `knowledge_categories.sort_order` (0) | 500 | 201 | fixed: the model keeps the value |
| 38 | `storeCategory` | `is_active` | `knowledge_categories.is_active` (true) | 500 | 201 | fixed: the model keeps the value |
| 54 | `updateCategory` | `name` | `knowledge_categories.name` (none) | 500 | 422 | fixed: the rule refuses it (422) |
| 56 | `updateCategory` | `priority` | `knowledge_categories.priority` (0) | 500 | 200 | fixed: the model keeps the value |
| 57 | `updateCategory` | `sort_order` | `knowledge_categories.sort_order` (0) | 500 | 200 | fixed: the model keeps the value |
| 58 | `updateCategory` | `is_active` | `knowledge_categories.is_active` (true) | 500 | 200 | fixed: the model keeps the value |
| 108 | `storeItem` | `priority` | `knowledge_categories.priority` (0) | 500 | 201 | fixed: the model keeps the value |
| 109 | `storeItem` | `is_active` | `knowledge_categories.is_active` (true) | 500 | 201 | fixed: the model keeps the value |
| 126 | `updateItem` | `question` | `knowledge_items.question` (none) | 500 | 422 | fixed: the rule refuses it (422) |
| 127 | `updateItem` | `answer` | `knowledge_items.answer` (none) | 500 | 422 | fixed: the rule refuses it (422) |
| 130 | `updateItem` | `priority` | `knowledge_categories.priority` (0) | 500 | 200 | fixed: the model keeps the value |
| 131 | `updateItem` | `is_active` | `knowledge_categories.is_active` (true) | 500 | 200 | fixed: the model keeps the value |

## `Admin/LeadFormController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 62 | `update` | `default_source` | `lead_forms.default_source` ('website_form'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 89 | `autoReply` | `consent_field` | `lead_form_email_deliveries.consent_field` (none) | 200 | 200 | fine |
| 90 | `autoReply` | `expires_at` | `lead_form_email_deliveries.expires_at` (none) | 200 | 200 | fine |

## `Admin/Loyalty/CampaignController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 106 | `update` | `subject` | `email_campaigns.subject` (none) | 200 | 200 | fine |
| 290 | `duplicate` | `name` | `email_campaigns.name` (none) | 201 | 201 | fine |

## `Admin/Loyalty/DeviceController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 27 | `save` | `language` | `staff_devices.language` ('en'::character varying) | 200 | 200 | fine |
| 28 | `save` | `alerts` | `staff_devices.alerts` (true) | 200 | 200 | fine |

## `Admin/Loyalty/EventController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 65 | `index` | `tier_id` | `loyalty_members.tier_id` (none) | — | — | a list filter (GET), nothing is written |

## `Admin/Loyalty/MembershipController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 110 | `update` | `language` | `users.language` ('en'::character varying) | 500 | 200 | fixed: the model keeps the value |

## `Admin/Loyalty/OfferController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 65 | `store` | `applies_to` | `special_offers.applies_to` ('all'::character varying) | 201 | 201 | fine |

## `Admin/Loyalty/PlaceController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 106 | `validated` | `sort_order` | `access_places.sort_order` (0) | 200, 201 | 200, 201 | fine |

## `Admin/Loyalty/ProgramController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 177 | `attachBenefit` | `value_type` | `tier_benefits.value_type` ('text'::character varying) | 200 | 200 | fine |
| 179 | `attachBenefit` | `applies_to` | `tier_benefits.applies_to` ('all'::character varying) | 200 | 200 | fine |

## `Admin/Loyalty/PushController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 106 | `update` | `title` | `notification_campaigns.title` (none) | 200 | 200 | fine |
| 107 | `update` | `body` | `notification_campaigns.body` (none) | 200 | 200 | fine |
| 253 | `duplicate` | `name` | `member_segments.name` (none) | 201 | 201 | fine |

## `Admin/Loyalty/RewardController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 144 | `validated` | `applies_to` | `rewards.applies_to` ('all'::character varying) | 200, 201 | 200, 201 | fine |

## `Admin/Loyalty/SmsController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 103 | `update` | `body` | `sms_campaigns.body` (none) | 200 | 200 | fine |
| 282 | `duplicate` | `name` | `member_segments.name` (none) | 201 | 201 | fine |

## `Admin/MemberAdminController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 57 | `store` | `password` | `users.password` (none) | 201 | 201 | fine |
| 59 | `store` | `tier_id` | `loyalty_members.tier_id` (none) | 201 | 201 | fine |
| 366 | `update` | `language` | `users.language` ('en'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 705 | `awardPoints` | `type` | `points_transactions.type` (none) | 200 | 200 | fine |

## `Admin/NfcController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 33 | `issue` | `card_type` | `nfc_cards.card_type` ('NTAG215'::character varying) | 201 | 201 | fine |

## `Admin/NotificationController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 209 | `createCampaign` | `channel` | `campaign_recipients.channel` (none) | 200 | 200 | fine |

## `Admin/OffersAdminController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 58 | `store` | `applies_to` | `special_offers.applies_to` ('all'::character varying) | 500 | 201 | fixed: the model keeps the value |
| 116 | `update` | `applies_to` | `special_offers.applies_to` ('all'::character varying) | 500 | 200 | fixed: the model keeps the value |

## `Admin/PlannerController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 70 | `storeTask` | `status` | `planner_tasks.status` ('Pending'::character varying) | 201 | 201 | fine |
| 71 | `storeTask` | `priority` | `planner_tasks.priority` ('Medium'::character varying) | 201 | 201 | fine |
| 135 | `updateTask` | `status` | `planner_tasks.status` ('Pending'::character varying) | 200 | 200 | fine |
| 136 | `updateTask` | `priority` | `planner_tasks.priority` ('Medium'::character varying) | 200 | 200 | fine |
| 140 | `updateTask` | `completed` | `planner_tasks.completed` (false) | 200 | 200 | fine |
| 862 | `storeTemplate` | `category` | `planner_templates.category` ('General'::character varying) | 201 | 201 | fine |
| 865 | `storeTemplate` | `priority` | `planner_tasks.priority` ('Medium'::character varying) | 201 | 201 | fine |

## `Admin/PopupRuleController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 26 | `store` | `is_active` | `popup_rules.is_active` (true) | 500 | 201 | fixed: the model keeps the value |
| 29 | `store` | `url_match_type` | `popup_rules.url_match_type` ('contains'::character varying) | 500 | 201 | fixed: the model keeps the value |
| 31 | `store` | `visitor_type` | `popup_rules.visitor_type` ('all'::character varying) | 500 | 201 | fixed: the model keeps the value |
| 36 | `store` | `priority` | `popup_rules.priority` (0) | 500 | 201 | fixed: the model keeps the value |
| 51 | `update` | `name` | `popup_rules.name` (none) | 500 | 422 | fixed: the rule refuses it (422) |
| 52 | `update` | `is_active` | `popup_rules.is_active` (true) | 500 | 200 | fixed: the model keeps the value |
| 53 | `update` | `trigger_type` | `popup_rules.trigger_type` (none) | 500 | 422 | fixed: the rule refuses it (422) |
| 55 | `update` | `url_match_type` | `popup_rules.url_match_type` ('contains'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 57 | `update` | `visitor_type` | `popup_rules.visitor_type` ('all'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 59 | `update` | `message` | `popup_rules.message` (none) | 500 | 422 | fixed: the rule refuses it (422) |
| 62 | `update` | `priority` | `popup_rules.priority` (0) | 500 | 200 | fixed: the model keeps the value |

## `Admin/PropertyAdminController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 34 | `store` | `timezone` | `organizations.timezone` ('UTC'::character varying) | 201 | 201 | fine |
| 35 | `store` | `currency` | `bookings.currency` ('USD'::character varying) | 201 | 201 | fine |
| 108 | `update` | `timezone` | `organizations.timezone` ('UTC'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 109 | `update` | `currency` | `bookings.currency` ('USD'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 166 | `storeOutlet` | `code` | `outlets.code` (none) | 201 | 201 | fine |

## `Admin/ReservationController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 75 | `store` | `num_rooms` | `reservations.num_rooms` (1) | 500 | 201 | fixed: the model keeps the value |
| 76 | `store` | `num_adults` | `reservations.num_adults` (1) | 500 | 201 | fixed: the model keeps the value |
| 77 | `store` | `num_children` | `reservations.num_children` (0) | 500 | 201 | fixed: the model keeps the value |
| 82 | `store` | `meal_plan` | `reservations.meal_plan` ('Bed & Breakfast'::character varying) | 500 | 201 | fixed: the model keeps the value |
| 83 | `store` | `payment_status` | `reservations.payment_status` ('Pending'::character varying) | 500 | 201 | fixed: the model keeps the value |
| 238 | `update` | `property_id` | `reservations.property_id` (none) | 500 | 422 | fixed: the rule refuses it (422) |
| 240 | `update` | `check_in` | `reservations.check_in` (none) | 500 | 422 | fixed: the rule refuses it (422) |
| 241 | `update` | `check_out` | `reservations.check_out` (none) | 500 | 422 | fixed: the rule refuses it (422) |
| 242 | `update` | `num_rooms` | `reservations.num_rooms` (1) | 500 | 200 | fixed: the model keeps the value |
| 243 | `update` | `num_adults` | `reservations.num_adults` (1) | 500 | 200 | fixed: the model keeps the value |
| 244 | `update` | `num_children` | `reservations.num_children` (0) | 500 | 200 | fixed: the model keeps the value |
| 249 | `update` | `meal_plan` | `reservations.meal_plan` ('Bed & Breakfast'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 250 | `update` | `payment_status` | `reservations.payment_status` ('Pending'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 254 | `update` | `status` | `reservations.status` ('Confirmed'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 262 | `update` | `task_completed` | `reservations.task_completed` (false) | 500 | 200 | fixed: the model keeps the value |

## `Admin/ReviewController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 66 | `createForm` | `is_active` | `loyalty_members.is_active` (true) | 201 | 201 | fine |
| 196 | `upsertIntegration` | `is_enabled` | `review_integrations.is_enabled` (true) | 200 | 200 | fine |
| 550 | `sendInvitation` | `form_id` | `review_form_questions.form_id` (none) | 422 | 422 | fine |
| 554 | `sendInvitation` | `name` | `organizations.name` (none) | 500 | 422 | a different 500 (no `form_id` key at all): fixed, now 422 |
| 608 | `createDevice` | `form_id` | `review_form_questions.form_id` (none) | 201 | 201 | fine |
| 630 | `updateDevice` | `form_id` | `review_form_questions.form_id` (none) | 200 | 200 | fine |

## `Admin/RewardAdminController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 199 | `validatePayload` | `applies_to` | `rewards.applies_to` ('all'::character varying) | 201, 500 | 200, 201 | fixed: the model keeps the value |

## `Admin/SavedViewController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 35 | `store` | `page` | `crm_saved_views.page` ('inquiries'::character varying) | 201 | 201 | fine |
| 38 | `store` | `is_pinned` | `crm_saved_views.is_pinned` (true) | 201 | 201 | fine |

## `Admin/ScanController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 159 | `linkNfcCard` | `card_type` | `nfc_cards.card_type` ('NTAG215'::character varying) | 201 | 201 | fine |

## `Admin/ServiceBookingController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 417 | `export` | `status` | `service_bookings.status` ('pending'::character varying) | 200 | 200 | fine |
| 418 | `export` | `payment_status` | `service_bookings.payment_status` ('unpaid'::character varying) | 200 | 200 | fine |
| 419 | `export` | `service_id` | `service_bookings.service_id` (none) | 200 | 200 | fine |
| 491 | `store` | `party_size` | `service_bookings.party_size` (1) | 201 | 201 | fine |
| 493 | `store` | `source` | `service_bookings.source` ('widget'::character varying) | 201 | 201 | fine |
| 611 | `updateStatus` | `status` | `service_bookings.status` ('pending'::character varying) | 200 | 200 | fine |

## `Admin/ServiceCategoryController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 34 | `store` | `sort_order` | `services.sort_order` (0) | 500 | 201 | fixed: the model keeps the value |
| 35 | `store` | `is_active` | `services.is_active` (true) | 500 | 201 | fixed: the model keeps the value |
| 54 | `update` | `name` | `services.name` (none) | 500 | 422 | fixed: the rule refuses it (422) |
| 59 | `update` | `sort_order` | `services.sort_order` (0) | 500 | 200 | fixed: the model keeps the value |
| 60 | `update` | `is_active` | `services.is_active` (true) | 500 | 200 | fixed: the model keeps the value |

## `Admin/ServiceController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 55 | `store` | `buffer_after_minutes` | `services.buffer_after_minutes` (0) | 201 | 201 | fine |
| 56 | `store` | `price` | `services.price` ('0'::numeric) | 201 | 201 | fine |
| 57 | `store` | `currency` | `services.currency` ('EUR'::character varying) | 201 | 201 | fine |
| 60 | `store` | `price_is_from` | `services.price_is_from` (false) | 201 | 201 | fine |
| 64 | `store` | `sort_order` | `services.sort_order` (0) | 201 | 201 | fine |
| 65 | `store` | `is_active` | `services.is_active` (true) | 201 | 201 | fine |
| 126 | `update` | `name` | `services.name` (none) | 200 | 200 | fine |
| 129 | `update` | `duration_minutes` | `services.duration_minutes` (60) | 200 | 200 | fine |
| 130 | `update` | `buffer_after_minutes` | `services.buffer_after_minutes` (0) | 200 | 200 | fine |
| 131 | `update` | `price` | `services.price` ('0'::numeric) | 200 | 200 | fine |
| 132 | `update` | `currency` | `services.currency` ('EUR'::character varying) | 200 | 200 | fine |
| 133 | `update` | `price_is_from` | `services.price_is_from` (false) | 200 | 200 | fine |
| 137 | `update` | `sort_order` | `services.sort_order` (0) | 200 | 200 | fine |
| 138 | `update` | `is_active` | `services.is_active` (true) | 200 | 200 | fine |

## `Admin/ServiceExtraController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 30 | `store` | `price` | `service_extras.price` ('0'::numeric) | 201 | 201 | fine |
| 31 | `store` | `price_type` | `service_extras.price_type` ('per_booking'::character varying) | 201 | 201 | fine |
| 32 | `store` | `duration_minutes` | `service_extras.duration_minutes` (0) | 201 | 201 | fine |
| 36 | `store` | `lead_time_hours` | `service_extras.lead_time_hours` ('0'::smallint) | 201 | 201 | fine |
| 37 | `store` | `currency` | `service_extras.currency` ('EUR'::character varying) | 201 | 201 | fine |
| 41 | `store` | `sort_order` | `service_extras.sort_order` (0) | 201 | 201 | fine |
| 42 | `store` | `is_active` | `service_extras.is_active` (true) | 201 | 201 | fine |
| 61 | `update` | `name` | `service_extras.name` (none) | 200 | 200 | fine |
| 63 | `update` | `price` | `service_extras.price` ('0'::numeric) | 200 | 200 | fine |
| 64 | `update` | `price_type` | `service_extras.price_type` ('per_booking'::character varying) | 200 | 200 | fine |
| 65 | `update` | `duration_minutes` | `service_extras.duration_minutes` (0) | 200 | 200 | fine |
| 69 | `update` | `lead_time_hours` | `service_extras.lead_time_hours` ('0'::smallint) | 200 | 200 | fine |
| 70 | `update` | `currency` | `service_extras.currency` ('EUR'::character varying) | 200 | 200 | fine |
| 74 | `update` | `sort_order` | `service_extras.sort_order` (0) | 200 | 200 | fine |
| 75 | `update` | `is_active` | `service_extras.is_active` (true) | 200 | 200 | fine |

## `Admin/ServiceMasterController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 53 | `store` | `sort_order` | `service_masters.sort_order` (0) | 500 | 201 | fixed: the model keeps the value |
| 54 | `store` | `is_active` | `service_masters.is_active` (true) | 500 | 201 | fixed: the model keeps the value |
| 102 | `update` | `name` | `service_masters.name` (none) | 500 | 422 | fixed: the rule refuses it (422) |
| 109 | `update` | `sort_order` | `service_masters.sort_order` (0) | 500 | 200 | fixed: the model keeps the value |
| 110 | `update` | `is_active` | `service_masters.is_active` (true) | 500 | 200 | fixed: the model keeps the value |
| 165 | `addTimeOff` | `start_time` | `service_master_schedules.start_time` (none) | 201 | 201 | fine |
| 166 | `addTimeOff` | `end_time` | `service_master_schedules.end_time` (none) | 201 | 201 | fine |

## `Admin/TaskController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 38 | `index` | `status` | `inquiries.status` ('New'::character varying) | — | — | a list filter (GET), nothing is written |
| 77 | `store` | `guest_id` | `inquiries.guest_id` (none) | 201 | 201 | fine |
| 79 | `store` | `type` | `activities.type` (none) | 201 | 201 | fine |
| 121 | `store` | `priority` | `inquiries.priority` ('Medium'::character varying) | 201 | 201 | fine |

## `Admin/TeamController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 180 | `invite` | `can_award_points` | `staff.can_award_points` (true) | 200 | 200 | fine |
| 181 | `invite` | `can_redeem_points` | `staff.can_redeem_points` (true) | 200 | 200 | fine |
| 182 | `invite` | `can_manage_offers` | `staff.can_manage_offers` (false) | 200 | 200 | fine |
| 183 | `invite` | `can_view_analytics` | `staff.can_view_analytics` (false) | 200 | 200 | fine |

## `Admin/TierController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 70 | `store` | `color_hex` | `loyalty_tiers.color_hex` ('#CD7F32'::character varying) | 500 | 201 | fixed: the model keeps the value |
| 71 | `store` | `icon` | `loyalty_tiers.icon` ('star'::character varying) | 500 | 201 | fixed: the model keeps the value |
| 76 | `store` | `qualification_window` | `loyalty_tiers.qualification_window` ('rolling_12'::character varying) | 500 | 201 | fixed: the model keeps the value |
| 77 | `store` | `grace_period_days` | `loyalty_tiers.grace_period_days` (90) | 500 | 201 | fixed: the model keeps the value |
| 80 | `store` | `sort_order` | `loyalty_tiers.sort_order` (0) | 201 | 201 | fine |
| 108 | `update` | `color_hex` | `loyalty_tiers.color_hex` ('#CD7F32'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 109 | `update` | `icon` | `loyalty_tiers.icon` ('star'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 114 | `update` | `qualification_window` | `loyalty_tiers.qualification_window` ('rolling_12'::character varying) | 500 | 200 | fixed: the model keeps the value |
| 115 | `update` | `grace_period_days` | `loyalty_tiers.grace_period_days` (90) | 500 | 200 | fixed: the model keeps the value |
| 119 | `update` | `sort_order` | `loyalty_tiers.sort_order` (0) | 500 | 200 | fixed: the model keeps the value |

## `Admin/Time/WorkspaceController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 407 | `estimate` | `title` | `planner_tasks.title` (none) | — | — | a read (GET) answered 200, nothing is written |

## `Admin/TrainingController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 88 | `store` | `base_model` | `training_jobs.base_model` ('gpt-4o-mini'::character varying) | 201, 422 | 201 | fine |

## `Admin/VenueController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 46 | `storeVenue` | `is_active` | `venues.is_active` (true) | 500 | 201 | fixed: the model keeps the value |
| 69 | `updateVenue` | `is_active` | `venues.is_active` (true) | 500 | 200 | fixed: the model keeps the value |
| 124 | `storeBooking` | `catering_required` | `venue_bookings.catering_required` (false) | 500 | 201 | fixed: the model keeps the value |
| 125 | `storeBooking` | `av_required` | `venue_bookings.av_required` (false) | 500 | 201 | fixed: the model keeps the value |
| 131 | `storeBooking` | `status` | `venue_bookings.status` ('Confirmed'::character varying) | 500 | 201 | fixed: the model keeps the value |
| 154 | `updateBooking` | `catering_required` | `venue_bookings.catering_required` (false) | 500 | 200 | fixed: the model keeps the value |
| 155 | `updateBooking` | `av_required` | `venue_bookings.av_required` (false) | 500 | 200 | fixed: the model keeps the value |
| 161 | `updateBooking` | `status` | `venue_bookings.status` ('Confirmed'::character varying) | 500 | 200 | fixed: the model keeps the value |

## `Admin/VoiceAgentController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 26 | `update` | `is_active` | `voice_agent_configs.is_active` (false) | 200 | 200 | fine |
| 27 | `update` | `voice` | `voice_agent_configs.voice` ('alloy'::character varying) | 200 | 200 | fine |
| 28 | `update` | `tts_model` | `voice_agent_configs.tts_model` ('gpt-4o-mini-tts'::character varying) | 200 | 200 | fine |
| 29 | `update` | `realtime_enabled` | `voice_agent_configs.realtime_enabled` (false) | 200 | 200 | fine |
| 30 | `update` | `realtime_model` | `voice_agent_configs.realtime_model` ('gpt-4o-realtime-preview'::character varying) | 200 | 200 | fine |
| 32 | `update` | `language` | `voice_agent_configs.language` ('en'::character varying) | 200 | 200 | fine |
| 33 | `update` | `temperature` | `voice_agent_configs.temperature` (0.8) | 200 | 200 | fine |

## `Auth/AuthController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 45 | `register` | `language` | `users.language` ('en'::character varying) | 201 | 201 | fine |
| 46 | `register` | `referral_code` | `loyalty_members.referral_code` (none) | 201 | 201 | fine |
| 238 | `login` | `user_type` | `users.user_type` ('member'::character varying) | 422 | 422 | fine |
| 861 | `sendVerificationCode` | `name` | `brands.name` (none) | 200 | 200 | fine |
| 1106 | `startTrial` | `language` | `users.language` ('en'::character varying) | 201 | 201 | fine |

## `Chatbot/ChatbotController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 26 | `message` | `session_id` | `ai_conversations.session_id` (none) | — | — | an AI call; the session is `session_id ?? Str::uuid()` |

## `Member/Portal/PortalServiceBookingController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 57 | `—` | `party_size` | `service_bookings.party_size` (1) | — | — | the portal quote rules; the size is read as `(int) ($data['party_size'] ?? 1)` |

## `ServicePublicController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 156 | `quote` | `party_size` | `service_bookings.party_size` (1) | 200 | 200 | fine |
| 216 | `paymentIntent` | `party_size` | `service_bookings.party_size` (1) | 400 | 400 | answered 400 here (online payment is not switched on locally); the size is read as `?? 1` and the public widget is not to change |
| 325 | `confirm` | `party_size` | `service_bookings.party_size` (1) | 201 | 201 | fine |

## `Widget/WidgetChatController.php`

| Line | Method | Field | Column (table default) | Before | After | Verdict |
|---|---|---|---|---|---|---|
| 1459 | `captureLead` | `name` | `booking_rooms.name` (none) | 200 | 200 | fine |
| 1462 | `captureLead` | `message` | `popup_rules.message` (none) | 200 | 200 | fine |
| 1463 | `captureLead` | `session_id` | `ai_conversations.session_id` (none) | 200 | 200 | fine |
| 1768 | `transcribe` | `language` | `chatbot_behavior_configs.language` ('en'::character varying) | — | — | needs an audio file and the speech provider; `language` is a hint to the provider, never stored |
| 1843 | `pageView` | `title` | `realtime_events.title` (none) | 200 | 200 | fine |
| 2596 | `bookService` | `party_size` | `service_bookings.party_size` (1) | 201 | 201 | fine |
