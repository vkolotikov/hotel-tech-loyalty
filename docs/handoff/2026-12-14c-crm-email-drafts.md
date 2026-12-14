# Preparing a reply or follow-up early

Continue from [CRM refresh and WhatsApp](2026-12-14b-crm-whatsapp.md) and the [CRM runbook](../crm-workspace.md).
The Contacts release through 4175f2c was deployed manually in Laravel Cloud. Direct number lookup was verified.

On the CRM assistant's Reply and Follow-up tabs, a current wait can offer **Draft anyway**. The assistant POST
accepts `prepare_draft` with the source result ID and revision. The server verifies the saved decision and uses its
own advice, quote, contact and existing guidance. Ordinary generation still evaluates timing. Revising a prepared
email preserves the advice. No new settings, migrations, outbound jobs or changes to the follow-up clock.

Run LeadAssistantTest, EmailAuditRegressionTest and EmailSettingsTest on both SQLite and PostgreSQL.
LeadAssistantPanel.test.tsx covers the action, the editor and the separate warning.
