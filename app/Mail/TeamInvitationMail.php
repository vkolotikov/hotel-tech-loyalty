<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

/**
 * A teammate's invitation: the code and the link that sets their password (`/activate?email=…&code=…`).
 *
 * Queued like the other account mails (the verification code, the password reset), with the same three tries: it was
 * sent inside the administrator's request by `Mail::raw`, so one refused connection lost the email and the Team page
 * still said "Invite sent" (2026-12-02). Every copy of one invitation carries the same code — see
 * EmailVerificationCode::invitationFor().
 */
class TeamInvitationMail extends Mailable implements ShouldQueue
{
    use Queueable, SerializesModels;

    public $tries = 3;
    public $backoff = [10, 30, 60];

    public function __construct(
        public string $name,
        public string $organisation,
        public string $code,
        public string $link,
        public int $hours = 48,
    ) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: "You're invited to join {$this->organisation}");
    }

    public function content(): Content
    {
        return new Content(view: 'emails.team-invitation', text: 'emails.team-invitation-text');
    }
}
