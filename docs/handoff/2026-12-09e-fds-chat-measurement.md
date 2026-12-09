# FDS storefront chat measurement

The shared chat widget forwards manual launcher clicks and receipt-confirmed leads to the German and Estonian storefront adapters. Each adapter owns its consent decision, GA4 destination and duplicate handling. The widget passes the event name and opaque receipt only. Legacy pages on those domains retain their consent-aware tracker when the native adapter is absent.

Run `node scripts/test-widget-analytics.cjs` for the native and legacy host contracts. The fixture also checks the Italian and US native adapters, unrelated host isolation and repeated receipts.

Cloud retained the same file timestamp across builds. The widget response, minified-body cache and new embed URLs now use the existing content-based asset version. The cache regression test exercises different scripts with identical size and timestamp. Check the actual minified public URL as well as the deployed source when verifying a release.

The post-release PostgreSQL run returned a customer's two CRM records in a different order. The mailbox regression test checks the number of records and the exact subjects owned by each record ID, so either database row order exercises the same ownership contract.
