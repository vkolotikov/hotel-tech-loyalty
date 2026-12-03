<?php

namespace Tests\Unit\Support;

use App\Services\AnalyticsService;
use App\Services\BusinessOutcomeReport;
use App\Services\Loyalty\Cards\CodeReader;
use App\Support\QueryString;
use ReflectionMethod;
use Symfony\Component\Finder\Finder;
use Tests\TestCase;

/**
 * A query string written by a stranger never becomes an exception.
 *
 * Nightwatch #37 (2026-10-20): "parse_str(): Input variable nesting level exceeded 64" from a visitor's referrer.
 * PHP raises that warning only where `display_errors` is off — production — and this application turns warnings into
 * exceptions, so the tests switch it off the way production has it and run inside the application (its error
 * handler is the thing being tested against).
 */
class QueryStringTest extends TestCase
{
    private string|false $displayErrors;

    protected function setUp(): void
    {
        parent::setUp();
        $this->displayErrors = ini_set('display_errors', '0');
    }

    protected function tearDown(): void
    {
        if ($this->displayErrors !== false) {
            ini_set('display_errors', $this->displayErrors);
        }
        parent::tearDown();
    }

    /** Keys nested one level deeper than PHP's `max_input_nesting_level` allows. */
    private static function tooDeep(): string
    {
        return 'a' . str_repeat('[]', (int) ini_get('max_input_nesting_level') + 1) . '=1';
    }

    public function test_the_application_does_turn_this_warning_into_an_exception(): void
    {
        // The premise: without it the tests below would pass on the code that crashed.
        $this->expectException(\ErrorException::class);
        $this->expectExceptionMessageMatches('/nesting level exceeded/');

        parse_str(self::tooDeep(), $ignored);
    }

    public function test_what_php_refuses_is_left_out_and_the_rest_is_read(): void
    {
        $this->assertSame(['utm_source' => 'google', 'utm_medium' => 'cpc'],
            QueryString::parse('utm_source=google&' . self::tooDeep() . '&utm_medium=cpc'));
        $this->assertSame([], QueryString::parse(''));
        $this->assertSame([], QueryString::parse(null));
        $this->assertSame(['a' => ['b' => 'c']], QueryString::parse('a[b]=c'));
    }

    public function test_a_value_that_is_not_text_reads_as_empty(): void
    {
        $pairs = QueryString::parse('utm_source[]=google&utm_medium=cpc');

        $this->assertSame('', QueryString::text($pairs, 'utm_source'));
        $this->assertSame('cpc', QueryString::text($pairs, 'utm_medium'));
        $this->assertSame('', QueryString::text($pairs, 'missing'));
    }

    public function test_a_crafted_referrer_is_still_given_a_channel(): void
    {
        $this->assertSame('google_ads',
            AnalyticsService::categorizeChannel('https://ads.example/?' . self::tooDeep() . '&utm_medium=cpc'));
        // An array where a word was expected: read as no word at all, never cast to "Array".
        $this->assertSame('referral',
            AnalyticsService::categorizeChannel('https://ads.example/?utm_source[]=google&utm_medium[]=cpc'));
        $this->assertSame('email',
            AnalyticsService::categorizeChannel('https://mail.example/?utm_medium=email'));
    }

    public function test_a_crafted_landing_address_is_still_given_a_source(): void
    {
        $entrySource = new ReflectionMethod(BusinessOutcomeReport::class, 'entrySource');

        $this->assertSame('google',
            $entrySource->invoke(null, 'https://venue.example/?' . self::tooDeep() . '&gclid=abc'));
        $this->assertSame('email',
            $entrySource->invoke(null, 'https://venue.example/?utm_medium=email'));
    }

    public function test_a_crafted_link_on_a_card_is_still_read(): void
    {
        $values = CodeReader::urlValues('https://venue.example/card/LS-000123?' . self::tooDeep());

        $this->assertSame(['LS-000123'], $values);
    }

    public function test_the_application_parses_a_query_string_only_through_the_helper(): void
    {
        // A bare parse_str() passes every test on a developer's machine and fails in production alone.
        $offenders = [];
        foreach ((new Finder())->files()->in(app_path())->name('*.php') as $file) {
            if (preg_match('/(?<![@\w>:])parse_str\s*\(/', $file->getContents()) && $file->getFilename() !== 'QueryString.php') {
                $offenders[] = $file->getRelativePathname();
            }
        }

        $this->assertSame([], $offenders);
    }
}
