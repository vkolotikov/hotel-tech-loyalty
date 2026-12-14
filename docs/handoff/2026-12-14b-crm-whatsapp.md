# CRM refresh and WhatsApp lookup

Continue from [deal payments](2026-12-14-crm-deal-payments.md). See the [CRM runbook](../crm-workspace.md)
for Refresh and FDS Cards WhatsApp. No migrations or additional secrets.

Deploy the Contacts bridge first. The CRM uses its existing bearer to request history and a temporary, exact
number permit verified through the existing Contacts feed bearer. Contacts must be able to reach
`POST /api/v1/integrations/contacts-feed/whatsapp-lookup`. The two servers share no new state. Web and worker
instances of the CRM must use the same shared cache, as for email lookup. On a CRM rollback the bridge accepts
the earlier linked-record requests. The lead refresh shares the existing scheduler claim and preserves its due date.

Run WhatsAppCaptureTest and LeadCorrespondenceTest on SQLite and PostgreSQL. From frontend run
`node scripts/crm-whatsapp.mjs` for the local browser test. The Contacts regression tests are WhatsAppHistoryTest
and CrmMailBridgeTest against the isolated Contacts PostgreSQL test database.
