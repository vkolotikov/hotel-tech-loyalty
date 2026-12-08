<?php

namespace App\Services\Crm;

use App\Services\Integrations\CrmMail;

/** Extract the author's contribution while retaining otherwise missing quoted history separately. */
final class AssistantEmailText
{
    private const QUOTE_HEADER = '/^(?:[-_]{2,} *(?:original message|forwarded message|message d.origine|ursprüngliche nachricht) *[-_]*|begin forwarded message:|(?:On|Am|Le|El) [^\n]{3,300}(?:\n{1,2}[^\n]{1,200})? (?:wrote|schrieb(?: [^:\n]+)?|a écrit|escribió) *:|(?:From|Von|De|От) *:[^\n]*\n+(?:Sent|Date|To|Gesendet|An|Envoyé|À|Para|Enviado|Отправлено|Кому) *:[^\n]*)/imu';

    /** A delivery acknowledgement with an ordinary subject. Never classify a quoted receipt or an order update by its footer. */
    public static function automaticReceipt(string $body): bool
    {
        $body = preg_split(self::QUOTE_HEADER, str_replace("\r\n", "\n", $body), 2)[0];
        $body = preg_replace('/^>.*$/mu', '', $body);
        if (!preg_match('/^\h*(?:this is an? (?:automatic|automated) (?:acknowledg[e]?ment|receipt|reply|response)|ceci est un accusé de réception automatique|dies ist eine automatische (?:empfangsbestätigung|eingangsbestätigung)|este es un acuse de recibo automático)[.!]?\h*$/imu', $body)) {
            return false;
        }
        if (preg_match('/[?？]|\b(?:please (?:send|confirm|provide|approve)|payment|invoice|dispatched|approved|commande|facture|freigegeben|rechnung|pedido|factura)\b/iu', $body)) {
            return false;
        }

        return preg_match('/\b(?:we(?:[’\']ve| have)? received your (?:e-?mail|enquiry|inquiry|message)|your (?:e-?mail|message) has been received|nous avons (?:bien )?reçu votre (?:message|courriel)|wir haben ihre (?:nachricht|e-mail) erhalten|hemos recibido (?:su|tu) (?:mensaje|correo))\b/iu', $body) === 1;
    }

