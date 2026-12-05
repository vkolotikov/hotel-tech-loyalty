<?php

namespace App\Models;

use App\Traits\BelongsToBrand;
use App\Traits\BelongsToOrganization;
use DateTimeInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use InvalidArgumentException;

class KnowledgeItem extends Model
{
    use BelongsToOrganization, BelongsToBrand, \App\Traits\KeepsRequiredColumns;

    /** Required columns a form may send empty (KeepsRequiredColumns): emptying one keeps the answer's value. */
    public const REQUIRED = ['priority', 'is_active'];

    /**
     * How long a question may be: `knowledge_items.question` is varchar(500), and the knowledge base's own forms
     * hold one to that (KnowledgeBaseController). A writer that takes its question from somewhere longer cuts it
     * to this — a visitor's chat message may be 2000 characters — or PostgreSQL refuses the whole row.
     */
    public const QUESTION_LENGTH = 500;

    /**
     * Where an answer is used (`use_in`, owner 2026-12-05). `email` is every draft a person reads before it goes
     * out — the CRM's email drafts and the inbox's reply drafts; `chat` is the website's assistant, which answers
     * by itself. A reader that serves every channel asks for USE_ALL and gets only the answers meant for all.
     */
    public const USE_ALL = 'all';

    public const USE_EMAIL = 'email';

    public const USE_CHAT = 'chat';

    public const USE_IN = [self::USE_ALL, self::USE_EMAIL, self::USE_CHAT];

    /** How many markets one answer may name. */
    public const MARKETS_MAX = 40;

    /** The markets an answer may name: the 249 officially assigned ISO 3166-1 alpha-2 codes. */
    public const MARKETS = [
        'AD', 'AE', 'AF', 'AG', 'AI', 'AL', 'AM', 'AO', 'AQ', 'AR', 'AS', 'AT', 'AU', 'AW', 'AX', 'AZ', 'BA', 'BB', 'BD', 'BE', 'BF',
        'BG', 'BH', 'BI', 'BJ', 'BL', 'BM', 'BN', 'BO', 'BQ', 'BR', 'BS', 'BT', 'BV', 'BW', 'BY', 'BZ', 'CA', 'CC', 'CD', 'CF', 'CG',
        'CH', 'CI', 'CK', 'CL', 'CM', 'CN', 'CO', 'CR', 'CU', 'CV', 'CW', 'CX', 'CY', 'CZ', 'DE', 'DJ', 'DK', 'DM', 'DO', 'DZ', 'EC',
        'EE', 'EG', 'EH', 'ER', 'ES', 'ET', 'FI', 'FJ', 'FK', 'FM', 'FO', 'FR', 'GA', 'GB', 'GD', 'GE', 'GF', 'GG', 'GH', 'GI', 'GL',
        'GM', 'GN', 'GP', 'GQ', 'GR', 'GS', 'GT', 'GU', 'GW', 'GY', 'HK', 'HM', 'HN', 'HR', 'HT', 'HU', 'ID', 'IE', 'IL', 'IM', 'IN',
        'IO', 'IQ', 'IR', 'IS', 'IT', 'JE', 'JM', 'JO', 'JP', 'KE', 'KG', 'KH', 'KI', 'KM', 'KN', 'KP', 'KR', 'KW', 'KY', 'KZ', 'LA',
        'LB', 'LC', 'LI', 'LK', 'LR', 'LS', 'LT', 'LU', 'LV', 'LY', 'MA', 'MC', 'MD', 'ME', 'MF', 'MG', 'MH', 'MK', 'ML', 'MM', 'MN',
        'MO', 'MP', 'MQ', 'MR', 'MS', 'MT', 'MU', 'MV', 'MW', 'MX', 'MY', 'MZ', 'NA', 'NC', 'NE', 'NF', 'NG', 'NI', 'NL', 'NO', 'NP',
        'NR', 'NU', 'NZ', 'OM', 'PA', 'PE', 'PF', 'PG', 'PH', 'PK', 'PL', 'PM', 'PN', 'PR', 'PS', 'PT', 'PW', 'PY', 'QA', 'RE', 'RO',
        'RS', 'RU', 'RW', 'SA', 'SB', 'SC', 'SD', 'SE', 'SG', 'SH', 'SI', 'SJ', 'SK', 'SL', 'SM', 'SN', 'SO', 'SR', 'SS', 'ST', 'SV',
        'SX', 'SY', 'SZ', 'TC', 'TD', 'TF', 'TG', 'TH', 'TJ', 'TK', 'TL', 'TM', 'TN', 'TO', 'TR', 'TT', 'TV', 'TW', 'TZ', 'UA', 'UG',
        'UM', 'US', 'UY', 'UZ', 'VA', 'VC', 'VE', 'VG', 'VI', 'VN', 'VU', 'WF', 'WS', 'YE', 'YT', 'ZA', 'ZM', 'ZW',
    ];

    protected $fillable = [
        'organization_id',
        'brand_id',
        'category_id',
        'question',
        'answer',
        'keywords',
        'priority',
        'use_count',
        'is_active',
        'markets',
        'use_in',
        'always_in_emails',
        'valid_from',
        'valid_until',
    ];

    protected $casts = [
        'keywords' => 'array',
        'priority' => 'integer',
        'use_count' => 'integer',
        'is_active' => 'boolean',
        'markets' => 'array',
        'always_in_emails' => 'boolean',
    ];

    public function category()
    {
        return $this->belongsTo(KnowledgeCategory::class, 'category_id');
    }

    public function scopeActive($query)
    {
        return $query->where('is_active', true);
    }

    public function incrementUseCount(): void
    {
        $this->increment('use_count');
    }

