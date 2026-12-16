<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;

class SignInCodeMail extends Mailable implements ShouldQueue, ShouldBeEncrypted
{
    use Queueable;

    public $tries = 3;
    public $backoff = [10, 30, 60];

    public function __construct(public string $code, public ?string $provider) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: 'Your HexaTech sign-in code');
    }

    public function content(): Content
    {
        return new Content(text: 'emails.staff-sign-in');
    }
}
