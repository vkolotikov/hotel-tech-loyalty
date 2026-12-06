/**
 * Settings' and Integrations' list keys, shared by each list and by its page's tiles (owner 2026-12-06: a tile says how
 * many a section holds), so the tile reads the list's own cached answer.
 */
export const PIPELINES_KEY = ['crm', 'settings', 'pipelines'] as const
export const FIELDS_KEY = ['crm', 'settings', 'custom-fields'] as const
export const CANNED_KEY = ['crm', 'settings', 'canned'] as const
export const LEAD_FORMS_KEY = ['crm', 'settings', 'lead-forms'] as const
