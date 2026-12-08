# Customer websites and countries in the CRM · 8 December 2026

Contacts, leads and deals share an editable website and country. Message and mailbox capture preview both fields.
The selected brand’s mailbox uses only customer-authored text to identify their website. Staff can review missing
customer details when saving a conversation to an existing lead. AI Discovery uses the contact website when staff
choose **Research with AI**.

The guest identity migration adds the website and two flags that distinguish inferred values from staff edits. It
backfills existing contacts in batches, preserving reviewed websites and existing countries. Country inference uses
local phone numbering metadata and country-specific domains. No external service or AI call runs during backfill.

See the [CRM workspace runbook](../crm-workspace.md#whatsapp-history-and-ai-discovery).
