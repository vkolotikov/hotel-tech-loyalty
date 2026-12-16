# CRM marketing · 16 December 2026

Continue from [the previous handoff](2026-12-14d-plan-prices.md), [CRM payments](2026-12-14-crm-deal-payments.md), the [workspace runbook](../crm-workspace.md) and [CRM marketing](../crm-marketing.md).

This is development work. Production deployment, live platform authorization and conversion uploads remain pending. The migration adds optional inquiry evidence, profiles, cost data, expiring matches and a conversion outbox. Older lead clients can omit marketing data. Related Builder and website sources need their own releases. Keep each customer's profile and reports outside this repository.

The matching and upload controls default off. Run the CRM migration before the new readers and scheduled jobs start. Verify shared cache, callback origin, first-party consent, site mapping, cost coverage, conversion actions and payment evidence with a test tenant. Release using the repository source-patch procedure only after approval. Keep the additive schema during code rollback.

The new UI is under Integrations, Insights and lead/deal records in all five CRM languages. The feature tests use synthetic contacts, simulated providers and isolated databases. See the runbook for scoped commands and reporting limitations.
