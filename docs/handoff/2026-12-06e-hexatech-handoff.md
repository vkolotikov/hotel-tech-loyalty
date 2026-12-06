# HexaTech handoff — 6 December 2026, fifth part (the full admin's Deals page, the same way)

This builds on `2026-12-06d-hexatech-handoff.md` (CRM deals: active and closed, tasks, cancelling, already deployed).
Everything in it still stands, except its open item about the full admin's Deals page, which this part closes. Session
"modest-mendel", branch `claude/modest-mendel-fm84vh`.

## The owner's request

"also update the full admin deals page the same way, and deploy all edits, do all necessary improvements and let me
know if I need to do something manualy"

## What was done

The write-up is in `docs/crm-workspace.md` "Deals: active and closed, tasks, cancelling", under its bullet for the full
admin. The rule is CLAUDE.md's "Deals, active and closed" bullet.

- **`frontend/src/pages/Deals.tsx` was rebuilt.**
  - It opens on the active deals.
  - An Active / Closed switch shows counts. The pills under it belong to the chosen side, and a pill with nothing in it
    shows no "0".
  - A search box was added.
  - The "…" on every row works now; it did nothing before. It holds: open, add a task, next step done, move on, mark
    completed, paid in full, open the customer, open it again, and cancel.
  - The step menu gains Cancel the deal. A cancelled deal's step menu offers the steps to open it again.
  - A row without a next step offers Add a task, which opens the full admin's own `TaskDrawer`.
  - An expanded row ends with the deal's actions.
  - A cancelled amount is struck through. A completed, cancelled or lost deal carries a chip saying so.
- **Pieces it uses:**
  - `components/CancelDealModal.tsx` asks for the reason.
  - Its decisions are `pages/dealsAdmin.ts` (pure, tested), built on the CRM's own `crm/deals/dealLogic.ts`.
  - `lib/serverMessage.ts` reads a failed request's sentence.
- **Improvements made on the way:**
  - Export now sends the list as shown (`inquiries/export?list=deals` with the view and the search). Before, it exported
    every confirmed lead.
  - Due days are read on the calendar, never as an instant. The old parse could show "Overdue" a day early west of UTC.
  - The Due column appears only on the widest screens; below that, Next action shows the day. The hover-only Open
    button is gone (the name link, a row click and the menu all open the deal). The table now fits 1440 pixels with no
    sideways scroll.
  - The page's words are `deals.*` in all five `i18n/locales/<lang>/common.json`, and the locale test scans the page.
    They had been English in every language.
  - The disabled Import ("Coming soon") button was removed.
  - "1 rooms" no longer shows.
  - The Deals hub (`pages/hubs/DealsHub.tsx`) gains a Closed tile, and its "Awaiting payment" tile counts the step it
    opens. Its header follows a closed view chosen inside the list.
  - The full admin's analytics chart names the `cancelled` step.
- **Frontend only.** The server work was the part before this one. There is no route, migration or setting.

## Checks

- **Frontend:** `npx tsc -b`, the whole frontend suite (540 files, 7985 tests) and `npm run lint` all passed. The lint
  check now finds 1366 old problems, down from 1375.
- **New tests:** `pages/dealsAdmin.test.ts` and `pages/Deals.test.tsx`.
- **House rules:** `theme/lightSweep.test.ts` now lists the new colours (the cancelled step, the Closed tile). Solid
  buttons use `text-on-fill`.
- **Preview:** checked in the read-only preview with production's data at 1440 in the dark style: the active list, the
  Closed view, the row menu, the step menu, an expanded row and the cancel dialog. There is no sideways scroll.
- **Light style:** not looked at. The full admin's style is the organisation's saved one, which a read-only preview
  cannot change; the light sweep tests pass.

## Open

- The new words in Russian, German, French and Spanish want a native speaker's read.
- Everything in the earlier parts' "Open" and "What the owner does by hand".
