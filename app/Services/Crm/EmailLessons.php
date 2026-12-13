<?php

namespace App\Services\Crm;

use App\Exceptions\AiHelperRefused;
use App\Models\Brand;
use App\Models\CrmEmailLesson;
use App\Models\Inquiry;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

/**
 * What a brand's email writer has been taught. A manager comments on a draft ("too long, lead with the price")
 * and asks for it to be remembered; the writer restates the comment as one instruction that holds for any
 * customer, and it is kept here and handed to every later draft as part of the company's style.
 *
 * A lesson is about how to write, never about what to charge or promise: one that names an amount, a discount,
 * a payment term or somebody's address is refused, and no server check (EmailPriceCheck, EmailTermsGuard) reads
 * a lesson as support for a figure or a term. The one writer of the table.
 */
final class EmailLessons
{
    /** Lessons kept for one brand. A longer list stops being read as a whole: tidy it before adding. */
    public const LIMIT = 40;

    public const LENGTH = 240;

    /** What the writer is handed: the active ones, oldest first, so a later lesson is read after an earlier one. */
    public static function forWriter(Brand $brand, string $mode = 'all'): array
    {
        return self::rows($brand)->where('is_active', true)->whereIn('applies_to', ['all', $mode])
            ->orderBy('id')->limit(self::LIMIT)->pluck('text')->all();
    }

    /** The settings page's list, newest first. */
    public function list(Brand $brand): array
    {
        return ['brand' => ['id' => (int) $brand->id, 'name' => $brand->name], 'limit' => self::LIMIT, 'length' => self::LENGTH,
            'lessons' => self::rows($brand)->orderByDesc('id')->get()->map(fn (CrmEmailLesson $row) => self::row($row))->all()];
    }

    /**
     * Keep what a comment taught. Nothing is kept, and null answered, when the text is refused, already known
     * or the list is full: a draft is never held up by what could not be learned from it.
     */
    public function learn(Brand $brand, User $user, ?Inquiry $lead, string $text, ?string $mailboxScope = null): ?array
    {
        try {
            return $this->keep($brand, $user, $text, $mailboxScope === null ? 'comment' : 'mailbox', $mailboxScope ?? 'all', $lead);
        } catch (AiHelperRefused $error) {
            if ($mailboxScope !== null) {
                throw $error; // An explicit approval can explain why a rule was refused.
            }

            return null;
        }
    }

    /** A lesson a manager writes by hand. */
    public function add(Brand $brand, User $user, string $text): array
    {
        return $this->keep($brand, $user, $text, 'manual', 'all', null);
    }

    private function keep(Brand $brand, User $user, string $text, string $source, string $scope, ?Inquiry $lead): array
    {
        $text = self::tidy($text);
        self::refuse(self::refusal($text));

        return DB::transaction(function () use ($brand, $user, $text, $source, $scope, $lead): array {
            Brand::query()->lockForUpdate()->find($brand->id);
            $known = self::rows($brand)->pluck('text')->all();
            self::refuse(count($known) >= self::LIMIT ? 'full' : (array_any($known, fn ($other) => self::same($other, $text)) ? 'known' : null));

            return self::row(CrmEmailLesson::create(['organization_id' => $brand->organization_id, 'brand_id' => $brand->id, 'text' => $text,
                'source' => $source, 'applies_to' => $scope, 'inquiry_id' => $lead?->id, 'created_by' => $user->id, 'is_active' => true]));
        });
    }

    /** Reword a lesson or switch it off. */
    public function update(Brand $brand, int $id, array $input): array
    {
        $row = self::rows($brand)->findOrFail($id);
        if (array_key_exists('text', $input)) {
            $text = self::tidy((string) $input['text']);
            self::refuse(self::refusal($text));
            $row->text = $text;
        }
        if (array_key_exists('is_active', $input)) {
            $row->is_active = (bool) $input['is_active'];
        }
        $row->save();

        return self::row($row);
    }

    public function remove(Brand $brand, int $id): void
    {
        self::rows($brand)->findOrFail($id)->delete();
    }

    /** Whether a lesson a draft reported is still there and in use. */
    public static function standing(Brand $brand, int $id): bool
    {
        return self::rows($brand)->whereKey($id)->where('is_active', true)->exists();
    }

    /**
     * Why a text cannot be a lesson, or null. Money, terms and contact details are facts of one enquiry or of the
     * company's price list: they belong in a quote, the knowledge answers or the profile, where the checks read them.
     */
    public static function refusal(string $text): ?string
    {
        return match (true) {
            mb_strlen($text) < 12 => 'short',
            mb_strlen($text) > self::LENGTH => 'long',
            EmailPriceCheck::amountsIn($text) !== [] || preg_match('/\d\s?%|[£€$¥₽]|(?<![\pL\d])(?:USD|EUR|GBP|AUD|CAD|NZD|CHF|SEK|NOK|DKK|PLN|JPY|SGD|HKD|AED)(?![\pL\d])/u', $text) === 1 => 'money',
            EmailTermsGuard::sentence($text, []) !== null => 'terms',
            preg_match('/[^\s@]+@[^\s@]+\.[a-z]{2,}|https?:\/\/|www\.|\+?\d[\d\s().-]{7,}\d/iu', $text) === 1 => 'contact',
            default => null,
        };
    }

    private static function refuse(?string $reason): void
    {
        if ($reason !== null) {
            throw new AiHelperRefused('lesson_'.$reason, match ($reason) {
                'short' => 'A lesson needs a few words.',
                'long' => 'A lesson is one short instruction.',
                'money' => 'A lesson says how to write. A price, a discount or a currency belongs in a quote or the knowledge answers.',
                'terms' => 'A lesson says how to write. Payment and cancellation terms belong in the business profile.',
                'contact' => 'A lesson carries no address, link or phone number.',
                'full' => 'The list is full. Remove a lesson before adding one.',
                default => 'This lesson is already in the list.',
            }, 422);
        }
    }

    private static function tidy(string $text): string
    {
        // Quotes are cut as characters, never as bytes: a byte-wise trim() given a typographic quote also takes the
        // bytes it shares with other letters, and left a Cyrillic sentence ending in half a letter.
        $text = preg_replace('/\s+/u', ' ', str_replace("\0", '', $text)) ?? '';

        return preg_replace('/^[\s"\'“”„«»]+|[\s"\'“”„«»]+$/u', '', $text) ?? trim($text);
    }

    /** The same instruction said again: the same words in any order, or nearly all of them. */
    public static function same(string $a, string $b): bool
    {
        $words = fn (string $text) => array_values(array_unique(array_filter(
            preg_split('/[^\pL\pN]+/u', mb_strtolower($text), -1, PREG_SPLIT_NO_EMPTY) ?: [], fn ($word) => mb_strlen($word) > 2)));
        [$one, $two] = [$words($a), $words($b)];
        $all = count(array_unique([...$one, ...$two]));

        return $all === 0 || count(array_intersect($one, $two)) / $all >= 0.8;
    }

    /** @return Builder<CrmEmailLesson> */
    private static function rows(Brand $brand): Builder
    {
        return CrmEmailLesson::query()->where('organization_id', $brand->organization_id)->where('brand_id', $brand->id);
    }

    private static function row(CrmEmailLesson $row): array
    {
        return ['id' => (int) $row->id, 'text' => $row->text, 'source' => $row->source, 'is_active' => (bool) $row->is_active,
            'applies_to' => $row->applies_to, 'inquiry_id' => $row->inquiry_id, 'created_at' => $row->created_at?->toISOString()];
    }
}
