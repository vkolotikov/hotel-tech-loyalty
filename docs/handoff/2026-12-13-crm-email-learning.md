# CRM email learning · 13 December 2026

Continue from [the preceding handoff](2026-12-11-content-plan.md) and
[the full environment and deploy notes](2026-12-07-hexatech-handoff.md).
Read [the email runbook](../crm-email-settings.md) for the controls, sample and its limits.

- **AI assistant → Email replies** has independent style choices for replies, proposals and follow-ups.
  Adaptive keeps existing behaviour. The brand's email instructions retain priority.
- **Learn from sent mail** is a manual manager review of a sample of the selected brand's mailbox.
  The CRM counts replies within seven days. The provider suggests writing rules and recurring questions.
  Only manager approval makes a rule active. Knowledge questions open the normal editor with a blank answer.
- Migration `2026_12_13_120000_add_crm_email_learning` creates one review per brand and gives older
  `crm_email_lessons` the scope `all`. There is no backfill of mail. The existing `ai` worker runs
  `LearnFromSentMail`. A new review replaces pending suggestions. Approved lessons remain until changed.
- Use `EmailLearningTest`, `EmailLearningSampleTest`, `EmailSettingsTest`, the CRM frontend suite and
  `node scripts/crm-email-learning.mjs` from `frontend` with Chrome. Local checks used simulated mail and model
  responses. No customer mailbox was scanned and no messages were sent during development.
- The sample is restricted to contacts on brand leads. It measures replies, including refusals. Sales impact and
  the usefulness of live suggestions still need a manager's assessment with a representative mailbox.
