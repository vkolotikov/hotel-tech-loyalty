<?php

namespace App\Services\Crm;

use App\Exceptions\AiHelperRefused;
use App\Models\Brand;
use App\Models\CrmEmailSetting;
use App\Models\Organization;
use App\Services\AiUsageService;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * A brand's switches for its customer emails (owner 2026-12-05: "more control … more settings, more instructions,
 * style … some AI model and high / extra high"). The one writer and the one reader of `crm_email_settings`.
 *
 * Every setting does something, and each in one place: the model, its effort and its speed in the provider request
 * (LeadAssistantWriter); length, tone, greeting, language, what to mention and what never to say as sentences in
 * `writing_style.email_settings` (words(), EmailDraftBrief); the price policy in EmailPriceCheck::supported() through
 * `pricing.policy`; the follow-up's days in EmailDraftBrief::state(); the open points named in EmailDraftPrompt; the
 * closing line and the phrase check on the finished draft (closed(), bannedIn()). A brand without a row, and every
 * setting at its default, writes exactly as before: nothing is added to what the writer is handed or told.
 *
 * A setting says how to write, like a lesson: a closing line or a thing to mention that states an amount or changes
 * payment terms is refused, because no check reads a setting as support for a figure or a term.
 */
final class EmailSettings
{
    public const EFFORTS = ['low', 'medium', 'high', 'xhigh'];

    /** A speed and the provider's service tier it asks for. */
    public const TIERS = ['fast' => 'priority', 'standard' => 'default'];

    /** A length and its words, from and to. `as_instructed` leaves the length to the task and the company's own style. */
    public const LENGTHS = ['brief' => [60, 120], 'standard' => [120, 220], 'detailed' => [220, 350]];

    public const FORMALITIES = ['as_customer', 'formal', 'neutral', 'friendly'];

    public const GREETINGS = ['as_customer', 'first_name', 'title_surname'];

    /** One structure for this kind of message only. Timing, permission and evidence still come from the conversation. */
    public const STYLES = [
        'reply_style' => [
            'auto' => '',
            'direct' => 'Answer the latest question in the first sentence. Give the supporting detail once, in the order the buyer asked. End as soon as the answer is complete.',
            'consultative' => 'Connect the answer to the buyer’s stated goal or constraint. Explain the practical trade-off in their terms. Ask only for a missing detail that would change the recommendation.',
            'personal' => 'Pick up a concrete detail from their last message in a natural opening. Mirror their register and explain the next action in everyday language. Skip generic thanks.',
        ],
        'proposal_style' => [
            'auto' => '',
            'recommend' => 'Lead with the one supported option that best fits their stated priority and why. Keep the agreed scope and any exclusions together. State the smallest decision needed to proceed.',
            'compare' => 'When there are real alternatives, contrast the relevant options on the same criteria the buyer cares about. Keep each price and timing with its own scope. If only one option fits, present it alone.',
            'summary' => 'Give a short decision summary. Group confirmed scope, authorised cost and timing into easy-to-scan lines where available. Separate unresolved items from the offer and close on the next step.',
        ],
        'follow_up_style' => [
            'auto' => '',
            'gentle' => 'If contact is due and the buyer owes the next move, refer to the specific open decision in a short line and give them room to defer. Avoid pressure, repetition and artificial urgency.',
            'helpful' => 'If contact is due, reopen the last unresolved obstacle with one useful, verified detail or a simpler next step. Do not invent news, repeat an earlier nudge or chase them for work our team owes.',
            'decision' => 'If contact is due, name the exact choice still with the buyer. Ask one question they can answer in a line, allowing a pause. Never impose a deadline or presume agreement.',
        ],
    ];

    /** A fixed language for every email, by the name the writer is told. `customer` is the customer's own. */
    public const LANGUAGES = ['en' => 'English', 'de' => 'German', 'fr' => 'French', 'es' => 'Spanish', 'ru' => 'Russian',
        'lv' => 'Latvian', 'et' => 'Estonian', 'lt' => 'Lithuanian', 'it' => 'Italian', 'pl' => 'Polish'];

    public const PRICE_POLICIES = ['state_supported', 'link_only', 'manager_only'];

    public const FOLLOW_UP_DAYS = [2, 14];

    public const OPEN_POINTS = [1, 3];

    public const CLOSING_LENGTH = 160;

    public const MENTION_LENGTH = 300;

    public const PHRASES = 10;

    public const PHRASE_LENGTH = 60;

    public const PHRASE_MIN = 2;

