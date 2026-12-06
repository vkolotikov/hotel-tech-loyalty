# HexaTech handoff — 6 December 2026, third part (Set up, sorted by what it configures)

On top of `2026-12-06b-hexatech-handoff.md` and `2026-12-06-hexatech-handoff.md` (round 6, the home in colour, their
deploys and what the owner does by hand: all still stand). Session "modest-mendel", branch
`claude/modest-mendel-fm84vh`.

## The owner's request

"lets improve design and logic in our crm, now some mesh in setup part, settings where AI widget mix with crm
settings, AI assistant, chat widget etc, need to make better logic and better design. 2. all pages need to be full
width, minimize copy, more icons and logical easy understandable configuration."

## What was done

Written up in `docs/crm-workspace.md` "Set up, sorted by what it configures (owner 2026-12-06)"; the rule for a coder is
CLAUDE.md's bullet of the same name.

- Each of the four Set up pages holds what it configures, and nothing of another's:
  - **AI assistant**: business profile, knowledge, chat replies, email replies (settings and lessons), answers to fix,
    try it, usage.
  - **Website chat** (was "Chat widget"): look, conversation, pop-ups, install.
  - **Integrations**: mailbox, email sender, channels, lead forms, lead API.
  - **Settings**: pipelines, fields, canned replies, templates, account.
- The business profile, the email writer and its lessons left Settings for the AI assistant; the mailbox and the lead
  forms went to Integrations; pop-ups to Website chat; AI usage to the AI assistant. Every old address still lands
  where its section went (`crm/shell/setupMoves.ts`, a `<Navigate replace>` in `CrmApp.tsx`), with its other
  parameters kept. Links from elsewhere go through `businessLink()`.
- On a wide screen a page's sections are tiles (`SectionNav board`): an icon, the name, and the section's state as a
  short fact with a coloured dot, read from the section's own cached query (`ui/setupFacts.ts` for the colours). A phone
  keeps the strip it had.
- Every CRM page is full width (`ui/Page` ignores `wide` now). The menu's footer gear is "Appearance & language" with a
  palette icon, so it is no longer mistaken for the CRM's Settings.
- Leaving a section with an unsaved edit asks first on the AI assistant and Integrations too.

Frontend only: no PHP, no route, no migration, no API change (so no AccessMap key). `settings/BusinessSection.tsx` was
deleted; its test became `settings/BusinessParts.test.tsx`.

## Checks

`npx tsc -b`, the whole frontend suite, `npm run lint` (the baseline check). Looked at in the read-only preview with
production's data at 1920, 1440 and 390 pixels, Light and Dark: no sideways scroll, the tiles in one row at 1440, the
old addresses landing on their new places. PHP suites were not run: nothing on the server changed.

## Open

- Words that nothing reads any more stay in the bundles (`crm.assistant.line`, `crm.widget.line`,
  `crm.settings.tab.business`, `crm.integrations.tab.ai` and their captions); remove them in a later tidy.
- The new words in Russian, German, French and Spanish want a native speaker's read.
- Everything in the earlier parts' "Open" and "What the owner does by hand".
