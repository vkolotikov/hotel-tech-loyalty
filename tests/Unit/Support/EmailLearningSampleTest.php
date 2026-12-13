<?php

namespace Tests\Unit\Support;

use App\Models\Guest;
use App\Services\Crm\EmailLearningSample;
use PHPUnit\Framework\TestCase;

final class EmailLearningSampleTest extends TestCase
{
    private const NOW = 1797206400;

    private function mail(string $subject, int $daysAgo, bool $sent = true, int $offset = 0): array
    {
        return [
            'subject' => $subject, 'sent_at' => gmdate('c', self::NOW - $daysAgo * 86400 + $offset),
            'direction' => $sent ? 'to_customer' : 'from_customer', 'delivery_state' => $sent ? 'sent' : 'received',
            'body' => $sent ? 'Would you like to confirm this finish?' : 'Private customer response.',
        ];
    }

    public function test_match_by_contact_and_subject_with_a_complete_seven_day_window(): void
    {
        $sample = new EmailLearningSample();
        $sample->add(new Guest(['email' => 'first@example.test']), ['state' => 'captured', 'messages' => [
            $this->mail('Other', 2, false), $this->mail('Atb.: Cards', 0, false),
            $this->mail('Cards', 7), $this->mail('Cards', 7), $this->mail('Early', 7, true, 1),
            $this->mail('Meeting', 8), $this->mail('Proof', 10), $this->mail('Re: Proof', 3, false, 1),
            $this->mail('Old', 35), $this->mail('Re: Old', 34, false),
        ]], self::NOW);
        $sample->add(new Guest(['email' => 'second@example.test']), ['state' => 'captured', 'messages' => [
            $this->mail('Re: Meeting', 6, false),
        ]], self::NOW);

        $this->assertSame(['sent' => 3, 'replied' => 1, 'rate' => 33], $sample->summary()['total']);
        $this->assertSame([true, false, false], array_column($sample->examples(), 'replied'));
        $this->assertNull($sample->evidence([1, 2, 3]));
    }

    public function test_incomplete_or_ambiguous_mail_is_not_counted_as_unanswered(): void
    {
        $sample = new EmailLearningSample();
        $guest = new Guest(['email' => 'third@example.test']);
        $sample->add($guest, ['state' => 'partial', 'messages' => [$this->mail('Cards', 14)]], self::NOW);
        $sample->add($guest, ['state' => 'captured', 'messages' => [
            $this->mail('Design', 20), $this->mail('Design', 20, false), $this->mail('', 20),
            $this->mail('Cards', 181),
        ]], self::NOW);

        $this->assertSame(1, $sample->summary()['skipped']);
        $this->assertSame(['sent' => 0, 'replied' => 0, 'rate' => null], $sample->summary()['total']);
    }
}
