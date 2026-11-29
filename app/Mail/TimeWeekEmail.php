<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

/** HexaTech Time Planner's Monday email: last week in short (2026-11-29). Its words come ready from WeekEmail. Queued. */
class TimeWeekEmail extends Mailable implements ShouldQueue
{
    use Queueable, SerializesModels;

    public $tries = 2;

    public $backoff = [120, 600];

    /** @param array<string, mixed> $lines */
    public function __construct(public array $lines)
    {
    }

    public function envelope(): Envelope
    {
        return new Envelope(subject: (string) $this->lines['subject']);
    }

    public function content(): Content
    {
        return new Content(view: 'emails.time-week', with: $this->lines);
    }
}
