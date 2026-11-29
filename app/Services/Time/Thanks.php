<?php

namespace App\Services\Time;

use App\Models\PlannerThanks;
use App\Models\Staff;
use App\Models\User;
use App\Services\Appointments\VenueClock;
use Carbon\CarbonImmutable;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;

/**
 * Thanks (HexaTech Time Planner, 2026-11-29, the owner: "let's do next steps or improvements"): one colleague says
 * thank you to another — for a reason out of REASONS, with a short note if they like.
 *
 * It is the one thing of recognition that is kept (`planner_thanks`), because a person wrote it. It is worth **no
 * points** and moves nobody's place: the ranking stays what the tasks say, and a thank-you cannot be traded for one.
 * Three received in a week earn the Team player badge (Recognition), read from the rows each time like every badge.
 *
 * - Only between people on the planner's team list who have an account, in this organisation; never to oneself.
 * - At most DAILY_LIMIT a venue day from one person, and one a day to the same colleague (the table's unique index
 *   says so last; the check here says it first, under the sender's staff row lock).
 * - The sender can take a thank-you back on the day it was said; afterwards it stays.
 * - A person sees what they received and what they said today. Where the organisation switched recognition off there
 *   are no thanks either.
 */
final class Thanks
{
    public const REASONS = ['help', 'quality', 'speed', 'idea', 'teamwork'];

    public const DAILY_LIMIT = 3;

    public const NOTE_MAX = 200;

    /** How many thank-yous are answered (the newest), and how far back, in days. */
    public const SHOWN = 20;

    public const LOOK_BACK = 35;

    public function __construct(private readonly Team $team)
    {
    }

    /** Says thank you; refuses with the rule that was broken. */
    public function give(int $orgId, User $from, int $toUserId, string $reason, ?string $note): PlannerThanks
    {
        $this->assertOn();
        $to = $this->team->byUser($toUserId);
        if ($to === null || $toUserId === (int) $from->id || $this->team->byUser((int) $from->id) === null) {
            throw new TimeRefused('no_person', 'Choose a colleague from the team.', 422);
        }
        if (!in_array($reason, self::REASONS, true)) {
            throw new TimeRefused('invalid', 'Choose what the thanks are for.', 422);
        }
        $note = $note === null ? null : mb_substr(trim(preg_replace('/\s+/u', ' ', $note) ?? ''), 0, self::NOTE_MAX);
        $today = VenueClock::today($orgId);

        try {
            return DB::transaction(function () use ($from, $toUserId, $reason, $note, $today) {
                // One sender at a time, so two presses cannot both pass the day's limit.
                Staff::query()->where('user_id', $from->id)->where('is_active', true)->lockForUpdate()->first()
                    ?? throw TimeRefused::notFound();
                $said = PlannerThanks::query()->where('from_user_id', $from->id)->whereDate('thanked_on', $today)->get(['to_user_id']);
                if ($said->contains('to_user_id', $toUserId)) {
                    throw self::thankedToday();
                }
                if ($said->count() >= self::DAILY_LIMIT) {
                    throw new TimeRefused('thanks_limit', 'You have already said thanks ' . self::DAILY_LIMIT . ' times today.', 422, ['limit' => self::DAILY_LIMIT]);
                }

                return PlannerThanks::create([
                    'from_user_id' => (int) $from->id, 'to_user_id' => $toUserId, 'reason' => $reason,
                    'note' => $note === '' ? null : $note, 'thanked_on' => $today,
                ]);
            });
        } catch (UniqueConstraintViolationException) {
            // The index's rule is one a day from one person to another: that is what was broken.
            throw self::thankedToday();
        }
    }

    /** The sender takes back a thank-you they said today. */
    public function takeBack(int $orgId, User $from, int $id): void
    {
        $this->assertOn();
        $row = PlannerThanks::query()->where('id', $id)->where('from_user_id', $from->id)->first() ?? throw TimeRefused::notFound();
        if ($row->thanked_on->format('Y-m-d') !== VenueClock::today($orgId)) {
            throw new TimeRefused('thanks_kept', 'A thank-you can be taken back only on the day it was said.', 422);
        }
        $row->delete();
    }

    /**
     * What a person sees of thanks: what they received lately, what they said today, how many they may still say, and
     * the colleagues there are to thank.
     *
     * @return array<string, mixed>
     */
    public function for(int $orgId, User $user): array
    {
        if (Recognition::mode() === Recognition::OFF) {
            return ['on' => false];
        }
        $today = VenueClock::today($orgId);
        $since = CarbonImmutable::createFromFormat('!Y-m-d', $today, 'UTC')->subDays(self::LOOK_BACK)->toDateString();
        $buddies = Buddies::enabled();
        $who = function (int $userId) use ($buddies): ?array {
            $person = $this->team->byUser($userId);

            return $person === null ? null : ['person' => $person['key'], 'name' => $person['name'], 'buddy' => $buddies ? Buddies::shown($person) : null];
        };

        $received = [];
        foreach (PlannerThanks::query()->where('to_user_id', $user->id)->whereDate('thanked_on', '>=', $since)->orderByDesc('id')->limit(self::SHOWN)->get() as $row) {
            // Someone who has left the team since is not named; the thanks stay.
            $received[] = ['id' => (int) $row->id, 'from' => $who($row->from_user_id), 'reason' => $row->reason, 'note' => $row->note, 'on' => $row->thanked_on->format('Y-m-d')];
        }
        $given = [];
        foreach (PlannerThanks::query()->where('from_user_id', $user->id)->whereDate('thanked_on', $today)->orderBy('id')->get() as $row) {
            $given[] = ['id' => (int) $row->id, 'to' => $who($row->to_user_id), 'reason' => $row->reason, 'note' => $row->note];
        }
        $onTeam = $this->team->byUser((int) $user->id) !== null;
        $people = [];
        foreach ($this->team->people() as $p) {
            if ($p['has_account'] && (int) $p['user_id'] !== (int) $user->id) {
                $people[] = ['user_id' => (int) $p['user_id'], 'name' => $p['name'], 'buddy' => $buddies ? Buddies::shown($p) : null,
                    'thanked' => in_array($p['key'], array_column(array_filter(array_column($given, 'to')), 'person'), true)];
            }
        }

        return [
            'on'       => true,
            'today'    => $today,
            'reasons'  => self::REASONS,
            'limit'    => self::DAILY_LIMIT,
            'note_max' => self::NOTE_MAX,
            // Someone outside the team list can read but not say thanks.
            'left'     => $onTeam ? max(0, self::DAILY_LIMIT - count($given)) : 0,
            'received' => $received,
            'given'    => $given,
            'people'   => $people,
        ];
    }

    /**
     * How many thank-yous each person received from `from` to `to` (venue days), by key (`u<id>`).
     *
     * @return array<string, int>
     */
    public static function receivedBetween(string $from, string $to): array
    {
        $out = [];
        $rows = PlannerThanks::query()->whereDate('thanked_on', '>=', $from)->whereDate('thanked_on', '<=', $to)
            ->selectRaw('to_user_id, count(*) as received')->groupBy('to_user_id')->toBase()->get();
        foreach ($rows as $row) {
            $out['u' . (int) $row->to_user_id] = (int) $row->received;
        }

        return $out;
    }

    private function assertOn(): void
    {
        if (Recognition::mode() === Recognition::OFF) {
            throw new TimeRefused('recognition_off', 'Recognition is switched off.', 409);
        }
    }

    private static function thankedToday(): TimeRefused
    {
        return new TimeRefused('thanked_today', 'You have already thanked this colleague today.', 422);
    }
}
