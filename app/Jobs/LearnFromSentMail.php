<?php

namespace App\Jobs;

use App\Exceptions\AiHelperRefused;
use App\Models\Brand;
use App\Models\Guest;
use App\Models\Organization;
use App\Models\User;
use App\Services\Crm\CrmAccess;
use App\Services\Crm\EmailLearning;
use App\Services\Crm\EmailLearningAi;
use App\Services\Crm\EmailLearningSample;
use App\Services\Crm\LeadCorrespondenceSync;
use App\Services\Crm\SalesBrand;
use App\Services\Integrations\CrmMail;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

final class LearnFromSentMail implements ShouldQueue
{
    use Queueable;

    public int $tries = 1;
    public int $timeout = 480;

    public function __construct(public int $orgId, public int $brandId, public string $runId, public string $language)
    {
        $this->onQueue('ai');
    }

    public function handle(EmailLearning $learning, EmailLearningAi $ai, CrmMail $mail): void
    {
        $previous = [];
        foreach (['current_organization_id' => $this->orgId, 'current_brand_id' => $this->brandId] as $key => $id) {
            $previous[$key] = app()->bound($key) ? app($key) : null;
            app()->instance($key, $id);
        }
        try {
            $brand = Brand::query()->where('organization_id', $this->orgId)->find($this->brandId);
            if (! $brand || ! ($run = $learning->claim($brand, $this->runId))) {
                return;
            }

            [$org, $user] = $this->access($run->requested_by);
            EmailLearningAi::check($org);
            $learning->requireConnection($brand, $user, $run->mailbox_hash);
            $sample = new EmailLearningSample();
            $now = now()->timestamp;
            $since = $now - EmailLearningSample::DAYS * 86400;
            $end = microtime(true) + 320;
            $read = 0;
            foreach ($this->contacts() as $guest) {
                if (microtime(true) >= $end) {
                    break;
                }
                $connection = $learning->requireConnection($brand, $user, $run->mailbox_hash);
                $sample->add($guest, $mail->assistantHistory($guest, $connection, learningSince: $since), $now);
                $read++;
            }
            $report = ['checked' => $read, 'suggestions' => [], ...$sample->summary()];
            if ($read && $read === $report['skipped']) {
                $report['error'] = 'unreadable';
            } elseif ($report['contacts'] >= 2 && $report['total']['sent'] >= 3) {
                [$org, $user] = $this->access($run->requested_by);
                $learning->requireConnection($brand, $user, $run->mailbox_hash);
                $report['suggestions'] = $ai->suggest($sample, $org, $brand, $user, $this->language);
            } else {
                $report['insufficient'] = true;
            }
            $this->finish($report);
        } catch (AiHelperRefused $error) {
            $this->finish(['error' => $error->errorCode]);
        } catch (Throwable $error) {
            Log::warning('CRM email learning failed', ['brand_id' => $this->brandId, 'exception' => $error::class]);
            $this->finish(['error' => 'ai_failed']);
        } finally {
            foreach ($previous as $key => $value) {
                $value === null ? app()->forgetInstance($key) : app()->instance($key, $value);
            }
        }
    }

    private function access(int $actor): array
    {
        $org = Organization::findOrFail($this->orgId);
        $user = User::find($actor);
        if (! $org->is_active || ! $org->workspaceEnabled('crm') || ! $org->holdsModule('crm') || ! $user
            || (! $user->isPlatformAdmin() && (int) $user->organization_id !== $this->orgId) || ! CrmAccess::isManager($user)) {
            throw new AiHelperRefused('access_changed', 'Workspace access changed.', 403);
        }
        app(SalesBrand::class)->forSettings($user, $this->brandId);

        return [$org, $user];
    }

    /** Prefer established contacts with a recent lead update. Never ask the mailbox to enumerate unrelated mail. */
    private function contacts(): iterable
    {
        $ids = DB::table('inquiries')->where('organization_id', $this->orgId)->where('brand_id', $this->brandId)
            ->whereNotNull('guest_id')->groupBy('guest_id')
            ->orderByRaw('CASE WHEN MIN(created_at) <= ? THEN 0 ELSE 1 END', [now()->subDays(EmailLearningSample::WINDOW)])
            ->orderByRaw('MAX(updated_at) DESC')->orderByDesc('guest_id')->limit(200)->pluck('guest_id');
        $guests = Guest::query()->where('organization_id', $this->orgId)->whereIn('id', $ids)->whereNotNull('email')
            ->get()->keyBy('id');

        return $ids->map(fn ($id) => $guests->get($id))->filter(fn ($guest) => $guest && filter_var(trim($guest->email), FILTER_VALIDATE_EMAIL))
            ->unique(fn ($guest) => LeadCorrespondenceSync::emailIdentity($guest))->take(EmailLearningSample::CONTACTS);
    }

    private function finish(array $report): void
    {
        EmailLearning::finish($this->orgId, $this->brandId, $this->runId, $report);
    }

    public function failed(?Throwable $error): void
    {
        $this->finish(['error' => 'ai_failed']);
    }
}
