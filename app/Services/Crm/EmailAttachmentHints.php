<?php

namespace App\Services\Crm;

/**
 * Whether a customer's message says a file came with it. The mail service hands the CRM a message's text and
 * nothing about its attachments, so a draft answered "please send the artwork" to a customer who had just sent
 * it (owner 2026-12-02). Until attachments themselves can be read, their words are: "attached", "im Anhang",
 * "ci-joint", a file's name, or a bare "here you are" in reply to our asking. It reads words, so it is a hint
 * for the writer and a note for staff, never a fact about what the file holds.
 */
final class EmailAttachmentHints
{
    private const SAYS = '/(?<![\pL\d])(?:attach(?:ed|ment|ments|ing)?|enclosed|please\s+find|find\s+(?:the\s+)?(?:file|artwork|logo|design)s?'
        .'|here\s+(?:you\s+(?:are|go)|it\s+is|they\s+are|is\s+(?:the|my|our|a)|are\s+(?:the|my|our))'
        .'|(?:sent|sending|send(?:ing)?\s+you|uploaded)\s+(?:you\s+)?(?:over\s+)?(?:the|a|an|my|our|some)?\s*(?:new\s+|updated\s+|vector\s+)?(?:file|files|artwork|logo|design|pdf|svg|mock-?up|photo|picture|image|screenshot)s?'
        .'|im\s+anhang|in\s+der\s+anlage|anbei|angehängt\pL*|beigefügt\pL*|anhänge\pL*|hier\s+(?:ist|sind)\s+(?:der|die|das|unser|mein)'
        .'|ci[-\s]joint\pL*|pi[èe]ces?\s+jointes?|en\s+pj|veuillez\s+trouver|voici\s+(?:le|la|les|notre|mon|ma)'
        .'|adjunt\pL*|anexo\pL*|aqu[ií]\s+(?:tiene|tienen|est[aá]|van?)|le\s+env[ií]o'
        .'|allegat\pL*|in\s+allegato|w\s+załączniku|załącz\pL*|pielikum\pL*|manuses|lisatud'
        .'|во\s+вложени\pL*|вложил\pL*|вложени\pL*|прикреп\pL*|прилага\pL*|высыла\pL*\s+(?:файл|макет|логотип)\pL*|вот\s+(?:файл|макет|логотип)\pL*)(?![\pL\d])/iu';

    /** A file by its name: "logo_final.pdf", "card back.ai". */
    private const FILE = '/(?<![\pL\d@\/.])[\pL\d][\pL\d()_\-]{0,60}\.(?:pdf|ai|eps|svg|png|jpe?g|tiff?|psd|cdr|indd|zip|rar|7z|docx?|xlsx?|pptx?|heic|webp)(?![\pL\d])/iu';

    /** A footer's "this email and any attachments are confidential" says nothing about a file. */
    private const BOILERPLATE = '/[^.!?\n]*(?:(?:any|its|all|the)\s+attachments?\s+(?:are|is|may|to\s+it)|e-?mail\s+and\s+(?:any\s+|its\s+)?attachments?|anhänge\s+(?:sind|ist)\s+vertraulich)[^.!?\n]*/iu';

    public static function mentioned(string $subject, string $body): bool
    {
        $text = (string) preg_replace(self::BOILERPLATE, ' ', $subject."\n".$body);

        return preg_match(self::SAYS, $text) === 1 || preg_match(self::FILE, $text) === 1;
    }
}
