<?php

namespace Tests\Feature\Widget;

use App\Models\ChatWidgetConfig;
use Illuminate\Support\Str;
use Tests\TestCase;

class WidgetScriptCacheTest extends TestCase
{
    public function test_same_size_and_timestamp_do_not_reuse_an_old_widget_body_or_embed_url(): void
    {
        $originalPublic = public_path();
        $root = sys_get_temp_dir().'/widget-script-'.Str::uuid();
        mkdir($root.'/widget', 0700, true);
        $file = $root.'/widget/hotel-chat.js';
        $widget = new ChatWidgetConfig(['widget_key' => 'example']);
        $this->app->usePublicPath($root);

        try {
            file_put_contents($file, 'window.version = 1;');
            touch($file, 315532801);
            $first = $this->get('/w/chat.js')->assertOk();
            $firstTag = $first->headers->get('ETag');
            $firstEmbed = $widget->generateEmbedCode('https://example.test');
            $this->assertNotEmpty($firstTag);

            file_put_contents($file, 'window.version = 2;');
            touch($file, 315532801);
            clearstatcache(true, $file);
            $second = $this->get('/w/chat.js', ['If-None-Match' => $firstTag])->assertOk();
            $this->assertMatchesRegularExpression('/version\s*=\s*2/', $second->getContent());
            $this->assertNotSame($first->getContent(), $second->getContent());
            $this->assertNotSame($firstTag, $second->headers->get('ETag'));
            $this->assertNotSame($firstEmbed, $widget->generateEmbedCode('https://example.test'));
            $this->get('/w/chat.js', ['If-None-Match' => $second->headers->get('ETag')])->assertStatus(304);
        } finally {
            $this->app->usePublicPath($originalPublic);
            if (is_file($file)) unlink($file);
            rmdir($root.'/widget');
            rmdir($root);
        }
    }
}
