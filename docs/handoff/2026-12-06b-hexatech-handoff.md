# HexaTech handoff — 6 December 2026, second part (the CRM home in colour)

On top of `2026-12-06-hexatech-handoff.md` (round 6, its deploys and what the owner does by hand: all still stand).
Session "kind-fermat", branch `claude/kind-fermat-s737hn`.

## The owner's request

Looking at the live home screen: "can we try to make more colorful or animated home screen of crm, more icons,
graphs, minimal copy".

## What was done

Written up in `docs/crm-workspace.md` "Colour, two more graphs and less copy"; the rule for a coder is at the end of
CLAUDE.md's bullet on the home screen.

- Seven hues (a fill and an ink each, Light and Dark), taken by `data-hue`: every figure's tile in its own colour with
  a filled icon, every module with a filled icon and a line of its colour, the rows of "Live now", the pipeline's
  stages and the activity's kinds in colour; the chart's series in the same hues.
- Two graphs, from two new parts of `GET /v1/admin/crm/home`: **Lead sources** (a ring in parts with each source's
  count and share) and **Busiest days** (seven columns by weekday, the fullest in amber, today named).
- The team's activity is one line a row with the kind as an icon.
- New motion: the ring's arcs drawn in turn, columns rising, the tiles' icons.

No migration, no new route (so no new AccessMap key), no change to any figure the page already showed.

## Checks

`tests/Feature/CrmWorkspace` (296 passed, 2 skipped), the home test on PostgreSQL (20 passed), `npx tsc -b`, the
whole frontend suite (536 files, 7952 tests), the lint regression check. Looked at in the read-only preview with
production's data at 1920, 1440, 1100 and 390 pixels, Light and Dark, with no sideways scroll.

## Open

- The source names are the leads' own (`website`, `referral`…) except the three the CRM words itself
  (`leads/leadWords.sourceLabel`); a venue that writes them in two spellings gets two arcs.
- A source in the ring does not lead to the leads list filtered by it yet.
- Everything in the first part's "Open" and "What the owner does by hand".
