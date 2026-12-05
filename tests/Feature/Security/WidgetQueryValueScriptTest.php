<?php

namespace Tests\Feature\Security;

use Illuminate\Foundation\Testing\DatabaseTransactions;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Concerns\SetsUpMinimalSchema;
use Tests\TestCase;

/**
 * The public widgets write a few query-string values into their inline
 * <script> as JavaScript literals: a member's name, email and phone when the
 * mobile app opens the widget in a WebView, a source tag and, for services,
 * the category, service and practitioner a landing page's link already chose.
 *
 * They were written as @json(request('prefill_name', '')). Blade's @json
 * splits its argument at commas to find the optional flags, so that compiled
 * to json_encode(request('prefill_name', ''), 512): the '' default sat where
 * the flags go, and Blade's own JSON_HEX_TAG | JSON_HEX_APOS | JSON_HEX_AMP |
 * JSON_HEX_QUOT were lost. json_encode still spells "/" as "\/", so
 * "</script>" could not close the block, but "<" and ">" went out as they
 * were, and a link carrying
 *
 *     /booking-widget?prefill_name=%3C!--%3Cscript%3E
 *
 * puts the browser's HTML parser into "script data double escaped": the real
 * </script> no longer ends the element, the script never runs and the rest of
 * the document is swallowed. Nothing of the sender's runs and nothing leaks;
 * whoever opened the link sees a widget that never loads.
 *
 * The fix is in how the literal is spelled, never in the value. Each test
 * reads the literal as the script would (a JSON string is a JavaScript
 * string), so an ordinary name, an omitted parameter and the crafted value
 * itself must all still arrive as the same string.
 *
 * As in WidgetColourInjectionTest, assertions run on a small extract and on
 * counts, never with the 104KB document as a haystack.
 */
