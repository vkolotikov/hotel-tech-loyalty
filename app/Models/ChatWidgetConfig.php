<?php

namespace App\Models;

use App\Traits\BelongsToBrand;
use App\Traits\BelongsToOrganization;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Str;

class ChatWidgetConfig extends Model
{
    use BelongsToOrganization, BelongsToBrand, \App\Traits\KeepsRequiredColumns;

    /**
     * Required columns a form may send empty (KeepsRequiredColumns): a colour box cleared, a select set back to
     * nothing, a switch sent as null keeps what the widget has; every one has its default in the table.
     */
    public const REQUIRED = [
        'is_active', 'agent_status', 'widget_template', 'position', 'window_style',
        'primary_color', 'header_text_color', 'user_bubble_text', 'bot_bubble_text', 'chat_bg_color',
        'font_family', 'border_radius', 'header_style', 'show_branding', 'show_suggestions',
        'icon_style', 'launcher_shape', 'launcher_icon', 'launcher_animation', 'launcher_size',
        'lead_capture_enabled', 'lead_capture_delay', 'gdpr_consent_required', 'inbox_sound_enabled',
        'rating_prompt_enabled',
    ];

    protected $fillable = [
        'organization_id',
        'brand_id',
        'widget_key',
        'api_key',
        'company_name',
        'header_title',
        'header_subtitle',
        'welcome_message',
        'welcome_title',
        'welcome_subtitle',
        'input_placeholder',
        'input_hint_text',
        'show_suggestions',
        'suggestions',
        'assistant_avatar_url',
        'branding_text',
        'agent_status',
        'primary_color',
        'widget_template',
        'header_text_color',
        'user_bubble_color',
        'user_bubble_text',
        'bot_bubble_color',
        'bot_bubble_text',
        'chat_bg_color',
        'font_family',
        'border_radius',
        'show_branding',
        'header_style',
        'header_gradient_end',
        'window_style',
        'launcher_size',
        'position',
        'icon_style',
        'launcher_shape',
        'launcher_icon',
        'lead_capture_enabled',
        'lead_capture_fields',
        'lead_capture_delay',
        'offline_message',
        'handoff_whatsapp',
        'handoff_email',
        'is_active',
        'business_hours',
        'timezone',
        'gdpr_consent_required',
        'gdpr_consent_text',
        'inbox_sound_enabled',
        'rating_prompt_enabled',
        'rating_prompt_text',
        'canned_responses',
        'launcher_animation',
    ];

    protected $casts = [
        'lead_capture_fields' => 'array',
        'suggestions' => 'array',
        'show_suggestions' => 'boolean',
        'lead_capture_enabled' => 'boolean',
        'lead_capture_delay' => 'integer',
        'is_active' => 'boolean',
        'show_branding' => 'boolean',
        'border_radius' => 'integer',
        'launcher_size' => 'integer',
        'business_hours' => 'array',
        'canned_responses' => 'array',
        'gdpr_consent_required' => 'boolean',
        'inbox_sound_enabled' => 'boolean',
        'rating_prompt_enabled' => 'boolean',
    ];

    /**
     * Bust the WidgetChatController::getConfig cache whenever the
     * config row is saved or deleted. The cached payload also embeds
     * popup rules + voice config + business hours, so any admin
     * tweak here would otherwise take up to 60 s to appear on the
     * embedded customer site.
     */
    protected static function booted(): void
    {
        $bust = function (self $config) {
            if ($config->widget_key) {
                \App\Support\SharedCache::store()->forget('widget:config:' . $config->widget_key);
            }
        };
        static::saved($bust);
        static::deleted($bust);
    }

    public static function getForOrg(int $orgId): self
    {
        return static::where('organization_id', $orgId)->first()
            ?? new static([
                'organization_id' => $orgId,
                'widget_key' => Str::uuid()->toString(),
                'api_key' => Str::random(48),
                'company_name' => '',
                'primary_color' => '#c9a84c',
                'widget_template' => 'classic',
                'position' => 'bottom-right',
                'icon_style' => 'classic',
                'launcher_shape' => 'circle',
                'launcher_icon' => 'chat',
                'lead_capture_enabled' => true,
                'lead_capture_fields' => ['name' => true, 'email' => true, 'phone' => false],
                'is_active' => true,
            ]);
    }

