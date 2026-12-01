<?php

namespace App\Services\Time;

use App\Models\Organization;

/**
 * What every prompt of the planner's AI is told about the business (2026-12-01), in one shape for the day plan, the
 * week plan, the assistant, the coach and the drafts — so a prompt that says `business.rules` finds them there:
 *
 * - `business`: `name` (the brand's, with `organisation` beside it when that is another name), `kind` (the industry
 *   the organisation chose — never the platform's default, which called every business that never chose a hotel),
 *   `company` (the shared company profile's fields a manager lets the planner read: CompanyProfile), and the planner's
 *   own `about` (how the team works), `rules` and `goals` (Knowledge);
 * - `type_notes` and `task_notes`: a manager's notes, typical lengths and best times per task type and task.
 *
 * Only what is filled in is sent. Reads only.
 */
final class BusinessFacts
{
    /** The industries an organisation may choose, as a prompt says them; `other` and none say nothing. */
    private const KINDS = [
        'hotel' => 'hotel or accommodation', 'beauty' => 'beauty and wellness', 'medical' => 'medical practice',
        'restaurant' => 'restaurant or café', 'legal' => 'legal services', 'real_estate' => 'real estate',
        'education' => 'education', 'fitness' => 'fitness', 'services' => 'services',
    ];

    /** @var array<int, array<string, mixed>> */
    private array $memo = [];

    public function __construct(private readonly Knowledge $knowledge, private readonly CompanyProfile $company)
    {
    }

    /** @return array{business: array<string, mixed>, type_notes: ?array<string, mixed>, task_notes: ?array<string, mixed>} */
    public function for(int|Organization $org): array
    {
        $org = $org instanceof Organization ? $org : Organization::query()->findOrFail($org);

        return $this->memo[(int) $org->id] ??= $this->build($org);
    }

    /** @return array{business: array<string, mixed>, type_notes: ?array<string, mixed>, task_notes: ?array<string, mixed>} */
    private function build(Organization $org): array
    {
        $company = $this->company->forAi($org, $this->knowledge->companyUse());
        $name = $company['name'] ?? (string) $org->name;
        unset($company['name']);
        $context = $this->knowledge->context();
        $notes = $this->knowledge->forAi();

        return [
            'business' => array_filter([
                'name'         => $name,
                'organisation' => mb_strtolower($name) !== mb_strtolower((string) $org->name) ? (string) $org->name : null,
                'kind'         => self::KINDS[$org->explicit_industry ?? ''] ?? null,
                'company'      => $company ?: null,
                'about'        => $context['about'],
                'rules'        => $context['rules'],
                'goals'        => $context['goals'],
            ], fn ($v) => $v !== null && $v !== ''),
            'type_notes' => $notes['task_types'] ?? null,
            'task_notes' => $notes['tasks'] ?? null,
        ];
    }
}