    /** What holds for a brand that set nothing: the writer as it was before there were settings. */
    public const DEFAULTS = [
        'model' => LeadAssistantWriter::EMAIL_MODEL, 'effort' => 'high', 'speed' => 'fast',
        'length' => 'as_instructed', 'formality' => 'as_customer', 'greeting' => 'as_customer', 'language' => 'customer',
        'reply_style' => 'auto', 'proposal_style' => 'auto', 'follow_up_style' => 'auto',
        'price_policy' => 'state_supported', 'follow_up_after_days' => EmailDraftBrief::FOLLOW_UP_AFTER_DAYS, 'open_points_named' => 3,
        'closing_line' => '', 'always_mention' => '', 'never_say' => [],
    ];

    /**
     * Every model the email request can be sent to. The writer posts to OpenAI's Responses API with a reasoning
     * effort, a strict schema and a service tier, so of the price catalogue (AiUsageService::MODEL_PRICING: a model
     * without a price would write for nothing against the allowance) these are the text-priced GPT families that API
     * serves that way, 5.x and later, by their family names. The undotted gpt-5 ids are older and left out, as the
     * chat's own model picker leaves them out. The writer's own model leads.
     *
     * @return list<string>
     */
    public static function capable(): array
    {
        $priced = array_keys(array_filter(AiUsageService::MODEL_PRICING, fn (array $price, string $id) => isset($price['input'], $price['output'])
            && preg_match('/^gpt-(?:[5-9]|\d{2})\.\d+-[a-z]+$/', $id) === 1, ARRAY_FILTER_USE_BOTH));

        return array_values(array_unique([LeadAssistantWriter::EMAIL_MODEL, ...$priced]));
    }

    /**
     * The models this organisation may choose: the capable ones its plan includes (AiUsageService::isModelAllowed).
     * The writer's own model is always there: it is what writes when nothing was chosen, whatever the plan lists.
     *
     * @return list<string>
     */
    public static function models(?Organization $org): array
    {
        $usage = app(AiUsageService::class);

        return array_values(array_filter(self::capable(),
            fn (string $id) => $id === LeadAssistantWriter::EMAIL_MODEL || $usage->isModelAllowed($org, $id)));
    }

    /**
     * A brand's settings as the writer uses them: every key, the default wherever nothing valid is stored. A model
     * the plan no longer includes gives way to the default, so that a change of plan never stops a draft.
     *
     * @return array<string, mixed>
     */
    public static function forWriter(Brand $brand, ?Organization $org): array
    {
        $stored = self::row($brand)->settings ?? [];
        $settings = self::DEFAULTS;
        foreach ($stored as $key => $value) {
            if (array_key_exists($key, self::DEFAULTS) && self::fits($key, $value)) {
                $settings[$key] = $value;
            }
        }
        if (! in_array($settings['model'], self::models($org), true)) {
            $settings['model'] = self::DEFAULTS['model'];
        }

        return $settings;
    }

    /** What the settings page is answered: the settings, the defaults, and what may be chosen. */
    public function show(Brand $brand, ?Organization $org): array
    {
        return [
            'brand' => ['id' => (int) $brand->id, 'name' => $brand->name],
            'settings' => self::forWriter($brand, $org),
            'defaults' => self::DEFAULTS,
            'options' => [
                // With the price of a million tokens in US dollars, so the page can say what a choice costs beside the default.
                'models' => array_map(fn (string $id) => ['id' => $id, 'input' => (float) AiUsageService::MODEL_PRICING[$id]['input'],
                    'output' => (float) AiUsageService::MODEL_PRICING[$id]['output']], self::models($org)),
                'efforts' => self::EFFORTS,
                'speeds' => array_keys(self::TIERS),
                'lengths' => ['as_instructed' => null, ...self::LENGTHS],
                'formalities' => self::FORMALITIES,
                'greetings' => self::GREETINGS,
                'styles' => array_map('array_keys', self::STYLES),
                'languages' => ['customer', ...array_keys(self::LANGUAGES)],
                'price_policies' => self::PRICE_POLICIES,
            ],
            'limits' => ['follow_up_after_days' => self::FOLLOW_UP_DAYS, 'open_points_named' => self::OPEN_POINTS, 'closing_line' => self::CLOSING_LENGTH,
                'always_mention' => self::MENTION_LENGTH, 'never_say' => self::PHRASES, 'phrase' => self::PHRASE_LENGTH],
        ];
    }