    public static function messages(array $messages, bool $keepCustomerSignatures = false): array
    {
        $quoted = [];
        $authored = [];
        foreach ($messages as $index => $message) {
            $body = self::redact($message['body']);
            $body = str_replace(["\r\n", "\r", "\u{00a0}", "\u{202f}"], ["\n", "\n", ' ', ' '], $body);
            $body = preg_replace('/^ +| +$/m', '', $body);
            $body = preg_replace('/\n{3,}/', "\n\n", $body);
            [$new, $old] = array_pad(preg_split(self::QUOTE_HEADER, $body, 2), 2, '');
            // Inline replies after > lines are still the sender's own words.
            preg_match_all('/^>.*$/m', $new, $lines);
            $new = preg_replace('/^>.*(?:\n|$)/m', '', $new);
            $messages[$index]['body'] = self::withoutFooter($new, $keepCustomerSignatures && $message['direction'] === 'from_customer');
            $authored[] = self::fingerprint($messages[$index]['body']);
            // Exclude the remaining Outlook address headers from quoted evidence.
            $old = preg_replace('/^(?:(?:From|Sent|To|Cc|Subject|Date|Von|An|Betreff|De|À|Objet|Asunto|Кому|Тема) *:[^\n]*\n+)*/iu', '', ltrim($old));
            $old = preg_replace('/^[ \t]*(?:>[ \t]*)+/m', '', implode("\n", $lines[0])."\n".$old);
            $quoted[$index] = self::withoutFooter(preg_split(self::QUOTE_HEADER, $old, 2)[0]);
        }


        // Retain only text that the customer actually quoted from an earlier verified sender in the same thread.
        $receipts = [];
        foreach ($messages as $i => $row) {
            $subject = CrmMail::conversationSubject($row);
            if ($row['direction'] === 'from_customer' && $subject !== '' && $quoted[$i] !== '' && ($at = strtotime((string) $row['sent_at']))) {
                $receipts[$subject][] = ['at' => $at, 'text' => self::fingerprint($quoted[$i])];
            }
        }
        $unique = [];
        $seenMessages = [];
        $known = array_fill_keys($authored, true);
        foreach ($messages as $index => $message) {
            $key = serialize([$message['sent_at'], $message['direction'], $message['subject'], $message['body'], $quoted[$index]]);
            if ($message['sent_at'] !== null && isset($seenMessages[$key])) {
                continue;
            }
            $seenMessages[$key] = true;
            if (($message['from_verified_team_sender'] ?? false) && $message['direction'] !== 'from_customer' && ($at = strtotime((string) $message['sent_at']))) {
                $later = array_filter($receipts[CrmMail::conversationSubject($message)] ?? [], fn ($r) => $r['at'] > $at);
                $confirmed = [];
                $remaining = 2200;
                foreach (preg_split('/\R+/u', $message['body']) as $line) {
                    $text = self::fingerprint($line);
                    $length = mb_strlen($line) + 1;
                    if ($length <= $remaining && mb_strlen($text) >= 40 && array_any($later, fn ($r) => str_contains($r['text'], $text))) {
                        $confirmed[] = trim($line);
                        $remaining -= $length;
                    }
                }
                if ($confirmed) {
                    $message['customer_quoted_team_text'] = implode("\n", array_unique($confirmed));
                }
            }
            unset($message['from_verified_team_sender']);
            $fingerprint = self::fingerprint($quoted[$index]);
            if ($fingerprint !== '' && ! isset($known[$fingerprint])) {
                $message['quoted_context'] = mb_substr($quoted[$index], 0, 2200);
                $known[$fingerprint] = true;
            }
            $unique[] = $message;
        }

        return $unique;
    }

    /** Redact explicitly assigned credentials wherever a provider payload includes free text. */
    public static function redact(string $text): string
    {
        $label = '(?:password|passphrase|mot de passe|passwort|contraseña|пароль|api[ _-]?key|access[ _-]?token|client[ _-]?secret|one[- ]time (?:password|passcode))';
        $text = preg_replace('~^\h*'.$label.'\h*\R(?:\h*\R)*\h*[^\r\n]+~imu', '[access detail removed]', $text);
        $text = preg_replace('~\b'.$label.'\h*(?:[:=]|\bis\b|\h[-–]\h)\h*(?:\R\h*)*[^\r\n]+~iu', '[access detail removed]', $text);
        $text = preg_replace('~([?&](?:token|access_token|refresh_token|api_key|signature|x-amz-signature|x-goog-signature)=)[^&#\s]+~iu', '$1[removed]', $text);

        return preg_replace('~\bBearer\h+[A-Za-z0-9._\~+/\-=]{8,}~iu', '[access detail removed]', $text);
    }

    private static function fingerprint(string $body): string
    {
        return mb_strtolower(trim(preg_replace('/\s+/u', ' ', $body)));
    }

