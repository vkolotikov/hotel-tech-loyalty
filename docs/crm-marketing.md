# CRM marketing attribution

Managers configure one brand in Integrations → Marketing platforms. Staff can inspect the first visit, last non-direct visit, milestones and available evidence on a lead. The Analytics permission opens Insights → Marketing performance. Reports follow the workspace organization, assigned brands and selected brand.

## Intake contract

Keep the existing authenticated `POST /api/v1/integrations/leads`. Supply a stable external source and submission ID, a brand, contact name and email and optional `marketing`. Send tokens only from a server. A retry of the same external ID must name the same owner. The controller checks the guest email and the brand before adding evidence.

```json
{
  "marketing": {
    "analytics": true,
    "first": {
      "website": "shop.example",
      "utm_source": "google",
      "utm_medium": "cpc",
      "utm_id": "12345",
      "utm_term": "business cards",
      "landing": "/cards"
    },
    "events": ["contact_submitted"],
    "product": "Cards"
  }
}
```

Include the actual ISO 8601 `observed_at` on each touch. Omit unobserved values. `last` follows the same contract. Do not copy personal data into tags. The first accepted journey is frozen on the lead. A replay may supply missing evidence or a business milestone. A direct return cannot overwrite a campaign. `analytics:false` or `revoked:true` clears the journey on redelivery. A source may supply the separate legacy order-level channel and public campaign numbers without a visit. Denied consent takes precedence.

For an ordinary website, import `installAcquisition` from `public/crm-attribution.mjs`, call `installAcquisition(null, 'shop.example')` early, call `window.hxAcquisition.setConsent(analyticsGranted)` on initial choice and every change, and send `window.hxAcquisition.lead('contact_submitted')` through the site's server after validating the form. Keep each installation first party. The module does not load advertising scripts. Browser evidence is untrusted. Never use it to authorize payments, prices or referral commissions.

Click matching requires explicit ad user data permission, client and server collection controls, an allowed site and recent observation time. No implicit grant comes from analytics. Match data is encrypted separately for up to 30 days. Disable collection or disconnect to clear matches. Pass `ad_user_data:false` on an individual revocation. Keep credentials, click fields and OAuth callback query strings out of logs. Lead metadata follows the CRM record lifecycle. Apply approved retention and erasure policies on all sources before launch.

## Connections

Set `CRM_MARKETING_ORIGIN` to the canonical HTTPS CRM origin. Register the exact redirect path `/marketing-connect.html`. Use the deployment secrets store for `CRM_GOOGLE_CLIENT_ID`, `CRM_GOOGLE_CLIENT_SECRET`, `CRM_META_CLIENT_ID` and `CRM_META_CLIENT_SECRET`. Keep the Laravel encryption key stable and configure the shared cache. The OAuth start and exchange are manager-only and bound to the manager, organization and brand. The authorization expires in ten minutes. Google uses PKCE. The callback has no analytics scripts. The profile returns only credential names.

Check the OAuth client project’s Google Ads API access level before connecting a live account. Google [retired developer tokens](https://developers.google.com/google-ads/api/docs/api-policy/developer-token) in September 2026. A manager-scoped login still needs its numeric login customer ID.

Save at least one host and country before connecting. Google requests permissions according to the saved Ads account, GA4 properties and Tag Manager containers. A GA4 measurement ID and a GTM container ID identify different resources. Meta reporting uses the numeric ad account and ads_read. Reconnect after token expiry. Test reads in the sync panel. Google Analytics checks the configured Ads customer against property links, Tag Manager checks public container IDs, Google Ads and Meta import campaign-day costs. The daily switch refreshes four previous days at 06:20 server time when scheduler and credentials are available.

For other platforms import a JSON array with one record per `day, channel, account, campaign_id`. Include `day` as YYYY-MM-DD, `currency` as EUR, GBP or USD, integer `impressions`, integer `clicks`, numeric `cost` in major units and optional `campaign`. Upserts replace the same key. No missing day is synthesized.

## Reporting and maintenance

- The API under `/api/v1/admin/crm` serves GET `marketing`, GET/PUT `marketing-profile`, POST `marketing-profile/connect`, POST `marketing-profile/sync` and GET/PUT `marketing-lead/{id}`.
- Acquisition uses the enquiry's CRM creation time. Payment uses the recorded payment time. The venue calendar determines boundaries. Lead rates are hidden in payment mode. An order requires a positive amount and dated payment evidence. Won alone carries no revenue.
- Campaign and channel views can show spend. Narrower filters cannot apportion campaign totals. Mixed or unmatched records suppress acquisition ratios. Check the number of days with spend before comparing. The latest dated ECB reference values convert money for comparison. Missing data stays unavailable.
- The manager cost form expects actual net sales, production, packaging, shipping and processing in the order currency. Gross profit subtracts all four costs. Acquisition cost uses the first known paid order per brand and guest.
- Optional estimates use the exact trimmed, case-insensitive product and currency, with the most recent rule effective on the payment date in the workspace timezone. Costs are per order. Processing is the fixed amount plus a percentage of gross rounded to cents. Changing a rule recalculates estimates. Confirmed net sales are required, actual costs win, and no estimate is written to the order. The estimate columns use recorded costs where available and stay empty for incomplete totals. Campaign matching still gates results after advertising.
- Marketing performance refreshes every five minutes while visible. Its in-app alerts use the selected records for missing attribution and amounts, and current brand state for uploads and daily imports. Each daily provider attempt records success or failure under a profile lock, including zero-row successes. No successful run in 36 hours, disconnected accounts and failed runs require attention. Manual range imports do not clear a daily failure. No alert email is sent.
- Google consent uses the public /marketing.html and /marketing-privacy.html pages. Production publishing and Google verification are separate. After leaving testing, reconnect with the brand manager, check a real report and monitor renewal.
- `marketing:setup` validates private input files and previews exact historical matches. Only `--apply` writes. No paid amount or marketing import is inferred from free text.
- `marketing:conversions` counts locally. The scheduled `--process` purges expired matches. Sending requires a separate server switch `CRM_GOOGLE_VERIFIED_UPLOADS`, brand permission and a distinct action per outcome. Inspect restricted outbox results before using `--process --retry=ID`. Accepted means receipt by the provider. Check provider diagnostics for actual attribution.
- Run the scoped `MarketingTest`, `CrmInvoiceTest`, `LeadsAndDealsTest`, admin access and intake suites on approved test databases. Run `node scripts/test-crm-marketing.mjs` and `node scripts/test-widget-attribution.cjs`. In frontend, run the type check, Vitest and `node scripts/crm-marketing.mjs` with local Chrome.