    public function regenerateApiKey(): void
    {
        $this->update(['api_key' => Str::random(48)]);
    }

    /**
     * Generate a JavaScript embed snippet for website installation.
     */
    public function generateEmbedCode(string $baseUrl): string
    {
        $key = $this->widget_key;
        $apiBase = rtrim($baseUrl, '/') . '/api/v1/widget/' . $key;
        // Append the widget JS file's mtime as a cache-buster so each deploy
        // forces customer browsers to fetch the new version instead of
        // running an indefinitely-cached old build.
        $mtime = @filemtime(public_path('widget/hotel-chat.js')) ?: time();
        // Route through /w/chat.js (Laravel-served, minified + long-cached)
        // rather than the static /widget/hotel-chat.js path so customers
        // benefit from the 1-year Cache-Control + ETag + ~8 KiB minification.
        $src = rtrim($baseUrl, '/') . '/w/chat.js?v=' . $mtime;
        // Origin without trailing slash — used for preconnect / dns-prefetch
        // hints. Lighthouse flagged this origin as a preconnect candidate
        // with ~320ms LCP savings. The hints let the browser open the TCP
        // + TLS handshake to our domain in parallel with the customer
        // site's other resources, so the actual GET hits a warm connection.
        $origin = rtrim($baseUrl, '/');

        return <<<HTML
<link rel="preconnect" href="{$origin}" crossorigin>
<link rel="dns-prefetch" href="{$origin}">
<script>
(function(){var w=window,d=document;w.HotelChat={key:"{$key}",api:"{$apiBase}"};var s=d.createElement("script");s.src="{$src}";s.async=true;d.head.appendChild(s)})();
</script>
HTML;
    }

    /**
     * Generate an iframe embed code for simple installation.
     */
    public function generateIframeCode(string $baseUrl): string
    {
        return '<iframe src="' . rtrim($baseUrl, '/') . '/widget/chat/' . $this->widget_key
            . '" style="position:fixed;bottom:20px;right:20px;width:400px;height:600px;border:none;z-index:9999;" allow="microphone"></iframe>';
    }

    /**
     * Generate API-only integration info for custom implementations.
     */
    public function getApiInfo(string $baseUrl): array
    {
        $apiBase = rtrim($baseUrl, '/') . '/api/v1/widget/' . $this->widget_key;
        return [
            'widget_key' => $this->widget_key,
            'api_base'   => $apiBase,
            'endpoints'  => [
                'config'      => ['method' => 'GET',  'url' => $apiBase . '/config'],
                'init'        => ['method' => 'POST', 'url' => $apiBase . '/init'],
                'message'     => ['method' => 'POST', 'url' => $apiBase . '/message'],
                'lead'        => ['method' => 'POST', 'url' => $apiBase . '/lead'],
                'popup_rules' => ['method' => 'GET',  'url' => $apiBase . '/popup-rules'],
            ],
        ];
    }

    /**
     * Reduce an admin-typed WhatsApp number to what wa.me accepts: digits only,
     * international, no plus.
     *
     * Deliberately conservative about leading zeros. Stripping ALL of them
     * turns the UK national form "020 7123 4567" into "2071234567" — a
     * different and possibly real number. The venue's own customers would be
     * handed to a stranger while nothing looked broken, which is the worst kind
     * of bug this feature could have. Only the "00" international dialling
     * prefix is removed, since "0044…" and "+44…" mean the same thing. A
     * national number is left alone and simply fails to resolve, which is
     * visible and fixable.
     */
    public static function normaliseWhatsapp(?string $raw): ?string
    {
        $digits = preg_replace('/[^0-9]/', '', (string) $raw);

        if (str_starts_with($digits, '00')) {
            $digits = substr($digits, 2);
        }

        // Shortest plausible international number is ~8 digits. Below that it
        // is a typo, and no button beats a button that goes nowhere.
        return strlen($digits) >= 8 ? $digits : null;
    }
}