class WidgetQueryValueScriptTest extends TestCase
{
    use DatabaseTransactions;
    use SetsUpMinimalSchema;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpBookingConfirmSchema();
    }

    /** The two that end a script early or keep it from ever ending. */
    private const CRAFTED = [
        'a comment and a script opened' => '<!--<script>',
        'a script closed and another opened' => '</script><script>alert(1)</script>',
    ];

    /**
     * Per route: where a value is written (a line of the script, with the
     * name's place marked) and, per query parameter, its name in the script
     * and what the script holds when the link does not carry it.
     */
    public static function publicWidgetRoutes(): array
    {
        return [
            'booking widget' => ['/booking-widget', 'var %s =', [
                'prefill_name'  => ['PREFILL_NAME', ''],
                'prefill_email' => ['PREFILL_EMAIL', ''],
                'prefill_phone' => ['PREFILL_PHONE', ''],
                'source'        => ['SOURCE_TAG', ''],
            ]],
            'services widget' => ['/services-widget', '%s:', [
                'category'      => ['presetCategory', ''],
                'service'       => ['presetService', ''],
                'master'        => ['presetMaster', ''],
                'prefill_name'  => ['prefillName', ''],
                'prefill_email' => ['prefillEmail', ''],
                'prefill_phone' => ['prefillPhone', ''],
                'source'        => ['source', 'widget'],
            ]],
        ];
    }

    private function page(string $uri, array $query = []): string
    {
        return $this->get($uri . ($query ? '?' . http_build_query($query) : ''))
            ->assertOk()
            ->getContent();
    }

    /**
     * One value as the page spells it: the text between the name and the end
     * of its line. Only a string or null counts, which is what tells the
     * services widget's config line from its later `source: CFG.source || …`.
     */
    private function literal(string $body, string $line, string $name): string
    {
        $start = str_replace(['%s', ' '], [preg_quote($name, '/'), '\s*'], $line);

        $found = preg_match('/^\s*' . $start . '\s*("(?:[^"\\\\]|\\\\.)*"|null)[;,]$/m', $body, $m);

        $this->assertSame(1, $found, "The page no longer writes {$name} as a string on a line of its own.");

        return $m[1];
    }

    #[DataProvider('publicWidgetRoutes')]
    public function test_a_crafted_value_never_reaches_the_script_unescaped(string $uri, string $line, array $values): void
    {
        $plain = $this->page($uri);

        foreach ($values as $parameter => [$name]) {
            foreach (self::CRAFTED as $what => $payload) {
                $body = $this->page($uri, [$parameter => $payload]);
                $literal = $this->literal($body, $line, $name);

                // An angle bracket is the whole trick: without one the HTML
                // parser has nothing to read inside the script.
                $this->assertDoesNotMatchRegularExpression('/[<>]/', $literal,
                    "{$uri} wrote ?{$parameter} ({$what}) into its script with the angle brackets as they came.");

                // Nowhere else either, and the page has the script elements it
                // had before, no more.
                $this->assertSame(0, substr_count($body, '<!--<script'),
                    "{$uri} reflects ?{$parameter}'s comment-and-script somewhere in the document.");
                $this->assertSame(0, substr_count($body, '<script>alert(1)'),
                    "{$uri} reflects ?{$parameter}'s script somewhere in the document.");
                $this->assertSame(substr_count($plain, '<script'), substr_count($body, '<script'),
                    "{$uri} gained a script opening from ?{$parameter}.");

                // Escaped, not dropped: the script still holds what the link said.
                $this->assertSame($payload, json_decode($literal),
                    "{$uri} changed the value of ?{$parameter} instead of only its spelling.");
            }
        }
    }

    #[DataProvider('publicWidgetRoutes')]
    public function test_an_ordinary_value_reaches_the_script_as_the_same_string(string $uri, string $line, array $values): void
    {
        // What the members' app sends for a signed-in member, and the ids a
        // landing page's "Book with …" link carries.
        $sent = array_intersect_key([
            'category'      => '12',
            'service'       => '340',
            'master'        => '7',
            'prefill_name'  => "Anne-Marie O'Brien & Sons",
            'prefill_email' => 'anne.marie+stay@example.com',
            'prefill_phone' => '+44 20 7946 0958',
            'source'        => 'mobile_app',
        ], $values);

        $body = $this->page($uri, $sent);

        foreach ($values as $parameter => [$name]) {
            $this->assertSame($sent[$parameter], json_decode($this->literal($body, $line, $name)),
                "{$uri} no longer hands ?{$parameter} to its script as it was sent.");
        }
    }

    #[DataProvider('publicWidgetRoutes')]
    public function test_an_omitted_value_keeps_its_default(string $uri, string $line, array $values): void
    {
        $body = $this->page($uri);

        foreach ($values as $parameter => [$name, $default]) {
            $this->assertSame($default, json_decode($this->literal($body, $line, $name)),
                "{$uri} changed what its script holds when the link carries no ?{$parameter}.");
        }
    }

    #[DataProvider('publicWidgetRoutes')]
    public function test_a_value_that_is_not_text_still_leaves_a_script_that_parses(string $uri, string $line, array $values): void
    {
        // Bytes that are not UTF-8 cannot be written as JSON at all. Without
        // JSON_PARTIAL_OUTPUT_ON_ERROR json_encode answers false, the page says
        // `var PREFILL_NAME = ;` and the whole script is a syntax error; with it
        // the value is null, which the script reads as "not given".
        foreach ($values as $parameter => [$name]) {
            $body = $this->get($uri . '?' . $parameter . '=%FF%FE')->assertOk()->getContent();

            $this->assertSame('null', $this->literal($body, $line, $name),
                "{$uri} no longer writes null for a ?{$parameter} that is not text.");
        }
    }

    public function test_a_list_where_the_stay_widget_expects_a_guests_detail_reads_as_not_given(): void
    {
        // ?prefill_name[]=x handed the script an array; `PREFILL_NAME.trim` is not a function and the script
        // stopped there, as it had for the crafted string. A list is nobody's name, email or phone.
        foreach (['prefill_name' => 'PREFILL_NAME', 'prefill_email' => 'PREFILL_EMAIL', 'prefill_phone' => 'PREFILL_PHONE'] as $parameter => $name) {
            foreach ([[$parameter => ['x']], [$parameter => ['a' => ['b' => 'c']]]] as $query) {
                $this->assertSame('""', $this->literal($this->page('/booking-widget', $query), 'var %s =', $name),
                    "/booking-widget hands its script a list for ?{$parameter}.");
            }
        }
    }

    public function test_the_stay_widgets_escape_covers_both_kinds_of_quote(): void
    {
        // Its esc() writes text and quoted attributes alike (value="…" of the details step). innerHTML alone
        // leaves quotes as they are, so a quote in a prefilled value ended the attribute. Seen in a browser on
        // 4 December; here only that the function still names both. The services widget's own escape always did.
        $body = $this->page('/booking-widget');

        $this->assertSame(1, preg_match('/^function esc\(s\) \{.*\}$/m', $body, $m), 'The stay widget no longer has its esc() on a line of its own.');
        $this->assertStringContainsString(".replace(/\"/g, '&quot;')", $m[0]);
        $this->assertStringContainsString(".replace(/'/g, '&#39;')", $m[0]);
    }

    /**
     * The mistake itself, wherever it is made. Blade finds @json's flags by
     * splitting the whole argument at commas, so the first comma has to be the
     * one before the flags: outside every bracket and every quote. A call or
     * an array written straight into the directive puts a comma inside, and
     * the value loses its escaping (a call) or the view no longer compiles (an
     * array, which was Nightwatch #17 and #18).
     */
    public function test_no_view_hands_json_a_value_with_a_comma_inside_it(): void
    {
        $found = [];
        $views = new \RecursiveIteratorIterator(
            new \RecursiveDirectoryIterator(resource_path('views'), \FilesystemIterator::SKIP_DOTS)
        );

        foreach ($views as $view) {
            if (! str_ends_with($view->getFilename(), '.blade.php')) {
                continue;
            }

            // Blade drops its comments before it reads a directive, and several of them explain this very
            // rule. Their line breaks stay, so a line reported below is the file's own.
            $source = preg_replace_callback('/\{\{--.*?--\}\}/s',
                fn (array $comment) => str_repeat("\n", substr_count($comment[0], "\n")),
                file_get_contents($view->getPathname()));

            for ($at = strpos($source, '@json('); $at !== false; $at = strpos($source, '@json(', $at + 1)) {
                $argument = self::upToTheClosingBracket($source, $at + strlen('@json('));
                $first = explode(',', $argument)[0];

                if ($first !== $argument && ! self::isWhole($first)) {
                    $found[] = str_replace(base_path() . DIRECTORY_SEPARATOR, '', $view->getPathname())
                        . ':' . (substr_count($source, "\n", 0, $at) + 1) . ' @json(' . $argument . ')';
                }
            }
        }

        $this->assertSame([], $found,
            'Take the value into a variable first, then write @json($value) or @json($value, $flags).');
    }

    /** The text from $from to the bracket that closes the directive. */
    private static function upToTheClosingBracket(string $source, int $from): string
    {
        [$depth, $quote] = [1, null];

        for ($i = $from, $end = strlen($source); $i < $end; $i++) {
            $c = $source[$i];

            if ($quote !== null) {
                if ($c === '\\') {
                    $i++;
                } elseif ($c === $quote) {
                    $quote = null;
                }
            } elseif ($c === "'" || $c === '"') {
                $quote = $c;
            } elseif ($c === '(') {
                $depth++;
            } elseif ($c === ')' && --$depth === 0) {
                return substr($source, $from, $i - $from);
            }
        }

        return substr($source, $from);
    }

    /** Every bracket and quote opened in it is closed in it. */
    private static function isWhole(string $php): bool
    {
        [$depth, $quote] = [0, null];

        for ($i = 0, $end = strlen($php); $i < $end; $i++) {
            $c = $php[$i];

            if ($quote !== null) {
                if ($c === '\\') {
                    $i++;
                } elseif ($c === $quote) {
                    $quote = null;
                }
            } elseif ($c === "'" || $c === '"') {
                $quote = $c;
            } elseif ($c === '(' || $c === '[' || $c === '{') {
                $depth++;
            } elseif ($c === ')' || $c === ']' || $c === '}') {
                $depth--;
            }
        }

        return $depth === 0 && $quote === null;
    }
}