    /**
     * The request's rules: only these keys, each optional, and what is sent has to fit. The two lines of text may be
     * emptied (null, as a form sends an empty box): they are kept in `settings`, not in a column of their own.
     *
     * @return array<string, list<mixed>>
     */
    public static function rules(): array
    {
        $one = fn (array $values) => ['sometimes', 'required', 'string', Rule::in($values)];

        return [
            'model' => $one(self::capable()),
            'effort' => $one(self::EFFORTS),
            'speed' => $one(array_keys(self::TIERS)),
            'length' => $one(['as_instructed', ...array_keys(self::LENGTHS)]),
            'formality' => $one(self::FORMALITIES),
            'greeting' => $one(self::GREETINGS),
            ...array_map(fn ($styles) => $one(array_keys($styles)), self::STYLES),
            'language' => $one(['customer', ...array_keys(self::LANGUAGES)]),
            'price_policy' => $one(self::PRICE_POLICIES),
            'follow_up_after_days' => ['sometimes', 'required', 'integer', 'between:'.implode(',', self::FOLLOW_UP_DAYS)],
            'open_points_named' => ['sometimes', 'required', 'integer', 'between:'.implode(',', self::OPEN_POINTS)],
            'closing_line' => ['sometimes', 'nullable', 'string', 'max:'.self::CLOSING_LENGTH],
            'always_mention' => ['sometimes', 'nullable', 'string', 'max:'.self::MENTION_LENGTH],
            'never_say' => ['sometimes', 'array', 'list', 'max:'.self::PHRASES],
            'never_say.*' => ['required', 'string', 'min:'.self::PHRASE_MIN, 'max:'.self::PHRASE_LENGTH],
        ];
    }

    /**
     * Change the settings that were sent and leave the others as they are. Only what differs from the default is
     * kept, so a setting put back to its default follows the default again.
     *
     * @param  array<string, mixed>  $input  validated by rules()
     */
    public function save(Brand $brand, ?Organization $org, array $input): array
    {
        $changes = self::tidied(array_intersect_key($input, self::DEFAULTS));
        if (isset($changes['model']) && ! in_array($changes['model'], self::models($org), true)) {
            throw new AiHelperRefused('model_not_allowed', 'Your plan does not include this AI model.', 422);
        }
        // A phrase is judged as it is kept, without the quotation marks somebody typed around it: one letter, or
        // nothing, would be "found" in every email.
        if (array_any((array) ($changes['never_say'] ?? []), fn (string $phrase) => mb_strlen($phrase) < self::PHRASE_MIN)) {
            throw ValidationException::withMessages(['never_say' => ['A phrase needs at least '.self::PHRASE_MIN.' characters.']]);
        }
        foreach (['closing_line', 'always_mention'] as $key) {
            self::refuse(self::refusal((string) ($changes[$key] ?? '')));
        }

        DB::transaction(function () use ($brand, $changes): void {
            // One brand's settings are written one request at a time: two managers saving different switches both keep theirs.
            Brand::query()->lockForUpdate()->find($brand->id);
            $row = self::row($brand) ?? new CrmEmailSetting(['organization_id' => $brand->organization_id, 'brand_id' => $brand->id]);
            $settings = [...($row->settings ?? []), ...$changes];
            $row->settings = array_filter($settings, fn (mixed $value, string $key) => array_key_exists($key, self::DEFAULTS)
                && self::fits($key, $value) && $value !== self::DEFAULTS[$key], ARRAY_FILTER_USE_BOTH);
            $row->save();
        });

        return $this->show($brand, $org);
    }

