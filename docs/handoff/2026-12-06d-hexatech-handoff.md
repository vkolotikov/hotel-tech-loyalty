# HexaTech handoff — 6 December 2026, fourth part (Deals: active and closed, tasks, cancelling)

On top of `2026-12-06c-hexatech-handoff.md` (Set up, sorted by what it configures) and the two earlier parts of the
day. Everything in those still stands. Session "modest-mendel", branch `claude/modest-mendel-fm84vh`.

## The owner's request

"lets improve deals, modernize and make something similar like leads list and details view. lets add add task option.
And when deal canceled or finished, dont show it in main screen, in main screan lets focus only on active deals"

## What was done

The write-up is `docs/crm-workspace.md` "Deals: active and closed, tasks, cancelling (owner 2026-12-06)". The rule for a
coder is CLAUDE.md's bullet "Deals, active and closed".

- **Server** (shared with the full admin):
  - `Crm\DealListQuery` gains `active()`, `closed()` and `cancelled()`. A lead marked Lost after its win counts as
    cancelled.
  - `deals?focus=` takes `active`, `closed` and `cancelled`.
  - `overdue`, `high_value`, `unpaid`, the kpis' step counts and the analytics' payments and stuck deals now count
    active deals only.
  - `deals/kpis` also answers `closed.count` and `cancelled.count`.
  - `PATCH deals/{id}/stage` accepts `cancelled` and an optional `note`. Completing, cancelling or reopening a deal
    writes one line on the lead's timeline.
  - No new route and no migration.
- **Deals page** (`frontend/src/crm/deals/`):
  - It opens on the active deals.
  - An Active / Closed switch carries counts.
  - Rows look like the leads list: an avatar, contact links, the deal's state, and the amount with what is still to pay.
  - Each row has a Next step cell with Add a task, and a menu with Open, Add a task, Next step done, Move on, Mark
    completed, Paid in full, Open the contact, Open it again and Cancel the deal.
  - Cancelling asks for an optional reason (`CancelDeal.tsx`).
- **Deal tab in the lead's panel** (`leads/LeadDeal.tsx`):
  - Four figures: the value, what is paid, what is still to pay, and the step.
  - A banner when the deal is closed, with Open it again.
  - A Steps card, a Payment card, and the deal's tasks with Add a task.
  - Cancel the deal and Mark completed at the foot.
  - The lead's "…" menu gains Mark completed and Cancel the deal.
- **Words:** 35 new keys in all five `deals.<lang>.json` files.

## Checks

- **Frontend:** `npx tsc -b`, the whole frontend suite (538 files, 7968 tests) and `npm run lint` all passed.
- **PHP (`php8.5`):** `tests/Feature/CrmWorkspace` (297 passed, 2 skipped), `tests/Feature/Crm` (268),
  `tests/Feature/Routing` (7) and `tests/Feature/AdminAccess` (95) all passed.
- **PostgreSQL:** not run, because no local server was up. The new SQL is plain `where`/`whereIn` on string columns, and
  the timeline write fills the activities table's required columns.
- **Preview:** checked in the read-only preview with production's data at 1920 (Light), 1440 (Dark) and 390 (Light).
  There is no sideways scroll. The panel's Deal tab was checked at 1440.

## Open

- The full admin's Deals page shows a cancelled deal's step as blank (its `STAGE_META` has no `cancelled`). This is safe
  and was left as it is, by the rule that the full admin stays unchanged.
- The new words in Russian, German, French and Spanish want a native speaker's read.
- Everything in the earlier parts' "Open" and "What the owner does by hand".
