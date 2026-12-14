# CRM deals and payments · 14 December 2026

Continue from [the previous handoff](2026-12-13-crm-email-learning.md) and
[the environment and release notes](2026-12-07-hexatech-handoff.md).
See [the CRM runbook](../crm-workspace.md#quickbooks-online-invoices-for-fds-cards).

- Migration `2026_12_14_100000_add_deal_payment_sources` adds nullable product, Builder confirmation time and prior manual payment fields. Existing linked invoices are checked by the usual `crm:sync-quickbooks-invoices` schedule. Historical Builder notes are never parsed as evidence of payment.
- Contacts main `36cfbcc` supplies item lines and customer-specific scans. Card Builder master `c60f01fe` supplies structured payment updates for the existing CRM card and Parker flows and full refunds for V2. The owner releases Builder manually in Laravel Cloud. A prior order needs a verified payment event or a link to its paid QuickBooks invoice.
- Run the scoped `CrmInvoiceTest` and `LeadsAndDealsTest` on SQLite and PostgreSQL. From `frontend`, `node scripts/crm-deal-payments.mjs` uses only fixtures and local Chrome to exercise price editing, invoice preview and import on the Deals page. The usual frontend and API checks apply.
