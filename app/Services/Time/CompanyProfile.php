<?php

namespace App\Services\Time;

use App\Exceptions\AiHelperRefused;
use App\Models\Brand;
use App\Models\Organization;
use App\Services\Crm\SalesProfile;

/**
 * The company profile, as the planner reads and fills it (owner 2026-12-01: "we fill all data once and then can use
 * between tools … selections to use same data or add new ones"). It is not the planner's own: it is the brand's one
 * profile the CRM, the AI chatbot and Content already share (`brands.crm_sales_profile`, with what Content knows
 * standing in where nobody typed), read and written only through its one service, `Crm\SalesProfile` — so what a
 * manager fills here is filled there, and the other way round. The planner shows the fields that describe the business
 * (FIELDS; the selling-only ones stay the CRM's) and its AI reads the ones a manager chose (Knowledge::companyUse()).
 *
 * Whose profile: the brand the request is for, else the organisation's main brand.
 */
final class CompanyProfile
{
    /** The shared profile's fields the planner shows, in the page's order. */
    public const FIELDS = ['name', 'website', 'overview', 'offerings', 'audiences', 'markets', 'terms', 'usp', 'values'];

    /** What the planner's AI reads where a manager never chose: what the business is, sells, to whom and on what terms. */
    public const DEFAULT_USE = ['overview', 'offerings', 'audiences', 'markets', 'terms'];

    /** A field as the AI gets it: enough to know the business, not a brochure in every prompt. */
    private const AI_MAX = 1500;

    public function __construct(private readonly SalesProfile $profiles)
    {
    }

    public function brand(Organization $org): ?Brand
    {
        $id = Brand::currentOrDefaultIdForOrg((int) $org->id);

        return $id ? Brand::query()->whereKey($id)->where('organization_id', $org->id)->first() : null;
    }

    /**
     * The profile for the page: every field with its text and where the text comes from (`own`: typed into the shared
     * profile; `content`: what Content knows; `brand`: the brand's own name, description and address), which of them
     * customers are told (the chatbot's), and the revision a save must name.
     *
     * @return array<string, mixed>
     */
    public function read(Organization $org): array
    {
        $brand = $this->brand($org);
        if (!$brand) {
            return ['brand' => null, 'fields' => [], 'revision' => 0, 'tools' => $this->tools($org)];
        }
        $data = $this->profiles->data($org, $brand);
        $all = (array) $data['fields'];
        $own = (array) $data['manual'];
        $content = (array) $data['inherited'];
        $public = array_intersect((array) $data['shared_fields'], SalesProfile::PUBLIC_FIELDS);
        $fields = [];
        foreach (self::FIELDS as $key) {
            $value = is_string($all[$key] ?? null) ? $all[$key] : '';
            $fields[] = [
                'key'    => $key,
                'value'  => $value,
                'from'   => $value === '' ? null : (array_key_exists($key, $own) ? 'own' : (array_key_exists($key, $content) ? 'content' : 'brand')),
                'public' => in_array($key, $public, true),
            ];
        }

        return [
            'brand'    => ['id' => (int) $brand->id, 'name' => (string) $brand->name],
            'fields'   => $fields,
            'revision' => (int) $data['revision'],
            'tools'    => $this->tools($org),
        ];
    }

    /**
     * What the planner's AI is told of the company: the chosen fields that hold something, each cut short.
     *
     * @param  list<string>  $use
     * @return array<string, string>
     */
    public function forAi(Organization $org, array $use): array
    {
        $brand = $this->brand($org);
        if (!$brand) {
            return [];
        }
        $all = (array) $this->profiles->data($org, $brand)['fields'];
        $out = [];
        foreach (array_intersect(self::FIELDS, [...$use, 'name']) as $key) {
            $value = trim(is_string($all[$key] ?? null) ? $all[$key] : '');
            if ($value !== '') {
                $out[$key] = mb_substr($value, 0, self::AI_MAX);
            }
        }

        return $out;
    }

    /**
     * A manager's change, through the shared profile's own writer: only the fields sent change, and what customers
     * are told (the chatbot's choice of fields) stays as it is.
     *
     * @param  array<string, mixed>  $fields
     * @return array<string, mixed> the profile as it is now
     */
    public function save(Organization $org, array $fields, int $revision): array
    {
        $brand = $this->brand($org);
        if (!$brand) {
            throw TimeRefused::notFound();
        }
        $clean = [];
        foreach (self::FIELDS as $key) {
            if (array_key_exists($key, $fields)) {
                $clean[$key] = SalesProfile::clean($key, $fields[$key]);
            }
        }
        try {
            $this->profiles->save($brand, ['profile_brand' => (int) $brand->id, 'revision' => $revision, 'fields' => $clean]);
        } catch (AiHelperRefused) {
            throw new TimeRefused('company_changed', 'The company profile was changed elsewhere. Reload it before saving.', 409);
        }

        return $this->read($org);
    }

    /**
     * The other tools of this organisation that read the same profile (for the page's "shared with").
     *
     * @return list<string>
     */
    private function tools(Organization $org): array
    {
        $tools = [];
        if ($org->holdsModule('crm') && $org->workspaceEnabled('crm')) {
            $tools[] = 'crm';
        }
        if ($org->hasFeature('chatbot')) {
            $tools[] = 'chatbot';
        }
        if ($org->holdsModule('content') && $org->workspaceEnabled('content')) {
            $tools[] = 'content';
        }

        return $tools;
    }
}
