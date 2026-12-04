<?php

namespace Tests\Feature\Security;

use Illuminate\Foundation\Testing\DatabaseTransactions;
use Symfony\Component\Finder\Finder;
use Tests\Concerns\SetsUpMinimalSchema;
use Tests\TestCase;

/**
 * What a link says to the public widgets is written into the page's own script, and nothing a link says may stop
 * that script from running.
 *
 * Both widgets read a few query values (a name, an email and a phone to prefill, the source, the preset category,
 * service and practitioner) with `@json(request('x', ''))`. Blade's `@json` splits its argument at every comma to
 * find the encoding options, so that compiled to `json_encode(request('x', ''), 512)`: the directive's default
 * escaping of `<`, `>`, `&`, `'` and `"` was gone. No script could be injected — `</script>` was still written as
 * `<\/script>` — but `<!--<script>` in one of those values puts the browser's parser into a state in which the
 * page's own closing tag no longer ends the script, and the widget stayed blank for whoever opened the link (seen
 * in a real browser, 2026-12-03; fixed on the owner's word, 2026-12-04).
 *
 * Nothing else about the pages changed: for a link without those five characters the page is byte for byte what it
 * was, and `ServicesWidgetDepositPageTest` holds the services page to its recorded fixture.
 *
 * Like WidgetColourInjectionTest, the assertions run on the few lines in question, never on the whole 128 KB page.
 */
class WidgetQueryValuesTest extends TestCase
{
    use DatabaseTransactions;
    use SetsUpMinimalSchema;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpBookingConfirmSchema();
    }

    /** Each widget with the query values its script reads, and how the script's line for each one begins. */
    public static function queryValues(): array
    {
        $cases = [];
        foreach ([
            '/booking-widget' => [
                'prefill_name' => 'var PREFILL_NAME  = ', 'prefill_email' => 'var PREFILL_EMAIL = ',
                'prefill_phone' => 'var PREFILL_PHONE = ', 'source' => 'var SOURCE_TAG    = ',
            ],
            '/services-widget' => [
                'category' => 'presetCategory: ', 'service' => 'presetService: ', 'master' => 'presetMaster: ',
                'prefill_name' => 'prefillName:  ', 'prefill_email' => 'prefillEmail: ',
                'prefill_phone' => 'prefillPhone: ', 'source' => 'source:       ',
            ],
        ] as $uri => $values) {
            foreach ($values as $key => $start) {
                $cases["{$uri} {$key}"] = [$uri, $key, $start];
            }
        }

        return $cases;
    }

    /** The JavaScript literal the page writes for one query value: what follows `$start` on its line. */
    private function written(string $uri, string $key, string $start, string $query): string
    {
        $body = $this->get($uri . '?' . $query)->assertOk()->getContent();
        $this->app['auth']->forgetGuards();

        $this->assertSame(1, preg_match('/^\s*' . preg_quote($start, '/') . '(.*?),?$/m', $body, $m),
            "{$uri} no longer writes {$key} on a line starting \"{$start}\".");

        return rtrim($m[1], ';');
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('queryValues')]
    public function test_a_value_cannot_put_markup_into_the_script(string $uri, string $key, string $start): void
    {
        foreach (['<!--<script>', '</script><script>alert(1)</script>', "'-alert(1)-'", '&lt;b&gt;'] as $value) {
            $literal = $this->written($uri, $key, $start, $key . '=' . rawurlencode($value));

            foreach (['<', '>', '&', "'"] as $character) {
                $this->assertStringNotContainsString($character, $literal,
                    "{$uri} wrote {$key} into its script with a bare {$character}.");
            }
            $this->assertSame($value, json_decode($literal), "The script must still receive what the link said.");
        }
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('queryValues')]
    public function test_an_ordinary_value_is_written_as_it_always_was(string $uri, string $key, string $start): void
    {
        // The fix changes nothing for a link without < > & ' " — the literal is the one those lines compiled to
        // before it (json_encode with 512 alone), so the page is the same bytes.
        $ordinary = ['Anna Smith', 'anna@example.com', '+371 2000 0000', '12', "Zo\u{eb} M\u{fc}ller", 'a/b', '5% off'];
        foreach ($ordinary as $value) {
            $this->assertSame(json_encode($value, JSON_PARTIAL_OUTPUT_ON_ERROR),
                $this->written($uri, $key, $start, $key . '=' . rawurlencode($value)));
        }
        $this->assertSame('"Anna Smith"', $this->written($uri, $key, $start, $key . '=Anna+Smith'));
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('queryValues')]
    public function test_a_link_without_the_value_gets_the_default_it_always_had(string $uri, string $key, string $start): void
    {
        $default = $uri === '/services-widget' && $key === 'source' ? '"widget"' : '""';

        $this->assertSame($default, $this->written($uri, $key, $start, 'lang=en'));
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('queryValues')]
    public function test_a_value_that_is_not_text_never_leaves_the_line_empty(string $uri, string $key, string $start): void
    {
        // Bytes that are not UTF-8 were written as null (the 512 those lines had by accident is
        // JSON_PARTIAL_OUTPUT_ON_ERROR). Without it json_encode() answers false, the line reads "var X = ;" and
        // the whole script is a syntax error: the fix keeps the flag on purpose.
        $this->assertSame('null', $this->written($uri, $key, $start, $key . '=%FF%FE'));
        $this->assertSame('["x"]', $this->written($uri, $key, $start, $key . '[]=x'));
    }

    public function test_no_view_hands_json_an_argument_with_a_comma_inside_it(): void
    {
        // @json($value) and @json($value, $flags) are the two shapes Blade can read. A comma anywhere deeper — a
        // function call's second argument, an array literal — is taken for the options and the flags are lost.
        $offenders = [];
        foreach ((new Finder())->files()->in(resource_path('views'))->name('*.blade.php') as $file) {
            $source = $file->getContents();
            $at = 0;
            while (($at = strpos($source, '@json(', $at)) !== false) {
                $depth = 0;
                $nested = false;
                for ($i = $at + 5, $length = strlen($source); $i < $length; $i++) {
                    $c = $source[$i];
                    if ($c === '(' || $c === '[') {
                        $depth++;
                    } elseif ($c === ')' || $c === ']') {
                        if (--$depth === 0) {
                            break;
                        }
                    } elseif ($c === ',' && $depth > 1) {
                        $nested = true;
                    }
                }
                // Prose about the directive (a comment that spells "@json(...)") is not a call.
                if ($nested && ! str_starts_with(substr($source, $at, 10), '@json(...)')) {
                    $offenders[] = $file->getRelativePathname() . ':' . (substr_count($source, "\n", 0, $at) + 1);
                }
                $at = $i;
            }
        }

        $this->assertSame([], $offenders, 'Read the value into a variable first, then @json($variable).');
    }
}