    /**
     * The settings as the writer reads them: sentences under `writing_style.email_settings`, one for each switch that
     * is not at its default, and nothing at all for a brand that set none. A code is never handed over: the writer is
     * told what to do. (The open points named are in the instructions themselves, the follow-up's days in the state.)
     *
     * @param  array<string, mixed>  $settings
     * @return array<string, string>
     */
    public static function words(array $settings, string $mode = ''): array
    {
        $settings = [...self::DEFAULTS, ...array_intersect_key($settings, self::DEFAULTS)];
        $words = [];
        $key = $mode.'_style';
        if ($style = self::STYLES[$key][$settings[$key] ?? 'auto'] ?? '') {
            $words['message_style'] = $style;
        }
        if ($range = self::LENGTHS[$settings['length']] ?? null) {
            $words['length'] = "Write {$range[0]}–{$range[1]} words. This replaces the lengths the task names. Never pad to reach it: an answer to one question, and a follow-up, stay as short as their task says. Never go over {$range[1]} words.";
        }
        $formality = match ($settings['formality']) {
            'formal' => 'Write formally whatever the customer\'s own tone: full sentences, no contractions or colloquial words, and the polite form of address in a language that has one.',
            'neutral' => 'Write in a neutral business tone whatever the customer\'s own tone: neither stiff nor chatty.',
            'friendly' => 'Write in a warm, friendly tone whatever the customer\'s own tone: personal and plain, still professional.',
            default => null,
        };
        if ($formality) {
            $words['tone'] = $formality;
        }
        $greeting = match ($settings['greeting']) {
            'first_name' => 'Open with a greeting by first name, in the email\'s language ("Hello Anna,"). With no first name on record, greet without a name.',
            'title_surname' => 'Open with a greeting by title and surname, in the form the email\'s language uses ("Dear Ms Smith,"). When the title or the surname is not on record, use the full name or greet without a name: never guess a title.',
            default => null,
        };
        if ($greeting) {
            $words['greeting'] = $greeting;
        }
        if ($language = self::LANGUAGES[$settings['language']] ?? null) {
            $words['language'] = "Write the email in $language, whatever language the customer writes in, unless the colleague's comment for this draft asks for another. The plan fields and the review notes stay in the CRM language.";
        }
        if ($policy = self::policyWords((string) $settings['price_policy'])) {
            $words['prices'] = $policy;
        }
        if ($settings['always_mention'] !== '') {
            $words['always_mention'] = 'Mention this once where it fits what the email is about, in the email\'s language, and leave it out of an email it has nothing to do with: '.$settings['always_mention'];
        }
        if ($settings['never_say']) {
            $words['never_say'] = 'Never use these words or phrases: '.implode('; ', array_map(fn (string $phrase) => '"'.$phrase.'"', $settings['never_say'])).'.';
        }
        if ($settings['closing_line'] !== '') {
            $words['closing_line'] = 'Write no closing line of your own. After your last sentence the server adds the company\'s: "'.$settings['closing_line'].'"';
        }

        return $words;
    }

    /** The price policy in words: for the writer's style, and for the correction when a draft stated a refused amount. */
    public static function policyWords(string $policy): ?string
    {
        return match ($policy) {
            'link_only' => 'State no list price in the email: point to our price page or price list from brand_knowledge instead, with its link when one is there. An amount may be stated only from the approved quote, manager_guidance or pricing.quoted_by_us. The server takes out any other amount.',
            'manager_only' => 'State no amount at all unless the approved quote or manager_guidance for this enquiry gives it: say the price follows, and what we need to confirm it. The server takes out any other amount.',
            default => null,
        };
    }

    /** Whether an effort asks for more thinking than the default one: the writer then gives the request more room. */
    public static function above(string $effort): bool
    {
        $at = array_search($effort, self::EFFORTS, true);

        return $at !== false && $at > array_search(self::DEFAULTS['effort'], self::EFFORTS, true);
    }

    /**
     * The settings for a draft that is answered inside one web request (the full admin's proposal screen). That
     * request has the time it always had, so the draft keeps priority service and thinks no harder than the default;
     * what the email says stays the brand's. The CRM workspace writes on the queue and keeps every setting.
     *
     * @param  array<string, mixed>  $settings
     * @return array<string, mixed>
     */
    public static function withinRequest(array $settings): array
    {
        $effort = (string) ($settings['effort'] ?? self::DEFAULTS['effort']);

        return [...$settings, 'speed' => self::DEFAULTS['speed'], 'effort' => self::above($effort) ? self::DEFAULTS['effort'] : $effort];
    }

    /** The most words an email should have by the brand's own setting, or null where the length is left to the task. */
    public static function wordLimit(array $settings): ?int
    {
        return self::LENGTHS[$settings['length'] ?? ''][1] ?? null;
    }

    /**
     * The phrases of `never_say` a text uses, as the brand wrote them. A phrase is found as written, whole words in
     * any letter case: "cheap" is not found in "cheaper". The email is never changed for it: staff are told.
     *
     * @return list<string>
     */
    public static function bannedIn(string $text, array $settings): array
    {
        return array_values(array_filter((array) ($settings['never_say'] ?? []), fn ($phrase) => is_string($phrase) && $phrase !== ''
            && preg_match('/(?<![\pL\pN])'.preg_replace('/\s+/u', '\s+', preg_quote($phrase, '/')).'(?![\pL\pN])/iu', $text) === 1));
    }

    /** The body with the brand's closing line as its last line, added once: the mail app adds the signature after it. */
    public static function closed(string $body, array $settings): string
    {
        $line = trim((string) ($settings['closing_line'] ?? ''));
        $text = self::unclosed($body, $settings);

        return $line === '' || trim($text) === '' ? $body : rtrim($text)."\n\n".$line;
    }

