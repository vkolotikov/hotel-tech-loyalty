<?php

namespace App\Services\Time;

use App\Http\Controllers\Api\V1\Admin\MeController;
use App\Models\User;
use Carbon\CarbonInterface;

/**
 * Last week in short, by email (HexaTech Time Planner, 2026-11-29): what My day shows for the first days of a week,
 * for a person who asked to have it sent on Monday (`users.wants_time_week_email`, off unless they switch it on).
 *
 * Every figure is Recognition's own answer for that person, so the email tells exactly what the organisation's choice
 * lets them see: their points and — where places are told — their place and the first three; the team's whole where
 * it is told. Nothing when recognition is off, the person is not on the team list, or last week left nothing to tell.
 * Words are the person's language (lang/<locale>/time_week.php). The organisation is bound by the caller.
 */
final class WeekEmail
{
    public function __construct(private readonly Recognition $recognition)
    {
    }

    /** @return array<string, mixed>|null the email's lines, or null when there is nothing to send */
    public function build(User $user, int $orgId, CarbonInterface $venueNow): ?array
    {
        $seen = $this->recognition->for($orgId, $user);
        $me = $seen['me'] ?? null;
        if (($seen['mode'] ?? Recognition::OFF) === Recognition::OFF || $me === null) {
            return null;
        }
        $mine = ($me['last_week']['points'] ?? 0) > 0 ? $me['last_week'] : null;
        $winners = $seen['last_week_winners'] ?? [];
        if ($mine === null && $winners === []) {
            return null;
        }

        $locale = in_array($user->language, MeController::SUPPORTED_LANGUAGES, true) ? (string) $user->language : 'en';
        $t = fn (string $key, array $replace = []) => __("time_week.{$key}", $replace, $locale);
        $base = rtrim((string) config('app.url'), '/');
        $monday = $venueNow->copy()->startOfWeek(CarbonInterface::MONDAY)->subDays(7);
        $range = $monday->locale($locale)->isoFormat($t('date_format')) . ' – ' . $monday->copy()->addDays(6)->locale($locale)->isoFormat($t('date_format'));
        $team = $seen['team']['last_week'] ?? null;

        return [
            'locale'   => $locale,
            'subject'  => $t('subject', ['range' => $range]),
            'eyebrow'  => $t('eyebrow'),
            'heading'  => $range,
            'greeting' => $t('greeting', ['name' => (string) $user->name]),
            'mine'     => $mine === null ? $t('fresh')
                : ($mine['rank'] !== null && $mine['of'] !== null
                    ? $t('mine_place', ['points' => $mine['points'], 'rank' => $mine['rank'], 'of' => $mine['of']])
                    : $t('mine', ['points' => $mine['points']])),
            'winnersTitle' => $winners === [] ? null : $t('winners'),
            'winners'  => array_map(fn (array $r) => [
                'rank'   => (int) $r['rank'],
                'name'   => $r['me'] ? $t('you') : (string) $r['name'],
                'points' => $t('points', ['points' => $r['points']]),
            ], $winners),
            'team'     => is_int($team) && $team > 0 ? $t('team', ['points' => $team]) : null,
            'level'    => $t('level', ['level' => $me['level']['level']]),
            'streak'   => $me['streak'] >= 2 ? $t('streak', ['days' => $me['streak']]) : null,
            'open'     => $t('open'),
            'openUrl'  => "{$base}/time/wins?span=past",
            'footer'   => $t('footer'),
        ];
    }
}
