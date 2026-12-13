<?php

namespace App\Services\Crm;

use App\Exceptions\AiHelperRefused;
use App\Jobs\LearnFromSentMail;
use App\Models\Brand;
use App\Models\CrmMailConnection;
use App\Models\Organization;
use App\Models\User;
use App\Services\Integrations\CrmMail;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Throwable;

/** One manager review per brand. A scan can only suggest. Only an explicit approval calls EmailLessons. */
final class EmailLearning
{
    private const TIMEOUT = 15;

    public function __construct(private readonly CrmMail $mail, private readonly MailConnections $connections) {}

    public function data(Brand $brand, User $user): array
    {
        $row = $this->rows($brand)->first();
        $connection = $this->connection($brand, $user);
        $run = null;
        if ($row && $connection && $row->mailbox_hash === $this->fingerprint($connection)) {
            $expired = $this->expired($row);
            $run = ['id' => $row->run_id, 'status' => $expired ? 'failed' : $row->status,
                'started_at' => Carbon::parse($row->started_at)->toISOString(),
                ...($expired ? ['error' => 'timeout'] : json_decode($row->report ?? '{}', true))];
        }

        return ['brand' => ['id' => (int) $brand->id, 'name' => $brand->name], 'connected' => (bool) $connection,
            'days' => EmailLearningSample::DAYS, 'window' => EmailLearningSample::WINDOW, 'limit' => EmailLearningSample::CONTACTS,
            'length' => EmailLessons::LENGTH, 'run' => $run];
    }

    public function start(Organization $org, Brand $brand, User $user, string $language): void
    {
        abort_unless((int) $brand->organization_id === (int) $org->id, 404);
        EmailLearningAi::check($org);
        $id = DB::transaction(function () use ($brand, $user) {
            Brand::query()->lockForUpdate()->findOrFail($brand->id);
            $connection = $this->requireConnection($brand, $user);
            $row = $this->rows($brand)->lockForUpdate()->first();
            $hash = $this->fingerprint($connection);
            if ($row && $row->mailbox_hash === $hash && in_array($row->status, ['queued', 'running'], true) && ! $this->expired($row)) {
                return null;
            }
            $id = (string) Str::uuid();
            DB::table('crm_email_learning')->updateOrInsert(['brand_id' => $brand->id, 'organization_id' => $brand->organization_id],
                ['run_id' => $id, 'requested_by' => $user->id, 'mailbox_hash' => $hash, 'status' => 'queued', 'started_at' => now(), 'report' => null]);

            return $id;
        });
        if ($id) {
            try {
                LearnFromSentMail::dispatch($org->id, $brand->id, $id, $language);
            } catch (Throwable) {
                self::finish($org->id, $brand->id, $id, ['error' => 'ai_failed']);
            }
        }
    }

    public function claim(Brand $brand, string $id): ?object
    {
        return DB::transaction(function () use ($brand, $id) {
            $query = $this->rows($brand)->where('run_id', $id)->where('status', 'queued');
            $row = $query->lockForUpdate()->first();
            if (! $row || $this->expired($row)) {
                return null;
            }
            $query->update(['status' => 'running']);

            return $row;
        });
    }

    public static function finish(int $org, int $brand, string $id, array $report): void
    {
        DB::table('crm_email_learning')->where('organization_id', $org)->where('brand_id', $brand)
            ->where('run_id', $id)->whereIn('status', ['queued', 'running'])
            ->update(['status' => isset($report['error']) ? 'failed' : 'ready', 'report' => json_encode($report, JSON_THROW_ON_ERROR)]);
    }

    public function review(Brand $brand, User $user, array $input): void
    {
        DB::transaction(function () use ($brand, $user, $input) {
            // Same order as start and the lesson writer. A second manager cannot approve an old or dismissed item.
            Brand::query()->lockForUpdate()->findOrFail($brand->id);
            $query = $this->rows($brand)->where('run_id', $input['run'])->where('status', 'ready');
            $row = $query->lockForUpdate()->first();
            if (! $row) {
                $this->stale();
            }
            $this->requireConnection($brand, $user, $row->mailbox_hash);
            $report = json_decode($row->report, true, flags: JSON_THROW_ON_ERROR);
            $index = array_search($input['suggestion'], array_column($report['suggestions'], 'id'), true);
            if ($index === false) {
                $this->stale();
            }
            $item = $report['suggestions'][$index];
            if ($input['action'] === 'approve') {
                abort_if($item['scope'] === 'knowledge', 422);
                app(EmailLessons::class)->learn($brand, $user, null, $input['text'] ?? $item['text'], $item['scope']);
            }
            array_splice($report['suggestions'], $index, 1);
            $query->update(['report' => json_encode($report, JSON_THROW_ON_ERROR)]);
        });
    }

    public function requireConnection(Brand $brand, User $user, ?string $hash = null): CrmMailConnection
    {
        $connection = $this->connection($brand, $user);
        if (! $connection || ($hash !== null && $this->fingerprint($connection) !== $hash)) {
            throw new AiHelperRefused('mailbox_changed', 'Check the mailbox connection and scan again.', 409);
        }

        return $connection;
    }

    private function connection(Brand $brand, User $user): ?CrmMailConnection
    {
        $connection = $this->mail->connection($user, $brand->id);

        return $connection && $this->connections->driver($connection->driver)?->ready() ? $connection : null;
    }

    private function fingerprint(CrmMailConnection $connection): string
    {
        return hash('sha256', serialize([$connection->id, $connection->driver, $connection->mailbox, $connection->getRawOriginal('updated_at')]));
    }

    private function stale(): never
    {
        throw new AiHelperRefused('review_changed', 'The review changed. Open the latest suggestions.', 409);
    }

    private function expired(object $row): bool
    {
        return in_array($row->status, ['queued', 'running'], true) && Carbon::parse($row->started_at)->lte(now()->subMinutes(self::TIMEOUT));
    }

    private function rows(Brand $brand): Builder
    {
        return DB::table('crm_email_learning')->where('brand_id', $brand->id)->where('organization_id', $brand->organization_id);
    }
}