    /** The body without the brand's closing line at its end: what the writer is handed when a draft is revised. */
    public static function unclosed(string $body, array $settings): string
    {
        $line = trim((string) ($settings['closing_line'] ?? ''));
        $text = rtrim($body);
        if ($line === '' || mb_strtolower(mb_substr($text, -mb_strlen($line))) !== mb_strtolower($line)) {
            return $body;
        }

        return rtrim(mb_substr($text, 0, -mb_strlen($line)));
    }

    /** Whether a stored or a sent value is one the setting takes. What is stored is read again: an old row never breaks a draft. */
    private static function fits(string $key, mixed $value): bool
    {
        return match ($key) {
            'model' => is_string($value) && in_array($value, self::capable(), true),
            'effort' => in_array($value, self::EFFORTS, true),
            'speed' => is_string($value) && isset(self::TIERS[$value]),
            'length' => $value === 'as_instructed' || (is_string($value) && isset(self::LENGTHS[$value])),
            'formality' => in_array($value, self::FORMALITIES, true),
            'greeting' => in_array($value, self::GREETINGS, true),
            'reply_style', 'proposal_style', 'follow_up_style' => is_string($value) && isset(self::STYLES[$key][$value]),
            'language' => $value === 'customer' || (is_string($value) && isset(self::LANGUAGES[$value])),
            'price_policy' => in_array($value, self::PRICE_POLICIES, true),
            'follow_up_after_days' => is_int($value) && $value >= self::FOLLOW_UP_DAYS[0] && $value <= self::FOLLOW_UP_DAYS[1],
            'open_points_named' => is_int($value) && $value >= self::OPEN_POINTS[0] && $value <= self::OPEN_POINTS[1],
            'closing_line' => is_string($value) && mb_strlen($value) <= self::CLOSING_LENGTH,
            'always_mention' => is_string($value) && mb_strlen($value) <= self::MENTION_LENGTH,
            'never_say' => is_array($value) && array_is_list($value) && count($value) <= self::PHRASES
                && array_all($value, fn ($phrase) => is_string($phrase) && mb_strlen($phrase) >= self::PHRASE_MIN && mb_strlen($phrase) <= self::PHRASE_LENGTH),
            default => false,
        };
    }

    /** What was sent, as it is kept: numbers as numbers, text on one line without stray spaces, each phrase once. */
    private static function tidied(array $input): array
    {
        $line = fn (mixed $text): string => trim(preg_replace('/\s+/u', ' ', str_replace("\0", '', (string) $text)) ?? '');
        foreach ($input as $key => $value) {
            $input[$key] = match ($key) {
                'follow_up_after_days', 'open_points_named' => (int) $value,
                'closing_line', 'always_mention' => $line($value),
                'never_say' => self::phrases(array_map($line, (array) $value)),
                default => $value,
            };
        }

        return $input;
    }

    /** @param list<string> $phrases */
    private static function phrases(array $phrases): array
    {
        $kept = [];
        foreach ($phrases as $phrase) {
            $phrase = self::unquoted($phrase);
            if (! array_any($kept, fn (string $other) => mb_strtolower($other) === mb_strtolower($phrase))) {
                $kept[] = $phrase;
            }
        }

        return $kept;
    }

    /** A phrase without the quotation marks and spaces around it. The marks are whole characters: never a byte of one. */
    private static function unquoted(string $phrase): string
    {
        return preg_replace('/^[\s"\'“”„«»]+|[\s"\'“”„«»]+$/u', '', $phrase) ?? $phrase;
    }

    /**
     * Why a line of the brand's own cannot be a setting, or null: it states an amount or a commercial rate the price
     * check would take out of any email (and the closing line is added after that check), or it changes payment or
     * agreed terms. Those belong in a quote, the knowledge answers or the business profile, where the checks read them.
     */
    private static function refusal(string $text): ?string
    {
        return match (true) {
            $text === '' => null,
            ! EmailPriceCheck::supported($text, []) => 'money',
            EmailTermsGuard::sentence($text, []) !== null => 'terms',
            default => null,
        };
    }

    private static function refuse(?string $reason): void
    {
        if ($reason !== null) {
            throw new AiHelperRefused('email_setting_'.$reason, $reason === 'money'
                ? 'A setting says how to write. A price, a discount or a currency belongs in a quote or the knowledge answers.'
                : 'A setting says how to write. Payment and cancellation terms belong in the business profile.', 422);
        }
    }

    private static function row(Brand $brand): ?CrmEmailSetting
    {
        return CrmEmailSetting::query()->where('organization_id', $brand->organization_id)->where('brand_id', $brand->id)->first();
    }
}
