# FDS storefront chat measurement

The shared chat widget forwards manual launcher clicks and receipt-confirmed leads to the German and Estonian storefront adapters. Each adapter owns its consent decision, GA4 destination and duplicate handling. The widget passes the event name and opaque receipt only. Legacy pages on those domains retain their consent-aware tracker when the native adapter is absent.

Run `node scripts/test-widget-analytics.cjs` for the native and legacy host contracts. The fixture also checks the Italian and US native adapters, unrelated host isolation and repeated receipts.
