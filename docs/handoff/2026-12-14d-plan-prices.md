# Plan prices in GBP, EUR and USD

Continue from [CRM drafts](2026-12-14c-crm-email-drafts.md). See [Display currency](../plan-modules.md#display-currency-2026-12-14).

The owner chose converted estimates with the exact existing bill shown before checkout. The default is GBP
on `/register`, all five product registration pages, `/tools`, `/billing` and `/account/products`. Select a
currency beside the language menu on registration or at the top of a pricing page. No subscription changes,
database migrations, provider setup or billing service release.

Check `tests/Feature/Auth/PlanModulesControllerTest.php` and the frontend tests for planPrices, Tools and
AccountProducts. In a fresh browser, open `/register?packages=1`, change currency and period, then navigate to
`/crm/register?packages=1`. The display choice should persist and the bill should follow the plan's own currency.
Use a fixture to exercise checkout.