    /**
     * The one rule for using an answer (owner 2026-12-05): every reader of answers asks here, and no reader
     * decides for itself. From a library the reader scoped (its organisation, its brand, the active rows):
     *
     *  - the channel and the dates are the database's (`usableOn`): the answer is for this channel or for all,
     *    and the venue's day is inside its dates;
     *  - with a market known, an answer is used when it names no market or names this one, and an answer for
     *    other markets is not used at all;
     *  - with no market known, the answers that name no market are `sure`. Those that name one are `labelled`:
     *    a reader may use them only where nothing sure answers the question, and hands each over with its
     *    markets in its title (`labelled()`), so that nobody presents it as holding everywhere.
     *
     * The markets are filtered here, in PHP, after one small query for the rows that name any: a library is a
     * few hundred rows, and a JSON condition that reads the same on PostgreSQL and SQLite is not worth having.
     * With no answer scoped, `sure` is the library with the channel and date conditions and nothing else.
     *
     * @param  Builder<KnowledgeItem>  $answers  the library, consumed: pass a fresh query
     * @param  string  $day  the venue's day, `Y-m-d` (App\Services\Appointments\VenueClock::today)
     * @return array{sure: Builder<KnowledgeItem>, labelled: ?Builder<KnowledgeItem>, markets: array<int, list<string>>}
     */
    public static function usableFor(Builder $answers, string $channel, ?string $market, string $day): array
    {
        $answers->usableOn($channel, $day);
        $scoped = [];
        // Only the two columns are read: whatever relations and order the reader asked for are its own business.
        foreach ((clone $answers)->setEagerLoads([])->reorder()->whereNotNull($answers->qualifyColumn('markets'))->get(['id', 'markets']) as $row) {
            if ($codes = $row->marketList()) {
                $scoped[(int) $row->id] = $codes;
            }
        }
        $market = $market === null ? null : strtoupper($market);
        $others = array_keys(array_filter($scoped, fn (array $codes) => $market === null || ! in_array($market, $codes, true)));
        $unknown = $market === null && $scoped !== [];

        return [
            'sure' => $others ? (clone $answers)->whereKeyNot($others) : clone $answers,
            'labelled' => $unknown ? (clone $answers)->whereKey(array_keys($scoped)) : null,
            'markets' => $unknown ? $scoped : [],
        ];
    }

    /**
     * The channel and the dates of the rule. `$channel` USE_ALL asks for what serves every channel.
     *
     * @param  Builder<KnowledgeItem>  $query
     * @return Builder<KnowledgeItem>
     */
    public function scopeUsableOn(Builder $query, string $channel, string $day): Builder
    {
        if (! in_array($channel, self::USE_IN, true)) {
            throw new InvalidArgumentException('Unknown knowledge channel: '.$channel);
        }
        [$from, $until] = [$query->qualifyColumn('valid_from'), $query->qualifyColumn('valid_until')];

        return $query->whereIn($query->qualifyColumn('use_in'), array_values(array_unique([self::USE_ALL, $channel])))
            ->where(fn ($q) => $q->whereNull($from)->orWhere($from, '<=', $day))
            ->where(fn ($q) => $q->whereNull($until)->orWhere($until, '>=', $day));
    }

    /** A scoped answer's title as it is handed over where the market is not known: "Course prices (for: GB, IE)". */
    public static function labelled(string $title, array $markets): string
    {
        return $markets ? $title.' (for: '.implode(', ', $markets).')' : $title;
    }

    /** The markets this answer names; none is every market. */
    public function marketList(): array
    {
        $stored = $this->markets;

        return is_array($stored) ? array_values(array_filter($stored, fn ($code) => is_string($code) && preg_match('/^[A-Z]{2}$/', $code) === 1)) : [];
    }

    /** Where the venue's day stands against the answer's dates: `current`, `upcoming` or `expired`. */
    public function validityOn(string $day): string
    {
        return match (true) {
            $this->valid_from !== null && $this->valid_from > $day => 'upcoming',
            $this->valid_until !== null && $this->valid_until < $day => 'expired',
            default => 'current',
        };
    }

    /**
     * Upper-case, once each, in the list's order; an empty list is stored as NULL, which is every market.
     * A code that is no country is refused aloud: dropped in silence, the answer would read as every market's.
     */
    public function setMarketsAttribute(mixed $value): void
    {
        $codes = [];
        foreach (is_array($value) ? $value : [] as $code) {
            $code = is_string($code) ? strtoupper(trim($code)) : '';
            if (! in_array($code, self::MARKETS, true)) {
                throw new InvalidArgumentException('A knowledge answer\'s market is an ISO 3166-1 alpha-2 code.');
            }
            $codes[$code] = true;
        }
        if (count($codes) > self::MARKETS_MAX) {
            throw new InvalidArgumentException('A knowledge answer names at most '.self::MARKETS_MAX.' markets.');
        }
        $this->attributes['markets'] = $codes ? json_encode(array_keys($codes)) : null;
    }

    /** A plain `Y-m-d`, written and read as that: never an instant, so no zone can move it a day. */
    public function setValidFromAttribute(mixed $value): void
    {
        $this->attributes['valid_from'] = self::day($value);
    }

    public function setValidUntilAttribute(mixed $value): void
    {
        $this->attributes['valid_until'] = self::day($value);
    }

    public function getValidFromAttribute(mixed $value): ?string
    {
        return self::day($value);
    }

    public function getValidUntilAttribute(mixed $value): ?string
    {
        return self::day($value);
    }

    private static function day(mixed $value): ?string
    {
        if ($value instanceof DateTimeInterface) {
            return $value->format('Y-m-d');
        }
        $value = is_string($value) ? substr(trim($value), 0, 10) : '';

        return preg_match('/^\d{4}-\d{2}-\d{2}$/', $value) === 1 ? $value : null;
    }
}