    /**
     * Where a legal notice begins: what follows is not the sender's message. A notice is told by its heading ("AVISO
     * LEGAL:", "CONFIDENTIALITY NOTICE") or by a line that opens on the message itself and names secrecy or its
     * addressee ("This message is intended solely for the addressee…"), in the languages customers write in. Read as
     * the customer's words, "do not disclose the information in this message or in any attachment" and "este mensaje
     * y sus archivos adjuntos van dirigidos…" told the writer that a file had come (the final check of 2026-12-06).
     */
    private const NOTICE = '/^[ \t>*_]*(?:(?:notice|note|important|warning|disclaimer)\s*[:\-–]\s*)?(?:'
        .'(?:confidentiality|legal|privacy|e-?mail)\s+(?:notice|disclaimer|warning)\b|disclaimer\s*:'
        .'|all\s+details\s+contained\s+within\s+this\s+e-?mail\b'
        .'|this\s+(?:e-?mail|message|communication|transmission)\b[^\n]{0,160}\b(?:confidential|privileged|intended\s+(?:solely|only|exclusively)|intended\s+recipient|addressee)'
        .'|the\s+(?:information|contents?)\s+(?:contained\s+)?(?:in|of)\s+this\s+(?:e-?mail|message|communication)\b[^\n]{0,160}\b(?:confidential|privileged|intended)'
        .'|if\s+you\s+(?:are\s+not|have\s+received)\b[^\n]{0,80}\b(?:intended\s+recipient|in\s+error)'
        .'|aviso\s+(?:legal|de\s+confidencialidad)\b|advertencia\s+legal\b|protecci[óo]n\s+de\s+datos\s*:'
        .'|este\s+(?:mensaje|correo|e-?mail)\b[^\n]{0,160}\b(?:confidencial|destinatari)'
        .'|(?:vertraulichkeitshinweis|rechtlicher\s+hinweis|haftungsausschluss)\b'
        .'|diese\s+(?:e-?mail|nachricht)\b[^\n]{0,160}\b(?:vertraulich|adressat|empfänger)'
        .'|avis\s+de\s+confidentialité\b|ce\s+(?:message|courriel|courrier|mail|e-?mail)\b[^\n]{0,160}\b(?:confidentiel|destinataire)'
        .'|(?:avviso|nota)\s+di\s+riservatezza\b|(?:questo|il\s+presente)\s+(?:messaggio|e-?mail)\b[^\n]{0,160}\b(?:riservat|confidenzial|destinatari)'
        .'|aviso\s+de\s+confidencialidade\b|esta\s+mensagem\b[^\n]{0,160}\b(?:confidencial|destinat[áa]rio)'
        .'|dit\s+(?:e-?mail)?bericht\b[^\n]{0,160}\b(?:vertrouwelijk|geadresseerde)'
        .'|augstākminētā\s+informācija\b[^\n]{0,80}\bkonfidenci|š[iī]s?\s+(?:e-?pasts|e-?pasta\s+vēstule|ziņojums)\b[^\n]{0,160}\bkonfidenci'
        .'|see\s+e-?kiri\b[^\n]{0,160}\bkonfidentsiaal|ta\s+wiadomość\b[^\n]{0,160}\bpoufn|(?:это|данное)\s+(?:сообщение|письмо)\b[^\n]{0,160}\bконфиденциальн'
        .')/imu';

    private static function withoutFooter(string $body, bool $keepSignature = false): string
    {
        $body = preg_split('/^(?:Sent from my (?:iPhone|iPad|Android)\b|Get Outlook for (?:iOS|Android)\b)/imu', $body, 2)[0];
        // A question below such a line is the sender's own, and stays: a notice asks nothing.
        if (preg_match(self::NOTICE, $body, $notice, PREG_OFFSET_CAPTURE) && ! preg_match('/[?？]/u', substr($body, $notice[0][1]))) {
            $body = substr($body, 0, $notice[0][1]);
        }
        $closing = '/^(?:(?:best|kind|warm(?:est)?) regards|regards|best wishes|sincerely|cordialement|bien à vous|mit freundlichen grüßen|saludos(?: cordiales)?|thanks(?: again)?|thank you(?: very much)?|merci(?: beaucoup)?|lugupidamisega|parimate soovidega)[,.! ]*$/imu';
        if (!$keepSignature && preg_match($closing, $body, $match, PREG_OFFSET_CAPTURE)) {
            $tail = substr($body, $match[0][1] + strlen($match[0][0]));
            // Keep postscript questions, instructions and specifications below an apparent sign-off.
            if (! preg_match('/[?？]|^(?:P\.?S\.?\b|\d+[.)]\s)|[.!](?:\s|$)|\b(?:please|confirm|attach\w*|quantity|deadline|need|must|should|prefer|size|units?|mm|cm|pcs|pieces|merci de|bitte)\b/imu', $tail)) {
                $before = trim(substr($body, 0, $match[0][1]));
                $body = $before !== '' ? $before : $match[0][0];
            }
        }

        return trim(preg_replace('/\n{3,}/', "\n\n", $body));
    }
}
